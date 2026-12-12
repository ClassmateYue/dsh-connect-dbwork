/**
 * Render DSH messages into the single prompt string 豆包工作 accepts.
 *
 * The work-mode endpoint takes one text block per turn, so the whole
 * conversation is serialized: a system section, then a role-labelled transcript,
 * then any tool contract. Images travel separately as attachments, so they are
 * described in the transcript only as placeholders.
 */
export function renderPrompt({ messages, system, tools, continuation = false, omitted = 0 }) {
  const systems = []
  if (typeof system === 'string' && system.trim()) systems.push(system.trim())
  const transcript = []
  for (const message of messages ?? []) {
    const role = message?.role
    if (role === 'system' || role === 'developer') {
      const text = textOf(message)
      if (text) systems.push(text)
      continue
    }
    if (role === 'user') {
      const text = textOf(message)
      if (text) transcript.push(`User: ${text}`)
      continue
    }
    if (role === 'assistant') {
      const text = textOf(message)
      const calls = []
      for (const block of blocksOf(message)) {
        if (block?.type === 'tool-call' && block.name) {
          calls.push(`${block.name}(${trimArguments(block.arguments)})`)
        }
      }
      const parts = []
      if (text) parts.push(text)
      if (calls.length) parts.push(`[tool calls] ${calls.join('; ')}`)
      if (parts.length) transcript.push(`Assistant: ${parts.join('\n')}`)
      continue
    }
    if (role === 'tool') {
      const text = textOf(message)
      transcript.push(`Tool result: ${text || '(empty)'}`)
    }
  }
  if (omitted > 0) {
    transcript.unshift(`(更早的 ${omitted} 条对话因长度限制已省略)`)
  }
  const body = transcript.join('\n\n')
  const toolContract = tools?.length ? renderToolContract(tools) : ''
  // A continuation sends only this turn's new material: the instructions and
  // the earlier turns already live on the server's side of the thread. Re-sending
  // them would defeat the whole point (and would re-hit the byte ceiling).
  const head = continuation || !systems.length ? '' : `System instructions:\n${systems.join('\n\n')}`
  const middle = toolContract
  const tail = body ? `Conversation:\n${body}` : ''
  return [head, middle, tail].filter(Boolean).join('\n\n')
}

function blocksOf(message) {
  const content = message?.content
  return Array.isArray(content) ? content : []
}

function textOf(message) {
  const content = message?.content
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (block?.type === 'text' && typeof block.text === 'string') parts.push(block.text)
    else if (block?.type === 'reasoning' && typeof block.text === 'string' && block.text.trim()) {
      // Keep the model's own prior thinking out of the transcript: the upstream
      // generates fresh thinking per call and replaying it reads as narration.
      continue
    } else if (block?.type === 'image') parts.push('[image attached]')
    else if (block?.type === 'file') parts.push(`[file: ${block.attachment?.name ?? 'attachment'}]`)
  }
  return parts.join('\n').trim()
}

function trimArguments(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return ''
  const compact = raw.replace(/\s+/g, ' ').trim()
  return compact.length > 400 ? `${compact.slice(0, 400)}…` : compact
}

/**
 * The tool bridge contract.
 *
 * 豆包工作 has no native function-calling channel, so tool use is a text
 * protocol: the definitions are described here and the model must answer with a
 * single JSON envelope. The adapter validates the envelope before turning it
 * into tool-call blocks, so a malformed answer surfaces as text rather than as a
 * broken tool call.
 */
export function renderToolContract(tools) {
  const lines = [
    'You can call the tools below. When you need one, reply with ONLY this JSON object and nothing else:',
    '{"tool_calls":[{"name":"<tool name>","arguments":{...}}]}',
    'Rules:',
    '- At most 4 calls per reply; all in the same `tool_calls` array.',
    '- `arguments` must be a JSON object matching that tool\'s parameter schema.',
    '- Do not wrap the JSON in Markdown fences, and do not add prose before or after it.',
    '- When no tool is needed, answer normally in plain text.',
    '',
    'Available tools:',
  ]
  for (const tool of tools) {
    lines.push(`### ${tool.name}`)
    if (tool.description) lines.push(tool.description.trim())
    lines.push(`Parameters (JSON Schema): ${JSON.stringify(tool.parameters ?? { type: 'object', properties: {} })}`)
    lines.push('')
  }
  return lines.join('\n').trim()
}

/**
 * Pull a tool-call envelope out of an answer.
 * @returns {{calls: {name: string, arguments: string}[], rest: string} | undefined}
 */
export function parseToolEnvelope(text, tools) {
  if (typeof text !== 'string' || !text.trim()) return undefined
  const allowed = new Set((tools ?? []).map((tool) => tool.name))
  const candidates = []
  const trimmed = text.trim()
  candidates.push(trimmed)
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced) candidates.push(fenced[1].trim())
  const firstBrace = trimmed.indexOf('{')
  const lastBrace = trimmed.lastIndexOf('}')
  if (firstBrace >= 0 && lastBrace > firstBrace) candidates.push(trimmed.slice(firstBrace, lastBrace + 1))
  for (const candidate of candidates) {
    let parsed
    try { parsed = JSON.parse(candidate) } catch { continue }
    const raw = Array.isArray(parsed?.tool_calls) ? parsed.tool_calls : []
    if (!raw.length) continue
    const calls = []
    for (const call of raw.slice(0, 4)) {
      const name = String(call?.name ?? '')
      if (!allowed.has(name)) return undefined
      let args = call?.arguments
      if (typeof args === 'string') {
        try { args = JSON.parse(args) } catch { return undefined }
      }
      if (args === undefined || args === null) args = {}
      if (typeof args !== 'object' || Array.isArray(args)) return undefined
      calls.push({ name, arguments: JSON.stringify(args) })
    }
    if (!calls.length) continue
    return { calls }
  }
  return undefined
}

/**
 * Room under the 256 KiB request-body ceiling for the JSON envelope, headers and
 * the ids the plugin adds around the prompt. Measured on the body, not on the
 * prompt: the prompt is the only unbounded field, so leaving a fixed margin is
 * enough.
 */
export const PROMPT_BUDGET_BYTES = 236_000

/**
 * Fit the outgoing prompt under the byte ceiling by dropping the OLDEST turns.
 *
 * Compaction reasons in TOKENS against the declared window; 豆包 rejects on the
 * UTF-8 BYTES of the finished body — and the body also carries the tool
 * contract, which is invisible to the token meter. So a session can sit
 * comfortably under the token threshold and still be rejected. This is the
 * backstop that turns "every long turn fails" into "the oldest turns are
 * omitted", and it always keeps the final message, because that is the turn
 * being answered.
 *
 * Dropping is announced in the prompt itself: a silently shortened transcript
 * makes the model answer as if it had seen everything.
 *
 * @returns {{messages: any[], dropped: number, truncated: boolean, bytes: number, prompt: string}}
 */
export function fitUnderBudget({ messages, system, tools, continuation = false, budget = PROMPT_BUDGET_BYTES }) {
  const list = Array.isArray(messages) ? messages : []
  const render = (candidate, omitted) => renderPrompt({
    messages: candidate,
    system,
    tools,
    continuation,
    omitted,
  })
  const measure = (candidate, omitted) => Buffer.byteLength(render(candidate, omitted), 'utf8')

  if (list.length === 0) {
    const prompt = render([], 0)
    return { messages: [], dropped: 0, truncated: false, bytes: Buffer.byteLength(prompt, 'utf8'), prompt }
  }
  if (measure(list, 0) <= budget) {
    const prompt = render(list, 0)
    return { messages: list, dropped: 0, truncated: false, bytes: Buffer.byteLength(prompt, 'utf8'), prompt }
  }

  // Newest-first growth: keep the tail, add older turns while it still fits.
  let keep = 1
  while (keep < list.length) {
    const dropped = list.length - keep - 1
    if (measure(list.slice(dropped), dropped) > budget) break
    keep += 1
  }
  const dropped = list.length - keep
  const kept = list.slice(dropped)
  if (measure(kept, dropped) <= budget) {
    const prompt = render(kept, dropped)
    return { messages: kept, dropped, truncated: false, bytes: Buffer.byteLength(prompt, 'utf8'), prompt }
  }

  // A single message is still over budget: clip its text, keeping the tail —
  // the end of the last message is what the turn is about. The measurement is
  // in BYTES but the cut is in CHARACTERS, so the amount to cut is estimated
  // from this message's own bytes-per-character ratio first: subtracting the
  // byte overshoot as if it were a char count deletes the ENTIRE message for
  // Chinese text (3 bytes per character), leaving the model with nothing to
  // answer. The ratio is only an estimate (the fixed overhead does not shrink
  // with the cut), so the result is measured and shrunk until it really fits.
  const last = kept[kept.length - 1]
  const text = textOf(last)
  const fixedBytes = measure([{ ...last, content: '' }], dropped)
  const textBytes = Math.max(1, measure(kept, dropped) - fixedBytes)
  const allowed = Math.max(0, budget - fixedBytes)
  const CLIPPED_HEAD = '[较长的消息因长度限制已截掉开头]\n'
  const head = allowed > Buffer.byteLength(CLIPPED_HEAD, 'utf8') ? CLIPPED_HEAD : ''
  const budgetForText = Math.max(0, allowed - Buffer.byteLength(head, 'utf8'))
  const bytesPerChar = textBytes / Math.max(1, text.length)
  let chars = Math.min(text.length, Math.floor((text.length * budgetForText) / textBytes))
  let clipped = { ...last, content: head + text.slice(text.length - chars) }
  let measured = measure([clipped], dropped)
  // Refine with the measured excess: 0.85-of-the-remainder shrinking would
  // throw away tens of kilobytes that would still have fit.
  for (let guard = 0; guard < 12 && measured > budget && chars > 1; guard += 1) {
    const step = Math.max(1, Math.ceil((measured - budget + 256) / Math.max(0.5, bytesPerChar)))
    chars = Math.max(1, chars - step)
    clipped = { ...last, content: head + text.slice(text.length - chars) }
    measured = measure([clipped], dropped)
  }
  const prompt = render([clipped], dropped)
  return {
    messages: [clipped],
    dropped: Math.max(dropped, 0),
    truncated: true,
    bytes: Buffer.byteLength(prompt, 'utf8'),
    prompt,
  }
}
