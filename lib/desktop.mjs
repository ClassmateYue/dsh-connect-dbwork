/**
 * Read the Doubao desktop client's login state off this machine.
 *
 * The client keeps its Chromium data under `<User Data>`. It has two layouts:
 *  - the plain Chromium one (`Default`, `Profile N`)
 *  - the multi-account `aha/users/<hash>/profile_explorer` layout the Doubao
 *    shell actually signs in to.
 * Both are tried; every candidate that carries a `sessionid` becomes an account.
 *
 * The Cookies database is locked while the client runs, so it is copied to a
 * temporary file first and the copy is deleted afterwards. Nothing is written
 * into the client's own directories.
 */
import { copyFile, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { createDecipheriv, createHash, pbkdf2Sync } from 'node:crypto'
import { homedir, tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { promisify } from 'node:util'
import { unprotect } from './dpapi.mjs'
import { readCookies } from './sqlite.mjs'

const run = promisify(execFile)

const DPAPI_PREFIX = Buffer.from('DPAPI', 'ascii')
const ACCEPTED_HOST = /(^|\.)doubao\.com$/i

/**
 * macOS keeps the Chromium cookie key in the login keychain instead of
 * `os_crypt.encrypted_key`; the client names that entry after itself.
 */
const KEYCHAIN_ACCOUNT_SUFFIX = ' Browser'
const KEYCHAIN_SERVICE_SUFFIX = 'Safe Storage'
/** Chromium's fixed PBKDF2 inputs on macOS; 1003 iterations, 16-byte key. */
const KEYCHAIN_SALT = 'saltysalt'
const KEYCHAIN_ITERATIONS = 1003
const KEYCHAIN_IV = Buffer.alloc(16, 0x20)
/**
 * `security` blocks on a keychain prompt nobody may be able to answer, and for
 * some services it waits forever rather than failing, so it is always capped.
 */
const KEYCHAIN_TIMEOUT_MS = 8000
/** A refusal is retried: macOS withdraws an approval it granted moments ago. */
const KEYCHAIN_ATTEMPTS = 4
const KEYCHAIN_RETRY_MS = 900

/** Where Doubao's Chromium data may live, most likely first. */
export function candidateUserDataDirs() {
  const local = process.env.LOCALAPPDATA
  const roaming = process.env.APPDATA
  const home = process.env.USERPROFILE
  const out = []
  if (local) {
    out.push(join(local, 'DoubaoWork', 'User Data'))
    out.push(join(local, 'Doubao', 'User Data'))
    out.push(join(local, 'DoubaoWork'))
  }
  if (roaming) {
    out.push(join(roaming, 'DoubaoWork', 'User Data'))
    out.push(join(roaming, 'Doubao', 'User Data'))
  }
  if (home) {
    out.push(join(home, 'DoubaoWork', 'User Data'))
    out.push(join(home, 'DoubaoWork', 'LocalAppData', 'User Data'))
    out.push(join(home, 'Doubao', 'User Data'))
  }
  if (process.platform === 'darwin') {
    // macOS keeps the profile directly in Application Support; there is no
    // extra `User Data` level.
    const support = join(homedir(), 'Library', 'Application Support')
    out.push(join(support, 'DoubaoWork'))
    out.push(join(support, 'Doubao'))
  }
  return [...new Set(out)].filter((dir) => existsSync(join(dir, 'Local State')))
}

/** Locate the client root that actually holds a `Local State` file. */
export async function resolveUserDataDir(configured) {
  if (configured && configured !== 'auto') {
    const dir = configured.endsWith('User Data') ? configured : join(configured, 'User Data')
    if (!existsSync(join(dir, 'Local State'))) {
      throw new Error(`在 ${dir} 找不到豆包客户端的 Local State 文件。请填客户端的 User Data 目录。`)
    }
    return dir
  }
  const found = candidateUserDataDirs()
  if (!found.length) {
    const where = process.platform === 'darwin'
      ? '~/Library/Application Support/DoubaoWork'
      : (process.env.LOCALAPPDATA || '%LOCALAPPDATA%') + ' 下的 Doubao、DoubaoWork'
    throw new Error(
      '本机没有找到已登录的豆包客户端。请先安装并登录一次豆包（或豆包工作），' +
      '或者在插件里改用「粘贴 Cookie」登录。查找过的位置：' + where + '。',
    )
  }
  return found[0]
}

/** Chromium's AES key, unprotected through DPAPI. */
async function masterKey(userDataDir) {
  const statePath = join(userDataDir, 'Local State')
  let state
  try {
    state = JSON.parse(await readFile(statePath, 'utf8'))
  } catch (cause) {
    if (cause.code === 'ENOENT') throw new Error(`找不到 ${statePath}。请确认豆包客户端已安装并登录。`)
    throw new Error(`读取 ${statePath} 失败：${cause.message}`)
  }
  const encoded = state?.os_crypt?.encrypted_key
  // macOS builds carry no `os_crypt` at all; the key sits in the keychain.
  if (!encoded) return { key: await keychainKey(userDataDir), state, cipher: 'aes-128-cbc' }
  const raw = Buffer.from(encoded, 'base64')
  if (!raw.subarray(0, 5).equals(DPAPI_PREFIX)) throw new Error('encrypted_key 不是 DPAPI 格式。')
  const key = await unprotect(raw.subarray(5))
  if (key.length !== 32) throw new Error(`客户端主密钥长度异常：${key.length} 字节。`)
  return { key, state, cipher: 'aes-256-gcm' }
}

/**
 * Read the client's Safe Storage password out of the login keychain and derive
 * Chromium's cookie key from it.
 *
 * Both `-s` and `-a` are always given: a lookup with only `-s` makes macOS
 * prompt for keychain access, and a GUI prompt is not something a plugin may
 * block on. The service name follows the data directory's own name, and the
 * account is that name minus " Browser".
 */
async function keychainKey(userDataDir) {
  if (process.platform !== 'darwin') {
    throw new Error(
      '客户端配置里没有 os_crypt.encrypted_key，无法解读登录态。' +
      '这个客户端只支持 Windows 与 macOS，当前平台不在其中。',
    )
  }
  // A headless run cannot answer the keychain prompt, so an explicit password
  // may be supplied instead. It is the same string the keychain holds.
  const override = process.env.DSH_DOUBAOWORK_SAFE_STORAGE_KEY
  if (override) return deriveMacKey(override)
  const appName = basename(userDataDir) === 'User Data' ? basename(join(userDataDir, '..')) : basename(userDataDir)
  // The entry the client creates is "<app> Browser Safe Storage" with the
  // account "<app> Browser"; both halves are derived from the data directory.
  const accounts = [`${appName}${KEYCHAIN_ACCOUNT_SUFFIX}`, 'DoubaoWork Browser', 'Doubao Browser']
  const services = accounts.map((account) => `${account} ${KEYCHAIN_SERVICE_SUFFIX}`)
  services.push('DoubaoWork Browser Safe Storage', 'Doubao Browser Safe Storage')

  const seen = new Set()
  const failures = []
  // Reading a password may raise an approval dialog, and each attempt that does
  // so is another dialog the user has to dismiss, so the existing items are
  // enumerated first (that listing never prompts) and only those are unlocked.
  for (const service of services) {
    if (seen.has(service)) continue
    seen.add(service)
    for (const account of await existingEntries(service, accounts)) {
      const password = await readKeychainPassword(service, account, failures)
      if (password) return deriveMacKey(password)
    }
  }
  throw new Error(
    '没能在钥匙串里找到豆包客户端的 Safe Storage 密钥（已尝试 ' + [...seen].join('、') + '）。' +
    '若弹出「security 想要使用钥匙串」的授权框，请选择「始终允许」后重试；' +
    '也可以改用「粘贴 Cookie」。' +
    (failures.length ? ` 失败明细：${failures.slice(0, 3).join('; ')}` : ''),
  )
}

/**
 * Read one password, retrying a refused approval.
 *
 * macOS answers `errSecAuthFailed` (exit 161) even for an item the user just
 * allowed, and then allows it again moments later — observed repeatedly on the
 * same entry. Treating the first refusal as "no key" would fail an import that
 * would have succeeded on the next try, so a refusal is retried a couple of
 * times with a short pause before it is reported.
 */
async function readKeychainPassword(service, account, failures) {
  for (let attempt = 1; attempt <= KEYCHAIN_ATTEMPTS; attempt++) {
    try {
      const { stdout } = await run('security', ['find-generic-password', '-s', service, '-a', account, '-w'], { timeout: KEYCHAIN_TIMEOUT_MS })
      const password = stdout.trim()
      if (password) return password
      break
    } catch (cause) {
      const timedOut = Boolean(cause.killed)
      const detail = timedOut ? '等待钥匙串授权超时' : firstLine(cause.stderr || cause.message)
      if (attempt === KEYCHAIN_ATTEMPTS) {
        // The prompt itself is clickable, so it is worth naming rather than
        // reporting as "not found".
        failures.push(`${service}/${account}: ${detail}`)
        break
      }
      await new Promise((resolve) => setTimeout(resolve, KEYCHAIN_RETRY_MS))
    }
  }
  return undefined
}

/**
 * Which of the candidate accounts actually have an item under this service.
 *
 * `security find-generic-password` without `-w` prints the attributes and needs
 * no approval, so this doubles as the existence check that keeps the prompting
 * loop down to real entries. A listing failure means "no item here".
 */
async function existingEntries(service, accounts) {
  let listing
  try {
    const { stdout } = await run('security', ['find-generic-password', '-s', service], { timeout: KEYCHAIN_TIMEOUT_MS })
    listing = stdout
  } catch {
    return []
  }
  const match = listing.match(/"acct"<blob>="([^"]*)"/)
  const found = match ? [match[1]] : []
  // The listing shows one item; the caller's order decides which account is
  // tried first, so keep it and fall back to the listed one.
  const ordered = accounts.filter((account) => found.includes(account))
  return ordered.length ? ordered : found
}

/**
 * Chromium's macOS cookie key: PBKDF2 over the Safe Storage password's own
 * bytes. Decoding that password as base64 yields a key that decrypts nothing.
 */
function deriveMacKey(password) {
  return pbkdf2Sync(Buffer.from(password, 'utf8'), Buffer.from(KEYCHAIN_SALT), KEYCHAIN_ITERATIONS, 16, 'sha1')
}

function firstLine(text) {
  return String(text || '').split('\n')[0].slice(0, 160) || '未知错误'
}

/**
 * Decrypt one Chromium cookie value; returns '' when it cannot be read.
 *
 * Two shapes are supported, picked by the key length the platform produced:
 *  - Windows: AES-256-GCM under a DPAPI-protected key; the `v10`/`v11` header is
 *    followed by a 12-byte nonce and a trailing 16-byte tag.
 *  - macOS: AES-128-CBC under a keychain-derived key; the header is followed by
 *    the ciphertext alone, with a fixed 0x20 IV and PKCS#7 padding.
 */
export function decryptValue(key, encrypted, host, cipher) {
  if (!encrypted?.length) return ''
  const prefix = encrypted.subarray(0, 3).toString('ascii')
  if (prefix === 'v20' || prefix === 'v21') {
    throw new Error(
      '这份登录态使用 app-bound 加密（' + prefix + '），插件进程解不开。' +
      '请在豆包客户端里退出登录再重新登录一次（会换回 v10），或改用粘贴 Cookie。',
    )
  }
  if (prefix !== 'v10' && prefix !== 'v11') return encrypted.toString('utf8')
  const mode = cipher || (key.length === 16 ? 'aes-128-cbc' : 'aes-256-gcm')
  let plain
  if (mode === 'aes-128-cbc') {
    const decipher = createDecipheriv('aes-128-cbc', key, KEYCHAIN_IV)
    plain = Buffer.concat([decipher.update(encrypted.subarray(3)), decipher.final()])
  } else {
    const nonce = encrypted.subarray(3, 15)
    const payload = encrypted.subarray(15)
    if (payload.length < 17) return ''
    const tag = payload.subarray(payload.length - 16)
    const body = payload.subarray(0, payload.length - 16)
    const decipher = createDecipheriv('aes-256-gcm', key, nonce)
    decipher.setAuthTag(tag)
    plain = Buffer.concat([decipher.update(body), decipher.final()])
  }
  // Chromium prefixes the host digest; the digest is over the host_key exactly
  // as stored (".doubao.com" keeps its dot), so try the shapes seen in the wild.
  if (plain.length > 32) {
    const candidates = [host, host.replace(/^\./, ''), `.${host.replace(/^\./, '')}`]
    for (const candidate of candidates) {
      const digest = createHash('sha256').update(candidate).digest()
      if (plain.subarray(0, 32).equals(digest)) { plain = plain.subarray(32); break }
    }
  }
  return plain.toString('utf8')
}

/** Every profile directory that could hold login state, newest Cookies first. */
export function candidateProfiles(userDataDir) {
  const out = []
  const push = (relative) => {
    const dir = join(userDataDir, relative)
    const cookies = join(dir, 'Network', 'Cookies')
    const legacy = join(dir, 'Cookies')
    const source = existsSync(cookies) ? cookies : existsSync(legacy) ? legacy : undefined
    if (!source) return
    let mtime = 0
    try { mtime = statSync(source).mtimeMs } catch { /* treat as oldest */ }
    out.push({ relative, dir, source, mtime })
  }

  try {
    const usersDir = join(userDataDir, 'aha', 'users')
    if (existsSync(usersDir)) {
      for (const hash of readdirSync(usersDir)) push(join('aha', 'users', hash, 'profile_explorer'))
    }
  } catch { /* ignore */ }

  push('Default')
  try {
    for (const name of readdirSync(userDataDir)) {
      if (/^Profile \d+$/.test(name)) push(name)
    }
  } catch { /* ignore */ }

  return out.sort((a, b) => b.mtime - a.mtime)
}

/** Copy a locked Cookies database aside and read it. */
async function readCookieRows(source) {
  const temp = await mkdtemp(join(tmpdir(), 'dsh-doubaowork-'))
  try {
    const snapshot = join(temp, 'Cookies')
    await copyFile(source, snapshot)
    for (const suffix of ['-wal', '-shm']) {
      try { await copyFile(`${source}${suffix}`, `${snapshot}${suffix}`) } catch { /* absent is fine */ }
    }
    return (await readCookies(snapshot)).rows
  } finally {
    await rm(temp, { recursive: true, force: true }).catch(() => {})
  }
}

/** Tea SDK tokens (web_id / user_unique_id) from a profile's Local Storage. */
async function readTeaTokens(profileDir) {
  const dir = join(profileDir, 'Local Storage', 'leveldb')
  let names
  try { names = await readdir(dir) } catch { return undefined }
  let best
  for (const name of names) {
    if (!/\.(log|ldb)$/.test(name)) continue
    let raw
    try { raw = await readFile(join(dir, name)) } catch { continue }
    const text = raw.toString('latin1')
    const pattern = /__tea_cache_tokens_1044603[\s\S]{0,80}?(\{"[^]*?\})(?=[^\x20-\x7e]|$)/g
    let match
    while ((match = pattern.exec(text))) {
      try {
        const parsed = JSON.parse(match[1])
        if (parsed && (parsed.web_id != null || parsed.user_unique_id != null)) best = parsed
      } catch { /* a half-written record is not the answer */ }
    }
  }
  return best
}

/**
 * The client version, when `Local State` does not carry one.
 *
 * The macOS build writes no version into `Local State`; the bundle's
 * `Info.plist` is the authority there. `Last Version` holds Chromium's version,
 * not the client's, so it is deliberately not used.
 */
async function readLastVersion(userDataDir) {
  if (process.platform !== 'darwin') return undefined
  const appName = basename(userDataDir) === 'User Data' ? basename(join(userDataDir, '..')) : basename(userDataDir)
  const candidates = [`/Applications/${appName}.app`, join(homedir(), 'Applications', `${appName}.app`)]
  for (const app of candidates) {
    const plist = join(app, 'Contents', 'Info.plist')
    if (!existsSync(plist)) continue
    try {
      const { stdout } = await run('plutil', ['-convert', 'json', '-o', '-', plist], { timeout: 5000 })
      const version = String(JSON.parse(stdout)?.CFBundleShortVersionString ?? '').trim()
      if (version) return version
    } catch { /* a missing version is not a failure worth reporting */ }
  }
  return undefined
}

/**
 * Import every signed-in profile of this machine.
 * @returns {Promise<{userDataDir: string, accounts: object[], skipped: object[]}>}
 */
export async function importDesktop(configuredDir) {
  const userDataDir = await resolveUserDataDir(configuredDir)
  const { key, state, cipher } = await masterKey(userDataDir)
  const deviceId = String(state?.aha?.device?.device_id ?? '')
  const clientVersion = String(state?.doubao_version || state?.app_version || '') || (await readLastVersion(userDataDir))

  const accounts = []
  const skipped = []
  for (const profile of candidateProfiles(userDataDir)) {
    let rows
    try {
      rows = await readCookieRows(profile.source)
    } catch (cause) {
      skipped.push({ profile: profile.relative, reason: `Cookies 读不出来：${cause.message}` })
      continue
    }
    const jar = {}
    for (const row of rows) {
      const host = String(row.host || '')
      if (!ACCEPTED_HOST.test(host)) continue
      let value = typeof row.value === 'string' ? row.value : ''
      if (!value && row.encrypted?.length) {
        try { value = decryptValue(key, Buffer.from(row.encrypted), host, cipher) } catch (cause) {
          skipped.push({ profile: profile.relative, reason: cause.message })
          continue
        }
      }
      if (!value) continue
      // A failed decrypt yields a replacement-character-laden string; a cookie
      // header built from it throws at fetch time, so drop it here instead.
      if (/[^\x20-\x7e]/.test(value)) continue
      if (!(row.name in jar)) jar[row.name] = value
    }
    const sessionId = jar.sessionid || jar.sessionid_ss
    if (!sessionId) {
      skipped.push({ profile: profile.relative, reason: '这个配置里没有豆包登录会话。' })
      continue
    }
    const tokens = await readTeaTokens(profile.dir)
    accounts.push({
      profile: profile.relative,
      cookies: jar,
      deviceId,
      webId: tokens?.web_id != null ? String(tokens.web_id) : '',
      clientVersion,
    })
  }
  return { userDataDir, accounts, skipped }
}
