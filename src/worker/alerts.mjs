// ============================================================================
//  额度提醒：用到选的那一档、用完、重置，各说一次。宁可少说，不说错
//
//    读数 → 归到某个额度的某一期（track）→ 这一期这一档说过没有 → 夜里要不要等 → 发一条系统通知
//    track = { p, k, reset, used, m: { 设备: 读数时间 }, told: { 档位: 时间，0 是悄悄记下的 }, done, again }
//
//  认同一个额度：我们不读账号。来源相同、种类相同、重置时间相差不到 5 分钟就当同一个；
//  按月统一重置的，不同的账号也会撞上，还要用量相差不到 3%
// ============================================================================
import { ALERT_AT, byMain, DAY, elapsed, hourOf, HOUR, isShort, leftOf, runsOut, whenOf } from '../shared/limits.js'

const KEY = 'alerts'
const SAME_RESET = 5 * 60_000
const DRIFT = HOUR // 同一台设备上，重置时间漂这么多还是同一期
const SAME_USED = 3
const DROP = 20 // 不知道重置时间的，用量掉这么多才当是重置了
const SKEW = 10 * 60_000
const AWAKE = 30 * 60_000
const FULL = 100
const SHOW_MS = 10_000

const span = (w) => (w.minutes ? w.minutes * 60_000 : Infinity)
const spoken = (t) => Object.values(t.told).some((x) => x > 0)

// ---------------------------------------------------------------- 归到哪一期 ----
function belongs(t, r, mine) {
  const reset = r.w.resetsAt, here = r.mid in t.m
  if (reset && t.reset) {
    if (Math.abs(reset - t.reset) >= (here ? Math.min(DRIFT, span(r.w) / 2) : SAME_RESET)) return false
    return here || r.w.kind !== 'monthly' || Math.abs(t.used - r.w.used) < SAME_USED
  }
  if (!here) return !reset && !t.reset && Math.abs(t.used - r.w.used) < SAME_USED
  return t === mine && !(t.reset && r.at >= t.reset) && r.w.used > t.used - DROP
}

// 返回 null：比已经见过的还旧
function follow(tracks, r, now) {
  const all = tracks.filter((t) => t.p === r.p && t.k === r.k)
  const mine = all.filter((t) => r.mid in t.m).sort((a, b) => b.m[r.mid] - a.m[r.mid])[0]
  if (mine && mine.m[r.mid] > r.at && mine.m[r.mid] <= now + SKEW) return null // 记下的时间在将来，是那时钟不准，不拿来比
  const known = all.filter((t) => belongs(t, r, mine))
  const t = known.find((x) => r.mid in x.m) || known[0]
  const track = t || { p: r.p, k: r.k, reset: null, used: 0, m: {}, told: {} }
  if (!t) tracks.push(track)
  Object.assign(track, { reset: r.w.resetsAt || track.reset, used: Math.max(track.used, r.w.used) })
  track.m[r.mid] = r.at
  // 上一期：重置时间真的过了；不知道重置时间的，用量掉下来了
  const past = all.filter((x) => x !== track && r.mid in x.m && !x.done && (x.reset ? r.at >= x.reset : x === mine && r.w.used <= x.used - DROP))
  return { track, isNew: !t, past }
}

const alive = (t, now) => (t.reset || 0) > now - 2 * DAY || Math.max(...Object.values(t.m)) > now - (t.reset ? 2 : 40) * DAY

// ---------------------------------------------------------------- 该说什么 ----
// 改 state，返回要说的事；说出去以后由 commit 记下
export function judge(state, readings, { now, at, silent = false }) {
  const events = new Map()
  const add = (type, track, r, past = []) => {
    const id = `${type}|${state.tracks.indexOf(track)}`
    const e = events.get(id)
    if (!e) events.set(id, { type, track, r, past: [...past] })
    else { if (r.w.used > e.r.w.used) e.r = r; e.past.push(...past) }
  }
  for (const r of readings) {
    if (r.stale) continue
    const f = follow(state.tracks, r, now)
    if (!f) continue
    const { track, isNew, past } = f
    const who = `${r.mid}|${r.p}`
    // 第一次在这台设备上读到这一家：只记下用到哪了，不一装上就响
    const quiet = silent || (isNew && !state.seen[who])
    state.seen[who] = 1
    const level = r.w.used >= FULL ? FULL : !isShort(r.w) && at !== 'off' && r.w.used >= Number(at) ? Number(at) : null
    if (level && !(level in track.told)) quiet ? (track.told[level] = 0) : add(level === FULL ? 'full' : 'near', track, r)
    const said = past.filter((t) => !quiet && spoken(t) && now - (t.reset || now) < Math.min(span(r.w), DAY)) // 太久以前的重置不是新闻
    for (const t of past) if (!said.includes(t)) t.done = now
    if (said.length && !level) add('reset', track, r, said)
    else for (const t of said) t.done = now
  }
  state.tracks = state.tracks.filter((t) => alive(t, now))
  const list = [...events.values()]
  return list.filter((e, i) => e.type !== 'reset' || !e.past.every((t) => list.some((o, j) => j < i && o.type === 'reset' && o.past.includes(t))))
}

function commit(events, at, now) {
  for (const { type, track, past } of events) {
    if (type === 'full') { track.told[FULL] = now; if (at !== 'off' && at !== '100') track.told[at] ??= 0 }
    if (type === 'near') track.told[at] = now
    if (type === 'reset') { track.again = now; for (const t of past) t.done = now }
  }
}

// 夜里 11 点到早上 8 点，半小时内没在用就先不说；早上再看一遍，那时还成立才说
export function quietHours(now, lastUse) {
  const h = new Date(now).getHours()
  return (h >= 23 || h < 8) && !(now - lastUse < AWAKE)
}

// ---------------------------------------------------------------- 怎么说 ----
const windowText = (W, w) => (w.name ? W.limits.inNamed(w.name) : w.kind === 'session' ? W.quota.hours(Math.round((w.minutes || 300) / 60)) : W.quota[w.kind])
export const limitText = (W, name, w) => W.limits.of(name, w.name ? W.limits.named(w.name) : w.kind === 'session' ? W.limits.hours(Math.round((w.minutes || 300) / 60)) : W.limits[w.kind])
export const leftText = (W, name, w) => W.limits.left(name, windowText(W, w), leftOf(w))

// 用完时顺带说一句还有什么能用：5 小时的说自己本周的，别的说剩得最多的那一家
function spare(W, { r }, readings, nameOf) {
  const long = readings.filter((x) => !x.stale && !isShort(x.w) && x.w.used < 90)
  if (isShort(r.w)) {
    const own = long.filter((x) => x.p === r.p && x.mid === r.mid).sort((a, b) => byMain(a.w, b.w))[0]
    return own ? W.limits.ownLeft(windowText(W, own.w), leftOf(own.w)) : ''
  }
  const best = long.filter((x) => x.p !== r.p && ['weekly', 'monthly'].includes(x.w.kind)).sort((a, b) => a.w.used - b.w.used)[0]
  return best ? W.limits.stop(leftText(W, nameOf(best.p), best.w)) : ''
}

const RANK = { full: 0, near: 1, reset: 2 }

export function compose(W, events, readings, { now, nameOf }) {
  const T = W.limits
  const line = (e, alone) => {
    const name = nameOf(e.r.p), w = e.r.w
    const reset = w.resetsAt ? whenOf(W, w.resetsAt, now) : ''
    if (e.type === 'reset') return T.wasReset(limitText(W, name, w))
    if (e.type === 'full') return [T.stop(T.usedUp(limitText(W, name, w), reset)), alone ? spare(W, e, readings, nameOf) : ''].filter(Boolean).join(T.gap)
    const out = runsOut(w, now), sure = elapsed(w, now) >= 0.1
    const at = out && hourOf(W, out, now)
    if (!alone) return T.nearShort(name, windowText(W, w), leftOf(w), at, sure)
    return T.near(leftText(W, name, w), at, sure, reset)
  }
  const list = [...events].sort((a, b) => RANK[a.type] - RANK[b.type] || (runsOut(a.r.w, now) || Infinity) - (runsOut(b.r.w, now) || Infinity) || b.r.w.used - a.r.w.used)
  if (list.length === 1) return { title: T.title[list[0].type](nameOf(list[0].r.p)), body: line(list[0], true) }
  const kinds = new Set(list.map((e) => e.type))
  return { title: T.titles[kinds.size === 1 ? list[0].type : 'mixed'](list.length), body: list.map((e) => line(e, false)).join(T.gap) }
}

// ---------------------------------------------------------------- 存和发 ----
// show({ title, body }) 发一条通知；发不出去就把记号撤回来，下一轮再说
export function createAlerts(store, { show, now = Date.now, log = () => {} }) {
  let state = null
  let chain = Promise.resolve()
  let complained = false

  async function load() {
    if (state) return state
    const v = await store.get(KEY)
    return (state ||= v && Array.isArray(v.tracks) ? { seen: v.seen || {}, tracks: v.tracks } : { seen: {}, tracks: [] })
  }
  const level = async () => { const v = await store.get('alertAt'); return ALERT_AT.includes(v) ? v : '80' }
  const save = async (before) => { if (JSON.stringify(state) !== before) await store.set(KEY, state) }

  async function round({ readings, W, nameOf, lastUse }, silent) {
    const [, at] = [await load(), await level()]
    const before = JSON.stringify(state), t = now()
    const events = judge(state, readings, { now: t, at, silent: silent || at === 'off' })
    if (!events.length || quietHours(t, lastUse)) return save(before)
    // 先记再发：发到一半被关掉，宁可少一条，不要重复
    const back = JSON.stringify(state)
    commit(events, at, t)
    await save(before)
    try { await send(compose(W, events, readings, { now: t, nameOf })) } catch (e) {
      state = JSON.parse(back)
      await store.set(KEY, state)
      if (!complained) log(`Couldn't show a notification: ${e.message}`)
      complained = true
      return false
    }
    return true
  }

  // 一直没有回音时当作发出去了，别卡住后面的
  function send(note) {
    let timer
    const late = new Promise((resolve) => { timer = setTimeout(resolve, SHOW_MS, null); if (timer.unref) timer.unref() })
    return Promise.race([show(note), late]).finally(() => clearTimeout(timer))
  }

  const queue = (fn) => { const p = chain.then(fn); chain = p.catch(() => {}); return p }

  return {
    level, send,
    run: (ctx) => queue(() => round(ctx, false)), // 返回 true 就是说了话
    // 换了档位：已经过了的不补发
    async set(at, ctx) { await store.set('alertAt', ALERT_AT.includes(at) ? at : '80'); await queue(() => round(ctx, true)) },
    // 面板「15:32 提醒过」
    async told() {
      return (await load()).tracks.filter((t) => !t.done && (spoken(t) || t.again)).map((t) => ({ p: t.p, k: t.k, reset: t.reset, m: Object.keys(t.m), full: t.told[FULL] || 0, near: Math.max(0, ...Object.entries(t.told).filter(([k]) => k !== '100').map(([, x]) => x)), again: t.again || 0 }))
    }
  }
}
