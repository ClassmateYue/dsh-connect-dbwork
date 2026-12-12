/**
 * Conversation continuity for 豆包工作.
 *
 * 豆包's client sends ONE new message per turn plus the `conversation_id` the
 * server handed back last time; the history lives on the server. This plugin
 * used to do the opposite — re-flatten the whole transcript into a single
 * prompt every turn — which meant every request carried the entire history and
 * eventually hit the 256 KiB request-body ceiling, so the model's real window
 * could never be used.
 *
 * The harness is stateless and always hands over the full transcript, so
 * continuity has to be INFERRED. The rule: two requests belong to one
 * conversation when the FIRST user message is identical and the transcript has
 * GROWN. That is exactly the shape of "same chat, one more turn". A new chat
 * that happens to open with the same words reuses a thread harmlessly (it is
 * dropped on TTL, and a rejected continuation falls back to a fresh
 * conversation within the same turn).
 *
 * Any doubt (different opening, same length, shorter transcript, changed
 * system prompt or tool set) starts a NEW conversation. That was the old
 * behaviour and it is never worse than wrongly appending to a stranger's
 * thread.
 *
 * @module dsh-connect-dbwork/session
 */
import { createHash } from 'node:crypto'

/** A conversation nobody touched for this long is dropped from the table. */
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000

/** Hard cap so a long-lived host cannot grow the table without bound. */
export const SESSION_MAX_ENTRIES = 256

/** Flatten one message's content into the text the transcript will carry. */
function textOf(message) {
  const content = message?.content
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (block?.type === 'text' && typeof block.text === 'string') parts.push(block.text)
    else if (block?.type === 'image') parts.push('[image attached]')
    else if (block?.type === 'file') parts.push(`[file: ${block.attachment?.name ?? 'attachment'}]`)
  }
  return parts.join('\n').trim()
}

/**
 * Stable key for a transcript's opening HUMAN turn.
 *
 * Keyed on the first `user` message rather than `messages[0]`: DSH opens with a
 * system prompt that is identical across unrelated chats, so keying on it would
 * collapse every conversation into one entry — and the next turn would be
 * appended to a stranger's thread. Hashed rather than stored, because the key
 * outlives a single request and user text has no business sitting in state.
 *
 * @returns {string | undefined} 32 hex chars, or undefined when there is no
 *   opening turn to key on.
 */
export function sessionKeyOf(messages) {
  if (!Array.isArray(messages) || messages.length === 0) return undefined
  const opening = messages.find((message) => message?.role === 'user') ?? messages[0]
  const text = textOf(opening).trim()
  if (!text) return undefined
  return createHash('sha256').update(`${opening?.role ?? 'user'}\u0000${text}`).digest('hex').slice(0, 32)
}

/**
 * Stable key for one harness conversation.
 *
 * The harness stamps every request with the SESSION it belongs to
 * (`GenerateOptions.sessionId`), and that is the only exact identity available:
 * it survives a transcript that opens with the same words as another chat, a
 * replayed opening turn, and a fork. The shape of the transcript is the
 * fallback for a host that does not stamp one.
 *
 * @param {{ sessionId?: unknown, messages?: unknown }} options
 * @returns {string | undefined}
 */
export function threadKeyOf({ sessionId, messages } = {}) {
  if (typeof sessionId === 'string' && sessionId.trim()) {
    return createHash('sha256').update(`session\u0000${sessionId.trim()}`).digest('hex').slice(0, 32)
  }
  return sessionKeyOf(messages)
}

/**
 * Fingerprint of the instructions the thread was opened with.
 *
 * The system prompt and the tool contract are attached to the opening turn and
 * then live only on the server's side of the thread. If either changes — a
 * different preset, a tool switched on, a different model family — the
 * remembered thread no longer matches what the harness wants, so the next turn
 * has to open a fresh conversation.
 */
export function instructionsFingerprint({ system, tools }) {
  const toolsDigest = (tools ?? [])
    .map((tool) => `${tool?.name ?? ''}:${JSON.stringify(tool?.parameters ?? {})}`)
    .join('\u0001')
  const text = `${typeof system === 'string' ? system : ''}\u0002${toolsDigest}`
  return createHash('sha256').update(text).digest('hex').slice(0, 32)
}

/** Whether a stored entry is still fresh. */
function fresh(entry, now) {
  return Number.isFinite(entry?.at) && now - entry.at <= SESSION_TTL_MS && typeof entry.conversationId === 'string' && entry.conversationId !== ''
}

/**
 * Drop stale entries and keep at most {@link SESSION_MAX_ENTRIES}.
 *
 * Mutates the given table (a state draft), oldest-last-used first, and returns
 * it so callers can chain a write.
 */
export function pruneSessions(sessions, now = Date.now()) {
  if (!sessions || typeof sessions !== 'object') return {}
  const entries = Object.entries(sessions)
    .filter(([, entry]) => fresh(entry, now))
    .sort((left, right) => (Number(right[1].at) || 0) - (Number(left[1].at) || 0))
  const kept = entries.slice(0, SESSION_MAX_ENTRIES)
  for (const key of Object.keys(sessions)) delete sessions[key]
  for (const [key, entry] of kept) sessions[key] = entry
  return sessions
}

/** The usable entry for `key`, or undefined. */
export function sessionFor(state, key) {
  if (!key) return undefined
  const entry = state?.sessions?.[key]
  return fresh(entry, Date.now()) ? entry : undefined
}

/**
 * Whether this request continues the remembered conversation.
 *
 * Requires a live entry, a strictly longer transcript, and unchanged
 * instructions. Equal length is a RE-RUN of the same turn (a retry or a
 * regeneration), which must not be appended to the server-side thread as if it
 * were new input.
 */
export function isContinuation(messages, entry, fingerprint) {
  if (!entry) return false
  if (!Array.isArray(messages)) return false
  if (messages.length <= entry.messageCount) return false
  if (entry.instructions && fingerprint && entry.instructions !== fingerprint) return false
  return true
}

/**
 * The messages a continuation must actually send.
 *
 * Everything before `messageCount` is already on the server. Slicing from the
 * intended index to the end also covers the harness resending an extra prior
 * message.
 */
export function continuationDelta(messages, entry) {
  if (!Array.isArray(messages) || !entry) return []
  const from = Math.min(Math.max(Number(entry.messageCount) || 0, 0), messages.length)
  return messages.slice(from)
}

/**
 * Record the thread the server issued after a completed turn.
 *
 * `messageCount` is the inbound length PLUS one: the server stores both sides,
 * while the transcript we remember ends at the message that was answered.
 * Without the `+1` the next turn would resend the answer as if it were new
 * input.
 */
export function rememberSession(sessions, key, { conversationId, messageCount, instructions, accountId, now = Date.now() }) {
  if (!key || typeof conversationId !== 'string' || conversationId === '') return sessions
  const table = sessions && typeof sessions === 'object' ? sessions : {}
  table[key] = {
    conversationId,
    messageCount: Number(messageCount) || 0,
    instructions: instructions ?? '',
    // Which account the server-side thread lives on. A thread is account
    // scoped: continuing it from another account would append to a stranger's
    // conversation, so the owning account is kept with the id.
    accountId: typeof accountId === 'string' ? accountId : '',
    at: now,
  }
  return pruneSessions(table, now)
}

/** Forget one thread, so the next turn opens a fresh conversation. */
export function forgetSession(sessions, key) {
  if (sessions && key && typeof sessions === 'object') delete sessions[key]
  return sessions
}

/** Read-only summary for `/diagnostics`. */
export function sessionStats(state) {
  const now = Date.now()
  const entries = Object.entries(state?.sessions ?? {}).filter(([, entry]) => fresh(entry, now))
  return {
    active: entries.length,
    ttlHours: SESSION_TTL_MS / (60 * 60 * 1000),
    maxEntries: SESSION_MAX_ENTRIES,
    conversations: entries
      .sort((left, right) => (Number(right[1].at) || 0) - (Number(left[1].at) || 0))
      .slice(0, 8)
      .map(([key, entry]) => ({
        key,
        conversation: `${String(entry.conversationId).slice(0, 6)}…`,
        account: entry.accountId ? `${String(entry.accountId).slice(0, 4)}…` : '',
        messages: entry.messageCount,
        ageMinutes: Math.round((now - (Number(entry.at) || now)) / 60000),
      })),
  }
}
