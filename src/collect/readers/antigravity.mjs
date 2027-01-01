// ============================================================================
//  Antigravity：~/.gemini/antigravity{,-cli}/conversations/<id>.db，每个对话一个 SQLite
//  gen_metadata.data（protobuf）的 1.4 是一次生成的用量，1.19 是后端模型 id，1.21 是这次生成实际解析出的显示名；
//  Orchestrator 执行轮（1.19 = gemini-flash-worker-agy）优先读 1.21，缺少时回退到同目录上级 settings.json 的 orchestrator.executor。
//  steps.metadata 的 1.1 是步骤时间（秒）。生成本身不带时间，按顺序映射到步骤时间上。
//
//  1.4 各字段（对照 contextUsage 推出来的，官方没有文档）：
//    2 = 输入（未命中缓存）  5 = 缓存读取  3 = 输出  9 = 思考（按输出计费）  10 = 工具输入
//    1 / 6 是常量（模型枚举等），不是 Token
// ============================================================================
import { readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { stat, subdirs, walk, walStamp, withDb } from '../util.mjs'

const WORKER_MODEL = 'gemini-flash-worker-agy'
const READER_VERSION = 'v2'
const LABEL_IDS = {
  'gemini helium': 'gemini-helium',
  'gemini 4 helium': 'gemini-helium',
  'gemini hydrogen': 'gemini-4-hydrogen',
  'gemini 4 hydrogen': 'gemini-4-hydrogen',
  'gemini neon': 'gemini-4-neon',
  'gemini 4 neon': 'gemini-4-neon',
  'gemini carbon': 'gemini-4-carbon',
  'gemini 4 carbon': 'gemini-4-carbon',
  'gemini argon': 'gemini-4-argon',
  'gemini 4 argon': 'gemini-4-argon'
}
const ID_ALIASES = { 'gemini-4-helium': 'gemini-helium' }
const ORCH_LABELS = {
  neon: 'gemini-pro-orchestrator-neon',
  carbon: 'gemini-pro-orchestrator'
}
const MODEL_ID_RE = /^[a-z0-9][a-z0-9._-]{0,99}$/
const SPEC_ID_RE = /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*$/i

export function modelFromSpec(raw, { allowOrchestrator = false } = {}) {
  if (typeof raw !== 'string') return null
  const s = raw.trim()
  if (!s || s.length > 120) return null
  const orch = /^orchestrator\s*\(([^)]+)\)$/i.exec(s)
  if (orch) {
    if (!allowOrchestrator) return null
    const inner = orch[1].trim().toLowerCase()
    return ORCH_LABELS[inner] || modelFromSpec(orch[1])
  }
  const cleaned = s.replace(/(?:\s*\([^)]*\))+\s*$/, '').trim()
  if (!cleaned) return null
  const low = cleaned.toLowerCase()
  if (LABEL_IDS[low]) return LABEL_IDS[low]
  if (/^claude\s+/i.test(cleaned)) {
    const id = low.replace(/[\s.]+/g, '-')
    return MODEL_ID_RE.test(id) ? id : null
  }
  if (/^(?:gemini\s+\d|gpt[\s-])/i.test(cleaned)) {
    const id = low.replace(/\s+/g, '-')
    return MODEL_ID_RE.test(id) ? id : null
  }
  if (SPEC_ID_RE.test(cleaned) && cleaned.includes('-')) {
    let id = low.split('/').pop()
    id = id.replace(/^(.+-.+)-(?:low|medium|high|xhigh|max)$/, '$1')
    id = ID_ALIASES[id] || id
    if (id === WORKER_MODEL || id.length > 100 || !MODEL_ID_RE.test(id)) return null
    return id
  }
  return null
}

export function resolveModel(rawId, rawLabel, fallbackExecutor = null) {
  const id = String(rawId || '').trim()
  if (!id) return modelFromSpec(rawLabel, { allowOrchestrator: true }) || '?'
  if (id === WORKER_MODEL) return modelFromSpec(rawLabel) || fallbackExecutor || WORKER_MODEL
  return id
}

function rootOf(dbPath) {
  let dir = dirname(dbPath)
  for (;;) {
    if (basename(dir) === 'conversations') return dirname(dir)
    const up = dirname(dir)
    if (up === dir) return dirname(dirname(dbPath))
    dir = up
  }
}

const settingsMemo = new Map()
function readExecutorSetting(dbPath) {
  const file = join(rootOf(dbPath), 'settings.json')
  const s = stat(file)
  if (!s) { settingsMemo.delete(file); return null }
  const stamp = `${s.size}:${s.mtime}`
  const hit = settingsMemo.get(file)
  if (hit && hit.stamp === stamp) return hit.executor
  let executor = null
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    executor = modelFromSpec(raw && raw.orchestrator && raw.orchestrator.executor)
  } catch { /* 配置缺失或格式异常时忽略 */ }
  settingsMemo.set(file, { stamp, executor })
  return executor
}

export default {
  id: 'antigravity',
  mode: 'file',
  // Orca 自己开的 Antigravity 会话在 <Orca 数据目录>/agy-sessions/<账号>/conversations，文件名就是 Orca 记的原生 id
  defaultHomes: (home, orcaDirs = []) => [
    join(home, '.gemini', 'antigravity-cli'), join(home, '.gemini', 'antigravity'),
    ...orcaDirs.flatMap((d) => subdirs(join(d, 'agy-sessions')))
  ],
  files: (root) => walk(join(root, 'conversations'), (n) => n.endsWith('.db')),
  stamp: (path) => `${READER_VERSION}|${walStamp(path)}|${readExecutorSetting(path) || ''}`,
  async read(path, mtime) {
    const rows = await withDb(path, (db) => ({
      gens: db.prepare("select 1 from sqlite_master where name = 'gen_metadata'").get() ? db.prepare('select data from gen_metadata order by idx').all() : [], // 刚建好、还没生成过的库没有这张表
      steps: safe(() => db.prepare('select metadata from steps order by idx').all(), [])
    }))
    if (!rows) throw Object.assign(new Error('bad-db'), { code: 'bad-db' }) // 读不了不能当成 0
    const st = { sid: basename(path, '.db'), proj: null, title: null, entries: [] }
    const times = rows.steps.map((s) => seconds(s.metadata)).filter(Boolean).sort((a, b) => a - b)
    let execSetting
    const fallback = () => (execSetting === undefined ? (execSetting = readExecutorSetting(path)) : execSetting)
    rows.gens.forEach((g, i) => {
      const one = first(fields(buf(g.data)), 1)
      if (!one) return
      const f = fields(one)
      const u = fields(first(f, 4) || Buffer.alloc(0))
      const n = (k) => Number(first(u, k) || 0)
      const rawId = (first(f, 19) || Buffer.alloc(0)).toString('utf8')
      const rawLabel = (first(f, 21) || Buffer.alloc(0)).toString('utf8')
      const model = resolveModel(rawId, rawLabel, rawId.trim() === WORKER_MODEL ? fallback() : null)
      const at = times.length ? times[Math.round((i * (times.length - 1)) / Math.max(1, rows.gens.length - 1))] * 1000 : mtime
      st.entries.push([null, at, model, n(2) + n(10), n(3) + n(9), n(5), 0, 0])
    })
    return st
  }
}

// ---- 极简 protobuf：只解析 varint 和 length-delimited ----
function buf(v) { return Buffer.isBuffer(v) ? v : Buffer.from(v || []) }
function safe(fn, dflt) { try { return fn() } catch { return dflt } }

function varint(b, i) {
  let r = 0, mul = 1
  for (;;) {
    if (i >= b.length) throw new Error('eof')
    const c = b[i++]
    r += (c & 0x7f) * mul
    mul *= 128
    if (c < 0x80) return [r, i]
  }
}

function fields(b) {
  const out = []
  let i = 0
  try {
    while (i < b.length) {
      let k, v
      ;[k, i] = varint(b, i)
      const w = k % 8
      if (w === 0) [v, i] = varint(b, i)
      else if (w === 2) { let l; [l, i] = varint(b, i); v = b.subarray(i, i + l); i += l }
      else if (w === 1) { v = null; i += 8 }
      else if (w === 5) { v = null; i += 4 }
      else break
      if (i > b.length) break
      out.push([Math.floor(k / 8), v])
    }
  } catch { /* 截断的数据：用已经解析到的部分 */ }
  return out
}

function first(list, f) { const x = list.find((e) => e[0] === f); return x ? x[1] : undefined }

function seconds(meta) {
  const one = first(fields(buf(meta)), 1)
  const s = one && first(fields(one), 1)
  return typeof s === 'number' && s > 1.5e9 && s < 2.5e9 ? s : 0
}
