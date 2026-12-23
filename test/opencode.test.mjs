// OpenCode 读取器：新旧两种表、-wal、分叉去重、别名、读取失败。数据全是虚构的
// 单库多会话和用量口径的用例来自 Hansen1018 的 PR #4
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, beforeEach, test } from 'node:test'
import { collect } from '../src/collect/main.mjs'
import opencode from '../src/collect/readers/opencode.mjs'
import { mainView } from '../src/panel/views/main.js'
import { useLang } from '../src/shared/i18n.js'
import { createPriceBook } from '../src/worker/prices.mjs'
import { buildReport } from '../src/worker/report.mjs'

const homes = []
const newHome = () => { const h = mkdtempSync(join(tmpdir(), 'oup-oc-')); homes.push(h); return h }
beforeEach(() => { delete process.env.XDG_DATA_HOME; delete process.env.OPENCODE_DB })
after(() => homes.forEach((h) => rmSync(h, { recursive: true, force: true })))
const run = (home) => collect({ home, tz: 'UTC', cacheFile: join(home, 'cache.json'), quota: async () => null })
const at = (s) => Date.parse(s)
const sum = (r) => r.cells.filter((c) => c[2] === 'opencode').reduce((s, c) => c.slice(4).map((x, i) => x + s[i]), [0, 0, 0, 0, 0])
const dataDir = (home) => join(home, '.local', 'share', 'opencode')
const T1 = at('2026-03-01T10:15:00Z')
const T2 = at('2026-03-02T11:30:00Z')
const TOK = { input: 340, output: 486, reasoning: 1079, cache: { read: 89728, write: 7 } }
const V = [340, 1565, 89728, 7, 0]
const times = (n) => V.map((x) => x * n)

const NEW = `create table session_v2 (id text primary key, parent_id text, fork_session_id text, title text, directory text, model text, time_created integer);
  create table session_message (id text primary key, session_id text, type text, seq integer, time_created integer, data text);`
const OLD = `create table session (id text primary key, parent_id text, title text, directory text, time_created integer);
  create table message (id text primary key, session_id text, time_created integer, data text);`

function open(path, sql = '') { mkdirSync(dirname(path), { recursive: true }); const db = new DatabaseSync(path); db.exec(sql); return db }
const insert = (db, table, row) => db.prepare(`insert into ${table} (${Object.keys(row)}) values (${Object.keys(row).map(() => '?')})`).run(...Object.values(row))
const ses = (db, table, id, extra = {}) => insert(db, table, { id, title: `Task ${id}`, directory: `/work/${id}-app`, time_created: T1 - 1000, ...extra })
const M = { providerID: 'demo-plan', id: 'MiniMax-Demo' }
const v2 = (db, id, sid, time, tokens = TOK, extra = {}, type = 'assistant') => insert(db, 'session_message', { id, session_id: sid, type, seq: 1, time_created: time, data: JSON.stringify({ model: M, time: { created: time, completed: time + 5 }, tokens, ...extra }) })
const v1 = (db, id, sid, time, tokens = TOK, extra = {}) => insert(db, 'message', { id, session_id: sid, time_created: time, data: JSON.stringify({ role: 'assistant', providerID: M.providerID, modelID: M.id, time: { created: time, completed: time + 5 }, tokens, ...extra }) })

test('OpenCode 新表：一个库按会话拆开，推理算进输出，压缩上下文也算，别的行不算', async () => {
  const home = newHome()
  const db = open(join(dataDir(home), 'opencode.db'), NEW)
  ses(db, 'session_v2', 'a', { model: JSON.stringify({ providerID: 'demo-plan', id: 'Other' }) }); ses(db, 'session_v2', 'b', { title: 'New session - 2026-03-02T00:00:00.000Z' }); ses(db, 'session_v2', 'empty')
  v2(db, 'm1', 'a', T1)
  v2(db, 'm2', 'a', T1 + 1, { input: 10, output: 5, reasoning: 0, cache: { read: 0, write: 0 } }, { model: undefined }, 'compaction')
  v2(db, 'm3', 'a', T1 + 2, undefined, { tokens: undefined })
  v2(db, 'm4', 'a', T1 + 3, TOK, {}, 'user')
  insert(db, 'session_message', { id: 'broken', session_id: 'a', type: 'assistant', seq: 9, time_created: T1, data: '{oops' })
  v2(db, 'm5', 'b', T2)
  db.close()
  const r = await run(home)
  assert.equal(r.providers.opencode.status, 'ok')
  assert.deepEqual(r.cells, [['2026-03-01', 10, 'opencode', 'demo-plan/MiniMax-Demo', ...V], ['2026-03-01', 10, 'opencode', 'demo-plan/Other', 10, 5, 0, 0, 0], ['2026-03-02', 11, 'opencode', 'demo-plan/MiniMax-Demo', ...V]])
  assert.deepEqual(r.sessions.map((s) => [s.sid, s.title, s.proj]), [['a', 'Task a', 'a-app'], ['b', null, 'b-app']])
})

test('OpenCode 旧表和各种库名都读；升级后新旧表并存、旁边留着备份，都只算一次', async () => {
  const home = newHome()
  const old = open(join(dataDir(home), 'opencode-.db'), OLD)
  ses(old, 'session', 'a'); v1(old, 'm1', 'a', T1); v1(old, 'u', 'a', T1, TOK, { role: 'user' })
  old.close()
  const before = await run(home)
  assert.deepEqual(before.cells, [['2026-03-01', 10, 'opencode', 'demo-plan/MiniMax-Demo', ...V]])
  const db = open(join(dataDir(home), 'opencode.db'), OLD + NEW)
  for (const t of ['session', 'session_v2']) ses(db, t, 'a')
  v1(db, 'm1', 'a', T1); v2(db, 'm1', 'a', T1, TOK, { time: { created: T1, completed: T2 } })
  v1(db, 'gone', 'a', T2) // 升级时没能转过去的，仍然用旧表的
  db.close()
  writeFileSync(join(dataDir(home), 'opencode.db.bak'), 'x')
  const r = await run(home)
  assert.equal(r.providers.opencode.files, 2)
  assert.deepEqual(sum(r), times(2))
  assert.equal(r.sessions.length, 1)
})

test('OpenCode 分叉：抄来的消息只算一次，新聊的照算；原会话删了也不丢；数字相同的真实请求不误删', async () => {
  const home = newHome()
  const db = open(join(dataDir(home), 'opencode.db'), OLD + NEW)
  const later = (n) => ({ time_created: T1 + n * 1000 })
  ses(db, 'session_v2', 'z'); v2(db, 'm1', 'z', T1); v2(db, 'm2', 'z', T1 + 9) // 数字相同、时间不同：两次真的请求
  ses(db, 'session_v2', 'a-fork', { ...later(1), fork_session_id: 'z' })
  v2(db, 'evt_1', 'a-fork', T1); v2(db, 'evt_2', 'a-fork', T1 + 9); v2(db, 'm3', 'a-fork', T2)
  ses(db, 'session_v2', 'b-fork', { ...later(2), fork_session_id: 'a-fork' }); v2(db, 'evt2_1', 'b-fork', T1)
  // 旧版分叉：没有 fork_session_id，抄来时完成时间不变、id 是新的
  ses(db, 'session', 'old'); v1(db, 'o1', 'old', T2 + 50); ses(db, 'session', 'old-fork', later(3)); v1(db, 'o1-copy', 'old-fork', T2 + 50)
  // 并行的子会话碰巧同一毫秒、同样的数字：都是真的
  for (const s of ['c1', 'c2']) { ses(db, 'session_v2', s, { ...later(4), parent_id: 'z' }); v2(db, `${s}-m`, s, T2 + 99) }
  // 原会话已删，只剩两份抄来的
  for (const s of ['f1', 'f2']) { ses(db, 'session_v2', s, { ...later(5), fork_session_id: 'deleted' }); v2(db, `${s}-x`, s, T2 + 500) }
  const r = await run(home)
  assert.deepEqual(sum(r), times(2 + 1 + 1 + 2 + 1))
  const total = Object.fromEntries(r.sessions.map((s) => [s.sid, Object.values(s.days).reduce((n, v) => n + v[0], 0) / V[0]]))
  assert.deepEqual(total, { z: 4, 'a-fork': 1, old: 1, f1: 1 }, '子会话并进父会话，抄来的算在原会话上')
  assert.deepEqual((await run(home)).cells, r.cells, '用缓存再跑一遍结果一样')
  db.close()
})

test('OpenCode 正开着写：新消息只在 -wal 里也马上读到，库和旁边的文件一个字节都不动', async () => {
  const home = newHome()
  const file = join(dataDir(home), 'opencode.db')
  const db = open(file, `pragma journal_mode = wal; pragma wal_autocheckpoint = 0; ${NEW} pragma wal_checkpoint(truncate);`)
  const main = () => { const s = statSync(file); return [s.size, s.mtimeMs] }
  ses(db, 'session_v2', 'a'); v2(db, 'm1', 'a', T1)
  const before = main()
  assert.deepEqual(sum(await run(home)), V)
  v2(db, 'm2', 'a', T2)
  assert.deepEqual(main(), before, '主文件没变')
  const files = () => readdirSync(dataDir(home)).map((n) => [n, statSync(join(dataDir(home), n)).mtimeMs, readFileSync(join(dataDir(home), n)).toString('base64')])
  const untouched = files()
  assert.deepEqual(sum(await run(home)), times(2))
  assert.deepEqual(files(), untouched)
  db.close()
})

test('OpenCode 读不出来：不当成 0、不进缓存，沿用上次的数字并提示；好了以后自动恢复', async () => {
  const home = newHome()
  const file = join(dataDir(home), 'opencode.db')
  const make = (...ids) => { rmSync(file, { force: true }); const db = open(file, NEW); ses(db, 'session_v2', 'a'); ids.forEach((id, i) => v2(db, id, 'a', T1 + i)); db.close() }
  writeFileSync((mkdirSync(dirname(file), { recursive: true }), file), 'not a database, only some text '.repeat(200))
  const first = await run(home)
  assert.deepEqual([first.cells, first.providers.opencode.lost], [[], { n: 1, why: 'bad-db' }])
  assert.equal(JSON.parse(readFileSync(join(home, 'cache.json'), 'utf8')).files[file], undefined)
  make('m1')
  assert.equal((await run(home)).providers.opencode.lost, null)
  writeFileSync(file, 'broken again '.repeat(500))
  for (let i = 0; i < 2; i++) {
    const bad = await run(home)
    assert.deepEqual([sum(bad), bad.providers.opencode.lost], [V, { n: 1, why: 'bad-db' }])
  }
  make('m1', 'm2')
  assert.deepEqual(sum(await run(home)), times(2))
  rmSync(file); open(file, 'create table something_else (id text)').close()
  assert.equal((await run(home)).providers.opencode.lost.why, 'bad-db', '不认识的表结构也要说')
  rmSync(file); writeFileSync(file, '')
  assert.equal((await run(home)).providers.opencode.lost, null, '刚建好的空库不算出错')
})

test('Node 太旧、没有自带 SQLite：OpenCode 报给面板，别的来源照读', () => {
  const home = newHome()
  open(join(dataDir(home), 'opencode.db'), NEW).close()
  open(join(home, '.orca', 'agent-session-domain.db'), 'create table agent_session_records (session_id text)').close()
  const log = join(home, '.claude', 'projects', 'p', 'a.jsonl')
  mkdirSync(dirname(log), { recursive: true })
  writeFileSync(log, JSON.stringify({ type: 'assistant', timestamp: '2026-03-01T10:00:00Z', sessionId: 'a', message: { id: 'm', model: 'claude-demo', usage: { input_tokens: 5, output_tokens: 6 } } }) + '\n')
  const code = `import { collect } from ${JSON.stringify(new URL('../src/collect/main.mjs', import.meta.url).href)}
    const r = await collect({ home: ${JSON.stringify(home)}, cacheFile: ${JSON.stringify(join(home, 'c.json'))}, quota: async () => null })
    console.log(JSON.stringify([r.providers.opencode.lost, r.cells.map((c) => c[2])]))`
  const p = spawnSync(process.execPath, ['--no-experimental-sqlite', '--input-type=module', '-e', code], { encoding: 'utf8' })
  assert.deepEqual(JSON.parse(p.stdout || p.stderr), [{ n: 1, why: 'no-sqlite' }, ['claude']])
})

test('OpenCode 的位置：XDG_DATA_HOME、OPENCODE_DB、Orca 里加的账号', () => {
  const home = newHome()
  const touch = (...p) => { const f = join(home, ...p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, ''); return f }
  const account = touch('orca', 'managed-data-accounts', 'opencode', 'id-1', 'data', 'opencode', 'opencode.db')
  const xdg = touch('xdg', 'opencode', 'opencode-beta.db')
  const custom = touch('xdg', 'opencode', 'mine.sqlite')
  const std = touch('.local', 'share', 'opencode', 'opencode.db')
  for (const n of ['opencode.db-wal', 'opencode.db.bak', 'other.db']) touch('.local', 'share', 'opencode', n)
  const found = () => opencode.defaultHomes(home, [join(home, 'orca')]).filter(Boolean).flatMap((r) => opencode.files(r)).sort()
  assert.deepEqual(found(), [account, std].sort())
  process.env.XDG_DATA_HOME = join(home, 'xdg')
  process.env.OPENCODE_DB = 'mine.sqlite'
  assert.deepEqual(found(), [account, std, xdg, custom].sort())
  process.env.OPENCODE_DB = ':memory:'
  assert.deepEqual(found(), [account, std, xdg].sort())
})

test('OpenCode 在面板上：opencode2 的会话对得上名字，只有一个 OpenCode，不再说没算进来；没单价的标未定价', async () => {
  const home = newHome()
  const orca = open(join(home, '.orca', 'agent-session-domain.db'), 'create table agent_session_records (session_id text, adopted_native_id text, record_json text)')
  insert(orca, 'agent_session_records', { session_id: 'o1', adopted_native_id: 'a', record_json: JSON.stringify({ provider: 'opencode2', conversationName: 'Named in Orca' }) })
  orca.close()
  const db = open(join(dataDir(home), 'opencode.db'), NEW)
  ses(db, 'session_v2', 'a'); v2(db, 'm1', 'a', T1); v2(db, 'm2', 'a', T1 + 1, TOK, { model: { providerID: 'demo-plan', id: 'mystery-one' } }); db.close()
  const summary = await run(home)
  assert.deepEqual([Object.keys(summary.providers), summary.providers.opencode.orcaSessions, summary.sessions[0].name], [['opencode'], 1, 'Named in Orca'])
  const saved = { 'prices.fetched': { at: Date.now(), tables: { litellm: { 'minimax-demo': { in: 1, out: 2, cr: 0.1, cw5: 1 } } } } }
  const price = await createPriceBook({ get: async (k) => saved[k], set: async () => {} }).resolver()
  const R = buildReport({ machines: [{ id: 'local', name: 'local', kind: 'local', status: 'ok', syncedAt: 1, summary }], price, tz: 'UTC', now: T2 })
  assert.deepEqual(R.providers.map((p) => [p.id, p.name, p.status]), [['opencode', 'OpenCode', 'ok']])
  assert.deepEqual(R.prices.map((p) => [p.model, p.price && p.price.in]).sort(), [['demo-plan/MiniMax-Demo', 1], ['demo-plan/mystery-one', null]])
  const S = { tab: 'overview', range: '7', unit: 'tok', lang: 'auto', offDev: {}, offSrc: {}, srcOpen: true, kind: 'all', sortBy: 'use', sortDir: -1, sync: { syncing: false, machines: [] } }
  for (const [lang, none, db_, node] of [['zh', /还没算进来/, /OpenCode 有 1 个数据库这次没读出来/, /Node 太旧/], ['en', /Not counted yet/, /1 OpenCode database couldn’t be read/, /too old/]]) {
    useLang(lang)
    assert.doesNotMatch(mainView(R, S), none)
    const lost = (why) => mainView({ ...R, machines: R.machines.map((m) => ({ ...m, providers: { opencode: { ...m.providers.opencode, lost: { n: 1, why } } } })) }, S)
    assert.match(lost('bad-db'), db_)
    assert.match(lost('no-sqlite'), node)
  }
  useLang('zh')
})
