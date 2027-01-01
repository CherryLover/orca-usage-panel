// 面板的说法和画法：结论、等价物、关怀、年历、额度、分享。纯函数，直接给报表看画出来什么
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { measure } from '../src/panel/core/goods.js'
import { baseline, care, fullDay, headline } from '../src/panel/core/insight.js'
import { comboKeys, period, yearWeeks } from '../src/panel/core/model.js'
import { cardSvg, shareData } from '../src/panel/share/card.js'
import { NAME_MAX, newShare, nextLine, shareText, TAG, xLeft, xLen } from '../src/panel/share/dialog.js'
import { saveImage, sendToX } from '../src/panel/share/deliver.js'
import { goodArt } from '../src/panel/share/goods.js'
import { feedbackLink } from '../src/panel/views/frame.js'
import { mainView } from '../src/panel/views/main.js'
import { settingsView } from '../src/panel/views/settings.js'
import { CNY_PER_USD, GOODS_EN, GOODS_ZH } from '../src/shared/goods.js'
import { L, useLang, WORDS } from '../src/shared/i18n.js'
import { buildReport } from '../src/worker/report.mjs'

process.env.TZ = 'UTC'
const HOUR = 3600_000
const now = Date.parse('2026-12-24T23:59:59Z') // 钟停在这一天快结束的时候；要看别的钟点就传 at
const day = (n) => new Date(now - n * 24 * HOUR).toISOString().slice(0, 10)
const PRICE = { in: 5, out: 25, cr: 0.5, cw5: 6.25, cw1h: 10, src: 'manual' }
const base = { tab: 'overview', care: true, shareName: 'alex', share: null, unit: 'tok', range: 'today', day: null, offDev: {}, offSrc: {}, kind: 'all', sortBy: 'use', sortDir: -1, sync: { syncing: false, machines: [] } }

// use：{ 几天前: Token } 或 { 几天前: [小时, Token] }；机器名、项目名、会话名都起得一眼认得出
function report(use, { quota, quotaPast, price = PRICE, at = now, syncedAt = at, tz = 'UTC' } = {}) {
  const rows = Object.entries(use).map(([n, v]) => [day(Number(n)), ...(Array.isArray(v) ? v : [12, v])])
  const summary = {
    machine: {}, orca: { catalog: {} }, providers: { claude: { status: 'ok', orcaSessions: 1 }, pi: { status: 'ok', orcaSessions: 1 } }, bots: [], quota,
    cells: rows.map(([d, h, t]) => [d, h, 'claude', 'm', t, 0, 0, 0, 0]).concat([[day(0), 12, 'pi', 'm2', 1, 0, 0, 0, 0]]),
    projects: rows.map(([d, , t]) => [d, 'claude', 'PRIVATE-PROJECT', 'm', t, 0, 0, 0, 0]),
    sessions: [{ p: 'claude', sid: 's', name: 'PRIVATE-SESSION', title: null, proj: 'PRIVATE-PROJECT', model: 'm', days: { [day(0)]: [1, 0, 0, 0, 0] }, last: now }]
  }
  return buildReport({ machines: [{ id: 'local', name: 'PRIVATE-MACHINE', kind: 'local', status: 'ok', syncedAt, summary }], price: () => price, tz, quotaPast, now: at })
}
const view = (R, S = {}) => mainView(R, { ...base, ...S })
const ask = (R, fn, S = {}) => { const s = { ...base, ...S }; return fn(R, comboKeys(R, s), period(R, s), s) }
const careOf = (R, S) => ask(R, (r, k, p, s) => care(r, s, k, p), S)
const every = (n, v) => Object.fromEntries(Array.from({ length: n }, (_, i) => [i, v]))

test('三个页签都在反馈上方保留原有说明，历史写入失败时仍有提示', () => {
  const R = report({ 0: 1e6 })
  for (const lang of ['en', 'zh']) {
    useLang(lang)
    const w = WORDS[lang]
    for (const tab of ['overview', 'activity', 'quota']) {
      const html = view(R, { tab })
      assert.ok(html.includes(w.mainFoot) && html.indexOf(w.mainFoot) < html.indexOf(feedbackLink()))
      assert.ok(!html.includes(w.historyFailed))
      assert.ok(view(R, { tab, historyError: true }).includes(w.historyFailed))
    }
  }
})

test('结论：和平时比；记录还没有那么长时不比，不说假话', () => {
  useLang('zh')
  const say = (use, S) => ask(report(use), headline, S)
  assert.equal(say({ ...every(9, 1e6), 0: 1.5e6 }), '今天比平时这个时候多 50%')
  assert.equal(say({ ...every(9, 1e6), 0: 3e6 }), '今天是平时这个时候的 3 倍')
  assert.equal(say(every(9, 1e6)), '今天和平时这个时候差不多')
  assert.equal(say({ ...every(12, 1e6), 1: 2e6 }, { range: 'day', day: day(1) }), `${day(1).slice(5).replace('-', '/')} 是平时的 2 倍`, '过去的一天按整天比')
  assert.equal(say(every(3, 1e6)), '今天一共用了 1M')
  assert.equal(ask(report(every(40, 1e6)), baseline, { range: '30' }), 0, '上一个 30 天只有 10 天记录')
})

// 每天 use(几天前) 给出 [[小时, Token]…]
const clock = (h, m = 0) => Date.parse(`${day(0)}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`)
function hourly(use, opt, days = 9) {
  const R = report({ 0: [0, 0], [days - 1]: [0, 0] }, opt)
  const c = R.combos['local|claude'], last = R.days.length - 1
  R.combos = { 'local|claude': c }
  c.heat = []
  c.tok = c.tok.map((_, i) => use(last - i).reduce((s, [h, t]) => { c.heat.push([i, h, t, t / 1e6]); return s + t }, 0))
  return R
}
const steady = [[10, 1e6], [14, 1e6], [20, 2e6]] // 一天 4M，中午之前 1M

test('今天只和平时同一时刻比：前 7 天各算到这个钟点，正在过的小时按过了几分算', () => {
  useLang('zh')
  const at = (h, m, today, opt) => ask(hourly((n) => (n ? steady : today), { at: clock(h, m), ...opt }), (R, k, P) => [baseline(R, k, P), headline(R, k, P)])
  assert.deepEqual(at(12, 0, [[10, 1e6]]), [1e6, '今天和平时这个时候差不多'], '以前会说少 75%')
  assert.deepEqual(at(12, 0, [[10, 15e5]]), [1e6, '今天比平时这个时候多 50%'])
  assert.deepEqual(at(14, 30, [[10, 12e5]]), [15e5, '今天比平时这个时候少 20%'], '14 点那个小时过了一半，只算一半')
  assert.equal(at(15, 0, [[10, 1e6]])[0], 2e6)
  assert.match(view(hourly((n) => (n ? steady : [[10, 1e6]]), { at: clock(12) })), /前 7 日到 12:00 平均 1M</)
  useLang('en')
  assert.match(view(hourly((n) => (n ? steady : [[10, 15e5]]), { at: clock(12) })), /Today is 50% above your average by this time[^]*7-day average by 12:00: 1M</)
  useLang('zh')
})

test('今天太早、平时这时还没开始用、记录不够 7 天：只说用了多少，不比', () => {
  useLang('zh')
  const say = (h, m, today, days) => ask(hourly((n) => (n ? steady : today), { at: clock(h, m) }, days), headline)
  assert.equal(say(0, 5, [[0, 5e5]]), '今天一共用了 500K', '刚过零点')
  assert.equal(say(10, 12, [[9, 3e6]]), '今天一共用了 3M', '平时到这时才 5%，比出来会是十几倍')
  assert.equal(say(12, 0, [[10, 3e6]], 7), '今天一共用了 3M', '只有 6 天可比')
  assert.equal(say(12, 0, [], 9), '今天没有用量')
  assert.doesNotMatch(view(hourly((n) => (n ? steady : [[0, 5e5]]), { at: clock(0, 5) })), /前 7 日/)
})

test('同一时刻：连不上的设备只算到它上次同步；前一天同步的，今天这边不算它', () => {
  const of = (syncedAt) => ask(hourly((n) => (n ? steady : [[10, 1e6]]), { at: clock(21), syncedAt }), baseline)
  assert.deepEqual([of(clock(21)), of(clock(12)), of(clock(12) - 24 * HOUR)], [4e6, 1e6, 0])
})

test('同一时刻按报表的时区看钟，夏令时那天也一样', () => {
  const tz = 'America/New_York'
  const R = { tz, today: '2026-03-08', generatedAt: Date.parse('2026-03-08T16:00:00Z'), days: Array.from({ length: 9 }, (_, i) => new Date(Date.UTC(2026, 1, 28 + i)).toISOString().slice(0, 10)), machines: [{ id: 'a', included: true, syncedAt: Date.parse('2026-03-08T16:00:00Z') }], providers: [] }
  R.combos = { 'a|x': { tok: R.days.map(() => 3e6), usd: [], heat: R.days.flatMap((_, i) => [[i, 11, 1e6, 0], [i, 12, 2e6, 0]]) } }
  assert.equal(baseline(R, ['a|x'], period(R, { range: 'today' })), 1e6, '那天 16:00 UTC 是当地 12:00，拨快过一小时')
})

test('关怀：用得多按整天比，免得上午就说干了不少；用得少只在晚上说，和结论一个基准', () => {
  useLang('zh')
  const note = (h, today) => careOf(hourly((n) => (n ? steady : today), { at: clock(h) }))
  assert.equal(note(12, [[10, 3e6]]), null, '是这个时候的 3 倍，但还没到平时一整天')
  assert.equal(note(16, [[10, 8e6]]).title, '今天干了不少活')
  assert.equal(note(12, [[10, 3e5]]), null)
  assert.equal(note(20, [[10, 5e5]]).title, '今天用得不多')
  assert.equal(ask(hourly((n) => (n ? steady : [[10, 1e6]]), { at: clock(12) }), fullDay), 4e6)
})

const SHELF = { zh: [CNY_PER_USD, GOODS_ZH], en: [1, GOODS_EN] }
// 每一档刚好 n 份要花多少美元（多一点点，免得换算来回差一位）
const worth = (usd, S = {}, key) => measure(usd, S, key)
const usdOf = (lang, n = 1) => SHELF[lang][1].map(([, price]) => (price * n * (1 + 1e-9)) / SHELF[lang][0])

test('等价物：中英文各一套，从便宜到贵；每档都有自己的说法和图', () => {
  assert.deepEqual([GOODS_ZH.length, GOODS_EN.length], [17, 22])
  for (const lang of ['zh', 'en']) {
    useLang(lang)
    const goods = SHELF[lang][1], prices = goods.map(([, p]) => p)
    assert.deepEqual(prices, [...prices].sort((a, b) => a - b))
    assert.deepEqual(usdOf(lang).map((u) => worth(u).key), goods.map(([key]) => key))
    for (const list of [usdOf(lang).map((u) => worth(u).text), goods.map(([, , art]) => goodArt(art))]) {
      assert.equal(new Set(list).size, goods.length)
      for (const x of list) assert.doesNotMatch(x, /undefined|NaN/)
    }
    goods.slice(1).forEach(([, p, , name], i) => assert.ok(p / prices[i] < 4, `${name} 和前一档差太远`))
  }
  useLang('zh')
})

test('等价物：中文按人民币比，英文按美元比；数字、单复数、没到第一档都读得通', () => {
  const say = (lang, usd) => { useLang(lang); return worth(usd).text }
  assert.deepEqual([1, 15 / CNY_PER_USD + 0.001, 8, 40, 39400, 9e6].map((u) => say('zh', u)), ['一个月 B站大会员的 44%', '1 个月 B站大会员', '1.1 顿肯德基 V50', '1 年山姆会员', '1.2 辆小米 SU7', '10 辆法拉利 12Cilindri'])
  assert.deepEqual([1, 1.5, 3, 30, 60, 1e4, 1e8].map((u) => say('en', u)), ['66% of a Costco hot dog', '1 Costco hot dog', '2 Costco hot dogs', '1.1 months of Netflix Premium', '1.2 Stanley Quenchers', '1 Harley Nightster', '28 Cirrus Vision Jets'])
  useLang('zh')
})

test('关怀：每条规则各说各的；没到就不说；关掉以后不出现', () => {
  useLang('zh')
  const usual = every(9, 1e6)
  assert.equal(careOf(report(usual)), null)
  assert.equal(careOf(report({ ...usual, 0: [2, 1e6] })).title, '昨晚忙到很晚')
  assert.equal(careOf(report({ ...usual, 0: 5e6 })).title, '今天干了不少活')
  assert.equal(careOf(report({ 0: 1e6, 5: 1e6 })).title, '歇了 4 天，欢迎回来')
  assert.equal(careOf(report(every(20, 1e6))).title, '已经连着用了 20 天')
  const R = report({ ...every(20, 1e6), 3: 1 })
  assert.equal(careOf(R, { range: 'day', day: day(3) }).title, '那天用得不多')
  const heavy = report({ ...usual, 0: 5e6 })
  assert.match(view(heavy), /class="care"/)
  assert.doesNotMatch(view(heavy, { care: false }), /class="care"/)
})

test('空着的那天：是真没用就说歇着，是筛选造成的就说筛选', () => {
  useLang('zh')
  const R = report({ 0: 1e6, 2: 1e6 })
  const S = { range: 'day', day: day(1) }
  for (const tab of ['overview', 'activity']) {
    const html = view(R, { ...S, tab })
    assert.match(html, /这天没有用量/)
    assert.doesNotMatch(html, /class="chart"|class="hours"/, '不画空图表')
  }
  assert.doesNotMatch(view(R, { ...S, care: false }), /viewBox="0 0 360 150"/)
  assert.match(view(R, { offDev: { local: true } }), /按现在的筛选没有用量/)
})

test('年历：平年、闰年、跨周都排对；选中一天有两处能清除', () => {
  for (const [year, days] of [[2024, 366], [2026, 365], [2028, 366]]) {
    const weeks = yearWeeks({ days: [`${year}-03-01`] }, year)
    const flat = weeks.flat()
    assert.ok(weeks.length >= 53 && weeks.length <= 54)
    assert.equal(flat.filter(Boolean).length, days)
    weeks.forEach((w) => w.forEach((c, r) => c && assert.equal((new Date(c.day + 'T00:00:00Z').getUTCDay() + 6) % 7, r)))
    assert.deepEqual(flat.filter((c) => c && c.i === 0).map((c) => c.day), [`${year}-03-01`])
  }
  const html = view(report({ 0: 1e6, 1: 1e6, 2: 1e6 }), { tab: 'activity', range: 'day', day: day(1) })
  assert.equal((html.match(/data-act="clearDay"/g) || []).length, 2)
  assert.equal((html.match(/ picked"/g) || []).length, 1)
})

// ---------------------------------------------------------------- 分享 ----
const KINDS = ['1', '7', '30', 'year']
const tail = () => `\n\n${L.share.tryIt}${L.share.link}\n${TAG}` // 引导、链接和标签也占 280 的预算
const dataOf = (R, kind, S) => ask(R, (r, k, p, s) => shareData(r, k, p, kind, s), S)
const lineOf = (R, kind, line, { cost = true, goods = cost, S } = {}) => shareText(R, dataOf(R, kind, S), { ...newShare(base, kind), cost, goods, line }).replace(tail(), '')
const allOf = (R, kind, opt) => [...new Set([0, 1, 2, 3, 4, 5].map((i) => lineOf(R, kind, i, opt)))]

test('分享文案：每个周期 6 句；中英文、最长的数字都不超过 X 的长度；费用和等价物各关各的', () => {
  assert.equal(xLen('中文ab'), 6)
  assert.equal(xLen('x https://example.com/' + 'y'.repeat(200)), 2 + 23)
  const none = { offDev: { local: true } }
  const cases = [[every(400, 9.99e12)], [{ 0: 9.99e12 }], [{ 0: 1 }], [{ ...every(40, 1e6), 1: 0, 3: 2e6 }], [every(3, 1e6), none], [{ 3: 2e6 }, { range: 'day', day: day(3) }], [{ 3: 2e6 }, { range: 'day', day: day(5) }]]
  for (const lang of ['zh', 'en']) {
    useLang(lang)
    const goods = SHELF[lang][1].flatMap(([, , , ...names]) => names)
    for (const kind of KINDS) {
      assert.equal(WORDS[lang].share.lines[kind].length, 6)
      for (const [use, S] of cases) for (const cost of [true, false]) for (const has of [true, false]) {
        const R = report(use)
        for (const text of allOf(R, kind, { cost, goods: has, S })) {
          assert.ok(xLeft(text + tail()) >= 0, `${lang} ${kind}: ${text}`)
          assert.doesNotMatch(text, /undefined|NaN|null|false|true|PRIVATE|\bAI\b/)
          assert.doesNotMatch(text, /[，。：,:]\s*[，。,.]| {2}|[，,：:]\n|^\s|\s$/, `标点残缺：${text}`)
          assert.match(text, /[。？.?]$/)
          if (!cost) assert.doesNotMatch(text, /[$¥]/)
          if (!has) { assert.doesNotMatch(text, /相当于|还不到|less than 1%/); for (const g of goods) assert.ok(!text.includes(` ${g}`), text) }
          if (!cost && !has) assert.doesNotMatch(text, /标价|list price/)
        }
      }
    }
  }
})

test('分享文案：末尾带一个标签，不 @ 任何人；改过的文字照样能换句', () => {
  for (const lang of ['zh', 'en']) {
    useLang(lang)
    const R = report(every(9, 1e6)), d = dataOf(R, '1')
    const share = { ...newShare(base, '1'), line: 0 }
    const text = shareText(R, d, share)
    assert.equal(text.match(/#\S+/g).join(), '#VibeCoding')
    assert.doesNotMatch(text, /@/)
    // 链到官网；中文直接给中文页，X 抓预览时不会自动换语言
    assert.ok(text.endsWith(`\n\n${lang === 'zh' ? '网页上试玩：' : 'Try it in your browser: '}https://cherrylover.github.io/orca-usage-panel/${lang === 'zh' ? 'zh/' : ''}\n#VibeCoding`))
    const next = nextLine(R, d, { ...share, text: text.replace(TAG, '') })
    assert.equal(next.text, null)
    assert.ok(shareText(R, d, next).endsWith(tail()) && shareText(R, d, next) !== text)
  }
  useLang('zh')
})

test('分享文案：照数据换说法，不合适的跳过', () => {
  const full = report({ ...every(400, 1e6), 1: 3e6, 2: 1e5 })
  const rested = report({ ...every(400, 1e6), 1: 3e6, 2: 0, 4: 0 })
  const cheap = report(every(400, 10))
  const flat = report(every(400, 1e6))
  const cheapOne = report({ 0: 10 })
  useLang('zh')
  const week = (n) => '日一二三四五六'[new Date(day(n) + 'T00:00:00Z').getUTCDay()]
  assert.match(lineOf(full, '7', 0), /一天没歇，周末得补上/)
  assert.match(lineOf(rested, '7', 0), /歇了 2 天，不亏/)
  assert.ok(lineOf(full, '7', 3).startsWith(`周${week(1)}最忙，周${week(2)}最闲。`))
  assert.equal(allOf(flat, '7', { S: { offSrc: { pi: true } } }).length, 5, '每天一样多，分不出最闲')
  assert.ok(lineOf(report({ ...every(9, 1e6), 0: 1, 3: 5e5 }), '7', 3).includes(`周${week(3)}最闲`), '今天还没过完，不算最闲')
  assert.match(lineOf(full, '30', 0), /30 天在干活，一天没歇/)
  assert.match(lineOf(rested, '30', 0), /28 天在干活，2 天在生活/)
  assert.ok(lineOf(full, '30', 3).startsWith(`最大的那个圆是 ${day(1).slice(5).replace('-', '/')}，`))
  assert.match(lineOf(full, '30', 3), /一个空心的都没有/)
  assert.match(lineOf(rested, '30', 3), /是空心的那几个/)
  // 等价物那两句：不提费用、不到第一档，都跳过
  for (const kind of ['1', 'year']) {
    assert.equal(allOf(full, kind).length, 6)
    assert.equal(allOf(full, kind, { cost: false }).length, 5)
  }
  assert.equal(allOf(cheapOne, '1').length, 5)
  assert.equal(allOf(cheapOne, 'year').length, 5)
  assert.match(lineOf(cheap, '1', 0), /还不到一个月 B站大会员的 1%/)
  // 选了过去的一天就写日期；一个 Token 都没用，只剩一句说得通的
  const past = { S: { range: 'day', day: day(1) } }
  for (const text of allOf(full, '1', past)) assert.doesNotMatch(text, /今天|今日/)
  for (const kind of KINDS) assert.equal(allOf(full, kind, { S: { offDev: { local: true } } }).length, 1)
  useLang('en')
  for (const text of allOf(full, '1', past)) assert.doesNotMatch(text, /today/i)
  assert.match(lineOf(rested, '30', 0), /28 at work, 2 off\./)
})

test('分享文案：随机开头；「换一句」走完一轮不重复；开关费用不会换掉别的句子', (t) => {
  useLang('zh')
  const starts = [0, 0.2, 0.4, 0.6, 0.8, 0.999].map((x) => { t.mock.method(Math, 'random', () => x); return newShare(base, '7').line })
  t.mock.restoreAll()
  assert.deepEqual(starts, [0, 1, 2, 3, 4, 5])
  const R = report({ ...every(400, 1e6), 1: 3e6, 2: 1e5 })
  for (const kind of KINDS) for (const cost of [true, false]) for (const from of starts) {
    const d = dataOf(R, kind)
    const n = allOf(R, kind, { cost }).length
    const seen = []
    let share = { ...newShare(base, kind), cost, goods: cost, line: from, text: '自己改过的' }
    for (let i = 0; i <= n; i++) { seen.push(shareText(R, d, share)); share = nextLine(R, d, share) }
    assert.equal(share.text, null)
    assert.equal(new Set(seen).size, n, `${kind} 从第 ${from} 句开始`)
    assert.equal(seen[n], seen[0], '走完一轮回到开头')
  }
  assert.equal(lineOf(R, '1', 2), lineOf(R, '1', 2, { cost: false }))
  assert.equal(lineOf(R, '1', 5), lineOf(R, '1', 5, { cost: false }))
})

test('分享图：没有机器、项目、会话名；费用能去掉；名字只在导出时写进去，并且转义', () => {
  for (const lang of ['zh', 'en']) for (const kind of ['1', '7', '30', 'year']) {
    useLang(lang)
    const R = report(every(40, 2e7))
    const d = ask(R, (r, k, p) => shareData(r, k, p, kind))
    const svg = cardSvg(R, d, { cost: true, goods: true, name: '<b>&' })
    assert.doesNotMatch(svg, /PRIVATE|undefined|NaN|dash/)
    assert.match(svg, /&lt;b&gt;&amp;/)
    assert.match(svg, /\$/)
    assert.doesNotMatch(cardSvg(R, d, { cost: false }), /\$/)
    const dialog = view(R, { share: newShare(base, kind) })
    assert.ok(dialog.includes(`maxlength="${NAME_MAX}"`) && dialog.includes('value="alex"'))
    assert.doesNotMatch(dialog.slice(dialog.indexOf('class="veil"')), /PRIVATE/)
  }
})

test('今年的分享图：记录再少，格子也不盖住上面的总数和下面的字', () => {
  // 首条记录在这一年的第几天，今天就在它之后第几天
  const card = (today, back) => {
    const at = Date.parse(today + 'T12:00:00Z')
    const d = (n) => new Date(at - n * 24 * HOUR).toISOString().slice(0, 10)
    const cells = Array.from({ length: back + 1 }, (_, n) => [d(n), 12, 'claude', 'm', 1e6, 0, 0, 0, 0])
    const summary = { machine: {}, orca: { catalog: {} }, providers: { claude: { status: 'ok' } }, bots: [], cells, projects: [], sessions: [] }
    const R = buildReport({ machines: [{ id: 'local', kind: 'local', status: 'ok', summary }], price: () => PRICE, tz: 'UTC', now: at })
    return ask(R, (r, k, p) => cardSvg(r, shareData(r, k, p, 'year'), { cost: true }))
  }
  for (const [today, back] of [['2026-12-31', 0], ['2026-12-24', 4], ['2026-05-20', 2], ['2026-05-30', 2], ['2026-09-10', 3], ['2027-01-01', 0], ['2027-01-03', 20], ['2026-12-31', 364]]) {
    const svg = card(today, back)
    const cells = [...svg.matchAll(/<path d="M([\d.-]+) ([\d.-]+)[^"]*" fill/g)].map((m) => m.slice(1).map(Number))
    const ys = cells.map((c) => c[1])
    const step = Math.min(...ys.filter((y) => y > Math.min(...ys))) - Math.min(...ys) // 一格多高
    assert.ok(ys.length > 50, `${today} 画了格子`)
    assert.ok(Math.min(...ys) > 180 && Math.max(...ys) + step < 432, `${today} 往前 ${back} 天：格子在 ${Math.min(...ys)}–${Math.max(...ys) + step}`)
  }
})

// 图上每一行字：[x, y, 字号, 内容]
const linesOn = (svg) => [...svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)" font-size="([\d.]+)"[^>]*>([^<]*)</g)].map(([, x, y, size, body]) => [+x, +y, +size, body])

test('分享图：等价物名字再长，也不超出右边；放得下的字号不变', () => {
  const em = (s) => [...s].reduce((n, c) => n + (c > '\u2e7f' ? 1 : 0.54), 0) // 600 字重在 Inter / SF 里量到的平均字宽
  for (const lang of ['zh', 'en']) for (const kind of KINDS) {
    useLang(lang)
    const R = report(every(40, 2e7)), d = dataOf(R, kind)
    const long = { goods: { set: { [lang]: { own: [{ id: 'own-1', name: lang === 'zh' ? '周末去海边住一晚的民宿加早餐和停车费呀' : 'W'.repeat(20), price: 30, unit: '次', art: 'star' }], hide: {} } } } }
    const likes = [0.004, 0.44, 1, 2.65, 12].flatMap((n) => SHELF[lang][1].map(([key, price]) => worth((price * n * (1 + 1e-9)) / SHELF[lang][0], {}, key))).concat(measure(60, long, 'own-1'), measure(0.5, long, 'own-1'))
    for (const like of likes) {
      const rows = linesOn(cardSvg(R, { ...d, usd: 99999, like }, { cost: true, goods: true })).filter(([x, y]) => x === 160 && y > 470 && y < 586)
      assert.ok(rows.length >= 2, like.text)
      for (const [x, , size, body] of rows) assert.ok(x + em(body) * size <= 512 && size >= 12, `${lang} ${kind}：${body} ${size}`)
    }
  }
  useLang('zh')
})

test('分享图：费用和等价物两个开关，四种组合都成立；都关掉时图往下铺满，不留空', () => {
  for (const lang of ['zh', 'en']) for (const kind of KINDS) {
    useLang(lang)
    const R = report(every(400, 2e6)), d = dataOf(R, kind)
    const draw = (cost, goods) => cardSvg(R, d, { cost, goods, name: 'alex' })
    const low = (svg) => Math.max(...linesOn(svg).filter(([, y]) => y < 586).map(([, y]) => y))
    assert.ok(draw(true, true).includes('$') && draw(true, true).includes(d.like.name))
    assert.ok(draw(true, false).includes('$') && !draw(true, false).includes(d.like.name))
    assert.doesNotMatch(draw(false, true), /[$¥]/)
    assert.ok(draw(false, true).includes(d.like.name))
    const bare = draw(false, false)
    assert.doesNotMatch(bare, /[$¥]|标价|list price/)
    if (kind === '7' || kind === 'year') assert.ok(low(bare) > 530 && low(bare) < 580, `${kind} ${low(bare)}`)
    for (const svg of [bare, draw(true, false), draw(false, true)]) assert.doesNotMatch(svg, /undefined|NaN/)
  }
  useLang('zh')
})

test('分享弹层：等价物关掉，「换一个」和提示一起收起；关费用开等价物时说一句；不到 1% 才提议换', () => {
  useLang('zh')
  const goods = { set: { zh: { pin: 'su7', hide: {}, own: [] } } }
  const R = report({ 0: 1e6 })
  const open = (share) => view(R, { goods, share: { ...newShare(base, '1'), ...share } })
  assert.match(open({}), /class="like-far"/)
  assert.match(open({}), /还不到一辆小米 SU7 的 1%/)
  assert.doesNotMatch(open({ goods: false }), /like-far|shareLikeOpen|能大致推出/)
  assert.match(open({ cost: false }), /从等价物能大致推出费用/)
  assert.doesNotMatch(open({}), /能大致推出/)
  const swapped = open({ like: 'haidilao' })
  assert.match(swapped, /只在这次分享里用/)
  assert.doesNotMatch(swapped, /like-far/)
  assert.match(swapped, /goods-tag on/, '概览还是固定着的那件')
  assert.deepEqual([newShare(base, '1').cost, newShare(base, '1').goods, newShare({ ...base, shareShow: { cost: false, goods: true } }, '1').cost], [true, true, false], '开关是记住的')
})

test('送出去以后说的话都是文字：没画成、没打开、取消、存好', async () => {
  for (const lang of ['zh', 'en']) {
    useLang(lang)
    const R = report({ 0: 2e7 }), S = { ...base, share: newShare(base, '1') }
    const ctx = { R, S, keys: comboKeys(R, S), P: period(R, S), request: async () => ({}), host: { shell: { openExternal: async () => ({ opened: true }) }, files: { saveAs: async () => ({ status: 'saved' }) } } }
    assert.equal((await saveImage(ctx)).text, L.share.saveFailed) // 这里没有浏览器，图画不出来
    assert.equal((await sendToX(ctx)).text, L.share.openedOnly)
    for (const k of ['saved', 'notSaved', 'saveFailed', 'copiedOnly', 'openedOnly', 'failed']) assert.equal(typeof L.share[k], 'string', k)
  }
  useLang('zh')
})

test('分享到 X：立即触发 openExternal，不等剪贴板慢返回', async () => {
  useLang('zh')
  const R = report({ 0: 2e7 }), S = { ...base, share: newShare(base, '1') }
  const order = []
  let openCalled = false
  const ctx = {
    R, S, keys: comboKeys(R, S), P: period(R, S),
    request: async () => { order.push('clip'); return { copied: true } },
    host: { shell: { openExternal: async () => { openCalled = true; order.push('open'); return { opened: true } } }, files: { saveAs: async () => ({ status: 'saved' }) } }
  }
  const p = sendToX(ctx)
  assert.equal(openCalled, true, 'openExternal 应在用户手势同步栈内触发')
  await p
  assert.equal(order[0], 'open')
})

test('分享图：没有网址；名字在右下角，清空就不留，再长也碰不到左边的插件名', () => {
  const em = (s) => [...s].reduce((n, c) => n + (c > '\u2e7f' ? 1 : c === 'W' ? 0.95 : 0.6), 0)
  for (const lang of ['zh', 'en']) for (const kind of KINDS) {
    useLang(lang)
    const R = report(every(40, 2e7)), d = dataOf(R, kind)
    const foot = (name) => [...cardSvg(R, d, { cost: true, name }).matchAll(/<text x="(\d+)" y="(\d+)" font-size="([\d.]+)"[^>]*text-anchor="(\w+)"[^>]*>([^<]*)</g)].map(([, x, y, size, anchor, body]) => ({ x: +x, y: +y, size: +size, anchor, body })).filter((l) => l.y > 586)
    assert.deepEqual(foot('').map((l) => l.body), ['Multi-Machine Usage', L.share.plugin])
    assert.doesNotMatch(cardSvg(R, d, { cost: true, name: 'alex' }), /github|https?:\/\/(?!www\.w3\.org)/)
    for (const name of ['alex', '名'.repeat(NAME_MAX), 'W'.repeat(NAME_MAX)]) {
      const own = foot(name)[2]
      assert.deepEqual([own.body, own.anchor, own.x], [name, 'end', 508])
      assert.ok(em(name) * own.size <= 270, `${name} ${own.size}`)
    }
    assert.equal(foot('alex')[2].size, 21)
  }
  useLang('zh')
})

// ---------------------------------------------------------------- 额度 ----
const win = (kind, used, minutes, left) => ({ kind, name: null, used, minutes, resetsAt: now + left * HOUR })
const claude = (x = {}) => ({ provider: 'claude', status: 'ok', failure: null, updatedAt: now, windows: [win('weekly', 40, 10080, 84)], ...x })
const quotaView = (items, more = {}) => view(report(every(9, 1e6), { quota: { at: now, error: null, items, ...more.quota }, quotaPast: more.past }), { tab: 'quota', quotaMode: more.mode })

test('额度：只给有已结束周期的来源显示往期，零用量也是有效记录', () => {
  const items = [claude(), claude({ provider: 'pi' })]
  const current = [now + 84 * HOUR, 40, now]
  const past = { local: { claude: { weekly: [current] } } }
  assert.doesNotMatch(quotaView(items, { past }), /class="past\b/)
  past.local.claude.weekly.unshift([now - 84 * HOUR, 0, now - 85 * HOUR])
  for (const mode of ['remaining', 'used']) {
    const html = quotaView(items, { past, mode })
    assert.equal((html.match(/class="past"/g) || []).length, 1)
    assert.equal((html.match(/class="prow num"/g) || []).length, 1)
    assert.match(html, /data-key="local\|claude"[\s\S]*class="prow num"[\s\S]*>0%<\/b>[\s\S]*data-key="local\|pi"/)
  }
})

test('额度：剩多少、预测、过期、太旧，各说各的', () => {
  useLang('zh')
  const half = quotaView([claude()])
  assert.match(half, /60%/)
  assert.match(half, /大约还剩 20%/)
  assert.match(quotaView([claude()], { mode: 'used' }), /大约用到 80%/)
  assert.doesNotMatch(quotaView([claude({ windows: [win('weekly', 3, 10080, 165)] })]), /大约还剩|大约用到/, '刚重置，不预测')
  assert.match(quotaView([claude({ updatedAt: now - 5 * HOUR })]), /5 小时前读到/)
  const expired = quotaView([claude({ windows: [win('weekly', 40, 10080, -1)] })])
  assert.ok(expired.includes(WORDS.zh.quota.expired(40)))
  assert.doesNotMatch(expired, /60%/, '已经重置的不能当成现在的余额')
})

test('额度：剩余只画实心条和时间线，已用额外画预测斜纹，整页一份图例', () => {
  useLang('zh')
  const items = [claude({ windows: [win('weekly', 42, 10080, 168 * .38)] }), claude({ provider: 'pi' })]
  for (const [mode, main, time, title, end, legend] of [
    ['remaining', '58.0', '38.0', '还剩', '还剩 32%', '剩余时间'],
    ['used', '42.0', '62.0', '已用', '用到 68%', '已过时间']
  ]) {
    const html = quotaView(items, { mode })
    assert.ok(html.includes(`本周${title} <b class="num" data-pct="${parseInt(main)}">${parseInt(main)}%</b>`))
    assert.ok(html.includes(`class="fill" data-key="fill" style="width:${main}%"`))
    assert.match(html, /class="seg seg-slide" data-key="quota-mode"><span class="seg-thumb" aria-hidden="true"><\/span>/)
    if (mode === 'remaining') {
      assert.match(html, /剩余额度/)
      assert.ok(html.includes('class="pace off" data-key="pace" style="left:58.0%;width:0.0%"'))
      assert.doesNotMatch(html, /预计还要用/)
    } else {
      assert.ok(html.includes('class="pace" data-key="pace" style="left:42.0%;width:25.7%"'))
      assert.match(html, /<i class="pace"><\/i>预计还要用/)
    }
    assert.ok(html.includes(`class="now" data-key="now" style="left:${time}%"`))
    assert.ok(html.includes(end) && html.includes(legend))
    assert.equal((html.match(/class="quota-legend/g) || []).length, 1)
  }
})

test('额度：两种模式都按未取整的预测分级，85% 充裕、100% 偏快，超过才预计用完', () => {
  useLang('zh')
  const show = (used, mode, hours = 84) => quotaView([claude({ windows: [win('weekly', used, 10080, hours)] })], { mode })
  for (const mode of ['remaining', 'used']) {
    // 周期刚好过半，已用量是预计用量的一半。
    for (const [projected, risk] of [[85, 'safe'], [85.1, 'fast'], [90, 'fast'], [100, 'fast'], [100.1, 'over']]) {
      const html = show(projected / 2, mode)
      assert.ok(html.includes(`data-risk="${risk}"`) && html.includes(WORDS.zh.quota.risk[risk]), `${mode} ${projected}%`)
    }
    assert.match(show(100, mode), /data-risk="exhausted"[\s\S]*已耗尽/)
    // 周期过了 20%，用 1 - 0.8 作除数会把这两项都错分到下一档。
    assert.match(show(17, mode, 168 * .8), /data-risk="safe"/)
    assert.match(show(20, mode, 168 * .8), /data-risk="fast"/)
  }
  assert.match(show(60), /data-risk="over"[\s\S]*class="fill" data-key="fill" style="width:40\.0%"[\s\S]*重置前会用完/)
  assert.match(show(60), /class="pace off" data-key="pace" style="left:40\.0%;width:0\.0%"/)
  assert.match(show(60, 'used'), /left:60.0%;width:40.0%/)
  assert.doesNotMatch(show(103), /重置前会用完|width:-|width:103/)
  assert.match(show(5, 'remaining', 167), /data-risk="safe"/)
})

test('额度：还不能预测时按已用多少分级，用了 95% 不说充裕', () => {
  useLang('zh')
  const open = (used) => ({ ...win('weekly', used, 10080, 0), resetsAt: null })
  for (const mode of ['remaining', 'used']) {
    for (const make of [(u) => win('weekly', u, 10080, 165), open]) for (const [used, risk] of [[5, 'safe'], [85, 'safe'], [86, 'fast'], [95, 'fast'], [100, 'exhausted']]) {
      const html = quotaView([claude({ windows: [make(used)] })], { mode })
      assert.ok(html.includes(`data-risk="${risk}"`) && html.includes(`class="risk">${WORDS.zh.quota.risk[risk]}<`), `${mode} ${used}%`)
      assert.doesNotMatch(html, /大约还剩|大约用到|重置前会用完/)
    }
    // 不是排第一的窗口，平时不写分级，偏快时要写
    const second = (u) => quotaView([claude({ windows: [win('weekly', 10, 10080, 84), win('session', u, 300, 4.9)] })], { mode })
    assert.match(second(95), /偏快/)
    assert.equal((second(5).match(/class="risk"/g) || []).length, 1)
  }
})

test('额度：读数超过 2 小时不预测、不分级；这一期已经用完的照说', () => {
  useLang('zh')
  const show = (w, hours, mode) => quotaView([claude({ windows: [w], updatedAt: now - hours * HOUR })], { mode })
  for (const mode of ['remaining', 'used']) {
    for (const used of [20, 60, 95]) {
      const old = show(win('weekly', used, 10080, 84), 3, mode)
      assert.match(old, /3 小时前读到/)
      assert.doesNotMatch(old, /class="risk"|class="forecast"|data-risk="(safe|fast|over)"/, `${mode} ${used}%`)
      assert.doesNotMatch(old, /class="pace" data-key="pace"/, '斜纹也是预测')
    }
    assert.match(show(win('weekly', 60, 10080, 84), 1.9, mode), /data-risk="over"/)
    assert.match(show(win('weekly', 100, 10080, 84), 3, mode), /data-risk="exhausted"[\s\S]*已耗尽/)
    assert.doesNotMatch(show({ ...win('weekly', 100, 10080, 0), resetsAt: null }, 3, mode), /已耗尽/, '不知道什么时候重置，说不准')
  }
})

test('额度：分项维持宿主顺序，标题转义，只有同名的往期才显示', () => {
  const names = ['Gemini Models · Weekly', 'Gemini Models · Five Hour', 'Claude and GPT models · Weekly', 'Claude and GPT models · Five Hour']
  const windows = names.map((name, i) => ({ ...win('bucket', 12, i % 2 ? 300 : 10080, 1), name }))
  const past = { local: { claude: { bucket: [[now - HOUR, 73, now]], [`bucket:${names[0]}`]: [[now - HOUR, 29, now]] } } }
  for (const mode of ['remaining', 'used']) {
    const html = quotaView([claude({ windows })], { past, mode })
    const indices = names.map((name) => html.indexOf('>' + name))
    assert.ok(indices.every((i, n) => i >= 0 && (!n || i > indices[n - 1])))
    assert.match(html, /当期已用[\s\S]*>29%<\//)
    assert.doesNotMatch(html, />73%<\//)
  }
  useLang('en')
  assert.match(quotaView([claude({ windows })], { mode: 'remaining' }), /left in Gemini Models · Weekly/)
  useLang('zh')
  const unsafe = quotaView([claude({ windows: [{ ...windows[0], name: '<img> · "x"' }] })])
  assert.doesNotMatch(unsafe, /<img>/)
  assert.match(unsafe, /&lt;img&gt;/)
})

test('额度：没有的归到一处并说原因，不当成 0；Pi 从来没有', () => {
  useLang('zh')
  const why = WORDS.zh.quota.why
  assert.ok(quotaView([claude()]).includes(why.absent), 'Pi')
  assert.ok(quotaView([claude({ status: 'error', failure: 'stale-token', windows: [] })]).includes(why['stale-token'] || why.error))
  assert.ok(quotaView([claude({ windows: [] })]).includes(why['no-window']))
  const failed = quotaView([], { quota: { error: 'cli-failed' } })
  assert.ok(failed.includes(why['cli-failed']))
  assert.doesNotMatch(failed, /class="gauge"|100%/)
})

test('额度：前几期只画自己记到的，没记到不编', () => {
  useLang('zh')
  assert.doesNotMatch(quotaView([claude()]), /从装上这一版起自己记录|class="past\b/)
  const at = now - 84 * HOUR
  const html = quotaView([claude()], { past: { local: { claude: { weekly: [[at, 100, at - HOUR], [now + 84 * HOUR, 40, now]] } } } })
  assert.equal((html.match(/class="prow/g) || []).length, 1, '还没结束的这一期不算')
  assert.match(html, /用满/)
})

test('筛选区未开启设备提示：区分纯 WSL、混合、纯远程三种文案，中英同步', () => {
  const make = (extras, excluded) => {
    const s = { machine: {}, orca: { catalog: {} }, providers: { claude: { status: 'ok', orcaSessions: 1 } }, bots: [], cells: [[day(0), 12, 'claude', 'm', 1e6, 0, 0, 0, 0]], projects: [], sessions: [] }
    return buildReport({
      machines: [{ id: 'local', name: '本机', kind: 'local', status: 'ok', syncedAt: now, summary: s }, ...extras],
      price: () => PRICE, tz: 'UTC', now, excluded
    })
  }
  const wsl1 = { id: 'env:wsl:ubuntu', name: 'Ubuntu', kind: 'remote', wsl: true }
  const wsl2 = { id: 'env:wsl:debian', name: 'Debian', kind: 'remote', wsl: true }
  const rem1 = { id: 'env:a', name: 'MacBook', kind: 'remote' }
  const rem2 = { id: 'env:b', name: 'Linux', kind: 'remote' }

  useLang('zh')
  assert.match(view(make([wsl1], { 'm:env:wsl:ubuntu': true })), /class="invite"[^>]*>还有 1 台 WSL 设备默认未开启，去设置里开启 ›<\/button>/)
  assert.match(view(make([wsl1, wsl2], { 'm:env:wsl:ubuntu': true, 'm:env:wsl:debian': true })), /class="invite"[^>]*>还有 2 台 WSL 设备默认未开启，去设置里开启 ›<\/button>/)
  assert.match(view(make([wsl1, rem1], { 'm:env:wsl:ubuntu': true, 'm:env:a': true })), /class="invite"[^>]*>还有 2 台远程 \/ WSL 设备默认未开启，去设置里开启 ›<\/button>/)
  assert.match(view(make([rem1, rem2], { 'm:env:a': true, 'm:env:b': true })), /class="invite"[^>]*>还有 2 台远程设备默认未开启，去设置里开启 ›<\/button>/)
  assert.doesNotMatch(view(make([wsl1], {})), /class="invite"/)

  useLang('en')
  assert.match(view(make([wsl1], { 'm:env:wsl:ubuntu': true })), /class="invite"[^>]*>1 WSL instance is off by default\. Turn it on in settings ›<\/button>/)
  assert.match(view(make([wsl1, wsl2], { 'm:env:wsl:ubuntu': true, 'm:env:wsl:debian': true })), /class="invite"[^>]*>2 WSL instances are off by default\. Turn them on in settings ›<\/button>/)
  assert.match(view(make([wsl1, rem1], { 'm:env:wsl:ubuntu': true, 'm:env:a': true })), /class="invite"[^>]*>2 remote \/ WSL machines are off by default\. Turn them on in settings ›<\/button>/)
  assert.match(view(make([rem1], { 'm:env:a': true })), /class="invite"[^>]*>1 remote machine is off by default\. Turn it on in settings ›<\/button>/)
  assert.match(view(make([rem1, rem2], { 'm:env:a': true, 'm:env:b': true })), /class="invite"[^>]*>2 remote machines are off by default\. Turn them on in settings ›<\/button>/)
  useLang('zh')
})

test('额度：预付账户余额正常出卡、不落入无额度列表，并在充值与赠送同时存在时展示拆分', () => {
  const ds = { provider: 'deepseek', status: 'ok', failure: null, updatedAt: now, windows: [], balance: [{ currency: 'CNY', total: 120.5, toppedUp: 100, granted: 20.5 }] }
  const R = report(every(9, 1e6), { quota: { at: now, error: null, items: [ds] } })
  R.combos['local|deepseek'] = { tok: R.days.map(() => 1e5), usd: R.days.map(() => 0.5), heat: [] }
  R.providers.push({ id: 'deepseek', name: 'DeepSeek', machines: ['local'], orcaSessions: 1, last: now, status: 'ok', models: ['deepseek-flash'], included: true })
  useLang('zh')
  const zhHtml = view(R, { tab: 'quota' })
  assert.match(zhHtml, /data-key="local\|deepseek"[\s\S]*账户余额[\s\S]*¥120\.50[\s\S]*充值 ¥100\.00 · 赠送 ¥20\.50/)
  assert.doesNotMatch(zhHtml, /data-key="none"[\s\S]*local\|deepseek/)
  useLang('en')
  const enHtml = view(R, { tab: 'quota' })
  assert.match(enHtml, /Prepaid balance[\s\S]*¥120\.50[\s\S]*Top-up ¥100\.00 · Granted ¥20\.50/)
  useLang('zh')
})

test('归档设备：所选范围内无数据时自动隐藏，有数据时自动显示并标注仅历史，不影响今日基准与设置页', () => {
  const days = Array.from({ length: 9 }, (_, i) => day(8 - i))
  const localCells = days.map((d) => [d, 12, 'claude', 'm', 1e6, 0, 0, 0, 0])
  const oldCells = [[day(3), 12, 'claude', 'm', 2e6, 0, 0, 0, 0]]
  const R = buildReport({
    machines: [
      { id: 'local', name: 'desktop', kind: 'local', status: 'ok', syncedAt: now, summary: { machine: {}, orca: { catalog: {} }, providers: { claude: { status: 'ok', orcaSessions: 1 } }, bots: [], cells: localCells, projects: [], sessions: [] } },
      { id: 'env:wsl:old', name: 'OldWSL', kind: 'archived', archived: true, wsl: true, status: 'archived', syncedAt: null, summary: { machine: {}, orca: { catalog: {} }, providers: {}, bots: [], cells: oldCells, projects: [], sessions: [] } }
    ],
    price: () => PRICE, tz: 'UTC', now, excluded: {}
  })
  // 归档设备 syncedAt 为空时，totalByNow 不应把历史日期拉高今日 7 日基准
  const todayBase = ask(R, baseline, { range: 'today' })
  assert.equal(todayBase, 1e6)

  for (const [lang, oneDev, twoDevs] of [['zh', '1 台设备', '2 台设备'], ['en', '1 machine', '2 machines']]) {
    useLang(lang)
    // 今天无数据：筛选 chip、概览行均隐藏，顶栏仅计 1 台，但设置页仍可见
    const htmlToday = view(R, { range: 'today' })
    assert.doesNotMatch(htmlToday, /data-v="env:wsl:old"/)
    assert.doesNotMatch(htmlToday, /data-key="env:wsl:old"/)
    assert.ok(htmlToday.includes(oneDev), `${lang} today header`)
    assert.match(settingsView(R, { view: 'settings', sync: { machines: [] } }), /data-act="forgetMachine" data-v="env:wsl:old"/)

    // 7 天 / 全部 / 选中那天：有数据自动出现，标注已移除仅历史，顶栏计 2 台
    for (const rangeOpt of [{ range: '7' }, { range: 'all' }, { range: 'day', day: day(3) }]) {
      const html = view(R, rangeOpt)
      assert.match(html, /data-act="dev" data-v="env:wsl:old"/)
      assert.match(html, new RegExp(`data-key="env:wsl:old"[\\s\\S]*${WORDS[lang].archived}`))
      assert.ok(html.includes(twoDevs), `${lang} ${rangeOpt.range} header`)
    }

    // 额度页不计归档设备
    assert.ok(view(R, { tab: 'quota', range: '7' }).includes(oneDev))
  }

  useLang('zh')
  // 在有数据的范围内手动剔除后，chip 仍保留划线状态便于点回
  const toggledOff = view(R, { range: '7', offDev: { 'env:wsl:old': true } })
  assert.match(toggledOff, /class="chip off" data-act="dev" data-v="env:wsl:old"/)

  // 切回无数据的今天（即使 offDev 仍记着它），本机为 0 时仍应提示休息而非误报筛选
  const zeroToday = buildReport({
    machines: [
      { id: 'local', name: 'desktop', kind: 'local', status: 'ok', syncedAt: now, summary: { machine: {}, orca: { catalog: {} }, providers: { claude: { status: 'ok', orcaSessions: 1 } }, bots: [], cells: [], projects: [], sessions: [] } },
      { id: 'env:wsl:old', name: 'OldWSL', kind: 'archived', archived: true, wsl: true, status: 'archived', syncedAt: null, summary: { machine: {}, orca: { catalog: {} }, providers: {}, bots: [], cells: oldCells, projects: [], sessions: [] } }
    ],
    price: () => PRICE, tz: 'UTC', now, excluded: {}
  })
  assert.match(view(zeroToday, { range: 'today', offDev: { 'env:wsl:old': true } }), /class="rest"/)
})
