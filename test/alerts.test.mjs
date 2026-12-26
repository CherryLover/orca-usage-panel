// 额度提醒和状态栏：假时钟、虚构读数。每条规则一个用例
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mainView } from '../src/panel/views/main.js'
import { settingsView } from '../src/panel/views/settings.js'
import { pickQuota } from '../src/collect/quota.mjs'
import { alertKey, DAY, HOUR, readingsOf } from '../src/worker/limits.mjs'
import { useLang, WORDS } from '../src/shared/i18n.js'
import { createAlerts, quietHours } from '../src/worker/alerts.mjs'
import { start } from '../src/worker/index.mjs'
import { buildReport, providerName } from '../src/worker/report.mjs'

process.env.TZ = 'UTC'
const T0 = Date.parse('2026-12-24T16:40:00Z') // 周四下午
const MIN = 60_000
const WEEK = 7 * DAY
const win = (kind, used, resetsAt, more = {}) => ({ kind, name: null, part: null, pool: null, used, minutes: { session: 300, weekly: 10080, monthly: 43200 }[kind] || null, resetsAt, ...more })
const RESET = T0 + 68 * HOUR // 周日 12:40

// 一台假的 worker：时钟、存储、发出去的通知都摆在外面
function rig({ store = {}, W = WORDS.zh, fail = false } = {}) {
  const x = { t: T0, store, sent: [], fail, logs: [], last: 0 }
  const open = () => createAlerts({ get: async (k) => structuredClone(x.store[k] ?? null), set: async (k, v) => { x.store[k] = structuredClone(v) } },
    { now: () => x.t, log: (m) => x.logs.push(m), show: async (n) => { if (x.fail) throw new Error('denied'); x.sent.push(n); return { delivered: true } } })
  let a = open()
  // machines: { 设备: { 来源: [窗口…] | { at, windows } } }
  const ctx = (machines) => ({ W, nameOf: providerName, lastUse: x.last, mode: x.mode, readings: readingsOf(Object.entries(machines).map(([id, ps]) => ({ id, summary: { quota: { items: Object.entries(ps).map(([provider, v]) => ({ provider, status: 'ok', updatedAt: x.t, ...(Array.isArray(v) ? { windows: v } : { windows: v.windows, updatedAt: v.at }) })) } } })), x.excluded || {}, x.t) })
  x.see = async (machines) => { const n = x.sent.length; await a.run(ctx(machines)); return x.sent.slice(n) }
  x.set = (at, machines, last) => a.set({ at, last }, ctx(machines))
  x.setting = () => a.setting()
  x.restart = () => { a = open() }
  return x
}
const codex = (used, reset = RESET, more) => ({ codex: [win('weekly', used, reset, more)] })
// 先平平常常读到一次，免得算作第一次装上
async function used(opt, first = 40) { const x = rig(opt); assert.deepEqual(await x.see({ a: codex(first), b: codex(first) }), []); x.t += 15 * MIN; return x }

test('80% 一次、用完一次、重置一次；同步多少次、重启多少次都不重复', async () => {
  const x = await used()
  assert.deepEqual(await x.see({ a: codex(79) }), [])
  assert.deepEqual(await x.see({ a: codex(82) }), [{ title: 'Codex 只剩 18% 了', body: 'Codex 本周还剩 18%。照现在的速度，周五 15 点左右用完，周日 12:40 才重置。' }])
  for (const u of [82, 85, 99]) { x.t += 15 * MIN; x.restart(); assert.deepEqual(await x.see({ a: codex(u) }), []) }
  assert.deepEqual((await x.see({ a: codex(100) })).map((n) => n.body), ['Codex 本周的额度用完了，周日 12:40 重置。'])
  x.restart()
  assert.deepEqual(await x.see({ a: codex(100) }), [])
  x.t = RESET + 5 * MIN
  assert.deepEqual(await x.see({ a: { codex: { at: RESET - 10 * MIN, windows: [win('weekly', 100, RESET)] } } }), [], '过了重置时间但没有新读数，不猜')
  assert.deepEqual(await x.see({ a: codex(1, RESET + WEEK) }), [{ title: 'Codex 重置了', body: 'Codex 本周的额度重置了，可以接着用。' }])
  x.restart()
  assert.deepEqual(await x.see({ a: codex(2, RESET + WEEK) }), [])
  assert.equal((await x.see({ a: codex(81, RESET + WEEK) })).length, 1, '新的一期重新算')
})

test('一下子从 70% 到 100% 只说用完；没提醒过的那一期，重置了不说', async () => {
  const x = await used()
  await x.see({ a: codex(70) })
  assert.deepEqual((await x.see({ a: codex(100) })).map((n) => n.title), ['Codex 用完了'])
  const y = await used()
  await y.see({ a: codex(70) })
  y.t = RESET + HOUR
  assert.deepEqual(await y.see({ a: codex(0, RESET + WEEK) }), [])
})

test('第一次装上、第一次读到某台设备：只记下，不补发；之后用完照说', async () => {
  const x = rig()
  assert.deepEqual(await x.see({ a: { codex: [win('weekly', 85, RESET)], claude: [win('weekly', 100, RESET + DAY)] } }), [])
  assert.deepEqual(await x.see({ a: codex(90), c: { claude: [win('weekly', 95, RESET + 2 * DAY)] } }), [])
  assert.deepEqual((await x.see({ a: codex(100) })).map((n) => n.title), ['Codex 用完了'])
  // 第一次读到的是旧读数，等到新的才算第一次
  const y = rig()
  await y.see({ a: { codex: { at: T0 - 5 * HOUR, windows: [win('weekly', 85, RESET)] } } })
  assert.deepEqual(await y.see({ a: codex(86) }), [])
  // 悄悄记下的不算提醒过，重置了也不说
  y.t = RESET + HOUR
  assert.deepEqual(await y.see({ a: codex(0, RESET + WEEK) }), [])
})

test('几台设备同一个账号只说一次；重置时间差得多的是两个账号，各说各的', async () => {
  const x = await used()
  assert.equal((await x.see({ a: codex(82), b: codex(81, RESET + 3 * MIN) })).length, 1)
  assert.deepEqual(await x.see({ b: codex(88, RESET + 2 * MIN) }), [])
  // 另一台离线几天后才读到新的一期
  x.t = RESET + 5 * MIN
  assert.equal((await x.see({ a: codex(1, RESET + WEEK) })).length, 1)
  x.t += HOUR
  assert.deepEqual(await x.see({ b: codex(3, RESET + WEEK + MIN) }), [])
  const y = rig()
  await y.see({ a: codex(40), b: codex(41, RESET + 20 * MIN) })
  const two = await y.see({ a: codex(82), b: codex(83, RESET + 20 * MIN) })
  assert.deepEqual(two.map((n) => n.title), ['2 个额度到了提醒点'])
  // 新开的设备第一次读到，但这个账号别的设备上早就在看着：照常说
  const z = await used()
  assert.equal((await z.see({ a: codex(79), c: codex(82) })).length, 1)
})

test('按月统一重置的：时间一样还不够，用量也要差不多', async () => {
  const at = T0 + 7 * DAY, m = (u) => ({ copilot: [win('monthly', u, at)] })
  const x = rig()
  await x.see({ a: m(40), b: m(60) })
  assert.equal((await x.see({ a: m(82), b: m(81) }))[0].title, '2 个额度到了提醒点')
  const y = rig()
  await y.see({ a: m(40), b: m(41) })
  assert.equal((await y.see({ a: m(82), b: m(81) }))[0].title, 'Copilot 只剩 18% 了')
})

test('读数超过 2 小时不提醒；换成新读数再说', async () => {
  const x = await used()
  x.t += 4 * HOUR
  assert.deepEqual(await x.see({ a: { codex: { at: x.t - 2 * HOUR - 1, windows: [win('weekly', 90, RESET)] } } }), [])
  assert.equal((await x.see({ a: { codex: { at: x.t - HOUR, windows: [win('weekly', 90, RESET)] } } })).length, 1)
})

test('大约几点用完：推得准才说', async () => {
  const say = async (w) => { const x = await used(); return (await x.see({ a: { codex: [w] } }))[0].body }
  assert.equal(await say(win('weekly', 80, T0 + 20 * HOUR)), 'Codex 本周还剩 20%，照现在的速度够用到周五 12:40 重置。')
  assert.equal(await say(win('weekly', 81, T0 + WEEK - HOUR)), 'Codex 本周还剩 19%，12/31 15:40 重置。') // 这一期才过了不到一成
  assert.equal(await say(win('weekly', 81, null)), 'Codex 本周还剩 19%。')
  assert.equal(await say(win('bucket', 81, null, { name: 'Pro' })), 'Codex 的 Pro 还剩 19%。')
})

test('5 小时额度：到 80% 不说，用完和重置才说，顺带说本周还剩多少', async () => {
  const c = (u, reset) => ({ claude: [win('session', u, reset), win('weekly', 52, T0 + 61 * HOUR)] })
  const x = rig()
  await x.see({ a: c(10, T0 + 2 * HOUR) })
  assert.deepEqual(await x.see({ a: c(95, T0 + 2 * HOUR) }), [])
  assert.deepEqual(await x.see({ a: c(100, T0 + 2 * HOUR) }), [{ title: 'Claude 用完了', body: 'Claude 的 5 小时额度用完了，18:40 重置。本周还剩 48%。' }])
  // 重置后还没开始用，来源给不出新的重置时间
  x.t = T0 + 2 * HOUR + 5 * MIN
  assert.deepEqual((await x.see({ a: c(0, null) })).map((n) => n.body), ['Claude 的 5 小时额度重置了，可以接着用。'])
  assert.deepEqual(await x.see({ a: c(3, x.t + 5 * HOUR) }), [])
})

test('用完时顺带说哪家还剩得多；没有别家、别家也快没了就不说', async () => {
  const x = await used()
  const body = async (more) => { x.restart(); x.store = {}; const y = rig(); await y.see({ a: { ...codex(50), ...more } }); return (await y.see({ a: { ...codex(100), ...more } }))[0].body }
  assert.equal(await body({ claude: [win('weekly', 52, T0 + DAY)] }), 'Codex 本周的额度用完了，周日 12:40 重置。Claude 本周还剩 48%。')
  assert.equal(await body({ claude: [win('weekly', 95, T0 + DAY)] }), 'Codex 本周的额度用完了，周日 12:40 重置。')
})

// ---------------------------------------------------------------- 分模型的额度 ----
// 真实结构（Orca 1.4.308 起的 Antigravity）：两组各有每周和 5 小时，组里还没用过的没有重置时间；数字是编的
const agRaw = (g7, g5, c7, c5, more = {}) => {
  const b = (id, group, windowName, used, windowMinutes, resetsAt) => ({ id, name: `${group} · ${windowName.replace(' Limit Remaining', '')}`, group, windowName, usedPercent: used, windowMinutes, resetsAt, resetDescription: null })
  const buckets = [b('gemini-weekly', 'Gemini Models', 'Weekly Limit Remaining', g7, 10080, RESET), b('gemini-5h', 'Gemini Models', 'Five Hour Limit Remaining', g5, 300, T0 + 2 * HOUR),
    b('3p-weekly', 'Claude and GPT models', 'Weekly Limit Remaining', c7, 10080, c7 ? RESET - 3 * HOUR : null), b('3p-5h', 'Claude and GPT models', 'Five Hour Limit Remaining', c5, 300, c5 ? T0 + HOUR : null)]
  return pickQuota({ rateLimits: { antigravity: { provider: 'antigravity', status: 'ok', updatedAt: T0, session: { usedPercent: g5, windowMinutes: 300, resetsAt: T0 + 2 * HOUR }, weekly: { usedPercent: g7, windowMinutes: 10080, resetsAt: RESET }, buckets, ...more } } })[0].windows
}
const ag = (...u) => ({ antigravity: agRaw(...u) })
const claude2 = (weekly, fable, session = 5) => ({ claude: [win('session', session, T0 + 2 * HOUR), win('weekly', weekly, RESET), win('fableWeekly', fable, RESET, { minutes: 10080 })] })

test('分模型：名字、键各是各的，抄来的 weekly / session 不重复', () => {
  assert.deepEqual(agRaw(7, 4, 0, 0).map((w) => [alertKey(w), w.part, w.name]), [['pool:gemini:10080', 'Gemini', 'Gemini Models · Weekly'], ['pool:gemini:300', 'Gemini', 'Gemini Models · Five Hour'], ['pool:3p:10080', 'Claude/GPT', 'Claude and GPT models · Weekly'], ['pool:3p:300', 'Claude/GPT', 'Claude and GPT models · Five Hour']])
  const odd = pickQuota({ rateLimits: { x: { provider: 'antigravity', status: 'ok', buckets: [{ id: 'new-1', group: 'Other models', windowName: 'Burst', usedPercent: 1, windowMinutes: 0 }, { group: 'Other models', windowName: 'Daily', usedPercent: 1, windowMinutes: 0 }] } } })[0].windows
  assert.deepEqual(odd.map((w) => [alertKey(w), w.part]), [['pool:other-burst:0', 'Other Burst'], ['pool:other-daily:0', 'Other Daily']])
})

test('分模型：各看各的，说清楚是哪一组；用完时说另一组还剩多少', async () => {
  const run = async (first, then, W) => { const x = rig({ W }); await x.see({ a: first }); x.t += 1; return x.see({ a: then }) }
  const base = ag(7, 4, 5, 2)
  assert.deepEqual(await run(base, ag(7, 4, 85, 2)), [{ title: 'Antigravity 的 Claude/GPT 只剩 15% 了', body: 'Antigravity 的 Claude/GPT 本周还剩 15%。照现在的速度，周五 11 点左右用完，周日 09:40 才重置。' }])
  assert.deepEqual(await run(base, ag(100, 4, 5, 2)), [{ title: 'Antigravity 的 Gemini 用完了', body: 'Antigravity 的 Gemini 本周额度用完了，周日 12:40 重置。Antigravity 的 Claude/GPT 本周还剩 95%。' }])
  assert.deepEqual(await run(base, ag(7, 4, 5, 95)), [], '5 小时的到 80% 不说')
  assert.deepEqual(await run(base, ag(7, 4, 5, 100)), [{ title: 'Antigravity 的 Claude/GPT 用完了', body: 'Antigravity 的 Claude/GPT 5 小时额度用完了，17:40 重置。Antigravity 的 Gemini 本周还剩 93%。' }])
  assert.deepEqual((await run(base, ag(7, 100, 5, 100))).map((n) => n.title), ['2 个额度用完了'])
  assert.deepEqual(await run(base, ag(7, 100, 95, 2)), [{ title: '2 个额度有变化', body: 'Antigravity 的 Gemini 5 小时额度用完了，18:40 重置。Antigravity 的 Claude/GPT 本周还剩 5%，今天 22 点左右用完。' }])
  assert.deepEqual(await run(base, ag(7, 4, 5, 100), WORDS.en), [{ title: 'Antigravity Claude/GPT is used up', body: 'Antigravity Claude/GPT’s 5-hour limit is used up and resets at 17:40. Antigravity Gemini has 93% left this week.' }])
})

test('Fable：用完了说其他模型还剩多少；账号整个用完了，不说 Fable 还能用', async () => {
  const run = async (then, W) => { const x = rig({ W }); await x.see({ a: claude2(40, 30) }); return x.see({ a: then }) }
  assert.deepEqual(await run(claude2(45, 82)), [{ title: 'Claude 的 Fable 只剩 18% 了', body: 'Claude 的 Fable 本周还剩 18%。照现在的速度，周五 15 点左右用完，周日 12:40 才重置。' }])
  assert.deepEqual(await run(claude2(50, 100)), [{ title: 'Claude 的 Fable 用完了', body: 'Claude 的 Fable 本周额度用完了，周日 12:40 重置。其他模型本周还剩 50%。' }])
  assert.deepEqual(await run(claude2(50, 100), WORDS.en), [{ title: 'Claude Fable is used up', body: 'Claude Fable’s weekly limit is used up and resets Sun 12:40. Other models have 50% left this week.' }])
  assert.deepEqual(await run(claude2(100, 60)), [{ title: 'Claude 用完了', body: 'Claude 本周的额度用完了，周日 12:40 重置。' }])
  assert.equal((await run({ claude: [win('session', 100, T0 + HOUR), win('weekly', 50, RESET), win('fableWeekly', 100, RESET)] }))[0].body, 'Claude 的 5 小时额度用完了，17:40 重置。Claude 的 Fable 本周额度用完了，周日 12:40 重置。')
})

test('分模型：没用过的一组没有重置时间，开始用了、重置了都不乱说', async () => {
  const x = rig()
  await x.see({ a: ag(7, 4, 0, 0) })
  assert.deepEqual(await x.see({ a: ag(7, 4, 3, 1) }), [])
  assert.equal((await x.see({ a: ag(7, 4, 100, 1) })).length, 1)
  x.t = RESET - 2 * HOUR
  const after = ag(7, 4, 0, 0).antigravity.map((w) => (w.pool === '3p' ? w : { ...w, resetsAt: w.minutes === 300 ? x.t + HOUR : w.resetsAt }))
  assert.deepEqual(await x.see({ a: { antigravity: after } }), [{ title: 'Antigravity 的 Claude/GPT 重置了', body: 'Antigravity 的 Claude/GPT 本周额度重置了，可以接着用。' }])
  assert.deepEqual(await x.see({ a: { antigravity: after } }), [])
})

test('从认不出名字的旧记录换过来：不补发、不误报重置；认不出名字的分项不拿来提醒', async () => {
  const old = { p: 'antigravity', k: 'bucket', reset: RESET, used: 85, m: { a: T0 - HOUR }, told: { 80: T0 - HOUR } }
  const x = rig({ store: { alerts: { seen: { 'a|antigravity': 1 }, tracks: [old] } } })
  assert.deepEqual(await x.see({ a: { antigravity: [win('bucket', 99, RESET, { minutes: 10080 })] } }), [])
  assert.deepEqual(await x.see({ a: ag(85, 4, 100, 2) }), [])
  assert.ok(x.store.alerts.tracks.every((t) => t.k.startsWith('pool:')))
  assert.deepEqual(await x.see({ a: ag(86, 4, 100, 2) }), [])
  assert.deepEqual((await x.see({ a: ag(100, 4, 100, 2) })).map((n) => n.title), ['Antigravity 的 Gemini 用完了'])
})

test('第一次读到一家有好几个窗口：都只记下，不会从第二个开始就响', async () => {
  const x = rig()
  const all = (u) => ({ a: { claude: [win('session', 30, T0 + 2 * HOUR), win('weekly', u, RESET), win('fableWeekly', 92, RESET, { minutes: 10080 })] } })
  assert.deepEqual(await x.see(all(85)), [])
  assert.deepEqual((await x.see(all(100))).map((n) => n.title), ['Claude 用完了'])
})

test('旧版存下的分项没有分组信息：等新读数来了再记，不当成新的一期去提醒', async () => {
  const x = rig()
  const old = ag(85, 4, 90, 2).antigravity.map(({ part, pool, ...w }) => w)
  assert.deepEqual(await x.see({ a: { antigravity: old } }), [])
  assert.deepEqual(await x.see({ a: ag(85, 4, 90, 2) }), [], '第一次读到，只记下')
  assert.ok(x.store.alerts.tracks.every((t) => t.k.startsWith('pool:')))
  assert.deepEqual((await x.see({ a: ag(100, 4, 90, 2) })).map((n) => n.title), ['Antigravity 的 Gemini 用完了'])
})

test('几个一起到：合成一条，先用完的排前面；混在一起时用完在前', async () => {
  const x = rig()
  const see = (a, b) => x.see({ a: { claude: [win('weekly', a, T0 + 20 * HOUR)], codex: [win('weekly', b, RESET)] } })
  await see(10, 10)
  assert.deepEqual(await see(81, 82), [{ title: '2 个额度到了提醒点', body: 'Codex 本周还剩 18%，周五 15 点左右用完。Claude 本周还剩 19%，够用到重置。' }])
  const y = rig({ W: WORDS.en })
  const en = (a, b) => y.see({ a: { claude: [win('weekly', a, T0 + 20 * HOUR)], codex: [win('weekly', b, RESET)] } })
  await en(10, 10)
  assert.deepEqual(await en(100, 82), [{ title: '2 limits have changed', body: 'Claude’s weekly limit is used up and resets Fri 12:40. Codex has 18% left this week, runs out around Fri 15:00.' }])
})

test('晚上 11 点到早上 8 点：半小时内在用就照发，没在用留到 8 点，那时还成立才说', async () => {
  const x = await used()
  x.t = Date.parse('2026-12-25T02:00:00Z')
  x.last = x.t - 10 * MIN
  assert.equal((await x.see({ a: codex(82) })).length, 1)
  const y = await used()
  y.t = Date.parse('2026-12-25T02:00:00Z')
  y.last = y.t - HOUR
  assert.deepEqual(await y.see({ a: codex(82) }), [])
  y.t = Date.parse('2026-12-25T07:59:00Z')
  y.restart()
  assert.deepEqual(await y.see({ a: codex(82) }), [])
  y.t = Date.parse('2026-12-25T08:01:00Z')
  assert.equal((await y.see({ a: codex(82) })).length, 1)
  // 夜里用完、天亮前就重置了：两件事都过去了，用完不再说
  const z = rig()
  const night = Date.parse('2026-12-25T01:00:00Z')
  await z.see({ a: { claude: [win('session', 10, night + HOUR)] } })
  z.t = night
  await z.see({ a: { claude: [win('session', 100, night + HOUR)] } })
  z.t = Date.parse('2026-12-25T08:05:00Z')
  assert.deepEqual(await z.see({ a: { claude: [win('session', 0, null)] } }), [])
  assert.deepEqual([22, 23, 0, 7, 8].map((h) => quietHours(Date.UTC(2026, 11, 25, h), 0)), [false, true, true, true, false])
})

test('重置时间抖动、时钟回拨、时区变化、旧读数：都不会重说', async () => {
  const x = await used()
  await x.see({ a: codex(82) })
  for (const d of [-4 * MIN, 9 * MIN, -30 * 1000, 40 * MIN]) { x.t += MIN; assert.deepEqual(await x.see({ a: codex(83, RESET + d) }), []) }
  x.t -= 3 * HOUR // 时钟拨回去
  assert.deepEqual(await x.see({ a: codex(84) }), [])
  // 时钟一度跑到明年：记下的时间在将来，不能因此以后都不提醒
  const y = await used()
  y.t += 300 * DAY
  await y.see({ a: codex(50, y.t + 3 * DAY) })
  y.t = T0 + HOUR
  assert.equal((await y.see({ a: codex(82) })).length, 1)
  // 已经提醒过，又送来一份更早的读数
  assert.deepEqual(await y.see({ a: { codex: { at: y.t - HOUR, windows: [win('weekly', 60, RESET)] } } }), [])
  assert.deepEqual(await y.see({ a: codex(83) }), [])
  process.env.TZ = 'Asia/Shanghai'
  assert.deepEqual(await y.see({ a: codex(84) }), [])
  process.env.TZ = 'UTC'
})

test('同一台设备换了账号：不当成重置，换回来也不重说', async () => {
  const x = await used()
  await x.see({ a: codex(82) })
  assert.deepEqual(await x.see({ a: codex(10, RESET + 3 * DAY) }), [])
  assert.deepEqual(await x.see({ a: codex(83) }), [])
})

test('关机很久才回来：过去太久的重置不是新闻', async () => {
  const x = await used()
  await x.see({ a: codex(100) })
  x.t = RESET + 2 * DAY
  assert.deepEqual(await x.see({ a: codex(5, RESET + WEEK) }), [])
})

test('换档位：已经过了的不补发；关掉期间的事，再打开也不补', async () => {
  const x = await used()
  await x.set('90', { a: codex(50) })
  assert.deepEqual(await x.see({ a: codex(85) }), [])
  await x.set('80', { a: codex(85) })
  assert.deepEqual(await x.see({ a: codex(86) }), [])
  assert.equal(x.store.alertAt, '80')
  await x.set('off', { a: codex(86) })
  assert.deepEqual(await x.see({ a: codex(100) }), [])
  await x.set('100', { a: codex(100) })
  assert.deepEqual(await x.see({ a: codex(100) }), [])
  const y = await used()
  await y.set('100', { a: codex(50) })
  assert.deepEqual(await y.see({ a: codex(95) }), [])
  assert.equal((await y.see({ a: codex(100) })).length, 1)
})

test('换比例：已经过线的不补弹，读数旧的设备更新以后也不弹；用完照说，下一期照说', async () => {
  const x = await used({}, 70)
  const old = { a: { codex: { at: T0, windows: [win('weekly', 70, RESET)] } } }
  x.t += 3 * HOUR
  await x.set('60', old) // 读数是 3 小时前的
  assert.deepEqual(await x.see({ a: codex(72) }), [], '更新了也不补弹')
  await x.set('75', { a: codex(72) })
  assert.deepEqual((await x.see({ a: codex(76) })).map((n) => n.title), ['Codex 只剩 24% 了'], '调高以后真到了才说')
  await x.set('61', { a: codex(76) })
  assert.deepEqual((await x.see({ a: codex(100) })).map((n) => n.title), ['Codex 用完了'])
  x.t = RESET + HOUR
  await x.see({ a: codex(1, RESET + WEEK) })
  assert.equal((await x.see({ a: codex(62, RESET + WEEK) })).length, 1, '新的一期重新算')
  // 旧读数还没过线的，更新后过线了照说
  const y = await used({}, 40)
  y.t += 3 * HOUR
  await y.set('60', { a: { codex: { at: T0, windows: [win('weekly', 40, RESET)] } } })
  assert.equal((await y.see({ a: codex(62) })).length, 1)
})

test('换比例：不吞掉夜里攒着的「用完」；拉到 100 不把用完当成说过了', async () => {
  const x = await used({}, 40)
  x.t = Date.parse('2026-12-25T01:00:00Z')
  assert.deepEqual(await x.see({ a: codex(100) }), [], '夜里先不说')
  await x.set('55', { a: codex(100) })
  await x.set('100', { a: codex(100) })
  x.t = Date.parse('2026-12-25T08:30:00Z')
  assert.deepEqual((await x.see({ a: codex(100) })).map((n) => n.title), ['Codex 用完了'])
})

test('关了再开：回到原来的比例；关着时过线、用完的都不补，旧读数也一样', async () => {
  const x = await used({}, 40)
  await x.set('67', { a: codex(40) })
  await x.set('off', { a: codex(40) }, '67')
  assert.deepEqual(await x.setting(), { at: 'off', last: '67' })
  x.restart()
  assert.deepEqual(await x.setting(), { at: 'off', last: '67' })
  assert.deepEqual(await x.see({ a: codex(70) }), [])
  const at = x.t
  x.t += 3 * HOUR
  await x.set('67', { a: { codex: { at, windows: [win('weekly', 100, RESET)] } } })
  assert.deepEqual(await x.see({ a: codex(100) }), [])
})

test('早先存的 80 / 90 / 100 / 关 原样能用；认不出的当 80', async () => {
  for (const [at, want] of [['80', ['80', '80']], ['90', ['90', '90']], ['100', ['100', '100']], ['off', ['off', '80']], [undefined, ['80', '80']], ['7', ['80', '80']], [90, ['80', '80']]]) {
    const x = rig({ store: at === undefined ? {} : { alertAt: at } })
    assert.deepEqual(Object.values(await x.setting()), want, String(at))
  }
})

test('正换着比例时来了一轮同步：按旧的比例判，不会抢在记下之前响', async () => {
  const x = await used({}, 70)
  const p = x.see({ a: codex(71) }), q = x.set('60', { a: codex(71) }, '60')
  await null
  assert.equal((await x.setting()).at, '60', '面板马上看到新的')
  await q
  assert.deepEqual(await p, [])
  assert.deepEqual(await x.see({ a: codex(72) }), [])
})

test('比例没存上：报错，还是原来的，记号也撤回', async () => {
  const store = { alertAt: '80' }, notes = []
  let broken = false
  const a = createAlerts({ get: async (k) => structuredClone(store[k] ?? null), set: async (k, v) => { if (broken && k === 'alerts') throw new Error('disk'); store[k] = structuredClone(v) } }, { now: () => T0, show: async (n) => notes.push(n) })
  const ctx = (u) => ({ W: WORDS.zh, nameOf: providerName, lastUse: T0, readings: readingsOf([{ id: 'a', summary: { quota: { items: [{ provider: 'codex', status: 'ok', updatedAt: T0, windows: codex(u).codex }] } } }], {}, T0) })
  await a.run(ctx(70))
  broken = true
  await assert.rejects(a.set({ at: '60', last: '60' }, ctx(70)))
  assert.equal((await a.setting()).at, '80')
  assert.deepEqual(Object.keys(store.alerts.tracks[0].told), [])
})

test('通知跟着「剩余 / 已用」说', async () => {
  const say = async (mode, W) => { const x = await used({ W }); x.mode = mode; return (await x.see({ a: codex(85) }))[0] }
  const tail = '照现在的速度，周五 11 点左右用完，周日 12:40 才重置。'
  assert.deepEqual(await say('remaining', WORDS.zh), { title: 'Codex 只剩 15% 了', body: `Codex 本周还剩 15%。${tail}` })
  assert.deepEqual(await say('used', WORDS.zh), { title: 'Codex 用到 85% 了', body: `Codex 本周用到 85%。${tail}` })
  assert.deepEqual([(await say('remaining', WORDS.en)).title, (await say('used', WORDS.en)).title], ['Codex has 15% left', 'Codex is 85% used'])
  assert.match((await say('used', WORDS.en)).body, /^Codex is 85% used this week\. At this pace/)
  const x = rig()
  x.mode = 'used'
  await x.see({ a: claude2(40, 30) })
  assert.match((await x.see({ a: claude2(50, 100) }))[0].body, /其他模型本周用到 50%。$/)
  const y = await used()
  assert.equal((await y.see({ a: codex(99.7) }))[0].title, 'Codex 只剩 1% 了', '没用完就不说剩 0%')
})

test('发不出去：不算说过，下一轮再试，日志只写一次；一直没回音也不卡住', async () => {
  const x = await used()
  x.fail = true
  for (let i = 0; i < 3; i++) assert.deepEqual(await x.see({ a: codex(82) }), [])
  assert.equal(x.logs.length, 1)
  assert.deepEqual(x.store.alerts.tracks[0].told, {})
  x.fail = false
  assert.equal((await x.see({ a: codex(82) })).length, 1)
  assert.equal(x.store.alerts.tracks[0].told[80], x.t)
})

test('没计入的设备和来源不提醒', async () => {
  const x = await used()
  x.excluded = { 'm:a': true }
  assert.deepEqual(await x.see({ a: codex(82) }), [])
  x.excluded = { 'p:codex': true }
  assert.deepEqual(await x.see({ b: codex(82) }), [])
})

// ---------------------------------------------------------------- 接到 worker 和面板上 ----
const until = async (ok) => { for (let i = 0; i < 400 && !(await ok()); i++) await new Promise((r) => setTimeout(r, 5)); assert.ok(await ok(), '等超时') }
const today = () => new Date().toISOString().slice(0, 10)
const summary = (used, tok = 5e6) => ({ machine: {}, orca: { catalog: {} }, providers: { codex: { status: 'ok', orcaSessions: 1 } }, cells: [[today(), 0, 'codex', 'm', tok, 0, 0, 0, 0]], sessions: [{ p: 'codex', sid: 's', name: null, title: 'x', proj: null, model: 'm', days: {}, last: Date.now() }], bots: [],
  quota: { at: Date.now(), error: null, items: [{ provider: 'codex', status: 'ok', failure: null, updatedAt: Date.now(), windows: [win('weekly', used, Date.now() + 68 * HOUR)] }] } })

function host({ stored = {}, notify = async () => ({ delivered: true }), use = () => 40, machines = [{ id: 'local', name: 'demo-pc', kind: 'local' }], collectEnv } = {}) {
  const x = { store: { 'prices.fetched': { at: Date.now(), tables: {} }, locale: 'zh', ...stored }, handlers: {}, notes: [], bars: {}, posts: [] }
  x.worker = start({ log() {}, events: { on() {} }, commands: { register() {} }, panels: { handle: (n, fn) => { x.handlers[n] = fn }, post: (e, p) => x.posts.push([e, p]) }, host: { call: async (m, p = {}) => {
    if (m === 'notifications.show') { x.notes.push(p); return notify(p) }
    if (m === 'statusBar.update') x.bars[p.id] = p
    if (m === 'storage.get') return { value: structuredClone(x.store[p.key] ?? null) }
    if (m === 'storage.set') x.store[p.key] = structuredClone(p.value)
    return {}
  } } }, { discover: async () => machines, collectLocal: async () => summary(use()), collectEnv })
  x.get = () => x.handlers['usage.get']({ locale: 'zh' })
  x.idle = () => until(async () => { const r = await x.get(); return r.fresh && !r.syncing })
  x.refresh = async () => { await x.idle(); await x.handlers['usage.refresh'](); await x.idle() }
  return x
}

test('worker：到 80% 发一条，状态栏只有「今日」、不变色；通知卡住也不拖住面板和下一次同步', async () => {
  let used = 40
  const x = host({ use: () => used, notify: () => new Promise(() => {}) })
  await x.idle()
  used = 82
  await x.refresh()
  await until(() => x.notes.length === 1)
  assert.match(x.notes[0].title, /^Codex 只剩 18% 了$/)
  assert.deepEqual(Object.keys(x.bars), ['today'])
  assert.deepEqual([x.bars.today.text, 'tone' in x.bars.today], ['今日 5M', false])
  assert.equal(x.bars.today.tooltip, '今天 5M，约 $0.00', '只说总数，不分设备，不带额度')
  used = 83
  await x.refresh()
  assert.equal(x.notes.length, 1)
  await x.worker.stop()
})

test('worker：没有通知权限时照常采集', async () => {
  let used = 40
  const x = host({ use: () => used, notify: async () => { throw new Error('capability_denied') } })
  await x.idle()
  used = 90
  await x.refresh()
  await until(() => x.notes.length)
  assert.equal(x.bars.today.text, '今日 5M')
  assert.deepEqual(await x.handlers['alerts.test'](), { ok: false })
  await x.worker.stop()
})

test('worker：设置存得住、乱值不收；试发走同一条路；乱中不影响别的', async () => {
  const x = host({ use: () => 40 })
  await x.idle()
  assert.deepEqual({ ...(await x.get()).alerts }, { at: '80', last: '80', news: false })
  await x.handlers['alerts.set']({ at: '83', last: '83' })
  for (const at of ['1', '49', '101', '83.5', ' 83', 83, null, undefined, 'on']) assert.deepEqual(await x.handlers['alerts.set']({ at }), { ok: false }, String(at))
  assert.equal((await x.get()).alerts.at, '83')
  await x.handlers['alerts.set']({ at: 'off', last: '<b>' })
  assert.deepEqual({ ...(await x.get()).alerts }, { at: 'off', last: '83', news: false }, '关掉时留着原来的比例；last 乱写也不收')
  await x.handlers['quotaMode.set']({ mode: 'used' })
  assert.deepEqual(await x.handlers['alerts.test'](), { ok: true })
  assert.equal(x.notes[0].body, WORDS.zh.limits.test('used', 83, false).body)
  await x.worker.stop()
})

test('更新后第一次打开说一次新功能；新装的不说', async () => {
  const fresh = host()
  await fresh.idle()
  assert.equal((await fresh.get()).alerts.news, false)
  await fresh.worker.stop()
  const x = host({ stored: { machines: { local: { name: 'demo-pc', syncedAt: 1, summary: summary(40) } } } })
  await x.idle()
  assert.equal((await x.get()).alerts.news, true)
  await x.handlers['news.seen']()
  assert.equal((await x.get()).alerts.news, false)
  await x.worker.stop()
})

const S = { tab: 'quota', care: true, unit: 'tok', range: 'today', lang: 'auto', offDev: {}, offSrc: {}, kind: 'all', sortBy: 'use', sortDir: -1, sync: { machines: [] } }
test('面板：新功能说明和提醒设置', () => {
  const R = buildReport({ machines: [{ id: 'local', name: 'demo-pc', kind: 'local', status: 'ok', summary: summary(40) }], price: () => null, tz: 'UTC' })
  for (const lang of ['zh', 'en']) {
    useLang(lang)
    assert.ok(mainView(R, { ...S, alerts: { news: true } }).includes(WORDS[lang].news.body('remaining')))
    assert.ok(!mainView(R, { ...S, alerts: { news: false } }).includes('class="news"'))
    const html = settingsView(R, { ...S, alerts: { at: '90' }, alertTest: { ok: true } })
    assert.match(html, /data-act="alertOn" data-v="on" aria-pressed="true"/)
    assert.ok(html.includes(WORDS[lang].alert.say('remaining', 10)) && html.includes('min="0" max="50"'))
    assert.ok(settingsView(R, { ...S, quotaMode: 'used', alerts: { at: '90' } }).includes(WORDS[lang].alert.say('used', 90)))
    assert.match(settingsView(R, { ...S, alerts: { at: 'off', last: '65' } }), /fold main shut[^]*value="35"/, '关着也记得原来的比例')
    assert.ok(html.includes(WORDS[lang].alertSent))
    assert.ok(settingsView(R, { ...S, alertTest: { ok: false } }).includes(WORDS[lang].alertFailed))
  }
  useLang('zh')
})
