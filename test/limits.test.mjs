// Orca 的三个上限：存储单 key 256 KB、面板应答 1 万个对象、终端一页放不下
import { randomBytes } from 'node:crypto'
import test from 'node:test'
import { gzipSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { start } from '../src/worker/index.mjs'
import { parsePage } from '../src/worker/channel.mjs'
import { createPacker } from '../src/worker/rpc.mjs'
import { storage } from '../src/worker/storage.mjs'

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
        if (method === 'storage.delete') { kv.delete(args.key); return { ok: true } }
        if (method === 'storage.keys') return { keys: [...kv.keys()] }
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
    events: { on: () => {} }, commands: { register: () => {} }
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
    assert.equal(kv.get('machines').__oup_chunked, undefined, 'sessions split keeps machines unchunked')
    assert.equal(kv.get('sessions.local').__oup_chunked, 1, 'heavy sessions should be chunked under sessions.local')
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

// 假的 Orca 存储：和真的一样拒绝超过 256 KB 的值；failAt 模拟写到一半断掉
function fakeStore() {
  const kv = new Map()
  const s = { kv, failAt: Infinity }
  s.orca = { host: { call: async (m, { key, value }) => {
    if (m === 'storage.get') return { value: kv.get(key) ?? null }
    if (m === 'storage.delete') { kv.delete(key); return { ok: true } }
    if (--s.failAt <= 0) throw new Error('断了')
    if (Buffer.byteLength(JSON.stringify(value)) > 262144) throw new Error('value exceeds 262144 bytes')
    kv.set(key, value)
    return { ok: true }
  } } }
  return s
}
const big = (tag) => ({ tag, noise: randomBytes(400_000).toString('base64') }) // 压不动，保证是多片

test('存储：反复写大值不留旧分片，变小后只剩一个 key', async () => {
  const s = fakeStore()
  const store = storage(s.orca)
  for (const tag of ['一', '二', '三']) {
    const v = big(tag)
    await store.set('k', v)
    assert.deepEqual(await store.get('k'), v)
    assert.equal(s.kv.size, 1 + s.kv.get('k').n)
  }
  await store.set('k', { small: 1 })
  assert.deepEqual([...s.kv], [['k', { small: 1 }]])
})

test('存储：写到一半断掉，读到的还是上一份完整数据', async () => {
  const s = fakeStore()
  const store = storage(s.orca)
  const v = big('旧')
  await store.set('k', v)
  for (const failAt of [1, 2, 3]) {
    s.failAt = failAt
    await assert.rejects(store.set('k', big('新')))
    s.failAt = Infinity
    assert.deepEqual(await store.get('k'), v)
  }
})

test('存储：读得了 PR #2 原版写下的分片（没有 slot）', async () => {
  const s = fakeStore()
  s.kv.set('k', { __oup_chunked: 1, n: 1 }).set('k#c0', gzipSync('{"a":1}').toString('base64'))
  assert.deepEqual(await storage(s.orca).get('k'), { a: 1 })
})

test('存储：值未变化时跳过重复写入；写入失败不污染缓存，下次仍会重试', async () => {
  const kv = new Map()
  let writes = 0, fail = false
  const orca = { host: { call: async (m, { key, value }) => {
    if (m === 'storage.get') return { value: kv.get(key) ?? null }
    if (m === 'storage.delete') { kv.delete(key); return { ok: true } }
    if (fail) throw new Error('boom')
    writes++
    kv.set(key, structuredClone(value))
    return { ok: true }
  } } }
  const store = storage(orca)
  await store.set('k', { a: 1 })
  await store.set('k', { a: 1 })
  assert.equal(writes, 1)
  fail = true
  await assert.rejects(() => store.set('k', { a: 2 }), /boom/)
  fail = false
  await store.set('k', { a: 2 })
  await store.set('k', { a: 2 })
  assert.equal(writes, 2)
  // 重启后先 get 再 set 相同值，也不触发写入
  const reopened = storage(orca)
  assert.deepEqual(await reopened.get('k'), { a: 2 })
  await reopened.set('k', { a: 2 })
  assert.equal(writes, 2)

  // delete 后再写入相同内容，不能被 lastRaw 误跳过
  await reopened.delete('k')
  assert.equal(await reopened.get('k'), null)
  await reopened.set('k', { a: 2 })
  assert.equal(writes, 3)
  assert.deepEqual(await reopened.get('k'), { a: 2 })
})

test('应答：小的原样，对象多的变一段 JSON，体积大的分片；取完或乱取都报 expired', () => {
  const { pack, chunk } = createPacker()
  const small = { a: [1] }
  assert.equal(pack(small), small)
  const many = Array.from({ length: 9000 }, () => [])
  assert.deepEqual(JSON.parse(pack(many).__oup_json), many)
  const text = { t: '中😀'.repeat(150_000) }
  const { __oup_rpc_id: id, __oup_rpc_n: n } = pack(text)
  assert.ok(n > 1)
  for (const i of [-1, n, 0.5, '0', undefined]) assert.throws(() => chunk({ id, i }), /expired/)
  assert.deepEqual(JSON.parse(Array.from({ length: n }, (_, i) => chunk({ id, i }).part).join('')), text)
  assert.throws(() => chunk({ id, i: 0 }), /expired/)
  assert.throws(() => chunk(null), /expired/)
})
