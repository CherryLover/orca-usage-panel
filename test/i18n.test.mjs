// 中英文案：两套键一致、函数参数一致；英文界面里不漏中文；状态栏跟着语言走
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { settingsView } from '../src/panel/views/settings.js'
import { errorText } from '../src/panel/views/frame.js'
import { mainView } from '../src/panel/views/main.js'
import { WORDS, langOf, useLang } from '../src/shared/i18n.js'
import { start } from '../src/worker/index.mjs'
import { buildReport } from '../src/worker/report.mjs'

process.env.TZ = 'UTC' // 假数据按 UTC 的今天造，worker 也得按 UTC 算今天
const HAN = /\p{Script=Han}/u
const shape = (x) => (typeof x === 'function' ? `fn${x.length}` : Array.isArray(x) ? `list${x.length}` : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, shape(x[k])])) : typeof x)

test('两套文案的键和形状一一对应', () => {
  const [zh, en] = [shape(WORDS.zh), shape(WORDS.en)]
  assert.deepEqual(en, zh)
})

test('面板和 worker 里没有写死的中文（语言按钮上的「中文」除外）', () => {
  const files = ['panel', 'worker'].flatMap((dir) => readdirSync(new URL(`../src/${dir}`, import.meta.url), { recursive: true }).filter((f) => /\.m?js$/.test(f)).map((f) => `${dir}/${f}`))
  assert.ok(files.length > 25)
  for (const f of files) {
    const code = readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8').replace(/\/\*.*?\*\//g, '').replace(/(^|\s)\/\/ .*$/gm, '').replace("'中文'", '')
    assert.doesNotMatch(code, HAN, f)
  }
})

test('语言判断', () => {
  assert.deepEqual([langOf('auto', 'zh-CN'), langOf('auto', 'zh'), langOf('auto', 'fr'), langOf('auto', undefined), langOf('zh', 'en'), langOf('en', 'zh'), langOf(null, 'zh')], ['zh', 'zh', 'en', 'en', 'zh', 'en', 'zh'])
})

const today = new Date().toISOString().slice(0, 10)
const summary = () => ({ machine: {}, orca: { catalog: {} }, providers: { claude: { status: 'ok', orcaSessions: 1 }, grok: { status: 'no-reader', orcaSessions: 2 } }, cells: [[today, 0, 'claude', 'm', 5e6, 0, 0, 0, 0]],
  quota: { items: [{ provider: 'claude', status: 'ok', updatedAt: Date.now(), windows: [{ kind: 'weekly', minutes: 10080, resetsAt: Date.now() + 84 * 3600000, used: 45 }] }] },
  sessions: [{ p: 'claude', sid: 's', name: null, title: 'hello', proj: 'x', model: 'm', days: { [today]: [5e6, 0, 0, 0, 0] }, last: Date.now() }], bots: [] })

test('英文界面的每种状态都不漏中文，中文界面仍是中文', () => {
  const machines = [['local', 'local', 'ok'], ['env:a', 'remote', 'error'], ['env:b', 'remote', 'no-workspace'], ['env:c', 'remote', 'idle']].map(([id, kind, status]) => ({ id, name: id, kind, status, error: status === 'error' ? 'timeout' : null, syncedAt: 1, summary: summary() }))
  const prices = [null, { src: 'manual' }, { src: 'snapshot', label: '2026-12-20', via: 'x' }, { src: 'litellm', label: 'LiteLLM' }, { src: 'openai', label: 'openai.com' }]
  const S = { tab: 'overview', care: true, shareName: 'alex', unit: 'tok', lang: 'auto', offDev: {}, offSrc: {}, srcOpen: true, calOpen: true, kind: 'all', sortBy: 'use', sortDir: -1, editing: 'm', priceStatus: { fetchedAt: 0 } }
  const all = () => prices.flatMap((p) => {
    const R = buildReport({ machines, price: () => p && { in: 1, out: 2, cr: 3, ...p }, tz: 'UTC', excluded: { 'm:env:c': true } })
    return [true, false].flatMap((syncing) => ['today', '7', 'all'].flatMap((range) => ['tok', 'usd'].flatMap((unit) => ['overview', 'activity', 'quota'].map((tab) => mainView(R, { ...S, tab, range, unit, quotaMode: syncing ? 'used' : 'remaining', historyError: syncing, sync: { syncing, machines: R.machines } })))).concat(
      [null, { loading: true }, { applied: true }, { rows: [], errors: { all: 'x' } }, { rows: [{ model: 'm', field: 'in', from: 1, to: 2, src: 'google', label: 'ai.google.dev' }], errors: {} }].map((priceDiff) => settingsView(R, { ...S, priceDiff, sync: { syncing, machines: R.machines } }))))
  })
  useLang('en')
  for (const html of all()) assert.doesNotMatch(html.replace('>中文<', '><'), /\p{Script=Han}|undefined|\[object|=>/u)
  assert.equal(errorText('no-node'), WORDS.en.errors['no-node'])
  assert.equal(errorText('<b>'), '&lt;b&gt;')
  useLang('zh')
  for (const html of all()) assert.doesNotMatch(html, /undefined|\[object|=>/)
  assert.match(all()[0], /Token 构成/)
})

test('状态栏：手选的语言优先，其次是面板报上来的 Orca 语言；悬停只显示今日总数与费用，不列多设备', async () => {
  const store = { 'prices.fetched': { at: Date.now(), tables: {} }, locale: 'zh-CN', remotes: { 'env:r1': true } }
  const handlers = {}
  let bar = null
  const w = start({
    log() {}, events: { on() {} }, commands: { register() {} }, panels: { handle: (n, fn) => { handlers[n] = fn }, post() {} },
    host: { call: async (m, p = {}) => { if (m === 'storage.get') return { value: store[p.key] ?? null }; if (m === 'storage.set') store[p.key] = p.value; if (m === 'statusBar.update') bar = p; return {} } }
  }, {
    discover: async () => [{ id: 'local', name: 'local-host', kind: 'local' }, { id: 'env:r1', name: 'remote-host', kind: 'remote', envId: 'r1' }],
    collectLocal: async () => summary(),
    collectEnv: async () => summary()
  })
  const shows = async (re) => { for (let i = 0; i < 200 && !(bar && re.test(bar.text)); i++) await new Promise((r) => setTimeout(r, 5)); assert.match(bar.text, re) }
  await shows(/^今日 10M/)
  assert.equal(bar.tooltip, '今天 10M，约 $0.00')
  assert.equal('tone' in bar, false)
  assert.doesNotMatch(bar.tooltip, /local-host|remote-host|\n/)
  await handlers['usage.get']({ locale: 'en' })
  await shows(/^Today 10M/)
  assert.equal(bar.tooltip, 'Today 10M, about $0.00')
  await handlers['lang.set']({ lang: 'zh' })
  await shows(/^今日 /)
  assert.equal((await handlers['usage.get']({ locale: 'en' })).lang, 'zh')
  assert.equal((await handlers['usage.get'](null)).lang, 'zh')
  await handlers['lang.set']({ lang: 'nope' })
  assert.equal(store.lang, 'auto')
  await shows(/^Today /)
  await w.stop()
})
