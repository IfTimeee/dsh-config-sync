import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, scryptSync } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { homedir, hostname } from 'node:os'
import { isAbsolute, join, resolve, delimiter } from 'node:path'
import z from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'dsh-config-sync'
export const inject = ['tools']

const SCHEMA = 1
const VERSION = '0.4.3'
const USER_AGENT = `dsh-config-sync/${VERSION}`
const OPEN_UI_TIMER_MS = 800
const DEFAULT_ROWS = ['llm-pi-ai', 'dsh-llm-openai-completions', 'agent-preset-registry']
const SKIP_DIRS = new Set(['node_modules', '.git', '.pnpm', 'dist-cache'])

/**
 * Every field is volatile so the settings page can read and edit this row live:
 * the WebDAV target is applied without restarting the plugin, and `request` /
 * `status` form a small command channel between the page and this Host half.
 */
export const Config = z.object({
  baseUrl: z.string().default('').volatile(),
  rootPath: z.string().default('/dsh-config-sync').volatile(),
  username: z.string().default('').volatile(),
  passwordRef: z.string().default('DSH_SYNC_WEBDAV_PASSWORD').volatile(),
  passphraseRef: z.string().default('DSH_SYNC_PASSPHRASE').volatile(),
  rows: z.array(z.string()).default(DEFAULT_ROWS).volatile(),
  secretRefs: z.array(z.string()).default([]).volatile(),
  includeSecrets: z.boolean().default(false).volatile(),
  deviceLabel: z.string().default('').volatile(),
  // Reserved for older builds that drove the page through configuration; the
  // settings page now calls the token-guarded bridge route instead.
  request: z.string().default('').volatile(),
  status: z.string().default('').volatile(),
})

/** Read a config field that may be a live volatile accessor. */
function readField(value, fallback) {
  if (value !== null && typeof value === 'object' && typeof value.get === 'function') {
    const current = value.get()
    return current === undefined || current === null ? fallback : current
  }
  return value === undefined || value === null ? fallback : value
}

function defaultConfig(raw) {
  const text = (value, fallback) => {
    const current = readField(value, fallback)
    return typeof current === 'string' && current.trim() ? current.trim() : fallback
  }
  const flag = (value, fallback) => {
    const current = readField(value, fallback)
    return typeof current === 'boolean' ? current : fallback
  }
  const list = (value, fallback) => {
    const current = readField(value, fallback)
    return Array.isArray(current) ? current.filter((item) => typeof item === 'string') : fallback
  }
  const rows = list(raw?.rows, DEFAULT_ROWS)
  return {
    baseUrl: text(raw?.baseUrl, ''),
    rootPath: text(raw?.rootPath, '/dsh-config-sync'),
    username: text(raw?.username, ''),
    passwordRef: text(raw?.passwordRef, 'DSH_SYNC_WEBDAV_PASSWORD'),
    passphraseRef: text(raw?.passphraseRef, 'DSH_SYNC_PASSPHRASE'),
    rows: rows.length > 0 ? rows : DEFAULT_ROWS,
    secretRefs: list(raw?.secretRefs, []),
    includeSecrets: flag(raw?.includeSecrets, false),
    deviceLabel: text(raw?.deviceLabel, ''),
    request: text(raw?.request, ''),
    timeoutMs: Number.isFinite(readField(raw?.timeoutMs, 20000)) && readField(raw?.timeoutMs, 20000) >= 1000
      ? readField(raw?.timeoutMs, 20000)
      : 20000,
    maxBundleBytes: Number.isFinite(readField(raw?.maxBundleBytes, 8 * 1024 * 1024))
      ? readField(raw?.maxBundleBytes, 8 * 1024 * 1024)
      : 8 * 1024 * 1024,
  }
}

function homeDir() {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

function profileDir() {
  if (process.env.DSH_PROFILE_DIR) return process.env.DSH_PROFILE_DIR
  return join(homeDir(), 'profiles', process.env.DSH_PROFILE || 'desktop')
}

function stateDir() {
  return join(homeDir(), 'dsh-config-sync')
}

function stateFile() {
  return join(stateDir(), 'state.json')
}

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map((item) => stableJson(item)).join(',')}]`
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort()
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value)
}

/** Where this process could look for pnpm, and what it found there. */
async function locatePnpm() {
  const names = process.platform === 'win32' ? ['pnpm.cmd', 'pnpm.exe', 'pnpm'] : ['pnpm']
  const dirs = []
  if (process.env.PNPM_HOME) dirs.push(process.env.PNPM_HOME)
  for (const dir of String(process.env.PATH ?? '').split(delimiter)) {
    if (dir) dirs.push(dir)
  }
  for (const dir of dirs) {
    for (const name of names) {
      try {
        const stat = await fs.stat(join(dir, name))
        if (stat.isFile()) return { path: join(dir, name), dirs }
      } catch {
        // A missing candidate just means the next directory is tried.
      }
    }
  }
  return { path: null, dirs }
}

function digest(value) {
  return createHash('sha256').update(stableJson(value)).digest('hex').slice(0, 16)
}

/**
 * `ChangeResult` carries the real cause in `error.diagnostic` and
 * `packageResult`; the bare `operation-error` code alone says nothing about
 * why an install failed on another machine.
 */
function changeDetail(change) {
  const parts = []
  if (typeof change?.error?.code === 'string') parts.push(change.error.code)
  if (typeof change?.error?.diagnostic === 'string' && change.error.diagnostic.trim()) {
    parts.push(change.error.diagnostic.trim().slice(0, 600))
  }
  const pkg = change?.packageResult
  if (pkg) {
    const bits = []
    if (pkg.kind) bits.push(String(pkg.kind))
    bits.push(`exit ${pkg.exitCode}`)
    if (pkg.timedOut) bits.push('timeout')
    parts.push(`pnpm ${bits.join(' ')}`)
    if (pkg.logPath) parts.push(`日志 ${pkg.logPath}`)
    const tail = String(pkg.output ?? '')
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(-3)
      .join(' / ')
    if (tail) parts.push(tail)
  }
  if (Array.isArray(change?.warnings) && change.warnings.length > 0) parts.push(change.warnings.join('；'))
  const text = parts.filter(Boolean).join('：')
  return text.length > 900 ? `${text.slice(0, 900)}…` : text
}

/** A failing install is actionable only once the reason names the missing tool. */
function changeHint(change) {
  const kind = String(change?.packageResult?.kind ?? '')
  const output = String(change?.packageResult?.output ?? '')
  if (kind === 'pnpm-missing' || /spawn pnpm ENOENT|pnpm[^\n]*ENOENT/i.test(output)) {
    const path = String(process.env.PATH ?? '（空）')
    const home = process.env.PNPM_HOME ? `PNPM_HOME=${process.env.PNPM_HOME}` : 'PNPM_HOME 未设置'
    return `这台机器上跑 dsh 的进程找不到 pnpm（你 shell 里能跑不代表它也能）：DSH 安装插件全部由 pnpm 执行。它实际用的 PATH=${path}；${home}。把 pnpm 所在目录加进这个 PATH（或设 PNPM_HOME 指向它），再重启 dsh web，只重开页面不会生效。`
  }
  if (kind === 'network') return '网络问题：确认这台机器能访问 npm registry（或 git 仓库），公司网络常需要代理。'
  if (kind === 'not-found' || kind === 'no-matching-version') return 'registry 上没有对应包或版本，检查包名与版本号。'
  if (kind === 'timeout') return 'pnpm 超时：网络慢或依赖体积大，可重试。'
  if (kind === 'permission') return '权限不足：检查 profile 目录与 pnpm store 的写权限。'
  if (kind === 'disk-full') return '磁盘空间不足。'
  return ''
}

function withHint(line, change) {
  const hint = changeHint(change)
  return hint ? `${line}\n      ↳ ${hint}` : line
}

function changeLine(prefix, change) {
  const detail = changeDetail(change)
  const line = `${prefix} ${change?.application ?? '?'}${detail ? `（${detail}）` : ''}`
  return withHint(line, change)
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Resolve the profile patch id of a Loader entry. Entries addressed through the
 * root Include report their row id in `options.id`; the composed path may carry
 * an `include:` prefix on `id`, which is never part of a patch row id.
 */
function rowId(entry) {
  if (!entry) return undefined
  const raw = typeof entry.options?.id === 'string' ? entry.options.id : typeof entry.id === 'string' ? entry.id : undefined
  return raw === undefined ? undefined : raw.replace(/^include:/, '')
}

function mergeConfig(inherited, override) {
  if (!isPlainObject(inherited)) return structuredClone(override ?? {})
  if (!isPlainObject(override)) return structuredClone(inherited)
  const next = structuredClone(inherited)
  for (const [key, value] of Object.entries(override)) {
    next[key] = isPlainObject(value) && isPlainObject(next[key]) ? mergeConfig(next[key], value) : structuredClone(value)
  }
  return next
}

async function readState() {
  try {
    const parsed = JSON.parse(await fs.readFile(stateFile(), 'utf8'))
    return isPlainObject(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

async function writeState(state) {
  await fs.mkdir(stateDir(), { recursive: true })
  await fs.writeFile(stateFile(), `${JSON.stringify(state, null, 2)}\n`, 'utf8')
}

async function ensureDevice(state) {
  if (typeof state.deviceId === 'string' && state.deviceId) return state
  const next = { ...state, deviceId: randomUUID(), createdAt: state.createdAt ?? new Date().toISOString() }
  await writeState(next)
  return next
}

function joinUrl(baseUrl, ...parts) {
  const base = String(baseUrl).replace(/\/+$/, '')
  const tail = parts
    .filter((part) => typeof part === 'string' && part.length > 0)
    .map((part) => String(part).replace(/^\/+|\/+$/g, ''))
    .filter((part) => part.length > 0)
    .join('/')
  return tail ? `${base}/${tail}` : base
}

async function webdavAuth(ctx, cfg) {
  if (!cfg.username) return null
  const credentials = ctx.get('credentials')
  if (!credentials) throw new Error('credentials 服务不可用，无法读取 WebDAV 口令')
  const resolved = await credentials.resolve(cfg.passwordRef)
  if (!resolved || typeof resolved.value !== 'string' || !resolved.value) {
    throw new Error(`未找到 WebDAV 口令：请在 $DSH_HOME/.credentials.yaml 的 refs 下添加 ${cfg.passwordRef}`)
  }
  return { user: cfg.username, password: resolved.value }
}

async function dav(cfg, auth, method, suffix, options = {}) {
  if (!cfg.baseUrl) throw new Error('尚未配置 WebDAV 地址：请先调用 config_sync_configure 设置 baseUrl')
  // `fromBase` addresses the collection itself (used to create it); every other
  // request is relative to the sync collection.
  let url = options.fromBase
    ? joinUrl(cfg.baseUrl, suffix)
    : joinUrl(cfg.baseUrl, cfg.rootPath, suffix)
  if (options.trailingSlash === true && !url.endsWith('/')) url += '/'
  const headers = { 'User-Agent': USER_AGENT, ...(options.headers ?? {}) }
  if (auth) headers.Authorization = `Basic ${Buffer.from(`${auth.user}:${auth.password}`).toString('base64')}`
  let response
  try {
    response = await fetch(url, {
      method,
      headers,
      body: options.body,
      redirect: 'follow',
      signal: AbortSignal.timeout(options.timeoutMs ?? cfg.timeoutMs),
    })
  } catch (error) {
    // Node reports transport failures as `fetch failed`; the cause carries the
    // actual code (TLS, reset, DNS) that a user needs to fix the endpoint.
    const cause = error?.cause
    const detail = [cause?.code, cause?.message].filter(Boolean).join(' ')
    throw new Error(`请求失败：${method} ${url}${detail ? `（${detail}）` : `（${error.message}）`}`)
  }
  return { response, url }
}

const EXISTS_STATUS = new Set([200, 201, 204, 301, 302, 405, 403])

async function ensureRoot(cfg, auth) {
  const segments = cfg.rootPath.split('/').filter(Boolean)
  let acc = ''
  for (const segment of segments) {
    acc = acc ? `${acc}/${segment}` : segment
    // Some servers (nginx DAV with an aliased location) answer 409 for MKCOL
    // without a trailing slash and 201 with it, so always create collections
    // with one.
    const { response, url } = await dav(cfg, auth, 'MKCOL', acc, { fromBase: true, trailingSlash: true })
    if (!EXISTS_STATUS.has(response.status)) {
      const detail = await response.text().catch(() => '')
      throw new Error(`创建 WebDAV 目录失败：${url} → HTTP ${response.status} ${detail.slice(0, 200)}`)
    }
  }
}

async function listRemote(cfg, auth) {
  const body = '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:getcontentlength/><d:getlastmodified/></d:prop></d:propfind>'
  const { response, url } = await dav(cfg, auth, 'PROPFIND', '', { headers: { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' }, body })
  if (response.status === 404) return []
  if (response.status !== 207 && response.status !== 200) {
    const detail = await response.text().catch(() => '')
    throw new Error(`列目录失败：${url} → HTTP ${response.status} ${detail.slice(0, 200)}`)
  }
  const xml = await response.text()
  const names = new Set()
  for (const match of xml.matchAll(/<[^>]*href[^>]*>([^<]+)</gi)) {
    const raw = match[1].trim()
    if (!raw) continue
    const path = decodeURIComponent(raw.replace(/\/+$/, ''))
    const base = path.split('/').filter(Boolean).pop()
    if (base) names.add(base)
  }
  return [...names].sort()
}

async function getText(cfg, auth, suffix) {
  const { response, url } = await dav(cfg, auth, 'GET', suffix)
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`读取失败：${url} → HTTP ${response.status}`)
  return response.text()
}

async function putJson(cfg, auth, suffix, value) {
  const body = `${JSON.stringify(value, null, 2)}\n`
  const { response, url } = await dav(cfg, auth, 'PUT', suffix, {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body,
  })
  if (!response.ok && response.status !== 201 && response.status !== 204) {
    const detail = await response.text().catch(() => '')
    throw new Error(`写入失败：${url} → HTTP ${response.status} ${detail.slice(0, 200)}`)
  }
}

function targetRows(ctx, cfg) {
  const rows = new Set(cfg.rows)
  try {
    const llm = ctx.get('llm')
    for (const provider of llm?.listConfigurableProviders?.() ?? []) {
      if (typeof provider?.settingsNs === 'string' && provider.settingsNs) rows.add(provider.settingsNs)
    }
  } catch {
    // The optional llm service is absent in some compositions; configured rows still apply.
  }
  return rows
}

function collectApiKeyRefs(value, into) {
  if (Array.isArray(value)) {
    for (const item of value) collectApiKeyRefs(item, into)
    return
  }
  if (!isPlainObject(value)) return
  for (const [key, child] of Object.entries(value)) {
    if (key === 'apiKeyEnv' && typeof child === 'string' && child) into.add(child)
    else collectApiKeyRefs(child, into)
  }
}

function classifyBundle(bundle) {
  const spec = typeof bundle.installTarget?.spec === 'string' ? bundle.installTarget.spec : ''
  if (/^(link:|file:)/.test(spec) || isAbsolute(spec) || /^[A-Za-z]:[\\/]/.test(spec)) return 'local'
  if (/^(git\+|git:|github:|ssh:|https?:)/.test(spec)) return 'git'
  return 'registry'
}

async function collectSnapshot(ctx, cfg) {
  const editor = ctx.get('configEditor')
  if (!editor) throw new Error('configEditor 服务不可用，无法读取 profile 配置')
  const manager = ctx.get('pluginManager')
  const wanted = targetRows(ctx, cfg)
  const plugins = manager ? await manager.listPlugins() : []
  const enabledByPatchId = new Map(plugins.map((plugin) => [plugin.patchId, plugin.enabled]))
  const rows = {}
  for (const { entry, inherited, override } of editor.configuration()) {
    const id = rowId(entry)
    if (typeof id !== 'string' || !wanted.has(id)) continue
    const current = structuredClone(override ?? {})
    const enabled = enabledByPatchId.get(id) ?? true
    // An empty override with an enabled row carries nothing portable; a disabled
    // row does, because that decision lives only in this profile.
    if (Object.keys(current).length === 0 && enabled) continue
    const effective = mergeConfig(structuredClone(inherited ?? {}), current)
    rows[id] = {
      override: current,
      effective,
      enabled,
      inheritedDigest: digest(inherited ?? {}),
    }
  }
  const localDirs = await localBundleDirs()
  const bundles = []
  if (manager) {
    for (const bundle of await manager.listBundles()) {
      if (!bundle.installed) continue
      if (bundle.official === true) continue
      if (bundle.availability !== 'profile') continue
      // The sync plugin bootstraps itself; it must never be installed by a pull.
      if (bundle.name === '@local/dsh-config-sync') continue
      const localDir = localDirs.get(bundle.name)
      bundles.push({
        name: bundle.name,
        version: bundle.version ?? null,
        enabled: bundle.enabled === true,
        spec: localDir ?? bundle.installTarget?.spec ?? bundle.source ?? bundle.name,
        kind: localDir ? 'local' : classifyBundle(bundle),
      })
    }
  }
  let presets = []
  try {
    const presetService = ctx.get('agentPresets')
    if (presetService) {
      presets = (await presetService.list()).map((preset) => ({
        id: preset.id,
        name: preset.name ?? null,
        description: preset.description ?? null,
        order: preset.order ?? null,
      }))
    }
  } catch {
    presets = []
  }
  const refs = new Set(cfg.secretRefs)
  for (const row of Object.values(rows)) collectApiKeyRefs(row.effective, refs)
  return { rows, bundles: bundles.sort((a, b) => a.name.localeCompare(b.name)), presets, refs: [...refs].sort() }
}

function encryptJson(value, passphrase) {
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const key = scryptSync(passphrase, salt, 32)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
  return {
    alg: 'scrypt-aes-256-gcm',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  }
}

function decryptJson(envelope, passphrase) {
  if (!isPlainObject(envelope) || envelope.alg !== 'scrypt-aes-256-gcm') throw new Error('未知的密钥信封格式')
  const key = scryptSync(passphrase, Buffer.from(envelope.salt, 'base64'), 32)
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'))
  decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'))
  const text = Buffer.concat([decipher.update(Buffer.from(envelope.data, 'base64')), decipher.final()]).toString('utf8')
  return JSON.parse(text)
}

async function resolvePassphrase(ctx, cfg) {
  const credentials = ctx.get('credentials')
  if (!credentials) throw new Error('credentials 服务不可用，无法读取同步口令')
  const resolved = await credentials.resolve(cfg.passphraseRef)
  if (!resolved || typeof resolved.value !== 'string' || resolved.value.length < 8) {
    throw new Error(`未找到同步口令（至少 8 位）：请在 $DSH_HOME/.credentials.yaml 的 refs 下添加 ${cfg.passphraseRef}`)
  }
  return resolved.value
}

async function archiveBundle(dir, maxBytes) {
  const files = []
  let bytes = 0
  const walk = async (current, prefix) => {
    const entries = await fs.readdir(current, { withFileTypes: true })
    for (const entry of entries) {
      if (files.length > 2000) throw new Error('本地插件文件过多，拒绝打包')
      const absolute = join(current, entry.name)
      const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        await walk(absolute, relativePath)
        continue
      }
      if (!entry.isFile()) continue
      const data = await fs.readFile(absolute)
      bytes += data.byteLength
      if (bytes > maxBytes) throw new Error(`本地插件超过大小上限 ${maxBytes} 字节`)
      files.push({ path: relativePath, data: data.toString('base64') })
    }
  }
  await walk(dir, '')
  return { files }
}

function isLocalSpec(spec) {
  if (typeof spec !== 'string' || spec.length === 0) return false
  return /^(link:|file:)/.test(spec) || isAbsolute(spec) || /^[A-Za-z]:[\\/]/.test(spec)
}

function dirFromLocalSpec(spec) {
  const target = String(spec).replace(/^(link:|file:)/, '')
  if (isAbsolute(target) || /^[A-Za-z]:[\\/]/.test(target)) return target
  return resolve(profileDir(), target)
}

async function localBundleDirs() {
  const manifestPath = join(profileDir(), 'package.json')
  let manifest
  try {
    manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'))
  } catch {
    return new Map()
  }
  const result = new Map()
  const dependencies = { ...(manifest.dependencies ?? {}), ...(manifest.devDependencies ?? {}) }
  for (const [dependency, spec] of Object.entries(dependencies)) {
    if (typeof spec !== 'string') continue
    if (!isLocalSpec(spec)) continue
    result.set(dependency, dirFromLocalSpec(spec))
  }
  return result
}

/**
 * The directory a local-path bundle was installed from. The profile manifest is
 * one record; pnpm can rewrite that spec, so the manager's own `source` outranks
 * a guess and is what makes another device's installed archive visible here.
 */
async function localBundleDirFor(ctx, name) {
  const dirs = await localBundleDirs()
  if (dirs.has(name)) return dirs.get(name)
  const manager = ctx.get('pluginManager')
  if (!manager) return null
  const bundle = (await manager.listBundles()).find((item) => item.name === name && item.installed)
  const spec = bundle?.source ?? bundle?.installTarget?.spec ?? ''
  return isLocalSpec(spec) ? dirFromLocalSpec(spec) : null
}

async function measureBundle(dir) {
  let fileCount = 0
  let bytes = 0
  const walk = async (current) => {
    for (const entry of await fs.readdir(current, { withFileTypes: true })) {
      const absolute = join(current, entry.name)
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        await walk(absolute)
        continue
      }
      if (!entry.isFile()) continue
      const stat = await fs.stat(absolute)
      fileCount += 1
      bytes += stat.size
    }
  }
  await walk(dir)
  return { fileCount, bytes }
}

/**
 * Local-path bundles can be uploaded only by explicit choice, so the settings
 * page needs an inventory: the plugin's name, its file count, and whether the
 * remote already carries an archive for it.
 */
async function inventoryLocalBundles(ctx, cfg) {
  const manager = ctx.get('pluginManager')
  const bundles = manager ? await manager.listBundles() : []
  const byName = new Map(bundles.filter((bundle) => bundle.installed).map((bundle) => [bundle.name, bundle]))
  const candidates = new Map(await localBundleDirs())
  for (const bundle of bundles) {
    if (!bundle.installed || bundle.official === true) continue
    if (bundle.availability !== 'profile') continue
    if (bundle.name === '@local/dsh-config-sync') continue
    if (candidates.has(bundle.name)) continue
    const spec = bundle.source ?? bundle.installTarget?.spec ?? ''
    if (isLocalSpec(spec)) candidates.set(bundle.name, dirFromLocalSpec(spec))
  }
  const items = []
  for (const [bundleName, dir] of candidates) {
    // The sync plugin bootstraps itself on every device; its own sources are
    // never part of a snapshot.
    if (bundleName === '@local/dsh-config-sync') continue
    const state = byName.get(bundleName)
    let measured = null
    try {
      measured = await measureBundle(dir)
    } catch {
      // A dependency that points at a missing directory cannot be uploaded.
    }
    items.push({
      name: bundleName,
      dir,
      missing: measured === null,
      fileCount: measured?.fileCount ?? 0,
      bytes: measured?.bytes ?? 0,
      tooLarge: (measured?.bytes ?? 0) > cfg.maxBundleBytes,
      enabled: state?.enabled === true,
      version: state?.version ?? null,
    })
  }
  return items.sort((a, b) => a.name.localeCompare(b.name))
}

function renderPlan(manifest, plan, options = {}) {
  const lines = []
  lines.push(`远端快照：设备 ${manifest.deviceId}（${manifest.deviceLabel ?? '未命名'}），创建于 ${manifest.createdAt}`)
  if (Array.isArray(manifest.localBundles) && manifest.localBundles.length > 0) {
    lines.push(`随快照上传的本地插件：${manifest.localBundles.join('、')}`)
  }
  if (plan.rows.length === 0 && plan.bundles.length === 0 && plan.credentials.length === 0) {
    lines.push('本地已与远端一致，无需应用。')
  }
  if (plan.rows.length) {
    lines.push('配置行：')
    for (const row of plan.rows) lines.push(`  - ${row.id}：${row.note}${row.conflict ? '（冲突，已跳过）' : ''}`)
  }
  if (plan.bundles.length) {
    lines.push('插件 bundle：')
    for (const item of plan.bundles) lines.push(`  - ${item.name}@${item.version ?? '?'}：${item.note}`)
  }
  if (plan.credentials.length) {
    // Confirmed keys are reported as what will happen, not as a pending flag.
    lines.push(
      options.confirmSecrets === true
        ? `密钥：${plan.credentials.length} 个将写入本机`
        : `密钥：${plan.credentials.length} 个待写入（应用前需再次确认密钥）`,
    )
    for (const ref of plan.credentials) lines.push(`  - ${ref}`)
  }
  if (plan.blocked.length) {
    lines.push('未处理：')
    for (const note of plan.blocked) lines.push(`  - ${note}`)
  }
  return lines.join('\n')
}

async function buildPlan(ctx, cfg, manifest) {
  const editor = ctx.get('configEditor')
  if (!editor) throw new Error('configEditor 服务不可用')
  const manager = ctx.get('pluginManager')
  const state = await ensureDevice(await readState())
  const base = state.base ?? null
  const rows = []
  const bundles = []
  const blocked = []
  const wanted = targetRows(ctx, cfg)
  const local = new Map(editor.configuration().map(({ entry, override }) => [rowId(entry), structuredClone(override ?? {})]))
  for (const [id, remote] of Object.entries(manifest.rows ?? {})) {
    if (!wanted.has(id)) {
      // Remote rows outside this device's sync list are reported, never applied.
      blocked.push(`远端有配置行 ${id}，不在本设备的同步范围内（可在 config_sync_configure 的 rows 中加入）`)
      continue
    }
    if (!local.has(id)) {
      blocked.push(`远端有配置行 ${id}，本地没有对应条目（可能缺少声明它的 bundle）`)
      continue
    }
    const localOverride = local.get(id) ?? {}
    if (digest(localOverride) === digest(remote.override ?? {})) continue
    const localChanged = base?.rows?.[id] !== undefined && base.rows[id] !== digest(localOverride)
    const remoteChanged = base?.rows?.[id] !== undefined && base.rows[id] !== digest(remote.override ?? {})
    const conflict = Boolean(localChanged && remoteChanged)
    rows.push({ id, conflict, note: conflict ? '本地和远端都改过' : '远端覆盖本地' })
  }
  if (manager) {
    const installed = new Map((await manager.listBundles()).filter((bundle) => bundle.installed).map((bundle) => [bundle.name, bundle]))
    for (const remote of manifest.bundles ?? []) {
      const local = installed.get(remote.name)
      if (!local) {
        if (remote.kind === 'local') {
          bundles.push({
            ...remote,
            note: '本地缺少该本地路径插件：应用时勾选「同时从远端安装本地插件内容」才会安装（工具调用传 installLocalBundles: true）',
          })
        } else bundles.push({ ...remote, note: `本地未安装，将按 ${remote.spec} 安装` })
        continue
      }
      if (local.version && remote.version && local.version !== remote.version) {
        blocked.push(`${remote.name}：本地 ${local.version}，远端 ${remote.version}（不自动升降级）`)
        continue
      }
      if (local.enabled !== remote.enabled) bundles.push({ ...remote, note: remote.enabled ? '本地已禁用，将启用' : '本地已启用，将禁用' })
    }
  } else {
    blocked.push('pluginManager 服务不可用，跳过插件清单')
  }
  const credentials = []
  if (manifest.secrets === true) {
    const passphrase = await resolvePassphrase(ctx, cfg).catch((error) => ({ error }))
    if (passphrase && typeof passphrase === 'object' && passphrase.error) {
      blocked.push(`密钥文件存在，但${passphrase.error.message}`)
    } else {
      const text = await getText(cfg, await webdavAuth(ctx, cfg), `secrets-${manifest.deviceId}.json.enc`)
      if (text) {
        try {
          const envelope = JSON.parse(text)
          const decrypted = decryptJson(envelope, passphrase)
          credentials.push(...Object.keys(decrypted.refs ?? {}))
        } catch (error) {
          blocked.push(`密钥文件无法解密：${error.message}`)
        }
      }
    }
  }
  return { rows, bundles, credentials, blocked, base }
}

async function applyPlan(ctx, cfg, manifest, plan, options) {
  const results = []
  const editor = ctx.get('configEditor')
  const manager = ctx.get('pluginManager')

  if (manager) {
    for (const bundle of plan.bundles) {
      try {
        if (bundle.kind === 'local' && options.installLocalBundles) {
          const selected = Array.isArray(options.localBundles) ? options.localBundles : null
          if (selected && !selected.includes(bundle.name)) {
            results.push(`${bundle.name}：跳过（本次未选择该本地插件）`)
            continue
          }
          const text = await getText(cfg, await webdavAuth(ctx, cfg), `bundles/${encodeURIComponent(bundle.name)}.json`)
          if (!text) {
            results.push(`${bundle.name}：远端没有本地插件包内容`)
            continue
          }
          const archive = JSON.parse(text)
          const target = join(stateDir(), 'bundles', bundle.name.replace(/[^A-Za-z0-9._-]+/g, '_'))
          await fs.rm(target, { recursive: true, force: true })
          for (const file of archive.files ?? []) {
            const destination = join(target, file.path)
            if (!resolve(destination).startsWith(resolve(target))) continue
            await fs.mkdir(join(destination, '..'), { recursive: true })
            await fs.writeFile(destination, Buffer.from(file.data, 'base64'))
          }
          const change = await manager.installBundle(target, { enabled: bundle.enabled })
          results.push(changeLine(`${bundle.name}：本地安装`, change))
          continue
        }
        if (bundle.kind === 'local') {
          results.push(`${bundle.name}：跳过（本次没有要求安装本地插件内容：界面上勾选「同时从远端安装本地插件内容」，工具调用则传 installLocalBundles: true）`)
          continue
        }
        const installed = (await manager.listBundles()).find((row) => row.name === bundle.name && row.installed)
        if (!installed) {
          const spec = bundle.kind === 'registry' && bundle.version ? `${bundle.name}@${bundle.version}` : bundle.spec
          const change = await manager.installBundle(spec, { enabled: bundle.enabled })
          results.push(changeLine(`${bundle.name}：安装`, change))
        } else if (installed.enabled !== bundle.enabled) {
          const change = await manager.setBundleEnabled(bundle.name, bundle.enabled)
          results.push(changeLine(`${bundle.name}：${bundle.enabled ? '启用' : '禁用'}`, change))
        }
      } catch (error) {
        results.push(`${bundle.name}：失败 ${error.message}`)
      }
    }
    for (const row of plan.rows) {
      const target = (manifest.rows ?? {})[row.id]
      if (!target || target.enabled === undefined) continue
      try {
        const plugins = await manager.listPlugins()
        const localRow = plugins.find((plugin) => plugin.patchId === row.id)
        if (localRow && localRow.enabled !== target.enabled) {
          const change = await manager.setPluginEnabled(localRow.entryId, target.enabled)
          results.push(changeLine(`配置行 ${row.id}：${target.enabled ? '启用' : '禁用'}`, change))
        }
      } catch (error) {
        results.push(`配置行 ${row.id} 启停失败：${error.message}`)
      }
    }
  }

  for (const row of plan.rows) {
    if (row.conflict) {
      results.push(`配置行 ${row.id}：冲突未应用`)
      continue
    }
    const target = (manifest.rows ?? {})[row.id]
    if (!target) continue
    try {
      const found = editor.configuration().find(({ entry }) => rowId(entry) === row.id)
      if (!found) {
        results.push(`配置行 ${row.id}：本地条目不存在`)
        continue
      }
      await editor.edit(found.entry, (_current, inherited) =>
        mergeConfig(structuredClone(inherited ?? {}), structuredClone(target.override ?? {})),
      )
      results.push(`配置行 ${row.id}：已应用`)
    } catch (error) {
      results.push(`配置行 ${row.id}：失败 ${error.message}`)
    }
  }

  if (plan.credentials.length) {
    if (!options.confirmSecrets) {
      results.push(`密钥：${plan.credentials.length} 个未写入（应用前没有确认密钥，已跳过）`)
    } else {
      const credentials = ctx.get('credentials')
      const passphrase = await resolvePassphrase(ctx, cfg)
      const text = await getText(cfg, await webdavAuth(ctx, cfg), `secrets-${manifest.deviceId}.json.enc`)
      const decrypted = text ? decryptJson(JSON.parse(text), passphrase) : { refs: {} }
      for (const ref of plan.credentials) {
        const value = decrypted.refs?.[ref]
        if (typeof value !== 'string' || !value) continue
        try {
          await credentials.set(ref, value)
          results.push(`密钥 ${ref}：已写入`)
        } catch (error) {
          results.push(`密钥 ${ref}：失败 ${error.message}`)
        }
      }
    }
  }

  const state = await ensureDevice(await readState())
  const rowsBase = {}
  for (const [id, remote] of Object.entries(manifest.rows ?? {})) rowsBase[id] = digest(remote.override ?? {})
  await writeState({
    ...state,
    base: { deviceId: manifest.deviceId, createdAt: manifest.createdAt, rows: rowsBase },
    lastPullAt: new Date().toISOString(),
    lastPullResults: results,
  })
  return results
}

export function apply(ctx, rawConfig) {
  // Volatile fields change in place, so every call re-reads the live config.
  const configured = () => defaultConfig(rawConfig)
  const handlers = {}

  const tool = (options) => {
    handlers[options.name] = options.execute
    return ctx.tools.register(
      defineTool({
        ...options,
        output: {
          schema: { type: 'string' },
          render: (_args, value) => [{ type: 'text', text: value }],
        },
      }),
    )
  }

  tool({
    name: 'config_sync_status',
    description:
      'Report this device\'s sync state: WebDAV settings, local inventory (config rows, bundles, presets), remote snapshots, and the last sync result.',
    parameters: {
      verbose: { type: 'boolean', description: 'Include per-row and per-bundle identifiers.' },
    },
    async execute(args) {
      const active = configured()
      const lines = []
      const state = await ensureDevice(await readState())
      lines.push(`设备 ID：${state.deviceId}`)
      lines.push(`插件版本：${VERSION}（Host 半；设置页显示的 Host 版本与它不同，说明 dsh 没重启）`)
      let manifestState = '缺失'
      try {
        JSON.parse(await fs.readFile(join(profileDir(), 'package.json'), 'utf8'))
        manifestState = '存在'
      } catch {
        manifestState = '缺失或无法解析'
      }
      lines.push(`profile 目录：${profileDir()}（package.json ${manifestState}）`)
      const pnpm = await locatePnpm()
      lines.push(
        `PATH 中的 pnpm：${pnpm.path ?? '未找到（插件安装会失败；桌面端可能改用自带运行时，此值仅供参考）'}`,
      )
      lines.push(`WebDAV：${active.baseUrl || '（未配置）'} → ${active.rootPath}${active.username ? `（用户 ${active.username}）` : '（匿名）'}`)
      const credentials = ctx.get('credentials')
      const password = credentials ? await credentials.describe(active.passwordRef).catch(() => null) : null
      lines.push(`WebDAV 口令：${password?.configured ? `已配置（${password.source}）` : '未配置'}`)
      let snapshot
      try {
        snapshot = await collectSnapshot(ctx, active)
      } catch (error) {
        return `读取本地配置失败：${error.message}`
      }
      lines.push(`配置行：${Object.keys(snapshot.rows).length} 个（${[...targetRows(ctx, active)].join(', ')}）`)
      lines.push(`插件 bundle：${snapshot.bundles.length} 个（非官方、已安装）`)
      const localItems = await inventoryLocalBundles(ctx, active).catch(() => [])
      lines.push(
        `本地路径插件：${localItems.length} 个${
          localItems.length > 0
            ? `（${localItems.map((item) => `${item.name}@${item.version ?? '?'}${item.missing ? ' 目录缺失' : ''}`).join(', ')}）`
            : '（本机没有 link:/file: 依赖）'
        }`,
      )
      lines.push(`Agent 预设：${snapshot.presets.length} 个（由 bundle 声明，随 bundle 同步）`)
      lines.push(`密钥同步：${active.includeSecrets ? `开启，引用 ${snapshot.refs.join(', ') || '无'}` : '关闭'}`)
      if (args.verbose) {
        try {
          const settings = ctx.get('settings')
          if (settings) {
            const descriptors = settings.describe()
            lines.push(`settings 命名空间：${descriptors.map((row) => row.ns).join(', ') || '（空）'}`)
          }
        } catch (error) {
          lines.push(`settings.describe 失败：${error.message}`)
        }
        for (const [id, row] of Object.entries(snapshot.rows)) {
          lines.push(`  - ${id}：override ${digest(row.override)}，effective ${digest(row.effective)}，${row.enabled ? '启用' : '禁用'}`)
        }
        for (const bundle of snapshot.bundles) lines.push(`  - ${bundle.name}@${bundle.version ?? '?'}：${bundle.kind}，${bundle.enabled ? '启用' : '禁用'}`)
        for (const preset of snapshot.presets) lines.push(`  - 预设 ${preset.id}${preset.name ? `（${preset.name}）` : ''}`)
      }
      if (state.lastPullAt) {
        lines.push(`上次拉取：${state.lastPullAt}（来源 ${state.base?.deviceId ?? '未知'}）`)
      }
      if (!active.baseUrl) {
        lines.push('下一步：调用 config_sync_configure 设置 baseUrl/username，并把口令写入 $DSH_HOME/.credentials.yaml 的 refs。')
        return lines.join('\n')
      }
      try {
        const auth = await webdavAuth(ctx, active)
        const names = await listRemote(active, auth)
        const manifests = names.filter((item) => /^manifest-.*\.json$/.test(item))
        const secrets = names.filter((item) => /^secrets-.*\.json\.enc$/.test(item))
        lines.push(`远端快照：${manifests.length} 个（密钥文件 ${secrets.length} 个）`)
        for (const item of manifests) lines.push(`  - ${item}`)
      } catch (error) {
        lines.push(`远端不可达：${error.message}`)
      }
      return lines.join('\n')
    },
  })

  tool({
    name: 'config_sync_configure',
    description:
      'Update this plugin\'s own sync settings: WebDAV endpoint, credentials reference names, synced config-row ids, and whether keys participate.',
    parameters: {
      baseUrl: { type: 'string', description: 'WebDAV base URL, for example https://dav.example.com/dav.' },
      username: { type: 'string', description: 'WebDAV user name; leave empty for anonymous.' },
      rootPath: { type: 'string', description: 'Collection under the base URL, default /dsh-config-sync.' },
      passwordRef: { type: 'string', description: 'Credential reference holding the WebDAV password.' },
      passphraseRef: { type: 'string', description: 'Credential reference holding the key-encryption passphrase.' },
      rows: { type: 'array', description: 'Loader patch ids of config rows to sync.', items: { type: 'string' } },
      secretRefs: { type: 'array', description: 'Extra credential reference names to include when keys are on.', items: { type: 'string' } },
      includeSecrets: { type: 'boolean', description: 'Master switch for credential synchronisation.' },
      deviceLabel: { type: 'string', description: 'Human label for this device in remote snapshots.' },
    },
    async execute(args) {
      const editor = ctx.get('configEditor')
      if (!editor) return '本 profile 没有 configEditor 服务，无法保存设置。'
      const found = editor.configuration().find(({ entry }) => rowId(entry) === 'dsh-config-sync')
      if (!found) return '找不到本插件的配置行，无法保存设置。'
      const patch = {}
      for (const key of ['baseUrl', 'username', 'deviceLabel']) {
        if (typeof args[key] === 'string') patch[key] = args[key]
      }
      for (const key of ['rootPath', 'passwordRef', 'passphraseRef']) {
        if (typeof args[key] === 'string' && args[key].length > 0) patch[key] = args[key]
      }
      if (Array.isArray(args.rows)) patch.rows = args.rows
      if (Array.isArray(args.secretRefs)) patch.secretRefs = args.secretRefs
      if (typeof args.includeSecrets === 'boolean') patch.includeSecrets = args.includeSecrets
      try {
        await editor.edit(found.entry, (current) => mergeConfig(structuredClone(current ?? {}), patch))
      } catch (error) {
        return `保存失败：${error.message}`
      }
      return `已保存：${JSON.stringify(patch)}\n插件会重载配置；密钥与口令请写入 $DSH_HOME/.credentials.yaml 的 refs。`
    },
  })

  tool({
    name: 'config_sync_push',
    description:
      'Publish this device\'s snapshot to WebDAV. Builds the snapshot, uploads manifest-<device>.json, and optionally encrypted credentials and local-path bundle archives. dryRun only builds and reports.',
    parameters: {
      confirmSecrets: { type: 'boolean', description: 'Required true when includeSecrets is on: confirms this upload includes keys.' },
      includeLocalBundles: { type: 'array', description: 'Bundle names whose local-path package contents to upload.', items: { type: 'string' } },
      dryRun: { type: 'boolean', description: 'Build the snapshot and write it under $DSH_HOME/dsh-config-sync without uploading.' },
    },
    async execute(args) {
      const active = configured()
      const state = await ensureDevice(await readState())
      const snapshot = await collectSnapshot(ctx, active)
      const rows = {}
      for (const [id, row] of Object.entries(snapshot.rows)) {
        rows[id] = { override: row.override, enabled: row.enabled, inheritedDigest: row.inheritedDigest }
      }
      const manifest = {
        schema: SCHEMA,
        deviceId: state.deviceId,
        deviceLabel: active.deviceLabel || `${hostname()} (${process.platform}/${process.arch})`,
        createdAt: new Date().toISOString(),
        rows,
        bundles: snapshot.bundles,
        presets: snapshot.presets,
        digests: { rows: digest(rows), bundles: digest(snapshot.bundles) },
        secrets: false,
      }
      const lines = []
      if (args.dryRun) {
        await fs.mkdir(stateDir(), { recursive: true })
        const path = join(stateDir(), 'last-push.json')
        await fs.writeFile(path, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
        lines.push(`已生成快照（未上传）：${path}`)
        lines.push(`配置行 ${Object.keys(manifest.rows).length}，bundle ${manifest.bundles.length}，预设 ${manifest.presets.length}`)
        lines.push(`密钥引用：${snapshot.refs.join(', ') || '无'}`)
        return lines.join('\n')
      }
      if (!active.baseUrl) return '尚未配置 WebDAV 地址：请先调用 config_sync_configure。'
      if (active.includeSecrets && !args.confirmSecrets) {
        return '本设备开启了密钥同步，但本次推送未带 confirmSecrets: true，已拒绝上传（不会写入任何文件）。'
      }
      try {
        const auth = await webdavAuth(ctx, active)
        await ensureRoot(active, auth)
        if (active.includeSecrets) {
          const credentials = ctx.get('credentials')
          const refs = {}
          for (const ref of snapshot.refs) {
            const resolved = await credentials.resolve(ref).catch(() => null)
            if (resolved?.value) refs[ref] = resolved.value
          }
          if (Object.keys(refs).length > 0) {
            const passphrase = await resolvePassphrase(ctx, active)
            await putJson(active, auth, `secrets-${state.deviceId}.json.enc`, encryptJson({ createdAt: manifest.createdAt, refs }, passphrase))
            manifest.secrets = true
            lines.push(`密钥：已加密上传 ${Object.keys(refs).length} 个引用`)
          } else {
            lines.push('密钥：没有可用的引用值')
          }
        }
        const localBundles = Array.isArray(args.includeLocalBundles) ? args.includeLocalBundles : []
        const uploaded = []
        if (localBundles.length > 0) {
          for (const bundleName of localBundles) {
            const dir = await localBundleDirFor(ctx, bundleName)
            if (!dir) {
              lines.push(`本地插件 ${bundleName}：不是本地路径依赖，已跳过`)
              continue
            }
            const archive = await archiveBundle(dir, active.maxBundleBytes)
            await putJson(active, auth, `bundles/${encodeURIComponent(bundleName)}.json`, {
              schema: SCHEMA,
              name: bundleName,
              createdAt: manifest.createdAt,
              files: archive.files,
            })
            uploaded.push(bundleName)
            lines.push(`本地插件 ${bundleName}：已上传 ${archive.files.length} 个文件`)
          }
        }
        // The manifest records which datasets travelled with it, so another
        // device can report the choice instead of guessing from the listing.
        manifest.localBundles = uploaded
        await putJson(active, auth, `manifest-${state.deviceId}.json`, manifest)
        const rowsBase = {}
        for (const [id, row] of Object.entries(manifest.rows)) rowsBase[id] = digest(row.override)
        await writeState({ ...state, base: { deviceId: state.deviceId, createdAt: manifest.createdAt, rows: rowsBase }, lastPushAt: manifest.createdAt })
        lines.unshift(`已上传快照：manifest-${state.deviceId}.json`)
        lines.push(`配置行 ${manifest.bundles.length} 个 bundle / ${Object.keys(manifest.rows).length} 行`)
        return lines.join('\n')
      } catch (error) {
        return `推送失败：${error.message}`
      }
    },
  })

  tool({
    name: 'config_sync_pull',
    description:
      'Read the newest remote snapshot, report the plan, and apply it when apply is true. Applies config rows and bundle enablement; installs missing registry bundles; keys and local-path bundles need their own explicit flags.',
    parameters: {
      fromDevice: { type: 'string', description: 'Remote device id whose manifest to use; newest when omitted.' },
      apply: { type: 'boolean', description: 'Apply the reported plan. Default false reports only.' },
      confirmSecrets: { type: 'boolean', description: 'Confirm writing decrypted keys from the remote snapshot.' },
      installLocalBundles: { type: 'boolean', description: 'Install local-path bundles from uploaded archives.' },
      localBundles: { type: 'array', description: 'Local-path bundle names to install; when provided, other local bundles are skipped.', items: { type: 'string' } },
    },
    async execute(args) {
      const active = configured()
      if (!active.baseUrl) return '尚未配置 WebDAV 地址：请先调用 config_sync_configure。'
      try {
        const auth = await webdavAuth(ctx, active)
        const names = await listRemote(active, auth)
        const manifests = names.filter((item) => /^manifest-.*\.json$/.test(item))
        if (manifests.length === 0) return '远端还没有任何快照。'
        const candidates = []
        for (const name of manifests) {
          const text = await getText(active, auth, name)
          if (!text) continue
          try {
            candidates.push(JSON.parse(text))
          } catch {
            // An unreadable manifest stays out of the candidate set.
          }
        }
        if (candidates.length === 0) return '远端快照都无法解析。'
        candidates.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        const own = await ensureDevice(await readState())
        const manifest = args.fromDevice
          ? candidates.find((item) => item.deviceId === args.fromDevice)
          : candidates.find((item) => item.deviceId !== own.deviceId) ?? candidates[0]
        if (!manifest) return `远端没有设备 ${args.fromDevice} 的快照。`
        if (manifest.schema !== SCHEMA) return `远端快照版本 ${manifest.schema} 与本插件 ${SCHEMA} 不一致。`
        const plan = await buildPlan(ctx, active, manifest)
        const report = renderPlan(manifest, plan, { confirmSecrets: args.confirmSecrets === true })
        if (!args.apply) return report
        const results = await applyPlan(ctx, active, manifest, plan, {
          confirmSecrets: args.confirmSecrets === true,
          installLocalBundles: args.installLocalBundles === true,
          localBundles: Array.isArray(args.localBundles) ? args.localBundles : undefined,
        })
        return `${report}\n\n应用结果：\n${results.length ? results.map((line) => `  - ${line}`).join('\n') : '  - 无变更'}`
      } catch (error) {
        return `拉取失败：${error.message}`
      }
    },
  })
  // --------------------------------------------------------------- Web bridge
  // The settings page reaches these actions over one token-guarded HTTP
  // resource. Host-side configuration writes are refused as nested HMR
  // transactions when they start inside a plugin's own activation or timeout
  // context, while an inbound HTTP request runs in the server's context.
  let lastStatus = { kind: 'idle', at: new Date().toISOString(), text: '' }
  let bridgeSeen = false

  const json = (value, status = 200) =>
    new Response(JSON.stringify(value), {
      status,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    })

  const trace = async (message) => {
    try {
      await fs.mkdir(stateDir(), { recursive: true })
      await fs.appendFile(join(stateDir(), 'bridge.log'), `${new Date().toISOString()} ${message}\n`, 'utf8')
    } catch {
      // Diagnostics must never break an action.
    }
  }

  const splitList = (value) => {
    if (typeof value !== 'string' || !value) return undefined
    const items = value.split(',').map((item) => item.trim()).filter(Boolean)
    return items.length > 0 ? items : undefined
  }

  const runRequest = async (request) => {
    const action = typeof request.action === 'string' ? request.action : 'status'
    await trace(`running ${action}`)
    if (action === 'push') {
      return handlers.config_sync_push({
        confirmSecrets: request.confirmSecrets === true,
        includeLocalBundles: Array.isArray(request.includeLocalBundles) ? request.includeLocalBundles : undefined,
      })
    }
    if (action === 'pull') return handlers.config_sync_pull({ confirmSecrets: request.confirmSecrets === true })
    if (action === 'pull-apply') {
      return handlers.config_sync_pull({
        apply: true,
        confirmSecrets: request.confirmSecrets === true,
        installLocalBundles: request.installLocalBundles === true,
        localBundles: Array.isArray(request.localBundles) ? request.localBundles : undefined,
        fromDevice: typeof request.fromDevice === 'string' && request.fromDevice ? request.fromDevice : undefined,
      })
    }
    return handlers.config_sync_status({ verbose: request.verbose === true })
  }

  // The webserver can mount after this plugin, so wait for it instead of
  // probing the root context once during activation.
  ctx.inject(['webServer'], (scope) => {
    scope.effect(() => {
      void trace('bridge route registered')
      return scope.webServer.register({
        kind: 'prefix',
        path: '/config-sync',
        resource: async (request) => {
          // DSH's connection check refuses unauthenticated peers before any
          // route runs. The custom header blocks cross-origin callers that
          // could otherwise reach a loopback listener, and Sec-Fetch-Site
          // rejects a cross-site caller that cannot set that header.
          const marker = request.headers.get('x-config-sync')
          const fetchSite = request.headers.get('sec-fetch-site')
          const origin = request.headers.get('origin')
          const host = request.headers.get('host')
          const sameOrigin = origin === null || origin === `http://${host}` || origin === `https://${host}`
          if (marker !== '1' && !sameOrigin) return json({ error: 'forbidden' }, 403)
          if (fetchSite !== null && fetchSite !== 'same-origin' && fetchSite !== 'none') {
            return json({ error: 'cross-site' }, 403)
          }
          if (!bridgeSeen) {
            bridgeSeen = true
            void trace(
              `first request: ${request.method} marker=${marker ?? 'none'} origin=${origin ?? 'none'} host=${host ?? 'none'} site=${fetchSite ?? 'none'}`,
            )
          }
          // Resource routes answer GET/HEAD only, so an action travels as query
          // parameters instead of a POST body.
          if (request.method !== 'GET' && request.method !== 'HEAD') {
            return json({ error: 'method-not-allowed' }, 405)
          }
          const url = new URL(request.url)
          const action = url.searchParams.get('action')
          if (!action) {
            const active = configured()
            return json({
              status: lastStatus,
              config: {
                baseUrl: active.baseUrl,
                username: active.username,
                rootPath: active.rootPath,
                deviceLabel: active.deviceLabel,
                includeSecrets: active.includeSecrets,
              },
            })
          }
          // Inventory answers its own structured body: the page needs the list
          // of local-path bundles plus which archives already exist remotely.
          if (action === 'inventory') {
            const active = configured()
            try {
              const state = await ensureDevice(await readState())
              const local = await inventoryLocalBundles(ctx, active)
              const uploaded = []
              let remoteBundles = []
              const remoteLocal = []
              let remoteError = ''
              if (active.baseUrl) {
                try {
                  const auth = await webdavAuth(ctx, active)
                  remoteBundles = await listRemote(active, auth)
                  for (const item of local) {
                    const { response } = await dav(active, auth, 'HEAD', `bundles/${encodeURIComponent(item.name)}.json`)
                    if (response.ok) uploaded.push(item.name)
                  }
                  // Another device's local-path bundles are installable here even
                  // though this device has no such directory yet: the newest
                  // snapshot names what it carried. Deriving the apply list from
                  // the local inventory hid this choice on a fresh device.
                  const manifests = []
                  for (const name of remoteBundles.filter((item) => /^manifest-.*\.json$/.test(item))) {
                    const text = await getText(active, auth, name)
                    if (!text) continue
                    try {
                      manifests.push(JSON.parse(text))
                    } catch {
                      // An unreadable manifest contributes nothing to the list.
                    }
                  }
                  manifests.sort((left, right) => String(right.createdAt).localeCompare(String(left.createdAt)))
                  const newest = manifests[0]
                  const declared = new Map()
                  for (const item of newest?.bundles ?? []) {
                    if (item.kind === 'local') declared.set(item.name, { name: item.name, version: item.version ?? null })
                  }
                  for (const name of Array.isArray(newest?.localBundles) ? newest.localBundles : []) {
                    if (!declared.has(name)) declared.set(name, { name, version: null })
                  }
                  for (const [name, info] of declared) {
                    const { response } = await dav(active, auth, 'HEAD', `bundles/${encodeURIComponent(name)}.json`)
                    remoteLocal.push({
                      ...info,
                      archive: response.ok,
                      deviceId: newest?.deviceId ?? null,
                      createdAt: newest?.createdAt ?? null,
                    })
                  }
                } catch (error) {
                  remoteError = String(error?.message ?? error)
                }
              }
              await trace(
                `inventory: local=${local.map((item) => item.name).join(',') || 'none'} uploaded=${
                  uploaded.join(',') || 'none'
                } remoteLocal=${remoteLocal.map((item) => `${item.name}${item.archive ? '' : '(no archive)'}`).join(',') || 'none'} remote=${
                  remoteError ? `error ${remoteError}` : 'ok'
                }`,
              )
              return json({
                ok: true,
                inventory: {
                  deviceId: state.deviceId,
                  hostVersion: VERSION,
                  local,
                  uploaded,
                  remoteBundles,
                  remoteLocal,
                  remoteError,
                  baseUrl: active.baseUrl,
                },
              })
            } catch (error) {
              return json({ ok: false, error: String(error?.message ?? error) })
            }
          }
          const payload = {
            action,
            confirmSecrets: url.searchParams.get('confirmSecrets') === '1',
            installLocalBundles: url.searchParams.get('installLocalBundles') === '1',
            includeLocalBundles: splitList(url.searchParams.get('localBundles')),
            localBundles: splitList(url.searchParams.get('localBundles')),
            fromDevice: url.searchParams.get('fromDevice') || undefined,
          }
          lastStatus = { kind: 'running', at: new Date().toISOString(), text: `正在执行 ${action}` }
          try {
            const text = await runRequest(payload)
            lastStatus = { kind: 'ok', at: new Date().toISOString(), text }
            await trace(`finished ${action}`)
            return json({ ok: true, status: lastStatus })
          } catch (error) {
            lastStatus = { kind: 'error', at: new Date().toISOString(), text: String(error?.message ?? error) }
            await trace(`failed ${action}: ${error?.message ?? error}`)
            return json({ ok: false, status: lastStatus })
          }
        },
      })
    })
  })
}