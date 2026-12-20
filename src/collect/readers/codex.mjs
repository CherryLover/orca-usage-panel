// ============================================================================
//  Codex：<CODEX_HOME>/sessions/**/rollout-*.jsonl
//  token_count 事件给的是累计值，取相邻两次的差；input 里含缓存命中，拆出来单列
// ============================================================================
import { join } from 'node:path'
import { firstLine, json, num, walk } from '../util.mjs'

export default {
  id: 'codex',
  mode: 'lines',
  defaultHomes: (home) => [process.env.CODEX_HOME, join(home, '.codex')],
  files: (root) => [...walk(join(root, 'sessions'), isRollout), ...walk(join(root, 'archived_sessions'), isRollout)],
  parse(lines, st) {
    for (const line of lines) {
      const o = json(line)
      const p = o && o.payload
      if (!p) continue
      if (o.type === 'session_meta') { st.sid = st.sid || p.id; st.proj = st.proj || p.cwd }
      else if (o.type === 'turn_context') st.model = p.model || st.model
      else if (p.type === 'user_message' && !st.title) st.title = firstLine(p.message)
      else if (p.type === 'token_count') delta(o, p, st)
    }
  }
}

function isRollout(name) { return name.startsWith('rollout-') && name.endsWith('.jsonl') }

function delta(o, p, st) {
  const t = p.info && p.info.total_token_usage
  if (!t) return
  const cached = num(t.cached_input_tokens)
  const cur = [num(t.input_tokens) - cached, num(t.output_tokens), cached]
  const last = st.last || [0, 0, 0]
  const d = cur.map((v, i) => Math.max(0, v - last[i]))
  st.last = cur
  if (d[0] + d[1] + d[2] > 0) st.entries.push([null, Date.parse(o.timestamp), st.model || '?', d[0], d[1], d[2], 0, 0])
}
