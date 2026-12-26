// 面板成品测试：运行构建出来的 panel/index.html 里的脚本，模拟点击，看画出来的结果
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import { buildReport } from '../src/worker/report.mjs'

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const HTML = read('panel/index.html')
const SCRIPT = HTML.match(/<script>([\s\S]*)<\/script>/)[1]
const PREFS = 'orca-usage-panel.prefs.v1'

// 三个会话：用量顺序（甲 > 乙 > 丙）和最近使用顺序（丙 > 甲 > 乙）故意不同
function fixture() {
  const now = Date.now()
  const today = new Date(now).toISOString().slice(0, 10)
  const cost = (n) => [n, 0, 0, 0, 0]
  const s = (name, n, ago) => ({ p: 'claude', sid: name, name, title: null, proj: 'x', model: 'm', days: { [today]: cost(n) }, last: now - ago })
  const summary = {
    machine: {}, orca: { catalog: {} }, providers: { claude: { status: 'ok', orcaSessions: 3 } },
    quota: { items: [{ provider: 'claude', status: 'ok', updatedAt: now, windows: [{ kind: 'weekly', minutes: 10080, resetsAt: now + 84 * 3600000, used: 42 }] }] },
    cells: [[today, 0, 'claude', 'm', ...cost(6e6)]],
    sessions: [s('乙', 2e6, 120000), s('丙', 1e6, 0), s('甲', 3e6, 60000)], bots: []
  }
  return buildReport({ machines: [{ id: 'local', name: '本机', kind: 'local', status: 'ok', syncedAt: now, summary }], price: () => null, tz: 'UTC' })
}

// 够用的假 DOM：面板把 HTML 修补进节点树，这里一段 HTML 就是一个文本节点
const node = (extra = {}) => {
  const el = { tagName: 'main', childNodes: [], style: {}, addEventListener() {}, querySelectorAll: () => [], appendChild: (n) => el.childNodes.push(n), ...extra }
  Object.defineProperty(el, 'innerHTML', { get: () => el.childNodes.map((n) => n.data).join(''), set: (data) => { el.childNodes = [{ nodeType: 3, nodeName: '#text', data }] } })
  return el
}

async function openPanel(store, { locale = 'zh-CN', lang = 'auto', tab = 'activity', wrap = (x) => x, chunk } = {}) {
  const on = {}
  const app = node({ addEventListener: (e, fn) => { on[e] ||= fn } }) // 第一个是交互，后面的是悬停详情
  const report = fixture()
  const sent = []
  const document = { getElementById: () => app, createElement: () => node(), body: node(), documentElement: {} }
  vm.runInNewContext(SCRIPT, {
    console, setTimeout, clearTimeout,
    document, addEventListener() {},
    navigator: { language: locale },
    window: { scrollY: 0, scrollTo() {} },
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v } },
    __PREVIEW__: async (name, input) => { sent.push([name, { ...input }]); if (name === 'lang.set') lang = input.lang; if (name === 'usage.chunk') return chunk(input); return wrap({ report, unit: 'tok', syncing: false, syncedAt: Date.now(), lang }) }
  })
  await new Promise((r) => setTimeout(r, 20))
  const click = async (act, v) => { const el = { tagName: 'BUTTON', dataset: { act, v } }; await on.click({ target: { closest: () => el } }) }
  if (tab) await click('tab', tab)
  return {
    sent, html: () => app.innerHTML, htmlLang: () => document.documentElement.lang,
    order: () => [...app.innerHTML.matchAll(/class="stitle"><span>([^<]+)</g)].map((m) => m[1]).join(''),
    active: () => app.innerHTML.match(/data-act="sort"[^>]*aria-pressed="true"[^>]*>([^<]+)</)[1],
    click
  }
}

test('会话排序：点击切换依据、再点反向，重新打开仍记得', async () => {
  const store = {}
  const p = await openPanel(store)
  assert.deepEqual([p.active(), p.order()], ['用量 ↓', '甲乙丙'])
  await p.click('sort', 'use')
  assert.deepEqual([p.active(), p.order()], ['用量 ↑', '丙乙甲'])
  await p.click('sort', 'last')
  assert.deepEqual([p.active(), p.order()], ['最近使用 ↓', '丙甲乙'])
  await p.click('sort', 'last')
  assert.deepEqual([p.active(), p.order()], ['最近使用 ↑', '乙甲丙'])
  const again = await openPanel(store)
  assert.deepEqual([again.active(), again.order()], ['最近使用 ↑', '乙甲丙'])
})

test('语言：auto 跟随 Orca，中文以外都用英文', async () => {
  for (const [locale, sort, tag] of [['zh-CN', '用量 ↓', 'zh-CN'], ['zh-Hant', '用量 ↓', 'zh-CN'], ['en', 'Usage ↓', 'en'], ['ja', 'Usage ↓', 'en']]) {
    const p = await openPanel({}, { locale })
    assert.deepEqual([p.active(), p.htmlLang()], [sort, tag], locale)
    assert.deepEqual(p.sent[0], ['usage.get', { locale }])
  }
})

test('语言：设置里能手动切换，立即生效并告诉 worker，重新打开仍记得', async () => {
  const store = {}
  const p = await openPanel(store)
  await p.click('view', 'settings')
  assert.match(p.html(), /data-act="lang" data-v="auto" aria-pressed="true"/)
  await p.click('lang', 'en')
  assert.match(p.html(), /Remote and WSL machines are off by default/)
  assert.ok(p.sent.some(([n, i]) => n === 'lang.set' && i.lang === 'en'))
  await p.click('view', 'main')
  assert.equal(p.active(), 'Usage ↓')
  assert.equal((await openPanel(store, { lang: 'en' })).active(), 'Usage ↓')
  await p.click('lang', 'auto')
  assert.equal(p.active(), '用量 ↓')
})

test('应答被 worker 拆开时，面板能拼回去', async () => {
  const wraps = [(x) => ({ __oup_json: JSON.stringify(x) })]
  let json
  wraps.push((x) => { json = JSON.stringify(x); return { __oup_rpc_id: '1', __oup_rpc_n: 3 } })
  const chunk = ({ i }) => { const n = Math.ceil(json.length / 3); return { part: json.slice(i * n, (i + 1) * n) } }
  for (const wrap of wraps) assert.equal((await openPanel({}, { wrap, chunk })).order(), '甲乙丙')
})

test('存坏的排序偏好退回默认', async () => {
  const p = await openPanel({ [PREFS]: '{"sortBy":"nope","sortDir":9}' })
  assert.deepEqual([p.active(), p.order()], ['用量 ↓', '甲乙丙'])
})

test('面板成品和源码一致：样式和 app.js 都是最新构建', () => {
  assert.ok(HTML.includes(read('src/panel/panel.css')), 'panel.css 改了没重新构建')
  const [head] = read('src/panel/panel.html').split('/* PANEL_CSS */')
  assert.ok(HTML.startsWith(head), 'panel.html 改了没重新构建')
  const body = read('src/panel/app.js').replace(/^import [^\n]*\n/gm, '')
  assert.ok(HTML.includes(body), 'app.js 改了没重新构建')
})

test('额度显示在设置和额度页同步，切换不重新拉取报表', async () => {
  const p = await openPanel({}, { tab: 'quota' })
  assert.match(p.html(), /data-act="quotaMode" data-v="remaining" aria-pressed="true"/)
  await p.click('quotaMode', 'used')
  assert.match(p.html(), /已过时间/)
  assert.match(p.html(), /预计还要用/)
  await p.click('view', 'settings')
  assert.match(p.html(), /data-act="quotaMode" data-v="used" aria-pressed="true"/)
  await p.click('quotaMode', 'remaining')
  await p.click('view', 'main')
  assert.match(p.html(), /剩余时间/)
  assert.match(p.html(), /class="pace off"/)
  assert.doesNotMatch(p.html(), /预计还要用/)
  assert.equal(p.sent.filter(([n]) => n === 'usage.get').length, 1)
  assert.deepEqual(p.sent.filter(([n]) => n === 'quotaMode.set').map(([, i]) => i.mode), ['used', 'remaining'])
})

test('后发的报表先到时丢弃旧分片，慢请求不能重置刚切换的额度模式', async () => {
  const listeners = {}, events = {}, pending = []
  const app = node({ addEventListener: (e, fn) => { events[e] ||= fn } })
  const document = { getElementById: () => app, createElement: () => node(), body: node(), documentElement: {} }
  const snapshot = (used) => {
    const report = fixture()
    report.quota[0].items[0].windows[0].used = used
    return { report, syncing: false, fresh: true, quotaMode: 'remaining' }
  }
  let first = true
  const plugin = {
    on: (e, fn) => { listeners[e] = fn },
    request: async (name) => {
      if (name === 'usage.get' && first) { first = false; return snapshot(40) }
      if (name === 'usage.get') return new Promise((resolve) => pending.push(resolve))
      return { ok: true }
    }
  }
  vm.runInNewContext(SCRIPT, {
    document, addEventListener() {}, navigator: { language: 'zh-CN' }, window: { scrollTo() {} },
    localStorage: { getItem: () => '{"tab":"quota"}', setItem() {} }, orca: { plugin }
  })
  await new Promise((r) => setImmediate(r))
  const stale = listeners['usage.changed']()
  const latest = listeners['usage.changed']()
  await events.click({ target: { closest: () => ({ tagName: 'BUTTON', dataset: { act: 'quotaMode', v: 'used' } }) } })
  pending[1](snapshot(51))
  await latest
  pending[0]({ __oup_json: JSON.stringify(snapshot(34)) })
  await stale
  assert.match(app.innerHTML, /本周已用 <b class="num" data-pct="51">51%/)
  const empty = listeners['usage.changed']()
  pending[2]({ report: null })
  await empty
  assert.match(app.innerHTML, /刷新失败/)
  assert.match(app.innerHTML, /本周已用 <b class="num" data-pct="51">51%/)
})

test('慢返回的 usage.get 不会把已完成的同步覆写回正在读取', async () => {
  const on = {}
  const listeners = {}
  const app = node({ addEventListener: (e, fn) => { on[e] ||= fn } })
  const report = fixture()
  const document = { getElementById: () => app, createElement: () => node(), body: node(), documentElement: {} }
  let getCount = 0
  let releaseStale
  const orca = {
    locale: 'zh-CN',
    plugin: {
      on: (event, fn) => { listeners[event] = fn },
      request: async (name) => {
        if (name === 'usage.refresh') return { started: true }
        if (name === 'usage.get') {
          getCount++
          if (getCount === 1) return { report, unit: 'tok', syncing: false, syncedAt: Date.now(), lang: 'zh', fresh: true }
          return new Promise((resolve) => { releaseStale = () => resolve({ report, unit: 'tok', syncing: true, syncedAt: Date.now(), lang: 'zh', fresh: true }) })
        }
        return { ok: true }
      }
    }
  }
  vm.runInNewContext(SCRIPT, {
    console, setTimeout, clearTimeout,
    document, addEventListener() {},
    navigator: { language: 'zh-CN' },
    window: { scrollY: 0, scrollTo() {} },
    localStorage: { getItem: () => null, setItem() {} },
    orca
  })
  await new Promise((r) => setTimeout(r, 20))
  const click = async (act, v) => { const el = { tagName: 'BUTTON', dataset: { act, v } }; await on.click({ target: { closest: () => el } }) }
  await click('refresh')
  assert.match(app.innerHTML, /aria-busy="true"/)
  // 模拟 usage.changed 触发了一次慢返回的 usage.get（携带旧的 syncing: true）
  listeners['usage.changed']()
  await new Promise((r) => setTimeout(r, 10))
  assert.ok(releaseStale)
  // 同步结束推送先到达，图标停止旋转
  listeners['sync.progress']({ syncing: false, machines: report.machines.map((m) => ({ ...m, status: 'ok', syncedAt: Date.now() })) })
  assert.match(app.innerHTML, /aria-busy="false"/)
  // 慢返回的旧 usage.get 此时才回来，不能把状态盖回 syncing=true
  releaseStale()
  await new Promise((r) => setTimeout(r, 20))
  assert.match(app.innerHTML, /aria-busy="false"/)
  assert.doesNotMatch(app.innerHTML, /正在刷新|class="spin"/)
  assert.doesNotMatch(app.innerHTML, /data-key="strip"/)
})
