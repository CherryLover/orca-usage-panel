// ============================================================================
//  同一批记录只算一遍：一台机器在 Orca 里有两个编号（移除后重新配对、配对了两次），两边会读到同样的记录
//
//  只看记录本身，不看名字：名字可以重，克隆出来的系统连主机名都一样，换个名字又还是同一台
//    一格 = 同一天、同一小时、同一来源、同一模型的五类 Token。输出不到 200 的太常见（定时跑的小任务会撞上），不当证据
//    认得出  某一天里有 3 格以上一模一样，而且占小的那边一半以上。没有这样的一天，就当两台，照加
//    同一台  两边都有记录的那些「天 × 来源」，九成以上对得上 → 整台并进去：每天留大的那份，编号只显示一个
//    一部分  对不上的多（系统是克隆的，之后各干各的）→ 两台都留着，只把那几天一样的去掉
//
//  所有总数都从这里出来的行算：面板、状态栏、勋章。没计入的设备不参与
// ============================================================================
import { totalOf } from '../shared/cost.js'
import { groupsOf, mergeMonth, rowsOf } from './history.mjs'

const REAL = 200 // 输出 Token
const PROOF = 3
const SAME = 0.9

// 行 → 'day|provider' → { all: 每一格, real: 能当证据的 }
function cellsOf(rows) {
  const out = new Map()
  for (const [day, hour, p, model, ...v] of rows.cells) {
    const k = `${day}|${p}`
    if (!out.has(k)) out.set(k, { all: new Set(), real: new Set(), tok: 0 })
    const g = out.get(k), cell = `${hour}|${model}|${v}`
    g.all.add(cell)
    g.tok += totalOf(v)
    if (v[1] >= REAL) g.real.add(cell)
  }
  return out
}

const common = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n }
const matches = (a, b) => common(a.real, b.real) > 0 && common(a.all, b.all) * 2 >= Math.min(a.all.size, b.all.size)

// 两台设备：null = 不相干；same = 整台一样；days = 对得上的那些 'day|provider'
function compare(a, b) {
  const days = []
  let proof = false, both = 0
  for (const [k, x] of a) {
    const y = b.get(k)
    if (!y || !x.real.size || !y.real.size) continue
    both++
    if (!matches(x, y)) continue
    days.push(k)
    if (common(x.real, y.real) >= PROOF) proof = true
  }
  return proof ? { same: days.length >= both * SAME, days } : null
}

const without = (rows, drop) => ({ cells: rows.cells.filter((c) => !drop.has(`${c[0]}|${c[2]}`)), projects: rows.projects.filter((c) => !drop.has(`${c[0]}|${c[1]}`)) })

function mergeRows(a, b) {
  const months = groupsOf(a)
  for (const [month, fresh] of Object.entries(groupsOf(b))) months[month] = mergeMonth(months[month] || {}, fresh)
  return rowsOf(months)
}

// 同一个会话两边都有，留用量大的那份；都归到留下的那个编号
function mergeSessions(a = [], b = []) {
  const size = (s) => Object.values(s.days || {}).reduce((n, v) => n + totalOf(v), 0)
  const out = new Map()
  for (const s of [...a, ...b]) {
    const k = `${s.p}|${s.sid}`, old = out.get(k)
    if (!old || size(s) > size(old)) out.set(k, s)
  }
  return [...out.values()]
}

// 克隆出来的两台都留着时，抄来的会话只留在用量大的那边
function splitSessions(a, b) {
  const all = new Set(mergeSessions(a.sessions, b.sessions)), shared = new Set((a.sessions || []).map((s) => `${s.p}|${s.sid}`))
  const twice = new Set((b.sessions || []).map((s) => `${s.p}|${s.sid}`).filter((k) => shared.has(k)))
  const keep = (x) => ({ ...x, sessions: (x.sessions || []).filter((s) => all.has(s) || !twice.has(`${s.p}|${s.sid}`)) })
  return [keep(a), keep(b)]
}

// 留哪个编号：本机最先；连不上的、好久没读到的排后面；再按原来的顺序
const HOUR = 3600_000
const rank = (m, newest) => (m.kind === 'local' ? 0 : m.error || newest - (m.syncedAt || 0) > HOUR ? 2 : 1)

// machines 里带 rows 的才比；并进去的那台只剩名字和 twin（并到了谁那里）
export function foldTwins(machines, excluded = {}) {
  const out = machines.map((m) => ({ ...m }))
  const newest = Math.max(0, ...out.map((m) => m.syncedAt || 0))
  const list = out.filter((m) => m.rows && m.summary && !excluded[`m:${m.id}`]).sort((a, b) => rank(a, newest) - rank(b, newest))
  if (list.length < 2) return machines
  const kept = []
  for (const m of list) {
    let cells = cellsOf(m.rows), into = null
    for (const k of kept) {
      const r = compare(k.cells, cells)
      if (!r) continue
      if (r.same) { into = k; break }
      // 一样的那几天，留大的那份
      const [mine, theirs] = [new Set(), new Set()]
      for (const d of r.days) (cells.get(d).tok > k.cells.get(d).tok ? theirs : mine).add(d)
      m.rows = without(m.rows, mine)
      k.m.rows = without(k.m.rows, theirs)
      ;[k.m.summary, m.summary] = splitSessions(k.m.summary, m.summary)
      cells = cellsOf(m.rows)
      k.cells = cellsOf(k.m.rows)
    }
    if (!into) { kept.push({ m, cells }); continue }
    into.m.rows = mergeRows(into.m.rows, m.rows)
    into.m.summary = { ...into.m.summary, sessions: mergeSessions(into.m.summary.sessions, m.summary.sessions) }
    into.cells = cellsOf(into.m.rows)
    Object.assign(m, { twin: into.m.id, summary: null, rows: null })
  }
  return out
}
