/**
 * The fallback path: ask the running 豆包工作 client for its own cookies.
 *
 * Reading the client's Cookies database from disk is the primary route, but it
 * has three failure modes that no amount of care fixes: the key lives in the
 * macOS keychain (a refused approval), newer builds encrypt with an app-bound
 * key this process cannot derive, and a profile can be locked by a client that
 * is mid-write. In any of those cases the client still knows its own cookies —
 * it is signed in — so the plugin can ask it over the Chrome DevTools Protocol
 * instead of decoding anything.
 *
 * This never decodes a key and never writes into the client: it connects to a
 * debug port the user opened on purpose, reads the cookie store, and disconnects.
 *
 * The port is opt-in. Chromium only exposes it when the client is started with
 * `--remote-debugging-port`, so nothing is listening unless the user (or a
 * launcher script) asked for it. Endpoints are validated to be loopback
 * `http://` with a literal IP, because a debug port accepts anything that can
 * reach it.
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { candidateUserDataDirs, resolveUserDataDir } from './desktop.mjs'

const DEFAULT_PORTS = [9222, 19226, 9333]
const ACCEPTED_HOST = /(^|\.)doubao\.com$/i
const PROBE_TIMEOUT_MS = 1200
const SOCKET_TIMEOUT_MS = 5000
const CALL_TIMEOUT_MS = 8000

/** A CDP route that failed; `attempts` lists what was tried and why. */
export class CdpError extends Error {
  constructor(message, attempts = []) {
    super(message)
    this.name = 'CdpError'
    this.code = 'cdp_unavailable'
    this.attempts = attempts
  }
}

/**
 * Validate and normalise one endpoint.
 *
 * A debug port bypasses every protection the browser has, so only a literal
 * loopback address is accepted: no hostnames (which DNS can point elsewhere),
 * no credentials, no path, no query. What comes back is the origin only.
 */
export function normalizeEndpoint(value) {
  let url
  try { url = new URL(String(value ?? '').trim()) } catch {
    throw new CdpError(`CDP 地址不是有效 URL：${value}`)
  }
  if (url.protocol !== 'http:') throw new CdpError('CDP 地址必须是 http://（调试端口不提供 https）。')
  if (url.username || url.password) throw new CdpError('CDP 地址不能带账号密码。')
  if (url.search || url.hash) throw new CdpError('CDP 地址不能带查询参数。')
  if (url.pathname && url.pathname !== '/') throw new CdpError('CDP 地址只能是主机和端口。')
  const host = url.hostname
  if (host !== '127.0.0.1' && host !== '[::1]' && host !== '::1') {
    throw new CdpError(`CDP 地址必须是本机回环地址（127.0.0.1 或 [::1]），收到 ${host}。`)
  }
  return `${url.protocol}//${url.host}`
}

/**
 * The endpoints worth probing, configured ones first, plus what was skipped.
 *
 * A hand-written endpoint that does not normalise is skipped instead of fatal:
 * one typo in the settings must not cost the user the default ports. The
 * entries that were dropped are reported so the caller can say why.
 */
function collectCandidates(configured) {
  const endpoints = []
  const skipped = []
  const add = (value) => {
    const text = String(value ?? '').trim()
    if (!text) return
    // `127.0.0.1:19226` is accepted as shorthand; the result is validated here
    // so a non-loopback or malformed address is rejected before any probe.
    let normalized
    try {
      normalized = normalizeEndpoint(/[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`)
    } catch (error) {
      skipped.push({ value: text, reason: error?.message ?? 'CDP 地址无效。' })
      return
    }
    if (!endpoints.includes(normalized)) endpoints.push(normalized)
  }
  if (Array.isArray(configured)) for (const row of configured) add(row)
  else add(configured)
  add(process.env.DSH_DOUBAOWORK_CDP)
  for (const port of DEFAULT_PORTS) add(`http://127.0.0.1:${port}`)
  const unique = [...new Set(endpoints)]
  if (!unique.length) {
    // Only reachable if every candidate — configured values and defaults
    // alike — is invalid; report the last rejection plus everything dropped.
    const attempts = skipped.map((row) => ({ endpoint: row.value, reason: row.reason, skipped: true }))
    const last = skipped.at(-1)
    const message = last
      ? `${last.reason}已跳过的 CDP 地址：${skipped.map((row) => row.value).join('、')}。`
      : '没有可用的 CDP 地址。'
    throw new CdpError(message, attempts)
  }
  return { endpoints: unique, skipped }
}

/** The endpoints worth probing, configured ones first. */
export function endpointCandidates(configured) {
  return collectCandidates(configured).endpoints
}

/** `GET /json/list`, validated: the debug port answers with JSON or nothing. */
async function listTargets(endpoint) {
  const response = await fetch(`${endpoint}/json/list`, {
    redirect: 'error',
    signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
  })
  if (!response.ok) throw new CdpError(`CDP 端口回答 HTTP ${response.status}。`)
  const rows = await response.json()
  if (!Array.isArray(rows)) throw new CdpError('CDP 端口没有返回目标列表。')
  return rows
}

/**
 * Pick the page that is the client's own chat window.
 *
 * The exact URL differs between builds (`doubao://doubao-chat/chat` in the
 * wrapped shell, `https://www.doubao.com/chat/` in a plain page), so the match
 * is on the product rather than on one literal scheme, and the socket address
 * is checked against the endpoint that answered.
 */
export function pickTarget(targets, endpoint) {
  const pages = (Array.isArray(targets) ? targets : []).filter((row) => row?.type === 'page')
  const doubao = pages.filter((row) => /doubao/i.test(String(row.url ?? '')) && String(row.webSocketDebuggerUrl ?? ''))
  const chosen = doubao.find((row) => /chat/i.test(String(row.url))) ?? doubao[0]
  if (!chosen) return undefined
  let socket
  try { socket = new URL(chosen.webSocketDebuggerUrl) } catch { return undefined }
  // The socket must live on the endpoint that was probed: a relayed list could
  // otherwise point the plugin at some other host.
  if (socket.host !== new URL(endpoint).host) return undefined
  return chosen
}

/** Find a live debug port that is a signed-in 豆包 client. */
export async function discoverTarget(configured) {
  const { endpoints, skipped } = collectCandidates(configured)
  // Skipped settings are reported with the probes that did run, so a mistyped
  // address is visible instead of silently disappearing.
  const attempts = skipped.map((row) => ({ endpoint: row.value, reason: row.reason, skipped: true }))
  for (const endpoint of endpoints) {
    try {
      const target = pickTarget(await listTargets(endpoint), endpoint)
      if (!target) {
        attempts.push({ endpoint, reason: '端口上没有豆包工作页面。' })
        continue
      }
      return { endpoint, target }
    } catch (error) {
      const reason = error?.name === 'TimeoutError'
        ? '连接超时（端口上没有调试服务在监听）。'
        : (error?.message ?? '无法读取 CDP 目标列表。')
      attempts.push({ endpoint, reason })
    }
  }
  throw new CdpError(launchHint(attempts), attempts)
}

/** What the user should do when no debug port answered. */
function launchHint(attempts) {
  const clean = (text) => String(text ?? '').replace(/。$/, '')
  const probed = attempts.filter((row) => !row.skipped)
  const dropped = attempts.filter((row) => row.skipped)
  const tried = probed.length
    ? `已尝试 ${probed.map((row) => row.endpoint).join('、')}（${probed.map((row) => clean(row.reason)).join('；')}）。` +
      (dropped.length ? ' ' : '')
    : ''
  const skipped = dropped.length
    ? `已跳过 ${dropped.map((row) => `${row.endpoint}（${clean(row.reason)}）`).join('、')}。`
    : ''
  return `${tried}${skipped}豆包工作客户端没有开着调试端口。请先完全退出客户端，再用调试端口重新打开：` +
    'macOS 在「终端」里执行 `/Applications/DoubaoWork.app/Contents/MacOS/DoubaoWork --remote-debugging-address=127.0.0.1 --remote-debugging-port=19226`，' +
    'Windows 在命令行执行 `%LOCALAPPDATA%\\DoubaoWork\\Application\\DoubaoWork.exe --remote-debugging-address=127.0.0.1 --remote-debugging-port=19226`，' +
    '然后回到这里点「导入」。（也可以直接在插件里填 CDP 地址，或改用「粘贴 Cookie」。）' +
    '注意：调试端口开着时任何本机进程都能读走登录态，导入完成后请把客户端正常重启一次。'
}

/** Close a socket without letting a failing close mask the real error. */
function destroySocket(socket) {
  try { socket.close() } catch { /* already closing */ }
  // Node's WebSocket has no terminate(); runtimes that do get the hard stop.
  try { socket.terminate?.() } catch { /* not supported */ }
}

/**
 * Talk to one target over the DevTools socket.
 *
 * Node's built-in `WebSocket` (22+) is used so the plugin keeps its zero
 * dependency contract; on an older runtime the route reports why instead of
 * failing somewhere deeper. Every exit — success, timeout, transport error —
 * closes the socket and detaches its listeners.
 */
async function withSession(target, run) {
  const WS = globalThis.WebSocket
  if (typeof WS !== 'function') {
    throw new CdpError('当前 Node 没有内置 WebSocket（需要 Node 22 及以上），CDP 兜底不可用。请改用「粘贴 Cookie」。')
  }
  let socket
  try {
    socket = new WS(target.webSocketDebuggerUrl)
  } catch (error) {
    throw new CdpError(`CDP 调试地址无法使用：${error?.message ?? ''}`)
  }
  const pending = new Map()
  let sequence = 0
  let closed

  // Handshake: whichever of open/error/close/timeout lands first decides the
  // outcome. The losing listeners are removed and the socket is closed on every
  // failure path, so a rejected connection never leaves a half-open socket or a
  // listener behind.
  await new Promise((resolve, reject) => {
    let settled = false
    const settle = (callback, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.removeEventListener('open', onOpen)
      socket.removeEventListener('error', onError)
      socket.removeEventListener('close', onClose)
      callback(value)
    }
    const fail = (reason, error) => {
      if (settled) return
      closed = reason
      destroySocket(socket)
      settle(reject, error)
    }
    const onOpen = () => settle(resolve)
    const onError = () => fail('socket-error', new CdpError('连接客户端调试端口失败（端口可能已关闭）。'))
    const onClose = () => fail('socket-closed', new CdpError('调试连接还没连上就被关闭了。'))
    const timer = setTimeout(
      () => fail('connect-timeout', new CdpError('连接客户端调试端口超时。')),
      SOCKET_TIMEOUT_MS,
    )
    socket.addEventListener('open', onOpen)
    socket.addEventListener('error', onError)
    socket.addEventListener('close', onClose)
  })

  let resolveClose
  const closePromise = new Promise((resolve) => {
    resolveClose = resolve
  })

  const failPending = (error) => {
    for (const waiter of pending.values()) {
      clearTimeout(waiter.timer)
      waiter.reject(error)
    }
    pending.clear()
  }

  const onMessage = (event) => {
    let message
    try { message = JSON.parse(String(event.data ?? '')) } catch { return }
    if (message?.id === undefined) return
    const waiter = pending.get(message.id)
    if (!waiter) return
    pending.delete(message.id)
    clearTimeout(waiter.timer)
    if (message.error) waiter.reject(new CdpError(`CDP ${waiter.method} 失败：${message.error.message ?? ''}`))
    else waiter.resolve(message.result)
  }
  const onSessionError = () => {
    closed = closed ?? 'socket-error'
    failPending(new CdpError('调试连接出错，已被中断。'))
    destroySocket(socket)
    resolveClose()
  }
  const onSessionClose = () => {
    closed = closed ?? 'socket-closed'
    failPending(new CdpError('调试连接已被关闭。'))
    resolveClose()
  }

  socket.addEventListener('message', onMessage)
  socket.addEventListener('error', onSessionError)
  socket.addEventListener('close', onSessionClose)

  const call = (method, params = {}) => new Promise((resolve, reject) => {
    if (closed) { reject(new CdpError(`调试连接已关闭（${closed}）。`)); return }
    const id = ++sequence
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new CdpError(`CDP ${method} 超时。`))
    }, CALL_TIMEOUT_MS)
    pending.set(id, { resolve, reject, timer, method })
    try { socket.send(JSON.stringify({ id, method, params })) } catch (error) {
      clearTimeout(timer)
      pending.delete(id)
      reject(new CdpError(`CDP ${method} 发送失败：${error?.message ?? ''}`))
    }
  })

  try {
    if (socket.readyState !== (WS.OPEN ?? 1)) throw new CdpError('调试连接在建立后立即关闭了。')
    return await run(call)
  } finally {
    // Detach first so a late event cannot touch a session that is already over,
    // then release every waiter and the socket itself.
    socket.removeEventListener('message', onMessage)
    socket.removeEventListener('error', onSessionError)
    socket.removeEventListener('close', onSessionClose)
    failPending(new CdpError('调试连接已关闭。'))
    destroySocket(socket)
    // Do not wait forever for a close the peer may never send.
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 500)
      closePromise.then(() => { clearTimeout(timer); resolve() })
    })
  }
}

/** Cookies for doubao.com from a signed-in target. */
export function cookiesForDoubao(rows) {
  const jar = {}
  for (const row of Array.isArray(rows) ? rows : []) {
    const name = String(row?.name ?? '')
    if (!name) continue
    const domain = String(row?.domain ?? '')
    if (!ACCEPTED_HOST.test(domain.replace(/^\./, ''))) continue
    const value = typeof row?.value === 'string' ? row.value : ''
    if (!value || /[^\x20-\x7e]/.test(value)) continue
    if (!(name in jar)) jar[name] = value
  }
  return jar
}

/** Read the client's cookie store over CDP. */
async function harvest(target) {
  return withSession(target, async (call) => {
    // `Storage.getCookies` is the modern route; `Network.getAllCookies` is the
    // older one every Chromium build still answers.
    let rows
    try {
      const result = await call('Storage.getCookies')
      rows = result?.cookies
    } catch {
      rows = undefined
    }
    if (!Array.isArray(rows)) {
      const result = await call('Network.getAllCookies')
      rows = result?.cookies
    }
    const jar = cookiesForDoubao(rows)
    if (!jar.sessionid && !jar.sessionid_ss) {
      throw new CdpError('客户端的调试端口连上了，但这个窗口没有豆包登录会话。请在客户端里登录后再导入。')
    }
    return jar
  })
}

/** The client's device id and version; both live in `Local State` in the clear. */
async function clientMetadata(userDataDir) {
  if (!userDataDir) return {}
  try {
    const state = JSON.parse(await readFile(join(userDataDir, 'Local State'), 'utf8'))
    return {
      deviceId: String(state?.aha?.device?.device_id ?? ''),
      clientVersion: String(state?.doubao_version || state?.app_version || ''),
    }
  } catch {
    return {}
  }
}

/**
 * Import accounts through the running client.
 *
 * @param {object} options
 * @param {string|string[]} options.endpoint configured debug address, if any
 * @param {string} options.userDataDir configured client directory, if any
 * @returns {Promise<{accounts: object[], endpoint: string, userDataDir: string, skipped: object[]}>}
 */
export async function importFromCdp({ endpoint, userDataDir } = {}) {
  const found = await discoverTarget(endpoint)
  let dir = ''
  try { dir = await resolveUserDataDir(userDataDir) } catch {
    // The directory is only needed for device metadata; the cookies come from
    // the live connection either way.
    dir = candidateUserDataDirs()[0] ?? ''
  }
  const jar = await harvest(found.target)
  const meta = await clientMetadata(dir)
  return {
    endpoint: found.endpoint,
    targetUrl: String(found.target.url ?? ''),
    userDataDir: dir,
    accounts: [{
      profile: '客户端调试端口',
      cookies: jar,
      deviceId: meta.deviceId ?? '',
      webId: '',
      clientVersion: meta.clientVersion ?? '',
    }],
    skipped: [],
  }
}
