// 新版本提醒：6 小时一次、重启不多查、只认更新的正式版、查不到不影响用量；顶栏的 GitHub 入口（全是假网络、假时钟）
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { linkFailure, openLink, REPO_URL } from '../src/panel/views/frame.js'
import { mainView } from '../src/panel/views/main.js'
import { useLang, WORDS } from '../src/shared/i18n.js'
import { start } from '../src/worker/index.mjs'
import { buildReport } from '../src/worker/report.mjs'
import { createUpdates, EVERY, isNewer, latestTag } from '../src/worker/updates.mjs'

const until = async (ok) => { for (let i = 0; i < 400 && !(await ok()); i++) await new Promise((r) => setTimeout(r, 5)); assert.ok(await ok(), '等超时') }
const memory = (data = {}) => ({ data, get: async (k) => data[k] ?? null, set: async (k, v) => { data[k] = structuredClone(v) } })
const reply = (body, status = 200) => async () => ({ ok: status === 200, status, json: async () => (typeof body === 'function' ? body() : body) })
const redirect = (location, status = 302) => async () => ({ ok: false, status, headers: { get: (k) => (k.toLowerCase() === 'location' ? location : null) } })

test('版本按数字比，只认更新的；看不懂的不算', () => {
  for (const [a, b, want] of [['v0.10.0', '0.9.0', true], ['0.3.2', '0.3.1', true], ['1.0.0', '0.99.99', true], ['v0.3.1', '0.3.1', false], ['0.3.0', '0.3.1', false], ['0.2.9', '0.3.0', false], ['v0.4.0-beta.1', '0.3.1', false], ['', '0.3.1', false], ['v9.9.9', '', false]]) {
    assert.equal(isNewer(a, b), want, `${a} 对 ${b}`)
  }
})

test('请求：优先 HEAD 最新 Release 读跳转头，避免 API 限流；必要时回退 API', async () => {
  const calls = []
  const tag = await latestTag(async (url, init) => {
    calls.push([url, init])
    return redirect('https://github.com/CherryLover/orca-usage-panel/releases/tag/v1.2.3')()
  })
  assert.equal(tag, 'v1.2.3')
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'https://github.com/CherryLover/orca-usage-panel/releases/latest')
  assert.equal(calls[0][1].method, 'HEAD')
  assert.equal(calls[0][1].redirect, 'manual')
  assert.deepEqual(calls[0][1].headers, { 'User-Agent': 'orca-plugin' })
  assert.equal(calls[0][1].body, undefined)

  // 代理自动跟随跳转时，也能从 res.url 取 tag
  assert.equal(await latestTag(async () => ({ ok: true, status: 200, url: 'https://github.com/CherryLover/orca-usage-panel/releases/tag/v1.2.4', headers: { get: () => null } })), 'v1.2.4')

  // 跳转返回 500 时回退到 GitHub REST API
  const fallbackCalls = []
  const fromApi = await latestTag(async (url, init) => {
    fallbackCalls.push([url, init])
    if (fallbackCalls.length === 1) return { ok: false, status: 500, headers: { get: () => null } }
    return reply({ tag_name: 'v1.2.5' })()
  })
  assert.equal(fromApi, 'v1.2.5')
  assert.equal(fallbackCalls[1][0], 'https://api.github.com/repos/CherryLover/orca-usage-panel/releases/latest')
  assert.deepEqual(fallbackCalls[1][1].headers, { Accept: 'application/vnd.github+json', 'User-Agent': 'orca-plugin' })

  // 可疑或预发布的跳转地址直接拒绝，不回退
  for (const loc of ['https://evil.example/CherryLover/orca-usage-panel/releases/tag/v9.0.0', 'https://github.com/CherryLover/orca-usage-panel/releases/tag/v9.0.0-beta.1', 'https://github.com/CherryLover/orca-usage-panel/releases/tag/v9.0.0/../../evil']) {
    let n = 0
    await assert.rejects(() => latestTag(async () => { n++; return redirect(loc)() }), /no usable release/)
    assert.equal(n, 1, loc)
  }
})

test('6 小时一次：重启不多查，睡过头一醒就补，时钟往回调也不会卡住', async () => {
  let time = 1e12
  let calls = 0
  const store = memory()
  const make = () => createUpdates(store, { current: '0.3.1', now: () => time, latest: async () => { calls++; return 'v0.3.2' } })
  const a = make()
  assert.deepEqual([await a.check(), await a.check()], [true, false])
  const b = make() // 重启
  time += EVERY - 1
  await b.check()
  assert.equal(calls, 1)
  time += 1
  assert.equal(await b.check(), false, '还是同一版，不用重画')
  assert.equal(calls, 2)
  time += EVERY * 20
  await Promise.all([b.check(), b.check()])
  assert.equal(calls, 3, '同时来两次只查一次')
  time -= EVERY * 10
  await b.check()
  assert.equal(calls, 4)
})

test('查不到：不报错、留着上次的结果，也等满 6 小时再试', async () => {
  const bad = { 离线: async () => { throw new TypeError('fetch failed') }, 限流: reply({}, 403), 没有: reply({}, 404), 跳转失败: redirect('https://evil.example/releases/tag/v9.0.0'), 不是JSON: reply(() => { throw new SyntaxError('x') }), 空的: reply(null),
    草稿: reply({ tag_name: 'v9.0.0', draft: true }), 预发布: reply({ tag_name: 'v9.0.0', prerelease: true }), 怪标签: reply({ tag_name: 'v9.0.0/../../evil' }), 没标签: reply({ html_url: 'https://evil.example' }) }
  for (const [name, fetch] of Object.entries(bad)) {
    const store = memory({ update: { at: 0, tag: 'v0.3.2' } })
    let calls = 0
    const u = createUpdates(store, { current: '0.3.1', latest: () => { calls++; return latestTag(fetch) } })
    assert.deepEqual([await u.check(), await u.check(), calls], [false, false, 1], name)
    assert.deepEqual(await u.found(), { version: '0.3.2', url: `${REPO_URL}/releases/tag/v0.3.2` }, name)
  }
  // 存不进去也不出错，这次运行里照样不重复查
  let calls = 0
  const u = createUpdates({ get: async () => null, set: async () => { throw new Error('full') } }, { current: '0.3.1', latest: async () => { calls++; return 'v0.3.2' } })
  await u.check(); await u.check()
  assert.equal(calls, 1)
})

test('升级以后提示自己消失', async () => {
  const store = memory({ update: { at: Date.now(), tag: 'v0.3.2' } })
  assert.ok(await createUpdates(store, { current: '0.3.1' }).found())
  assert.equal(await createUpdates(store, { current: '0.3.2' }).found(), null)
  assert.equal(await createUpdates(memory(), { current: '0.3.1' }).found(), null)
})

function worker(latest, summary) {
  const store = { 'prices.fetched': { at: Date.now(), tables: {} } }
  const handlers = {}
  const w = start({ log() {}, events: { on() {} }, commands: { register() {} }, panels: { handle: (n, fn) => { handlers[n] = fn }, post() {} },
    host: { call: async (m, p = {}) => { if (m === 'storage.get') return { value: store[p.key] ?? null }; if (m === 'storage.set') store[p.key] = structuredClone(p.value); return {} } } },
  { discover: async () => [{ id: 'local', name: 'demo-pc', kind: 'local' }], collectLocal: async () => summary, latestTag: latest })
  return { w, store, get: () => handlers['usage.get']({}) }
}
const empty = { machine: {}, orca: { catalog: {} }, providers: {}, cells: [], sessions: [], bots: [] }

test('接在 worker 上：启动就查，面板拿得到；查得再久也不耽误读用量', async () => {
  const a = worker(async () => 'v99.0.0', empty)
  await until(async () => (await a.get()).update)
  assert.deepEqual((await a.get()).update, { version: '99.0.0', url: `${REPO_URL}/releases/tag/v99.0.0` })
  await a.w.stop()
  const b = worker(() => new Promise(() => {}), empty)
  await until(async () => (await b.get()).fresh)
  assert.equal((await b.get()).update, null)
  await b.w.stop()
})

test('面板：有新版才多一行；GitHub 按钮一直在；打不开时写出地址，不改写页面', async () => {
  const S = { tab: 'overview', care: true, unit: 'tok', range: 'today', offDev: {}, offSrc: {}, kind: 'all', sortBy: 'use', sortDir: -1, sync: { machines: [] } }
  const R = buildReport({ machines: [{ id: 'local', name: 'demo-pc', kind: 'local', status: 'ok', summary: empty }], price: () => null, tz: 'UTC' })
  for (const lang of ['zh', 'en']) {
    useLang(lang)
    const L = WORDS[lang]
    const plain = mainView(R, S)
    assert.ok(plain.includes(`data-act="github" title="${L.githubTip}" aria-label="${L.githubTip}"`))
    assert.doesNotMatch(plain, /data-act="update"/)
    const html = mainView(R, { ...S, update: { version: '0.3.2', url: 'x' } })
    assert.ok(html.includes(L.update.found('<b>0.3.2</b>')) && html.includes('data-act="update"'))
    assert.equal(linkFailure(S), '')
    assert.ok(mainView(R, { ...S, linkFailed: REPO_URL }).includes(REPO_URL))
  }
  useLang('zh')
  const urls = []
  assert.equal(await openLink({ shell: { openExternal: async (u) => { urls.push(u); return { opened: true } } } }, REPO_URL), true)
  assert.deepEqual(urls, [REPO_URL])
})
