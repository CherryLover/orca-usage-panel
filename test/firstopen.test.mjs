// 第一次打开看到什么：没选过时间段时自动挑一段有用量的；年初的日历；只有不支持的工具或什么记录都没有。数据全是虚构的
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import { READERS } from '../src/collect/readers/index.mjs'
import { period } from '../src/panel/core/model.js'
import { kindFor, newShare } from '../src/panel/share/dialog.js'
import { goodsPage, mainView } from '../src/panel/views/main.js'
import { L, useLang } from '../src/shared/i18n.js'
import { buildReport, providerName } from '../src/worker/report.mjs'

const NOW = Date.parse('2027-01-01T12:00:00Z')
const day = (n) => new Date(NOW - n * 86400000).toISOString().slice(0, 10)
const base = { view: 'main', tab: 'overview', care: true, unit: 'tok', range: null, day: null, year: null, offDev: {}, offSrc: {}, kind: 'all', sortBy: 'use', sortDir: -1, shareName: '', share: null, sync: { syncing: false, machines: [] } }
// use：{ 几天前: Token }；providers 里可以放读不了的工具
function report(use, { providers = { claude: { status: 'ok' } }, status = 'ok', excluded, ...more } = {}) {
  const cells = Object.entries(use).map(([n, t]) => [day(Number(n)), 9, 'claude', 'm', t, 0, 0, 0, 0])
  const summary = { machine: {}, orca: { catalog: {} }, providers, cells, projects: [], sessions: [], bots: [] }
  return buildReport({ machines: [{ id: 'local', name: 'demo-pc', kind: 'local', status, syncedAt: NOW, summary, ...more }], price: () => ({ in: 5, out: 25, cr: 0.5, cw5: 6, cw1h: 10, src: 'manual' }), tz: 'UTC', now: NOW, excluded })
}
const view = (R, S) => mainView(R, { ...base, ...S })
const on = (html) => html.match(/data-act="range" data-v="(\w+)" aria-pressed="true"/)?.[1]
const who = (R, S) => { const P = period(R, { ...base, ...S }); return P.who === 'span' ? P.len : P.who }

// ---------------------------------------------------------------- 时间段 ----
test('没选过：今天有就是今天，没有就近 7 天、近 30 天、全部；哪天都没有还是今天', () => {
  const cases = [[{ 0: 1e6, 3: 1e6 }, 'today'], [{ 1: 1e6 }, 7], [{ 6: 1e6 }, 7], [{ 7: 1e6 }, 30], [{ 29: 1e6 }, 30], [{ 30: 1e6 }, 'all'], [{}, 'today']]
  for (const [use, want] of cases) assert.equal(who(report(use)), want, JSON.stringify(use))
})

test('换了时间段用小字说一句；中英文都通；概览、活动、等价物、分享是同一段', () => {
  const says = { zh: ['今天还没用，先看近 7 天', '今天还没用，先看近 30 天', '今天还没用，先看全部时间'], en: ['No usage yet today, so this is the last 7 days', 'No usage yet today, so this is the last 30 days', 'No usage yet today, so this is all time'] }
  for (const lang of ['zh', 'en']) {
    useLang(lang)
    ;[[2, '7'], [12, '30'], [60, 'all']].forEach(([ago, seg], i) => {
      const R = report({ [ago]: 2e6 })
      for (const tab of ['overview', 'activity']) {
        const html = view(R, { tab })
        assert.ok(html.includes(says[lang][i]), `${lang} ${seg} ${tab}`)
        assert.equal(on(html), seg)
        assert.doesNotMatch(html, /class="rest"|undefined|NaN/)
      }
      assert.ok(goodsPage(R, base).includes(L.spanName({ who: period(R, base).who, n: Number(seg) })))
      assert.equal(kindFor(period(R, base)), { 7: '7', 30: '30', all: 'year' }[seg])
      assert.equal(period(R, base).from, period(R, { ...base, range: seg }).from)
    })
  }
  useLang('zh')
})

test('自己点了今天：照旧是今天的空页和那句关心的话，不替人跳走；点了别的也不说那行小字', () => {
  const R = report({ 2: 2e6 })
  const html = view(R, { range: 'today' })
  assert.equal(on(html), 'today')
  assert.match(html, /class="rest"[^]*今天还没有用量/)
  assert.doesNotMatch(html, /先看近/)
  assert.doesNotMatch(view(R, { range: '7' }), /先看近/)
  assert.doesNotMatch(view(report({ 0: 1e6 })), /先看/)
})

test('还没读完时不急着换，也不说今天没用；电脑没读成的说没读到，不说没用', () => {
  const R = report({ 2: 2e6 })
  assert.equal(who(R, { reading: true }), 'today')
  assert.doesNotMatch(view(R, { reading: true }), /今天还没用|先看近/)
  const bad = view(report({ 2: 2e6 }, { status: 'error' }))
  assert.match(bad, /今天的还没读到，先看近 7 天/)
  assert.doesNotMatch(bad, /今天还没用/)
})

test('点掉设备、来源不会让时间段跳来跳去；设置里不计入的不拿来挑', () => {
  const R = report({ 0: 1e6, 2: 2e6 })
  assert.equal(who(R, { offSrc: { claude: true } }), 'today')
  assert.match(view(R, { offSrc: { claude: true } }), /按现在的筛选没有用量/)
  assert.equal(who(report({ 2: 1e6 }, { excluded: { 'p:claude': true } })), 'today')
})

// ---- 面板成品：开着的时候今天来了用量 ----
async function panel(reports) {
  const html = readFileSync(new URL('../panel/index.html', import.meta.url), 'utf8')
  const click = {}, events = {}
  const node = () => { const el = { tagName: 'main', childNodes: [], style: {}, addEventListener: (e, fn) => { click[e] ||= fn }, querySelectorAll: () => [], appendChild: (n) => el.childNodes.push(n) }; Object.defineProperty(el, 'innerHTML', { get: () => el.childNodes.map((n) => n.data).join(''), set: (data) => { el.childNodes = [{ nodeType: 3, nodeName: '#text', data }] } }); return el }
  const app = node()
  const sent = []
  vm.runInNewContext(html.match(/<script>([\s\S]*)<\/script>/)[1], {
    setTimeout, clearTimeout, addEventListener() {}, document: { getElementById: () => app, createElement: node, body: node(), documentElement: {} }, navigator: { language: 'zh-CN' }, window: { scrollTo() {} },
    localStorage: { getItem: () => null, setItem() {} },
    orca: {
      shell: { openExternal: async (url) => { sent.push(url); return { opened: true } } },
      plugin: { on: (e, fn) => { events[e] = fn }, request: async (name) => (name === 'usage.get' ? { report: reports.length > 1 ? reports.shift() : reports[0], fresh: true, syncing: false, lang: 'zh', about: { plugin: '1.2.3', orca: '9.9', os: 'macOS' } } : { ok: true }) }
    }
  })
  await new Promise((r) => setTimeout(r, 10))
  return { html: () => app.innerHTML, sent, changed: () => events['usage.changed'](), press: (act, v) => click.click({ target: { closest: () => ({ tagName: 'BUTTON', dataset: { act, v } }) } }) }
}

test('面板开着时今天开始有用量：没选过就回到今天，选过的不动', async () => {
  const [before, after] = [report({ 2: 2e6 }), report({ 0: 1e6, 2: 2e6 })]
  const p = await panel([before, after])
  assert.deepEqual([on(p.html()), /先看近 7 天/.test(p.html())], ['7', true])
  await p.changed()
  assert.deepEqual([on(p.html()), /先看近/.test(p.html())], ['today', false])
  const q = await panel([before, after])
  await q.press('range', '30')
  await q.changed()
  assert.equal(on(q.html()), '30')
  const t = await panel([before, before])
  await t.press('range', 'today')
  await t.changed()
  assert.equal(on(t.html()), 'today')
  assert.match(t.html(), /class="rest"/)
})

test('分享默认给的周期和正在看的一样', async () => {
  const p = await panel([report({ 2: 2e6 })])
  await p.press('share')
  assert.match(p.html(), /data-act="shareKind" data-v="7" aria-pressed="true"/)
  assert.equal(newShare(base, '30').kind, '30')
})

// ---------------------------------------------------------------- 日历 ----
const cells = (html) => [...html.matchAll(/class="cell ([^"]*)"(?: data-act="day" data-v="([\d-]+)")?/g)]
const calendar = (R, S) => view(R, { tab: 'activity', ...S }).match(/<div class="year"[^]*?<div class="stats">[^]*?<\/section>/)[0]

const years = (html) => [...html.match(/<div class="seg"[^>]*role="group"[^]*?<\/div>/)[0].matchAll(/data-act="year" data-v="(\d*)" aria-pressed="(\w+)" class="(\w*)">([^<]+)</g)].map((m) => [m[1], m[4], m[2] === 'true' && m[3] === 'on'])
const picked = (html) => years(html).filter((y) => y[2]).map((y) => y[1]).join()

test('年初打开日历：是截止今天的最近一年，滑到最右边就是今天', () => {
  const use = Object.fromEntries(Array.from({ length: 396 }, (_, n) => [n, 1e6]))
  const R = report(use) // 从 2025-12-02 起每天都有
  for (const [lang, title, used] of [['zh', '最近一年', '365 天'], ['en', 'Past year', '365 days']]) {
    useLang(lang)
    const html = view(R, { tab: 'activity' })
    assert.deepEqual(years(html), [['', title, true], ['2027', '2027', false], ['2026', '2026', false], ['2025', '2025', false]], '从新到旧')
    assert.doesNotMatch(html, /[‹›](?! *<\/b>)/, '箭头没有了')
    const cal = calendar(R)
    assert.match(cal, /data-scroll="1"/)
    const days = cells(cal).map((m) => m[2]).filter(Boolean)
    assert.deepEqual([days.length, days[0], days.at(-1)], [365, '2026-01-02', '2027-01-01'])
    assert.ok(cal.includes(`<b class="num">${used}</b>`), '数字和画出来的一致，不把更早的 31 天算进来')
    assert.doesNotMatch(cal, /cell later|undefined|NaN/, '今天以后的不画')
  }
  useLang('zh')
})

test('切到自然年：选中的是那一年，数字跟着那一年', () => {
  const R = report({ 0: 1e6, 1: 5e6, 2: 1e6, 3: 1e6, 380: 9e6 }) // 2027 有 1 天，2026 有 3 天，2025 有 1 天
  const at = (year) => { const cal = calendar(R, { year }); return [picked(view(R, { tab: 'activity', year })), cal.match(/<b class="num">(\d+ 天)/)[1], cal.match(/最多的一天 · ([\d/]+)/)[1]] }
  assert.deepEqual([null, 2027, 2026, 2025].map(at), [['最近一年', '4 天', '12/31'], ['2027', '1 天', '01/01'], ['2026', '3 天', '12/31'], ['2025', '1 天', '12/17']])
  assert.match(calendar(R), /连续到今天/)
  assert.doesNotMatch(calendar(R, { year: 2025 }), /连续到/, '过去的年份里没有「连续到今天」')
  assert.equal(cells(calendar(R, { year: 2026 })).filter((m) => !m[1].includes('gone')).length, 365)
})

test('有哪些年份：今年总在；只有一年也列出来；中间没用过的那年不列；点掉来源不影响；看着的那年没了就回到最近一年', () => {
  const list = (use, S) => years(view(report(use), { tab: 'activity', ...S })).map((y) => y[1]).join()
  assert.equal(list({ 0: 1e6 }), '最近一年,2027')
  assert.equal(list({ 5: 1e6 }), '最近一年,2027,2026')
  assert.equal(list({ 0: 1e6, 380: 1e6 }), '最近一年,2027,2025')
  assert.equal(list({ 0: 1e6, 5: 1e6 }, { offSrc: { claude: true } }), '最近一年,2027,2026')
  assert.equal(picked(view(report({ 0: 1e6 }), { tab: 'activity', year: 2025 })), '最近一年')
})

test('点年份、点某一天、清除、来了新数据：选中的年份都还在', async () => {
  const p = await panel([report({ 0: 1e6, 40: 1e6 })])
  await p.press('tab', 'activity')
  const seen = [picked(p.html())]
  for (const [act, v] of [['year', '2027'], ['year', '2026'], ['day', day(40)], ['clearDay'], ['year', '']]) { await p.press(act, v); await p.changed(); seen.push(picked(p.html())) }
  assert.deepEqual(seen, ['最近一年', '2027', '2026', '2026', '2026', '最近一年'])
})

// ---------------------------------------------------------------- 一点用量都没有 ----
const NAMES = Object.keys(READERS).map(providerName)
const cursor = { cursor: { status: 'no-reader', last: NOW - 86400000 } }

test('支持的工具来自读取器登记处，不是另写的名单', () => {
  assert.deepEqual(report({}).supported, NAMES)
  assert.ok(NAMES.includes('Claude') && NAMES.length === Object.keys(READERS).length)
  READERS.demo = { id: 'demo' }
  try { assert.ok(report({}).supported.includes('demo')) } finally { delete READERS.demo }
})

test('只用不支持的工具：说清发现了什么、还不能统计、支持哪些，给提需求的入口；不说休息', () => {
  const says = { zh: /发现了 Cursor，还不能统计它的用量/, en: /Found Cursor\. Its usage can’t be counted yet/ }
  for (const lang of ['zh', 'en']) {
    useLang(lang)
    const R = report({}, { providers: cursor })
    for (const [tab, range] of [['overview', null], ['activity', null], ['overview', 'today'], ['overview', '30']]) {
      const html = view(R, { tab, range })
      assert.match(html, says[lang])
      assert.match(html, /data-act="wish"/)
      for (const n of NAMES) assert.ok(html.includes(n), n)
      assert.doesNotMatch(html, /class="rest"|class="year"|undefined|NaN/)
      for (const words of [L.careTitle.restToday(), L.careTitle.restSpan(), ...L.careText.restToday]) assert.ok(!html.includes(words), words)
    }
  }
  useLang('zh')
  const many = report({}, { providers: Object.fromEntries(['cursor', 'copilot', 'openclaw', 'droid', 'cline', 'kimi'].map((id, i) => [id, { status: 'no-reader', last: NOW - i }])) })
  assert.match(view(many), /发现了 Cursor、Copilot、OpenClaw、Droid 等 6 个工具，还不能统计它们的用量/)
})

test('什么都没发现：说支持哪些工具、用过以后就有数字；没有提需求的按钮，也不说休息', () => {
  for (const [lang, says] of [['zh', /还没有读到用量[^]*用过以后，这里就会有数字/], ['en', /No usage found yet[^]*the numbers show up here/]]) {
    useLang(lang)
    for (const providers of [{}, { claude: { status: 'no-data' } }]) {
      const html = view(report({}, { providers }))
      assert.match(html, says)
      assert.ok(NAMES.every((n) => html.includes(n)))
      assert.doesNotMatch(html, /data-act="wish"|class="rest"/)
    }
  }
  useLang('zh')
})

test('有历史、只是这段没用量：保留关心的话；设置里不计入的不提；没读出来的先说没读出来', () => {
  assert.match(view(report({ 40: 1e6 }, { providers: { claude: { status: 'ok' }, ...cursor } }), { range: '7' }), /class="rest"/)
  assert.doesNotMatch(view(report({}, { providers: cursor, excluded: { 'p:cursor': true } })), /发现了/)
  const lost = view(report({}, { providers: { claude: { status: 'ok', lost: { n: 2, why: 'unreadable' } } } }))
  assert.match(lost, /这次没读到用量[^]*Claude 有 2 个会话文件读不出来/)
  assert.equal(lost.split('会话文件读不出来').length, 2, '正文说过了，底部不再重复')
  assert.doesNotMatch(lost, /class="rest"|用过以后/)
  assert.match(view(report({}), { reading: true }), /正在读取用量/)
  assert.match(view(report({}, { status: 'error' })), /这次没读到用量/)
})

test('提需求：在浏览器里打开 GitHub 的新 issue，只预填工具名、版本和系统', async () => {
  const p = await panel([report({}, { providers: cursor })])
  await p.press('wish')
  const url = new URL(p.sent[0])
  assert.equal(url.origin + url.pathname, 'https://github.com/CherryLover/orca-usage-panel/issues/new')
  assert.deepEqual([...url.searchParams.keys()], ['body'])
  assert.match(url.searchParams.get('body'), /想支持的工具：Cursor[^]*Multi-Machine Usage 1\.2\.3 · Orca 9\.9 · macOS$/)
  assert.doesNotMatch(p.sent[0], /demo-pc/)
})
