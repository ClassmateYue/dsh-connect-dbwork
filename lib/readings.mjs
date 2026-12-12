/**
 * The slow-moving reads: model menu, allowance windows, check-in status.
 *
 * Caching is the whole point of this module. A menu refresh walks the whole
 * /chat page on every account, and the shell asks for readings far more often
 * than the upstreams change them, so each reading has a TTL and a single
 * in-flight promise. A failure keeps the previous value and records why, instead
 * of blanking a reading the user can still reason about.
 *
 * Slots are filed per account, not globally: switching accounts must not hand
 * the newly serving account the previous account's readings. The account is
 * decided before the fetch starts (the serving one is preferred), and the
 * result is filed under the account that actually answered.
 *
 * Invalidation bumps the slot generation. A read that was already in flight
 * when the user switched accounts may finish, but it cannot overwrite the
 * fresh slot of the new serving account: the generation check drops its write.
 */
import {
  fetchCheckin,
  fetchModelMenu,
  fetchPoints,
  fetchQuota,
  isAuthError,
  launch,
} from './upstream.mjs'
import { mergeCatalog } from './catalog.mjs'
import { orderedCandidates, withAccount } from './pool.mjs'

const MENU_TTL_MS = 30 * 60 * 1000
const QUOTA_TTL_MS = 90 * 1000
const CHECKIN_TTL_MS = 10 * 60 * 1000
const POINTS_TTL_MS = 90 * 1000
const MENU_RETRY_MS = 5 * 60 * 1000

/** Per-account TTL slots, keyed `${kind}:${accountId}`. */
const slots = new Map()

function slotFor(kind, accountId) {
  const key = `${kind}:${accountId}`
  let entry = slots.get(key)
  if (!entry) {
    const ttlMs = kind === 'menu' ? MENU_TTL_MS : kind === 'quota' ? QUOTA_TTL_MS : kind === 'checkin' ? CHECKIN_TTL_MS : POINTS_TTL_MS
    const retryMs = kind === 'menu' ? MENU_RETRY_MS : ttlMs
    entry = { at: 0, value: undefined, error: '', pending: undefined, gen: 0, ttlMs, retryMs }
    slots.set(key, entry)
  }
  return entry
}

function fresh(entry) {
  if (!entry.at) return false
  const age = Date.now() - entry.at
  return age < (entry.error ? entry.retryMs : entry.ttlMs)
}

/** The account a reading would be served by right now. */
function servingAccount(state) {
  return orderedCandidates(state)[0]
}

/**
 * Load through one per-account TTL slot.
 * @param store   the state store
 * @param kind    slot kind ('menu' | 'quota' | 'checkin' | 'points')
 * @param loader  receives the serving account, returns the value
 * @param apply   receives `(value, accountId)`; the id is the one that answered,
 *                so a cache write cannot be attributed to another account
 */
async function load(store, kind, loader, apply, force = false) {
  const state = await store.read()
  const preferred = servingAccount(state)
  const preferredId = preferred?.id ?? ''
  const entry = slotFor(kind, preferredId)
  if (force) entry.at = 0
  if (fresh(entry)) return entry.value
  if (entry.pending) return entry.pending

  const run = (async () => {
    const gen = entry.gen
    try {
      const { result, account } = await withAccount(state, loader, preferred ? { preferred: preferred.id } : {})
      if (entry.gen === gen) {
        entry.value = result
        entry.error = ''
        entry.at = Date.now()
      }
      // A fallback account answered: file the same reading under it too.
      if (account.id !== preferredId) {
        const own = slotFor(kind, account.id)
        if (own.gen === gen) {
          own.value = result
          own.error = ''
          own.at = entry.at || Date.now()
        }
      }
      if (apply) await apply(result, account.id)
      return result
    } catch (error) {
      if (entry.gen === gen) {
        entry.error = error?.message ?? '未知错误'
        // Keep the last good value: a stale reading beats a blank one.
        if (entry.value === undefined) entry.at = Date.now()
      }
      throw error
    } finally {
      if (entry.pending === run) entry.pending = undefined
    }
  })()
  entry.pending = run
  return run
}

/** Refresh the model menu from upstream, merging it into the stored catalog. */
export async function refreshMenu(store, { force = false } = {}) {
  return load(store, 'menu', async (account) => fetchModelMenu(account), async (menu, accountId) => {
    await store.update((state) => {
      state.catalog = mergeCatalog(state.catalog, menu.models, accountId)
      return state
    })
  }, force)
}

/** Everything the settings page needs about a refresh, without throwing. */
export async function menuStatus(store, { force = false } = {}) {
  try {
    if (!force) {
      const state = await store.read()
      const entry = slotFor('menu', servingAccount(state)?.id ?? '')
      if (fresh(entry)) return { ok: true, count: entry.value?.models?.length ?? 0, error: '' }
    }
    const menu = await refreshMenu(store, { force })
    return { ok: true, count: menu.models.length, error: '' }
  } catch (error) {
    return { ok: false, count: 0, error: error?.message ?? '刷新失败' }
  }
}

/** Allowance windows for the serving account. */
export async function readQuota(store, { force = false } = {}) {
  return load(store, 'quota', async (account) => fetchQuota(account), async (quota, accountId) => {
    await store.update((state) => {
      state.quota = { ...(state.quota ?? {}) }
      state.quota[accountId] = quota
      return state
    })
  }, force)
}

/** Check-in status for the serving account. Read only. */
export async function readCheckin(store, { force = false } = {}) {
  return load(store, 'checkin', async (account) => {
    let campaignGroupCode = ''
    try {
      const info = await launch(account)
      campaignGroupCode = info.campaignGroupCode
    } catch (error) {
      // A launch failure is not fatal for the check-in read: the campaign list
      // route answers without the group code.
      if (isAuthError(error)) throw error
    }
    return fetchCheckin(account, { campaignGroupCode })
  }, async (checkin, accountId) => {
    await store.update((state) => {
      state.checkin = { ...(state.checkin ?? {}) }
      state.checkin[accountId] = checkin
      return state
    })
  }, force)
}

/**
 * Office-skill points ("点数") for the serving account.
 *
 * An account with no points answers with empty arrays, not an error, so this
 * resolves to a reading saying so rather than throwing.
 */
export async function readPoints(store, { force = false } = {}) {
  return load(store, 'points', async (account) => fetchPoints(account), async (points, accountId) => {
    await store.update((state) => {
      state.points = { ...(state.points ?? {}) }
      state.points[accountId] = points
      return state
    })
  }, force)
}

/**
 * Drop cached readings.
 * @param accountId  when given, only that account's slots are dropped
 */
export function invalidateReadings(accountId) {
  const suffix = accountId ? `:${accountId}` : ''
  for (const [key, entry] of slots) {
    if (suffix && !key.endsWith(suffix)) continue
    entry.gen += 1
    entry.at = 0
    entry.value = undefined
    entry.error = ''
    entry.pending = undefined
  }
}

export function readingErrors() {
  const out = { menu: '', quota: '', checkin: '', points: '' }
  for (const [key, entry] of slots) {
    const kind = key.slice(0, key.indexOf(':'))
    if (out[kind] === '') out[kind] = entry.error
  }
  return out
}
