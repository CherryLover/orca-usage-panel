// 一个坏文件只丢它自己：没权限、失效的链接、列出来以后被删、解析器抛错、超大文件；修好以后补得回来。数据全是虚构的
import assert from 'node:assert/strict'
import { appendFileSync, chmodSync, closeSync, ftruncateSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, symlinkSync, writeFileSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, beforeEach, test } from 'node:test'
import { collect } from '../src/collect/main.mjs'
import { READERS } from '../src/collect/readers/index.mjs'
import { readNewLines } from '../src/collect/util.mjs'
import { mainView } from '../src/panel/views/main.js'
import { settingsView } from '../src/panel/views/settings.js'
import { useLang, WORDS } from '../src/shared/i18n.js'
import { createHistory } from '../src/worker/history.mjs'
import { buildReport } from '../src/worker/report.mjs'

beforeEach(() => { delete process.env.CLAUDE_CONFIG_DIR; delete process.env.GEMINI_CLI_HOME })
const homes = []
const newHome = () => { const h = mkdtempSync(join(tmpdir(), 'oup-bad-')); homes.push(h); return h }
after(() => homes.forEach((h) => rmSync(h, { recursive: true, force: true })))
const run = (home) => collect({ home, tz: 'UTC', cacheFile: join(home, 'cache.json'), quota: async () => null })
const put = (path, data) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, data) }
const cached = (home) => JSON.parse(readFileSync(join(home, 'cache.json'))).files
const out = (r, p = 'claude') => r.cells.filter((c) => c[2] === p).reduce((s, c) => s + c[5], 0)
const line = (id, n, more = {}) => JSON.stringify({ type: 'assistant', cwd: '/work/demo', requestId: 'r', timestamp: '2026-03-01T10:00:00Z', message: { id, model: 'claude-opus-5-5', usage: { input_tokens: 1, output_tokens: n } }, ...more }) + '\n'
const claude = (home, name) => join(home, '.claude', 'projects', 'p', `${name}.jsonl`)
// root 和 Windows 上 chmod 挡不住读取
const noChmod = { skip: (process.platform === 'win32' || process.getuid() === 0) && '这里的权限挡不住读取' }

test('没有读权限的文件：别的照算，算作少了 1 个；以前读到的还在，能读了就从原来的位置接着读', noChmod, async () => {
  const home = newHome(), f = claude(home, 'a')
  put(f, line('m1', 10))
  put(claude(home, 'b'), line('m2', 100))
  assert.equal(out(await run(home)), 110)
  const offset = cached(home)[f].offset
  appendFileSync(f, line('m3', 1000))
  put(claude(home, 'c'), line('m4', 10000)) // 从没读到过的
  chmodSync(f, 0); chmodSync(claude(home, 'c'), 0)
  for (let i = 0; i < 2; i++) {
    const bad = await run(home)
    assert.deepEqual([out(bad), bad.providers.claude.lost], [110, { n: 2, why: 'unreadable' }])
    assert.deepEqual([cached(home)[f].offset, claude(home, 'c') in cached(home)], [offset, false], '偏移不往前推，读不了的不进缓存')
  }
  chmodSync(f, 0o644); chmodSync(claude(home, 'c'), 0o644)
  const fixed = await run(home)
  assert.deepEqual([out(fixed), fixed.providers.claude.lost], [11110, null])
})

test('失效的链接算作少了 1 个；列出来以后被删掉的直接跳过，不算', async () => {
  const home = newHome()
  put(claude(home, 'a'), line('m1', 10))
  symlinkSync(join(home, 'nowhere.jsonl'), claude(home, 'link'))
  const r = await run(home)
  assert.deepEqual([out(r), r.providers.claude.lost], [10, { n: 1, why: 'unreadable' }])
  rmSync(claude(home, 'link'))
  const { files } = READERS.claude
  READERS.claude.files = (root) => [...files(root), join(root, 'projects', 'p', 'gone.jsonl')]
  try {
    const gone = await run(home)
    assert.deepEqual([out(gone), gone.providers.claude.lost], [10, null])
  } finally { READERS.claude.files = files }
})

const said = (id, n) => JSON.stringify({ id, type: 'gemini', timestamp: '2026-03-01T10:00:00Z', model: 'gemini-4-neon', tokens: { input: 1, output: n } }) + '\n'
test('解析器抛错：只丢这一个文件，读了一半的不留下；修好以后一条不多一条不少', async () => {
  const home = newHome(), f = join(home, '.gemini', 'tmp', 'demo', 'chats', 'session-1.jsonl')
  put(claude(home, 'a'), line('m1', 7))
  put(f, said('g1', 10))
  assert.equal(out(await run(home), 'gemini'), 10)
  const { offset } = cached(home)[f]
  const broken = said('g1', 10) + said('g2', 100) + '{"messages":5}\n'
  put(f, broken)
  for (let i = 0; i < 2; i++) {
    const bad = await run(home)
    assert.deepEqual([out(bad), out(bad, 'gemini'), bad.providers.gemini.lost], [7, 10, { n: 1, why: 'unreadable' }])
    assert.equal(cached(home)[f].offset, offset)
  }
  put(f, broken.replace('{"messages":5}\n', said('g3', 1000)))
  const fixed = await run(home)
  assert.deepEqual([out(fixed, 'gemini'), fixed.providers.gemini.lost], [1110, null])
})

test('记录里的项目、时间是怪东西，也不拖垮整台电脑', async () => {
  const home = newHome()
  put(claude(home, 'a'), line('m1', 10, { cwd: 123 }))
  put(claude(home, 'b'), line('m2', 100))
  put(join(home, '.dsh', 'sessions', 'x', 'y', 'session.v4.jsonl'), JSON.stringify({ type: 'assistant/message', time: 9e18, data: { message: { id: 'd1' }, usage: { inputTokens: 5 } } }) + '\n')
  assert.equal(out(await run(home)), 110)
})

test('Antigravity 的库读不出来：说少了 1 个，不当成 0，也不盖掉以前读到的；没有用量表的空库不算出错', async () => {
  const home = newHome(), f = join(home, '.gemini', 'antigravity', 'conversations', 'c1.db')
  mkdirSync(dirname(f), { recursive: true })
  const empty = new DatabaseSync(f)
  empty.exec('create table other (x)')
  empty.close()
  assert.equal((await run(home)).providers.antigravity.lost, null)
  put(f, 'not a database, just some text')
  for (let i = 0; i < 2; i++) assert.deepEqual((await run(home)).providers.antigravity.lost, { n: 1, why: 'bad-db' })
})

test('读不了的这一轮，历史里已经有的一点不少', noChmod, async () => {
  const home = newHome(), store = {}
  const history = createHistory({ keys: async () => Object.keys(store), get: async (k) => store[k], set: async (k, v) => { store[k] = v } })
  put(claude(home, 'a'), line('m1', 10))
  await history.save('local', await run(home))
  const before = structuredClone(store)
  rmSync(join(home, 'cache.json')) // 缓存也没了，这一轮真的什么都读不到
  chmodSync(claude(home, 'a'), 0)
  await history.save('local', await run(home))
  assert.deepEqual(store, before)
})

test('分块读：多字节字符和半行切在哪里都不坏，偏移停在最后一个完整的行后面', () => {
  const f = join(newHome(), 'x.jsonl')
  const lines = ['{"a":"你好，世界🙂"}', '', 'é'.repeat(9), '最后一行']
  const whole = Buffer.from(lines.join('\n') + '\n'), tail = Buffer.from('没写完的半行🙂').subarray(0, -2)
  writeFileSync(f, Buffer.concat([whole, tail]))
  const size = whole.length + tail.length
  for (let chunk = 1; chunk <= size + 1; chunk++) {
    const got = [...readNewLines(f, 0, size, chunk)]
    assert.deepEqual(got.flatMap((b) => b.lines), lines, `一块 ${chunk} 字节`)
    assert.equal(got.at(-1).offset, whole.length)
    for (const b of got) assert.equal(whole[b.offset - 1], 10, '每一块都停在换行后面')
  }
  assert.deepEqual([...readNewLines(f, whole.length, size, 4)], [], '只有半行：留到下次')
  appendFileSync(f, Buffer.concat([Buffer.from('🙂').subarray(-2), Buffer.from('\n')]))
  const rest = [...readNewLines(f, whole.length, size + 3, 4)]
  assert.deepEqual(rest.flatMap((b) => b.lines), ['没写完的半行🙂'])
})

// 稀疏文件：占的地方很小，读起来是真的 600 MB，超过 Node 一个字符串的上限（约 512 MB）
test('超过 512 MB 的文件照样读得完，别的文件不受影响', { timeout: 60_000 }, async () => {
  const home = newHome(), f = claude(home, 'huge'), MB = 1024 * 1024
  put(claude(home, 'a'), line('m1', 10))
  put(f, line('m2', 100))
  const fd = openSync(f, 'r+')
  ftruncateSync(fd, 600 * MB)
  for (let at = 20; at < 600; at += 20) writeSync(fd, '\n', at * MB)
  writeSync(fd, '\n' + line('m3', 1000), 600 * MB)
  closeSync(fd)
  const r = await run(home)
  assert.deepEqual([out(r), r.providers.claude.lost], [1110, null])
  appendFileSync(f, line('m4', 10000))
  assert.equal(out(await run(home)), 11110, '接着只读新增的')
})

test('面板：少了几个说得通，原因不一样时也不乱给办法；本机没读成不说「连接」', () => {
  const S = { tab: 'overview', care: true, range: 'all', unit: 'tok', offDev: {}, offSrc: {}, sync: { machines: [] } }
  const cells = [['2026-03-01', 1, 'claude', 'm', 5, 0, 0, 0, 0]]
  const of = (n, more) => buildReport({ price: () => null, tz: 'UTC', now: Date.parse('2026-03-01T12:00:00Z'), machines: [{ id: 'local', name: 'demo-pc', kind: 'local', status: 'ok', syncedAt: 1, summary: { machine: {}, orca: {}, providers: { claude: { status: 'ok', lost: { n, why: 'unreadable' } } }, cells, sessions: [], bots: [] }, ...more }] })
  const says = { zh: [/Claude 有 1 个会话文件读不出来，里面新的用量没算进来/, /Claude 有 3 个会话文件/], en: [/1 Claude session file couldn’t be read, so new usage in it isn’t counted/, /3 Claude session files couldn’t be read, so new usage in them isn’t counted/] }
  for (const lang of ['zh', 'en']) {
    useLang(lang)
    says[lang].forEach((re, i) => assert.match(mainView(of([1, 3][i]), S), re))
    const failed = of(1, { status: 'error', error: 'timeout' })
    for (const html of [settingsView(failed, S), mainView(failed, S)]) assert.doesNotMatch(html, /连不上，|连接失败|[Cc]an’t connect/)
    assert.ok(settingsView(failed, S).includes(WORDS[lang].readFailed))
    const remote = { ...failed, machines: failed.machines.map((m) => ({ ...m, local: false })) }
    assert.ok(settingsView(remote, S).includes(WORDS[lang].connectFailed))
  }
  useLang('zh')
})

test('同一个工具既有解不开的又有没权限的：合起来说少了几个，不只报第一种原因', noChmod, async () => {
  const home = newHome(), dir = join(home, '.codex', 'sessions')
  put(join(dir, 'rollout-a.jsonl.zst'), 'not zstd')
  put(join(dir, 'rollout-b.jsonl'), '{}\n')
  chmodSync(join(dir, 'rollout-b.jsonl'), 0)
  assert.deepEqual((await run(home)).providers.codex.lost, { n: 2, why: 'unreadable' })
})
