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
    cells: [[today, 0, 'claude', 'm', ...cost(6e6)]],
    sessions: [s('乙', 2e6, 120000), s('丙', 1e6, 0), s('甲', 3e6, 60000)], bots: []
  }
  return buildReport({ machines: [{ id: 'local', name: '本机', kind: 'local', status: 'ok', syncedAt: now, summary }], price: () => null, tz: 'UTC' })
}

async function openPanel(store) {
  const on = {}
  const app = { innerHTML: '', addEventListener: (e, fn) => { on[e] = fn }, querySelectorAll: () => [] }
  const report = fixture()
  vm.runInNewContext(SCRIPT, {
    console, setTimeout, clearTimeout,
    document: { getElementById: () => app },
    window: { scrollY: 0, scrollTo() {} },
    localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v } },
    __PREVIEW__: async () => ({ report, unit: 'tok', syncing: false, syncedAt: Date.now() })
  })
  await new Promise((r) => setTimeout(r, 20))
  return {
    order: () => [...app.innerHTML.matchAll(/class="stitle"><span class="">([^<]+)</g)].map((m) => m[1]).join(''),
    active: () => app.innerHTML.match(/data-act="sort"[^>]*aria-pressed="true"[^>]*>([^<]+)</)[1],
    click: async (act, v) => { const el = { tagName: 'BUTTON', dataset: { act, v } }; await on.click({ target: { closest: () => el } }) }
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

test('存坏的排序偏好退回默认', async () => {
  const p = await openPanel({ [PREFS]: '{"sortBy":"nope","sortDir":9}' })
  assert.deepEqual([p.active(), p.order()], ['用量 ↓', '甲乙丙'])
})

test('面板成品和源码一致：样式和 app.js 都是最新构建', () => {
  assert.ok(HTML.includes(read('src/panel/panel.css')), 'panel.css 改了没重新构建')
  const body = read('src/panel/app.js').replace(/^import [^\n]*\n/gm, '')
  assert.ok(HTML.includes(body), 'app.js 改了没重新构建')
})
