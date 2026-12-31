// 解析器和小工具的单元测试：价格页、终端分页、费用公式
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { readOrca, titleOf } from '../src/collect/orca-db.mjs'
import { decode, parsePage } from '../src/worker/channel.mjs'
import { createOpener, pluginKey } from '../src/worker/open-panel.mjs'
import { parseAnthropic, parseGoogle, parseOpenAI } from '../src/worker/price-sources.mjs'
import { createPriceBook, normalize } from '../src/worker/prices.mjs'
import { costOf } from '../src/worker/report.mjs'
import { gzipSync } from 'node:zlib'

test('Anthropic 价格表：名字转 id，按提示长度分档时取第一行', () => {
  const md = '| Model | Base input tokens | 5m cache writes | 1h cache writes | Cache hits and refreshes | Output tokens |\n| --- | --- | --- | --- | --- | --- |\n| Claude Opus 5.5 | $4 / MTok | $5 / MTok | $8 / MTok | $0.20 / MTok<sup>2</sup> | $20 / MTok |\n| Claude Haiku 5.5 (for prompts up to 100,000 tokens) | $0.10 / MTok | $0.125 / MTok | $0.20 / MTok | $0.01 / MTok | $0.50 / MTok |\n| Claude Haiku 5.5 (for prompts over 100,000 tokens) | $0.50 / MTok | $0.625 / MTok | $1 / MTok | $0.05 / MTok | $2.50 / MTok |'
  const t = parseAnthropic(md)
  assert.deepEqual(t['claude-opus-5-5'], { in: 4, cw5: 5, cw1h: 8, cr: 0.2, out: 20 })
  assert.equal(t['claude-haiku-5-5'].in, 0.1)
})

test('OpenAI 价格表：只取 Standard 表的短上下文列', () => {
  const md = '### Standard pricing data\n| Model | Short context input | Short context output | Short context cached input | Long context input |\n| --- | --- | --- | --- | --- |\n| gpt-6.3-astra | $8.00 | $40.00 | $0.40 | $16.00 |\n| gpt-5.5 (<272K context length) | $5.00 | $30.00 | $0.50 | - |\n\n### Fast pricing data\n| Model | Short context input |\n| --- | --- |\n| gpt-6.3-astra | $99 |'
  const t = parseOpenAI(md)
  assert.equal(t['gpt-6.3-astra'].in, 8)
  assert.equal(t['gpt-5.5'].out, 30)
})

test('Google 价格页：按模型锚点取 Standard 付费档', () => {
  const html = '<h2 id="x">Gemini Neon {#gemini-4-neon}</h2><table><tr><td>Input price</td><td>Not available</td><td>$3.00</td></tr><tr><td>Output price (including thinking tokens)</td><td>Not available</td><td>$15.00</td></tr><tr><td>Context caching price</td><td>Not available</td><td>$0.15</td></tr></table>Batch<table><tr><td>Input price</td><td>$1.50</td></tr></table>'
  assert.deepEqual(parseGoogle(html)['gemini-4-neon'], { in: 3, out: 15, cr: 0.15, cw5: null, cw1h: null })
})

test('终端分页：折行、回显、提示符都不影响解码', () => {
  const payload = gzipSync(JSON.stringify({ hello: '世界' })).toString('base64')
  const half = Math.ceil(payload.length / 2)
  const lines = ['$ printf %s xxxx | base64 -d | sh', '@@OUP n1 BEGIN 0 1', payload.slice(0, half), payload.slice(half), '@@OUP n1 END 0', 'user@host ~ %']
  assert.deepEqual(decode(parsePage(lines, 'n1', 0).text), { hello: '世界' })
  assert.equal(parsePage(lines.slice(0, 3), 'n1', 0), null)
  assert.throws(() => parsePage(['@@OUP n1 ERROR no-node'], 'n1', 0), /no-node/)
})

test('模型 id 规整和费用公式', () => {
  assert.equal(normalize('anthropic/claude-opus-5-5-20261101'), 'claude-opus-5-5')
  assert.equal(normalize('claude-opus-5-5[1m]'), 'claude-opus-5-5')
  // 1M 输入 + 1M 输出 + 1M 缓存读 + 1M 缓存写(5m) + 1M 缓存写(1h)
  assert.equal(costOf([1e6, 1e6, 1e6, 1e6, 1e6], { in: 4, out: 20, cr: 0.2, cw5: 5, cw1h: 8 }), 37.2)
  // 没有缓存写单价时按输入价
  assert.equal(costOf([0, 0, 0, 1e6, 0], { in: 2, out: 10, cr: 0.1, cw5: null, cw1h: null }), 2)
})

test('点「今日」：用命令行切到我们的面板，编号按装在哪里来定；连点只跑一次，打不开不抛错', async () => {
  const at = '/Library/Application Support/orca/plugins/cherrylover.multi-machine-usage/0ab1/src/worker/open-panel.mjs'
  assert.equal(pluginKey(at), 'cherrylover.multi-machine-usage')
  assert.equal(pluginKey('C:\\Users\\u\\AppData\\Roaming\\orca\\plugins\\cherrylover.multi-machine-usage\\0ab1\\src\\worker\\open-panel.mjs'), 'cherrylover.multi-machine-usage')
  assert.equal(pluginKey('/code/plugins/orca-usage-panel/src/worker/open-panel.mjs'), 'local.multi-machine-usage')
  const runs = [], logs = []
  let finish
  const open = createOpener({ key: 'k', log: (m) => logs.push(m), run: (args) => { runs.push(args); return new Promise((ok, no) => { finish = { ok, no } }) } })
  const clicks = [open(), open(), open()]
  finish.ok({})
  assert.deepEqual(await Promise.all(clicks), Array(3).fill({ opened: true }))
  assert.deepEqual(runs, [['plugin', 'open', 'k', '--panel', 'usage']])
  const again = open()
  finish.no(new Error('no_workspace'))
  assert.deepEqual(await again, { opened: false })
  assert.deepEqual([runs.length, logs], [2, ["Couldn't open the panel: no_workspace"]])
})

test('orca-db 会话标题：providerConversationTitle 为对象或字符串都能安全取字符串，不出 [object Object]', async () => {
  assert.equal(titleOf('直接标题'), '直接标题')
  assert.equal(titleOf({ providerSessionId: 'p1', title: '对象里的标题' }), '对象里的标题')
  assert.equal(titleOf({ providerSessionId: 'p2', title: '' }), null)
  assert.equal(titleOf({ providerSessionId: 'p3' }), null)
  assert.equal(titleOf(''), null)
  assert.equal(titleOf(null), null)

  const home = mkdtempSync(join(tmpdir(), 'oup-orca-db-'))
  try {
    const dir = join(home, '.orca')
    mkdirSync(dir, { recursive: true })
    const db = new DatabaseSync(join(dir, 'agent-session-domain.db'))
    db.exec('create table agent_session_records (session_id text, adopted_native_id text, record_json text)')
    const ins = db.prepare('insert into agent_session_records values (?, ?, ?)')
    ins.run('s1', 'n1', JSON.stringify({ provider: 'antigravity', conversationName: '手写会话名', providerConversationTitle: { providerSessionId: 'p1', title: '被覆盖' } }))
    ins.run('s2', 'n2', JSON.stringify({ provider: 'antigravity', providerConversationTitle: { providerSessionId: 'p2', title: 'AGY 对象标题' } }))
    ins.run('s3', 'n3', JSON.stringify({ provider: 'claude', providerConversationTitle: '纯字符串标题' }))
    ins.run('s4', 'n4', JSON.stringify({ provider: 'antigravity', providerConversationTitle: { providerSessionId: 'p4' } }))
    db.close()

    const { records } = await readOrca(home)
    const byId = Object.fromEntries(records.map((r) => [r.orcaId, r.name]))
    assert.deepEqual(byId, { s1: '手写会话名', s2: 'AGY 对象标题', s3: '纯字符串标题', s4: null })
  } finally { rmSync(home, { recursive: true, force: true }) }
})

test('价格别名：内部路由模型套用对应基础模型，手动改价仍优先', async () => {
  const data = { 'prices.fetched': { at: Date.now(), tables: {} } }
  const store = { get: async (k) => data[k] ?? null, set: async (k, v) => { data[k] = structuredClone(v) } }
  const book = createPriceBook(store)
  const price = await book.resolver()
  const neon = price('gemini-pro-orchestrator-neon')
  assert.equal(neon.exact, false)
  assert.equal(neon.via, 'gemini-4-neon')
  assert.equal(neon.in, 3)
  const carbon = price('gemini-pro-orchestrator')
  assert.equal(carbon.exact, false)
  assert.equal(carbon.via, 'gemini-4-carbon')
  assert.equal(carbon.in, 4)
  await book.setManual('gemini-pro-orchestrator-neon', { in: 9, out: 18, cr: 1, cw5: null, cw1h: null })
  const manual = (await book.resolver())('gemini-pro-orchestrator-neon')
  assert.equal(manual.src, 'manual')
  assert.equal(manual.exact, true)
  assert.equal(manual.in, 9)
})
