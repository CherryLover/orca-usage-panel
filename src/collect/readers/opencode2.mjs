// ============================================================================
//  OpenCode：~/.local/share/opencode/opencode.db，一个 SQLite 里放着全部会话
//  session_message 的 assistant 消息带用量；output 是可见输出，reasoning 单独记，
//  两者都按输出计费，所以输出 = output + reasoning。缓存写没有 5m / 1h 之分，记在 5m。
// ============================================================================
import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { num, withDb } from '../util.mjs'

const DB = 'opencode.db'

export default {
  id: 'opencode2',
  mode: 'file',
  defaultHomes: (home) => [
    ...(process.env.XDG_DATA_HOME ? [join(process.env.XDG_DATA_HOME, 'opencode', DB)] : []),
    join(home, '.local', 'share', 'opencode', DB)
  ],
  files: (root) => {
    const path = basename(root) === DB ? root : join(root, DB)
    return existsSync(path) ? [path] : []
  },
  async read(path) {
    const rows = await withDb(path, (db) => ({
      sessions: db.prepare('select id, title, directory from session_v2').all(),
      messages: db.prepare("select id, session_id, data from session_message where type = 'assistant' order by time_created, seq").all()
    }))
    if (!rows) return []
    const sessions = new Map(rows.sessions.map((s) => [s.id, {
      sid: s.id, proj: s.directory || null, title: s.title || null, main: true, entries: []
    }]))
    for (const row of rows.messages) {
      const st = sessions.get(row.session_id)
      if (!st) continue
      const data = parse(row.data)
      const tokens = data && data.tokens
      if (!tokens) continue
      const cache = tokens.cache || {}
      st.entries.push([
        row.id,
        num(data.time && data.time.created),
        modelOf(data.model),
        num(tokens.input),
        num(tokens.output) + num(tokens.reasoning),
        num(cache.read),
        num(cache.write),
        0
      ])
    }
    return [...sessions.values()]
  }
}

function parse(value) {
  try { return JSON.parse(value) } catch { return null }
}

// Orca 的模型目录用 "<providerID>/<id>"，保留大小写才能对上显示名
function modelOf(model) {
  const id = model && model.id
  if (!id) return '?'
  return model.providerID ? `${model.providerID}/${id}` : id
}
