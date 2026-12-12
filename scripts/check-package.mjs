#!/usr/bin/env node
/**
 * 发布前检查：这个包里到底有哪些文件，里面有没有不该出现的东西。
 *
 * 触发方式：
 *   node scripts/check-package.mjs        # 手动审计
 *   npm publish / pnpm publish             # prepublishOnly 自动跑
 *   pnpm run check:package                # 同上
 *
 * 检查项：
 *  1. 包清单（优先用 `npm pack --dry-run --json`，取不到就按 package.json 的
 *     files 白名单展开）里，不得出现运行态/凭据/临时文件；
 *  2. 包内文本不得命中 Cookie 特征串（防止把真实 sessionid 写进示例或文档）；
 *  3. main / icon / exports / dsh 段引用的路径必须真的存在，且被 files 覆盖
 *     （否则发布出去会 "少文件"）；
 *  4. name / displayName / version / description / LICENSE 基本一致性。
 *
 * 退出码：0 通过；1 有问题（逐条打印）。
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const root = process.cwd()
const problems = []
const notes = []

function fail(message) {
  problems.push(message)
}

function note(message) {
  notes.push(message)
}

function readJson(relPath) {
  return JSON.parse(readFileSync(join(root, relPath), 'utf8'))
}

const pkg = readJson('package.json')
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/

// ---------------------------------------------------------------- 文件清单

/** Walk a directory, returning package-relative paths. */
function walk(dir, out, base = dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue
      walk(full, out, base)
    } else if (entry.isFile()) {
      out.push(relative(root, full).split('\\').join('/'))
    }
  }
}

/** Expand the `files` whitelist into concrete paths (supports dirs and `dir/*.ext`). */
function fromWhitelist() {
  const out = []
  const entries = Array.isArray(pkg.files) ? pkg.files : []
  for (const entry of entries) {
    const cleaned = String(entry).replace(/\s+/g, '')
    const star = cleaned.indexOf('*')
    if (star >= 0) {
      const dirPart = cleaned.slice(0, cleaned.lastIndexOf('/', star))
      const suffix = cleaned.slice(cleaned.indexOf('*') + 1)
      const dir = join(root, dirPart || '.')
      if (!existsSync(dir)) continue
      for (const name of readdirSync(dir)) {
        if (suffix && !name.endsWith(suffix)) continue
        const full = join(dir, name)
        if (statSync(full).isFile()) out.push(relative(root, full).split('\\').join('/'))
      }
      continue
    }
    const full = join(root, cleaned)
    if (!existsSync(full)) continue
    if (statSync(full).isDirectory()) walk(full, out)
    else out.push(cleaned)
  }
  return out
}

/** Prefer npm's own view of the tarball, so the check matches what ships. */
function fromNpmPack() {
  try {
    const stdout = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 60_000,
      maxBuffer: 8 * 1024 * 1024,
    })
    const parsed = JSON.parse(stdout)
    const first = Array.isArray(parsed) ? parsed[0] : parsed
    const files = first?.files
    if (!Array.isArray(files)) return null
    return files.map((row) => String(row.path).split('\\').join('/'))
  } catch (error) {
    note(`npm pack --dry-run 不可用（${String(error?.message ?? error).split('\n')[0]}），改用 files 白名单展开`)
    return null
  }
}

const shipped = fromNpmPack() ?? fromWhitelist()

if (!shipped.length) fail('包清单为空：files 白名单没展开出任何文件')
if (shipped.length) note(`包内 ${shipped.length} 个文件`)

// ------------------------------------------------------------ 不该出现的文件

const FORBIDDEN_PATH = [
  [/(^|\/)[^/]*(\.cn\.json|live-state\.json)$/i, '运行态状态文件（含账号 Cookie）'],
  [/(^|\/)[^/]*\.bak$/i, '备份文件'],
  [/(^|\/)[^/]*\.corrupt-.+$/i, '损坏状态文件的副本'],
  [/(^|\/)[^/]*(\.log|\.tmp)$/i, '日志/临时文件'],
  [/^node_modules\//i, 'node_modules'],
  [/(^|\/)\.git\//i, '.git 目录'],
  [/(^|\/)(\.DS_Store|Thumbs\.db)$/i, '系统垃圾文件'],
  [/(^|\/).*(\.pem|\.p12|\.keychain|id_rsa|\.netrc)$/i, '密钥/凭据文件'],
]

for (const path of shipped) {
  for (const [pattern, what] of FORBIDDEN_PATH) {
    if (pattern.test(path)) fail(`包内出现${what}：${path}`)
  }
}

// --------------------------------------------------------------- Cookie 特征

const TEXT_EXT = /\.(js|mjs|cjs|json|md|yml|yaml|txt|svg|html|css)$/i
const SECRET_PATTERNS = [
  [/(sessionid|sessionid_ss|sid_guard|sid_tt|uid_tt)\s*[=:]\s*["']?[A-Za-z0-9%._\-+/]{24,}/, '疑似真实 Cookie 值'],
  [/"(sessionid|sessionid_ss|sid_guard)"\s*:\s*"[^"]{16,}"/, '疑似真实 Cookie 值'],
  [/eyJ[A-Za-z0-9_\-]{12,}\.[A-Za-z0-9_\-]{12,}\.[A-Za-z0-9_\-]{8,}/, '疑似 JWT/Bearer'],
]
const MAX_SCAN = 2 * 1024 * 1024
for (const path of shipped) {
  if (!TEXT_EXT.test(path)) continue
  const full = join(root, path)
  if (!existsSync(full) || statSync(full).size > MAX_SCAN) continue
  const text = readFileSync(full, 'utf8')
  for (const [pattern, what] of SECRET_PATTERNS) {
    const match = text.match(pattern)
    if (!match) continue
    // 命中处只报位置，绝不把疑似凭据本身打印到日志里。
    const head = text.slice(0, match.index)
    const line = head.split('\n').length
    fail(`${path}:${line} 命中${what}（已隐去内容；请确认不是真实凭据）`)
  }
}

// ------------------------------------------------- 包清单必须覆盖被引用的路径

const referenced = []
if (typeof pkg.main === 'string') referenced.push(['main', pkg.main])
if (typeof pkg.icon === 'string') referenced.push(['icon', pkg.icon])
if (pkg.dsh?.bundle?.patch) referenced.push(['dsh.bundle.patch', pkg.dsh.bundle.patch])
for (const [key, value] of Object.entries(pkg.exports ?? {})) {
  const target = typeof value === 'string' ? value : value?.default
  if (typeof target === 'string' && !target.includes('*')) referenced.push([`exports["${key}"]`, target])
}
const shippedSet = new Set(shipped)
for (const [what, target] of referenced) {
  const rel = String(target).replace(/^\.\//, '')
  if (!existsSync(join(root, rel))) {
    fail(`${what} 指向的 ${rel} 不存在`)
    continue
  }
  if (!shippedSet.has(rel)) fail(`${what} 指向的 ${rel} 没有被 files 白名单收录，发布后会缺失`)
}

// --------------------------------------------------------------- 元数据一致性

if (pkg.name !== 'dsh-connect-dbwork') fail(`package.json name 应为 dsh-connect-dbwork，实际 ${pkg.name}`)
if (typeof pkg.displayName !== 'string' || !pkg.displayName.trim()) fail('package.json 缺少 displayName')
if (!SEMVER.test(String(pkg.version))) fail(`version 不是 semver：${pkg.version}`)
if (typeof pkg.description !== 'string' || pkg.description.trim().length < 40) fail('description 过短，插件管理界面会显得空')
if (pkg.private !== true) {
  note('package.json 的 private 不是 true：`npm publish` 将真的能发布。如果你依赖 check:package 兜底，请确认这是有意的')
}
if (!existsSync(join(root, 'LICENSE'))) fail('缺少 LICENSE')
if (existsSync(join(root, 'node_modules'))) note('仓库里存在 node_modules（不会打包，但别提交）')

// -------------------------------------------------------------------- 结果

for (const message of notes) console.log(`· ${message}`)
if (!problems.length) {
  console.log(`\n✅ 发布物检查通过：${pkg.name}@${pkg.version}，${shipped.length} 个文件，无运行态/凭据/临时文件。`)
  process.exit(0)
}
console.error(`\n❌ 发布物检查发现 ${problems.length} 个问题：`)
for (const message of problems) console.error(` - ${message}`)
console.error('\n修好之后重新运行 `node scripts/check-package.mjs`。')
process.exit(1)
