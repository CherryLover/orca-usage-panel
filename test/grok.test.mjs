// Grok 读取器：按模型分轮、分叉去重、子代理不重复算、只读新增、价格。数据全是虚构的
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, beforeEach, test } from 'node:test'
import { collect } from '../src/collect/main.mjs'
import { parseXai } from '../src/worker/price-sources.mjs'
import { createPriceBook } from '../src/worker/prices.mjs'

const homes = []
const newHome = () => { const h = mkdtempSync(join(tmpdir(), 'oup-grok-')); homes.push(h); return h }
beforeEach(() => { delete process.env.GROK_HOME })
after(() => homes.forEach((h) => rmSync(h, { recursive: true, force: true })))
const run = (home) => collect({ home, tz: 'UTC', cacheFile: join(home, 'cache.json'), quota: async () => null })
const put = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text) }
const T = Date.parse('2026-03-01T10:00:00Z'), MIN = 60_000

const ev = (sid, at, update) => JSON.stringify({ timestamp: Math.floor(at / 1000), method: '_x.ai/session/update', params: { sessionId: sid, update, _meta: { eventId: `e-${at}`, agentTimestampMs: at } } }) + '\n'
const use = (input, cached, out, more = {}) => ({ inputTokens: input, cachedReadTokens: cached, cacheCreationTokens: 0, outputTokens: out, reasoningTokens: 1, totalTokens: input + out, modelCalls: 1, costUsdTicks: 5, ...more })
const turn = (sid, at, prompt, models) => ev(sid, at, { sessionUpdate: 'turn_completed', prompt_id: prompt, stop_reason: 'end_turn', ...(models && { usage: { ...use(1, 0, 1), modelUsage: models } }) })
const spawn = (sid, at, child, prompt) => ev(sid, at, { sessionUpdate: 'subagent_spawned', subagent_id: child, parent_session_id: sid, parent_prompt_id: prompt, child_session_id: child })
const finish = (sid, at, child) => ev(sid, at, { sessionUpdate: 'subagent_finished', subagent_id: child, child_session_id: child, status: 'completed' })
const dir = (home, sid) => join(home, '.grok', 'sessions', '%2Fwork%2Fdemo', sid)
const session = (home, sid, text, more = {}) => {
  put(join(dir(home, sid), 'summary.json'), JSON.stringify({ info: { id: sid, cwd: '/work/demo-app' }, created_at: new Date(T).toISOString(), generated_title: `Task ${sid}`, current_model_id: 'grok-x', ...more }))
  put(join(dir(home, sid), 'updates.jsonl'), text)
}

test('Grok：缓存从输入里拆出来，推理不另加；一轮用了两个模型就分开；没有用量的轮次不算', async () => {
  const home = newHome()
  session(home, 'a', turn('a', T, 'p1', { 'grok-x': use(1000, 700, 50, { cacheCreationTokens: 100 }), 'grok-y': use(10, 0, 5) }) + turn('a', T + MIN, 'p2') + turn('a', T + 24 * 60 * MIN, 'p3', { 'grok-x': use(20, 0, 4) }))
  const r = await run(home)
  assert.equal(r.providers.grok.status, 'ok')
  assert.deepEqual(r.cells, [['2026-03-01', 10, 'grok', 'grok-x', 200, 50, 700, 100, 0], ['2026-03-01', 10, 'grok', 'grok-y', 10, 5, 0, 0, 0], ['2026-03-02', 10, 'grok', 'grok-x', 20, 4, 0, 0, 0]])
  assert.deepEqual(r.sessions.map((s) => [s.sid, s.title, s.proj]), [['a', 'Task a', 'demo-app']])
})

test('Grok：分叉抄过去的轮次不重复算；写了一半的行留到下次，再读只加新的', async () => {
  const home = newHome()
  const first = turn('a', T, 'p1', { 'grok-x': use(2000, 0, 50) })
  session(home, 'a', first)
  session(home, 'b', first.replaceAll('"sessionId":"a"', '"sessionId":"b"') + turn('b', T + MIN, 'p2', { 'grok-x': use(3000, 0, 60) }), { session_kind: 'fork', parent_session_id: 'a', created_at: new Date(T + 1).toISOString() })
  const more = turn('a', T + 2 * MIN, 'p3', { 'grok-x': use(100, 0, 1) })
  const total = (r) => r.cells.reduce((n, c) => n + c[4], 0)
  assert.equal(total(await run(home)), 5000)
  appendFileSync(join(dir(home, 'a'), 'updates.jsonl'), more.slice(0, 50))
  assert.equal(total(await run(home)), 5000)
  appendFileSync(join(dir(home, 'a'), 'updates.jsonl'), more.slice(50))
  const r = await run(home)
  assert.equal(total(r), 5100)
  assert.deepEqual(r.sessions.map((s) => s.sid).sort(), ['a', 'b'], '分叉是另一个对话，不并进原来的')
})

test('Grok 子代理：并进父会话那一轮的只算一次；那一轮结束后才做完的、没有父会话记录的照算', async () => {
  const home = newHome()
  const kid = (sid, at, n, parent = 'a') => session(home, sid, turn(sid, at, `k-${sid}`, { 'grok-x': use(n, 0, 0) }), { session_kind: 'subagent', parent_session_id: parent })
  // in：同一轮里做完，父会话的 5000 已含它的 1000；late：那一轮结束后才做完；cut：那一轮被取消，没留下用量
  session(home, 'a', spawn('a', T, 'in', 'p1') + spawn('a', T + 1, 'late', 'p1') + finish('a', T + 5000, 'in') + turn('a', T + MIN, 'p1', { 'grok-x': use(5000, 0, 0) })
    + finish('a', T + 3 * MIN, 'late') + spawn('a', T + 4 * MIN, 'cut', 'p2') + finish('a', T + 5 * MIN, 'cut') + turn('a', T + 6 * MIN, 'p2'))
  kid('in', T + 4000, 1000); kid('late', T + 2 * MIN, 200); kid('cut', T + 4.5 * MIN, 30); kid('lone', T, 4, 'gone')
  const read = async () => { const r = await run(home); return [r.cells.reduce((n, c) => n + c[4], 0), r.sessions.map((s) => s.sid)] }
  assert.deepEqual(await read(), [5234, ['a']])
  assert.deepEqual(await read(), [5234, ['a']], '第二次走缓存，结果一样')
})

test('xAI 价格：分两档的取短的那一行；内部模型名套同系列的价', async () => {
  const md = '| Model | Context | Input / 1M tokens | Cached input / 1M tokens | Output / 1M tokens |\n| --- | --- | --- | --- | --- |\n| grok-9.1 (< 200k prompt tokens) | 1M | $2.00 | $0.50 | $6.00 |\n| grok-9.1 (≥ 200k prompt tokens) | 1M | $4.00 | $1.00 | $12.00 |\n'
  const table = parseXai(md)
  assert.deepEqual(table, { 'grok-9.1': { in: 2, out: 6, cr: 0.5, cw5: null, cw1h: null } })
  assert.deepEqual(parseXai('nothing'), {})
  const price = await createPriceBook({ get: async (k) => (k === 'prices.fetched' ? { at: Date.now(), tables: { xai: table } } : null), set: async () => {} }).resolver()
  const p = price('grok-9.1-build')
  assert.deepEqual([p.in, p.src, p.via], [2, 'xai', 'grok-9.1'])
})
