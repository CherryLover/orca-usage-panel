// ============================================================================
//  Grok Build：<GROK_HOME>/sessions/<项目>/<会话 id>/updates.jsonl，标题和项目在旁边的 summary.json
//
//  - 用量在每一轮结束的 turn_completed 里，按模型分开（modelUsage）：
//    inputTokens 含缓存读和缓存写，outputTokens 含推理。没写完的轮次没有用量，也就不算
//  - 分叉会把这份文件整段抄过去，prompt_id 不变：按 prompt_id + 模型 + 数字去重
//  - 子代理有自己的会话。它在派它的那一轮里做完，用量已经并进父会话那一轮；做完时那一轮早结束了
//    （后台跑的）就没并。所以记下并过的时间段，settle 里只从子会话去掉这些
//  - 自带的 costUsdTicks 是按订阅折过的，和标价对不上，不用
//
//  规则照 xai-org/grok-build 的源码：session/fork.rs、storage/jsonl/copy.rs、acp_session_impl/updates.rs
// ============================================================================
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { firstLine, json, num, readNewLines, stat, subdirs } from '../util.mjs'

const WANTED = /"sessionUpdate":\s?"(turn_completed|subagent_spawned|subagent_finished)"/
const LAG = 2000 // 子会话最后一轮的时间可能比「做完了」晚一点点

export default {
  id: 'grok',
  mode: 'lines',
  defaultHomes: (home) => [process.env.GROK_HOME, join(home, '.grok')],
  files: (root) => subdirs(join(root, 'sessions')).flatMap(subdirs).map((d) => join(d, 'updates.jsonl')).filter(stat),
  readNew(path, offset, size) {
    const { lines, ...rest } = readNewLines(path, offset, size)
    return { lines: [summaryOf(path), ...lines], ...rest }
  },
  parse(lines, st) {
    for (const line of lines) {
      if (line.startsWith('{"summary":')) header(json(line).summary, st)
      else if (WANTED.test(line.slice(0, 400))) take(json(line), st)
    }
  },
  settle
}

function summaryOf(path) {
  try { return JSON.stringify({ summary: JSON.parse(readFileSync(join(dirname(path), 'summary.json'), 'utf8')) }) } catch { return '' }
}

function header(s, st) {
  const sub = /^subagent/.test(s.session_kind || '')
  Object.assign(st, {
    sid: (s.info && s.info.id) || st.sid, at: Date.parse(s.created_at) || 0, proj: (s.info && s.info.cwd) || null,
    title: firstLine(s.generated_title) || firstLine(s.session_summary), main: !sub, parent: sub ? s.parent_session_id || null : null, model: s.current_model_id || null
  })
}

function take(o, st) {
  const p = o && o.params, u = p && p.update
  if (!u) return
  const at = (p._meta && p._meta.agentTimestampMs) || num(o.timestamp) * 1000
  const kids = (st.kids ||= {}) // 还在跑的子代理：子会话 → [派它的那一轮, 开始, 结束]
  if (u.sessionUpdate === 'subagent_spawned') kids[u.child_session_id] = [u.parent_prompt_id || null, at, 0]
  else if (u.sessionUpdate === 'subagent_finished') { if (kids[u.child_session_id]) kids[u.child_session_id][2] = at }
  else turn(u, at, st, kids)
}

function turn(u, at, st, kids) {
  for (const [sid, [prompt, from, to]] of Object.entries(kids)) {
    if (prompt !== u.prompt_id) continue
    if (to && u.usage) (st.folded ||= []).push([sid, from, to])
    delete kids[sid]
  }
  if (!u.usage) return
  const byModel = Object.entries(u.usage.modelUsage || {})
  for (const [model, x] of byModel.length ? byModel : [[st.model || '?', u.usage]]) {
    const cr = num(x.cachedReadTokens), cw = num(x.cacheCreationTokens)
    const v = [Math.max(0, num(x.inputTokens) - cr - cw), num(x.outputTokens), cr, cw, 0]
    if (v.some(Boolean)) st.entries.push([`grok:${u.prompt_id}|${model}|${v.join()}`, at, model, ...v])
  }
}

function settle(sessions) {
  const bySid = new Map(sessions.map((st) => [st.sid, st]))
  for (const [sid, from, to] of sessions.flatMap((st) => st.folded || [])) {
    const child = bySid.get(sid)
    if (child) child.entries = child.entries.filter((e) => e[1] < from || e[1] > to + LAG)
  }
}
