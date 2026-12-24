// ============================================================================
//  状态栏「今日」的悬停提示：总量和费用 · 各设备 · 各家额度（剩得少的在前）
//    Orca 限制：256 字符的一行纯文字，换行会变成空格，不能换样式；它不折行，太长会伸到窗口外面，
//    所以另有宽度上限。间隔用全角空格，普通空格连着写会被并成一个
// ============================================================================
import { byMain, hourOf, HOUR, isShort, leftOf, partOf, runsOut, shortName, whenOf } from '../shared/limits.js'

const TIP_MAX = 256
const WIDE = 124 // 约 820 像素：汉字算 1.8，别的算 1
export const GAP = '\u2003·\u2003'
export const widthOf = (s) => [...s].reduce((n, c) => n + (/[\u2003\u2e80-\uffef]/.test(c) ? 1.8 : 1), 0)

const sameAccount = (a, b) => a.p === b.p && a.mid === b.mid
// 新读数优先；同样新的，剩得少的在前
const tighter = (a, b) => a.stale - b.stale || b.w.used - a.w.used || byMain(a.w, b.w)

// 每家（分模型的每一部分）只留剩得最少的一个，不相加。整个账号用完了，它的 Fable 也用不了，不单列
export function perPart(readings) {
  const blocked = (r) => r.w.kind === 'fableWeekly' && readings.some((x) => !x.stale && sameAccount(x, r) && !partOf(x.w) && x.w.used >= 100)
  const map = new Map()
  for (const r of readings.filter((x) => !blocked(x)).sort(tighter)) {
    const id = `${r.p}|${partOf(r.w) || ''}`
    if (!map.has(id)) map.set(id, r)
  }
  return [...map.values()].sort((a, b) => b.w.used - a.w.used)
}

// 最紧的那个多说一句：几点用完，或者什么时候重置；读数旧的说是多久前的
function piece(W, r, { now, nameOf }, first) {
  const T = W.limits, { w } = r, who = shortName(W, nameOf(r.p), w)
  const left = w.used >= 100 ? T.done(who) : T.short(who, leftOf(w))
  if (r.stale) return left + T.note(T.ago(Math.floor((now - r.at) / HOUR)))
  if (!first) return left
  const out = isShort(w) ? null : runsOut(w, now)
  const more = out ? T.out(hourOf(W, out, now)) : w.resetsAt ? T.resets(whenOf(W, w.resetsAt, now)) : ''
  return left + (more && T.note(more))
}

// 放不下时三段都留着，从用得最少的设备、剩得最多的额度开始省略
export function todayTip(W, head, machines, readings, ctx) {
  const limits = perPart(readings).map((r, i) => piece(W, r, ctx, i === 0))
  const join = (m, l) => [head, m && W.barList(machines.slice(0, m)), l && W.barLimits(limits.slice(0, l))].filter(Boolean).join(GAP)
  const ok = (s) => s.length <= TIP_MAX && widthOf(s) <= WIDE
  let m = Math.min(1, machines.length), l = Math.min(1, limits.length)
  for (let grew = true; grew;) {
    grew = false
    if (m < machines.length && ok(join(m + 1, l))) { m++; grew = true }
    if (l < limits.length && ok(join(m, l + 1))) { l++; grew = true }
  }
  return join(m, l).slice(0, TIP_MAX)
}
