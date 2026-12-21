// ============================================================================
//  端到端：假的 Orca 宿主 + 真的采集
//  terminal.create 真的用 sh 跑 worker 敲进终端的那一行命令，模拟「远程机器」就是这台机器本身
// ============================================================================
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { test } from 'node:test'
import { mainView } from '../src/panel/views.js'
import { settingsView } from '../src/panel/settings.js'
import { useLang } from '../src/shared/i18n.js'

useLang('zh')

// 假传输：create 真的用 sh 跑敲进终端的那一行，read 返回累计输出
function shTransport() {
  const terms = {}
  let n = 0
  return {
    async create(command) {
      const id = `t${++n}`
      terms[id] = ''
      const p = spawn('sh', ['-c', command], { env: process.env })
      p.stdout.on('data', (d) => { terms[id] += d })
      p.stderr.on('data', (d) => { terms[id] += d })
      return id
    },
    async read(id) { return terms[id].split('\n') },
    async close() {}
  }
}

function fakeOrca() {
  const handlers = {}
  const posts = []
  const store = { lang: 'zh', remotes: { 'env:fake': true, 'env:empty': true } } // 用户已开启这两台远程设备
  const calls = {
    'storage.get': async ({ key }) => ({ value: store[key] ?? null }),
    'storage.set': async ({ key, value }) => { store[key] = JSON.parse(JSON.stringify(value)); return { ok: true } },
    'statusBar.update': async (p) => { calls.last = p; return { ok: true } }
  }
  return {
    calls, handlers, posts,
    orca: {
      log: () => {},
      host: { call: (m, p) => (calls[m] ? calls[m](p || {}) : Promise.reject(new Error('unknown ' + m))) },
      panels: { handle: (name, fn) => { handlers[name] = fn }, post: (e, p) => posts.push([e, p]) },
      events: { on: () => ({ dispose() {} }) }
    }
  }
}

test('本机 + 经终端的「远程」都能采到，面板能画出来', { timeout: 300_000 }, async () => {
  const f = fakeOrca()
  const mod = await import('../src/worker/index.mjs')
  const { collect } = await import('../src/collect/main.mjs')
  const { collectRemote } = await import('../src/worker/channel.mjs')
  const w = mod.start(f.orca, {
    discover: () => [{ id: 'local', name: '本机', kind: 'local' }, { id: 'env:fake', name: 'fake-env', kind: 'remote', envId: 'fake' }, { id: 'env:empty', name: 'empty-env', kind: 'remote', envId: 'empty' }],
    collectLocal: (tz) => collect({ tz }),
    collectEnv: async (envId, tz) => {
      if (envId === 'empty') { const e = new Error('没有工作区'); e.code = 'no-workspace'; throw e }
      return collectRemote(shTransport(), { tz })
    }
  })
  try {
  // 等第一次同步结束
  for (let i = 0; i < 240 && !f.posts.some(([e]) => e === 'usage.changed'); i++) await new Promise((r) => setTimeout(r, 500))
  let rawGet = await f.handlers['usage.get']()
  if (rawGet && typeof rawGet.__oup_json === 'string') rawGet = JSON.parse(rawGet.__oup_json)
  else if (rawGet && rawGet.__oup_rpc_id) {
    const parts = []
    for (let i = 0; i < rawGet.__oup_rpc_n; i++) parts.push((await f.handlers['usage.chunk']({ id: rawGet.__oup_rpc_id, i })).part)
    rawGet = JSON.parse(parts.join(''))
  }
  const { report: R } = rawGet
  const remote = R.machines.find((m) => m.id === 'env:fake')
  assert.equal(R.machines.find((m) => m.id === 'env:empty').status, 'no-workspace')
  assert.equal(remote.status, 'ok', `remote status ${remote.status} ${remote.error}`)
  const local = R.machines.find((m) => m.local)
  assert.equal(local.status, 'ok')
  const sumOf = (mid) => Object.entries(R.combos).filter(([k]) => k.startsWith(mid + '|')).reduce((a, [, c]) => a + c.tok.reduce((x, y) => x + y, 0), 0)
  assert.ok(sumOf(local.id) > 0)
  assert.equal(sumOf(remote.id), sumOf(local.id), '同一台机器，两条路采到的应该一样')
  assert.match(f.calls.last.text, /^今日 /)

  const S = { view: 'main', unit: 'tok', range: '7', offDev: {}, offSrc: {}, srcOpen: true, pick: -1, kind: 'all', sortBy: 'use', sortDir: -1, more: true, sync: { syncing: false, machines: R.machines }, showStrip: true, editing: null, priceDiff: null }
  const someDay = R.days[R.days.length - 3]
  for (const unit of ['tok', 'usd']) for (const [range, day] of [['today', null], ['day', someDay], ['7', null], ['30', null], ['all', null]]) {
    const html = mainView(R, { ...S, unit, range, day, calOpen: true })
    assert.ok(html.includes('用量趋势') && html.includes('活动热力图') && html.includes('cal-grid'), `${unit} ${range}`)
  }
  // 单日：趋势 24 根小时柱，热力图一行；7 天：热力图新的一天在最上面
  const one = mainView(R, { ...S, range: 'day', day: someDay })
  assert.equal((one.match(/class="bar/g) || []).length, 24)
  assert.equal((one.match(/class="hrow"/g) || []).length, 1)
  const week = mainView(R, { ...S, range: '7' })
  const labels = [...week.matchAll(/<div class="hrow"><span class="num[^"]*">([^<]+)</g)].map((m) => m[1])
  assert.equal(labels[0], '今天')
  assert.equal(labels[1], R.days[R.days.length - 2].slice(5).replace('-', '/'))
  // 会话排序：换依据、反向，顺序都要对
  const times = (sortBy, sortDir) => [...mainView(R, { ...S, range: '30', sortBy, sortDir }).matchAll(/<span class="num muted">(\d\d-\d\d \d\d:\d\d)<\/span><\/div>/g)].map((m) => m[1])
  const newest = times('last', -1)
  const oldest = times('last', 1)
  assert.ok(newest.length > 1)
  assert.deepEqual(newest, [...newest].sort().reverse())
  assert.deepEqual(oldest, [...oldest].sort())
  assert.ok(mainView(R, { ...S, sortBy: 'use', sortDir: 1 }).includes('用量 ↑'))
  assert.ok(settingsView(R, { ...S, editing: R.prices[0].model }).includes('改价'))
  console.log('machines', R.machines.map((m) => `${m.name}:${m.status}`).join(', '), '| providers', R.providers.map((p) => p.id).join(','), '| prices', R.prices.slice(0, 5).map((p) => `${p.model}=${p.price ? p.price.src : 'none'}`).join(' '))
  } finally {
    await w.stop()
  }
})
