// 性能与 I/O 保护：SQLite 优先只读直开不拷盘、readOrca 按 stat 复用缓存、采集缓存未变不重写、agent 完成事件节流
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { collect } from '../src/collect/main.mjs'
import { readOrca } from '../src/collect/orca-db.mjs'
import { withDb } from '../src/collect/util.mjs'
import { start } from '../src/worker/index.mjs'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (ok, tries = 200) => {
  for (let i = 0; i < tries && !(await ok()); i++) await wait(5)
  assert.ok(await ok(), '等超时')
}

test('withDb：WAL 库直接只读打开、不存在或损坏返回 null', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'oup-withdb-'))
  try {
    const dbPath = join(dir, 'sample.db')
    const db = new DatabaseSync(dbPath)
    db.exec('pragma journal_mode = WAL; create table t (id integer primary key, v text); insert into t values (1, \'ok\')')
    // 保持写连接打开，验证只读直开能读到 WAL 里的数据
    const got = await withDb(dbPath, (ro) => ro.prepare('select v from t where id = 1').get().v)
    db.close()
    assert.equal(got, 'ok')
    assert.equal(await withDb(join(dir, 'missing.db'), () => 1), null)
    const badPath = join(dir, 'bad.db')
    writeFileSync(badPath, 'not a sqlite db')
    assert.equal(await withDb(badPath, (ro) => ro.prepare('select 1').get()), null)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('readOrca：未变更时复用内存缓存且不污染 provider；库变更后立即重读', async () => {
  const home = mkdtempSync(join(tmpdir(), 'oup-orca-memo-'))
  try {
    const dir = join(home, '.orca')
    mkdirSync(dir, { recursive: true })
    const dbPath = join(dir, 'agent-session-domain.db')
    const db = new DatabaseSync(dbPath)
    db.exec('pragma journal_mode = WAL; create table agent_session_records (session_id text, adopted_native_id text, record_json text)')
    db.prepare('insert into agent_session_records values (?, ?, ?)').run('s1', 'n1', JSON.stringify({ provider: 'opencode2', providerConversationTitle: 'first' }))
    const a = await readOrca(home)
    a.records[0].provider = 'mutated'
    const b = await readOrca(home)
    assert.equal(b.records[0].provider, 'opencode2')
    assert.equal(b.records[0].name, 'first')
    // 写入新会话后 WAL 大小/时间改变，应重读
    db.prepare('insert into agent_session_records values (?, ?, ?)').run('s2', 'n2', JSON.stringify({ provider: 'claude', providerConversationTitle: 'second' }))
    db.close()
    const c = await readOrca(home)
    assert.equal(c.records.length, 2)
    assert.equal(c.records[1].name, 'second')
  } finally { rmSync(home, { recursive: true, force: true }) }
})

test('readOrca：库文件存在但瞬时读库失败时不写 memo，恢复后无需 mtime 变化即可读出数据', async () => {
  const home = mkdtempSync(join(tmpdir(), 'oup-orca-transient-'))
  try {
    const dir = join(home, '.orca')
    mkdirSync(dir, { recursive: true })
    const dbPath = join(dir, 'agent-session-domain.db')
    const db = new DatabaseSync(dbPath)
    db.exec('create table agent_session_records (session_id text, adopted_native_id text, record_json text)')
    db.prepare('insert into agent_session_records values (?, ?, ?)').run('s1', 'n1', JSON.stringify({ provider: 'codex', providerConversationTitle: 'recovered' }))
    db.close()

    // 模拟第一次读库瞬时失败（withDb 返回 null 但库文件存在）
    const failed = await readOrca(home, { db: async () => null })
    assert.equal(failed.records.length, 0)

    // 文件未变（stamp 相同），第二次恢复正常应重读而不是命中空的 memo
    let calls = 0
    const recovered = await readOrca(home, {
      db: async (p, fn) => { calls++; return withDb(p, fn) }
    })
    assert.equal(recovered.records.length, 1)
    assert.equal(recovered.records[0].name, 'recovered')
    assert.ok(calls >= 1)

    // 成功后再读才命中 memo，不再触发 db 读取
    const before = calls
    const cached = await readOrca(home, {
      db: async (p, fn) => { calls++; return withDb(p, fn) }
    })
    assert.equal(cached.records.length, 1)
    assert.equal(calls, before)
  } finally { rmSync(home, { recursive: true, force: true }) }
})

test('collect：输入文件未变化时跳过重写 cacheFile；变化、删除或缓存被移除时重写', async () => {
  const home = mkdtempSync(join(tmpdir(), 'oup-cache-dirty-'))
  try {
    const proj = join(home, '.claude', 'projects', 'demo')
    mkdirSync(proj, { recursive: true })
    const logFile = join(proj, 'sess-1.jsonl')
    const line = (id, out) => JSON.stringify({ type: 'assistant', timestamp: '2026-12-20T10:00:00.000Z', message: { id, model: 'claude-sonnet-5-5', usage: { input_tokens: 100, output_tokens: out, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } }) + '\n'
    writeFileSync(logFile, line('m1', 50))
    const cacheFile = join(home, 'collect-cache.json')
    const opt = { home, tz: 'UTC', cacheFile, quota: async () => null }

    const r1 = await collect(opt)
    assert.equal(r1.cells.length, 1)
    const s1 = statSync(cacheFile)

    await wait(25)
    const r2 = await collect(opt)
    assert.equal(r2.cells.length, 1)
    const s2 = statSync(cacheFile)
    assert.equal(s2.mtimeMs, s1.mtimeMs)
    assert.equal(s2.ino, s1.ino)

    // 追加新行后应重新落盘
    await wait(25)
    writeFileSync(logFile, line('m1', 50) + line('m2', 60))
    const r3 = await collect(opt)
    assert.equal(r3.cells[0][5], 110)
    const s3 = statSync(cacheFile)
    assert.ok(s3.mtimeMs > s2.mtimeMs || s3.ino !== s2.ino || s3.size !== s2.size)

    // 外部删除 cacheFile 后应重建
    rmSync(cacheFile)
    await collect(opt)
    assert.ok(statSync(cacheFile).size > 0)

    // 源文件被删后应更新缓存键集合
    const s4 = statSync(cacheFile)
    await wait(25)
    rmSync(logFile)
    await collect(opt)
    const s5 = statSync(cacheFile)
    assert.ok(s5.size < s4.size)
  } finally { rmSync(home, { recursive: true, force: true }) }
})

test('agent.status.changed：空闲时按 settleMs 触发；冷却期内突发事件合并且不饿死', async () => {
  let onAgent = null
  let localCalls = 0
  let clock = 10_000
  const handlers = {}
  const store = { 'prices.fetched': { at: Date.now(), tables: {} } }
  const orca = {
    log() {},
    events: { on: (name, fn) => { if (name === 'agent.status.changed') onAgent = fn } },
    commands: { register() {} },
    panels: { handle: (name, fn) => { handlers[name] = fn }, post() {} },
    host: { call: async (m, p = {}) => { if (m === 'storage.keys') return { keys: Object.keys(store) }; if (m === 'storage.get') return { value: store[p.key] ?? null }; if (m === 'storage.set') store[p.key] = structuredClone(p.value); return {} } }
  }
  const summary = { machine: {}, orca: { catalog: {} }, providers: {}, cells: [], projects: [], sessions: [], bots: [] }
  const w = start(orca, {
    discover: async () => [{ id: 'local', name: 'demo', kind: 'local' }],
    collectLocal: async () => { localCalls++; return summary },
    now: () => clock,
    agentSettleMs: 30,
    agentCooldownMs: 250
  })
  try {
    await until(async () => { const r = await handlers['usage.get'](); return localCalls === 1 && r.fresh && !r.syncing })

    // 冷却期内连续触发 5 次完成事件，只应在冷却结束时再同步一次，不能一直推迟或频繁触发
    for (let i = 0; i < 5; i++) {
      clock += 20
      onAgent({ state: 'done' })
      await wait(15)
    }
    assert.equal(localCalls, 1, '冷却期内不应立即触发第二次同步')
    await wait(260)
    assert.equal(localCalls, 2, '冷却结束应恰好同步一次（合并突发、不饿死）')

    // 冷却结束后再次触发，应按 settleMs 快速响应
    clock += 400
    onAgent({ state: 'done' })
    await wait(15)
    assert.equal(localCalls, 2)
    await until(() => localCalls === 3)
  } finally {
    await w.stop()
  }
})
