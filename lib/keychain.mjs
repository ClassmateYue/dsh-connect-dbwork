/**
 * The macOS login keychain, through `/usr/bin/security`.
 *
 * A zero-dependency plugin cannot link a native keychain framework, so this is
 * the only route macOS offers: one `security` child process per read/write.
 * Items are generic passwords addressed by (service, account):
 *
 *   service = dsh-connect-dbwork
 *   account = the plugin's stable account id (see accountIdOf in upstream.mjs)
 *   password = the cookie jar as JSON
 *
 * The item's ACL is owned by `security` itself, not by this plugin, so the item
 * is only as private as "same user + unlocked keychain + knows the service
 * name". What it does buy is at-rest encryption: the keychain database is
 * encrypted with the login password, so backups, sync copies and stray
 * `~/.dsh` snapshots hold no usable cookie jar.
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

const SECURITY = '/usr/bin/security'
const TIMEOUT_MS = 10_000
/** Item not found: `security` exits with 44 (errSecItemNotFound). */
const ITEM_NOT_FOUND = 44

export const KEYCHAIN_SERVICE = 'dsh-connect-dbwork'

/** Whether this host can talk to a keychain at all. */
export function keychainSupported() {
  return process.platform === 'darwin' && existsSync(SECURITY)
}

async function run(args) {
  try {
    return await execFileAsync(SECURITY, args, { timeout: TIMEOUT_MS, maxBuffer: 1024 * 1024 })
  } catch (error) {
    const code = Number(error?.code)
    const stderr = String(error?.stderr ?? '').trim()
    if (code === ITEM_NOT_FOUND || /could not be found/i.test(stderr)) return null
    const reason = stderr || (error?.message ? String(error.message) : '未知错误')
    throw new Error(`钥匙串操作失败：${reason}`)
  }
}

/**
 * Read one cookie jar. `null` means "no such item" — the caller decides whether
 * that is an unimported account or a lost credential.
 */
export async function readKeychainItem(accountId) {
  const result = await run(['find-generic-password', '-s', KEYCHAIN_SERVICE, '-a', String(accountId), '-w'])
  if (!result) return null
  const text = String(result.stdout ?? '').trim()
  if (!text) return null
  try {
    const parsed = JSON.parse(text)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    throw new Error('钥匙串里的凭据不是合法 JSON，可能被其它工具改写过。')
  }
}

/**
 * Write (or replace) one cookie jar. `-U` updates an existing item instead of
 * failing; the write is verified by the caller when losing the old copy matters.
 */
export async function writeKeychainItem(accountId, cookies) {
  const payload = JSON.stringify(cookies)
  const result = await run(['add-generic-password', '-s', KEYCHAIN_SERVICE, '-a', String(accountId), '-w', payload, '-U'])
  if (!result) throw new Error('钥匙串拒绝写入凭据。')
}

/** Remove one item; a missing item is not an error (idempotent). */
export async function deleteKeychainItem(accountId) {
  await run(['delete-generic-password', '-s', KEYCHAIN_SERVICE, '-a', String(accountId)])
}
