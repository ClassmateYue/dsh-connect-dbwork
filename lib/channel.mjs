/**
 * A FIFO gate around the chat upstream, counted PER STREAM KEY.
 *
 * The upstream serves one conversation stream PER ACCOUNT at a time: a second
 * completion opened while the first is still streaming interleaves frames on
 * that account and, in practice, gets one of them truncated. Two accounts are
 * independent, though, so the limit must be per key — a single global counter
 * serialises accounts that have nothing to do with each other, which shows up
 * as "豆包正忙" while a second account sits idle.
 *
 * The adapter passes `chat:<accountId>` as the key and takes a slot before
 * opening a stream; the release is called when the stream ends — cleanly, by an
 * error, or by the consumer walking away.
 *
 * A waiter that spends too long in the queue is refused instead of being parked
 * forever: the harness would rather show "豆包正忙" than a turn that silently
 * never starts. The refusal carries `code: DOUBAO_BUSY` so it reaches the turn
 * as an error the user can act on.
 */

const DEFAULT_MAX_CONCURRENT = 2
const DEFAULT_BUSY_WAIT_MS = 20_000

export class ChannelError extends Error {
  constructor(message, code) {
    super(message)
    this.name = 'ChannelError'
    this.code = code
  }
}

/**
 * @param {object} options
 * @param {number|(() => number)} options.maxConcurrent streams allowed at once PER KEY
 * @param {number|(() => number)} options.busyWaitMs how long a waiter may queue before being refused
 */
export function createChannel({ maxConcurrent, busyWaitMs } = {}) {
  // The settings page can change these while streams are running, so they are
  // read per acquisition instead of frozen at construction.
  const readLimit = () => clampInt(typeof maxConcurrent === 'function' ? maxConcurrent() : maxConcurrent, DEFAULT_MAX_CONCURRENT, 1, 8)
  const readWait = () => clampInt(typeof busyWaitMs === 'function' ? busyWaitMs() : busyWaitMs, DEFAULT_BUSY_WAIT_MS, 0, 120_000)

  let disposed = false
  /** @type {Map<string, number>} running streams per stream key */
  const active = new Map()
  /** @type {Array<{purpose: string, resolve: Function, reject: Function, timer?: any, signal?: AbortSignal, onAbort?: Function}>} */
  const queue = []
  const counters = { started: 0, completed: 0, busyRefusals: 0, aborted: 0, peak: 0 }

  const runningOf = (purpose) => active.get(purpose) ?? 0
  const totalRunning = () => {
    let sum = 0
    for (const value of active.values()) sum += value
    return sum
  }
  const canRun = (purpose) => !disposed && runningOf(purpose) < readLimit()

  /**
   * Take a slot. Resolves with a release function; call it exactly once, and
   * never after the stream has already ended.
   */
  function acquire(purpose = 'chat', { signal } = {}) {
    if (disposed) {
      return Promise.reject(new ChannelError('豆包连接通道已关闭。', 'DOUBAO_CHANNEL_DISPOSED'))
    }
    if (signal?.aborted) return Promise.reject(abortError())

    return new Promise((resolve, reject) => {
      const waiter = { purpose, resolve, reject, signal }
      if (canRun(purpose)) {
        admit(waiter)
        return
      }
      const wait = readWait()
      if (wait <= 0) {
        counters.busyRefusals += 1
        reject(busyError(0, queue.length))
        return
      }
      // Deliberately not unref'd: the only thing a queued turn is waiting for
      // is this timer, and an unref'd one lets a quiet event loop exit before
      // the refusal is ever delivered. `dispose` clears it on unload.
      waiter.timer = setTimeout(() => {
        drop(waiter)
        counters.busyRefusals += 1
        reject(busyError(wait, queue.length))
      }, wait)
      if (signal) {
        waiter.onAbort = () => {
          if (!drop(waiter)) return
          counters.aborted += 1
          reject(abortError())
        }
        signal.addEventListener('abort', waiter.onAbort, { once: true })
      }
      queue.push(waiter)
    })
  }

  /** Admit one waiter: count the slot and hand over its release. */
  function admit(waiter) {
    active.set(waiter.purpose, runningOf(waiter.purpose) + 1)
    counters.started += 1
    counters.peak = Math.max(counters.peak, totalRunning())
    waiter.resolve(makeRelease(waiter.purpose))
  }

  /** Remove a waiter from the queue; false when it already left. */
  function drop(waiter) {
    const at = queue.indexOf(waiter)
    if (at < 0) return false
    queue.splice(at, 1)
    if (waiter.timer) clearTimeout(waiter.timer)
    detach(waiter)
    return true
  }

  /**
   * The release handed to whoever took the slot.
   *
   * Defined here rather than inside `acquire` because `pump` resolves waiters
   * too: a closure local to one promise would be invisible to it.
   */
  function makeRelease(purpose) {
    let released = false
    return function release() {
      if (released) return
      released = true
      active.set(purpose, Math.max(0, runningOf(purpose) - 1))
      counters.completed += 1
      pump()
    }
  }

  function detach(waiter) {
    if (waiter.signal && waiter.onAbort) {
      waiter.signal.removeEventListener('abort', waiter.onAbort)
    }
  }

  function pump() {
    if (disposed) return
    // Scan the whole queue: a full key must not block waiters of another key
    // behind it.
    for (let index = 0; index < queue.length;) {
      const waiter = queue[index]
      if (!canRun(waiter.purpose)) {
        index += 1
        continue
      }
      queue.splice(index, 1)
      if (waiter.timer) clearTimeout(waiter.timer)
      detach(waiter)
      // A waiter cancelled between dequeue and resolve must not consume a slot.
      if (waiter.signal?.aborted) {
        counters.aborted += 1
        waiter.reject(abortError())
        continue
      }
      admit(waiter)
    }
  }

  function snapshot() {
    return {
      maxConcurrent: readLimit(),
      busyWaitMs: readWait(),
      running: totalRunning(),
      queued: queue.length,
      // Per-key occupancy: `chat:<account>` entries show which accounts are
      // actually streaming right now.
      keys: Object.fromEntries(active),
      ...counters,
    }
  }

  /** Refuse everything still waiting; used when the plugin unloads. */
  function dispose() {
    disposed = true
    const pending = queue.splice(0)
    for (const waiter of pending) {
      if (waiter.timer) clearTimeout(waiter.timer)
      detach(waiter)
      waiter.reject(new ChannelError('豆包连接通道已关闭。', 'DOUBAO_CHANNEL_DISPOSED'))
    }
  }

  return { acquire, snapshot, dispose, maxConcurrent: readLimit(), busyWaitMs: readWait() }
}

function busyError(waitedMs, queued) {
  const error = new ChannelError(
    waitedMs > 0
      ? `豆包正忙：等待 ${Math.round(waitedMs / 1000)} 秒仍未拿到并发名额（排队 ${queued} 个）。请稍后再发。`
      : '豆包正忙：该账号同时进行的对话已达上限，请等当前回复结束后再发。',
    'DOUBAO_BUSY',
  )
  error.queued = queued
  error.waitedMs = waitedMs
  return error
}

function abortError() {
  const error = new ChannelError('已取消。', 'aborted')
  error.name = 'AbortError'
  return error
}

function clampInt(value, fallback, min, max) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(parsed)))
}
