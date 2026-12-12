/**
 * Read the telemetry the upstream attaches to its own frames.
 *
 * Three unrelated readings ride in the same `ext` bag on a message or a patch:
 *  - `context_window_usage` — how full the model's window is, broken down by
 *    system prompt / messages / skills / tools. Occupancy, not billing.
 *  - `token_usage` (or plain `usage`) — billable prompt/completion tokens.
 *  - `commerce_usage_data_v1` — the credit figure shown in the client's own
 *    usage panel, as display copy ("1234 积分") rather than a number.
 *
 * The plugin keeps the latest reading per (account, model) in memory and hands
 * the token half to the harness as chunk `usage`, so the turn's own token meter
 * reflects what upstream actually charged instead of a local estimate.
 */

const MAX_TEXT = 120

/**
 * Find the `ext` bag on a frame, wherever this event shape puts it.
 *
 * The three carriers are a stream message (`content.ext`), a full message
 * (`message.ext`), and a patch op (`patch_value.ext`).
 */
export function extOf(data) {
  if (!data || typeof data !== 'object') return undefined
  const direct = data.content?.ext
  if (isObject(direct)) return direct
  const message = data.message?.ext
  if (isObject(message)) return message
  for (const patch of Array.isArray(data.patch_op) ? data.patch_op : []) {
    const value = patch?.patch_value?.ext
    if (isObject(value)) return value
  }
  return undefined
}

/** Only named, non-negative integers are trusted as counters. */
function counter(value) {
  const parsed = typeof value === 'string' && value.trim() ? Number(value) : value
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function parseMaybeJson(value) {
  if (typeof value !== 'string') return value
  try { return JSON.parse(value) } catch { return undefined }
}

/** Context occupancy, with the total derived only when it is safe to add. */
export function readContextWindow(ext) {
  const raw = isObject(ext?.context_window_usage) ? ext.context_window_usage : undefined
  if (!raw) return undefined
  const map = [
    ['system_prompt', 'systemPrompt'],
    ['messages', 'messages'],
    ['skills', 'skills'],
    ['tools', 'tools'],
    ['total_window_size', 'totalWindowSize'],
  ]
  const out = {}
  for (const [source, target] of map) {
    const value = counter(raw[source])
    if (value !== undefined) out[target] = value
  }
  const components = ['systemPrompt', 'messages', 'skills', 'tools']
  if (components.every((key) => key in out)) {
    let total = 0
    for (const key of components) {
      if (out[key] > Number.MAX_SAFE_INTEGER - total) { total = undefined; break }
      total += out[key]
    }
    if (total !== undefined) out.totalUsed = total
  }
  return Object.keys(out).length ? out : undefined
}

/**
 * Billable tokens, normalised to the harness' `TokenUsage`.
 *
 * The host's counts are DISJOINT: `inputTokens` excludes anything cached, with
 * cache reads/writes reported on their own (billed input = the sum of the
 * three). 豆包 folds cache hits into its prompt total, so the cached share is
 * subtracted back out — a folded total in `inputTokens` would double-bill the
 * cache on every turn.
 *
 * Both spellings arrive in the wild (`input_tokens`/`prompt_tokens`), and a
 * partial reading is still worth reporting: the harness shows whichever half it
 * has rather than a zero.
 */
export function readTokenUsage(ext) {
  const raw = parseMaybeJson(ext?.token_usage ?? ext?.usage)
  if (!isObject(raw)) return undefined
  const inputTotal = counter(raw.input_tokens ?? raw.prompt_tokens)
  const output = counter(raw.output_tokens ?? raw.completion_tokens)
  if (inputTotal === undefined && output === undefined) return undefined
  const cacheRead = counter(raw.cache_read_tokens ?? raw.cached_tokens ?? raw.prompt_tokens_details?.cached_tokens)
  const cacheWrite = counter(raw.cache_write_tokens ?? raw.cache_creation_tokens)
  const usage = {}
  if (inputTotal !== undefined) usage.inputTokens = Math.max(0, inputTotal - (cacheRead ?? 0) - (cacheWrite ?? 0))
  if (output !== undefined) usage.outputTokens = output
  if (cacheRead !== undefined) usage.cacheReadTokens = cacheRead
  if (cacheWrite !== undefined) usage.cacheWriteTokens = cacheWrite
  const reasoning = counter(raw.reasoning_tokens ?? raw.output_tokens_details?.reasoning_tokens)
  if (reasoning !== undefined) usage.reasoningTokens = reasoning
  const total = counter(raw.total_tokens)
    ?? (inputTotal !== undefined && output !== undefined ? inputTotal + output : undefined)
  if (total !== undefined) usage.totalTokens = total
  return Object.keys(usage).length ? usage : undefined
}

/**
 * Text-density token estimate for a stream that reports no usage at all.
 *
 * 豆包工作's free plan disables the commerce/token fields on the response, so
 * the harness meter would stay empty forever. A CJK character is worth roughly
 * one token and everything else about a quarter; that is close enough for a
 * DISPLAY number and is never used for billing. The caller labels it as an
 * estimate so nobody mistakes it for an upstream reading.
 */
const CJK_CHAR = /[\u2E80-\u303F\u3400-\u9FFF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFFEF]/

export function estimateTokens(text) {
  if (typeof text !== 'string' || text === '') return 0
  let cjk = 0
  let other = 0
  for (const char of text) {
    if (CJK_CHAR.test(char)) cjk += 1
    else other += 1
  }
  return Math.round(cjk + other / 4)
}

/**
 * The credit reading, as display copy.
 *
 * The client prints it as "积分 123"; only a parseable number becomes a
 * harness `credit`, so the turn's credit column is never fed a string it would
 * have to guess at.
 */
export function readCredit(ext) {
  const raw = parseMaybeJson(ext?.commerce_usage_data_v1)
  if (!isObject(raw)) return undefined
  // Seen both as an object and as a one-item array across client versions.
  const summary = Array.isArray(raw.summary) ? raw.summary[0] : raw.summary
  const label = String(summary?.label ?? '').slice(0, MAX_TEXT)
  const value = String(summary?.value ?? '').slice(0, MAX_TEXT)
  if (!label && !value) return undefined
  const number = Number(String(summary?.value ?? '').replace(/[^0-9.]/g, ''))
  return {
    label,
    value,
    ...Number.isFinite(number) && number >= 0 ? { credit: number } : {},
  }
}

/** Everything one `ext` bag carries, or undefined when it carries nothing. */
export function readExt(ext) {
  if (!isObject(ext)) return undefined
  const contextWindow = readContextWindow(ext)
  const tokenUsage = readTokenUsage(ext)
  const credit = readCredit(ext)
  if (!contextWindow && !tokenUsage && !credit) return undefined
  return { contextWindow, tokenUsage, credit }
}

/* ------------------------------------------------------------------------- *
 * The in-memory reading store
 * ------------------------------------------------------------------------- */

const MAX_ROWS = 64
/** @type {Map<string, object>} */
const rows = new Map()

const keyOf = (accountId, modelKey) => `${accountId || 'default'}|${modelKey || 'default'}`

/** Remember the latest reading for this account and model. */
export function noteTelemetry(accountId, modelKey, reading) {
  if (!reading) return
  const key = keyOf(accountId, modelKey)
  const previous = rows.get(key) ?? {}
  rows.set(key, {
    accountId: accountId || '',
    model: modelKey || '',
    contextWindow: reading.contextWindow ?? previous.contextWindow,
    tokenUsage: reading.tokenUsage ?? previous.tokenUsage,
    credit: reading.credit ?? previous.credit,
    updatedAt: Date.now(),
  })
  // The map is a read-out for diagnostics, not a history: drop the oldest row
  // once it grows past the cap so a long-lived process cannot accumulate them.
  if (rows.size > MAX_ROWS) {
    for (const oldest of rows.keys()) {
      rows.delete(oldest)
      if (rows.size <= MAX_ROWS) break
    }
  }
}

/** The reading for one account/model, or for the given account's newest. */
export function telemetrySnapshot({ accountId, modelKey } = {}) {
  if (accountId && modelKey) return rows.get(keyOf(accountId, modelKey))
  if (accountId) {
    let newest
    for (const row of rows.values()) {
      if (row.accountId !== accountId) continue
      if (!newest || row.updatedAt > newest.updatedAt) newest = row
    }
    return newest
  }
  let latest
  for (const row of rows.values()) {
    if (!latest || row.updatedAt > latest.updatedAt) latest = row
  }
  return latest
}

/**
 * Every reading held, newest first.
 *
 * `telemetrySnapshot` answers "what is the latest number" for the turn meter;
 * the diagnostics page instead wants the whole small table, so it can show
 * each account and model separately.
 */
export function telemetryRows() {
  return [...rows.values()].sort((a, b) => b.updatedAt - a.updatedAt)
}

/** Count of records held, for the diagnostics page. */
export function telemetrySize() {
  return rows.size
}

export function clearTelemetry() {
  rows.clear()
}
