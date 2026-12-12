/**
 * Plugin-owned state: accounts, pool, per-model switches, cached catalog and
 * cached readings.
 *
 * This is the plugin's own data file, not the profile's `cordis.patch.yml` —
 * reads and writes are ordinary JSON, committed atomically so a crash mid-write
 * cannot leave a half state behind.
 */
import { mkdir, readFile, rename, writeFile, chmod } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'
import { randomUUID } from 'node:crypto'
import {
  credentialMode,
  credentialsPending,
  deleteCredentials,
  readCredentials,
  readCredentialsFresh,
  useFileStore,
  writeCredentials,
} from './credentials.mjs'

const STATE_VERSION = 4

/** Suffix of the copy kept when the inline cookie jars move to the keychain. */
const MIGRATION_BACKUP = '.pre-keychain.bak'

/** Whether a jar can authenticate: it must carry a session cookie. */
function hasSessionCookies(cookies) {
  return Boolean(cookies && (cookies.sessionid || cookies.sessionid_ss))
}

export function dshHome() {
  const configured = process.env.DSH_HOME
  return configured && configured.trim() ? configured : join(homedir(), '.dsh')
}

export function statePath() {
  return process.env.DSH_DOUBAOWORK_STATE || join(dshHome(), '.doubaowork.cn.json')
}

export function emptyState() {
  return {
    version: STATE_VERSION,
    accounts: [],
    activeAccountId: '',
    pool: { enabled: false, members: [] },
    models: {},
    catalog: { source: 'builtin', updatedAt: 0, models: [] },
    // Doubaowork thread ids, keyed by the opening user message: see session.mjs.
    sessions: {},
    /*
     * Runtime overrides for the settings page. Only the keys the user changed
     * are stored; anything absent falls back to the config file, so a reset is
     * just "drop the entry" and future defaults keep flowing through.
     */
    settings: {},
    quota: {},
    checkin: {},
    points: {},
    lastError: '',
  }
}

function normalizeAccount(raw) {
  if (!raw || typeof raw !== 'object') return undefined
  const id = typeof raw.id === 'string' ? raw.id.trim() : ''
  if (!id) return undefined
  // From 0.9.0 the jar lives in the credential store (see credentials.mjs) and
  // the state file keeps metadata only, so an account is valid without cookies.
  // An inline jar is still accepted, which is what lets an old file migrate.
  const inline = raw.cookies && typeof raw.cookies === 'object' ? raw.cookies : {}
  const account = {
    id,
    label: typeof raw.label === 'string' ? raw.label.slice(0, 80) : '',
    profile: typeof raw.profile === 'string' ? raw.profile : '',
    source: raw.source === 'cookie' ? 'cookie' : raw.source === 'browser' ? 'browser' : 'desktop',
    deviceId: typeof raw.deviceId === 'string' ? raw.deviceId : '',
    webId: typeof raw.webId === 'string' ? raw.webId : '',
    clientVersion: typeof raw.clientVersion === 'string' ? raw.clientVersion : '',
    addedAt: Number(raw.addedAt) || Date.now(),
    disabled: raw.disabled === true,
  }
  // Keep the key absent (not `{}`) when there is no jar: an empty object on
  // disk would look like a migrated account whose item vanished.
  if (hasSessionCookies(inline)) account.cookies = inline
  return account
}

/**
 * Coerce the conversation table on disk.
 *
 * Only shape is checked here: TTL and the entry cap are applied at use time
 * (session.mjs), so a host that sat idle for a month drops stale threads on the
 * next turn instead of trusting what was saved.
 */
function normalizeSessions(raw) {
  if (!raw || typeof raw !== 'object') return {}
  const out = {}
  for (const [key, value] of Object.entries(raw)) {
    if (typeof key !== 'string' || !key) continue
    if (!value || typeof value !== 'object') continue
    const conversationId = typeof value.conversationId === 'string' ? value.conversationId : ''
    if (!conversationId) continue
    out[key] = {
      conversationId,
      messageCount: Number(value.messageCount) || 0,
      instructions: typeof value.instructions === 'string' ? value.instructions : '',
      accountId: typeof value.accountId === 'string' ? value.accountId : '',
      at: Number(value.at) || 0,
    }
  }
  return out
}

/** One numeric override, clamped into its documented range or dropped. */
function settingNumber(value, min, max, integer = true) {
  const number = Number(value)
  if (!Number.isFinite(number)) return undefined
  const rounded = integer ? Math.round(number) : number
  if (rounded < min || rounded > max) return undefined
  return rounded
}

/**
 * The settings overrides, normalised to the keys and ranges this version
 * understands. An unknown or out-of-range key is DROPPED rather than clamped:
 * a hand-edited state file should never silently mean a value the user did not
 * choose, and every dropped key falls back to the config file.
 */
export function normalizeSettings(raw) {
  if (!raw || typeof raw !== 'object') return {}
  const out = {}
  const maxConcurrent = settingNumber(raw.maxConcurrent, 1, 8)
  if (maxConcurrent !== undefined) out.maxConcurrent = maxConcurrent
  const busyWaitMs = settingNumber(raw.busyWaitMs, 0, 120_000)
  if (busyWaitMs !== undefined) out.busyWaitMs = busyWaitMs
  const requestTimeoutSeconds = settingNumber(raw.requestTimeoutSeconds, 30, 1800)
  if (requestTimeoutSeconds !== undefined) out.requestTimeoutSeconds = requestTimeoutSeconds
  const autoRefreshMinutes = settingNumber(raw.autoRefreshMinutes, 0, 1440)
  if (autoRefreshMinutes !== undefined) out.autoRefreshMinutes = autoRefreshMinutes
  if (typeof raw.estimateUsage === 'boolean') out.estimateUsage = raw.estimateUsage
  return out
}

/** Coerce whatever is on disk into a state this version understands. */
export function normalizeState(raw) {
  const base = emptyState()
  if (!raw || typeof raw !== 'object') return base
  const accounts = Array.isArray(raw.accounts)
    ? raw.accounts.map(normalizeAccount).filter(Boolean)
    : []
  const byId = new Map(accounts.map((account) => [account.id, account]))
  // Image input is opt-OUT (mirrors dsh-connect-workbuddy's effectiveImageIds).
  //
  // v1→v2 migration: in v1 `image` defaulted to FALSE (the old `=== true` gate
  // meant every untouched model read as text-only, so DSH stripped every attached
  // image with "image omitted because this model accepts text only"). Those stored
  // `image:false` values were never a user opt-out — they were the default — so on
  // the bump to v2 we flip every row to ON. From v2 on, `image:false` is written
  // only by an explicit toggle-off and is preserved as a real opt-out.
  const legacyImageDefaults = Number(raw.version || 1) < 2
  const models = {}
  if (raw.models && typeof raw.models === 'object') {
    for (const [id, value] of Object.entries(raw.models)) {
      if (!value || typeof value !== 'object') continue
      models[id] = {
        enabled: value.enabled !== false,
        image: legacyImageDefaults ? true : value.image !== false,
      }
    }
  }
  const poolMembers = Array.isArray(raw.pool?.members)
    ? raw.pool.members.filter((id) => byId.has(id))
    : []
  const catalog = raw.catalog && typeof raw.catalog === 'object'
    ? {
      source: typeof raw.catalog.source === 'string' ? raw.catalog.source : 'builtin',
      updatedAt: Number(raw.catalog.updatedAt) || 0,
      models: Array.isArray(raw.catalog.models) ? raw.catalog.models.filter((row) => row && typeof row.key === 'string') : [],
      accountScopes: raw.catalog.accountScopes && typeof raw.catalog.accountScopes === 'object' ? raw.catalog.accountScopes : {},
    }
    : base.catalog
  return {
    ...base,
    accounts,
    activeAccountId: byId.has(raw.activeAccountId) ? raw.activeAccountId : (accounts[0]?.id ?? ''),
    pool: { enabled: raw.pool?.enabled === true, members: poolMembers },
    models,
    catalog,
    sessions: normalizeSessions(raw.sessions),
    settings: normalizeSettings(raw.settings),
    quota: raw.quota && typeof raw.quota === 'object' ? raw.quota : {},
    checkin: raw.checkin && typeof raw.checkin === 'object' ? raw.checkin : {},
    points: raw.points && typeof raw.points === 'object' ? raw.points : {},
    lastError: typeof raw.lastError === 'string' ? raw.lastError : '',
  }
}

export async function loadState() {
  const path = statePath()
  let text
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return emptyState()
    throw new Error(`读取插件状态失败：${error.message}`)
  }
  try {
    return normalizeState(JSON.parse(text))
  } catch {
    // A corrupt file must not brick the plugin — but it must not be silently
    // overwritten either: the file holds the account cookie jars, and the next
    // save (any quota refresh, any turn) would erase them for good. Keep the
    // broken copy next to the state path so the accounts can be recovered by
    // hand, then start clean.
    const aside = `${path}.corrupt-${Date.now()}`
    await rename(path, aside).catch(() => {})
    return emptyState()
  }
}

/**
 * One write, in order, per state path.
 *
 * The store instance serializes its own cycles, but a plugin reload — or a
 * second DSH process sharing the same profile — creates ANOTHER store over the
 * same file. Two writers that both pick `pid.tmp` can interleave into one temp
 * file and rename a hybrid, or delete each other's temp. Serializing by path
 * and naming the temp uniquely keeps every write whole.
 */
const pathQueues = new Map()

function serializeWrite(path, task) {
  const previous = pathQueues.get(path) ?? Promise.resolve()
  const next = previous.then(task, task)
  pathQueues.set(path, next.then(() => {}, () => {}))
  return next
}

async function writeState(state) {
  const path = statePath()
  const normalized = normalizeState(state)
  await mkdir(dirname(path), { recursive: true })
  const temp = `${path}.${randomUUID()}.tmp`
  await writeFile(temp, `${JSON.stringify(normalized, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  await rename(temp, path)
  await chmod(path, 0o600).catch(() => {})
  return normalized
}

export function saveState(state) {
  return serializeWrite(statePath(), () => writeState(state))
}

/** The on-disk shape: metadata only, never the cookie jars. */
function stripCredentials(state) {
  return {
    ...state,
    accounts: state.accounts.map((account) => {
      const { cookies, credentialMissing, credentialError, ...rest } = account
      return rest
    }),
  }
}

/** One-time copy of the file that still holds inline jars. */
async function backupStateFile(path) {
  try {
    const text = await readFile(path, 'utf8')
    const backup = `${path}${MIGRATION_BACKUP}`
    await writeFile(backup, text, { encoding: 'utf8', mode: 0o600 })
    await chmod(backup, 0o600).catch(() => {})
  } catch {
    // No file (fresh install) or unreadable: nothing worth preserving.
  }
}

/**
 * Attach the jars this process does not hold yet.
 *
 * An account whose item is missing stays in state as metadata so the page can
 * still list it and the user can re-import; `credentialMissing` marks it for
 * `/diagnostics`, and an upstream call with it fails like any expired session
 * instead of the account silently vanishing from the pool.
 */
async function hydrateCredentials(state) {
  if (credentialMode() !== 'keychain') return
  for (const account of state.accounts) {
    if (hasSessionCookies(account.cookies)) continue
    let jar = null
    try {
      jar = await readCredentials(account.id)
    } catch (error) {
      account.credentialError = error instanceof Error ? error.message : String(error)
    }
    if (hasSessionCookies(jar)) account.cookies = jar
    else account.credentialMissing = true
  }
}

/**
 * Move inline jars out of the state file and into the keychain.
 *
 * Deliberately write-verify-delete: every jar is written, read back through a
 * fresh keychain lookup and compared by its session id BEFORE the file is
 * rewritten. On any failure the file is left untouched and the whole process
 * continues in file mode, so a refused keychain can never cost an account.
 */
async function migrateInlineCredentials(state) {
  if (credentialMode() !== 'keychain') return state
  const inline = state.accounts.filter((account) => hasSessionCookies(account.cookies))
  if (!inline.length) {
    await hydrateCredentials(state)
    return state
  }
  await backupStateFile(statePath())
  try {
    for (const account of inline) {
      await writeCredentials(account.id, account.cookies)
      const back = await readCredentialsFresh(account.id)
      if (!back || back.sessionid !== account.cookies.sessionid) {
        throw new Error(`钥匙串回读校验失败（账号 ${account.id}）`)
      }
    }
  } catch (error) {
    useFileStore(error instanceof Error ? error.message : String(error))
    return state
  }
  const saved = await writeState(stripCredentials(state))
  await hydrateCredentials(saved)
  return saved
}

/**
 * Push jars that changed since the last write, and drop removed accounts.
 *
 * Returns whether the file may now be written WITHOUT the jars. A refused
 * keychain write demotes this process to the file store instead of failing the
 * caller: the account still works, it is just stored the old way (and
 * `/diagnostics.credentials` says so).
 */
async function syncCredentials(next, previous) {
  if (credentialMode() !== 'keychain') return false
  for (const account of next.accounts) {
    const jar = account.cookies
    if (!hasSessionCookies(jar) || !credentialsPending(account.id, jar)) continue
    try {
      await writeCredentials(account.id, jar)
    } catch (error) {
      useFileStore(`写入钥匙串失败：${error instanceof Error ? error.message : String(error)}`)
      return false
    }
  }
  const keep = new Set(next.accounts.map((account) => account.id))
  for (const account of previous.accounts) {
    if (keep.has(account.id)) continue
    // An orphan item is not data loss; leaving it is better than failing the
    // removal the user just asked for.
    await deleteCredentials(account.id).catch(() => {})
  }
  return true
}

/** Serialize read-modify-write cycles so two UI actions cannot interleave. */
export function createStateStore() {
  let queue = Promise.resolve()
  let cache
  let closed = false
  const run = (operation) => {
    const next = queue.then(async () => {
      if (cache === undefined) cache = await migrateInlineCredentials(await loadState())
      return operation(cache)
    })
    queue = next.then(() => {}, () => {})
    return next
  }
  return {
    read: () => run(async (state) => state),
    update: (mutate) => run(async (state) => {
      // A disposed plugin must never write again: the replacement instance
      // already owns this file, and an in-flight turn of the old one would
      // otherwise save a stale whole-file snapshot over newer edits.
      if (closed) throw new Error('插件已卸载，状态写入已停止。')
      const draft = JSON.parse(JSON.stringify(state))
      const returned = await mutate(draft)
      const next = returned ?? draft
      const storedInKeychain = await syncCredentials(next, state)
      const saved = await saveState(storedInKeychain ? stripCredentials(next) : next)
      // `saveState` hands back the on-disk shape; put the jars back in memory
      // so the caller and the next read see usable accounts.
      for (const account of saved.accounts) {
        const known = next.accounts.find((row) => row.id === account.id)
        if (known && hasSessionCookies(known.cookies)) account.cookies = known.cookies
      }
      await hydrateCredentials(saved)
      cache = saved
      return saved
    }),
    invalidate: () => { cache = undefined },
    dispose: () => { closed = true; cache = undefined },
  }
}
