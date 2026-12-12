/**
 * Windows DPAPI, without a native module.
 *
 * Chromium protects its cookie AES key with DPAPI under the current user. Node
 * has no binding for it, so this shells out to PowerShell's
 * ProtectedData.Unprotect and reads back the key as hex. Nothing but the key
 * leaves the child process, and the key never touches disk.
 */
import { spawn } from 'node:child_process'

const SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$raw = [Convert]::FromBase64String($env:DSW_DPAPI_BLOB)
$plain = [System.Security.Cryptography.ProtectedData]::Unprotect($raw, $null, 'CurrentUser')
[Console]::Out.Write(($plain | ForEach-Object { $_.ToString('x2') }) -join '')
`

const DEFAULT_TIMEOUT_MS = 10_000

/**
 * Unprotect one DPAPI blob (Buffer) for the current Windows user.
 * `timeoutMs` bounds how long PowerShell may run before it is killed.
 */
export function unprotect(blob, timeoutMs = DEFAULT_TIMEOUT_MS) {
  return run(SCRIPT, { DSW_DPAPI_BLOB: Buffer.from(blob).toString('base64') }, timeoutMs)
}

function run(script, env, timeoutMs) {
  const limit = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS
  return new Promise((resolve, reject) => {
    let child
    try {
      child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        windowsHide: true,
        env: { ...process.env, ...env },
      })
    } catch (error) {
      reject(new Error(`无法启动 PowerShell 以解读本机密钥：${error.message}`))
      return
    }
    let out = ''
    let err = ''
    let settled = false
    let timer

    const onStdout = (chunk) => { out += chunk }
    const onStderr = (chunk) => { err += chunk }

    const finish = (callback, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      // The data pipes are no longer interesting once the result is decided.
      child.stdout?.removeListener('data', onStdout)
      child.stderr?.removeListener('data', onStderr)
      callback(value)
    }

    const onError = (error) => {
      finish(reject, new Error(`无法启动 PowerShell 以解读本机密钥：${error.message}`))
    }

    const onClose = (code, signal) => {
      if (signal) {
        finish(reject, new Error(`DPAPI 解保护被信号 ${signal} 终止。`))
        return
      }
      if (code !== 0) {
        finish(reject, new Error(`DPAPI 解保护失败（PowerShell 退出码 ${code}）：${err.trim().slice(0, 300) || '无输出'}`))
        return
      }
      const hex = out.trim()
      if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) {
        finish(reject, new Error('DPAPI 解保护没有返回二进制密钥。'))
        return
      }
      finish(resolve, Buffer.from(hex, 'hex'))
    }

    timer = setTimeout(() => {
      // Kill first: returning a timeout while PowerShell keeps running would
      // leave a stray process holding the request open.
      try { child.kill('SIGKILL') } catch { /* already gone */ }
      const error = new Error(`DPAPI 解保护超时（${limit}ms）：PowerShell 没有返回结果。`)
      error.code = 'dpapi_timeout'
      finish(reject, error)
    }, limit)

    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', onStdout)
    child.stderr?.on('data', onStderr)
    child.on('error', onError)
    child.on('close', onClose)
  })
}
