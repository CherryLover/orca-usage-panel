// ============================================================================
//  面板的数据运算：筛选、时间段、时间桶、求和。纯函数，输入是 worker 给的报表 R 和面板状态 S
//  combos 的 key 是 "<设备 id>|<provider>"；heat 每项是 [天序号, 小时, Token, 费用]
//
//  时间段由 S.range 决定：today（默认）/ day（S.day = 'YYYY-MM-DD'）/ 7 / 30 / all
//  概览、趋势、热力图、模型、会话全部读同一个 period()，筛选只有一个真相源
// ============================================================================
import { dayLabel } from './format.js'

export function splitKey(k) {
  const i = k.lastIndexOf('|')
  return [k.slice(0, i), k.slice(i + 1)]
}

// 计入的组合：设置里勾掉的设备/provider 永远不算；筛选区点掉的设备、来源只影响当前视图
export function comboKeys(R, S, ignore) {
  const machineOn = new Set(R.machines.filter((m) => m.included).map((m) => m.id))
  const providerOn = new Set(R.providers.filter((p) => p.included).map((p) => p.id))
  return Object.keys(R.combos).filter((k) => {
    const [mid, p] = splitKey(k)
    if (!machineOn.has(mid) || !providerOn.has(p)) return false
    if (ignore !== 'dev' && S.offDev[mid]) return false
    if (ignore !== 'src' && S.offSrc[p]) return false
    return true
  })
}

export function period(R, S) {
  const last = R.days.length - 1
  if (S.range === 'day') {
    const i = R.days.indexOf(S.day)
    if (i >= 0 && i !== last) return { from: i, to: i, single: true }
  }
  if (S.range === 'today' || S.range === 'day') return { from: last, to: last, single: true }
  if (S.range === 'all') return { from: 0, to: last, single: false }
  return { from: Math.max(0, last - Number(S.range) + 1), to: last, single: false }
}

// 趋势的桶：单日 24 小时；7 / 30 天按日；全部按周（从今天往回每 7 天一桶）
export function buckets(R, S, P) {
  if (P.single) return Array.from({ length: 24 }, (_, h) => ({ hour: h, day: P.from, label: `${String(h).padStart(2, '0')}:00` }))
  if (S.range !== 'all') {
    const out = []
    for (let i = P.from; i <= P.to; i++) out.push({ from: i, to: i, label: dayLabel(R.days[i]) })
    return out
  }
  const out = []
  for (let e = P.to; e >= 0; e -= 7) out.unshift({ from: Math.max(0, e - 6), to: e, label: dayLabel(R.days[Math.max(0, e - 6)]) })
  return out
}

export function sum(R, k, a, b, unit) {
  const arr = R.combos[k][unit === 'usd' ? 'usd' : 'tok']
  let s = 0
  for (let i = Math.max(0, a); i <= b; i++) s += arr[i] || 0
  return s
}

export function byMachine(R, keys, mid, a, b, unit) {
  return keys.filter((k) => splitKey(k)[0] === mid).reduce((s, k) => s + sum(R, k, a, b, unit), 0)
}

// 一个桶里某台设备的量：小时桶从 heat 里取，天 / 周桶从按天数组里取
export function bucketValue(R, keys, mid, bk, unit) {
  if (bk.hour === undefined) return byMachine(R, keys, mid, bk.from, bk.to, unit)
  let s = 0
  for (const k of keys) {
    if (splitKey(k)[0] !== mid) continue
    for (const [i, h, t, u] of R.combos[k].heat) if (i === bk.day && h === bk.hour) s += unit === 'usd' ? u : t
  }
  return s
}

// 某个 provider 下的模型是否都没有价格（费用模式显示「未定价」而不是 $0）
export function unpricedModels(R) {
  return new Set(R.prices.filter((p) => !p.price).map((p) => p.model))
}

export function modelLabel(R, id) {
  return (R.labels && R.labels[id]) || id
}
