// ============================================================================
//  端到端：假的 Orca 宿主 + 真的采集
//  terminal.create 真的用 sh 跑 worker 敲进终端的那一行命令，模拟「远程机器」就是这台机器本身
// ============================================================================
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { test } from 'node:test'
import { md } from '../src/panel/core/format.js'
import { comboKeys, liveSessions, modelRows, period, projectRows, total } from '../src/panel/core/model.js'
import { mainView } from '../src/panel/views/main.js'
import { settingsView } from '../src/panel/views/settings.js'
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
    'statusBar.update': async (p) => { if (p.id === 'today') calls.last = p; return { ok: true } }
  }
  return {
    calls, handlers, posts,
    orca: {
      log: () => {},
      host: { call: (m, p) => (calls[m] ? calls[m](p || {}) : Promise.reject(new Error('unknown ' + m))) },
      panels: { handle: (name, fn) => { handlers[name] = fn }, post: (e, p) => posts.push([e, p]) },
      events: { on: () => ({ dispose() {} }) }, commands: { register() {} }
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
  for (let i = 0; i < 240 && f.posts.filter(([e]) => e === 'usage.changed').length < 2; i++) await new Promise((r) => setTimeout(r, 500))
  const get = async () => {
    const res = await f.handlers['usage.get']()
    if (typeof res.__oup_json === 'string') return JSON.parse(res.__oup_json)
    if (!res.__oup_rpc_id) return res
    const parts = []
    for (let i = 0; i < res.__oup_rpc_n; i++) parts.push((await f.handlers['usage.chunk']({ id: res.__oup_rpc_id, i })).part)
    return JSON.parse(parts.join(''))
  }
  const { report: R } = await get()
  const remote = R.machines.find((m) => m.id === 'env:fake')
  assert.equal(R.machines.find((m) => m.id === 'env:empty').status, 'no-workspace')
  assert.equal(remote.status, 'ok', `remote status ${remote.status} ${remote.error}`)
  const local = R.machines.find((m) => m.local)
  assert.equal(local.status, 'ok')
  const sumOf = (mid, r = R) => Object.entries(r.combos).filter(([k]) => k.startsWith(mid + '|')).reduce((a, [, c]) => a + c.tok.reduce((x, y) => x + y, 0), 0)
  assert.ok(sumOf(local.id) > 0)
  // 两条路采的是同一台机器：真实记录认得出来，只算一份；关掉本机，从远程那条路采到的也是这么多
  assert.deepEqual([remote.twin, sumOf(remote.id)], ['local', 0])
  await f.handlers['filter.set']({ key: 'm:local', included: false })
  const alone = (await get()).report
  await f.handlers['filter.set']({ key: 'm:local', included: true })
  assert.equal(alone.machines.find((m) => m.id === remote.id).twin, null)
  const ratio = sumOf(remote.id, alone) / sumOf(local.id)
  assert.ok(ratio > 0.99 && ratio <= 1, `两条路采到的应该一样：${ratio}`) // 这台机器正在用，两次之间可能多出一点
  assert.match(f.calls.last.text, /^今日 /)

  const S = { view: 'main', tab: 'overview', care: true, shareName: '', unit: 'tok', range: '7', offDev: {}, offSrc: {}, srcOpen: true, kind: 'all', sortBy: 'use', sortDir: -1, more: true, sync: { syncing: false, machines: R.machines }, editing: null, priceDiff: null }
  const someDay = R.days[R.days.length - 3]
  for (const unit of ['tok', 'usd']) for (const [range, day] of [['today', null], ['day', someDay], ['7', null], ['30', null], ['all', null]]) {
    const [over, act, quota] = ['overview', 'activity', 'quota'].map((tab) => mainView(R, { ...S, tab, unit, range, day, calOpen: true }))
    assert.ok(over.includes('cal-grid') && act.includes('class="year"') && !quota.includes('cal-grid'), `${unit} ${range}`)
    for (const html of [over, act, quota]) assert.doesNotMatch(html, /undefined|NaN|\[object/)
  }
  // 数字两边对得上：按天、按模型、按项目加起来都是同一个总量
  const all = { from: 0, to: R.days.length - 1 }
  const keys = comboKeys(R, S)
  const whole = total(R, keys, all.from, all.to, 'tok')
  const add = (rows) => rows.reduce((a, x) => a + x.tok, 0)
  assert.equal(add(modelRows(R, keys, all)), whole)
  assert.equal(add(projectRows(R, keys, all)), whole)
  // 单日：趋势 24 根小时柱，时段一行；多天：时段按星期合成七行
  const best = R.days[R.days.map((_, i) => total(R, keys, i, i, 'tok')).reduce((a, x, i, t) => (i < t.length - 1 && x > t[a] ? i : a), 0)]
  const one = (tab) => mainView(R, { ...S, tab, range: 'day', day: best })
  assert.equal((one('overview').match(/class="bar/g) || []).length, 24)
  assert.equal((one('activity').match(/class="hrow"/g) || []).length, 1)
  const act = { ...S, tab: 'activity' }
  assert.equal((mainView(R, { ...act, range: '30' }).match(/class="hrow"/g) || []).length, 7)
  // 会话排序：换依据、反向，顺序都要对
  // 页面上只写 MM/DD，跨年时 01/01 会排在 12/31 前面，所以按行的编号找回会话，比真实的时间
  const live = liveSessions(R, keys, period(R, { ...act, range: '30' }))
  const lastOf = ([mid, kind, id]) => Math.max(...live.filter((s) => s.mid === mid && (kind === 'bot' ? s.bot === id : !s.bot && s.p === kind && s.sid === id)).map((s) => s.last))
  const times = (sortBy, sortDir) => [...mainView(R, { ...act, range: '30', sortBy, sortDir }).matchAll(/<div class="sess" data-key="([^"]+)">[^]*?<span class="num mut last">([^<]+)</g)].map(([, key, shown]) => {
    const last = lastOf(JSON.parse(key.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')))
    assert.equal(shown, md(last), '这一行写的就是这个会话的时间')
    return last
  })
  const newest = times('last', -1)
  const oldest = times('last', 1)
  assert.ok(newest.length > 1)
  assert.deepEqual(newest, [...newest].sort((a, b) => b - a))
  assert.deepEqual(oldest, [...oldest].sort((a, b) => a - b))
  assert.ok(mainView(R, { ...act, range: '30', sortBy: 'use', sortDir: 1 }).includes('用量 ↑'))
  assert.ok(settingsView(R, { ...S, editing: R.prices[0].model }).includes('改价'))
  console.log('machines', R.machines.map((m) => `${m.name}:${m.status}`).join(', '), '| providers', R.providers.map((p) => p.id).join(','), '| prices', R.prices.slice(0, 5).map((p) => `${p.model}=${p.price ? p.price.src : 'none'}`).join(' '))
  } finally {
    await w.stop()
  }
})
