/**
 * The DSH model adapter for 豆包工作.
 *
 * One adapter serves every request: it resolves the account (directly or through
 * the pool), serializes the conversation into the single prompt the upstream
 * takes, streams the answer back as DSH chunks, and — when the upstream answers
 * with the text tool envelope — turns that into real tool-call blocks so the
 * harness tool loop keeps working.
 *
 * This is a duck-typed adapter rather than a subclass: the plugin package lives
 * outside the profile and carries no dependencies, so it cannot import the
 * `LlmAdapter` base class. Every method the registry calls is implemented here.
 */
import { effectiveModels, isImageEnabled, isModelEnabled, PROVIDER_NAME, rateLabel, rateTone } from './catalog.mjs'
import { isAccountSpecific, markFailure, orderedCandidates, withAccount } from './pool.mjs'
import { createChannel } from './channel.mjs'
import { fitUnderBudget, parseToolEnvelope } from './prompt.mjs'
import { continuationDelta, forgetSession, instructionsFingerprint, isContinuation, rememberSession, sessionFor, sessionStats, threadKeyOf } from './session.mjs'
import { TextReconciler } from './stream.mjs'
import { estimateTokens, extOf, noteTelemetry, readExt } from './telemetry.mjs'
import {
  attributionHeaders,
  conversationIdOf,
  DOUBAO_MAX_PROMPT_BYTES,
  isAuthError,
  isChallengeError,
  isPromptTooLarge,
  isRateLimitError,
  isRiskError,
  openCompletion,
  UpstreamError,
} from './upstream.mjs'
import { uploadImage } from './image.mjs'

const EFFORT_LABELS = {
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '很高',
  max: '最高',
}

/** Read the bytes the harness stored for one image block. */
async function imageBytesOf(ctx, block) {
  const attachments = ctx.get('attachments')
  if (!attachments) throw new Error('当前 Harness 没有图片附件服务，无法读取图片。')
  const ref = block?.attachment
  if (!ref) return undefined
  const read = await attachments.readImage(ref)
  return { data: new Uint8Array(read.data), mimeType: ref.mediaType, filename: ref.name || 'image.png' }
}

function imageBlocksOf(messages) {
  const out = []
  for (const message of messages ?? []) {
    if (!Array.isArray(message?.content)) continue
    for (const block of message.content) {
      if (block?.type === 'image' && block.attachment) out.push(block)
    }
  }
  return out
}

export class DoubaoWorkAdapter {
  /**
   * @param {object} deps
   * @param {import('./store.mjs').createStateStore} deps.store
   * @param {() => object} deps.ctx  host context, for the attachment service
   * @param {object} [deps.channel] concurrency gate; a private one when absent
   */
  constructor({ store, ctx, channel, timeoutMs, estimateUsage }) {
    this.store = store
    this.ctx = ctx
    // One slot per stream: an adapter without an injected gate still gets the
    // serialising behaviour, just not shared with the settings page.
    this.channel = channel ?? createChannel()
    // Read per turn so a changed setting applies without a restart.
    this.timeoutMs = typeof timeoutMs === 'function' ? timeoutMs : () => 300_000
    // Some 豆包工作 plans answer with no billable usage at all; when this is on
    // the adapter reports a labelled text-density estimate instead of nothing.
    this.estimateUsage = typeof estimateUsage === 'function' ? estimateUsage : () => false
  }

  providerInfo(provider) {
    return { id: provider, name: PROVIDER_NAME }
  }

  providerRetryPolicy() {
    // The upstream returns structured codes, and a retry is only useful for the
    // transient ones; anything else should reach the user with its own message.
    // Risk control (710022004) is deliberately absent: it clears only after the
    // user verifies by hand, so a retry is one more strike for nothing.
    return {
      mode: 'normal',
      maxRetries: 2,
      retryableCodes: [
        '429', '710022005', '710022006',
        'RATE_LIMIT', 'TIMEOUT', 'TRANSPORT', 'EMPTY_RESPONSE', 'MALFORMED_RESPONSE', 'SERVER',
        '500', '502', '503', '504',
      ],
      initialDelayMs: 800,
      maxDelayMs: 6000,
      jitterRatio: 0.2,
    }
  }

  /**
   * Image token pricing for the history's image blocks.
   *
   * Images are UPLOADED as files here and referenced by id inside the prompt:
   * the wire request carries no image tokens, so there is nothing to price.
   * Answering `undefined` is the honest answer, and — unlike omitting the method
   * — it keeps the host's token meter from calling an undefined function.
   */
  imageRequestPricing() {
    return undefined
  }

  /**
   * The image bytes actually sent.
   *
   * The plugin uploads the attachment untouched, so the target is the source:
   * echoing width/height/bytes tells the attachment store that no re-encode is
   * needed.
   */
  imageRequestTarget(_provider, _model, image) {
    return {
      width: image?.width,
      height: image?.height,
      maxImageBytes: image?.bytes,
      imageTargetBytes: image?.bytes,
    }
  }

  /** Attribution headers the adapter contract asks for (RFC 9110 identity). */
  attributionHeaders() {
    return attributionHeaders()
  }

  async listModels(provider) {
    const state = await this.store.read()
    return effectiveModels(state)
      .filter((model) => !model.needUpgrade && isModelEnabled(state, model.key))
      .map((model) => this.modelInfo(provider, model, state))
  }

  modelInfo(provider, model, state) {
    const rate = rateLabel(model)
    const info = {
      provider,
      id: model.key,
      name: model.name,
      description: describe(model),
      inputModalities: isImageEnabled(state, model.key) ? ['text', 'image'] : ['text'],
    }
    if (rate) info.badge = { text: rate, tone: rateTone(model) }
    return info
  }

  async resolveModel(provider, id, signal) {
    const state = await this.store.read()
    const model = findModelOrThrow(state, id)
    const info = this.modelInfo(provider, model, state)
    // Only keys that carry a value: the harness validates model and chunk
    // payloads as lossless JSON, and `context: undefined` is not JSON data.
    const resolved = { ...info }
    if (model.window > 0) resolved.context = { contextWindow: model.window }
    if (model.levels.length) {
      resolved.reasoning = {
        efforts: model.levels.map((effort) => ({
          id: effort,
          name: EFFORT_LABELS[effort] ?? effort,
          description: `${model.name} 的 ${EFFORT_LABELS[effort] ?? effort}推理强度`,
        })),
        defaultEffort: model.defaultEffort ?? model.levels[model.levels.length - 1],
      }
    }
    if (signal?.aborted) throw signal.reason ?? new Error('aborted')
    return resolved
  }

  async prepareCall(provider, id, signal) {
    const model = await this.resolveModel(provider, id, signal)
    return {
      model,
      stream: (options) => this.stream(options),
    }
  }

  /**
   * Stream one turn.
   *
   * The concurrency slot is taken inside the failover loop, where the account
   * is actually chosen: a `chat:<accountId>` key lets two accounts answer at
   * the same time while the upstream still serves one stream per account.
   */
  async *stream(options) {
    yield* this.streamUnlocked(options)
  }

  /**
   * One conversation thread's bookkeeping.
   *
   * The server keeps the transcript, so the plugin only has to remember which
   * thread this chat belongs to. State lives in the plugin's own JSON file and
   * is written through the same serialized store as everything else.
   */
  async rememberThread(key, conversationId, messageCount, instructions, accountId) {
    if (!key || !conversationId) return
    try {
      await this.store.update((state) => {
        const table = state.sessions && typeof state.sessions === 'object' ? state.sessions : {}
        state.sessions = rememberSession(table, key, { conversationId, messageCount, instructions, accountId })
        return state
      })
    } catch { /* remembering must never break the turn that succeeded */ }
  }

  async forgetThread(key) {
    if (!key) return
    try {
      await this.store.update((state) => {
        const table = state.sessions && typeof state.sessions === 'object' ? state.sessions : {}
        state.sessions = forgetSession(table, key)
        return state
      })
    } catch { /* the next turn would fall back to a fresh conversation anyway */ }
  }

  /** Read-only view for `/diagnostics`. */
  conversationStats() {
    return this.store.read().then((state) => sessionStats(state)).catch(() => ({ active: 0 }))
  }

  /** The stream body; the concurrency slot belongs to the chosen account. */
  async *streamUnlocked(options) {
    // Nested generators do not inherit `this`; the finish path needs the
    // adapter for the settings read and the last-turn record.
    const self = this
    const state = await this.store.read()
    const model = findModelOrThrow(state, options.model)
    const effort = options.reasoningEffort
    if (effort && model.levels.length && !model.levels.includes(effort)) {
      throw upstreamFail(`模型 ${model.name} 不支持推理强度 ${effort}（可选：${model.levels.join(' / ')}）。`, 'invalid_reasoning_effort')
    }
    const effortLevel = effort && model.levels.includes(effort)
      ? LEVEL_OF[effort]
      : LEVEL_OF[model.defaultEffort ?? model.levels[model.levels.length - 1] ?? ''] ?? undefined

    const images = imageBlocksOf(options.messages)
    const allowImages = isImageEnabled(state, options.model)
    if (images.length && !allowImages) {
      throw upstreamFail(`模型 ${model.name} 的图片输入开关是关闭的。请在插件设置的模型分页里打开它。`, 'image_not_enabled')
    }

    // One deadline per request. Read per turn so a changed setting applies to
    // the next answer without a restart.
    const timeoutMs = Math.max(30_000, Math.trunc(Number(this.timeoutMs()) || 300_000))

    // ---- conversation continuity -----------------------------------------
    //
    // The server keeps the thread, so a continuation sends only what this turn
    // adds — one new message, or the tool results of a tool loop — plus the id
    // it issued last time. The harness is stateless and hands over the whole
    // transcript, so the thread is identified by the SESSION this turn belongs
    // to (`options.sessionId`); any doubt (different opening, same length,
    // changed instructions, images) starts a fresh conversation, which re-sends
    // everything and is never worse.
    const key = threadKeyOf({ sessionId: options.sessionId, messages: options.messages })
    const fingerprint = instructionsFingerprint({ system: options.system, tools: options.tools })
    const entry = sessionFor(state, key)
    const candidates = orderedCandidates(state, entry?.accountId)
    // A thread lives on ONE account. When the account that owns it is cooling
    // down or gone, the turn must open a fresh conversation instead of appending
    // to a thread the serving account never saw (the upstream would refuse it,
    // and a silently-changed account would be worse).
    const sameAccount = !entry?.accountId || (candidates[0] !== undefined && candidates[0].id === entry.accountId)
    const canContinue = images.length === 0 && sameAccount && isContinuation(options.messages, entry, fingerprint)
    let useContinuation = canContinue && continuationDelta(options.messages, entry).length > 0

    /**
     * The outgoing prompt for one shape of turn.
     *
     * Fitting happens before anything is sent: 豆包 rejects on the BYTES of the
     * finished body, and the body also carries the tool contract, which the
     * token meter never sees. Dropping the oldest turns keeps a long
     * conversation answerable instead of failing the turn.
     */
    const plan = (messages, continuation) => fitUnderBudget({
      messages,
      system: options.system,
      tools: options.tools,
      continuation,
    })

    const outgoing = () => plan(useContinuation ? continuationDelta(options.messages, entry) : options.messages, useContinuation)
    let current = outgoing()
    this.lastPrompt = { bytes: current.bytes, limit: DOUBAO_MAX_PROMPT_BYTES, at: Date.now() }
    if (isPromptTooLarge(current.bytes)) throw promptTooLargeError(current.bytes)

    /**
     * Open the upstream stream for one attempt.
     *
     * Opening is where an account problem surfaces, so it happens inside the
     * failover loop; draining happens outside it. The account slot and the
     * request deadline both belong to the ATTEMPT: a continuation rejected by
     * the server opens a second attempt on the same account, and the first
     * attempt's slot must be gone before the second one asks for it.
     */
    const openTurn = (continuation, prompt) => withAccount(state, async (account) => {
      const release = await this.channel.acquire(`chat:${account.id}`, { signal: options.signal })
      try {
        let prepared
        if (images.length) {
          prepared = []
          for (const block of images) {
            const bytes = await imageBytesOf(this.ctx, block)
            if (!bytes) continue
            prepared.push(await uploadImage(account, bytes, { signal: options.signal, timeoutMs }))
          }
        }
        const opened = await openCompletion(account, {
          prompt,
          modelKey: model.key,
          modeId: model.modeId,
          effortLevel: effortLevel,
          memoryProfile: model.memoryProfile,
          window: model.window,
          attachments: prepared?.map((row) => row.attachment),
          workspace: workspaceOf(this.ctx, options),
          conversationId: continuation ? entry?.conversationId ?? '' : '',
          continueConversation: continuation,
        }, { signal: options.signal, timeoutMs })
        return {
          frames: opened.frames,
          dispose: opened.dispose ?? (() => {}),
          release,
        }
      } catch (error) {
        release()
        throw error
      }
    }, { preferred: entry?.accountId })

    // Let go of everything one attempt holds: its deadline and its account slot.
    // Idempotent, because the normal end and an early consumer exit both reach it.
    const releaseAttempt = (held) => {
      if (!held) return
      try { held.dispose() } catch { /* already disposed */ }
      try { held.release() } catch { /* already released */ }
    }

    let attempt
    try {
      const reconciler = new TextReconciler()
      let answer = ''
      let reasoning = ''
      let textIndex = -1
      let reasoningIndex = -1
      let textOpen = false
      let reasoningOpen = false
      let finished = false
      // Tool mode answers arrive as a text tool envelope. Its JSON must never
      // reach the user, but it streams before it can be recognized, so text is
      // held until it is clear this is prose and not the envelope's prefix.
      const holdsText = Boolean(options.tools?.length)
      let holding = holdsText
      let held = ''
      let conversationId = ''
      // The thread id this turn ASKED to continue; a different id in the ACK
      // means the server opened a new thread and the old one is gone.
      const requestedThread = useContinuation ? (entry?.conversationId ?? '') : ''
      let threadDropped = ''
      let threadReplaced = ''
      // What upstream itself reported for this stream: billable tokens for the
      // harness meter, and the credit the answer cost for diagnostics.
      let tokenUsage
      let credit

      const open = (kind) => {
        if (kind === 'reasoning') {
          if (reasoningOpen) return undefined
          reasoningOpen = true
          reasoningIndex = nextIndex(reasoningIndex, textIndex)
          return { type: 'block-start', index: reasoningIndex, blockType: 'reasoning' }
        }
        if (textOpen) return undefined
        textOpen = true
        textIndex = nextIndex(textIndex, reasoningIndex)
        return { type: 'block-start', index: textIndex, blockType: 'text' }
      }

      /**
       * Emit the billable usage as its OWN chunk, then the finish.
       *
       * The host reads usage only from a `usage` chunk (`chunk.usage`); a usage
       * object attached to the finish is ignored, which is why the turn meter
       * showed nothing for every 豆包 answer. `tokenUsage` already speaks the
       * host's TokenUsage shape (see `readTokenUsage`).
       */
      function* finishWith(reason) {
        let usage = tokenUsage
        let usageSource = usage ? 'upstream' : ''
        // 豆包工作's free plan sends no `token_usage` at all (its commerce
        // fields are disabled), so without a fallback the harness meter — and
        // with it the context pressure reading — stays empty for every turn.
        // The estimate is derived from the text actually sent and received and
        // is labelled, so it can never be mistaken for an upstream reading.
        if (!usage && self.estimateUsage()) {
          const inputTokens = estimateTokens(current.prompt)
          const outputTokens = estimateTokens(reasoning) + estimateTokens(answer + held)
          usage = { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens }
          usageSource = 'estimated'
        }
        if (self.lastTurn) {
          self.lastTurn.usageSource = usageSource
          if (usage) self.lastTurn.usage = usage
          if (threadDropped) self.lastTurn.threadDropped = threadDropped
          if (threadReplaced) self.lastTurn.threadReplaced = threadReplaced.slice(0, 6) + '…'
        }
        if (usage) yield { type: 'usage', usage }
        yield { type: 'finish', reason }
      }

      /**
       * Opening is inside the failure path on purpose: a login expiry, a rate
       * limit, or a refused body must arrive as a finish with a host-known code,
       * exactly like a mid-stream failure, or the harness loses the code and
       * cannot guide the user to the right recovery.
       */
      try {
        attempt = await openTurn(useContinuation, current.prompt)
      } catch (error) {
        if (options.signal?.aborted === true || error?.name === 'AbortError') {
          yield* finishWith({ kind: 'aborted', failure: { code: 'aborted', message: '已取消。' } })
          return
        }
        if (useContinuation && isInvalidParamError(error)) {
          await this.forgetThread(key)
          yield* finishWith({
            kind: 'error',
            failure: { code: 'CONTEXT_WINDOW_EXCEEDED', message: promptTooLargeMessage(current.bytes) },
          })
          return
        }
        yield* finishWith({ kind: 'error', failure: toFailure(error) })
        return
      }

      /**
       * Thread preflight, second half: never reuse a thread the server may have
       * already consumed. 豆包 has no conversation-metadata endpoint, so a
       * network probe is impossible; what IS possible is a precise local rule.
       * A refusal that arrives before the request is accepted (login, rate
       * limit, risk control) leaves the thread untouched, but streamed content,
       * an ACK, an abort or a dropped connection all mean the stored message
       * count is a guess — forgetting the thread makes the next turn resend the
       * full transcript instead of appending to a thread of unknown state.
       */
      const dropDoubtfulThread = async (reason) => {
        if (!useContinuation || !key) return
        try {
          await this.forgetThread(key)
          threadDropped = reason
        } catch { /* best-effort: a failed write only costs a full resend */ }
      }

      let retried = false
      for (;;) {
        try {
          for await (const frame of attempt.result.frames) {
            // The acknowledgement carries the id of the thread the server put
            // this turn in — the only thing worth remembering for the next turn.
            if (frame.event === 'SSE_ACK' && !conversationId) {
              conversationId = conversationIdOf(frame.data) ?? ''
              // The server answered with a different thread than the one we
              // asked to continue: the old thread is gone, and the transcript
              // now lives in a new one. Remember the new id (below) and flag it.
              if (requestedThread && conversationId && conversationId !== requestedThread) threadReplaced = conversationId
            }
            // Either end marker means a complete answer: `SSE_REPLY_END` (the
            // ordinary shape) or the `[DONE]` sentinel. Leaving the loop without
            // one is a stream that was cut off.
            if (frame.event === 'SSE_REPLY_END' || frame.event === 'SSE_DONE') finished = true
            // Telemetry rides in an `ext` bag on whichever event shape carried it;
            // a reading that never arrives simply leaves the meter as it was.
            const reading = readExt(extOf(frame.data))
            if (reading) {
              if (reading.tokenUsage) tokenUsage = reading.tokenUsage
              if (reading.credit?.credit !== undefined) credit = reading.credit.credit
              noteTelemetry(attempt.account.id, model.key, reading)
            }
            for (const piece of reconciler.feed(frame)) {
              if (!piece.text) continue
              if (piece.kind === 'reasoning') {
                const start = open('reasoning')
                if (start) yield start
                reasoning += piece.text
                yield { type: 'reasoning-delta', index: reasoningIndex, text: piece.text }
              } else {
                answer += piece.text
                if (!holding) {
                  const start = open('text')
                  if (start) yield start
                  yield { type: 'text-delta', index: textIndex, text: piece.text }
                } else {
                  held += piece.text
                  // Diverged from the JSON prefix: it is prose, release it.
                  if (!mayBeEnvelope(held)) {
                    holding = false
                    const start = open('text')
                    if (start) yield start
                    yield { type: 'text-delta', index: textIndex, text: held }
                    held = ''
                  }
                }
              }
            }
            if (options.signal?.aborted) break
          }
        } catch (error) {
          const cancelled = options.signal?.aborted === true || error?.name === 'AbortError'
          /**
           * The pool checked this account as healthy when the stream OPENED, but
           * a refusal can arrive mid-stream (a `STREAM_ERROR` frame carries risk /
           * rate-limit / auth codes after a 200). Report it back, so the account
           * is cooled down and the NEXT request fails over instead of selecting a
           * flagged account again — and so the failure is not silently a success.
           */
          if (!cancelled && attempt && isAccountSpecific(error)) markFailure(attempt.account.id, error)
          /**
           * A rejected continuation is recoverable INSIDE this turn: `710020202`
           * covers both "the thread expired or was deleted" and "the body was
           * refused", and either way the answer is the same — forget the thread
           * and resend the full, fitted transcript as a fresh conversation.
           *
           * Only while nothing has streamed: a half-written answer must not
           * double up, and an acknowledgement means the thread is fine.
           */
          const nothingStreamed = textIndex < 0 && reasoningIndex < 0 && !conversationId && !finished
          if (!cancelled && !retried && useContinuation && nothingStreamed && isInvalidParamError(error)) {
            retried = true
            await this.forgetThread(key)
            useContinuation = false
            current = outgoing()
            this.lastPrompt = { bytes: current.bytes, limit: DOUBAO_MAX_PROMPT_BYTES, at: Date.now() }
            releaseAttempt(attempt?.result)
            attempt = undefined
            attempt = await openTurn(false, current.prompt)
            continue
          }
          // Whatever already streamed stays visible; the failure is reported as
          // the finish reason so the harness shows it on the turn.
          // After a continuation has been retried as a fresh conversation, the
          // only thing left that can answer "common invalid param" is the body
          // itself — which is exactly the overflow the harness knows how to
          // compact for.
          const overflow = !cancelled && isInvalidParamError(error)
          const failure = overflow
            ? { code: 'CONTEXT_WINDOW_EXCEEDED', message: promptTooLargeMessage(current.bytes) }
            : toFailure(error)
          if (!retried && useContinuation) {
            const refusal = !cancelled
              && (isAuthError(error) || isChallengeError(error) || isRateLimitError(error) || isRiskError(error))
            if (!refusal) await dropDoubtfulThread(cancelled ? 'aborted' : 'failed')
          }
          if (reasoningOpen) {
            yield { type: 'block-end', index: reasoningIndex, block: { type: 'reasoning', text: reasoning } }
            reasoningOpen = false
          }
          if (textOpen) {
            yield { type: 'block-end', index: textIndex, block: { type: 'text', text: answer } }
            textOpen = false
          }
          yield* finishWith(cancelled
            ? { kind: 'aborted', failure: { code: 'aborted', message: '已取消。' } }
            : { kind: 'error', failure })
          return
        }
        break
      }

      /**
       * A stream that ends without either end marker was cut off (a dropped
       * connection, a proxy closing on idle). Emitting `stop` here would record
       * a successful turn whose answer is missing its tail, so it is reported as
       * a failure — and the thread is NOT remembered, so the next turn resends
       * the whole transcript instead of appending to a broken one.
       */
      if (!finished && !options.signal?.aborted) {
        await dropDoubtfulThread('truncated')
        if (reasoningOpen) {
          yield { type: 'block-end', index: reasoningIndex, block: { type: 'reasoning', text: reasoning } }
          reasoningOpen = false
        }
        if (textOpen) {
          yield { type: 'block-end', index: textIndex, block: { type: 'text', text: answer } }
          textOpen = false
        }
        this.lastTurn = {
          continuation: useContinuation,
          conversation: conversationId ? `${conversationId.slice(0, 6)}…` : '',
          account: attempt.account.id.slice(0, 4),
          sent: current.messages.length,
          dropped: current.dropped,
          truncated: true,
          bytes: current.bytes,
          at: Date.now(),
        }
        yield* finishWith({
          kind: 'error',
          failure: {
            code: 'upstream_truncated',
            message: '豆包返回的回复不完整（事件流在没有结束标记的情况下中断）。请重试。',
          },
        })
        return
      }

      // The thread is only worth remembering when the server actually rode it to
      // an end; a cancelled or truncated turn would poison the next continuation.
      if (conversationId && finished && !options.signal?.aborted) {
        await this.rememberThread(key, conversationId, options.messages.length + 1, fingerprint, attempt.account.id)
      }
      this.lastTurn = {
        continuation: useContinuation,
        conversation: conversationId ? `${conversationId.slice(0, 6)}…` : '',
        account: attempt.account.id.slice(0, 4),
        sent: current.messages.length,
        dropped: current.dropped,
        truncated: current.truncated,
        bytes: current.bytes,
        credit,
        at: Date.now(),
      }

      // A text tool envelope is the upstream's function-calling channel: replace
      // the answer text with real tool-call blocks when it parses.
      const envelope = options.tools?.length ? parseToolEnvelope(answer, options.tools) : undefined
      if (!envelope && holding && held) {
        // Not an envelope after all: release the prose that was held back.
        holding = false
        const start = open('text')
        if (start) yield start
        yield { type: 'text-delta', index: textIndex, text: held }
        held = ''
      }
      if (envelope) {
        // The held JSON was never user-visible; nothing to end.
        held = ''
        if (textOpen) {
          yield { type: 'block-end', index: textIndex, block: { type: 'text', text: answer } }
          textOpen = false
        }
        let callIndex = textIndex + 1
        for (const call of envelope.calls) {
          const id = `call_${Math.random().toString(36).slice(2, 12)}`
          yield { type: 'block-start', index: callIndex, blockType: 'tool-call' }
          yield { type: 'block-end', index: callIndex, block: { type: 'tool-call', id, name: call.name, arguments: call.arguments } }
          callIndex++
        }
        if (reasoningOpen) {
          yield { type: 'block-end', index: reasoningIndex, block: { type: 'reasoning', text: reasoning } }
          reasoningOpen = false
        }
        yield* finishWith({ kind: 'tool-calls' })
        return
      }

      if (reasoningOpen) {
        yield { type: 'block-end', index: reasoningIndex, block: { type: 'reasoning', text: reasoning } }
        reasoningOpen = false
      }
      if (textOpen) {
        yield { type: 'block-end', index: textIndex, block: { type: 'text', text: answer } }
        textOpen = false
      }
      if (!textOpen && !reasoningOpen && !answer && !reasoning && !finished) {
        yield* finishWith({ kind: 'error', failure: { code: 'upstream_empty', message: '豆包没有返回任何内容。' } })
        return
      }
      yield* finishWith(
        options.signal?.aborted
          ? { kind: 'aborted', failure: { code: 'aborted', message: '已取消。' } }
          : { kind: 'stop' },
      )
    } finally {
      releaseAttempt(attempt?.result)
    }
  }
}

const LEVEL_OF = { low: '3', medium: '4', high: '5', xhigh: '6', max: '7' }

/** Fences and object starts a tool envelope can begin with. */
const ENVELOPE_PREFIXES = ['```json', '```JSON', '```', '{']

/**
 * Whether some text could still be the beginning of a tool envelope.
 *
 * True only while the text is a prefix of one of the accepted starts, or is
 * whitespace, or already begins with `{` (an object may be long before it
 * parses). Anything else is prose and can be streamed immediately.
 */
function mayBeEnvelope(text) {
  const trimmed = text.replace(/^\s+/, '')
  if (trimmed === '') return true
  for (const prefix of ENVELOPE_PREFIXES) {
    if (prefix.startsWith(trimmed) || trimmed.startsWith(prefix)) return true
  }
  return false
}

/**
 * The directory the upstream is told this work runs in.
 *
 * 豆包 wants a workspace path for its sandbox parameters; the session's own
 * directory is the honest answer, and an empty string is what the client itself
 * sends when a task has no folder.
 */
function workspaceOf(ctx, options) {
  try {
    const sessionId = options.sessionId
    if (!sessionId) return ''
    // `workingDirectory.get()` takes a live Session, not an id. The session
    // registry is the way from one to the other; the host's own fallback is
    // the cwd the header recorded.
    const session = ctx.get('sessions')?.get?.(sessionId)
    const working = ctx.get('workingDirectory')
    if (session && working?.get) {
      const dir = working.get(session)
      if (typeof dir === 'string' && dir) return dir
    }
    const cwd = session?.header?.cwd
    if (typeof cwd === 'string' && cwd) return cwd
  } catch { /* fall back to the configured value */ }
  return ''
}

function nextIndex(current, other) {
  return Math.max(current, other) + 1
}

function findModelOrThrow(state, id) {
  const model = effectiveModels(state).find((row) => row.key === id)
  if (!model) {
    throw upstreamFail(`当前目录里没有模型 ${id}，请刷新模型目录后再试。`, 'unknown_model')
  }
  if (model.needUpgrade) {
    throw upstreamFail(`模型 ${model.name} 需要升级订阅后才能使用。`, 'need_upgrade')
  }
  return model
}

function describe(model) {
  const bits = []
  if (model.window > 0) bits.push(`上下文 ${Math.round(model.window / 1000)}K`)
  if (model.levels.length) bits.push(`推理档位 ${model.levels.join('/')}`)
  if (model.rateText) bits.push(model.rateText)
  return bits.join(' · ')
}

function upstreamFail(message, code) {
  const error = new Error(message)
  error.code = code
  return error
}

/** Whether the upstream rejected the request parameters themselves. */
function isInvalidParamError(error) {
  return error instanceof UpstreamError && error.code === '710020202'
}

/**
 * The sentence for an oversized prompt.
 *
 * The English marker is load-bearing: the host classifies a context overflow by
 * matching provider wording, and a purely Chinese sentence matches none of its
 * patterns — the failure would reach the user unclassified even though the
 * cause is known exactly.
 */
function promptTooLargeMessage(bytes) {
  const size = bytes >= DOUBAO_MAX_PROMPT_BYTES
    ? `这次请求的提示词有 ${bytes} 字节，超过豆包 ${DOUBAO_MAX_PROMPT_BYTES} 字节（256 KiB）的请求体上限`
    : `豆包拒绝了这次请求的请求体（提示词 ${bytes} 字节，上限 ${DOUBAO_MAX_PROMPT_BYTES} 字节）`
  return `context window exceeded: ${size}。请压缩上下文（或新建对话、缩短单条消息）后重试。`
}

/**
 * The iteration thrown before the call, so no quota is spent on a doomed body.
 *
 * The `failure` snapshot is what makes this recoverable: the runtime only
 * trusts a harness-owned code, or an own `failure` payload whose code matches
 * the error's own `code` — a plain `.code` on a foreign Error becomes
 * `UNKNOWN`, the compaction listener never sees the overflow, and the turn
 * dies instead of compacting and retrying.
 */
function promptTooLargeError(bytes) {
  const message = promptTooLargeMessage(bytes)
  const error = new Error(message)
  error.code = 'CONTEXT_WINDOW_EXCEEDED'
  error.failure = { code: 'CONTEXT_WINDOW_EXCEEDED', message }
  return error
}

/**
 * The failure object for a finish chunk.
 *
 * Every chunk the harness receives is checked for lossless JSON before it is
 * recorded, and a single `undefined` property fails that check with "Assistant
 * stream chunk must be losslessly JSON-serializable" — which hides the real
 * upstream error. So fields are only added when they carry a JSON value: an
 * upstream error has a code and a message, but only sometimes an HTTP status.
 */
/**
 * Upstream failure kinds and codes mapped onto the harness's own failure codes.
 *
 * The host's retry policy and its "sign in again" affordances key off these
 * codes; a private vocabulary would make every failure look like UNKNOWN. The
 * family is coarse on purpose: the Chinese message stays precise, the code only
 * tells the harness which recovery path applies. Risk control and a manual
 * challenge map to AUTH because neither is retryable and both need the user.
 */
const FAILURE_CODE_BY_KIND = {
  auth: 'AUTH',
  challenge: 'AUTH',
  risk: 'AUTH',
  'rate-limit': 'RATE_LIMIT',
  'invalid-param': 'INVALID_REQUEST',
}

const FAILURE_CODE_BY_CODE = {
  upstream_timeout: 'TIMEOUT',
  network_error: 'TRANSPORT',
  upstream_empty: 'EMPTY_RESPONSE',
  upstream_truncated: 'MALFORMED_RESPONSE',
}

function toFailure(error) {
  const failure = {}
  if (error instanceof UpstreamError) {
    failure.code = FAILURE_CODE_BY_KIND[error.kind]
      ?? FAILURE_CODE_BY_CODE[error.code]
      ?? String(error.code ?? 'upstream_error')
    failure.message = String(error.message ?? '豆包调用失败。')
    if (typeof error.status === 'number' && Number.isFinite(error.status)) failure.status = error.status
    return failure
  }
  const code = error?.code
  failure.code = typeof code === 'string' || typeof code === 'number' ? String(code) : 'upstream_error'
  failure.message = typeof error?.message === 'string' && error.message ? error.message : '豆包调用失败。'
  return failure
}
