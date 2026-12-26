// ============================================================================
//  额度提醒用的算法：哪一项额度、照现在的速度几点用完、还有什么能用（面板额度页另有自己的画法）
//    窗口 w = { kind, name, pool, used, minutes, resetsAt }，used 是用掉的百分比；name、part、pool 只有分项才有
//    只算，不存也不说话；怎么说在 i18n 的 limits 组
// ============================================================================
export const HOUR = 3600_000
export const DAY = 24 * HOUR
export const STALE_MS = 2 * HOUR // 比这还旧的读数不下结论
export const ENOUGH = 0.1 // 时间过了这么多才推「照现在的速度」
const FAR = 6 * DAY // 离得比这远，只说周几会分不清是哪一周

const MAIN_FIRST = ['weekly', 'monthly', 'bucket', 'fableWeekly', 'session']
export const byMain = (a, b) => MAIN_FIRST.indexOf(a.kind) - MAIN_FIRST.indexOf(b.kind) || (a.pool && a.pool === b.pool ? b.minutes - a.minutes : 0)
// 提醒认的是哪一组，来源改了叫法也还是它；和存往期的 windowKey（shared/quota.js，按名字）不是一回事
export const alertKey = (w) => (w.pool ? `pool:${w.pool}:${w.minutes || 0}` : w.name ? `${w.kind}:${w.name}` : w.kind)
export const isShort = (w) => (w.minutes ? w.minutes * 60_000 < DAY : w.kind === 'session')
// 不拿去提醒的分项：认不出名字的，几个会混成一个；旧版存下的没有 pool，等新读数来了再说，免得换了键当成新的一期
const unsure = (w) => w.kind === 'bucket' && (!(w.part || w.name) || w.pool === undefined)

// ---- 说的是哪一部分、哪一段时间：「Claude 的 Fable」「本周」 ----
export const partOf = (w) => (w.kind === 'fableWeekly' ? 'Fable' : w.part || w.name || null)
const hoursLong = (w) => Math.round((w.minutes || 300) / 60)

// Gemini CLI 的分项一律写成 60 分钟，不是真的窗口长度，所以不到 5 小时的不说多长
export function spanOf(w) {
  if (w.kind === 'session') return 'hours'
  if (w.kind === 'weekly' || w.kind === 'fableWeekly' || w.minutes === 7 * 1440) return 'week'
  if (w.kind === 'monthly' || (w.minutes >= 28 * 1440 && w.minutes <= 31 * 1440)) return 'month'
  return w.minutes >= 300 && w.minutes < 1440 ? 'hours' : null
}
export const whenText = (W, w) => ({ hours: W.quota.hours(hoursLong(w)), week: W.quota.weekly, month: W.quota.monthly })[spanOf(w)] || ''
export const whoOf = (W, name, w) => (partOf(w) ? W.limits.part(name, partOf(w)) : name)
// 现在到哪了：按额度页选的「剩余 / 已用」说
export const shownOf = (mode, w) => (mode === 'used' ? 100 - leftOf(w) : leftOf(w))
export const limitNow = (W, mode, name, w) => W.limits.now[mode](whoOf(W, name, w), whenText(W, w), shownOf(mode, w))
export const limitText = (W, name, w) => W.limits[partOf(w) ? 'ofPart' : 'of'](whoOf(W, name, w), ({ hours: W.limits.hours(hoursLong(w)), week: W.limits.weekly, month: W.limits.monthly })[spanOf(w)] || W.limits.plain)

// 没用完就不说「剩 0%」
export const leftOf = (w) => (w.used >= 100 ? 0 : Math.max(1, Math.round(100 - Math.max(0, w.used))))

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
  if (sameDay(d, now)) return W.limits.hourToday(d.getHours())
  return d - now < FAR ? W.limits.hourAt(W.week[d.getDay()], d.getHours()) : W.limits.hourOn(W.date(d.getMonth() + 1, d.getDate()), d.getHours())
}

// 计入的机器和来源现在读到的额度，一个窗口一条。已经过了重置时间、还没读到新数字的不算
export function readingsOf(machines, excluded, now) {
  return machines.filter((m) => m.summary && m.summary.quota && !excluded[`m:${m.id}`]).flatMap((m) => m.summary.quota.items
    .filter((x) => x.status === 'ok' && x.updatedAt && !excluded[`p:${x.provider}`])
    .flatMap((x) => x.windows.filter((w) => !unsure(w) && !(w.resetsAt && w.resetsAt <= now)).map((w) => ({ mid: m.id, p: x.provider, k: alertKey(w), w, at: x.updatedAt, stale: now - x.updatedAt > STALE_MS }))))
}

// ---------------------------------------------------------------- 用完一个，还有什么能用 ----
//  一组 = 同一台设备、同一来源里互相管着的窗口：整个账号的（5 小时、每周、每月）是一组，每个分模型的 pool 各是一组
//  Fable 是账号额度下面的一个分项：它用完了别的模型还能用；账号的用完了，Fable 也用不了
const groupOf = (r) => (r.w.pool ? `${r.mid}|${r.p}|${r.w.pool}` : ['session', 'weekly', 'monthly'].includes(r.w.kind) ? `${r.mid}|${r.p}` : null)
const PLENTY = 90 // 自己也快没了的就别推荐

// 这一组里剩得最少的长窗口；组里有一个用完了，或者只剩一点，就没有
function room(readings, id) {
  const own = readings.filter((x) => !x.stale && groupOf(x) === id)
  if (own.some((x) => x.w.used >= PLENTY)) return null
  return own.filter((x) => !isShort(x.w)).sort((a, b) => b.w.used - a.w.used)[0] || null
}

// r 用完了，回一个 { r, how }：others 同一来源的其他模型，own 自己更长的窗口，other 别的一组或别家
export function spareOf(r, readings) {
  if (r.w.kind === 'fableWeekly') {
    const rest = room(readings, `${r.mid}|${r.p}`)
    if (rest) return { r: rest, how: 'others' }
  }
  const mine = groupOf(r), same = `${r.mid}|${r.p}`
  const ids = [...new Set(readings.map(groupOf))].filter((id) => id && id !== mine && id !== same)
  const rooms = ids.map((id) => room(readings, id)).filter(Boolean).sort((a, b) => a.w.used - b.w.used)
  const sister = rooms.find((x) => x.p === r.p && x.mid === r.mid)
  if (sister) return { r: sister, how: 'other' }
  if (isShort(r.w)) {
    const own = readings.filter((x) => !x.stale && groupOf(x) === mine && !isShort(x.w) && x.w.used < PLENTY).sort((a, b) => byMain(a.w, b.w))[0]
    return own ? { r: own, how: 'own' } : null
  }
  const other = rooms.find((x) => x.p !== r.p)
  return other ? { r: other, how: 'other' } : null
}
