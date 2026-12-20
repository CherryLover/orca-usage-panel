// 解析器和小工具的单元测试：价格页、终端分页、费用公式
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decode, parsePage } from '../src/worker/channel.mjs'
import { parseAnthropic, parseGoogle, parseOpenAI } from '../src/worker/price-sources.mjs'
import { normalize } from '../src/worker/prices.mjs'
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
