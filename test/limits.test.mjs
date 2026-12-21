import test from 'node:test'
import assert from 'node:assert/strict'
import { start } from '../src/worker/index.mjs'
import { parsePage } from '../src/worker/channel.mjs'

test('parsePage 正确解析多页总页数 n（索引 4 而非 5）', () => {
  const res = parsePage(['', '@@OUP abc123 BEGIN 0 5', 'AAAA', 'BBBB', '@@OUP abc123 END 0'], 'abc123', 0)
  assert.deepEqual(res, { pages: 5, text: 'AAAABBBB' })
})

function countNestedObjects(val) {
  let n = 0
  const stack = [val]
  while (stack.length) {
    const cur = stack.pop()
    if (!cur || typeof cur !== 'object') continue
    n++
    if (Array.isArray(cur)) {
      for (const item of cur) if (item && typeof item === 'object') stack.push(item)
    } else {
      for (const v of Object.values(cur)) if (v && typeof v === 'object') stack.push(v)
    }
  }
  return n
}

function makeHeavySummary(sessionCount) {
  const days = ['2026-12-18', '2026-12-19', '2026-12-20']
  const cells = [
    ['2026-12-18', 10, 'codex', 'gpt-6.3-astra', 50000, 10000, 400000, 0, 0],
    ['2026-12-20', 10, 'codex', 'gpt-6.3-astra', 50000, 10000, 400000, 0, 0]
  ]
  const sessions = []
  for (let i = 0; i < sessionCount; i++) {
    sessions.push({
      p: 'codex',
      sid: `sess_${i}_${'x'.repeat(32)}`,
      name: `重度并发会话标题_${i}_${'任务记录'.repeat(8)}`,
      title: `会话_${i}`,
      proj: `/Users/dev/project-${i % 10}`,
      model: 'gpt-6.3-astra',
      orcaModel: 'gpt-6.3-astra',
      bot: i % 3 === 0 ? 'bot-main' : null,
      last: 1797830000000 + i * 1000,
      total: 100000 + i,
      days: {
        [days[i % days.length]]: [20000, 4000, 76000, 0, 0],
        [days[(i + 1) % days.length]]: [10000, 2000, 38000, 0, 0]
      }
    })
  }
  return {
    machine: { hostname: 'heavy-mac' },
    orca: { catalog: { codex: [['gpt-6.3-astra', 'GPT-6.3 Astra']] } },
    providers: { codex: { status: 'ok', orcaSessions: sessionCount } },
    cells,
    sessions,
    bots: []
  }
}

test('单 key 超 256KB 存储分片落盘 & usage.get 超 10000 对象分片 RPC 无损还原', async () => {
  const kv = new Map()
  const handlers = new Map()
  const logs = []

  const orca = {
    log: (m) => logs.push(m),
    host: {
      async call(method, args) {
        if (method === 'storage.get') return { value: kv.has(args.key) ? kv.get(args.key) : null }
        if (method === 'storage.set') {
          const bytes = Buffer.byteLength(JSON.stringify(args.value), 'utf8')
          if (bytes > 262144) throw new Error('value exceeds 262144 bytes')
          kv.set(args.key, args.value)
          return { ok: true }
        }
        return { ok: true }
      }
    },
    panels: {
      handle: (name, fn) => handlers.set(name, fn),
      post: () => {}
    },
    events: { on: () => {} }
  }

  const heavy = makeHeavySummary(3500)
  assert.ok(Buffer.byteLength(JSON.stringify(heavy), 'utf8') > 400_000, 'fixture should exceed 256KB')

  const w = start(orca, {
    discover: async () => [{ id: 'local', name: 'Heavy Mac', kind: 'local' }],
    collectLocal: async () => heavy,
    collectEnv: async () => { throw new Error('unused') }
  })

  try {
    // Wait for initial sync to finish persisting
    for (let i = 0; i < 60 && !kv.has('machines'); i++) await new Promise((r) => setTimeout(r, 25))
    assert.ok(kv.has('machines'), 'machines key should be persisted without exceeding 256KB')
    assert.equal(kv.get('machines').__oup_chunked, 1)
    assert.ok(logs.every((l) => !l.includes('262144')), `unexpected storage error: ${logs.join('; ')}`)

    // Call usage.get and enforce Orca's 10,000 nested-object RPC limit
    const first = await handlers.get('usage.get')({})
    assert.ok(countNestedObjects(first) <= 10_000, 'usage.get reply must stay <= 10,000 objects')
    assert.ok(first.__oup_rpc_id && first.__oup_rpc_n >= 2, 'heavy payload should be RPC-chunked')

    const parts = []
    for (let i = 0; i < first.__oup_rpc_n; i++) {
      const chunk = await handlers.get('usage.chunk')({ id: first.__oup_rpc_id, i })
      assert.ok(countNestedObjects(chunk) <= 10_000)
      parts.push(chunk.part)
    }
    const unpacked = JSON.parse(parts.join(''))
    assert.equal(unpacked.report.sessions.length, 3500)
    assert.equal(unpacked.report.machines[0].name, 'Heavy Mac')
  } finally {
    await w.stop()
  }
})
