// 刚启动的几秒：没读完不说「没用」，有存着的先摆出来，失败了也不会一直停在读取；反馈链接里只有版本和系统
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ISSUE_URL, issueUrl, openLink } from '../src/panel/views/frame.js'
import { mainView } from '../src/panel/views/main.js'
import { settingsView } from '../src/panel/views/settings.js'
import { useLang, WORDS } from '../src/shared/i18n.js'
import { start } from '../src/worker/index.mjs'
import { buildReport } from '../src/worker/report.mjs'

process.env.TZ = 'UTC'
const until = async (ok) => { for (let i = 0; i < 400 && !(await ok()); i++) await new Promise((r) => setTimeout(r, 5)); assert.ok(await ok(), '等超时') }
const day = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10)
const summary = (n, tok) => ({ machine: {}, orca: { catalog: {} }, providers: { claude: { status: 'ok', orcaSessions: 1 } }, cells: tok ? [[day(n), 0, 'claude', 'm', tok, 0, 0, 0, 0]] : [], sessions: [], bots: [] })
const S = { tab: 'overview', care: true, unit: 'tok', range: 'today', offDev: {}, offSrc: {}, kind: 'all', sortBy: 'use', sortDir: -1, sync: { machines: [] } }

function setup({ stored = {}, collectLocal = async () => summary(0, 0), broken = false, discover = async () => [{ id: 'local', name: 'demo-pc', kind: 'local' }], onStatusBar, onPost } = {}) {
  const store = { 'prices.fetched': { at: Date.now(), tables: {} }, ...stored }
  const handlers = {}
  const posts = []
  const events = []
  const bars = []
  const worker = start({
    log() {}, events: { on() {} }, commands: { register() {} },
    panels: { handle: (n, fn) => { handlers[n] = fn }, post: (e, p) => { posts.push(e); events.push([e, p]); onPost && onPost(e, p) } },
    host: { call: async (m, p = {}) => {
      if (m === 'statusBar.update' && p.id === 'today') { onStatusBar && await onStatusBar(p); bars.push(p.text) }
      if (m === 'storage.get') { if (broken && p.key === 'machines') throw new Error('storage down'); return { value: store[p.key] ?? null } }
      if (m === 'storage.set') store[p.key] = structuredClone(p.value)
      return {}
    } }
  }, { discover, collectLocal, collectEnv: async () => summary(0, 0) })
  return { handlers, posts, events, bars, worker, get: () => handlers['usage.get']() }
}
const show = (res, more) => mainView(res.report, { ...S, reading: res.fresh === false, ...more })

test('第一次用：读完之前是「正在读取」，读完真是 0 才说没用；状态栏也不先报 0', async () => {
  useLang('zh')
  let finish
  const t = setup({ collectLocal: () => new Promise((r) => { finish = r }) })
  assert.equal((await t.get()).report, null, '存着的数据还没读出来')
  await until(() => finish)
  for (const tab of ['overview', 'activity', 'quota']) {
    const html = show(await t.get(), { tab })
    assert.match(html, /正在读取用量/, tab)
    assert.doesNotMatch(html, /class="rest"|class="care"|还没有用量|没有读到额度/, tab)
    assert.match(html, /data-act="share" disabled/, tab)
  }
  assert.deepEqual(t.bars, [])
  finish(summary(0, 0))
  await until(async () => (await t.get()).fresh)
  const html = show(await t.get())
  assert.doesNotMatch(html, /正在读取用量|data-act="share" disabled/)
  assert.match(html, /class="blank start"/, '从来没用过的，说支持哪些工具，不说歇着')
  await until(() => t.bars.length)
  await t.worker.stop()
})

test('额度模式仅存两档，缺失或异常都用剩余，重启后仍记得', async () => {
  const stored = { quotaMode: 'bad' }
  const t = setup({ stored })
  try {
    assert.equal((await t.get()).quotaMode, 'remaining')
    await t.handlers['quotaMode.set']({ mode: 'used' })
    assert.equal((await t.get()).quotaMode, 'used')
    await t.handlers['quotaMode.set']({ mode: 'bad' })
    assert.equal((await t.get()).quotaMode, 'remaining')
  } finally { await t.worker.stop() }
  const restored = setup({ stored: { quotaMode: 'used' } })
  try { assert.equal((await restored.get()).quotaMode, 'used') } finally { await restored.worker.stop() }
})

test('有存着的历史：不等读完就摆出来，但不评价今天', async () => {
  const t = setup({ stored: { machines: { local: { name: 'demo-pc', syncedAt: 1, summary: summary(0, 5e6) } } }, collectLocal: () => new Promise(() => {}) })
  await until(async () => (await t.get()).report)
  const res = await t.get()
  assert.equal(res.fresh, false)
  assert.match(show(res), /5M/)
  assert.doesNotMatch(show(res), /正在读取用量…<\/span><\/section>|class="care"/)
  await t.worker.stop()
})

test('没读到过的设备也记着名字：重启后马上在列表里，顺序不变', async () => {
  const t = setup({ stored: { machines: { local: { name: 'demo-pc' }, 'env:a': { name: 'A' }, 'env:b': { name: 'B', syncedAt: 1, summary: summary(0, 5e6) } } }, discover: () => new Promise(() => {}) })
  await until(async () => (await t.get()).report)
  assert.deepEqual((await t.get()).report.machines.map((m) => [m.id, m.included]), [['local', true], ['env:a', false], ['env:b', false]])
  await t.worker.stop()
})

test('读失败：不停在读取，也不说没用，写明是哪台、为什么；存储读不了也能往下走', async () => {
  const t = setup({ collectLocal: async () => { throw new Error('timeout') } })
  await until(async () => (await t.get()).fresh)
  for (const lang of ['zh', 'en']) {
    useLang(lang)
    const html = show(await t.get())
    assert.ok(html.includes(WORDS[lang].nothingRead) && html.includes(WORDS[lang].errors.timeout) && html.includes('data-act="refresh"'))
    assert.doesNotMatch(html, /class="rest"/)
  }
  useLang('zh')
  await t.worker.stop()
  const b = setup({ broken: true })
  await until(async () => (await b.get()).fresh)
  assert.ok(b.posts.includes('usage.changed'))
  await b.worker.stop()
})

test('反馈：地址固定，只预填版本和系统；取消不算失败，打不开给出地址', async () => {
  const about = (await (async () => { const t = setup(); const r = await t.get(); await t.worker.stop(); return r })()).about
  assert.deepEqual(Object.keys(about), ['plugin', 'os', 'orca'])
  assert.match(about.plugin, /^\d+\.\d+\.\d+$/)
  for (const lang of ['zh', 'en']) {
    useLang(lang)
    const url = new URL(issueUrl({ plugin: '1.2.3', orca: '', os: 'macOS' }))
    assert.equal(url.origin + url.pathname, 'https://github.com/CherryLover/orca-usage-panel/issues/new')
    assert.deepEqual([...url.searchParams.keys()], ['body'])
    assert.equal(url.searchParams.get('body'), WORDS[lang].feedback.body('Multi-Machine Usage 1.2.3 · macOS'))
  }
  const via = (r) => openLink({ shell: { openExternal: async () => r } }, ISSUE_URL)
  assert.deepEqual([await via({ opened: true }), await via({ opened: false, reason: 'cancelled' }), await via({ opened: false, reason: 'consent-unavailable' }), await openLink(undefined, ISSUE_URL)], [true, true, false, false])
  useLang('zh')
  const R = buildReport({ machines: [{ id: 'local', name: 'demo-pc', kind: 'local', status: 'ok', summary: summary(0, 5e6) }], price: () => null, tz: 'UTC' })
  for (const view of [mainView, settingsView]) {
    assert.match(view(R, S), /data-act="feedback"/)
    assert.doesNotMatch(view(R, S), /没能打开浏览器/)
    assert.match(view(R, { ...S, linkFailed: ISSUE_URL }), /没能打开浏览器.*orca-usage-panel\/issues\/new/)
  }
})

test('同步结束顺序：先置 syncing=false 并推送 sync.progress，再发 usage.changed（statusBar 慢也不倒序）', async () => {
  let syncingOnChanged = null
  let firstBarDone = false
  let t
  t = setup({
    stored: { machines: { local: { name: 'demo-pc', syncedAt: 1, summary: summary(0, 5e6) } } },
    onStatusBar: async () => {
      if (!firstBarDone) { firstBarDone = true; return }
      await new Promise((r) => setTimeout(r, 30))
    },
    onPost: async (e) => {
      if (e === 'usage.changed' && syncingOnChanged === null && firstBarDone && t.bars.length >= 2) {
        syncingOnChanged = (await t.get()).syncing
      }
    }
  })
  await until(async () => (await t.get()).fresh && t.bars.length >= 2 && !(await t.get()).syncing)
  await until(() => syncingOnChanged !== null)
  assert.equal(syncingOnChanged, false)
  const lastProgressIdx = t.events.findLastIndex(([e, p]) => e === 'sync.progress' && p.syncing === false)
  const lastChangedIdx = t.events.findLastIndex(([e]) => e === 'usage.changed')
  assert.ok(lastProgressIdx >= 0 && lastChangedIdx > lastProgressIdx)
  await t.worker.stop()
})

test('同步结束时推送失败，不会变成没人接的异常，下一轮照常', async () => {
  const lost = []
  const onLost = (e) => lost.push(e)
  process.on('unhandledRejection', onLost)
  let broken = true
  const t = setup({ onPost: (e) => { if (e === 'usage.changed' && broken) throw new Error('no panel') } })
  await until(async () => (await t.get()).fresh && !(await t.get()).syncing)
  broken = false
  const before = t.posts.length
  assert.deepEqual(await t.handlers['usage.refresh'](), { started: true })
  await until(() => t.posts.slice(before).includes('usage.changed'))
  process.off('unhandledRejection', onLost)
  assert.deepEqual(lost, [])
  await t.worker.stop()
})
