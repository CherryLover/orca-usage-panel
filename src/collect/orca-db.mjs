// ============================================================================
//  问 Orca：这台机器上 Orca 用过哪些 provider / 模型、会话叫什么、Bot 派了哪些会话
//  桌面版数据在 userData（mac: ~/Library/Application Support/orca），远程运行时在 ~/.orca
// ============================================================================
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { stat, walStamp, withDb } from './util.mjs'

// Node 太旧、没有 SQLite 时当作问不到 Orca，别的来源照读；库文件存在却读失败时记下 failed，避免空结果进缓存
const askWith = (db) => async (path, fn, state) => {
  const rows = await db(path, fn).catch((e) => { if (e.code === 'no-sqlite') return null; throw e })
  if (rows === null && existsSync(path)) state.failed = true
  return rows
}

export function orcaDirs(home) {
  const dirs = [
    join(home, 'Library', 'Application Support', 'orca'),
    join(home, '.config', 'orca'),
    process.env.APPDATA && join(process.env.APPDATA, 'orca'),
    join(home, '.orca')
  ]
  return dirs.filter((d) => d && existsSync(join(d, 'agent-session-domain.db')))
}

// 会话标题可能是字符串，也可能是 { providerSessionId, title } 对象，安全取字符串或 null
export function titleOf(v) {
  if (typeof v === 'string') return v || null
  if (v && typeof v === 'object' && typeof v.title === 'string') return v.title || null
  return null
}

// ---- 会话记录：provider、模型、Orca 会话名、账号目录、原生会话 id ----
async function sessionRecords(dir, ask, state) {
  const rows = await ask(join(dir, 'agent-session-domain.db'), (db) =>
    db.prepare('select session_id, adopted_native_id as native, record_json from agent_session_records').all(), state)
  return (rows || []).map((r) => {
    let o
    try { o = JSON.parse(r.record_json) } catch { return null }
    const chain = Array.isArray(o.providerHandleChain) ? o.providerHandleChain : []
    // 原生会话 id：handle 里各家叫法不同（sessionId / nativeId / threadId…），除 provider 和 leafUuid 外的字符串都收
    const natives = new Set([r.native].filter(Boolean))
    for (const c of chain) for (const [k, v] of Object.entries((c && c.handle) || {})) if (typeof v === 'string' && k !== 'provider' && k !== 'leafUuid') natives.add(v)
    return {
      orcaId: r.session_id,
      provider: o.provider,
      model: o.options && o.options.model,
      name: titleOf(o.conversationName) || titleOf(o.providerConversationTitle),
      home: o.accountHome && o.accountHome.path,
      natives: [...natives]
    }
  }).filter((r) => r && r.provider)
}

// ---- 模型目录：值是 "z1:" + base64(zstd(JSON)) ----
async function modelCatalog(dir, ask, state) {
  const rows = await ask(join(dir, 'agent-model-catalog.db'), (db) => db.prepare('select key, value from rows').all(), state)
  const out = {}
  const zlib = await import('node:zlib')
  for (const r of rows || []) {
    try {
      const raw = String(r.value)
      const text = raw.startsWith('z1:') ? zlib.zstdDecompressSync(Buffer.from(raw.slice(3), 'base64')).toString('utf8') : raw
      const models = (JSON.parse(text).discovered || {}).models || []
      // key 形如 "claude\0<账号哈希>"：多个账号各一份目录，合并到 provider 名下
      const id = String(r.key).split('\0')[0]
      const list = (out[id] = out[id] || [])
      for (const [mid, label] of models.map((m) => [modelId(m.id), m.label])) if (!list.some((x) => x[0] === mid)) list.push([mid, label || mid])
    } catch { /* 解不开就当这个 provider 没有目录 */ }
  }
  return out
}

// dsh 的目录把模型写成 '["来源","模型"]'，会话记录里只有模型名
function modelId(id) {
  try { const pair = JSON.parse(id); return Array.isArray(pair) ? String(pair.at(-1)) : id } catch { return id }
}

// ---- Bot：bot.json → bot_work.dispatch_id → dispatch_contexts.assignee_orca_session_id ----
async function bots(dir, home, ask, state) {
  const botDir = [join(home, '.orca', 'bots'), join(dir, 'bots')].find((d) => existsSync(d))
  if (!botDir) return []
  const list = []
  for (const name of readdirSync(botDir)) {
    try { list.push(JSON.parse(readFileSync(join(botDir, name, 'bot.json'), 'utf8'))) } catch { /* 不是 bot 目录 */ }
  }
  if (!list.length) return []
  const work = (await ask(join(dir, 'bot-work.sqlite'), (db) => db.prepare('select bot_id, task_id, dispatch_id from bot_work').all(), state)) || []
  const assign = (await ask(join(dir, 'orchestration.db'), (db) =>
    db.prepare('select id, assignee_orca_session_id as s from dispatch_contexts where assignee_orca_session_id is not null').all(), state)) || []
  const byDispatch = new Map(assign.map((a) => [a.id, a.s]))
  return list.map((b) => {
    const mine = work.filter((w) => w.bot_id === b.id)
    return {
      id: b.id, name: b.name, agent: b.agent,
      tasks: new Set(mine.map((w) => w.task_id)).size,
      orcaSessions: [...new Set(mine.map((w) => byDispatch.get(w.dispatch_id)).filter(Boolean))]
    }
  })
}

const memo = new Map()
const ORCA_DBS = ['agent-session-domain.db', 'agent-model-catalog.db', 'bot-work.sqlite', 'orchestration.db']

function stampFile(path) {
  const s = stat(path)
  return s ? `${s.size}:${s.mtime}:${walStamp(path)}` : ''
}

function botsStamp(dir, home) {
  const botDir = [join(home, '.orca', 'bots'), join(dir, 'bots')].find((d) => existsSync(d))
  if (!botDir) return ''
  try {
    return readdirSync(botDir).sort().map((name) => {
      const s = stat(join(botDir, name, 'bot.json'))
      return s ? `${name}:${s.size}:${s.mtime}` : name
    }).join(',')
  } catch { return '' }
}

function orcaStamp(dirs, home) {
  return dirs.map((dir) => [dir, ...ORCA_DBS.map((f) => stampFile(join(dir, f))), botsStamp(dir, home)].join('|')).join('||')
}

export async function readOrca(home, { db = withDb } = {}) {
  const dirs = orcaDirs(home)
  const stamp = orcaStamp(dirs, home)
  const cached = memo.get(home)
  if (cached && cached.stamp === stamp) {
    return {
      dirs: [...cached.data.dirs],
      records: cached.data.records.map((r) => ({ ...r })),
      catalog: cached.data.catalog,
      bots: cached.data.bots
    }
  }
  const state = { failed: false }
  const ask = askWith(db)
  const out = { dirs: [], records: [], catalog: {}, bots: [] }
  for (const dir of dirs) {
    out.dirs.push(dir)
    out.records.push(...(await sessionRecords(dir, ask, state)))
    Object.assign(out.catalog, await modelCatalog(dir, ask, state))
    out.bots.push(...(await bots(dir, home, ask, state)))
  }
  if (dirs.length && !state.failed) memo.set(home, { stamp, data: out })
  return {
    dirs: [...out.dirs],
    records: out.records.map((r) => ({ ...r })),
    catalog: out.catalog,
    bots: out.bots
  }
}
