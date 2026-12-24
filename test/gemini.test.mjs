// Gemini CLI 读取器：新旧两种文件、重写的消息、子代理、退回。数据全是虚构的
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { collect } from '../src/collect/main.mjs'

const homes = []
const newHome = () => { const h = mkdtempSync(join(tmpdir(), 'oup-gem-')); homes.push(h); return h }
beforeEach(() => { delete process.env.GEMINI_CLI_HOME })
after(() => homes.forEach((h) => rmSync(h, { recursive: true, force: true })))
const run = (home) => collect({ home, tz: 'UTC', cacheFile: join(home, 'cache.json'), quota: async () => null })
const put = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text) }
const tmp = (home, ...p) => join(home, '.gemini', 'tmp', ...p)
const D1 = '2026-03-01T10:00:00.000Z', D2 = '2026-03-02T11:00:00.000Z'
const tokens = (input, cached = 0, output = 10, thoughts = 5, tool = 0) => ({ input, output, cached, thoughts, tool, total: input + output + thoughts + tool })
const said = (id, timestamp, t, more = {}) => ({ id, timestamp, type: 'gemini', content: 'ok', model: 'gemini-demo', tokens: t, ...more })
const user = (id, text) => ({ id, timestamp: D1, type: 'user', content: text })
const meta = (sessionId, more = {}) => ({ sessionId, projectHash: 'h', startTime: D1, lastUpdated: D1, ...more })
const rows = (...list) => list.map((x) => JSON.stringify(x) + '\n').join('')
const flat = (r) => r.cells.map((c) => [c[0], ...c.slice(4)])

test('Gemini 旧版 .json：缓存从输入里拆出来，思考算输出，工具结果算输入；文件重写后不重复', async () => {
  const home = newHome(), f = tmp(home, 'abc', 'chats', 'session-1.json')
  const doc = (...messages) => JSON.stringify({ ...meta('s1'), messages: [user('u', 'Plan the demo'), ...messages] }, null, 2)
  put(f, doc(said('m1', D1, tokens(1000, 400, 20, 30, 7)), said('m2', D1, null)))
  assert.deepEqual(flat(await run(home)), [['2026-03-01', 607, 50, 400, 0, 0]])
  put(f, doc(said('m1', D1, tokens(1000, 400, 20, 30, 7)), said('m2', D2, tokens(2000))))
  const r = await run(home)
  assert.deepEqual(flat(r), [['2026-03-01', 607, 50, 400, 0, 0], ['2026-03-02', 2000, 15, 0, 0, 0]])
  assert.deepEqual(r.sessions.map((s) => [s.sid, s.title, s.proj]), [['s1', 'Plan the demo', null]])
})

test('Gemini 新版 .jsonl：同一条写多次只算一次，退回的照算；从旧文件接着聊的不重复；项目名来自 .project_root', async () => {
  const home = newHome(), f = tmp(home, 'demo', 'chats', 'session-2.jsonl')
  const m1 = said('m1', D1, tokens(1000))
  put(tmp(home, 'demo', '.project_root'), '/work/demo-app\n')
  put(tmp(home, 'demo', 'chats', 'session-2.json'), JSON.stringify({ ...meta('s2'), messages: [m1] }))
  put(f, rows(meta('s2'), user('u', [{ text: 'Write' }, { text: 'tests' }]), m1, { ...m1, toolCalls: [{ id: 't' }] }, said('m2', D1, null), said('m2', D1, tokens(300)), { $rewindTo: 'm2' }))
  assert.deepEqual(flat(await run(home)), [['2026-03-01', 1300, 30, 0, 0, 0]])
  appendFileSync(f, rows({ $set: { summary: 'Tests for the demo' } }, said('m3', D2, tokens(50)), { $set: { messages: [m1, said('m4', D2, tokens(7))] } }))
  const r = await run(home)
  assert.deepEqual(flat(r), [['2026-03-01', 1300, 30, 0, 0, 0], ['2026-03-02', 57, 30, 0, 0, 0]])
  assert.deepEqual(r.sessions.map((s) => [s.title, s.proj]), [['Tests for the demo', 'demo-app']])
})

test('Gemini 子代理：chats/<父会话>/ 下的并进父会话；日志文件不当会话；GEMINI_CLI_HOME 也读', async () => {
  const home = newHome(), other = newHome()
  put(tmp(home, 'demo', 'chats', 'session-3.jsonl'), rows(meta('s3', { kind: 'main' }), said('m1', D1, tokens(1000))))
  put(tmp(home, 'demo', 'chats', 's3', 'kid.jsonl'), rows(meta('kid', { kind: 'subagent' }), said('k1', D1, tokens(2000))))
  put(tmp(home, 'demo', 'logs.json'), '[]')
  put(tmp(other, 'demo', 'chats', 'session-4.jsonl'), rows(meta('s4'), said('m9', D1, tokens(4000))))
  process.env.GEMINI_CLI_HOME = other
  const r = await run(home)
  assert.equal(r.cells.reduce((n, c) => n + c[4], 0), 7000)
  assert.deepEqual(r.sessions.map((s) => s.sid).sort(), ['s3', 's4'])
})
