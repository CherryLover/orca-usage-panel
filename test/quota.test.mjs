// 额度：只带走白名单里的数字；邮箱、账号 ID、原始错误文字一个都不能漏出这台机器
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { start } from '../src/worker/index.mjs'
import { mergeQuota, windowKey } from '../src/worker/quota-history.mjs'
import { collect } from '../src/collect/main.mjs'
import { pickQuota, readQuota } from '../src/collect/quota.mjs'

const MAIL = 'someone@example.com', ID = 'acct_0123456789ABCDEF'
const win = (usedPercent, windowMinutes, resetsAt) => ({ usedPercent, windowMinutes, resetsAt, resetDescription: `for ${MAIL}`, account: MAIL })
const RESULT = {
  accounts: { claude: [{ email: MAIL, id: ID }] },
  rateLimits: {
    claude: { provider: 'claude', session: null, weekly: win(14, 10080, 1000), fableWeekly: win(1, 10080, 1000), monthly: null, updatedAt: 5, status: 'ok', error: null, planType: `max ${MAIL}`, usageMetadata: { account: { id: ID, email: MAIL }, authProvenance: MAIL } },
    antigravity: { provider: 'antigravity', session: null, weekly: win(30, 10080, 2000), buckets: [{ id: ID, name: 'Gemini Pro', group: MAIL, ...win(30, 10080, 2000) }, { id: ID, name: MAIL, ...win(2, 300, 3) }], updatedAt: 5, status: 'ok' },
    grok: { provider: 'grok', session: null, weekly: null, updatedAt: 5, status: 'error', error: `login ${MAIL} failed`, usageMetadata: { failureKind: 'stale-token' } },
    kimi: { provider: 'kimi', session: { usedPercent: null }, status: MAIL, usageMetadata: { failureKind: MAIL } },
    [MAIL]: { provider: MAIL, status: 'ok' },
    claudeConfigured: true, claudeTarget: { email: MAIL }, inactiveClaudeAccounts: [{ provider: 'claude', status: 'ok', email: MAIL }]
  }
}

test('只挑白名单字段', () => {
  const items = pickQuota(RESULT)
  assert.deepEqual(items.map((x) => x.provider), ['claude', 'antigravity', 'grok', 'kimi'])
  for (const x of items) {
    assert.deepEqual(Object.keys(x), ['provider', 'status', 'failure', 'updatedAt', 'windows'])
    for (const w of x.windows) assert.deepEqual(Object.keys(w), ['kind', 'name', 'part', 'pool', 'used', 'minutes', 'resetsAt'])
  }
  assert.doesNotMatch(JSON.stringify(items), /@|example|acct_|login|max/i)
  assert.deepEqual(items[0].windows.map((w) => [w.kind, w.used]), [['weekly', 14], ['fableWeekly', 1]], '空窗口不出现，更不当成 0')
  assert.deepEqual(items[1].windows.map((w) => [w.kind, w.name, w.used]), [['bucket', 'Gemini Pro', 30], ['bucket', null, 2]], '重复的 weekly 去掉，可疑的名字丢掉')
  assert.deepEqual([items[2].status, items[2].failure, items[2].windows], ['error', 'stale-token', []])
  assert.deepEqual([items[3].status, items[3].failure, items[3].windows], ['unavailable', null, []])
})

test('分项名只放行中圆点，两个周池各自记历史，短窗口不记', () => {
  const names = ['Gemini Models · Weekly', 'Gemini Models · Five Hour', 'Claude and GPT models · Weekly', 'Claude and GPT models · Five Hour']
  const buckets = names.map((name, i) => ({ id: ID, name, group: MAIL, ...win(i + 1, i % 2 ? 300 : 10080, 10000) }))
  const blocked = [MAIL, 'Models · ' + MAIL, '<img>', 'Models · "abc"', 'login\nfailed', '·'.repeat(41)]
  buckets.push(...blocked.map((name) => ({ name, ...win(2, 300, 3) })))
  const items = pickQuota({ rateLimits: { antigravity: { provider: 'antigravity', updatedAt: 5, status: 'ok', buckets, error: 'login failed' } } })
  const windows = items[0].windows
  assert.deepEqual(windows.map((w) => w.name), [...names, ...blocked.map(() => null)])
  assert.doesNotMatch(JSON.stringify(items), /@|acct_|login/)
  const past = mergeQuota({}, 'local', { items }).local.antigravity
  assert.deepEqual(Object.keys(past), [`bucket:${names[0]}`, `bucket:${names[2]}`])
  assert.deepEqual([0, 2].map((i) => past[windowKey(windows[i])][0][1]), [1, 3])
})

test('0.3.6 存下的往期接着用：多了分组信息，键和记录都不变，不重复', () => {
  const DAY = 86400_000, reset = 40 * DAY, raw = 'Gemini Models · Weekly'
  const saved = { local: { antigravity: { [`bucket:${raw}`]: [[reset - 7 * DAY, 61, reset - 8 * DAY], [reset, 20, reset - 3 * DAY]] } } }
  const items = pickQuota({ rateLimits: { antigravity: { provider: 'antigravity', status: 'ok', updatedAt: reset - DAY, buckets: [{ id: 'gemini-weekly', name: raw, group: 'Gemini Models', windowName: 'Weekly Limit Remaining', ...win(35, 10080, reset + 60_000) }] } } })
  assert.equal(items[0].windows[0].pool, 'gemini')
  assert.deepEqual(mergeQuota(saved, 'local', { items }).local.antigravity, { [`bucket:${raw}`]: [[reset - 7 * DAY, 61, reset - 8 * DAY], [reset + 60_000, 35, reset - DAY]] })
})

test('命令：只跑 account list，不带刷新参数；失败只给代号', async () => {
  const seen = []
  const ok = await readQuota(async (args) => { seen.push(args); return RESULT })
  assert.deepEqual(seen, [['account', 'list']])
  assert.equal(ok.items.length, 4)
  const bad = await readQuota(async () => { throw new Error(`${MAIL} not found`) })
  assert.deepEqual([bad.error, bad.items], ['cli-failed', []])
  assert.deepEqual((await readQuota(async () => null)).items, [])
})

test('采集结果里带上额度，跑不起来也不影响用量', async () => {
  const home = mkdtempSync(join(tmpdir(), 'oup-test-'))
  const s = await collect({ home, cacheFile: join(home, 'c.json'), quota: () => readQuota(async () => RESULT) })
  assert.equal(s.quota.items.length, 4)
  assert.doesNotMatch(JSON.stringify(s), /@example|acct_/)
  const none = await collect({ home, cacheFile: join(home, 'c.json'), quota: () => readQuota(async () => { throw new Error('x') }) })
  assert.deepEqual([none.quota.error, none.cells, none.projects], ['cli-failed', [], []])
  const skipped = await collect({ home, cacheFile: join(home, 'c.json'), skipQuota: true, quota: async () => { throw new Error('must not run') } })
  assert.equal(skipped.quota, null)
})

test('worker：额度命令失败或跳过时保留上次有效额度，同时剥离 legacy providers.roots', async () => {
  const kv = new Map([['prices.fetched', { at: Date.now(), tables: {} }]])
  const handlers = {}
  let onAgent = null
  const seenOpts = []
  let round = 0
  const goodQuota = { at: 1000, error: null, items: pickQuota(RESULT) }
  const makeSummary = (quota) => ({
    machine: {}, orca: { catalog: {} },
    providers: { claude: { status: 'ok', orcaSessions: 1, roots: ['/very/long/unused/path'] } },
    cells: [], projects: [], sessions: [], bots: [], quota
  })
  const w = start({
    log() {},
    events: { on: (n, fn) => { if (n === 'agent.status.changed') onAgent = fn } },
    commands: { register() {} },
    panels: { handle: (n, fn) => { handlers[n] = fn }, post() {} },
    host: { call: async (m, p = {}) => {
      if (m === 'storage.keys') return { keys: [...kv.keys()] }
      if (m === 'storage.get') return { value: kv.get(p.key) ?? null }
      if (m === 'storage.set') kv.set(p.key, structuredClone(p.value))
      return {}
    } }
  }, {
    discover: async () => [{ id: 'local', name: 'demo', kind: 'local' }],
    agentSettleMs: 10,
    agentCooldownMs: 0,
    collectLocal: async (_tz, opt) => {
      seenOpts.push(opt)
      round++
      if (round === 1) return makeSummary(goodQuota)
      if (round === 2) return makeSummary({ at: 2000, error: 'cli-failed', items: [] })
      return makeSummary(null)
    }
  })
  const wait = async (ok, tries = 200) => { for (let i = 0; i < tries && !(await ok()); i++) await new Promise((r) => setTimeout(r, 5)); assert.ok(await ok()) }
  try {
    await wait(async () => { const r = await handlers['usage.get'](); return r.fresh && !r.syncing })
    assert.equal('roots' in kv.get('machines').local.summary.providers.claude, false)
    assert.equal((await handlers['usage.get']()).report.quota[0].items.length, 4)
    // 第二轮失败：不应清空已有额度卡片
    await handlers['usage.refresh']()
    await wait(async () => round >= 2 && !(await handlers['usage.get']()).syncing)
    assert.equal((await handlers['usage.get']()).report.quota[0].items.length, 4)
    // agent.status.changed 触发时跳过 quota 采集，并继续保留已有额度
    onAgent({ state: 'done' })
    await wait(() => round >= 3, 2000)
    await new Promise((r) => setTimeout(r, 50))
    assert.equal(seenOpts[2]?.skipQuota, true)
    assert.equal((await handlers['usage.get']()).report.quota[0].items.length, 4)
  } finally { await w.stop() }
})

test('prepaidBalance：严格白名单提取币种和金额；非法币种、负数、不可用和隐私字段全部丢弃', () => {
  const items = pickQuota({
    rateLimits: {
      deepseek: {
        provider: 'deepseek', status: 'ok', updatedAt: 10,
        prepaidBalance: {
          available: true,
          email: MAIL,
          entries: [
            { currencyCode: 'CNY', total: 120.5, granted: 20.5, toppedUp: 100, accountId: ID },
            { currencyCode: 'USD', total: 50, granted: 0, toppedUp: 50 },
            { currencyCode: MAIL, total: 99 },
            { currencyCode: 'eur', total: 10 },
            { currencyCode: 'CNY', total: -1 },
            { currencyCode: 'CNY', total: Number.NaN }
          ]
        }
      },
      off: {
        provider: 'off', status: 'ok', updatedAt: 10,
        prepaidBalance: { available: false, entries: [{ currencyCode: 'USD', total: 99 }] }
      }
    }
  })
  assert.deepEqual(items[0].balance, [
    { currency: 'CNY', total: 120.5, granted: 20.5, toppedUp: 100 },
    { currency: 'USD', total: 50, granted: 0, toppedUp: 50 }
  ])
  assert.doesNotMatch(JSON.stringify(items), /@|example|acct_/i)
  assert.equal('balance' in items[1], false)
})
