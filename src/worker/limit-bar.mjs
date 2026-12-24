// ============================================================================
//  状态栏的额度：所有设备里剩得最少的那一个，只挑一个，不相加
//    输入读数，输出 statusBar.update 要的字段。Orca 限制：文字 64、提示 256，提示只有一行
// ============================================================================
import { byMain, dayOf, hourOf, HOUR, isShort, leftOf, limitLeft, limitText, pace, runsOut, shortName, spareOf, warnAt, whenOf, whenText, whoOf } from '../shared/limits.js'

const TEXT_MAX = 64
const TIP_MAX = 256
export const DOT = ' · '

// 放不下就从后面整段省略
export function fit(parts, max = TIP_MAX) {
  let out = ''
  for (const p of parts.filter(Boolean)) {
    const next = out ? out + DOT + p : p
    if (next.length > max) break
    out = next
  }
  return out || String(parts[0] || '').slice(0, max)
}

const tightest = (list) => [...list].sort((a, b) => b.w.used - a.w.used || byMain(a.w, b.w))[0]

// 每家剩得最少的一个，剩得少的在前：[{ p, w }]
export function perProvider(readings) {
  const map = new Map()
  for (const r of readings) if (!r.stale) map.set(r.p, map.has(r.p) ? tightest([map.get(r.p), r]) : r)
  return [...map.values()].sort((a, b) => b.w.used - a.w.used)
}

export const shortLeft = (W, name, w) => (w.used >= 100 ? W.limits.barDone(shortName(W, name, w), '') : W.limits.barLeft(shortName(W, name, w), leftOf(w)))

export function limitBar(W, readings, { now, when, at, nameOf }) {
  const top = tightest(readings)
  if (!top || when === 'off' || (when !== 'always' && top.w.used < warnAt(at))) return { visible: false }
  const { w, stale } = top, T = W.limits, name = nameOf(top.p), full = w.used >= 100
  const others = perProvider(readings).filter((r) => r.p !== top.p).map((r) => shortLeft(W, nameOf(r.p), r.w))
  const reset = w.resetsAt ? whenOf(W, w.resetsAt, now) : ''
  if (stale) {
    const h = Math.floor((now - top.at) / HOUR)
    return { visible: true, tone: 'neutral', text: (shortLeft(W, name, w) + T.barAgo(h)).slice(0, TEXT_MAX), tooltip: fit([T.tipOld(whoOf(W, name, w), leftOf(w), h), T.tipWait, ...others]) }
  }
  const goal = isShort(w) ? null : pace(w, now), out = isShort(w) ? null : runsOut(w, now)
  const own = isShort(w) && readings.filter((r) => !r.stale && r.p === top.p && r.mid === top.mid && r.w.pool === w.pool && !isShort(r.w)).sort((a, b) => byMain(a.w, b.w))[0]
  // 只有一部分用完：说清楚同一来源里别的模型还剩多少
  const rest = full && spareOf(top, readings), inside = rest && rest.r.p === top.p && rest.how !== 'own' ? rest : null
  const lead = full ? T.usedUp(limitText(W, name, w), reset) : T.tipLeft(limitLeft(W, name, w), reset)
  return {
    visible: true, tone: full ? 'danger' : w.used >= warnAt(at) ? 'warning' : 'neutral',
    text: (full ? T.barDone(shortName(W, name, w), w.resetsAt ? dayOf(W, w.resetsAt, now) : '') : shortLeft(W, name, w)).slice(0, TEXT_MAX),
    tooltip: fit([lead, out ? T.tipOut(hourOf(W, out, now)) : goal ? T.tipPace(Math.round(goal)) : '', own ? T.tipOwn(whenText(W, own.w), leftOf(own.w)) : '', inside ? (inside.how === 'others' ? T.tipOthers(whenText(W, inside.r.w), leftOf(inside.r.w)) : limitLeft(W, name, inside.r.w)) : '', ...others])
  }
}
