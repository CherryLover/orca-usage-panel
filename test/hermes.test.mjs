// Hermes 读取器：新旧两种库、差额、算在哪一天、profiles、-wal、读取失败。数据全是虚构的
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, beforeEach, test } from 'node:test'
import { collect } from '../src/collect/main.mjs'

const homes = []
const newHome = () => { const h = mkdtempSync(join(tmpdir(), 'oup-hermes-')); homes.push(h); return h }
beforeEach(() => { delete process.env.HERMES_HOME; delete process.env.LOCALAPPDATA })
after(() => homes.forEach((h) => rmSync(h, { recursive: true, force: true })))
const run = (home) => collect({ home, tz: 'UTC', cacheFile: join(home, 'cache.json'), quota: async () => null })
const T = Date.parse('2026-03-01T10:00:00Z') / 1000, HOUR = 3600

const OLD = `create table sessions (id text primary key, model text, parent_session_id text, started_at real, title text, input_tokens integer, output_tokens integer, cache_read_tokens integer, cache_write_tokens integer, reasoning_tokens integer);
  create table messages (id integer primary key autoincrement, session_id text, role text, content text, timestamp real);`
const NEW = `${OLD} alter table sessions add column cwd text;
  create table session_model_usage (session_id text, model text, billing_provider text, task text, input_tokens integer, output_tokens integer, cache_read_tokens integer, cache_write_tokens integer, first_seen real, last_seen real);`
const dbAt = (home, sql, at = '.hermes/state.db') => { const f = join(home, at); mkdirSync(dirname(f), { recursive: true }); const db = new DatabaseSync(f); db.exec(sql); return db }
const insert = (db, table, row) => db.prepare(`insert into ${table} (${Object.keys(row)}) values (${Object.keys(row).map(() => '?')})`).run(...Object.values(row))
const tok = ([i, o, r, w]) => ({ input_tokens: i, output_tokens: o, cache_read_tokens: r, cache_write_tokens: w })
const ses = (db, id, v, more = {}) => insert(db, 'sessions', { id, model: 'demo/model-a', started_at: T, reasoning_tokens: 9, ...tok(v), ...more })
const used = (db, sid, v, more = {}) => insert(db, 'session_model_usage', { session_id: sid, model: 'demo/model-a', billing_provider: 'x', task: '', first_seen: T, last_seen: T, ...tok(v), ...more })
const say = (db, sid, role, at, content = 'hi') => insert(db, 'messages', { session_id: sid, role, content, timestamp: at })

test('Hermes 旧库：缓存单列、推理已含在输出里；从第一句回答那天算；子会话并进父会话；没用过的不列', async () => {
  const home = newHome()
  const db = dbAt(home, OLD)
  ses(db, 'a', [1000, 20, 300, 4]); say(db, 'a', 'user', T, 'Fix the demo'); say(db, 'a', 'assistant', T + 20 * HOUR); say(db, 'a', 'assistant', T + 50 * HOUR)
  ses(db, 'kid', [2000, 1, 0, 0], { parent_session_id: 'a', title: 'Helper' })
  ses(db, 'none', [0, 0, 0, 0], { model: null })
  db.close()
  const r = await run(home)
  assert.equal(r.providers.hermes.status, 'ok')
  assert.deepEqual(r.cells, [['2026-03-02', 6, 'hermes', 'demo/model-a', 1000, 20, 300, 4, 0], ['2026-03-01', 10, 'hermes', 'demo/model-a', 2000, 1, 0, 0, 0]])
  assert.deepEqual(r.sessions.map((s) => [s.sid, s.title]), [['a', 'Fix the demo']])
})

test('Hermes 新库：中途换过的模型和辅助任务分开算；会话总数多出来的补在自己的模型上，不重复', async () => {
  const home = newHome()
  const db = dbAt(home, NEW)
  ses(db, 'a', [1500, 30, 0, 0], { cwd: '/work/demo-app' })
  used(db, 'a', [1000, 10, 0, 0]); used(db, 'a', [400, 10, 0, 0], { model: 'demo/model-b', first_seen: T + 30 * HOUR })
  used(db, 'a', [70, 7, 0, 0], { task: 'vision', model: 'demo/eyes' }); used(db, 'a', [100, 10, 0, 0], { task: 'voice_chat', model: 'demo/voice' })
  ses(db, 'gate', [5000, 5, 0, 0])
  db.close()
  const r = await run(home)
  const by = Object.fromEntries(r.cells.map((c) => [`${c[0]} ${c[3]}`, c.slice(4, 6)]))
  assert.deepEqual(by, { '2026-03-01 demo/model-a': [6000, 15], '2026-03-02 demo/model-b': [400, 10], '2026-03-01 demo/eyes': [70, 7], '2026-03-01 demo/voice': [100, 10] })
  assert.equal(r.sessions.find((s) => s.sid === 'a').proj, 'demo-app')
})

test('Hermes：升级前后算在同一天；接着用还是那一天；各个 profile 都读，抄出来的同一个会话只算一次', async () => {
  const home = newHome()
  let db = dbAt(home, OLD)
  ses(db, 'a', [1000, 10, 0, 0]); say(db, 'a', 'assistant', T + 20 * HOUR); db.close()
  const day = async () => (await run(home)).cells.map((c) => [c[0], c[4]])
  assert.deepEqual(await day(), [['2026-03-02', 1000]])
  db = dbAt(home, NEW.slice(OLD.length))
  used(db, 'a', [3000, 30, 0, 0], { last_seen: T + 90 * HOUR }); db.exec('update sessions set input_tokens = 3000, output_tokens = 30'); db.close()
  assert.deepEqual(await day(), [['2026-03-02', 3000]])
  db = dbAt(home, OLD, '.hermes/profiles/work/state.db'); ses(db, 'b', [7000, 2, 0, 0]); db.close()
  const copy = dbAt(home, OLD, '.hermes/profiles/copy/state.db'); ses(copy, 'b', [6000, 1, 0, 0]); copy.close()
  assert.equal((await day()).reduce((n, c) => n + c[1], 0), 10000)
})

test('Hermes：只写进 -wal 的也读得到；库读不出来说明少了，不当成 0', async () => {
  const home = newHome()
  const db = dbAt(home, `pragma journal_mode=wal; pragma wal_autocheckpoint=0; ${OLD}`)
  ses(db, 'a', [1000, 10, 0, 0])
  const total = (r) => r.cells.reduce((n, c) => n + c[4], 0)
  assert.equal(total(await run(home)), 1000)
  ses(db, 'b', [500, 10, 0, 0])
  assert.equal(total(await run(home)), 1500)
  db.close()
  writeFileSync(join(home, '.hermes', 'state.db'), 'not a database at all, just text')
  const r = await run(home)
  assert.equal(total(r), 1500, '沿用上次的')
  assert.deepEqual(r.providers.hermes.lost, { n: 1, why: 'bad-db' })
})
