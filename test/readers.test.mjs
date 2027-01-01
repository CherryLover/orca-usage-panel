// 读取器和汇总：dsh（分帧、去重、子会话）、Claude 多行取最大、漏统计提示、DeepSeek 价格。数据全是虚构的
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { Transform } from 'node:stream'
import { after, test } from 'node:test'
import { zstdCompressSync } from 'node:zlib'
import { collect } from '../src/collect/main.mjs'
import { READERS } from '../src/collect/readers/index.mjs'
import { unreadTools } from '../src/collect/unread.mjs'
import { zstdLines } from '../src/collect/zstd.mjs'
import { settingsView } from '../src/panel/views/settings.js'
import { mainView } from '../src/panel/views/main.js'
import { useLang } from '../src/shared/i18n.js'
import { groupsOf, mergeMonth } from '../src/worker/history.mjs'
import { parseDeepSeek, parseOpenAI } from '../src/worker/price-sources.mjs'
import { createPriceBook } from '../src/worker/prices.mjs'
import { SNAPSHOT } from '../src/worker/price-snapshot.mjs'
import { buildReport } from '../src/worker/report.mjs'

const homes = []
const newHome = () => { const h = mkdtempSync(join(tmpdir(), 'oup-test-')); homes.push(h); return h }
after(() => homes.forEach((h) => rmSync(h, { recursive: true, force: true })))
const run = (home) => collect({ home, tz: 'UTC', cacheFile: join(home, 'cache.json'), quota: async () => null })
const put = (path, data) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, data) }
const at = (s) => Date.parse(s)
const sum = (r, p) => r.cells.filter((c) => c[2] === p).reduce((s, c) => c.slice(4).map((x, i) => x + s[i]), [0, 0, 0, 0, 0])

// ---- dsh ----
const frame = (...rows) => zstdCompressSync(rows.map((r) => JSON.stringify(r) + '\n').join(''))
const head = (id, extra = {}) => ({ type: 'session', version: 4, id, createdAt: at('2026-03-01T10:00:00Z'), cwd: '/work/demo-app', ...extra })
const reply = (id, time, u, model = 'deepseek-flash') => ({ type: 'assistant/message', seq: 1, time: at(time), data: { message: { id, source: { kind: 'llm', provider: 'demo', model } }, usage: { totalTokens: 0, ...u } } })
const U = { inputTokens: 100, outputTokens: 20, cacheReadTokens: 3000, cacheWriteTokens: 5, reasoningTokens: 8 }
const log = (home, id, v = 4) => join(home, '.dsh', 'sessions', '--work-demo--', id, `session.v${v}.jsonl.zstd`)

test('dsh：读全每一帧，四类互不重叠（推理已在输出里），压缩上下文也算，按记录时间归天', async () => {
  const home = newHome()
  put(log(home, 'a'), Buffer.concat([
    frame(head('a')),
    frame({ type: 'user/message', time: 1, data: { source: { kind: 'skill' }, content: [{ type: 'text', text: 'injected' }] } }, { type: 'user/message', time: 1, data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'Fix the login page' }] } }),
    frame(reply('m1', '2026-03-01T23:59:00Z', U)),
    frame({ type: 'compaction/summary', time: at('2026-03-02T00:01:00Z'), data: { compactionId: 'c1', model: 'deepseek-flash', usage: { inputTokens: 10, outputTokens: 2, totalTokens: 12 } } }),
    frame({ type: 'assistant/attempt', time: at('2026-03-02T00:02:00Z'), data: { stream: [{ chunk: { usage: { totalTokens: 0 } } }] } })
  ]))
  const r = await run(home)
  assert.equal(r.providers.dsh.status, 'ok')
  assert.deepEqual(r.cells, [['2026-03-01', 23, 'dsh', 'deepseek-flash', 100, 20, 3000, 5, 0], ['2026-03-02', 0, 'dsh', 'deepseek-flash', 10, 2, 0, 0, 0]])
  assert.deepEqual(r.sessions.map((s) => [s.title, s.proj, s.sid]), [['Fix the login page', 'demo-app', 'a']])
})

test('dsh：分叉和子会话抄来的记录只算一次，子代理（多层）并进最上层的会话', async () => {
  const home = newHome()
  const m1 = reply('m1', '2026-03-01T11:00:00Z', U)
  const late = { createdAt: at('2026-03-01T12:00:00Z') }
  put(log(home, 'z-root'), frame(head('z-root'), { type: 'session/title', time: 1, data: { title: 'Main task' } }, m1))
  put(log(home, 'z-root', 3), frame(head('z-root'), m1)) // 升级格式留下的旧文件
  put(log(home, 'b-sub'), frame(head('b-sub', { ...late, origin: 'subagent', delegationDepth: 1, parentSession: 'z-root' }), { type: 'session/title', time: 1, data: { title: 'Sub task' } }, m1, reply('m2', '2026-03-01T12:10:00Z', U)))
  put(log(home, 'a-subsub'), frame(head('a-subsub', { ...late, origin: 'subagent', delegationDepth: 2, parentSession: 'b-sub' }), reply('m3', '2026-03-01T12:20:00Z', U)))
  put(log(home, 'a-fork'), frame(head('a-fork', { ...late, parentSession: 'z-root' }), m1, reply('m4', '2026-03-01T13:00:00Z', U)))
  const r = await run(home)
  assert.deepEqual(sum(r, 'dsh'), [400, 80, 12000, 20, 0])
  const of = Object.fromEntries(r.sessions.map((s) => [s.sid, [s.title, s.days['2026-03-01'][0]]]))
  assert.deepEqual(of, { 'z-root': ['Main task', 300], 'a-fork': [null, 100] })
})

test('dsh：只读新增的帧；写了一半的帧下次再算；文件整个重写就从头读，不重复', async () => {
  const home = newHome()
  const f = log(home, 'a')
  const [one, two] = [frame(head('a'), reply('m1', '2026-03-01T11:00:00Z', U)), frame(reply('m2', '2026-03-01T12:00:00Z', U))]
  put(f, Buffer.concat([one, two.subarray(0, 9)]))
  assert.equal(sum(await run(home), 'dsh')[0], 100)
  assert.equal(JSON.parse(readFileSync(join(home, 'cache.json'))).files[f].offset, one.length)
  appendFileSync(f, two.subarray(9))
  assert.equal(sum(await run(home), 'dsh')[0], 200)
  put(f, Buffer.concat([frame(head('a'), { type: 'x', data: 'y'.repeat(50) }), one, two, frame(reply('m3', '2026-03-01T13:00:00Z', U))]))
  assert.equal(sum(await run(home), 'dsh')[0], 300)
})

test('dsh：各种帧头都量得准（大帧、不压缩的块、可跳过的帧）', () => {
  const home = newHome()
  const noise = Array.from({ length: 300000 }, (_, i) => String.fromCharCode(33 + ((i * 7919 + (i >> 3) * 31) % 90))).join('').replace(/["\\]/g, '_')
  const skip = Buffer.from([0x50, 0x2a, 0x4d, 0x18, 3, 0, 0, 0, 1, 2, 3])
  const data = Buffer.concat([frame({ n: noise }), skip, frame({ z: 'a'.repeat(500000) }), frame({ s: 1 })])
  const f = log(home, 'a')
  put(f, data)
  const [got] = READERS.dsh.readNew(f, 0, data.length)
  assert.equal(got.offset, data.length)
  assert.deepEqual(got.lines.map((l) => Object.keys(JSON.parse(l))[0]), ['n', 'z', 's'])
})

// ---- Claude ----
const line = (id, ts, out, extra = {}) => JSON.stringify({ type: 'assistant', sessionId: 's', cwd: '/work/demo-app', requestId: 'r', timestamp: ts, message: { id, model: 'claude-opus-5-5', usage: { input_tokens: 10, output_tokens: out, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0 } }, ...extra }) + '\n'

test('Claude：同一条消息取输出最大的那行，只算一次，跨文件、跨零点都算在第一次出现的那天', async () => {
  const home = newHome()
  const dir = join(home, '.claude', 'projects', 'p')
  put(join(dir, 'a.jsonl'), line('m1', '2026-03-01T23:59:59Z', 3))
  const before = await run(home)
  appendFileSync(join(dir, 'a.jsonl'), line('m1', '2026-03-02T00:00:01Z', 500) + line('m1', '2026-03-02T00:00:02Z', 200))
  put(join(dir, 'b.jsonl'), line('m1', '2026-03-02T00:00:01Z', 500))
  const now = await run(home)
  assert.deepEqual(now.cells, [['2026-03-01', 23, 'claude', 'claude-opus-5-5', 10, 500, 1000, 0, 0]])
  // 以前存下的少算的历史会被换成新的，也不会在第二天多出一份
  const month = mergeMonth(groupsOf(before)['2026-03'], groupsOf(now)['2026-03'])
  assert.deepEqual(Object.keys(month), ['2026-03-01|claude'])
  assert.equal(month['2026-03-01|claude'].c[0][3], 500)
})

// ---- 漏统计提示 ----
test('漏统计提示：只认会话文件；只装了的、有读取器的不报；将来的修改时间不当真', async () => {
  const home = newHome()
  const touch = (p, when) => { put(join(home, p), 'x'); utimesSync(join(home, p), when / 1000, when / 1000) }
  const t = at('2026-02-03T00:00:00Z')
  touch('.zcode/cli/db/db.sqlite', t)
  touch('.qoder/projects/p/s.jsonl', t)
  touch('.qoder/projects/p/t.jsonl', Date.now() + 1e10)
  touch('.kiro/sessions/h/sess_1/session.json', t)
  touch('.openclaw/agents/main/sessions/x.jsonl', t)
  touch('.cline/data/sessions/k/k.json', t)
  touch('.copilot/session-state/u.lock', t) // 只有锁文件
  touch('.cursor/projects/p/settings.json', t)
  touch('.omp/agent/extensions/x.ts', t)
  const got = unreadTools(home, READERS)
  assert.deepEqual(got, { zcode: t, qoder: t, kiro: t, openclaw: t, cline: t })
  assert.equal(unreadTools(home, { qoder: 1 }).qoder, undefined)
  const r = await run(home)
  assert.deepEqual(r.providers.qoder, { status: 'no-reader', orcaSessions: 0, last: t })
  assert.equal(r.cells.length, 0)
})

const today = new Date().toISOString().slice(0, 10)
const machine = (id, tools, cells = [[today, 0, 'claude', 'm', 5e6, 0, 0, 0, 0]]) => ({ id, name: id, kind: id === 'local' ? 'local' : 'remote', status: 'ok', syncedAt: 1, summary: { machine: {}, orca: { catalog: {} }, sessions: [], bots: [], cells, providers: { claude: { status: 'ok', orcaSessions: 1 }, ...Object.fromEntries(tools.map((id, i) => [id, { status: 'no-reader', orcaSessions: 0, last: at('2026-02-03T00:00:00Z') - i }])) } } })
const S = { tab: 'overview', range: 'today', unit: 'tok', lang: 'auto', offDev: {}, offSrc: {}, srcOpen: true, kind: 'all', sortBy: 'use', sortDir: -1, sync: { syncing: false, machines: [] } }

test('漏统计提示：写明设备和工具，两种语言；取消勾选、筛掉设备、额度页不显示；不混进来源筛选', () => {
  const machines = [machine('local', ['opencode', 'grok', 'kiro', 'gemini', 'hermes']), machine('env:b', ['openclaw'])]
  const report = (excluded = {}) => buildReport({ machines, price: () => null, tz: 'UTC', excluded })
  const R = report()
  useLang('zh')
  const zh = mainView(R, S)
  assert.match(zh, /local · 还没算进来：OpenCode、Grok、Kiro、Gemini 等 5 个工具/)
  assert.match(zh, /env:b · 还没算进来：OpenClaw</)
  assert.doesNotMatch(zh, /data-act="src" data-v="grok"/)
  assert.match(settingsView(R, S), /记录更新于/)
  useLang('en')
  assert.match(mainView(R, S), /Not counted yet: OpenCode, Grok, Kiro, Gemini and 1 more/)
  const off = [mainView(R, { ...S, tab: 'quota' }), mainView(R, { ...S, offDev: { local: true, 'env:b': true } }), mainView(report({ 'p:openclaw': true, 'p:opencode': true, 'p:grok': true, 'p:kiro': true, 'p:gemini': true, 'p:hermes': true }), S)]
  for (const html of off) assert.doesNotMatch(html, /Not counted yet/)
  // 一个 Token 都没有的时候更要说
  assert.match(mainView(buildReport({ machines: [machine('local', ['grok'], [])], price: () => null, tz: 'UTC' }), S), /Not counted yet: Grok/)
  useLang('zh')
})

test('漏统计提示：OpenCode 在 Orca 里叫 opencode2，和 opencode 算同一个工具，只出现一次', () => {
  const both = machine('local', ['opencode', 'opencode2'])
  both.summary.providers.opencode2 = { status: 'no-reader', orcaSessions: 21, last: null }
  const onlyOrca = machine('env:b', ['opencode2'])
  const R = buildReport({ machines: [both, onlyOrca], price: () => null, tz: 'UTC' })
  const tools = R.providers.filter((p) => /opencode/i.test(p.id + p.name))
  assert.deepEqual(tools.map((p) => [p.id, p.name, p.status, p.orcaSessions, p.machines]), [['opencode', 'OpenCode', 'no-reader', 21, ['local', 'env:b']]])
  for (const lang of ['zh', 'en']) {
    useLang(lang)
    const [main, settings] = [mainView(R, S), settingsView(R, S)]
    assert.equal(main.match(/OpenCode/g).length, 2) // 两台设备各一行
    assert.equal(settings.match(/data-v="p:opencode[^"]*"/g).length, 1)
    assert.doesNotMatch(main + settings, /opencode2/)
  }
  const off = buildReport({ machines: [both], price: () => null, tz: 'UTC', excluded: { 'p:opencode': true } })
  assert.doesNotMatch(mainView(off, S), /OpenCode/)
})

test('漏统计提示检查的目录，两份 README 都写了', () => {
  const src = readFileSync(new URL('../src/collect/unread.mjs', import.meta.url), 'utf8')
  const dirs = [...src.matchAll(/\['(\.[^']+)', \d/g)].map((m) => m[1])
  assert.ok(dirs.length > 15)
  for (const name of ['README.md', 'README.zh-CN.md']) {
    const text = readFileSync(new URL(`../${name}`, import.meta.url), 'utf8')
    for (const d of dirs) assert.ok([d, dirname(d)].some((x) => text.includes(`\`~/${x}/`)), `${name}: ${d}`)
    assert.ok(text.includes('~/.dsh/sessions/'), name)
  }
})

// ---- 价格 ----
test('DeepSeek 价格页：取高峰价，旧名按 Flash 计费；和内置快照一致。OpenAI 带上缓存写', () => {
  const md = '| MODEL | MODEL | MODEL | deepseek-flash(1) | deepseek-v4-pro |\n| --- | --- | --- | --- | --- |\n| PRICING(2) | 1M INPUT TOKENS / (CACHE HIT) | OFF-PEAK | $0.003 | $0.022 |\n| PRICING(2) | 1M INPUT TOKENS / (CACHE HIT) | PEAK | $0.006 | $0.044 |\n| PRICING(2) | 1M INPUT TOKENS / (CACHE MISS) | PEAK | $0.3 | $1.32 |\n| PRICING(2) | 1M OUTPUT TOKENS | PEAK | $1.2 | $3.96 |'
  const t = parseDeepSeek(md)
  for (const id of ['deepseek-flash', 'deepseek-v4-flash', 'deepseek-v4-pro']) assert.deepEqual(t[id], SNAPSHOT[id], id)
  assert.deepEqual(parseDeepSeek('nothing'), {})
  const o = parseOpenAI('Standard pricing data\n| Model | Short context input | Short context output | Short context cached input | Short context 30m write | Long context 30m write |\n| --- | --- | --- | --- | --- | --- |\n| gpt-x | $2 | $10 | $0.1 | $2.5 | $5 |\n| gpt-y | $5 | $30 | $0.5 | - | - |')
  assert.deepEqual([o['gpt-x'].cw5, o['gpt-y'].cw5], [2.5, null])
})

test('内置快照：MiniMax 和 OpenCode 免费模型的缺失价格', async () => {
  const price = await createPriceBook({ get: async () => undefined, set: async () => {} }).resolver()
  for (const [model, want] of [['MiniMax-M4', [0.8, 3.1, 0.05]], ['MiniMax-M3.1-Flash', [0.15, 0.6, 0.015]], ['MiniMax-M4-Highspeed', [1.6, 6.2, 0.1]], ['opencode/minimax-m3.1-flash-free', [0, 0, 0]], ['opencode/deepseek-v4.1-flash-free', [0, 0, 0]]]) {
    const p = price(model)
    assert.equal(p.src, 'snapshot', model)
    assert.deepEqual([p.in, p.out, p.cr], want, model)
    assert.equal(p.exact, true, model)
  }
  assert.deepEqual(['claude-opus-5', 'deepseek-flash', 'MiniMax-M4'].map((m) => price(m).label), ['2026-12-20', '2026-12-23', '2026-12-24'], '日期是各自核对的那天')
})

test('升级后多出来的价格来源马上拉一次，官方价压过第三方转售价；拉失败的不反复重试', async () => {
  const third = { 'deepseek-flash': { in: 0.4, out: 1.6, cr: 0.01 } }
  const saved = { 'prices.fetched': { at: Date.now(), tables: { anthropic: {}, openai: {}, google: {}, xai: {}, litellm: third, modelsdev: {} }, errors: {} } }
  const store = { get: async (k) => saved[k], set: async (k, v) => { saved[k] = v } }
  const page = '| MODEL | MODEL | MODEL | deepseek-flash(1) |\n| --- | --- | --- | --- |\n| P | 1M INPUT TOKENS / (CACHE HIT) | PEAK | $0.006 |\n| P | 1M INPUT TOKENS / (CACHE MISS) | PEAK | $0.3 |\n| P | 1M OUTPUT TOKENS | PEAK | $1.2 |'
  const fetch = async (url) => ({ ok: url.includes('deepseek'), status: 503, text: async () => page, json: async () => ({}) })
  const book = createPriceBook(store, { fetch })
  assert.equal(await book.autoRefresh(['deepseek-flash']), true)
  const p = (await book.resolver())('deepseek-flash')
  assert.deepEqual([p.src, p.in, p.label], ['deepseek', 0.3, 'deepseek.com'])
  assert.equal(await book.autoRefresh(['deepseek-flash']), false)
  delete saved['prices.fetched'].tables.deepseek
  saved['prices.fetched'].errors = { deepseek: 'HTTP 503' }
  assert.equal(await createPriceBook(store, { fetch }).autoRefresh(['deepseek-flash']), false)
})

test('路由出来的模型名（auto-…）没有单价，不套用公开表里叫 auto 的 0 元', async () => {
  const saved = { 'prices.fetched': { at: Date.now(), tables: { modelsdev: { auto: { in: 0, out: 0, cr: null } } } } }
  const price = await createPriceBook({ get: async (k) => saved[k], set: async () => {} }).resolver()
  assert.equal(price('group/auto-deepseek-flash'), null)
  assert.equal(price('deepseek-flash-preview').via, 'deepseek-flash')
})

// ---- Codex 压缩过的会话 ----
const count = (time, input, cached, output, last) => ({ timestamp: time, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output }, ...(last ? { last_token_usage: { input_tokens: last[0], cached_input_tokens: last[1], output_tokens: last[2] } } : {}) } } })
const codexLines = (sid, ...counts) => [{ timestamp: '2026-03-01T10:00:00Z', type: 'session_meta', payload: { id: sid, cwd: '/work/demo-app' } }, { timestamp: '2026-03-01T10:00:00Z', type: 'turn_context', payload: { model: 'gpt-demo' } }, ...counts].map((o) => JSON.stringify(o) + '\n').join('')
const FIRST = count('2026-03-01T11:00:00Z', 1000, 600, 50)
const MORE = count('2026-03-02T11:00:00Z', 1500, 900, 80)
const rollout = (home, dir = 'sessions/2026/03/01') => join(home, '.codex', dir, 'rollout-2026-03-01T10-00-00-aaaa.jsonl')
const touch = (f, time) => utimesSync(f, new Date(time), new Date(time))

test('Codex：压缩前后数字一样，变成压缩文件、再解开接着聊，都不重复算', async () => {
  const home = newHome()
  const f = rollout(home)
  put(f, codexLines('aaaa', FIRST))
  const before = await run(home)
  assert.deepEqual(sum(before, 'codex'), [400, 50, 600, 0, 0])
  put(f + '.zst', zstdCompressSync(readFileSync(f)))
  touch(f, '2026-03-05T00:00:00Z'); touch(f + '.zst', '2026-03-05T00:00:00Z')
  assert.deepEqual((await run(home)).cells, before.cells, '两份都在，只算一份')
  rmSync(f)
  assert.deepEqual((await run(home)).cells, before.cells, '只剩压缩的')
  assert.deepEqual((await run(home)).cells, before.cells, '从缓存读')
  put(f, codexLines('aaaa', FIRST, MORE))
  const after = await run(home)
  assert.deepEqual(sum(after, 'codex'), [600, 80, 900, 0, 0], '原文件更新，用原文件')
  assert.equal(after.providers.codex.files, 1)
  touch(f, '2026-03-05T00:00:00Z')
  put(f + '.zst', zstdCompressSync(codexLines('aaaa', FIRST, MORE, count('2026-03-03T11:00:00Z', 1600, 900, 90))))
  assert.deepEqual(sum(await run(home), 'codex'), [700, 90, 900, 0, 0], '压缩的更新，用压缩的')
  put(rollout(home, 'archived_sessions') + '.zst', zstdCompressSync(codexLines('aaaa', FIRST)))
  assert.equal((await run(home)).providers.codex.files, 1, '归档目录里的同名会话也是同一个')
})

test('Codex：压缩文件坏了不拖垮别的，不进缓存，修好就能读；面板写明少了几个', async () => {
  const home = newHome()
  const f = rollout(home) + '.zst'
  const good = zstdCompressSync(codexLines('aaaa', FIRST))
  put(f, good.subarray(0, 60))
  put(rollout(home).replace('aaaa', 'bbbb'), codexLines('bbbb', FIRST))
  const r = await run(home)
  assert.deepEqual(r.providers.codex.lost, { n: 1, why: 'bad-zstd' })
  assert.deepEqual(sum(r, 'codex'), [400, 50, 600, 0, 0])
  put(f, good)
  const fixed = await run(home)
  assert.equal(fixed.providers.codex.lost, null)
  assert.deepEqual(sum(fixed, 'codex'), [800, 100, 1200, 0, 0])

  for (const [lang, why, says] of [['zh', 'no-zstd', /Codex 有 1 个压缩过的会话没算进来.*zstd/], ['en', 'no-zstd', /1 compressed Codex session isn’t counted.*zstd/], ['zh', 'bad-zstd', /Codex 有 1 个压缩过的会话读不出来/], ['en', 'bad-zstd', /1 compressed Codex session couldn’t be read/]]) {
    useLang(lang)
    r.providers.codex.lost.why = why
    const R = buildReport({ machines: [{ id: 'local', name: 'demo-pc', kind: 'local', status: 'ok', summary: r }], price: () => null, tz: 'UTC' })
    const S = { tab: 'overview', care: true, range: 'all', unit: 'tok', offDev: {}, offSrc: {}, sync: { machines: [] } }
    assert.match(mainView(R, S), says)
    assert.doesNotMatch(mainView(R, { ...S, offDev: { local: true } }), says)
  }
  useLang('zh')
})

test('解压：没有 Node 自带的就用系统命令，都没有报 no-zstd；多帧、跨块的行、超长的行都对', async () => {
  const f = join(newHome(), 'x.zst')
  const long = 'x'.repeat(17 * 1024 * 1024)
  writeFileSync(f, Buffer.concat([zstdCompressSync(`甲\n${'字'.repeat(200000)}\n`), zstdCompressSync(`${long}\n乙`)]))
  const read = async (opt) => { const out = []; await zstdLines(f, (l) => out.push(...l.map((x) => x.length > 9 ? x.length : x)), opt); return out }
  assert.deepEqual(await read(), ['甲', 200000, '乙'])
  await assert.rejects(read({ native: null, cli: 'no-such-zstd' }), { code: 'no-zstd' })
  // 自带的靠不住（早期版本只解第一帧、截断不报错）就当它没有：这个假的什么都解不出来也不报错
  const flawed = () => new Transform({ transform(chunk, enc, done) { done() } })
  await assert.rejects(read({ native: flawed, cli: 'no-such-zstd' }), { code: 'no-zstd' })
  const cli = spawnSync('zstd', ['--version'])
  if (cli.error) return
  assert.deepEqual(await read({ native: null }), ['甲', 200000, '乙'])
  assert.deepEqual(await read({ native: flawed }), ['甲', 200000, '乙'])
})

// ---- Codex 继承累计基线 ----
test('Codex：正常首轮、旧版分叉子代理、分页续接与缺少 last_token_usage 都只算本会话真实增量', async () => {
  const home = newHome()
  const write = (name, rows) => put(join(home, '.codex', 'sessions', '2026', '08', '12', `rollout-2026-08-12T00-00-00-${name}.jsonl`), rows.map((o) => JSON.stringify(o) + '\n').join(''))

  // 1) 正常会话首轮（total === last）
  write('normal', [
    { timestamp: '2026-08-12T01:00:00Z', type: 'session_meta', payload: { id: '00000000-0000-7000-8000-000000000101', cwd: '/work/demo-app' } },
    { timestamp: '2026-08-12T01:00:01Z', type: 'turn_context', payload: { model: 'gpt-normal' } },
    count('2026-08-12T01:00:02Z', 20000, 6000, 150, [20000, 6000, 150]),
    count('2026-08-12T01:00:05Z', 25000, 9000, 200, [5000, 3000, 50])
  ])

  // 2) 旧版分叉子代理：首条 token_count 早于 turn_context、继承 563M、last 全 0，且后续真实增量与首条同时间戳
  const sameTs = '2026-08-12T02:00:00Z'
  write('legacy-fork', [
    { timestamp: sameTs, type: 'session_meta', payload: { id: '00000000-0000-7000-8000-000000000102', cwd: '/work/demo-app', forked_from_id: '00000000-0000-7000-8000-000000000101', source: { subagent: { thread_spawn: { depth: 1 } } }, cli_version: '0.146.0-alpha.9.2' } },
    count(sameTs, 562471558, 553337856, 569229, [0, 0, 0]),
    count(sameTs, 562471558, 553337856, 569229, [0, 0, 0]),
    count(sameTs, 562496760, 553362176, 569340, [25202, 24320, 111]),
    { timestamp: sameTs, type: 'turn_context', payload: { model: 'gpt-legacy-fork' } },
    count(sameTs, 562596760, 553460176, 569400, [100000, 98000, 60])
  ])

  // 3a) 带 forked_from_id 的分叉会话：首条同时含继承累计与首轮真实 last_token_usage
  write('fork-with-last', [
    { timestamp: '2026-08-12T03:00:00Z', type: 'session_meta', payload: { id: '00000000-0000-7000-8000-000000000103', cwd: '/work/demo-app', forked_from_id: '00000000-0000-7000-8000-000000000101' } },
    { timestamp: '2026-08-12T03:00:01Z', type: 'turn_context', payload: { model: 'gpt-fork-last' } },
    count('2026-08-12T03:00:02Z', 100000000, 90000000, 500000, [20000, 18000, 100]),
    count('2026-08-12T03:00:05Z', 100030000, 90025000, 500250, [30000, 25000, 250])
  ])

  // 3b) 无 forked_from_id 的分页续接分卷（history_mode: 'paginated'）
  write('paginated-cont', [
    { timestamp: '2026-08-12T04:00:00Z', type: 'session_meta', payload: { id: '00000000-0000-7000-8000-000000000104', cwd: '/work/demo-app', history_mode: 'paginated', history_base: { kind: 'page' } } },
    { timestamp: '2026-08-12T04:00:01Z', type: 'turn_context', payload: { model: 'gpt-paginated' } },
    count('2026-08-12T04:00:02Z', 400300000, 390290000, 801000, [300000, 290000, 1000]),
    count('2026-08-12T04:00:05Z', 400620000, 390600000, 801500, [320000, 310000, 500])
  ])

  // 4) 缺少 last_token_usage + 前置全 0 事件 + cached > input 防负值
  write('minimal-edge', [
    { timestamp: '2026-08-12T05:00:00Z', type: 'session_meta', payload: { id: '00000000-0000-7000-8000-000000000105', cwd: '/work/demo-app' } },
    { timestamp: '2026-08-12T05:00:01Z', type: 'turn_context', payload: { model: 'gpt-minimal' } },
    count('2026-08-12T05:00:02Z', 1000, 1200, 10),
    count('2026-08-12T05:00:03Z', 1500, 1200, 30)
  ])
  write('leading-zero', [
    { timestamp: '2026-08-12T06:00:00Z', type: 'session_meta', payload: { id: '00000000-0000-7000-8000-000000000106', cwd: '/work/demo-app' } },
    { timestamp: '2026-08-12T06:00:01Z', type: 'turn_context', payload: { model: 'gpt-zero' } },
    count('2026-08-12T06:00:02Z', 0, 0, 0, [0, 0, 0]),
    count('2026-08-12T06:00:03Z', 500000, 400000, 1000, [1000, 800, 20])
  ])

  const r = await run(home)
  const byModel = Object.fromEntries(r.cells.map((c) => [c[3], c.slice(4)]))
  assert.deepEqual(byModel['gpt-normal'], [16000, 200, 9000, 0, 0])
  assert.deepEqual(byModel['?'], [882, 111, 24320, 0, 0])
  assert.deepEqual(byModel['gpt-legacy-fork'], [2000, 60, 98000, 0, 0])
  assert.deepEqual(byModel['gpt-fork-last'], [7000, 350, 43000, 0, 0])
  assert.deepEqual(byModel['gpt-paginated'], [20000, 1500, 600000, 0, 0])
  assert.deepEqual(byModel['gpt-minimal'], [300, 30, 1200, 0, 0])
  assert.deepEqual(byModel['gpt-zero'], [200, 20, 800, 0, 0])
})

test('Codex：增量 tail 续读按正常差分，升级后旧缓存（无 wal 戳）在 .zst 和增长中的 .jsonl 上都会失效重读', async () => {
  const home = newHome()
  const cacheFile = join(home, 'cache.json')
  const zstFile = join(home, '.codex', 'archived_sessions', 'rollout-2026-08-12T07-00-00-zst1.jsonl.zst')
  const liveFile = join(home, '.codex', 'sessions', '2026', '08', '12', 'rollout-2026-08-12T08-00-00-live1.jsonl')
  const toLines = (rows) => rows.map((o) => JSON.stringify(o) + '\n').join('')

  put(zstFile, zstdCompressSync(toLines([
    { timestamp: '2026-08-12T07:00:00Z', type: 'session_meta', payload: { id: '00000000-0000-7000-8000-000000000201', cwd: '/work/demo-app' } },
    { timestamp: '2026-08-12T07:00:01Z', type: 'turn_context', payload: { model: 'gpt-zst' } },
    count('2026-08-12T07:00:02Z', 500000000, 490000000, 100000, [0, 0, 0]),
    count('2026-08-12T07:00:03Z', 500020000, 490015000, 100050, [20000, 15000, 50])
  ])))
  const liveInitial = toLines([
    { timestamp: '2026-08-12T08:00:00Z', type: 'session_meta', payload: { id: '00000000-0000-7000-8000-000000000202', cwd: '/work/demo-app' } },
    { timestamp: '2026-08-12T08:00:01Z', type: 'turn_context', payload: { model: 'gpt-live' } },
    count('2026-08-12T08:00:02Z', 200000000, 190000000, 50000, [10000, 8000, 20])
  ])
  put(liveFile, liveInitial + toLines([count('2026-08-12T08:00:03Z', 200025000, 190020000, 50040, [15000, 12000, 20])]))

  // 预置旧版本缓存（缺少 wal 字段，且 liveFile 的 old.size 小于当前文件大小）
  const zs = statSync(zstFile)
  put(cacheFile, JSON.stringify({
    v: 1,
    files: {
      [zstFile]: { size: zs.size, mtime: Math.floor(zs.mtimeMs), st: { sid: 's1', proj: '/work/demo-app', title: null, last: [10000000, 100000, 490000000], entries: [[null, at('2026-08-12T07:00:02Z'), 'gpt-zst', 10000000, 100000, 490000000, 0, 0]] } },
      [liveFile]: { size: Buffer.byteLength(liveInitial), mtime: 1, offset: Buffer.byteLength(liveInitial), st: { sid: 's2', proj: '/work/demo-app', title: null, last: [10000000, 50000, 190000000], entries: [[null, at('2026-08-12T08:00:02Z'), 'gpt-live', 10000000, 50000, 190000000, 0, 0]] } }
    }
  }))

  const r1 = await run(home)
  const m1 = Object.fromEntries(r1.cells.map((c) => [c[3], c.slice(4)]))
  assert.deepEqual(m1['gpt-zst'], [5000, 50, 15000, 0, 0])
  assert.deepEqual(m1['gpt-live'], [7000, 60, 28000, 0, 0])
  const c1 = JSON.parse(readFileSync(cacheFile, 'utf8'))
  assert.equal(c1.files[zstFile].wal, 'v2')
  assert.equal(c1.files[liveFile].wal, 'v2')

  // 缓存戳已匹配：未变时不重读，追加新行时正常增量 resume
  const s1 = statSync(cacheFile)
  await new Promise((r) => setTimeout(r, 25))
  assert.deepEqual((await run(home)).cells, r1.cells)
  assert.equal(statSync(cacheFile).mtimeMs, s1.mtimeMs)
  appendFileSync(liveFile, toLines([count('2026-08-12T08:00:05Z', 200040000, 190032000, 50070, [15000, 12000, 30])]))
  const r2 = await run(home)
  const m2 = Object.fromEntries(r2.cells.map((c) => [c[3], c.slice(4)]))
  assert.deepEqual(m2['gpt-live'], [10000, 90, 40000, 0, 0])
})
