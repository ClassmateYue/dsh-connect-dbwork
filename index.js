/**
 * Host half of the 豆包工作 connector.
 *
 * Registers one `llm` provider route, exposes the plugin's own JSON API on the
 * web server for the settings page, and keeps the account pool, model catalog and
 * cached credit readings in the plugin's own state file.
 *
 * The settings page is a plain loopback JSON client: every write the page
 * performs lands here, validated, and the page re-reads the snapshot it needs.
 */
import { DoubaoWorkAdapter } from './lib/adapter.mjs'
import { effectiveModels, PROVIDER, PROVIDER_NAME } from './lib/catalog.mjs'
import { importFromCdp } from './lib/cdp.mjs'
import { importDesktop } from './lib/desktop.mjs'
import { createChannel } from './lib/channel.mjs'
import { credentialSnapshot } from './lib/credentials.mjs'
import { telemetryRows, telemetrySize } from './lib/telemetry.mjs'
import { accountIdOf } from './lib/upstream.mjs'
import { clearAllCooldowns, clearCooldowns, cooldownSnapshot } from './lib/pool.mjs'
import { invalidateReadings, menuStatus, readCheckin, readPoints, readQuota } from './lib/readings.mjs'
import { createStateStore } from './lib/store.mjs'

export const name = 'dsh-connect-dbwork'

const API_PREFIX = '/plugins/dsh-connect-dbwork'

/**
 * Settings, read defensively from the row's `config`.
 *
 * The plugin declares no `Config` schema: it is installed from a local directory
 * and carries no dependencies, so it cannot import the schema library the
 * framework validates with. Unknown or missing fields fall back to the defaults
 * below instead of failing activation.
 */
function readConfig(raw) {
  const value = raw && typeof raw === 'object' ? raw : {}
  const number = (input, fallback, min, max) => {
    const parsed = Number(input)
    if (!Number.isFinite(parsed)) return fallback
    return Math.min(max, Math.max(min, parsed))
  }
  return {
    userDataDir: String(value.userDataDir ?? '').trim(),
    workspace: String(value.workspace ?? '').trim(),
    autoRefreshMinutes: number(value.autoRefreshMinutes, 30, 0, 1440),
    requestTimeoutSeconds: number(value.requestTimeoutSeconds, 300, 30, 1800),
    // The upstream serves one stream per account; above that the frames
    // interleave. Raising this is a deliberate trade, so the ceiling is low.
    maxConcurrent: number(value.maxConcurrent, 2, 1, 8),
    // How long a queued turn may wait for a slot before it is refused with
    // 「豆包正忙」 instead of starting silently minutes later.
    busyWaitMs: number(value.busyWaitMs, 20000, 0, 120000),
    // A debug address for the fallback import; empty means "probe the usual
    // ports". Kept as text so a typo reports the validation error verbatim.
    cdpEndpoint: String(value.cdpEndpoint ?? '').trim(),
    // 豆包工作's free plan reports no billable usage; when upstream stays
    // silent this lets the adapter publish a LABELLED text-density estimate so
    // the harness meter is not blank. Set false to report nothing instead.
    estimateUsage: value.estimateUsage !== false,
  }
}

export const inject = ['llm', 'webServer']

/** @param {import('@deepseek-ai/cordis').Context} ctx */
export function apply(ctx, rawConfig = {}) {
  const store = createStateStore()
  const logger = ctx.logger ?? console
  const config = readConfig(rawConfig)
  /**
   * The settings page persists overrides in the state file, so the effective
   * value is "the config file, unless the user changed it from the UI". Every
   * consumer reads through `effective()` instead of `config`, so a saved change
   * applies to the next turn without a restart.
   */
  const overrides = {}
  const effective = () => ({ ...config, ...overrides })
  const defaultsOf = () => ({
    autoRefreshMinutes: config.autoRefreshMinutes,
    requestTimeoutSeconds: config.requestTimeoutSeconds,
    maxConcurrent: config.maxConcurrent,
    busyWaitMs: config.busyWaitMs,
    estimateUsage: config.estimateUsage,
  })
  // Seed the overrides from the state file; a read failure leaves the config
  // file's values in charge, which is exactly the pre-settings behaviour.
  void store.read()
    .then((state) => {
      // Merge, never clobber: a save that landed while this read was in flight
      // must win over the value the read happened to see.
      for (const [key, value] of Object.entries(state.settings ?? {})) {
        if (!(key in overrides)) overrides[key] = value
      }
    })
    .catch(() => {})

  const settings = {
    userDataDir: () => config.userDataDir,
    workspace: () => config.workspace,
    autoRefreshMinutes: () => effective().autoRefreshMinutes,
    requestTimeoutSeconds: () => effective().requestTimeoutSeconds,
    maxConcurrent: () => effective().maxConcurrent,
    busyWaitMs: () => effective().busyWaitMs,
    cdpEndpoint: () => config.cdpEndpoint,
    estimateUsage: () => effective().estimateUsage,
    /** What the config file would say with no overrides — for the UI. */
    defaults: defaultsOf,
  }

  // --- provider route -------------------------------------------------------
  const channel = createChannel({
    maxConcurrent: () => settings.maxConcurrent(),
    busyWaitMs: () => settings.busyWaitMs(),
  })
  const adapter = new DoubaoWorkAdapter({
    store,
    ctx,
    channel,
    // Read per turn so a changed setting applies without a reload.
    timeoutMs: () => settings.requestTimeoutSeconds() * 1000,
    estimateUsage: () => settings.estimateUsage(),
  })

  // Everything this plugin owns is released through ONE effect, registered
  // before the first risky step: adapter registration can fail with
  // `DUPLICATE_ADAPTER` and a route with a duplicate path, and whatever was
  // created before that failure still has to be released — otherwise the next
  // load hits the same duplicate and can never recover without a restart.
  let stopped = false
  let stopInterval = () => {}
  let restartRefresh = () => {}
  let releaseAdapter = () => {}
  let releaseDiscovery = () => {}
  const routes = []
  ctx.effect(() => () => {
    stopped = true
    stopInterval()
    for (const dispose of routes) {
      try { dispose() } catch { /* already gone */ }
    }
    try { releaseDiscovery() } catch { /* already released */ }
    try { releaseAdapter() } catch { /* already released */ }
    channel.dispose()
    store.dispose()
  }, 'dsh-connect-dbwork: resources')

  releaseAdapter = ctx.llm.registerAdapter([PROVIDER], adapter)

  try {
    releaseDiscovery = ctx.llm.registerModelDiscovery(settingsNamespace(), async (request, signal) => {
      // Deliberately not forced: the discovery path asks what the selector can
      // offer right now, and a stale-but-valid catalog answers that without a
      // full page scrape on every call.
      if (signal?.aborted) return []
      const status = await menuStatus(store)
      if (signal?.aborted || !status.ok) return []
      const state = await store.read()
      return effectiveModels(state)
        .filter((model) => !model.needUpgrade)
        .map((model) => ({
          id: model.key,
          name: model.name,
          contextWindow: model.window > 0 ? model.window : undefined,
        }))
    })
  } catch (error) {
    logger.warn?.('dsh-connect-dbwork: model discovery registration failed', error)
  }

  // --- background refresh ---------------------------------------------------
  //
  // The whole tick is guarded: it runs from a bare interval callback that
  // nobody awaits, so an unreadable state file must not become an unhandled
  // rejection in the host process.
  const tick = async () => {
    if (stopped) return
    try {
      const state = await store.read()
      if (stopped || !state.accounts.length) return
      await menuStatus(store)
    } catch (error) {
      logger.warn?.('dsh-connect-dbwork: catalog refresh failed', error)
    }
  }
  /**
   * The cadence is a setting, so it is a self-rescheduling chain rather than a
   * fixed interval: 0 disables polling, and a value saved from the settings page
   * takes effect at the next arm instead of on the next restart.
   */
  let timer
  const armRefresh = () => {
    if (timer) clearTimeout(timer)
    timer = undefined
    const minutes = settings.autoRefreshMinutes()
    if (stopped || minutes <= 0) return
    timer = setTimeout(() => { void tick().finally(armRefresh) }, Math.max(1, minutes) * 60_000)
    timer.unref?.()
  }
  armRefresh()
  stopInterval = () => { if (timer) clearTimeout(timer); timer = undefined }
  restartRefresh = () => { if (!stopped) armRefresh() }
  // One immediate attempt so a fresh install has a catalog without waiting.
  void tick()

  // --- HTTP API for the settings page --------------------------------------
  const register = (path, handler) => {
    routes.push(ctx.webServer.register({
      kind: 'exact',
      path: `${API_PREFIX}${path}`,
      // Explicit rather than inherited: these routes can read real account
      // credentials, so the host's credential check must never be relaxed by a
      // default changing under us.
      auth: 'required',
      handler: (req, res) => runRoute(req, res, () => handler(req, res)),
    }))
  }

  /**
   * Persist settings overrides. Only a valid, in-range value is stored; anything
   * else keeps the previous value and comes back in `rejected`, so a typo can
   * never silently change behaviour to a default the user did not pick.
   */
  register('/settings', async (req, res) => {
    if (!requireMethod(req, res, 'POST')) return
    const body = (await readJson(req)) ?? {}
    const accepted = {}
    const rejected = []
    const numeric = {
      maxConcurrent: [1, 8],
      busyWaitMs: [0, 120_000],
      requestTimeoutSeconds: [30, 1800],
      autoRefreshMinutes: [0, 1440],
    }
    for (const [key, [min, max]] of Object.entries(numeric)) {
      if (!(key in body)) continue
      const value = body[key]
      const parsed = typeof value === 'number' ? value : Number(value)
      if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
        rejected.push(key)
        continue
      }
      accepted[key] = parsed
    }
    if ('estimateUsage' in body) {
      if (typeof body.estimateUsage === 'boolean') accepted.estimateUsage = body.estimateUsage
      else rejected.push('estimateUsage')
    }
    await store.update((state) => {
      state.settings = { ...state.settings, ...accepted }
      return state
    })
    Object.assign(overrides, accepted)
    restartRefresh()
    return json(res, 200, {
      ok: rejected.length === 0,
      rejected,
      settings: settingsView(settings),
      settingsDefaults: defaultsOf(),
    })
  })

  /** Drop every override: the config file's values take over again. */
  register('/settings/reset', async (req, res) => {
    if (!requireMethod(req, res, 'POST')) return
    await store.update((state) => { state.settings = {}; return state })
    for (const key of Object.keys(overrides)) delete overrides[key]
    restartRefresh()
    return json(res, 200, {
      ok: true,
      rejected: [],
      settings: settingsView(settings),
      settingsDefaults: defaultsOf(),
    })
  })

  register('/snapshot', async (req, res) => {
    if (!requireMethod(req, res, 'GET')) return
    return json(res, 200, await snapshot(store, settings))
  })

  register('/import', async (req, res) => {
    if (!requireMethod(req, res, 'POST')) return
    const body = await readJson(req)
    const source = ['cookie', 'desktop', 'cdp'].includes(body?.source) ? body.source : 'auto'
    if (source === 'cookie') {
      const added = await addCookieAccount(store, body)
      invalidateReadings()
      return json(res, 200, { ok: true, added, accounts: await accountViews(store) })
    }

    const outcome = await importAccounts(store, {
      source,
      userDataDir: settings.userDataDir() || 'auto',
      // The page may pass an address for this one import; the configured one
      // stays the default so a temporary probe does not rewrite the setting.
      endpoint: String(body?.endpoint ?? '').trim() || settings.cdpEndpoint(),
    })
    invalidateReadings()
    return json(res, 200, { ok: true, ...outcome, accounts: await accountViews(store) })
  })

  register('/accounts', async (req, res) => {
    if (!requireMethod(req, res, 'POST')) return
    const body = await readJson(req)
    const action = String(body?.action ?? '')
    if (action === 'select') {
      const id = String(body?.id ?? '')
      await store.update((state) => {
        if (state.accounts.some((row) => row.id === id)) state.activeAccountId = id
        return state
      })
      invalidateReadings()
      return json(res, 200, await snapshot(store, settings))
    }
    if (action === 'remove') {
      const id = String(body?.id ?? '')
      await store.update((state) => {
        state.accounts = state.accounts.filter((row) => row.id !== id)
        state.pool.members = state.pool.members.filter((row) => row !== id)
        // A pool with no members cannot serve anything, and leaving it on
        // renders a switch that is stuck "on" and disabled.
        if (state.accounts.length === 0 && state.pool.members.length === 0) state.pool.enabled = false
        if (state.activeAccountId === id) state.activeAccountId = state.accounts[0]?.id ?? ''
        delete state.quota[id]
        delete state.checkin[id]
        delete state.points[id]
        // Per-model switches are a preference about models, not about this
        // account: removing one account must not reset them for the rest.
        return state
      })
      clearCooldowns([id])
      invalidateReadings(id)
      return json(res, 200, await snapshot(store, settings))
    }
    if (action === 'label') {
      const id = String(body?.id ?? '')
      const label = String(body?.label ?? '').slice(0, 80)
      await store.update((state) => {
        const account = state.accounts.find((row) => row.id === id)
        if (account) account.label = label
        return state
      })
      return json(res, 200, await snapshot(store, settings))
    }
    if (action === 'recheck') {
      // "Recheck" means the cooldowns are dropped and the readings are re-read,
      // so the user sees whether the account works again without a second click.
      // With an id it is about that one account; without one it is the whole pool.
      const id = String(body?.id ?? '')
      if (id) {
        clearCooldowns([id])
        invalidateReadings(id)
      } else {
        clearAllCooldowns()
        invalidateReadings()
      }
      const out = await snapshot(store, settings)
      await Promise.all([
        fillReading(out, 'quota', () => readQuota(store, { force: true })),
        fillReading(out, 'checkin', () => readCheckin(store, { force: true })),
        fillReading(out, 'points', () => readPoints(store, { force: true })),
      ])
      return json(res, 200, out)
    }
    return json(res, 400, { error: 'action 必须是 select / remove / label / recheck', code: 'unknown_action' })
  })

  register('/pool', async (req, res) => {
    if (!requireMethod(req, res, 'POST')) return
    const body = await readJson(req)
    await store.update((state) => {
      if (typeof body?.enabled === 'boolean') state.pool.enabled = body.enabled
      if (Array.isArray(body?.members)) {
        const known = new Set(state.accounts.map((row) => row.id))
        state.pool.members = body.members.filter((id) => typeof id === 'string' && known.has(id))
      }
      return state
    })
    invalidateReadings()
    return json(res, 200, await snapshot(store, settings))
  })

  register('/models', async (req, res) => {
    if (!requireMethod(req, res, 'POST')) return
    const body = await readJson(req)
    const action = String(body?.action ?? 'toggle')
    if (action === 'refresh') {
      const status = await menuStatus(store, { force: true })
      return json(res, 200, { ...(await snapshot(store, settings)), refresh: status })
    }
    const id = String(body?.id ?? '')
    if (!id) return json(res, 400, { error: '缺少模型 id', code: 'missing_model_id' })
    await store.update((state) => {
      const row = state.models[id] ?? { enabled: true, image: true }
      if (body?.enabled !== undefined) row.enabled = body.enabled === true
      if (body?.image !== undefined) row.image = body.image === true
      state.models[id] = row
      return state
    })
    invalidateReadings()
    return json(res, 200, await snapshot(store, settings))
  })

  register('/credits', async (req, res) => {
    if (!requireMethod(req, res, 'POST')) return
    const body = await readJson(req)
    const force = body?.force === true
    const out = await snapshot(store, settings)
    // A failed read is reported beside the reading instead of failing the whole
    // request, and the page shows the message: silently returning the previous
    // numbers would make a failure look like a refresh that changed nothing.
    // The three reads are independent, so they run together; each failure keeps
    // its own code for the page to localize.
    await Promise.all([
      fillReading(out, 'quota', () => readQuota(store, { force })),
      fillReading(out, 'checkin', () => readCheckin(store, { force })),
      fillReading(out, 'points', () => readPoints(store, { force })),
    ])
    return json(res, 200, out)
  })

  // A cheap read the composer pill polls. Refreshes the allowance when the
  // cached copy has aged out, so a pill left on screen does not show a number
  // from days ago; the read itself is TTL-guarded, not per-poll.
  register('/pill', async (req, res) => {
    if (!requireMethod(req, res, 'GET')) return
    const state = await store.read()
    if (state.accounts.length) {
      try {
        await readQuota(store)
      } catch { /* keep the last good reading */ }
      /*
       * Points is a separate upstream call with its own 90s TTL. A failure here
       * must not blank the quota the pill already has, so it stays out of the
       * quota try/catch above.
       */
      try {
        await readPoints(store)
      } catch { /* keep the last good reading */ }
    }
    return json(res, 200, await pill(store))
  })

  /**
   * What the LLM registry actually holds for this plugin.
   *
   * Reports the live adapter registration rather than the plugin's own state, so
   * "the models do not appear in the selector" can be traced to the registry or
   * ruled out.
   */
  register('/diagnostics', async (req, res) => {
    if (!requireMethod(req, res, 'GET')) return
    const providers = ctx.llm.listProviders()
    let models
    let error = ''
    try {
      models = await ctx.llm.listModels(PROVIDER)
    } catch (cause) {
      models = []
      error = cause?.message ?? 'listModels 失败'
    }
    return json(res, 200, {
      provider: PROVIDER,
      registered: providers.some((row) => row.id === PROVIDER),
      providers: providers.map((row) => row.id),
      modelCount: models.length,
      models: models.map((row) => ({
        id: row.id,
        name: row.name,
        badge: row.badge?.text,
        modalities: row.inputModalities,
      })),
      // Live turn gate: a queued or refused turn shows up here, which is the
      // difference between "the model is slow" and "the pool is saturated".
      channel: channel.snapshot(),
      // The last readings the upstream reported per account and model. Feed the
      // harness its usage off these; they are also what proves the stream parse
      // still finds the `ext` block after an upstream change.
      telemetry: telemetryRows(),
      telemetryRows: telemetrySize(),
      // The last turn's prompt size against Doubao's 256 KiB body ceiling: the
      // number that predicts a "common invalid param" from a long conversation.
      prompt: adapter.lastPrompt ?? null,
      // Which server-side thread the last turn rode, and how much of the
      // transcript it had to send. `continuation: true` plus a small `sent` is
      // the proof that history is no longer being re-uploaded every turn.
      lastTurn: adapter.lastTurn ?? null,
      sessions: await adapter.conversationStats(),
      // Where the cookie jars live. `keychain` means the state file carries no
      // credentials at all; `missing` lists accounts whose item could not be
      // read back (they need a re-import), `fallbackReason` explains a demotion
      // to the file store.
      credentials: await credentialReport(store),
      config: {
        maxConcurrent: settings.maxConcurrent(),
        busyWaitMs: settings.busyWaitMs(),
        cdpEndpoint: settings.cdpEndpoint() || '(未配置，按默认端口探测)',
      },
      error,
    })
  })

}

/** `/diagnostics`'s view of the credential store: mode plus any broken accounts. */
async function credentialReport(store) {
  const state = await store.read()
  const missing = state.accounts.filter((account) => account.credentialMissing).map((account) => account.id)
  const errors = state.accounts
    .filter((account) => account.credentialError)
    .map((account) => ({ id: account.id, reason: account.credentialError }))
  return {
    ...credentialSnapshot(),
    accounts: state.accounts.length,
    missing,
    errors,
  }
}

function settingsNamespace() {
  return 'dsh-connect-dbwork'
}

async function addCookieAccount(store, body) {
  const cookieText = String(body?.cookie ?? '').trim()
  if (!cookieText) throw new BadRequest('请粘贴豆包的 Cookie。', 'cookie_missing')
  const jar = parseCookieText(cookieText)
  if (!jar.sessionid && !jar.sessionid_ss) {
    throw new BadRequest('粘贴的 Cookie 里没有 sessionid，请从已登录的豆包页面复制完整的 Cookie。', 'cookie_no_session')
  }
  const candidate = {
    cookies: jar,
    deviceId: String(body?.deviceId ?? '').trim(),
    webId: String(body?.webId ?? '').trim(),
  }
  const id = accountIdOf(candidate)
  await store.update((state) => {
    const existing = state.accounts.find((row) => row.id === id)
    if (existing) {
      existing.cookies = candidate.cookies
      existing.deviceId = candidate.deviceId
      existing.webId = candidate.webId
    } else {
      state.accounts.push({
        id,
        label: `粘贴的账号 ${state.accounts.length + 1}`,
        profile: '',
        source: 'cookie',
        cookies: candidate.cookies,
        deviceId: candidate.deviceId,
        webId: candidate.webId,
        clientVersion: '',
        addedAt: Date.now(),
      })
    }
    if (!state.pool.members.length) {
      state.pool.members = state.accounts.filter((row) => !row.disabled).map((row) => row.id)
    }
    if (!state.activeAccountId) state.activeAccountId = state.accounts[0]?.id ?? ''
    return state
  })
  return [id]
}

/**
 * Read accounts from whichever source is available, and fold them into state.
 *
 * `auto` means "the disk first, the debug port second": the Keychain path needs
 * no cooperation from the client and is the everyday route, while the debug
 * port covers a client whose Keychain item this plugin cannot read (a sandboxed
 * or re-signed build) and a client that is already running with debugging on.
 * One working source is enough, so the first that yields an account wins.
 */
async function importAccounts(store, { source, userDataDir, endpoint }) {
  const order = source === 'auto' ? ['desktop', 'cdp'] : [source]
  const found = []
  const skipped = []
  let resolvedDir = userDataDir
  let usedEndpoint = ''

  for (const candidate of order) {
    let result
    try {
      result = candidate === 'desktop'
        ? await importDesktop(userDataDir)
        : await importFromCdp({ endpoint, userDataDir })
    } catch (cause) {
      // A single-source request reports the real reason; `auto` keeps going and
      // reports the failure only if nothing else worked.
      if (source !== 'auto') {
        throw new BadRequest(candidate === 'cdp'
          ? `${cause.message}（如果客户端没开调试端口，请先在客户端里正常登录，或改用「桌面客户端」来源）`
          : cause.message,
        cause?.code ?? 'import_failed')
      }
      skipped.push({ profile: candidate === 'desktop' ? '桌面客户端' : '调试端口', reason: cause.message })
      continue
    }
    resolvedDir = result.userDataDir || resolvedDir
    if (result.endpoint) usedEndpoint = result.endpoint
    for (const account of result.accounts) found.push({ ...account, source: candidate })
    for (const row of result.skipped) skipped.push(row)
    if (source !== 'auto') break
    if (found.length) break
  }

  if (!found.length) {
    const why = skipped.slice(0, 3).map((row) => `${row.profile}：${row.reason}`).join('；')
    throw new BadRequest(why ? `没有读到可用的豆包账号（${why}）` : '没有读到可用的豆包账号。', 'import_no_account')
  }

  const added = []
  const updated = []
  await store.update((state) => {
    for (const row of found) {
      const id = accountIdOf(row)
      const existing = state.accounts.find((account) => account.id === id)
      if (existing) {
        existing.cookies = row.cookies
        existing.deviceId = row.deviceId || existing.deviceId
        // A disk import knows the web id; a port import may not, and blanking a
        // known one would cost the account its fingerprint for no gain.
        if (row.webId) existing.webId = row.webId
        existing.clientVersion = row.clientVersion || existing.clientVersion
        existing.profile = row.profile || existing.profile
        if (!existing.source || existing.source === 'cookie') existing.source = row.source
        updated.push(id)
      } else {
        state.accounts.push({
          id,
          label: labelOf(row),
          profile: row.profile,
          source: row.source,
          cookies: row.cookies,
          deviceId: row.deviceId,
          webId: row.webId,
          clientVersion: row.clientVersion,
          addedAt: Date.now(),
        })
        added.push(id)
      }
    }
    const members = new Set(state.pool.members)
    for (const id of [...added, ...updated]) members.add(id)
    state.pool.members = state.accounts.filter((row) => !row.disabled && members.has(row.id)).map((row) => row.id)
    if (!state.activeAccountId) state.activeAccountId = state.accounts[0]?.id ?? ''
    return state
  })

  return {
    added: added.length,
    updated: updated.length,
    userDataDir: resolvedDir,
    endpoint: usedEndpoint,
    skipped,
  }
}

/** A failure whose message is meant for the user, answered with 400. */
class BadRequest extends Error {
  constructor(message, code = 'bad_request') {
    super(message)
    this.code = code
  }
}

/** Accept a Cookie header string or a JSON array of {name, value}. */
export function parseCookieText(text) {
  const trimmed = text.trim()
  if (trimmed.startsWith('[')) {
    const rows = JSON.parse(trimmed)
    const jar = {}
    for (const row of rows) {
      if (row && typeof row.name === 'string' && typeof row.value === 'string' && row.value) {
        jar[row.name] = row.value
      }
    }
    return jar
  }
  const jar = {}
  for (const part of trimmed.split(';')) {
    const index = part.indexOf('=')
    if (index <= 0) continue
    const name = part.slice(0, index).trim()
    const value = part.slice(index + 1).trim()
    if (!name || !value) continue
    if (/[^\x20-\x7e]/.test(value)) continue
    jar[name] = value
  }
  return jar
}

function labelOf(found) {
  const candidate = found.cookies?.uid_tt || found.cookies?.sessionid || ''
  return `豆包账号 ${String(candidate).slice(0, 6) || found.profile}`
}

async function accountViews(store) {
  const state = await store.read()
  return state.accounts.map((account) => publicAccount(state, account))
}

function publicAccount(state, account) {
  return {
    id: account.id,
    label: account.label,
    profile: account.profile,
    source: account.source,
    disabled: account.disabled === true,
    addedAt: account.addedAt,
    username: account.cookies?.uid_tt ? String(account.cookies.uid_tt).slice(0, 8) : '',
    isActive: account.id === state.activeAccountId,
    isPoolMember: state.pool.members.includes(account.id),
    cooldown: cooldownSnapshot([account])[account.id],
  }
}

/** The page's whole view of the plugin. */
/**
 * The settings block of `/snapshot`. Shared with the POST replies so the page
 * can re-render from the write's response without a second round trip.
 */
function settingsView(settings) {
  return {
    userDataDir: settings.userDataDir(),
    autoRefreshMinutes: settings.autoRefreshMinutes(),
    requestTimeoutSeconds: settings.requestTimeoutSeconds(),
    maxConcurrent: settings.maxConcurrent(),
    busyWaitMs: settings.busyWaitMs(),
    workspace: settings.workspace(),
    estimateUsage: settings.estimateUsage(),
  }
}

async function snapshot(store, settings) {
  const state = await store.read()
  const models = effectiveModels(state).map((model) => ({
    key: model.key,
    name: model.name,
    window: model.window,
    levels: model.levels,
    defaultEffort: model.defaultEffort,
    needUpgrade: model.needUpgrade,
    // The multiplier is whatever upstream said, verbatim; empty when upstream
    // sent none for this model.
    rateText: model.rateText ?? '',
    rateToken: model.rateToken ?? '',
    rate: typeof model.rate === 'number' ? model.rate : undefined,
    free: model.free === true,
    tag: model.tag ?? '',
    enabled: state.models?.[model.key]?.enabled !== false,
    image: state.models?.[model.key]?.image !== false,
  }))
  const active = state.accounts.find((row) => row.id === state.activeAccountId)
  const quota = active ? state.quota?.[active.id] : undefined
  const checkin = active ? state.checkin?.[active.id] : undefined
  const points = active ? state.points?.[active.id] : undefined
  return {
    provider: PROVIDER,
    providerName: PROVIDER_NAME,
    accounts: state.accounts.map((account) => publicAccount(state, account)),
    activeAccountId: state.activeAccountId,
    pool: { enabled: state.pool.enabled, members: state.pool.members },
    models,
    catalog: {
      source: state.catalog?.source ?? 'builtin',
      updatedAt: state.catalog?.updatedAt ?? 0,
      count: models.length,
    },
    credits: {
      quota: quota ?? undefined,
      checkin: checkin ?? undefined,
      points: points ?? undefined,
    },
    settings: settingsView(settings),
    settingsDefaults: settings.defaults?.() ?? {},
  }
}

/**
 * The JSON body for one failure.
 *
 * The Chinese sentence stays: it is the precise description of what the
 * upstream said. `code` (and `kind`, when the upstream classified it) is what a
 * localized page keys its own wording off, so an English UI never has to show
 * a Chinese error.
 */
function failureBody(error) {
  const raw = error?.code
  const body = {
    error: error?.message ?? '内部错误',
    code: typeof raw === 'string' || typeof raw === 'number' ? String(raw) : 'internal_error',
  }
  if (typeof error?.kind === 'string' && error.kind) body.kind = error.kind
  return body
}

/**
 * Run one credit reading and attach its result or its failure to the snapshot.
 *
 * A failed read is reported beside the reading instead of failing the whole
 * request: silently returning the previous numbers would make a failure look
 * like a refresh that changed nothing.
 */
async function fillReading(out, name, loader) {
  try {
    out.credits[name] = await loader()
    delete out.credits[`${name}Error`]
    delete out.credits[`${name}ErrorCode`]
    delete out.credits[`${name}ErrorKind`]
  } catch (error) {
    const body = failureBody(error)
    out.credits[`${name}Error`] = body.error
    out.credits[`${name}ErrorCode`] = body.code
    if (body.kind) out.credits[`${name}ErrorKind`] = body.kind
  }
}

/** The compact reading the composer pill shows. */
async function pill(store) {
  const state = await store.read()
  const active = state.accounts.find((row) => row.id === state.activeAccountId)
  const quota = active ? state.quota?.[active.id] : undefined
  const checkin = active ? state.checkin?.[active.id] : undefined
  const points = active ? state.points?.[active.id] : undefined
  const windows = Array.isArray(quota?.windows) ? quota.windows : []
  const monthly = windows.find((row) => /monthly|月度/i.test(row.feature)) ?? windows[0]
  return {
    hasAccount: Boolean(active),
    accountLabel: active?.label ?? '',
    remaining: quota?.remaining,
    windowRemaining: monthly?.remaining,
    windowTotal: monthly?.total,
    windowName: monthly?.name || '',
    quotaUpdatedAt: quota?.updatedAt,
    remainingIsNull: typeof quota?.remaining !== 'number',
    // `checkedIn: false` on an unread reading would render as the red
    // "not checked in" state; `checkinKnown` lets the page show a dash instead.
    checkedIn: checkin ? checkin.checkedInToday === true : false,
    checkinKnown: Boolean(checkin),
    continuousDays: checkin?.continuousDays,
    // `available: false` means upstream said there is no points program; the
    // pill must show that, not a zero balance.
    pointsAvailable: points?.available !== false,
    pointsRemaining: points?.remaining,
    pointsCount: (points?.points?.length ?? 0) + (points?.connectors?.length ?? 0),
    accountCount: state.accounts.length,
    poolEnabled: state.pool.enabled,
  }
}

function requireMethod(req, res, method) {
  if (req.method === method) return true
  json(res, 405, { error: `method must be ${method}` })
  return false
}

function json(res, status, value) {
  const body = JSON.stringify(value)
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(body)
}

async function readJson(req) {
  const chunks = []
  let length = 0
  for await (const chunk of req) {
    length += chunk.length
    if (length > 2 * 1024 * 1024) throw new BadRequest('请求体过大。', 'body_too_large')
    chunks.push(chunk)
  }
  if (!chunks.length) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new BadRequest('请求体不是有效 JSON。', 'body_not_json')
  }
}

/**
 * Register one route, wrapped only for error mapping.
 *
 * Trust is NOT re-implemented here. The host already enforces its
 * api-request-trust fence for this route's default `required` auth BEFORE the
 * handler runs: `Host` must be loopback, the listener's own bind address, or a
 * host the deployer declared trusted; a present `Origin` must share the request's
 * authority; and `sec-fetch-site: cross-site` is refused. A private, stricter
 * copy used to live here and 403'd every deploy that bound a real address, sat
 * behind a reverse proxy, or used a trusted-host name — while blocking nothing
 * the host did not already block.
 *
 * The plugin still holds real account credentials, so `required` auth (the
 * default for a registered route) stays in force; this wrapper only turns a
 * thrown handler error into a JSON answer instead of a dropped socket.
 */
function runRoute(req, res, run) {
  Promise.resolve()
    .then(run)
    .catch((error) => {
      // The head may already be out (a handler that streamed, or a late
      // rejection after json()); writing again would throw inside a catch and
      // turn one failure into an unhandled rejection.
      if (res.headersSent) {
        try { res.destroy?.() } catch { /* already closed */ }
        return
      }
      json(res, error instanceof BadRequest ? 400 : 500, failureBody(error))
    })
}
