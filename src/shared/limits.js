// ============================================================================
//  额度的公共算法：面板、状态栏、提醒三处用同一套，免得说法对不上
//    窗口 w = { kind, name, used, minutes, resetsAt }，used 是用掉的百分比
//    只算，不存也不说话；怎么说在 i18n 的 quota / limits 两组
// ============================================================================
export const HOUR = 3600_000
export const DAY = 24 * HOUR
export const STALE_MS = 2 * HOUR // 比这还旧的读数不下结论
export const ENOUGH = 0.1 // 时间过了这么多才推「照现在的速度」
const FAR = 6 * DAY // 离得比这远，只说周几会分不清是哪一周

export const ALERT_AT = ['80', '90', '100', 'off']
export const BAR_WHEN = ['near', 'always', 'off']
export const warnAt = (at) => (at === '90' ? 90 : 80) // 从多少开始标黄

const MAIN_FIRST = ['weekly', 'monthly', 'bucket', 'fableWeekly', 'session']
export const byMain = (a, b) => MAIN_FIRST.indexOf(a.kind) - MAIN_FIRST.indexOf(b.kind)
export const windowKey = (w) => (w.name ? `${w.kind}:${w.name}` : w.kind)
export const isShort = (w) => (w.minutes ? w.minutes * 60_000 < DAY : w.kind === 'session')
export const leftOf = (w) => Math.round(100 - Math.min(100, Math.max(0, w.used)))

// 这一期过了几成；不知道窗口多长或什么时候重置就没有
export function elapsed(w, now) {
  if (!w.minutes || !w.resetsAt) return null
  const share = 1 - (w.resetsAt - now) / (w.minutes * 60_000)
  return share >= 0 && share <= 1 ? share : null
}

// 照现在的速度，重置时用到百分之多少；推不准或已经用完就没有
export function pace(w, now) {
  const share = elapsed(w, now)
  return share >= ENOUGH && w.used > 0 && w.used < 100 ? w.used / share : null
}

// 照现在的速度，什么时候用完；撑得到重置就没有
export function runsOut(w, now) {
  const goal = pace(w, now)
  if (!(goal > 100)) return null
  return now + (100 - w.used) / (w.used / (elapsed(w, now) * w.minutes * 60_000))
}

// ---- 时间的写法：今天只说钟点，一周内说周几，再远说日期 ----
const two = (n) => String(n).padStart(2, '0')
const clock = (d) => `${two(d.getHours())}:${two(d.getMinutes())}`
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString()

export function whenOf(W, ms, now) {
  const d = new Date(ms)
  if (sameDay(ms, now)) return clock(d)
  return Math.abs(ms - now) < FAR ? W.quota.at(W.week[d.getDay()], clock(d)) : W.dateTime(d.getMonth() + 1, d.getDate(), clock(d))
}

// 推出来的时间只说到小时
export function hourOf(W, ms, now) {
  const d = new Date(Math.round(ms / HOUR) * HOUR)
  if (sameDay(d, now)) return W.quota.hourToday(d.getHours())
  return d - now < FAR ? W.quota.hourAt(W.week[d.getDay()], d.getHours()) : W.quota.hourOn(W.date(d.getMonth() + 1, d.getDate()), d.getHours())
}

// 状态栏里要短：今天说钟点，不然只说哪天
export function dayOf(W, ms, now) {
  const d = new Date(ms)
  if (sameDay(ms, now)) return clock(d)
  return Math.abs(ms - now) < FAR ? W.limits.weekday(W.week[d.getDay()]) : W.date(d.getMonth() + 1, d.getDate())
}

// 计入的机器和来源现在读到的额度，一个窗口一条。已经过了重置时间、还没读到新数字的不算
export function readingsOf(machines, excluded, now) {
  return machines.filter((m) => m.summary && m.summary.quota && !excluded[`m:${m.id}`]).flatMap((m) => m.summary.quota.items
    .filter((x) => x.status === 'ok' && x.updatedAt && !excluded[`p:${x.provider}`])
    .flatMap((x) => x.windows.filter((w) => !(w.resetsAt && w.resetsAt <= now)).map((w) => ({ mid: m.id, p: x.provider, k: windowKey(w), w, at: x.updatedAt, stale: now - x.updatedAt > STALE_MS }))))
}
