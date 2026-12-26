// ============================================================================
//  额度提醒：用到选的比例、用完、重置，各说一次。宁可少说，不说错
//
//    读数 → 归到某个额度的某一期（track）→ 这一期这个比例说过没有 → 夜里要不要等 → 发一条系统通知
//    track = { p, k, reset, used, m: { 设备: 读数时间 }, told: { 比例: 时间，0 是悄悄记下的 }, done }
//
//  认同一个额度：我们不读账号。来源相同、种类相同、重置时间相差不到 5 分钟就当同一个；
//  按月统一重置的，不同的账号也会撞上，还要用量相差不到 3%
// ============================================================================
import { alertOf, flipFor, isRatio } from '../shared/quota.js'
import { DAY, elapsed, hourOf, HOUR, isShort, limitNow, limitText, runsOut, shownOf, spareOf, whenOf, whenText, whoOf } from './limits.mjs'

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
  // 早先的版本认不出分模型的名字，几个分项混在一个 bucket 里：换成分开记的那一次只记下，不补发
  const mixed = new Set(state.tracks.filter((t) => t.k === 'bucket').flatMap((t) => Object.keys(t.m).map((mid) => `${mid}|${t.p}`)))
  const split = new Set()
  const seen = { ...state.seen } // 进这一轮之前的：同一家有好几个窗口，第一次读到时都算第一次
  for (const r of readings) {
    if (r.stale) continue
    const f = follow(state.tracks, r, now)
    if (!f) continue
    const { track, isNew, past } = f
    const who = `${r.mid}|${r.p}`
    // 第一次在这台设备上读到这一家：只记下用到哪了，不一装上就响
    if (r.w.pool && mixed.has(who)) split.add(who)
    const quiet = silent || (isNew && (!seen[who] || split.has(who)))
    state.seen[who] = 1
    const level = r.w.used >= FULL ? FULL : !isShort(r.w) && at !== 'off' && r.w.used >= Number(at) ? Number(at) : null
    if (level && !(level in track.told)) quiet ? (track.told[level] = 0) : add(level === FULL ? 'full' : 'near', track, r)
    const said = past.filter((t) => !quiet && spoken(t) && now - (t.reset || now) < Math.min(span(r.w), DAY)) // 太久以前的重置不是新闻
    for (const t of past) if (!said.includes(t)) t.done = now
    if (said.length && !level) add('reset', track, r, said)
    else for (const t of said) t.done = now
  }
  for (const t of state.tracks) if (t.k === 'bucket') for (const mid of Object.keys(t.m)) if (split.has(`${mid}|${t.p}`)) delete t.m[mid]
  state.tracks = state.tracks.filter((t) => Object.keys(t.m).length && alive(t, now))
  const list = [...events.values()]
  return list.filter((e, i) => e.type !== 'reset' || !e.past.every((t) => list.some((o, j) => j < i && o.type === 'reset' && o.past.includes(t))))
}

// 换了比例（或重新打开）：已经过线的记成说过了，只等下一期。读数旧、还没更新的设备也算，免得它一更新就响。
// 用完那一条不归比例管，只有重新打开时才一起记下
export function hush(state, readings, { now, at, reopened }) {
  for (const r of readings) if (r.stale && state.seen[`${r.mid}|${r.p}`]) follow(state.tracks, r, now)
  for (const t of state.tracks) {
    if (t.done) continue
    if (at !== '100' && t.used >= Number(at)) t.told[at] ??= 0
    if (reopened && t.used >= FULL) t.told[FULL] ??= 0
  }
}

function commit(events, at, now) {
  for (const { type, track, past } of events) {
    if (type === 'full') { track.told[FULL] = now; if (at !== 'off' && at !== '100') track.told[at] ??= 0 }
    if (type === 'near') track.told[at] = now
    if (type === 'reset') for (const t of past) t.done = now
  }
}

// 夜里 11 点到早上 8 点，半小时内没在用就先不说；早上再看一遍，那时还成立才说
export function quietHours(now, lastUse) {
  const h = new Date(now).getHours()
  return (h >= 23 || h < 8) && !(now - lastUse < AWAKE)
}

// ---------------------------------------------------------------- 怎么说 ----
// 用完时顺带说一句还有什么能用
function spare(W, mode, r, readings, nameOf) {
  const s = spareOf(r, readings)
  if (!s) return ''
  const w = s.r.w
  if (s.how === 'other') return W.limits.stop(limitNow(W, mode, nameOf(s.r.p), w))
  return W.limits[s.how][mode](whenText(W, w), shownOf(mode, w))
}

const RANK = { full: 0, near: 1, reset: 2 }

export function compose(W, events, readings, { now, nameOf, mode = 'remaining' }) {
  const T = W.limits
  const line = (e, alone) => {
    const name = nameOf(e.r.p), w = e.r.w
    const reset = w.resetsAt ? whenOf(W, w.resetsAt, now) : ''
    if (e.type === 'reset') return T.wasReset(limitText(W, name, w))
    if (e.type === 'full') return [T.stop(T.usedUp(limitText(W, name, w), reset)), alone ? spare(W, mode, e.r, readings, nameOf) : ''].filter(Boolean).join(T.gap)
    const out = runsOut(w, now), sure = elapsed(w, now) >= 0.1
    const at = out && hourOf(W, out, now)
    if (!alone) return T.nearShort(limitNow(W, mode, name, w), at, sure)
    return T.near(limitNow(W, mode, name, w), at, sure, reset)
  }
  const list = [...events].sort((a, b) => RANK[a.type] - RANK[b.type] || (runsOut(a.r.w, now) || Infinity) - (runsOut(b.r.w, now) || Infinity) || b.r.w.used - a.r.w.used)
  if (list.length === 1) {
    const [{ type, r }] = list, who = whoOf(W, nameOf(r.p), r.w)
    return { title: type === 'near' ? T.title.near[mode](who, shownOf(mode, r.w)) : T.title[type](who), body: line(list[0], true) }
  }
  const kinds = new Set(list.map((e) => e.type))
  return { title: T.titles[kinds.size === 1 ? list[0].type : 'mixed'](list.length), body: list.map((e) => line(e, false)).join(T.gap) }
}

// ---------------------------------------------------------------- 存和发 ----
// show({ title, body }) 发一条通知；发不出去就把记号撤回来，下一轮再说
export function createAlerts(store, { show, now = Date.now, log = () => {} }) {
  let state = null
  let chain = Promise.resolve()
  let complained = false
  let wanted = null // 刚选的、还在排队等着存的，先按它显示

  async function load() {
    if (state) return state
    const v = await store.get(KEY)
    return (state ||= v && Array.isArray(v.tracks) ? { seen: v.seen || {}, tracks: v.tracks } : { seen: {}, tracks: [] })
  }
  const setting = async () => wanted || alertOf(await store.get('alertAt'), await store.get('alertLast'))
  const save = async (before) => { if (JSON.stringify(state) !== before) await store.set(KEY, state) }

  async function round({ readings, W, nameOf, lastUse, mode }) {
    await load()
    const { at } = alertOf(await store.get('alertAt')) // 只认存下的：还在排队的，先要把过线的记下
    const before = JSON.stringify(state), t = now()
    const events = judge(state, readings, { now: t, at, silent: at === 'off' })
    if (!events.length || quietHours(t, lastUse)) return save(before)
    // 先记再发：发到一半被关掉，宁可少一条，不要重复
    const back = JSON.stringify(state)
    commit(events, at, t)
    await save(before)
    try { await send(compose(W, events, readings, { now: t, nameOf, mode })) } catch (e) {
      state = JSON.parse(back)
      await store.set(KEY, state)
      if (!complained) log(`Couldn't show a notification: ${e.message}`)
      complained = true
    }
  }

  // 先把过线的记下，再换比例：反过来的话，中间断了会补响一声
  async function change({ at, last }, { readings }) {
    await load()
    const old = await store.get('alertAt')
    if (at !== 'off') {
      const before = JSON.stringify(state)
      hush(state, readings, { now: now(), at, reopened: old === 'off' })
      try { await save(before) } catch (e) { state = JSON.parse(before); throw e }
    }
    await store.set('alertLast', last)
    await store.set('alertAt', at)
  }

  // 一直没有回音时当作发出去了，别卡住后面的
  function send(note) {
    let timer
    const late = new Promise((resolve) => { timer = setTimeout(resolve, SHOW_MS, null); if (timer.unref) timer.unref() })
    return Promise.race([show(note), late]).finally(() => clearTimeout(timer))
  }

  const queue = (fn) => { const p = chain.then(fn); chain = p.catch(() => {}); return p }

  return {
    setting, send,
    run: (ctx) => queue(() => round(ctx)),
    async set(choice, ctx) {
      const last = isRatio(choice.last) ? choice.last : (await setting()).last
      const want = wanted = alertOf(choice.at, last)
      try { await queue(() => change(want, ctx)) } finally { if (wanted === want) wanted = null }
    },
    async test(W, mode) {
      const used = Number((await setting()).last)
      return send(W.limits.test(mode, flipFor(mode, used), used === FULL))
    }
  }
}
