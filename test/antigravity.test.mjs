// Antigravity Orchestrator 执行模型动态解析、settings.json 回退、缓存戳与价格别名。数据全是虚构的
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, test } from 'node:test'
import { collect } from '../src/collect/main.mjs'
import antigravity, { modelFromSpec, resolveModel } from '../src/collect/readers/antigravity.mjs'
import { createPriceBook } from '../src/worker/prices.mjs'

const dirs = []
const newHome = () => { const h = mkdtempSync(join(tmpdir(), 'oup-agy-')); dirs.push(h); return h }
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))

// ---- 最小 protobuf 编码 ----
function encVarint(n) {
  const bytes = []
  let v = BigInt(n)
  do {
    let b = Number(v & 0x7fn)
    v >>= 7n
    if (v > 0n) b |= 0x80
    bytes.push(b)
  } while (v > 0n)
  return Buffer.from(bytes)
}
const tagVarint = (field, val) => Buffer.concat([encVarint((field << 3) | 0), encVarint(val)])
const tagBytes = (field, buf) => Buffer.concat([encVarint((field << 3) | 2), encVarint(buf.length), buf])
const tagStr = (field, s) => tagBytes(field, Buffer.from(s, 'utf8'))

function makeGen({ id, label, input = 0, out = 0, cacheRead = 0, think = 0, tool = 0 }) {
  const usage = Buffer.concat([
    tagVarint(1, 1669),
    tagVarint(2, input),
    tagVarint(3, out),
    tagVarint(5, cacheRead),
    tagVarint(6, 24),
    tagVarint(9, think),
    tagVarint(10, tool)
  ])
  const inner = [tagBytes(4, usage)]
  if (id !== undefined) inner.push(tagStr(19, id))
  if (label !== undefined) inner.push(tagStr(21, label))
  return tagBytes(1, Buffer.concat(inner))
}

function makeStepMeta(sec) {
  return tagBytes(1, tagVarint(1, sec))
}

function writeConvDb(path, gens, stepTimes = [1772366400]) {
  mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec('create table gen_metadata (idx integer primary key, data blob)')
  db.exec('create table steps (idx integer primary key, metadata blob)')
  const insGen = db.prepare('insert into gen_metadata (idx, data) values (?, ?)')
  gens.forEach((g, i) => insGen.run(i, makeGen(g)))
  const insStep = db.prepare('insert into steps (idx, metadata) values (?, ?)')
  stepTimes.forEach((sec, i) => insStep.run(i, makeStepMeta(sec)))
  db.close()
}

function writeSettings(root, obj, mtimeSec) {
  const file = join(root, 'settings.json')
  mkdirSync(root, { recursive: true })
  writeFileSync(file, typeof obj === 'string' ? obj : JSON.stringify(obj))
  if (mtimeSec) utimesSync(file, mtimeSec, mtimeSec)
  return file
}

const run = (home, cacheFile = join(home, 'cache.json')) =>
  collect({ home, tz: 'UTC', cacheFile, quota: async () => null })

const byModel = (r) => Object.fromEntries(r.cells.map((c) => [c[3], c.slice(4)]))

test('antigravity：modelFromSpec 与 resolveModel 覆盖标签、ID、effort 后缀与非法值', () => {
  assert.equal(modelFromSpec('Gemini Helium (Orchestrator)'), 'gemini-helium')
  assert.equal(modelFromSpec('Gemini 4 Hydrogen (Orchestrator)'), 'gemini-4-hydrogen')
  assert.equal(modelFromSpec('Claude Sonnet 5.5 (High)'), 'claude-sonnet-5-5')
  assert.equal(modelFromSpec('Gemini 3.8 Flash (Medium)'), 'gemini-3.8-flash')
  assert.equal(modelFromSpec('google/gemini-4-neon-low'), 'gemini-4-neon')
  assert.equal(modelFromSpec('gemini-4-helium-xhigh'), 'gemini-helium')
  assert.equal(modelFromSpec('gemini-helium-low'), 'gemini-helium')
  assert.equal(modelFromSpec('Orchestrator (Neon)'), null)
  assert.equal(modelFromSpec('Orchestrator (Neon)', { allowOrchestrator: true }), 'gemini-pro-orchestrator-neon')
  assert.equal(modelFromSpec('Orchestrator (Carbon)', { allowOrchestrator: true }), 'gemini-pro-orchestrator')
  assert.equal(modelFromSpec('gemini-flash-worker-agy'), null)
  assert.equal(modelFromSpec('bad|id'), null)
  assert.equal(modelFromSpec('Unknown Model'), null)
  assert.equal(modelFromSpec(''), null)
  assert.equal(resolveModel('gemini-4-carbon', 'Gemini 4 Carbon (High)', 'claude-sonnet-5-5'), 'gemini-4-carbon')
  assert.equal(resolveModel('gemini-flash-worker-agy', '', 'claude-sonnet-5-5'), 'claude-sonnet-5-5')
  assert.equal(resolveModel('gemini-flash-worker-agy', '', null), 'gemini-flash-worker-agy')
  assert.equal(resolveModel('', '', null), '?')
})

test('antigravity：按 gen_metadata 1.21 逐轮解析 Orchestrator 执行模型与空 1.19', async () => {
  const home = newHome()
  const dbPath = join(home, '.gemini', 'antigravity-cli', 'conversations', 'conv-1.db')
  writeConvDb(dbPath, [
    { id: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon)', input: 100, out: 10 },
    { id: 'gemini-flash-worker-agy', label: 'Gemini 4 Hydrogen (Orchestrator)', input: 200, out: 20, cacheRead: 30, think: 5, tool: 7 },
    { id: 'gemini-flash-worker-agy', label: 'Gemini Helium (Orchestrator)', input: 300, out: 30 },
    { id: 'gemini-flash-worker-agy', label: 'Claude Sonnet 5.5 (Orchestrator)', input: 400, out: 40 },
    { id: 'gemini-flash-worker-agy', label: 'Gemini Neon (Orchestrator)', input: 500, out: 50 },
    { id: '', label: 'Claude Opus 5.5 (High)', input: 600, out: 60 },
    { id: '', label: 'Orchestrator (Neon)', input: 700, out: 70 },
    { id: '', label: 'Gemini 3.8 Flash (Medium)', input: 800, out: 80 }
  ])
  const r = await run(home)
  assert.equal(r.providers.antigravity.status, 'ok')
  assert.deepEqual(byModel(r), {
    'gemini-pro-orchestrator-neon': [800, 80, 0, 0, 0],
    'gemini-4-hydrogen': [207, 25, 30, 0, 0],
    'gemini-helium': [300, 30, 0, 0, 0],
    'claude-sonnet-5-5': [400, 40, 0, 0, 0],
    'gemini-4-neon': [500, 50, 0, 0, 0],
    'claude-opus-5-5': [600, 60, 0, 0, 0],
    'gemini-3.8-flash': [800, 80, 0, 0, 0]
  })
})

test('antigravity：缺少 1.21 时回退同根 settings.json，1.21 优先，改配置自动失效缓存，非法值忽略', async () => {
  const home = newHome()
  const root = join(home, '.gemini', 'antigravity-cli')
  const dbPath = join(root, 'conversations', 'conv-2.db')
  writeConvDb(dbPath, [
    { id: 'gemini-flash-worker-agy', input: 100, out: 10 },
    { id: 'gemini-flash-worker-agy', label: 'Gemini 4 Hydrogen (Orchestrator)', input: 200, out: 20 }
  ])

  writeSettings(root, { orchestrator: { executor: 'Claude Sonnet 5.5 (High)' } }, 1772366401)
  const cacheFile = join(home, 'cache.json')
  const r1 = await run(home, cacheFile)
  assert.deepEqual(byModel(r1), {
    'claude-sonnet-5-5': [100, 10, 0, 0, 0],
    'gemini-4-hydrogen': [200, 20, 0, 0, 0]
  })

  // 无关配置字段变化不改变 stamp
  const stampBefore = antigravity.stamp(dbPath)
  writeSettings(root, { showThinking: true, orchestrator: { executor: 'Claude Sonnet 5.5 (High)' } }, 1772366402)
  assert.equal(antigravity.stamp(dbPath), stampBefore)

  // 修改 orchestrator.executor 后，复用同一个 cacheFile 仍会重读并切换模型
  writeSettings(root, { orchestrator: { executor: 'google/gemini-4-neon-low' } }, 1772366403)
  assert.notEqual(antigravity.stamp(dbPath), stampBefore)
  const r2 = await run(home, cacheFile)
  assert.deepEqual(byModel(r2), {
    'gemini-4-neon': [100, 10, 0, 0, 0],
    'gemini-4-hydrogen': [200, 20, 0, 0, 0]
  })

  // 非法/空/自指配置安全回退到 gemini-flash-worker-agy
  let tick = 1772366410
  for (const bad of ['{bad json', { orchestrator: { executor: '' } }, { orchestrator: { executor: 'bad|id' } }, { orchestrator: { executor: 'gemini-flash-worker-agy' } }, { orchestrator: { executor: 'Unknown Model' } }]) {
    writeSettings(root, bad, ++tick)
    const r = await run(home, cacheFile)
    assert.deepEqual(byModel(r), {
      'gemini-flash-worker-agy': [100, 10, 0, 0, 0],
      'gemini-4-hydrogen': [200, 20, 0, 0, 0]
    })
  }
})

test('antigravity：stamp 带版本前缀并跟踪 -wal 变化', () => {
  const home = newHome()
  const dbPath = join(home, '.gemini', 'antigravity', 'conversations', 'conv-wal.db')
  writeConvDb(dbPath, [{ id: 'gemini-helium', input: 10, out: 2 }])
  const s1 = antigravity.stamp(dbPath)
  assert.ok(s1.startsWith('v2|'))
  writeFileSync(dbPath + '-wal', Buffer.alloc(64))
  utimesSync(dbPath + '-wal', 1772366500, 1772366500)
  const s2 = antigravity.stamp(dbPath)
  assert.notEqual(s2, s1)
  writeFileSync(dbPath + '-wal', Buffer.alloc(128))
  utimesSync(dbPath + '-wal', 1772366501, 1772366501)
  assert.notEqual(antigravity.stamp(dbPath), s2)
})

test('价格表：gemini-helium 快照与 gemini-flash-worker-agy / gemini-4-helium 别名及手动覆盖', async () => {
  const data = { 'prices.fetched': { at: Date.now(), tables: {} } }
  const store = { get: async (k) => data[k] ?? null, set: async (k, v) => { data[k] = structuredClone(v) } }
  const book = createPriceBook(store)
  const offline = await book.resolver()
  const helium = offline('gemini-helium')
  assert.deepEqual([helium.src, helium.exact, helium.label, helium.in, helium.out, helium.cr], ['snapshot', true, '2026-12-31', 1.5, 7.5, 0.075])
  for (const id of ['gemini-flash-worker-agy', 'gemini-4-helium']) {
    const p = offline(id)
    assert.deepEqual([p.src, p.exact, p.via, p.in, p.out, p.cr], ['snapshot', false, 'gemini-helium', 1.5, 7.5, 0.075], id)
  }

  data['prices.fetched'] = { at: Date.now(), tables: { google: { 'gemini-helium': { in: 1.8, out: 9, cr: 0.09, cw5: null, cw1h: null } } } }
  const onlineBook = createPriceBook(store)
  const online = await onlineBook.resolver()
  for (const id of ['gemini-flash-worker-agy', 'gemini-4-helium']) {
    const p = online(id)
    assert.deepEqual([p.src, p.exact, p.via, p.in, p.out, p.cr], ['google', false, 'gemini-helium', 1.8, 9, 0.09], id)
  }

  await onlineBook.setManual('gemini-flash-worker-agy', { in: 2.2, out: 11, cr: 0.11, cw5: null, cw1h: null })
  const manual = (await onlineBook.resolver())('gemini-flash-worker-agy')
  assert.deepEqual([manual.src, manual.exact, manual.in], ['manual', true, 2.2])
})
