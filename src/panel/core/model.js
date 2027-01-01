// ============================================================================
//  面板的数据运算：筛选、时间段、时间桶、汇总。纯函数，输入是 worker 给的报表 R 和面板状态 S
//  combos 的 key 是 "<设备 id>|<provider>"；heat 每项是 [天序号, 小时, Token, 费用]
//
//  时间段由 S.range 决定：today / day（S.day = 'YYYY-MM-DD'）/ 7 / 30 / all；null 是用户还没选过，由 rangeOf 挑
//  概览、活动、分享全部读同一个 period() 和同一组 keys，筛选只有一个真相源
// ============================================================================
import { ratesOf } from '../../shared/cost.js'
import { dayLabel, weekday } from './format.js'

const WEEKLY_OVER = 60 // 「全部」超过这么多天就按周画
const DAY_MS = 86400000

export function splitKey(k) {
  const i = k.lastIndexOf('|')
  return [k.slice(0, i), k.slice(i + 1)]
}

// 计入的组合：设置里勾掉的设备/provider 永远不算；筛选区点掉的设备、来源只影响当前视图
export function comboKeys(R, S) {
  const machineOn = new Set(shownMachines(R, S).map((m) => m.id))
  const providerOn = new Set(R.providers.filter((p) => p.included && !S.offSrc[p.id]).map((p) => p.id))
  return Object.keys(R.combos).filter((k) => {
    const [mid, p] = splitKey(k)
    return machineOn.has(mid) && providerOn.has(p)
  })
}

// 计入的设备；并到别的编号里的那个不单独算一台
export const countedMachines = (R) => R.machines.filter((m) => m.included && !m.twin)
export const shownMachines = (R, S) => countedMachines(R).filter((m) => !S.offDev[m.id])

// 计入的设备中，已移除的历史设备仅在当前时间范围内有数据时显示（不看 offDev，便于手动剔除后仍能点回）
export function visibleMachines(R, S, P) {
  const offSrc = (S && S.offSrc) || {}
  const providerOn = new Set(R.providers.filter((p) => p.included && !offSrc[p.id]).map((p) => p.id))
  const keys = Object.keys(R.combos).filter((k) => providerOn.has(splitKey(k)[1]))
  return countedMachines(R).filter((m) => !m.archived || byMachine(R, keys, m.id, P.from, P.to, 'tok') > 0)
}

// 从来没有过用量（不是选的这段没有）；这时该说的是支持哪些工具，不是「歇着」
export const neverUsed = (R) => Object.values(R.combos).every((c) => !c.tok.some((t) => t > 0))

// 计入的设备上有记录、但还不会读的工具，最近用过的在前
export function unreadTools(R) {
  const on = new Set(countedMachines(R).map((m) => m.id))
  return R.providers.filter((p) => p.included && p.status === 'no-reader' && p.machines.some((id) => on.has(id))).sort((a, b) => (b.last || 0) - (a.last || 0))
}

export function isFiltered(R, S, P) {
  const ms = P ? visibleMachines(R, S, P) : countedMachines(R)
  return ms.some((m) => S.offDev[m.id]) || R.providers.some((p) => p.included && S.offSrc[p.id])
}

// 用户没选过时看哪一段：今天没用就往前放宽，直到有用量；哪天都没有、或者还没读完，就是今天。
// 只看设置里计入的，不看临时点掉的设备和来源：点一下筛选，时间段不能跟着跳
export function rangeOf(R, S) {
  if (S.range) return S.range
  const last = R.days.length - 1, keys = comboKeys(R, { offDev: {}, offSrc: {} })
  const used = (n) => total(R, keys, last - n + 1, last, 'tok') > 0
  const first = S.reading ? null : [['today', 1], ['7', 7], ['30', 30], ['all', last + 1]].find(([, n]) => used(n))
  return first ? first[0] : 'today'
}

export function period(R, S) {
  const last = R.days.length - 1, range = rangeOf(R, S)
  const span = (from, to, who) => ({ from: Math.max(0, from), to, who, single: who === 'today' || who === 'day', len: to - from + 1 })
  const picked = range === 'day' ? R.days.indexOf(S.day) : -1
  if (picked >= 0 && picked !== last) return span(picked, picked, 'day')
  if (range === 'today' || range === 'day') return span(last, last, 'today')
  if (range === 'all') return span(0, last, 'all')
  return span(last - Number(range) + 1, last, 'span')
}

// 趋势的桶：单日 24 小时；多天按日；「全部」太长就按周（从今天往回每 7 天一桶）
export function buckets(R, P) {
  if (P.single) return Array.from({ length: 24 }, (_, h) => ({ hour: h, from: P.from, to: P.from }))
  const step = P.to - P.from >= WEEKLY_OVER ? 7 : 1
  const out = []
  for (let e = P.to; e >= P.from; e -= step) out.unshift({ from: Math.max(P.from, e - step + 1), to: e })
  return out
}

export function sum(R, k, a, b, unit) {
  const arr = R.combos[k][unit === 'usd' ? 'usd' : 'tok']
  let s = 0
  for (let i = Math.max(0, a); i <= b; i++) s += arr[i] || 0
  return s
}

export const total = (R, keys, a, b, unit) => keys.reduce((s, k) => s + sum(R, k, a, b, unit), 0)
export const byMachine = (R, keys, mid, a, b, unit) => total(R, keys.filter((k) => splitKey(k)[0] === mid), a, b, unit)

// 每天的总量，下标就是天序号
export const daily = (R, keys, unit) => R.days.map((_, i) => total(R, keys, i, i, unit))

// 一个桶里每台设备的量，顺序和 machines 一致
export function bucketSplit(R, keys, machines, B, unit) {
  const col = unit === 'usd' ? 3 : 2
  const at = new Map(machines.map((m, j) => [m.id, j]))
  const out = B.map(() => machines.map(() => 0))
  for (const k of keys) {
    const j = at.get(splitKey(k)[0])
    if (B[0].hour === undefined) B.forEach((b, i) => { out[i][j] += sum(R, k, b.from, b.to, unit) })
    else for (const h of R.combos[k].heat) if (h[0] === B[0].from) out[h[1]][j] += h[col]
  }
  return out
}

// 小时 × 行：单日一行，多天按星期合并成七行（周一在前）
export function hourGrid(R, keys, P) {
  const rows = Array.from({ length: P.single ? 1 : 7 }, () => new Array(24).fill(0))
  for (const k of keys) {
    for (const [i, h, t] of R.combos[k].heat) if (i >= P.from && i <= P.to) rows[P.single ? 0 : (weekday(R.days[i]) + 6) % 7][h] += t
  }
  return rows
}

// 从 a 到 b（毫秒）这台设备这个 provider 用了多少，按小时算；报表的天和小时都是 R.tz 的
export function usedBetween(R, key, a, b) {
  const combo = R.combos[key]
  if (!combo) return { tok: 0, usd: 0 }
  const [lo, hi] = [hourIndex(R, a), hourIndex(R, b)]
  const hit = combo.heat.filter(([i, h]) => i * 24 + h >= lo && i * 24 + h < hi)
  return { tok: hit.reduce((s, x) => s + x[2], 0), usd: hit.reduce((s, x) => s + x[3], 0) }
}

const hourIndex = (R, ms) => Math.floor(clockAt(R, ms))

// 这一刻是报表第一天零点起的第几个小时（带小数），看的是 R.tz 墙上的钟，夏令时那天也按钟面算
function clockAt(R, ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: R.tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]))
  return ((Date.parse(`${p.year}-${p.month}-${p.day}T00:00:00Z`) - Date.parse(R.days[0] + 'T00:00:00Z')) / DAY_MS) * 24 + Number(p.hour) + Number(p.minute) / 60
}

// 前 n 天里，每天到「今天现在这个钟点」为止一共用了多少。正在过的那个小时按过了几分之几算。
// 连不上的设备只读到上次同步为止，它的以前几天也只算到那个钟点；今天还没同步过的，两边都不算它
export function totalByNow(R, keys, n) {
  const last = R.days.length - 1
  const till = new Map(R.machines.map((m) => [m.id, m.archived && !m.syncedAt ? 0 : clockAt(R, Math.min(R.generatedAt, m.syncedAt || R.generatedAt)) - last * 24]))
  return keys.reduce((all, k) => {
    const end = till.get(splitKey(k)[0])
    return all + R.combos[k].heat.reduce((s, [i, h, t]) => (i < last && i >= last - n ? s + t * Math.min(1, Math.max(0, end - h)) : s), 0)
  }, 0)
}

// ---------------------------------------------------------------- 模型、项目 ----
const inSpan = (days, P) => days.filter((d) => d[0] >= P.from && d[0] <= P.to)
const blank = () => ({ tok: 0, usd: 0, dev: {} })

function addUp(o, mid, t, u) {
  o.tok += t
  o.usd += u
  const d = (o.dev[mid] ||= { tok: 0, usd: 0 })
  d.tok += t
  d.usd += u
}

function groupBy(list, R, keys, P, idOf, each = () => {}) {
  const on = new Set(keys)
  const map = new Map()
  for (const x of list) {
    if (!on.has(`${x.mid}|${x.p}`)) continue
    for (const d of inSpan(x.days, P)) {
      const o = map.get(idOf(x)) || blank()
      addUp(o, x.mid, d[1], d[2])
      each(o, d)
      map.set(idOf(x), o)
    }
  }
  return [...map].map(([id, o]) => ({ id, ...o }))
}

// 每个模型：总量、费用、按设备、五类 Token
export function modelRows(R, keys, P) {
  return groupBy(R.models, R, keys, P, (m) => m.model, (o, d) => { o.v = (o.v || [0, 0, 0, 0, 0]).map((x, i) => x + d[3 + i]) })
}

export const projectRows = (R, keys, P) => groupBy(R.projects, R, keys, P, (x) => x.proj)

// Token 四类构成。缓存命中 = 缓存读 / 所有输入；省下 = 缓存读按原价的差额 - 缓存写多付的
export function kindTotals(R, rows) {
  const price = new Map(R.prices.map((p) => [p.model, ratesOf(p.price)]))
  const t = [0, 0, 0, 0, 0], u = [0, 0, 0, 0, 0]
  let full = 0
  for (const m of rows) {
    const r = price.get(m.id) || [0, 0, 0, 0, 0]
    m.v.forEach((x, i) => { t[i] += x; u[i] += (x * r[i]) / 1e6 })
    full += ((m.v[2] + m.v[3] + m.v[4]) * r[0]) / 1e6
  }
  const kinds = [['cr', t[2], u[2]], ['cw', t[3] + t[4], u[3] + u[4]], ['in', t[0], u[0]], ['out', t[1], u[1]]].map(([id, tok, usd]) => ({ id, tok, usd }))
  return { kinds, input: t[0] + t[2] + t[3] + t[4], saved: Math.max(0, full - u[2] - u[3] - u[4]) }
}

// ---------------------------------------------------------------- 会话 ----
export function liveSessions(R, keys, P) {
  const on = new Set(keys)
  return R.sessions.filter((s) => on.has(`${s.mid}|${s.p}`)).map((s) => {
    const d = inSpan(s.days, P)
    return { ...s, tok: d.reduce((a, x) => a + x[1], 0), usd: d.reduce((a, x) => a + x[2], 0) }
  }).filter((s) => s.tok > 0)
}

// ---------------------------------------------------------------- 年历 ----
// 一年排成 53～54 列，每列从周一到周日；不在这一段的格子是 null。i 是天序号，没有数据的日子是 -1
export const yearWeeks = (R, year) => weeksOf(R, Date.UTC(year, 0, 1), Date.UTC(year + 1, 0, 1))

// 日历能切到哪些自然年，从新到旧：今年，和以前有过用量的年份（不看临时点掉的设备和来源）
export function yearsOf(R) {
  const used = R.days.filter((_, i) => Object.values(R.combos).some((c) => c.tok[i] > 0))
  return [...new Set([...used, R.today].map((d) => Number(d.slice(0, 4))))].sort((a, b) => b - a)
}

// 截止今天的最近一年：去年的明天到今天
export function recentWeeks(R) {
  const [y, m, d] = R.today.split('-').map(Number)
  return weeksOf(R, Date.UTC(y - 1, m - 1, d + 1), Date.UTC(y, m - 1, d + 1))
}

function weeksOf(R, first, end) {
  const index = new Map(R.days.map((d, i) => [d, i]))
  const lead = (new Date(first).getUTCDay() + 6) % 7
  const days = (end - first) / DAY_MS
  return Array.from({ length: Math.ceil((lead + days) / 7) }, (_, w) => Array.from({ length: 7 }, (_, r) => {
    const n = w * 7 + r - lead
    if (n < 0 || n >= days) return null
    const day = new Date(first + n * DAY_MS).toISOString().slice(0, 10)
    return { day, i: index.get(day) ?? -1 }
  }))
}

// 连着用了几天：今天还没开始用就从昨天数起
export function streak(tok) {
  const end = tok[tok.length - 1] > 0 ? tok.length - 1 : tok.length - 2
  let i = end
  while (i >= 0 && tok[i] > 0) i--
  return { days: end - i, today: end === tok.length - 1 }
}

export const level = (v, max) => (v <= 0 ? 0 : Math.min(4, 1 + Math.floor(Math.sqrt(v / max) * 3.999)))

export const unpricedModels = (R) => new Set(R.prices.filter((p) => !p.price).map((p) => p.model))
export const modelLabel = (R, id) => (R.labels && R.labels[id]) || id
export const rangeText = (R, a, b) => `${dayLabel(R.days[Math.max(0, a)])} – ${dayLabel(R.days[b])}`
