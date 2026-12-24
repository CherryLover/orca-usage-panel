// ============================================================================
//  Hermes：<HERMES_HOME>/state.db 和 profiles/<名字>/state.db，SQLite
//
//  - 只有累计值，没有逐条消息的用量：新版 session_model_usage 按「会话 × 模型 × 任务」累计，旧版只有 sessions 上一份总数。
//    看图、压缩、起标题这些辅助请求只记在新表里
//  - input_tokens 不含缓存，output_tokens 含推理
//  - 时间：一份累计值整份记在它开始用的那天。Hermes 默认每天清晨开新会话，跨天的少；跨了就全算在第一天。
//    不能挪到最后一天：会话还在长，日子一挪，历史里旧日子的那份还在，就算重了
//  - 会话 id 全局唯一，备份出来的同一个会话只算一次（留输出多的那份）
//
//  规则照 NousResearch/hermes-agent 的 persistence/sqlite（_schema_ddl.py、conversation/_store/usage.py）
// ============================================================================
import { join } from 'node:path'
import { firstLine, num, stat, subdirs, walStamp, withSnapshot } from '../util.mjs'

const KINDS = ['input_tokens', 'output_tokens', 'cache_read_tokens', 'cache_write_tokens']
const MAIN = ['', 'voice_chat'] // 这两种任务也计进 sessions 的总数，别的辅助任务不计

export default {
  id: 'hermes',
  mode: 'file',
  defaultHomes: (home) => [process.env.HERMES_HOME, join(home, '.hermes'), process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'hermes')],
  files: (root) => [root, ...subdirs(join(root, 'profiles'))].map((d) => join(d, 'state.db')).filter(stat),
  stamp: walStamp,
  read: (path) => withSnapshot(path, readAll)
}

function readAll(db) {
  const columns = (table) => new Set(db.prepare(`pragma table_info(${table})`).all().map((c) => c.name))
  const has = columns('sessions')
  if (!has.size && !db.prepare('select count(*) as n from sqlite_master').get().n) return [] // 刚建好的空库
  if (!KINDS.every((k) => has.has(k))) throw new Error('unknown schema')
  const pick = (name) => (has.has(name) ? `s.${name}` : 'null')
  const rows = db.prepare(`select s.id, s.model, s.parent_session_id as parent, s.started_at as started, ${pick('title')} as title, ${pick('cwd')} as cwd, ${KINDS.map((k) => `s.${k}`).join(', ')},
      (select min(timestamp) from messages m where m.session_id = s.id and m.role = 'assistant') as first,
      (select substr(content, 1, 400) from messages m where m.session_id = s.id and m.role = 'user' order by m.id limit 1) as said
    from sessions s`).all()
  const used = usageRows(db, columns('session_model_usage'))
  return rows.map((s) => session(s, used.get(s.id) || [])).filter((st) => st.entries.length)
}

function usageRows(db, has) {
  const map = new Map()
  if (!has.size) return map
  const task = has.has('task') ? "coalesce(task, '')" : "''"
  const sql = `select session_id as sid, model, ${task} as task, min(first_seen) as first, ${KINDS.map((k) => `sum(${k}) as ${k}`).join(', ')} from session_model_usage group by 1, 2, 3`
  for (const r of db.prepare(sql).all()) map.set(r.sid, [...(map.get(r.sid) || []), r])
  return map
}

const kinds = (r) => KINDS.map((k) => num(r[k]))

function session(s, used) {
  const start = Number(s.first || s.started) // 建好会话可能隔天才开口，从第一句回答算起
  const st = { sid: s.id, at: Number(s.started) * 1000, proj: s.cwd || null, title: firstLine(s.title) || firstLine(s.said), main: !s.parent, parent: s.parent || null, entries: [] }
  const add = (model, task, at, v) => { if (v.some(Boolean)) st.entries.push([`hermes:${s.id}|${model}|${task}`, Math.round(at * 1000), model, ...v, 0]) }
  for (const r of used) add(r.model || '?', r.task, Math.max(start, Number(r.first) || 0), kinds(r))
  // 旧库升级上来、或者网关整份改写总数时，分模型的表会少：差额补在会话自己的模型上
  const seen = used.filter((r) => MAIN.includes(r.task)).map(kinds)
  add(s.model || '?', 'rest', start, kinds(s).map((v, i) => Math.max(0, v - seen.reduce((n, r) => n + r[i], 0))))
  return st
}
