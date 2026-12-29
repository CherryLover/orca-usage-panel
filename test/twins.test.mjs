// 同一台机器的两个编号只算一遍；真的不同的机器绝不合并：同名、同用量、克隆出来的系统、跑同一个定时任务的
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { comboKeys, period, total } from '../src/panel/core/model.js'
import { cardSvg, shareData } from '../src/panel/share/card.js'
import { mainView } from '../src/panel/views/main.js'
import { deviceSettings } from '../src/panel/views/settings.js'
import { useLang } from '../src/shared/i18n.js'
import { start } from '../src/worker/index.mjs'
import { foldTwins } from '../src/worker/twins.mjs'

process.env.TZ = 'UTC'
const ago = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10)
// 一天的真实用量：每小时一格，数字都不一样；seed 不同就是不同的机器
const work = (n, seed, { hours = [9, 10, 11, 14, 15], p = 'claude', m = 'm' } = {}) => hours.map((h) => { const x = (seed * 7919 + n * 104729 + h * 1299709) % 90000; return [ago(n), h, p, m, 100 + (x % 997), 500 + (x % 8123), 100000 + x, 3000 + (x % 5003), 0] })
const span = (from, to, seed, opt) => Array.from({ length: from - to + 1 }, (_, i) => work(from - i, seed, opt)).flat()
const sess = (sid, cells) => ({ p: 'claude', sid, name: null, title: sid, proj: 'x', model: 'm', last: 1, days: { [cells[0][0]]: cells[0].slice(4) } })
const sum = (cells) => cells.reduce((s, c) => s + c.slice(4).reduce((a, b) => a + b, 0), 0)
const dev = (id, cells, more = {}) => ({ id, name: id, kind: 'remote', status: 'ok', syncedAt: 1e12, summary: { cells, projects: [], sessions: [] }, rows: { cells, projects: [] }, ...more })
const totals = (ms) => sum(ms.flatMap((m) => (m.rows ? m.rows.cells : [])))
const both = (a, b, ex) => foldTwins([dev('env:a', a), dev('env:b', b)], ex)

test('整台一样：并成一台，旧编号独有的旧记录也留着，今天多出来的取大的', () => {
  const old = [...span(60, 1, 1), ...work(0, 1, { hours: [9, 10] })]
  const fresh = [...span(20, 1, 1), ...work(0, 1, { hours: [9, 10, 11, 14] })]
  const out = foldTwins([dev('env:old', old, { status: 'error', error: 'timeout' }), dev('env:new', fresh)])
  assert.deepEqual(out.map((m) => m.twin || null), ['env:new', null], '留连得上的那个')
  assert.equal(totals(out), sum([...span(60, 1, 1), ...work(0, 1, { hours: [9, 10, 11, 14] })]))
  assert.equal(out[0].summary, null)
})

test('换过时区、小时对不上的那几天，认出是同一台以后也不会算两遍', () => {
  const shifted = span(30, 28, 1).map(([d, h, ...x]) => [d, h + 1, ...x])
  const out = both(span(60, 0, 1), [...shifted, ...span(27, 0, 1)])
  assert.equal(out[1].twin, 'env:a')
  assert.equal(totals(out), sum(span(60, 0, 1)))
})

test('留哪个编号：本机最先；正在重读时不来回换', () => {
  const c = span(9, 0, 1)
  assert.equal(foldTwins([dev('env:a', c), dev('local', c, { kind: 'local' })])[0].twin, 'local')
  const busy = foldTwins([dev('env:old', c, { status: 'syncing', syncedAt: 1e12 - 9e7 }), dev('env:new', c, { status: 'syncing' })])
  assert.equal(busy[0].twin, 'env:new')
})

test('真的不同的机器不合并', () => {
  const apart = (a, b, why) => { const out = both(a, b); assert.ok(out.every((m) => !m.twin), why); assert.equal(totals(out), sum(a) + sum(b), why) }
  apart(span(60, 0, 1), span(60, 0, 2), '同样的时间在用，数字不同')
  const swap = span(60, 0, 1).map((c) => [...c.slice(0, 4), c[4] + 1, c[5] - 1, ...c.slice(6)])
  assert.equal(sum(swap), sum(span(60, 0, 1)))
  apart(span(60, 0, 1), swap, '每一天的总量都相同，也不当成一台')
  const ping = Array.from({ length: 60 * 24 }, (_, i) => [ago(Math.floor(i / 24)), i % 24, 'claude', 'm', 3, 5 + (i % 4), 14000, 0, 0])
  apart(ping, ping.map((c) => [...c]), '两台都在跑同一个小任务：输出太少，不当证据')
  apart([...span(30, 0, 1), ...ping], [...span(30, 0, 2), ...ping], '各有各的活，外加同一个小任务')
  const once = Array.from({ length: 200 }, (_, i) => [ago(i), 8, 'claude', 'm', 40, 300 + (i % 5), 20000, 0, 0])
  apart(once, once.map((c) => [...c]), '每天一次的定时任务，一天只有一格')
  // WSL 和 Windows：同一台电脑，各有各的记录
  apart(span(30, 0, 3), span(30, 0, 3, { hours: [9, 10, 11, 14, 15], p: 'codex' }), '同一台电脑里的两套系统，来源不同')
  const names = foldTwins([dev('env:a', span(9, 0, 1), { name: 'mac' }), dev('env:b', span(9, 0, 2), { name: 'mac' })])
  assert.ok(names.every((m) => !m.twin), '同名')
})

test('克隆出来的系统：克隆以前抄来的只算一遍，之后各算各的，两台都留着', () => {
  const past = span(60, 31, 1), a = [...past, ...span(30, 0, 1)], b = [...past, ...span(30, 0, 9)]
  const A = dev('env:a', a), B = dev('env:b', b)
  A.summary.sessions = [sess('old', past), sess('mine', a)]
  B.summary.sessions = [sess('old', past), sess('theirs', b)]
  const out = foldTwins([A, B])
  assert.ok(out.every((m) => !m.twin))
  assert.equal(totals(out), sum(past) + sum(span(30, 0, 1)) + sum(span(30, 0, 9)))
  assert.deepEqual(out.map((m) => m.summary.sessions.map((s) => s.sid)), [['old', 'mine'], ['theirs']])
})

test('没计入的设备不参与；三个编号也只留一个；不改传进来的数据', () => {
  const c = span(9, 0, 1)
  const off = both(c, c, { 'm:env:a': true })
  assert.ok(off.every((m) => !m.twin) && off[1].rows.cells.length === c.length)
  const three = [dev('env:a', c), dev('env:b', c), dev('env:c', c)], copy = structuredClone(three)
  assert.deepEqual(foldTwins(three).map((m) => m.twin || null), [null, 'env:a', 'env:a'])
  assert.deepEqual(three, copy)
})

// ---------------------------------------------------------------- 真的 worker 走一遍 ----
const until = async (ok) => { for (let i = 0; i < 400 && !(await ok()); i++) await new Promise((r) => setTimeout(r, 5)); assert.ok(await ok(), '等超时') }

test('两个编号都开着：概览、7 / 30 天、来源、模型、项目、会话、分享图、状态栏、勋章累计，都只有一份', async () => {
  const cells = span(40, 0, 1), one = sum(cells), quota = { at: 1, error: null, items: [] }
  const summary = () => ({ machine: {}, orca: { catalog: {} }, providers: { claude: { status: 'ok', orcaSessions: 1 } }, cells, projects: cells.map(([d, , p, m, ...v]) => [d, p, 'x', m, ...v]), sessions: [sess('s1', cells.slice(-1))], bots: [], quota })
  const kv = { 'prices.fetched': { at: Date.now(), tables: {} }, 'prices.manual': { m: { in: 1, out: 1, cr: 1, cw5: 1, cw1h: 1 } }, remotes: { 'env:1': true, 'env:2': true }, lang: 'zh' }
  const handlers = {}
  let bar = ''
  const w = start({ log() {}, events: { on() {} }, commands: { register() {} }, panels: { handle: (n, fn) => { handlers[n] = fn }, post() {} },
    host: { call: async (m, { key, value, text } = {}) => { if (m === 'storage.keys') return { keys: Object.keys(kv) }; if (m === 'storage.get') return { value: kv[key] ?? null }; if (m === 'storage.set') kv[key] = structuredClone(value); if (m === 'statusBar.update') bar = text; return {} } } },
  { discover: async () => [{ id: 'local', name: 'demo-pc', kind: 'local' }, { id: 'env:1', name: 'mini', kind: 'remote', envId: '1' }, { id: 'env:2', name: 'mini-again', kind: 'remote', envId: '2' }], collectLocal: async () => ({ ...summary(), cells: [], projects: [], sessions: [] }), collectEnv: async () => summary() })
  await until(async () => (await handlers['usage.get']()).goods?.ready)
  const { report: R, goods } = await handlers['usage.get']()
  await w.stop()
  useLang('zh')
  const S = { view: 'main', tab: 'overview', unit: 'tok', range: 'all', offDev: {}, offSrc: {}, kind: 'all', sortBy: 'use', sortDir: -1, care: false, sync: { machines: [] } }
  const use = (range, unit = 'tok') => { const P = period(R, { ...S, range }); return total(R, comboKeys(R, S), P.from, P.to, unit) }
  const last = (n) => sum(cells.filter((c) => c[0] > ago(n)))
  assert.deepEqual([use('all'), use('30'), use('7'), use('today')], [one, last(30), last(7), last(1)])
  assert.equal(R.models.flatMap((m) => m.days).reduce((s, d) => s + d[1], 0), one)
  assert.equal(R.projects.flatMap((m) => m.days).reduce((s, d) => s + d[1], 0), one)
  assert.equal(R.sessions.length, 1)
  assert.deepEqual([R.quota.length, R.prices[0].tok], [2, one])
  assert.ok(Math.abs(goods.sum - one / 1e6) < 1e-6 && Math.abs(goods.sum - use('all', 'usd')) < 0.01, '勋章的累计和概览的全部对得上')
  assert.equal(bar, `今日 ${last(1) >= 1e6 ? `${(last(1) / 1e6).toFixed(1).replace(/\.0$/, '')}M` : `${Math.round(last(1) / 1e3)}K`}`)
  const P = period(R, S)
  assert.equal(shareData(R, comboKeys(R, S), P, '30').total, last(30))
  assert.ok(cardSvg(R, shareData(R, comboKeys(R, S), P, '7'), { cost: true, goods: true }))
  const html = mainView(R, S)
  assert.match(html, /mini-again 的记录和它一样，只算一遍/)
  assert.equal((html.match(/data-act="dev"/g) || []).length, 2, '筛选里只有两台')
  assert.match(html, /2 台设备/)
  assert.match(deviceSettings(R, S), /记录和 mini 一样，只算一遍；可以关掉这个[\s\S]*已合并/)
})
