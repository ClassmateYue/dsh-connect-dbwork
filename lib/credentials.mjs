/**
 * Where the account cookie jars live.
 *
 * The state file keeps metadata only (id, label, device ids, cached readings);
 * the jar itself belongs to the credential store:
 *
 *  - `keychain`: the macOS login keychain (see keychain.mjs). Default on hosts
 *    where `/usr/bin/security` exists.
 *  - `file`: the old layout, cookies inside the state file. Used on non-macOS
 *    hosts, when the user sets DSH_DOUBAOWORK_CREDENTIAL_STORE=file, and as the
 *    automatic fallback if the keychain refuses a write.
 *
 * A read cache keeps the hot path (every state read) free of child processes:
 * the keychain is touched when a jar is first needed, changes, or is removed.
 */
import {
  deleteKeychainItem,
  keychainSupported,
  readKeychainItem,
  writeKeychainItem,
} from './keychain.mjs'

const ENV_NAME = 'DSH_DOUBAOWORK_CREDENTIAL_STORE'

/** id -> { json, jar } so unchanged jars never hit the keychain twice. */
const cache = new Map()

let forcedFileReason = ''

/**
 * The active mode. `keychain` only while the host supports it and no earlier
 * write has demoted this process to the file store.
 */
export function credentialMode() {
  const requested = String(process.env[ENV_NAME] ?? '').trim().toLowerCase()
  if (requested === 'file') return 'file'
  if (!keychainSupported()) return 'file'
  return forcedFileReason ? 'file' : 'keychain'
}

/** Why the keychain was abandoned this process, if it was. */
export function fileFallbackReason() {
  return forcedFileReason
}

/**
 * Demote this process to the file store.
 *
 * Called when a keychain write fails. The caller keeps the jar in the state
 * file, so nothing is lost; the reason is surfaced in `/diagnostics`.
 */
export function useFileStore(reason) {
  if (!forcedFileReason) forcedFileReason = String(reason || '未知原因')
}

/** Whether this jar still has to be written (no cached copy or a changed one). */
export function credentialsPending(accountId, jar) {
  const cached = cache.get(String(accountId))
  return !cached || cached.json !== JSON.stringify(jar)
}

/** Read one jar from the store; `null` when the store has no item for it. */
export async function readCredentials(accountId) {
  const id = String(accountId)
  const cached = cache.get(id)
  if (cached) return cached.jar
  if (credentialMode() !== 'keychain') return null
  const jar = await readKeychainItem(id)
  if (jar) {
    cache.set(id, { json: JSON.stringify(jar), jar })
  }
  return jar
}

/** Write one jar. Throws when the store refuses; callers decide the fallback. */
export async function writeCredentials(accountId, jar) {
  if (credentialMode() !== 'keychain') return
  await writeKeychainItem(accountId, jar)
  cache.set(String(accountId), { json: JSON.stringify(jar), jar })
}

/** Drop one jar from the store and the cache. */
export async function deleteCredentials(accountId) {
  const id = String(accountId)
  cache.delete(id)
  if (credentialMode() !== 'keychain') return
  await deleteKeychainItem(id)
}

/** Force a fresh keychain read (bypassing the cache); used to verify migrations. */
export async function readCredentialsFresh(accountId) {
  if (credentialMode() !== 'keychain') return null
  const jar = await readKeychainItem(String(accountId))
  if (jar) cache.set(String(accountId), { json: JSON.stringify(jar), jar })
  return jar
}

/** What `/diagnostics` reports about the credential store. */
export function credentialSnapshot() {
  return {
    store: credentialMode(),
    cached: cache.size,
    fallbackReason: fileFallbackReason(),
  }
}

/** Forget every cached jar in this process (plugin reload, tests). */
export function resetCredentialCache() {
  cache.clear()
  forcedFileReason = ''
}
