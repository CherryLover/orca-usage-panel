// 等价物和勋章：拿到不收回、日期什么时候算准、两套清单各记各的、换编号不算两遍、自己加的东西要校验、存储读不出来不盖掉
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { choice, measure, tally } from '../src/panel/core/goods.js'
import { goodsNews, goodsView } from '../src/panel/views/goods.js'
import { cleanGoods, cleanItem, CNY_PER_USD, GOODS_EN, GOODS_ZH, itemsOf, LIMIT, shareShowOf } from '../src/shared/goods.js'
import { L, useLang } from '../src/shared/i18n.js'
import { judge, ledger, sumOf } from '../src/worker/badges.mjs'
import { start } from '../src/worker/index.mjs'
import { buildReport } from '../src/worker/report.mjs'

process.env.TZ = 'UTC'
const price = () => ({ in: 1, out: 0, cr: 0, cw5: 0, cw1h: 0 }) // 一百万 Token 一美元
const cell = (day, usd, { h = 9, p = 'claude', m = 'm' } = {}) => [day, h, p, m, Math.round(usd * 1e6), 0, 0, 0, 0]
const dev = (id, cells, status = 'ok') => ({ id, kind: id === 'local' ? 'local' : 'remote', status, summary: {}, rows: { cells } })
const NONE = cleanGoods()
const round = (book, today, machines, sets = NONE) => judge(book, { days: ledger(machines, price), machines, sets, today })
const D = (n) => `2026-12-${String(n).padStart(2, '0')}`

test('编号：不重复、只有小写字母数字和横线；两套清单分开', () => {
  for (const list of [GOODS_ZH, GOODS_EN]) {
    assert.equal(new Set(list.map(([key]) => key)).size, list.length)
    for (const [key] of list) assert.match(key, /^[a-z0-9-]+$/)
    for (const [key] of list) assert.ok(!key.startsWith('own-'), '这个前缀留给自己加的')
  }
  assert.deepEqual(itemsOf('zh').slice(0, 2).map((g) => g.name), ['B站大会员', '肯德基 V50'])
  assert.deepEqual(itemsOf('en').slice(2, 3).map((g) => g.name), ['Spotify Premium'])
})

test('第一次评判全是「某天前」；之后亲眼看到够了的才写准日期', () => {
  let book = round({}, D(10), [dev('local', [cell(D(1), 3), cell(D(5), 6)])])
  assert.deepEqual(book.got.zh.bili.slice(0, 2), [D(1), false])
  assert.deepEqual(book.got.zh['kfc-v50'].slice(0, 2), [D(5), false])
  assert.deepEqual([book.fresh.zh, book.at], [[], D(10)], '第一次不一件件说')
  book = round(book, D(12), [dev('local', [cell(D(1), 3), cell(D(5), 6), cell(D(11), 10)])])
  assert.deepEqual(book.got.zh.haidilao.slice(0, 2), [D(11), true])
  assert.deepEqual(book.fresh.zh, ['haidilao'])
  assert.deepEqual(book.got.en.spotify.slice(0, 2), [D(11), true])
})

test('有设备没读到、设备刚加入、价格变了补出来的：都不写准日期', () => {
  const base = round({}, D(10), [dev('local', [cell(D(1), 3)])])
  const more = [cell(D(1), 3), cell(D(11), 10)]
  assert.equal(round(base, D(11), [dev('local', more)]).got.zh['kfc-v50'][1], true)
  assert.equal(round(base, D(11), [dev('local', more), dev('env:new', [cell(D(2), 1)])]).got.zh['kfc-v50'][1], false, '刚加入')
  const two = round(base, D(10), [dev('local', [cell(D(1), 3)]), dev('env:a', [])])
  assert.equal(round(two, D(11), [dev('local', more), dev('env:a', [], 'error')]).got.zh['kfc-v50'][1], false, '有一台没读到')
  assert.equal(round(two, D(11), [dev('local', more), dev('env:a', [])]).got.zh['kfc-v50'][1], true)
  assert.equal(round(two, D(11), [dev('local', more), dev('env:a', []), { id: 'env:never', status: 'error' }]).got.zh['kfc-v50'][1], true, '从没读到过的设备不影响')
  // 模型涨价，旧的一天突然够了
  const dear = judge(base, { days: [[D(1), 30]], machines: [dev('local', [])], sets: NONE, today: D(12) })
  assert.deepEqual(dear.got.zh.haidilao.slice(0, 2), [D(1), false])
})

test('拿到就不收回：设备没了、模型降价、累计变小、商品下架', () => {
  const rich = round({}, D(10), [dev('local', [cell(D(1), 1)]), dev('env:a', [cell(D(2), 100)])])
  const keys = Object.keys(rich.got.zh)
  assert.ok(keys.includes('sh-disney'))
  const poor = round(rich, D(11), [dev('local', [cell(D(1), 1)])])
  assert.deepEqual(poor.got, rich.got)
  assert.deepEqual(poor.fresh, rich.fresh)
  useLang('zh')
  const S = { goods: { set: NONE, ready: true, sum: 1, from: D(1), got: { zh: { ...poor.got.zh, 'old-thing': [D(1), true, '下架的商品', 'no-such-art', 9] }, en: {} } } }
  const t = tally(S)
  assert.ok(t.got.some((g) => g.key === 'old-thing' && g.gone) && t.got.some((g) => g.key === 'sh-disney'))
})

test('两套清单各记各的：选择、隐藏、勋章互不影响', () => {
  const set = cleanGoods({ zh: { pin: 'su7', hide: { bili: true } }, en: { pin: 'macbook-pro', hide: {} } })
  const S = { goods: { set, ready: true, sum: 100, from: D(1), got: { zh: { ipad: [D(3), true, 'iPad', 'tablet', 3799] }, en: {} } } }
  useLang('zh')
  assert.equal(measure(1e5, S).key, 'su7')
  assert.deepEqual(tally(S).got.map((g) => g.key), ['ipad'])
  useLang('en')
  assert.equal(measure(1e5, S).key, 'macbook-pro')
  assert.deepEqual(tally(S).got, [])
  assert.equal(choice(S).hide.bili, undefined)
  useLang('zh')
})

test('选的那件没了、藏起来了，回到自动；全藏了也有得显示', () => {
  assert.equal(cleanGoods({ zh: { pin: 'su7', hide: { su7: true } } }).zh.pin, null)
  assert.equal(cleanGoods({ zh: { pin: 'gone-product' } }).zh.pin, null)
  assert.equal(cleanGoods({ zh: { pin: 'own-1', own: [] } }).zh.pin, null)
  useLang('zh')
  const hide = Object.fromEntries(GOODS_ZH.map(([key]) => [key, true]))
  const S = { goods: { set: cleanGoods({ zh: { hide } }), ready: true, sum: 5, from: D(1), got: { zh: {}, en: {} } } }
  assert.ok(measure(5, S).text)
  assert.equal(tally(S).next, undefined)
})

test('自己加的：名字、价格都校验；坏的不存；不会被自动选中；用户写的字不当成 HTML', () => {
  const bad = (x) => cleanItem({ name: 'x', price: 1, ...x }).bad
  for (const name of ['', '   ', '\u202e', '\n', null, undefined]) assert.deepEqual(bad({ name }), ['name'])
  for (const p of ['', '0', '0.001', '-5', 'abc', '1e9', '0x10', 'NaN', 'Infinity', String(LIMIT.price * 10), null]) assert.deepEqual(bad({ price: p }), ['price'], String(p))
  assert.deepEqual([cleanItem({ name: 'x', price: '1,299' }).item.price, cleanItem({ name: 'x', price: '9.999' }).item.price], [1299, 10])
  assert.equal([...cleanItem({ name: '长'.repeat(99), price: 1 }).item.name].length, LIMIT.name)
  assert.equal(cleanItem({ name: 'x', price: 1, art: '<svg>' }).item.art, 'gift')
  const own = [{ id: 'own-a', name: '<img src=x onerror=1>"\'', price: 10, unit: '<b>', art: 'coffee' }, { id: 'own-a', name: '重复', price: 1 }, { id: '"><script>', name: 'x', price: 1 }, { id: 'own-b', name: '', price: 1 }, null]
  const set = cleanGoods({ zh: { own, pin: 'own-a' } })
  assert.deepEqual(set.zh.own.map((x) => x.id), ['own-a'])
  useLang('zh')
  const S = { range: 'today', offDev: {}, offSrc: {}, goods: { set, ready: true, sum: 100, from: D(1), got: { zh: { 'own-a': [D(2), true, 'x', 'coffee', 10] }, en: {} }, fresh: { zh: ['own-a'] } } }
  const now = Date.parse(D(10) + 'T12:00:00Z')
  const R = buildReport({ machines: [{ id: 'local', kind: 'local', status: 'ok', summary: { machine: {}, orca: { catalog: {} }, providers: { claude: { status: 'ok' } }, sessions: [], cells: [cell(D(10), 50)] } }], price, tz: 'UTC', now })
  for (const html of [goodsView(R, S, '今天'), goodsView(R, { ...S, arrange: true, goodsForm: { ...own[0], tried: true } }, '今天'), goodsNews(S)]) {
    assert.doesNotMatch(html, /<img|<b><|undefined|NaN/)
    assert.match(html, /&lt;img src=x/)
  }
  assert.ok(!measure(50, S, null).custom)
  assert.equal(cleanGoods({ zh: { own: Array.from({ length: 99 }, (_, i) => ({ id: `own-${i}`, name: 'x', price: 1 })) } }).zh.own.length, LIMIT.own)
})

test('自己加的改了价格就重新算，删了就一起走；改名不影响', () => {
  const at = (p, name = '键盘') => cleanGoods({ zh: { own: [{ id: 'own-k', name, price: p, unit: '把', art: 'keyboard' }] } })
  const m = [dev('local', [cell(D(1), 100)])]
  const book = round({}, D(10), m, at(300))
  assert.deepEqual(book.got.zh['own-k'].slice(0, 2), [D(1), false])
  assert.ok(round(book, D(11), m, at(300, '新名字')).got.zh['own-k'])
  assert.equal(round(book, D(11), m, at(99999)).got.zh['own-k'], undefined)
  assert.equal(round(book, D(11), m, NONE).got.zh['own-k'], undefined)
})

test('同一台机器配对了两次：同一批记录只算一份，哪怕一边旧记录少了、最后一小时还在涨', () => {
  const full = [cell(D(1), 5, { h: 9 }), cell(D(1), 6, { h: 10 }), cell(D(1), 2, { h: 11 }), cell(D(2), 7)]
  const later = [cell(D(1), 5, { h: 9 }), cell(D(1), 6, { h: 10 }), cell(D(1), 4, { h: 11 }), cell(D(2), 7)]
  assert.equal(sumOf(ledger([dev('env:old', full), dev('env:new', later)], price)), 22)
  assert.equal(sumOf(ledger([dev('env:old', full), dev('env:new', [cell(D(2), 7)])], price)), 20)
  assert.equal(sumOf(ledger([dev('local', [cell(D(1), 5)]), dev('env:a', [cell(D(1), 6)])], price)), 11, '两台不同的机器照加')
  assert.equal(sumOf(ledger([dev('local', full), dev('env:a', [cell(D(2), 3, { p: 'codex' })])], price, { 'm:local': true })), 3)
  assert.equal(sumOf(ledger([dev('local', [...full, cell(D(2), 3, { p: 'codex' })])], price, { 'p:claude': true })), 3)
})

test('写法：不到一件写百分之几、往下取整；不到 1% 照实说；最贵的拿下后数第 2 件', () => {
  useLang('zh')
  const usd = (cny) => cny / CNY_PER_USD
  assert.equal(measure(usd(15999 * 0.9999), {}, 'macbook-pro').text, '一台 MacBook Pro 的 99%')
  assert.equal(measure(usd(15999 * 0.009), {}, 'macbook-pro').text, '还不到一台 MacBook Pro 的 1%')
  assert.equal(measure(usd(15 * 1304), {}, 'bili').text, '1,304 个月 B站大会员')
  const all = Object.fromEntries(GOODS_ZH.map(([key]) => [key, [D(1), false]]))
  const t = (sum) => tally({ goods: { set: NONE, ready: true, sum: usd(sum), from: D(1), got: { zh: all } } }).next
  assert.deepEqual([t(5988000 * 1.5).nth, Math.round(t(5988000 * 1.5).r * 100), t(5988000 * 3.2).nth], [2, 50, 4])
  assert.deepEqual([t(10).nth, t(10).r], [2, 0], '设备移除后累计变小，也不倒退')
})

test('分享的两个开关：没存过都开；只记过「关掉费用」的，等价物也不露出来', () => {
  assert.deepEqual(shareShowOf(null), { cost: true, goods: true })
  assert.deepEqual(shareShowOf({ cost: false }), { cost: false, goods: false })
  assert.deepEqual(shareShowOf({ cost: false, goods: true }), { cost: false, goods: true })
  assert.deepEqual(shareShowOf({ goods: false }), { cost: true, goods: false })
})

// ---------------------------------------------------------------- 真的 worker 走一遍 ----
const until = async (ok) => { for (let i = 0; i < 400 && !(await ok()); i++) await new Promise((r) => setTimeout(r, 5)); assert.ok(await ok(), '等超时') }
const ago = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10)
const summary = (cells) => ({ machine: {}, orca: { catalog: {} }, providers: { claude: { status: 'ok', orcaSessions: 1 } }, cells, sessions: [], bots: [] })
const PRICED = { 'prices.fetched': { at: Date.now(), tables: {} }, 'prices.manual': { m: { in: 1, out: 0, cr: 0, cw5: 0, cw1h: 0 } } }
function boot(kv, { envs = {}, local = [], refuse } = {}) {
  const handlers = {}, log = []
  const worker = start({
    log: (m) => log.push(m), events: { on() {} }, commands: { register() {} }, panels: { handle: (n, fn) => { handlers[n] = fn }, post() {} },
    host: { call: async (m, { key, value } = {}) => {
      if (m === 'storage.keys') return { keys: Object.keys(kv) }
      if (m === 'storage.get') { if (refuse === key) throw new Error('读不了'); return { value: kv[key] ?? null } }
      if (m === 'storage.delete') delete kv[key]
      if (m === 'storage.set') kv[key] = structuredClone(value)
      return {}
    } }
  }, {
    discover: async () => [{ id: 'local', name: 'demo-pc', kind: 'local' }, ...Object.keys(envs).map((id) => ({ id: `env:${id}`, name: id, kind: 'remote', envId: id }))],
    collectLocal: async () => summary(typeof local === 'function' ? local() : local),
    collectEnv: async (id) => { if (!envs[id]) throw new Error('offline'); return summary(envs[id]) }
  })
  const get = async () => (await handlers['usage.get']()).goods
  return { handlers, log, get, stop: () => worker.stop(), done: () => until(async () => (await get())?.ready) }
}

test('移除设备再重新配对、换了编号：累计不算两遍；移除期间累计变小、勋章还在', async () => {
  const kv = { ...structuredClone(PRICED), machines: {}, remotes: { 'env:a': true, 'env:b': true } }
  const mine = [cell(ago(40), 60), cell(ago(3), 50)]
  let w = boot(kv, { local: [cell(ago(5), 1)], envs: { a: mine } })
  await w.done()
  const first = await w.get()
  assert.equal(Math.round(first.sum), 111)
  assert.ok(first.got.zh['sh-disney'])
  await w.stop()
  // 移除：历史还在存储里，但不再计入
  w = boot(kv, { local: [cell(ago(5), 1)] })
  await until(async () => Math.round((await w.get())?.sum) === 1)
  assert.deepEqual((await w.get()).got, first.got)
  assert.ok(Object.keys(kv).some((k) => k.startsWith('history.env:a.')))
  await w.stop()
  // 换了编号配回来：原始记录里 40 天前那天已经被清掉
  w = boot(kv, { local: [cell(ago(5), 1)], envs: { b: mine.slice(1) } })
  await until(async () => Math.round((await w.get())?.sum) === 51)
  assert.deepEqual((await w.get()).got.zh['sh-disney'], first.got.zh['sh-disney'])
  await w.stop()
  // 两个编号同时都在（旧的已经连不上）：还是只算一份
  w = boot(kv, { local: [cell(ago(5), 1)], envs: { a: null, b: mine } })
  await until(() => kv.badges.devs.includes('env:b'))
  await until(async () => Math.round((await w.get())?.sum) === 111)
  await w.stop()
})

test('第一轮没读完不评判；历史有一个月读不出来也不评判；存着的勋章读不出来时不从头来', async () => {
  let finish
  const kv2 = { ...structuredClone(PRICED), machines: { 'env:a': { name: 'a', summary: summary([]) } }, remotes: { 'env:a': true }, 'history.env:a.2026-01': { '2026-01-02|claude': { c: [[9, 'm', 5e8, 0, 0, 0, 0]], j: [] } } }
  const hold = start({ log() {}, events: { on() {} }, commands: { register() {} }, panels: { handle() {}, post() {} }, host: { call: async (m, { key, value } = {}) => (m === 'storage.keys' ? { keys: Object.keys(kv2) } : m === 'storage.get' ? { value: kv2[key] ?? null } : m === 'storage.set' ? (kv2[key] = structuredClone(value), {}) : {}) } },
    { discover: async () => [{ id: 'local', kind: 'local' }, { id: 'env:a', kind: 'remote', envId: 'a' }], collectLocal: async () => summary([cell(ago(0), 500)]), collectEnv: () => new Promise((r) => { finish = r }) })
  await until(() => finish)
  await new Promise((r) => setTimeout(r, 30))
  assert.equal(kv2.badges, undefined)
  finish(summary([]))
  await until(() => kv2.badges)
  await hold.stop()

  const half = structuredClone(kv2)
  const broken = boot(half, { local: [cell(ago(0), 900)], envs: { a: [] }, refuse: 'history.env:a.2026-01' })
  await until(async () => (await broken.handlers['usage.get']()).fresh)
  await new Promise((r) => setTimeout(r, 30))
  assert.deepEqual(half.badges, kv2.badges)
  await broken.stop()

  const saved = structuredClone(kv2)
  const lost = boot(saved, { local: [cell(ago(0), 9e5)], envs: { a: [] }, refuse: 'badges' })
  await until(() => lost.log.some((x) => /badges unreadable/.test(x)))
  assert.equal(await lost.get(), null)
  assert.deepEqual(saved.badges, kv2.badges)
  await lost.stop()
})

test('设置读不出来时不让存，免得把自己加的东西盖掉', async () => {
  const own = [{ id: 'own-k', name: '键盘', price: 300, unit: '把', art: 'keyboard' }]
  const kv = { ...structuredClone(PRICED), goods: cleanGoods({ zh: { own, pin: 'own-k' } }) }
  const w = boot(kv, { local: [cell(ago(0), 1)], refuse: 'goods' })
  await until(() => w.log.some((x) => /goods unreadable/.test(x)))
  await assert.rejects(w.handlers['goods.set']({ set: {} }))
  assert.equal(kv.goods.zh.pin, 'own-k')
  await w.stop()
})

test('新装的不说「可以自己选了」；从旧版上来的说一次，看过就不再说；刚加的东西当场评判', async () => {
  const fresh = boot(structuredClone(PRICED), { local: [cell(ago(0), 100)] })
  await fresh.done()
  assert.equal((await fresh.get()).intro, false)
  await fresh.stop()
  const kv = { ...structuredClone(PRICED), machines: { 'env:x': { name: 'x' } }, news: 'alerts' }
  const w = boot(kv, { local: [cell(ago(0), 100)] })
  await w.done()
  assert.equal((await w.get()).intro, true)
  await w.handlers['goods.seen']()
  assert.equal((await w.get()).intro, false)
  const res = await w.handlers['goods.set']({ set: { zh: { own: [{ id: 'own-1', name: '咖啡', price: 38, unit: '杯', art: 'coffee' }], pin: 'own-1' } } })
  assert.ok(res.ok && res.got.zh['own-1'] && kv.goods.zh.pin === 'own-1')
  await w.handlers['shareShow.set']({ cost: false, goods: true })
  assert.deepEqual((await w.handlers['usage.get']()).shareShow, { cost: false, goods: true })
  await w.stop()
})
