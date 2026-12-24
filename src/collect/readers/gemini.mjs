// ============================================================================
//  Gemini CLI：<家目录>/.gemini/tmp/<项目>/chats/session-*.json(l)，子代理在 chats/<父会话 id>/ 下
//
//  - 旧版一个会话一个 .json，整份重写；新版 .jsonl 追加写，同一条消息改一次就再写一遍，id 不变
//  - 接着聊旧会话时会另写一份 .jsonl，把旧消息抄过来，id 也不变：都按消息 id 去重
//  - tokens：input 含缓存命中，output 不含思考，tool 是工具结果占的输入。四项加起来等于 total
//  - 退回（$rewindTo）的消息照算：请求已经发过了
//
//  规则照 google-gemini/gemini-cli 的 packages/core/src/services/chatRecordingService.ts
// ============================================================================
import { readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { firstLine, json, num, readNewLines, subdirs, walk } from '../util.mjs'

export default {
  id: 'gemini',
  mode: 'lines',
  defaultHomes: (home) => [process.env.GEMINI_CLI_HOME, home].filter(Boolean).map((h) => join(h, '.gemini')),
  files: (root) => subdirs(join(root, 'tmp')).flatMap((d) => walk(join(d, 'chats'), (name) => /\.jsonl?$/.test(name))),
  readNew(path, offset, size) {
    const read = path.endsWith('.json') ? { lines: [readFileSync(path, 'utf8')], offset: 0 } : readNewLines(path, offset, size)
    return { ...read, lines: [JSON.stringify({ where: whereOf(path) }), ...read.lines] }
  },
  parse(lines, st) {
    const at = new Map(st.entries.map((e, i) => [e[0], i])) // 消息 id → 在 entries 里的位置，重写的消息原地换掉
    for (const line of lines) {
      const o = json(line)
      if (!o) continue
      if (o.where) Object.assign(st, o.where)
      const head = o.$set || o
      if (head.sessionId || head.summary) header(head, st)
      for (const m of head.messages || [o]) message(m, st, at)
    }
  }
}

// 项目目录记在 .project_root 里；旧版的目录名是哈希，认不出项目
function whereOf(path) {
  const up = dirname(path), nested = basename(up) !== 'chats'
  const dir = dirname(nested ? dirname(up) : up)
  let proj = null
  try { proj = readFileSync(join(dir, '.project_root'), 'utf8').trim() || null } catch { /* 旧版没有这个文件 */ }
  return { proj, main: !nested, parent: nested ? basename(up) : null }
}

function header(h, st) {
  st.sid = h.sessionId || st.sid
  st.at = Date.parse(h.startTime) || st.at || 0
  st.title = firstLine(h.summary) || st.title
}

function message(m, st, at) {
  if (!m || !m.id) return
  if (m.type === 'user') st.title = st.title || firstLine(said(m.content))
  const t = m.type === 'gemini' && m.tokens
  if (!t) return
  const cached = num(t.cached)
  const entry = [`gemini:${m.id}`, Date.parse(m.timestamp), m.model || '?', Math.max(0, num(t.input) - cached) + num(t.tool), num(t.output) + num(t.thoughts), cached, 0, 0]
  if (at.has(entry[0])) st.entries[at.get(entry[0])] = entry
  else at.set(entry[0], st.entries.push(entry) - 1)
}

const said = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => (x && x.text) || '').join(' ') : c && c.text)
