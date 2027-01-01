// 提交到仓库的构建产物必须和源码一致，并且是能直接审阅的明文
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = (p) => readFileSync(join(root, p), 'utf8')

test('重新运行 scripts/build.mjs，得到的就是提交的 collector.cjs 和面板', () => {
  const dir = mkdtempSync(join(tmpdir(), 'oup-build-'))
  try {
    execFileSync(process.execPath, [join(root, 'scripts/build.mjs'), dir], { stdio: 'ignore' })
    for (const f of ['src/worker/collector.cjs', 'panel/index.html']) assert.equal(readFileSync(join(dir, f), 'utf8'), read(f), `${f} 不是最新构建`)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('采集脚本是明文，不再有编码过的 src/worker/payload.mjs', () => {
  assert.ok(!existsSync(join(root, 'src/worker/payload.mjs')))
  assert.ok(!/[A-Za-z0-9+/=]{200}/.test(read('src/worker/collector.cjs')))
})

// Orca 里搜插件是拿整句搜索词在名字、描述这些字段里找一模一样的一段，不拆词：少一个词就搜不到
test('插件描述：常搜的词都能原样搜到，开头就说清是什么，不超过 Orca 的上限', () => {
  const { description } = JSON.parse(read('orca-plugin.json'))
  for (const word of ['token usage', 'cost', 'usage limits', 'quota', 'claude code', 'codex', 'opencode', '用量', '费用', '额度']) assert.ok(description.toLowerCase().includes(word), `搜「${word}」找不到`)
  assert.match(description, /^Token usage, cost and usage limits for Claude Code, Codex/)
  assert.ok(description.length <= 4096) // Orca 清单规则：4096 个字符、一行、没有控制字符
  assert.doesNotMatch(description, /\p{Cc}/u)
})

test('orca-plugin.json 指向的入口都在，只要三项权限', () => {
  const m = JSON.parse(read('orca-plugin.json'))
  for (const f of [m.main, ...m.contributes.panels.map((p) => p.entry)]) assert.ok(existsSync(join(root, f)), f)
  assert.deepEqual(m.capabilities.map((c) => c.kind), ['storage:own', 'agent:read', 'notifications:show'])
})

test('scripts/demo.mjs 能生成演示页，且不污染插件根目录', () => {
  const dir = mkdtempSync(join(tmpdir(), 'oup-demo-'))
  try {
    execFileSync(process.execPath, [join(root, 'scripts/demo.mjs'), dir], { stdio: 'ignore' })
    assert.ok(readFileSync(join(dir, 'main.en.html'), 'utf8').includes('__PREVIEW__'))
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
