// 额度：只带走白名单里的数字；邮箱、账号 ID、原始错误文字一个都不能漏出这台机器
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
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
    for (const w of x.windows) assert.deepEqual(Object.keys(w), ['kind', 'name', 'pool', 'used', 'minutes', 'resetsAt'])
  }
  assert.doesNotMatch(JSON.stringify(items), /@|example|acct_|login|max/i)
  assert.deepEqual(items[0].windows.map((w) => [w.kind, w.used]), [['weekly', 14], ['fableWeekly', 1]], '空窗口不出现，更不当成 0')
  assert.deepEqual(items[1].windows.map((w) => [w.kind, w.name, w.used]), [['bucket', 'Gemini Pro', 30], ['bucket', null, 2]], '重复的 weekly 去掉，可疑的名字丢掉')
  assert.deepEqual([items[2].status, items[2].failure, items[2].windows], ['error', 'stale-token', []])
  assert.deepEqual([items[3].status, items[3].failure, items[3].windows], ['unavailable', null, []])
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
})
