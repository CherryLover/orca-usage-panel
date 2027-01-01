// 少写盘：能重新算出来的先放内存，15 分钟写一次；重算不出来的照旧马上写；什么时候被关掉都不漏不重
import assert from 'node:assert/strict'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { collect, flushCache } from '../src/collect/main.mjs'
import { start } from '../src/worker/index.mjs'

const MIN = 60_000, EVERY = 15 * MIN
const until = async (ok) => { for (let i = 0; i < 1000 && !(await ok()); i++) await new Promise((r) => setTimeout(r, 2)); assert.ok(await ok(), '等超时') }
const sumCells = (cells) => cells.reduce((s, c) => s + c.slice(4).reduce((a, b) => a + b, 0), 0)
const REDO = /^(machines|sessions\.|history\.)/ // 重算得出来、攒着写的键

// 一个临时家目录，里面一份 Claude 记录；add 往里追加几条，每条 110 个 Token
function home() {
  const dir = mkdtempSync(join(tmpdir(), 'oup-writes-'))
  const logs = join(dir, '.claude', 'projects', 'demo')
  mkdirSync(logs, { recursive: true })
  let n = 0
  const add = (at, { k = 1, file = 's1' } = {}) => {
    for (let i = 0; i < k; i++) {
      n++
      appendFileSync(join(logs, `${file}.jsonl`), JSON.stringify({ type: 'assistant', sessionId: file, cwd: '/work/demo', requestId: `r${n}`, timestamp: new Date(at).toISOString(), message: { id: `m${n}`, model: 'claude-opus-5-5', usage: { input_tokens: 10, output_tokens: 100 } } }) + '\n')
    }
  }
  return { dir, logs, add, cacheFile: join(dir, 'cache', 'collect-v1.json'), total: () => n * 110, done: () => rmSync(dir, { recursive: true, force: true }) }
}

// 假宿主 + 真采集 + 假时钟。disk 是落盘的东西，换一个 boot 就是重启
function boot(h, { disk = {}, clock, tz, onWrite = () => {}, machines = () => [{ id: 'local', name: 'demo', kind: 'local' }], ...deps }) {
  const handlers = {}, writes = []
  let onAgent, cacheWrites = 0, ino = existsSync(h.cacheFile) ? statSync(h.cacheFile).ino : 0, syncs = 0, bar = ''
  const orca = {
    log() {}, events: { on: (_, fn) => { onAgent = fn } }, commands: { register() {} },
    panels: { handle: (n, fn) => { handlers[n] = fn }, post() {} },
    host: { call: async (m, p = {}) => {
      if (m === 'storage.keys') return { keys: Object.keys(disk) }
      if (m === 'storage.get') return { value: structuredClone(disk[p.key] ?? null) }
      if (m === 'storage.set') { disk[p.key] = structuredClone(p.value); writes.push(p.key); onWrite() }
      if (m === 'storage.delete') { delete disk[p.key]; writes.push(p.key) }
      if (m === 'statusBar.update') bar = p.text
      return {}
    } }
  }
  disk['prices.fetched'] ||= { at: Date.now(), tables: {} }
  const w = start(orca, {
    discover: async () => machines(), now: () => clock.t, agentSettleMs: 0, agentCooldownMs: 0,
    collectLocal: async (zone, o) => { const r = await collect({ home: h.dir, tz: tz || zone, cacheFile: h.cacheFile, quota: async () => ({ at: clock.t, error: null, items: [] }), ...o }); syncs++; return r },
    ...deps
  })
  const get = async () => { const r = await handlers['usage.get'](); return r.__oup_json ? JSON.parse(r.__oup_json) : r }
  const idle = async () => { await until(async () => { const r = await get(); return r.fresh && !r.syncing }); tick() }
  const tick = () => { const now = existsSync(h.cacheFile) ? statSync(h.cacheFile).ino : 0; if (now !== ino) { cacheWrites++; ino = now } }
  const agent = async () => { const before = syncs; onAgent({ state: 'done' }); await until(() => syncs > before); await idle() }
  const refresh = async () => { const before = syncs; await handlers['usage.refresh'](); await until(() => syncs > before); await idle() }
  const shown = async () => Object.values((await get()).report.combos).reduce((s, c) => s + c.tok.reduce((a, b) => a + b, 0), 0)
  return { w, disk, handlers, writes, get, idle, agent, refresh, shown, bar: () => bar, cacheWrites: () => cacheWrites, redo: () => writes.filter((k) => REDO.test(k)), reset() { writes.length = 0; cacheWrites = 0 } }
}

const savedTotal = (disk, mid = 'local') => Object.entries(disk).filter(([k]) => k.startsWith(`history.${mid}.`) && !k.includes('#')).flatMap(([, m]) => Object.values(m)).reduce((s, g) => s + g.c.reduce((a, c) => a + c.slice(2).reduce((x, y) => x + y, 0), 0), 0)
const cachedCount = (h) => Object.values(JSON.parse(readFileSync(h.cacheFile, 'utf8')).files).reduce((s, f) => s + f.st.entries.length, 0)

test('首次同步完就写；之后 20 次 agent 完成都只进内存，面板和状态栏马上更新；到 15 分钟写一次', async () => {
  const h = home(), clock = { t: Date.now() }
  h.add(Date.now(), { k: 10 })
  const t = boot(h, { clock })
  try {
    await t.idle()
    assert.equal(cachedCount(h), 10)
    assert.equal(savedTotal(t.disk), 1100)
    assert.ok(t.disk.machines && t.disk['sessions.local'])
    t.reset()
    for (let i = 0; i < 20; i++) {
      clock.t += 30_000
      h.add(Date.now())
      await t.agent()
      assert.equal(await t.shown(), h.total(), `第 ${i + 1} 次面板没跟上`)
    }
    assert.match(t.bar(), /3K/)
    assert.equal(t.cacheWrites(), 0)
    assert.deepEqual(t.redo(), [])
    clock.t += 5 * MIN
    h.add(Date.now())
    await t.agent()
    assert.equal(t.cacheWrites(), 1)
    assert.equal(cachedCount(h), 31)
    assert.equal(savedTotal(t.disk), h.total())
    assert.equal(new Set(t.redo()).size, t.redo().length, '一个键一次只写一遍')
  } finally { await t.w.stop(); h.done() }
})

test('手动刷新也跟着 15 分钟的节拍写', async () => {
  const h = home(), clock = { t: Date.now() }
  h.add(Date.now(), { k: 10 })
  const t = boot(h, { clock })
  try {
    await t.idle()
    t.reset()
    for (let i = 0; i < 3; i++) { h.add(Date.now()); await t.refresh() }
    assert.deepEqual([t.cacheWrites(), t.redo()], [0, []])
    clock.t += EVERY
    await t.refresh()
    assert.equal(t.cacheWrites(), 1)
    assert.equal(savedTotal(t.disk), h.total())
  } finally { await t.w.stop(); h.done() }
})

test('没变化就不写：只有同步时间变了不算；停用时把时间补上', async () => {
  const h = home(), clock = { t: Date.now() }
  h.add(Date.now(), { k: 10 })
  const t = boot(h, { clock })
  try {
    await t.idle()
    t.reset()
    const at = t.disk.machines.local.syncedAt
    for (let i = 0; i < 3; i++) { clock.t += EVERY; await t.refresh() }
    assert.deepEqual([t.cacheWrites(), t.writes], [0, []])
    await t.w.stop()
    assert.deepEqual(t.writes, ['machines'])
    assert.ok(t.disk.machines.local.syncedAt >= at)
  } finally { h.done() }
})

test('没来得及写就被强行结束：重启后的总数和完整重算一样，不漏不重', async () => {
  const h = home(), clock = { t: Date.now() }
  h.add(Date.now(), { k: 10 })
  const t = boot(h, { clock })
  await t.idle()
  for (let i = 0; i < 5; i++) { h.add(Date.now(), { k: 3 }); await t.agent() }
  h.add(Date.now(), { k: 2, file: 's2' })
  await t.agent()
  const killed = structuredClone(t.disk) // 这一刻盘上的样子：内存里的全丢
  const cache = readFileSync(h.cacheFile)
  await t.w.stop()
  writeFileSync(h.cacheFile, cache)
  h.add(Date.now(), { k: 4 })
  const again = boot(h, { clock, disk: killed })
  try {
    await again.idle()
    const whole = await collect({ home: h.dir, cacheFile: join(h.dir, 'other.json'), quota: async () => null })
    assert.equal(sumCells(whole.cells), h.total())
    assert.equal(await again.shown(), h.total())
    assert.equal(savedTotal(killed), h.total())
  } finally { await again.w.stop(); h.done() }
})

test('读到一半就停用：已经读完的设备写下来，不等还没读完的', async () => {
  const h = home(), clock = { t: Date.now() }
  h.add(Date.now(), { k: 10 })
  const t = boot(h, { clock, disk: { remotes: { 'env:a': true } }, collectEnv: () => new Promise(() => {}), machines: () => [{ id: 'local', name: 'demo', kind: 'local' }, { id: 'env:a', name: 'far', kind: 'remote', envId: 'a' }] })
  await until(async () => (await t.get()).report?.machines.find((m) => m.id === 'local')?.status === 'ok')
  assert.deepEqual(t.redo(), [])
  await t.w.stop()
  assert.equal(savedTotal(t.disk), 1100)
  assert.equal(cachedCount(h), 10)
  h.done()
})

// 缓存和插件存储分两处写，停在中间也要对得上
test('缓存写了、插件存储没写成就结束：重启后仍然一样', async () => {
  const h = home(), clock = { t: Date.now() }
  h.add(Date.now(), { k: 10 })
  const t = boot(h, { clock })
  await t.idle()
  const old = structuredClone(t.disk)
  h.add(Date.now(), { k: 5 })
  await t.agent()
  await t.w.stop()
  assert.equal(cachedCount(h), 15)
  const again = boot(h, { clock, disk: old })
  try { await again.idle(); assert.equal(await again.shown(), h.total()); assert.equal(savedTotal(old), h.total()) } finally { await again.w.stop(); h.done() }
})

test('写盘写到任意一步被结束：重启后都不漏不重', async () => {
  const h = home(), clock = { t: Date.now() }, shots = []
  for (let i = 0; i < 300; i++) h.add(Date.now() - i * 36e5) // 天数够多，历史会压缩分片
  const t = boot(h, { clock, onWrite: () => shots.push(structuredClone(t.disk)) })
  await t.idle()
  shots.length = 0
  h.add(Date.now(), { k: 7 })
  h.add(Date.now(), { k: 3, file: 's2' })
  clock.t += EVERY
  await t.refresh()
  await t.w.stop()
  assert.ok(shots.length >= 3)
  for (const [i, disk] of shots.entries()) {
    const again = boot(h, { clock, disk })
    await again.idle()
    assert.equal(await again.shown(), h.total(), `第 ${i + 1} 步`)
    await again.w.stop()
  }
  h.done()
})

test('停用时补写：缓存、历史、会话、设备都是最新的；存储这时已经用不了也不抛错，缓存照写', async () => {
  const h = home(), clock = { t: Date.now() }
  h.add(Date.now(), { k: 10 })
  const t = boot(h, { clock })
  await t.idle()
  t.reset()
  h.add(Date.now(), { k: 5 })
  await t.agent()
  assert.deepEqual(t.redo(), [])
  await t.w.stop()
  assert.equal(cachedCount(h), 15)
  assert.equal(savedTotal(t.disk), h.total())
  assert.equal(Object.values(t.disk['sessions.local'][0].days)[0][1], 1500)
  await t.w.stop() // 再停一次也没事

  const host = { dead: false }
  const b = boot(h, { clock, disk: t.disk, latestTag: undefined })
  await b.idle()
  h.add(Date.now(), { k: 1 })
  await b.agent()
  host.dead = true
  Object.defineProperty(t.disk, 'machines', { set() { throw new Error('断开了') }, get() { return null }, configurable: true })
  await b.w.stop()
  assert.equal(cachedCount(h), 16)
  h.done()
})

test('还没读出任何东西就停用：不拿空的盖掉存着的', async () => {
  const h = home(), clock = { t: Date.now() }
  const disk = { machines: { local: { name: 'demo', syncedAt: 1, summary: { machine: {}, orca: { catalog: {} }, providers: {}, cells: [], projects: [], sessions: [], bots: [] } } }, 'sessions.local': [{ p: 'claude', sid: 'x', days: {} }] }
  const before = structuredClone(disk)
  const t = boot(h, { clock, disk, collectLocal: () => new Promise(() => {}) })
  await until(async () => (await t.get()).syncing)
  await t.w.stop()
  assert.deepEqual([disk.machines, disk['sessions.local']], [before.machines, before['sessions.local']])
  h.done()
})

test('重算不出来的马上写：设置、改的价格、开没开远程、勋章、额度的往期和提醒', async () => {
  const h = home(), clock = { t: Date.now() }
  h.add(Date.now(), { k: 10 })
  const reset = Date.now() + 3 * 864e5
  let used = 10
  const quota = async () => ({ at: clock.t, items: [{ provider: 'claude', status: 'ok', updatedAt: clock.t, windows: [{ kind: 'weekly', name: 'weekly', used, minutes: 10080, resetsAt: reset }] }] })
  const t = boot(h, { clock, collectLocal: (tz, o) => collect({ home: h.dir, tz, cacheFile: h.cacheFile, ...o, quota }), collectEnv: () => new Promise(() => {}) })
  const now = async (key, name, input) => { t.reset(); await t.handlers[name](input); assert.ok(t.writes.includes(key), `${key} 没有马上写`); assert.deepEqual(t.redo(), [], `${key} 顺带写了别的`) }
  try {
    await t.idle()
    await until(() => t.disk.alerts && t.disk.quota)
    await now('lang', 'lang.set', { lang: 'zh' })
    await now('locale', 'usage.get', { locale: 'zh-CN' })
    await now('unit', 'unit.set', { unit: 'usd' })
    await now('care', 'care.set', { on: false })
    await now('quotaMode', 'quotaMode.set', { mode: 'used' })
    await now('shareName', 'shareName.set', { name: 'demo' })
    await now('shareShow', 'shareShow.set', { cost: false })
    await now('prices.manual', 'prices.set', { model: 'claude-opus-5-5', price: { in: 1000, out: 2000 } })
    await now('excluded', 'filter.set', { key: 'p:codex', included: false })
    await now('goods', 'goods.set', { set: { en: { own: [{ id: 'own-1', name: 'demo', price: 0.01 }] } } })
    await now('badges', 'goods.set', { set: { en: { own: [{ id: 'own-2', name: 'demo', price: 0.01 }] } } })
    await now('alertAt', 'alerts.set', { at: '70', last: '70' })
    t.reset()
    used = 75
    clock.t += MIN
    const before = structuredClone([t.disk.quota, t.disk.alerts])
    await t.handlers['usage.refresh']()
    await until(() => JSON.stringify(t.disk.quota) !== JSON.stringify(before[0]) && JSON.stringify(t.disk.alerts) !== JSON.stringify(before[1]))
    await t.idle()
    assert.deepEqual(t.redo(), [])
    await now('remotes', 'filter.set', { key: 'm:env:a', included: true })
  } finally { await t.w.stop(); h.done() }
})

test('过零点、换月：前一天最后一段和新的一天都写下来，各在各的月份', async () => {
  const h = home(), clock = { t: Date.parse('2026-12-31T23:50:00Z') }
  h.add(clock.t, { k: 10 })
  const t = boot(h, { clock, collectLocal: (_, o) => collect({ home: h.dir, tz: 'UTC', cacheFile: h.cacheFile, quota: async () => null, ...o }) })
  const go = async () => { const at = (await t.get()).syncedAt; await new Promise((r) => setTimeout(r, 2)); await t.handlers['usage.refresh'](); await until(async () => { const r = await t.get(); return r.syncedAt > at && !r.syncing }) }
  try {
    await t.idle()
    clock.t += 9 * MIN
    h.add(clock.t, { k: 3 }) // 23:59
    await go()
    clock.t += 2 * MIN
    h.add(clock.t, { k: 2 }) // 00:01
    await go()
    assert.equal(savedTotal(t.disk), 1100)
    clock.t += 5 * MIN
    await go()
    const day = (d) => t.disk[`history.local.${d.slice(0, 7)}`][`${d}|claude`].c.reduce((a, c) => a + c.slice(2).reduce((x, y) => x + y, 0), 0)
    assert.deepEqual([day('2026-12-31'), day('2027-01-01')], [1430, 220])
  } finally { await t.w.stop(); h.done() }
})

test('还没写下来的用量，原始记录却没了：发现时马上写；已经写过的不再反复写', async () => {
  const h = home(), clock = { t: Date.now() }
  h.add(Date.now(), { k: 10 })
  const t = boot(h, { clock })
  try {
    await t.idle()
    t.reset()
    h.add(Date.now(), { k: 20, file: 's2' })
    await t.agent()
    assert.deepEqual(t.redo(), [])
    rmSync(join(h.logs, 's2.jsonl'))
    await t.agent()
    assert.equal(savedTotal(t.disk), 30 * 110)
    t.reset()
    for (let i = 0; i < 3; i++) { h.add(Date.now()); await t.agent() }
    assert.deepEqual([t.cacheWrites(), t.redo()], [0, []])
  } finally { await t.w.stop(); h.done() }
})

test('刚开启的远程设备读完马上写；没写就被移除的设备，历史和会话到点也写下来', async () => {
  const h = home(), clock = { t: Date.now() }
  const today = new Date().toISOString().slice(0, 10)
  let on = true, n = 500
  const far = async () => ({ machine: {}, orca: { catalog: {} }, providers: { codex: { status: 'ok' } }, cells: [[today, 9, 'codex', 'm', n, 0, 0, 0, 0]], projects: [], sessions: [{ p: 'codex', sid: 'far', title: `t${n}`, days: { [today]: [n, 0, 0, 0, 0] }, model: 'm', last: n }], bots: [] })
  h.add(Date.now(), { k: 10 })
  const t = boot(h, { clock, collectEnv: far, machines: () => [{ id: 'local', name: 'demo', kind: 'local' }, ...(on ? [{ id: 'env:a', name: 'far', kind: 'remote', envId: 'a' }] : [])] })
  try {
    await t.idle()
    t.reset()
    await t.handlers['filter.set']({ key: 'm:env:a', included: true })
    await until(() => savedTotal(t.disk, 'env:a') === 500)
    await t.idle()
    n = 900
    await t.refresh()
    assert.equal(savedTotal(t.disk, 'env:a'), 500)
    on = false
    clock.t += EVERY
    await t.refresh()
    assert.equal(savedTotal(t.disk, 'env:a'), 900)
    assert.equal(t.disk['sessions.env:a'][0].title, 't900')
    assert.equal(t.disk.machines['env:a'].archived, true)
  } finally { await t.w.stop(); h.done() }
})

test('时钟往回拨过：不会一直等下去', async () => {
  const h = home(), clock = { t: Date.now() }
  h.add(Date.now(), { k: 10 })
  const t = boot(h, { clock })
  try {
    await t.idle()
    t.reset()
    clock.t -= 24 * 60 * MIN
    h.add(Date.now())
    await t.refresh()
    assert.equal(t.cacheWrites(), 1)
  } finally { await t.w.stop(); h.done() }
})

test('采集端默认照旧每次都写（远程每次是新进程）；攒着的由 flushCache 一次写下', async () => {
  const h = home()
  const opt = { home: h.dir, cacheFile: h.cacheFile, quota: async () => null }
  try {
    h.add(Date.now(), { k: 2 })
    await collect(opt)
    assert.equal(cachedCount(h), 2)
    h.add(Date.now())
    await collect(opt)
    assert.equal(cachedCount(h), 3)
    h.add(Date.now())
    assert.equal(sumCells((await collect({ ...opt, later: true })).cells), 440)
    h.add(Date.now())
    assert.equal(sumCells((await collect({ ...opt, later: true })).cells), 550)
    assert.equal(cachedCount(h), 3)
    flushCache()
    assert.equal(cachedCount(h), 5)
    const { ino } = statSync(h.cacheFile)
    flushCache()
    assert.equal(statSync(h.cacheFile).ino, ino)
    h.add(Date.now())
    await collect({ ...opt, later: true })
    await collect(opt) // 没有新东西，但有攒着的：要写
    assert.equal(cachedCount(h), 6)
  } finally { h.done() }
})
