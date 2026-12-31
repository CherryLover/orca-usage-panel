// 历史：重复采集不重算、原始记录变少不丢、旧版本数据能搬进来、写坏读坏都不盖掉完整的；顺带估一年多大
import assert from 'node:assert/strict'
import { userInfo } from 'node:os'
import { test } from 'node:test'
import { comboKeys } from '../src/panel/core/model.js'
import { mainView } from '../src/panel/views/main.js'
import { createHistory, groupsOf, mergeMonth, rowsOf } from '../src/worker/history.mjs'
import { judge } from '../src/worker/badges.mjs'
import { settingsView } from '../src/panel/views/settings.js'
import { useLang } from '../src/shared/i18n.js'
import { start } from '../src/worker/index.mjs'
import { mergeQuota } from '../src/worker/quota-history.mjs'
import { buildReport } from '../src/worker/report.mjs'
import { storage } from '../src/worker/storage.mjs'

const cell = (day, h, n, p = 'claude', m = 'm') => [day, h, p, m, n, 0, 0, 0, 0]
const proj = (day, name, n, p = 'claude', m = 'm') => [day, p, name, m, n, 0, 0, 0, 0]
const total = (rows) => rows.reduce((s, r) => s + r.slice(4).reduce((a, b) => a + b, 0), 0)

function fakeOrca(kv = new Map()) {
  const s = { kv, writes: [], refuse: null }
  s.host = { call: async (m, { key, value } = {}) => {
    if (m === 'storage.keys') return { keys: [...kv.keys()] }
    if (m === 'storage.get') { if (s.refuse === key) throw new Error('读不了'); return { value: kv.get(key) ?? null } }
    if (m === 'storage.delete') kv.delete(key)
    if (m === 'storage.set') {
      assert.ok(Buffer.byteLength(JSON.stringify(value)) <= 262144, '超过单 key 上限')
      s.writes.push(key)
      kv.set(key, structuredClone(value))
    }
    return { ok: true }
  } }
  return s
}
const DAY = '2026-12-01'

test('同一天采多少次都一样；没变化就不写', async () => {
  const o = fakeOrca()
  const h = createHistory(storage(o))
  const s = { cells: [cell(DAY, 9, 100), cell(DAY, 10, 50)], projects: [proj(DAY, 'api', 150)] }
  for (let i = 0; i < 3; i++) await h.save('local', s)
  assert.deepEqual(o.writes, ['history.local.2026-12'])
  assert.deepEqual(h.rows('local', { cells: [] }), s)
})

test('原始记录变少或整天没了：历史留着大的那份；今天变多就更新', async () => {
  const o = fakeOrca()
  const h = createHistory(storage(o))
  await h.save('local', { cells: [cell(DAY, 9, 100), cell(DAY, 10, 50), cell('2026-12-02', 9, 10)], projects: [proj(DAY, 'api', 150)] })
  await h.save('local', { cells: [cell(DAY, 9, 100), cell('2026-12-02', 9, 30)], projects: [proj(DAY, 'api', 100)] })
  await h.save('local', { cells: [] })
  const again = createHistory(storage(fakeOrca(o.kv))) // 重启以后
  await again.load()
  const r = again.rows('local', { cells: [] })
  assert.equal(total(r.cells), 180)
  assert.equal(total(r.projects), 150)
})

test('换了时区，同一批 Token 落到别的小时也不会算两遍', () => {
  const a = groupsOf({ cells: [cell(DAY, 9, 100)] })['2026-12']
  const b = groupsOf({ cells: [cell(DAY, 10, 100)] })['2026-12']
  assert.equal(total(rowsOf({ x: mergeMonth(a, b) }).cells), 100)
})

test('一家变少不影响另一家；设备之间互不影响', async () => {
  const h = createHistory(storage(fakeOrca()))
  await h.save('local', { cells: [cell(DAY, 9, 100), cell(DAY, 9, 5, 'codex')] })
  await h.save('env:a', { cells: [cell(DAY, 9, 7)] })
  await h.save('local', { cells: [cell(DAY, 9, 60), cell(DAY, 9, 9, 'codex')] })
  assert.equal(total(h.rows('local', { cells: [] }).cells), 109)
  assert.equal(total(h.rows('env:a', { cells: [] }).cells), 7)
})

test('存着的月份读不出来：不写，别拿半份盖掉它；恢复后接着合并', async () => {
  const o = fakeOrca()
  await createHistory(storage(o)).save('local', { cells: [cell(DAY, 9, 100)] })
  const h = createHistory(storage(o))
  o.refuse = 'history.local.2026-12'
  await assert.rejects(h.save('local', { cells: [cell(DAY, 9, 1)] }), /unreadable/)
  o.refuse = null
  await h.save('local', { cells: [cell(DAY, 9, 1)] })
  assert.equal(total(h.rows('local', { cells: [] }).cells), 100)
})

const until = async (ok) => { for (let i = 0; i < 400 && !(await ok()); i++) await new Promise((r) => setTimeout(r, 5)); assert.ok(await ok(), '等超时') }
const old = () => ({ machine: {}, orca: { catalog: {} }, providers: { claude: { status: 'ok', orcaSessions: 1 } }, cells: [cell(DAY, 9, 500)], sessions: [{ p: 'claude', sid: 's', proj: 'api', model: 'm', last: 1, days: { [DAY]: [500, 0, 0, 0, 0] } }], bots: [] })

function boot(o, collectLocal) {
  const handlers = {}
  const w = start({ ...o, log() {}, events: { on() {} }, commands: { register() {} }, panels: { handle: (n, fn) => { handlers[n] = fn }, post() {} } }, { discover: async () => [{ id: 'local', name: 'x', kind: 'local' }], collectLocal })
  const get = () => handlers['usage.get']()
  return { w, handlers, get, settled: async () => { const r = await get(); return r.syncedAt && !r.syncing } }
}

test('v0.2 存下的数据搬进历史：原始记录已经没了也还在，项目也认得', async () => {
  const o = fakeOrca(new Map([['machines', { local: { name: 'x', syncedAt: 1, summary: old() } }], ['prices.fetched', { at: Date.now(), tables: {} }]]))
  const fresh = { ...old(), cells: [], projects: [], sessions: [] }
  const t = boot(o, async () => fresh)
  await until(t.settled)
  await t.w.stop()
  const again = boot(o, async () => fresh)
  await until(again.settled)
  const { report: R } = await again.get()
  assert.equal(R.combos['local|claude'].tok.reduce((a, b) => a + b, 0), 500)
  assert.deepEqual(R.projects.map((p) => p.proj), ['api'])
  assert.deepEqual(o.kv.get('machines').local.summary.cells, [])
  await again.w.stop()
})

test('用不了 storage.keys 时不丢数据：数字留在摘要里，面板知道历史没存上', async () => {
  const o = fakeOrca(new Map([['prices.fetched', { at: Date.now(), tables: {} }]]))
  const call = o.host.call
  o.host.call = (m, p) => (m === 'storage.keys' ? Promise.reject(new Error('没有')) : call(m, p))
  const t = boot(o, async () => old())
  await until(t.settled)
  assert.equal(o.kv.get('machines').local.summary.cells.length, 1)
  assert.equal((await t.get()).historyError, true)
  await t.w.stop()
})

test('关怀开关和分享名字：默认开、默认是电脑用户名；改过、清空都记得住', async () => {
  const o = fakeOrca(new Map([['prices.fetched', { at: Date.now(), tables: {} }]]))
  const t = boot(o, async () => old())
  await until(t.settled)
  assert.deepEqual([(await t.get()).care, (await t.get()).shareName], [true, userInfo().username.slice(0, 24)])
  await t.handlers['care.set']({ on: false })
  await t.handlers['shareName.set']({ name: 'x'.repeat(40) })
  assert.deepEqual([(await t.get()).care, (await t.get()).shareName], [false, 'x'.repeat(24)])
  await t.handlers['shareName.set']({ name: '' })
  assert.equal((await t.get()).shareName, '')
  await t.w.stop()
})

test('报表：模型带五类 Token，项目按天', () => {
  const R = buildReport({ machines: [{ id: 'local', kind: 'local', summary: { ...old(), cells: [[DAY, 1, 'claude', 'm', 1, 2, 3, 4, 5]], projects: [[DAY, 'claude', null, 'm', 1, 2, 3, 4, 5]] } }], price: () => ({ in: 1e6, out: 0, cr: 0, cw5: 0, cw1h: 0 }), tz: 'UTC', now: Date.parse(DAY + 'T12:00:00Z') })
  assert.deepEqual(R.models[0].days, [[0, 15, 1, 1, 2, 3, 4, 5]])
  assert.deepEqual(R.projects, [{ mid: 'local', p: 'claude', proj: null, days: [[0, 15, 1]] }])
})

test('一年的体积：每天 14 小时 × 5 个模型 × 12 个项目，数字全随机（最难压），一台也不到 1.5 MB', async () => {
  const o = fakeOrca()
  const h = createHistory(storage(o))
  let seed = 7
  const n = (max) => (seed = (seed * 16807) % 2147483647) % max
  const cells = [], projects = []
  for (let d = 0; d < 365; d++) {
    const day = new Date(Date.UTC(2026, 0, 1) + d * 864e5).toISOString().slice(0, 10)
    for (let m = 0; m < 5; m++) {
      for (let hour = 9; hour < 23; hour++) cells.push([day, hour, m < 3 ? 'claude' : 'codex', `model-${m}`, n(1e5), n(1e5), n(1e8), n(1e6), n(1e6)])
      for (let j = 0; j < 12; j++) projects.push([day, m < 3 ? 'claude' : 'codex', `project-${j}`, `model-${m}`, n(1e5), n(1e5), n(1e8), n(1e6), n(1e6)])
    }
  }
  await h.save('local', { cells, projects })
  const bytes = [...o.kv.values()].reduce((s, v) => s + Buffer.byteLength(JSON.stringify(v)), 0)
  console.log(`一台设备用得很满的一年：${(bytes / 1024).toFixed(0)} KB`)
  assert.ok(bytes < 1.5 * 1024 * 1024)
})

test('额度历史：同一周期合并取最大，抖动不算新周期，5 小时窗口不记，每家最多留 12 期', () => {
  const week = 10080, W = week * 60000, T = Date.UTC(2026, 11, 24)
  const q = (used, resetsAt, at, extra = {}) => ({ items: [{ provider: 'claude', status: 'ok', updatedAt: at, windows: [{ kind: 'weekly', name: null, used, minutes: week, resetsAt }, { kind: 'session', name: null, used: 9, minutes: 300, resetsAt }], ...extra }] })
  let h = mergeQuota({}, 'local', q(40, T, T - 5000))
  h = mergeQuota(h, 'local', q(64, T + 3000, T - 4000))
  h = mergeQuota(h, 'local', q(60, T, T - 3000))
  assert.deepEqual(h.local.claude, { weekly: [[T, 64, T - 3000]] })
  h = mergeQuota(h, 'local', q(3, T + W, T + 9000))
  assert.deepEqual(h.local.claude.weekly.map((x) => x[1]), [64, 3])
  assert.deepEqual(mergeQuota(h, 'local', q(99, T + W, T + 9999, { status: 'error' })), h)
  for (let i = 2; i < 20; i++) h = mergeQuota(h, 'local', q(1, T + i * W, T + i * W - 1000))
  assert.equal(h.local.claude.weekly.length, 12)
  assert.deepEqual(Object.keys(mergeQuota(h, 'env:a', null)), ['local', 'env:a'])
})

test('报表：某个工具的原始记录全没了，存着的历史照样列出来、照样能筛选', () => {
  const summary = { machine: {}, orca: { catalog: {} }, bots: [], sessions: [], cells: [], projects: [], providers: { codex: { status: 'ok', orcaSessions: 2 } } }
  const rows = { cells: [['2026-03-01', 9, 'claude', 'm1', 10, 5, 0, 0, 0], ['2026-03-03', 9, 'claude', 'm1', 10, 5, 0, 0, 0], ['2026-03-03', 9, 'codex', 'm2', 1, 1, 0, 0, 0]], projects: [['2026-03-01', 'claude', 'demo', 'm1', 10, 5, 0, 0, 0]] }
  const make = (excluded = {}) => buildReport({ machines: [{ id: 'local', name: 'demo-pc', kind: 'local', status: 'ok', summary, rows }], price: () => null, tz: 'UTC', now: Date.parse('2026-03-05T12:00:00Z'), excluded })
  const R = make()
  const c = R.providers.find((p) => p.id === 'claude')
  assert.deepEqual([c.name, c.status, c.machines, c.models, c.included, c.orcaSessions], ['Claude', 'ok', ['local'], ['m1'], true, 0])
  assert.equal(new Date(c.last).toISOString().slice(0, 10), '2026-03-03', '更新日期是最后有用量的那天')
  const S = { tab: 'overview', care: true, range: 'all', unit: 'tok', offDev: {}, offSrc: {}, srcOpen: true, sync: { machines: [] } }
  assert.deepEqual(comboKeys(R, S).sort(), ['local|claude', 'local|codex'])
  assert.match(mainView(R, S), /data-v="claude"/)
  assert.doesNotMatch(mainView(R, S), /还没算进来/)
  const off = make({ 'p:claude': true })
  assert.equal(off.providers.find((p) => p.id === 'claude').included, false)
  assert.deepEqual(comboKeys(off, S), ['local|codex'])
})

test('已移除设备：孤儿历史保留在报表且不触发远程连接或邀请条；不影响勋章准确日期；可切换计入或彻底清除', async () => {
  useLang('zh')
  const o = fakeOrca(new Map([
    ['prices.fetched', { at: Date.now(), tables: {} }],
    ['history.env:wsl:old.2026-12', { [`${DAY}|claude`]: { c: [[9, 'm', 400, 0, 0, 0, 0]], j: [['demo-proj', 'm', 400, 0, 0, 0, 0]] } }],
    ['sessions.env:wsl:old', [{ p: 'claude', sid: 'old-s', name: 'old-sess', proj: 'demo-proj', model: 'm', last: 1, days: { [DAY]: [400, 0, 0, 0, 0] } }]]
  ]))
  const envCalls = []
  const handlers = {}
  const w = start({
    ...o, log() {}, events: { on() {} }, commands: { register() {} },
    panels: { handle: (n, fn) => { handlers[n] = fn }, post() {} }
  }, {
    discover: async () => [{ id: 'local', name: 'demo-local', kind: 'local' }],
    collectLocal: async () => old(),
    collectEnv: async (id) => { envCalls.push(id); return old() }
  })
  try {
    await until(async () => { const r = await handlers['usage.get'](); return r.fresh && !r.syncing })
    assert.deepEqual(envCalls, [], '归档设备绝不能尝试远程连接')
    let R = (await handlers['usage.get']()).report
    const arch = R.machines.find((m) => m.id === 'env:wsl:old')
    assert.ok(arch && arch.archived && !arch.included, '归档设备默认不计入，避免重配对重复统计')
    assert.doesNotMatch(mainView(R, { tab: 'overview', care: true, range: 'all', unit: 'tok', offDev: {}, offSrc: {}, sync: { machines: [] } }), /class="invite"/)
    assert.match(settingsView(R, { view: 'settings', sync: { machines: [] } }), /data-act="forgetMachine" data-v="env:wsl:old"/)

    // 归档设备不应破坏勋章 watching 判定
    const book = judge({ at: '2026-12-01', devs: ['local', 'env:wsl:old'], got: { zh: {}, en: {} }, fresh: { zh: [], en: [] } }, {
      days: [['2026-12-02', 50]],
      machines: [{ id: 'local', status: 'ok', summary: {} }, { id: 'env:wsl:old', status: 'archived', archived: true, summary: {} }],
      sets: { zh: { own: [] }, en: { own: [] } },
      today: '2026-12-02'
    })
    assert.equal(book.got.zh[Object.keys(book.got.zh)[0]][1], true)

    // 勾选开启走 archivedOn（不碰 remotes、不触发同步），开启后计入报表和会话
    await handlers['filter.set']({ key: 'm:env:wsl:old', included: true })
    assert.equal(o.kv.get('archivedOn')['env:wsl:old'], true)
    assert.equal(o.kv.get('remotes'), undefined)
    assert.deepEqual(envCalls, [])
    R = (await handlers['usage.get']()).report
    assert.equal(R.machines.find((m) => m.id === 'env:wsl:old').included, true)
    assert.equal(R.combos['env:wsl:old|claude'].tok.reduce((a, b) => a + b, 0), 400)
    assert.equal(R.sessions.some((s) => s.mid === 'env:wsl:old' && s.sid === 'old-s'), true)

    // 彻底清除后历史、会话、archivedOn 和元信息均被删除
    assert.deepEqual(await handlers['machine.forget']({ id: 'env:wsl:old' }), { ok: true })
    assert.equal(o.kv.has('history.env:wsl:old.2026-12'), false)
    assert.equal(o.kv.has('sessions.env:wsl:old'), false)
    assert.equal('env:wsl:old' in (o.kv.get('archivedOn') || {}), false)
    assert.equal('env:wsl:old' in o.kv.get('machines'), false)
    R = (await handlers['usage.get']()).report
    assert.equal(R.machines.some((m) => m.id === 'env:wsl:old'), false)
  } finally { await w.stop() }
})

test('会话拆分存储：新写入存 sessions.<id>，同时兼容读取旧版 machines[id].summary.sessions', async () => {
  const o = fakeOrca(new Map([
    ['prices.fetched', { at: Date.now(), tables: {} }],
    ['machines', { local: { name: 'demo-local', syncedAt: 1, summary: old() } }]
  ]))
  const t = boot(o, async () => old())
  await until(t.settled)
  assert.equal(o.kv.get('sessions.local').length, 1)
  assert.deepEqual(o.kv.get('machines').local.summary.sessions, [])
  await t.w.stop()

  // 模拟旧版数据：没有 sessions.local，只有 machines.local.summary.sessions
  const legacy = fakeOrca(new Map([
    ['prices.fetched', { at: Date.now(), tables: {} }],
    ['machines', { local: { name: 'demo-local', syncedAt: 1, summary: old() } }]
  ]))
  const t2 = boot(legacy, () => new Promise(() => {}))
  await until(async () => (await t2.get()).report)
  assert.equal((await t2.get()).report.sessions.length, 1)
  await t2.w.stop()
})
