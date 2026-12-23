// OpenCode（opencode2）读取器：单个 SQLite 库里的多个会话、token 语义和采集缓存
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { collect } from '../src/collect/main.mjs'
import opencode2 from '../src/collect/readers/opencode2.mjs'
import { providerName } from '../src/worker/report.mjs'

const T1 = Date.parse('2026-12-23T10:15:00Z')
const T2 = Date.parse('2026-12-23T11:30:00Z')

function makeDb(path, { sessions, messages }) {
  mkdirSync(join(path, '..'), { recursive: true })
  const db = new DatabaseSync(path)
  db.exec(`
    create table session_v2 (id text primary key, title text, directory text);
    create table session_message (id text primary key, session_id text not null, type text not null, seq integer not null, time_created integer not null, data text not null);
  `)
  const insS = db.prepare('insert into session_v2 (id, title, directory) values (?, ?, ?)')
  for (const s of sessions) insS.run(s.id, s.title, s.directory)
  const insM = db.prepare('insert into session_message (id, session_id, type, seq, time_created, data) values (?, ?, ?, ?, ?, ?)')
  for (const m of messages) insM.run(m.id, m.session_id, m.type, m.seq, (m.data && m.data.time && m.data.time.created) || 0, typeof m.data === 'string' ? m.data : JSON.stringify(m.data))
  db.close()
}

function fixture() {
  return {
    sessions: [
      { id: 'ses_a', title: 'OpenCode 会话 A', directory: '/home/me/proj-a' },
      { id: 'ses_b', title: '会话 B', directory: '/home/me/proj-b' }
    ],
    messages: [
      { id: 'msg_u1', session_id: 'ses_a', type: 'user', seq: 1, data: { text: 'hi' } },
      {
        id: 'msg_a1', session_id: 'ses_a', type: 'assistant', seq: 2,
        data: {
          time: { created: T1 },
          model: { id: 'DeepSeek-Flash', providerID: 'minimax-cn-coding-plan' },
          tokens: { input: 340, output: 486, reasoning: 1079, cache: { read: 89728, write: 0 } }
        }
      },
      { id: 'msg_a2', session_id: 'ses_a', type: 'assistant', seq: 3, data: { time: { created: T1 + 1000 }, model: { id: 'DeepSeek-Flash', providerID: 'minimax-cn-coding-plan' } } },
      {
        id: 'msg_b1', session_id: 'ses_b', type: 'assistant', seq: 1,
        data: {
          time: { created: T2 },
          model: { id: 'glm-4', providerID: 'zhipu' },
          tokens: { input: 2000, output: 500, reasoning: 100, cache: { read: 400, write: 250 } }
        }
      },
      {
        id: 'msg_orphan', session_id: 'ses_missing', type: 'assistant', seq: 1,
        data: { time: { created: T2 }, model: { id: 'x' }, tokens: { input: 10, output: 10 } }
      }
    ]
  }
}

test('OpenCode 读取器：一个 SQLite 按会话拆开，reasoning 计入输出', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'oup-oc-'))
  const oldXdg = process.env.XDG_DATA_HOME
  try {
    const home = join(tmp, 'home')
    const dbPath = join(home, '.local', 'share', 'opencode', 'opencode.db')
    makeDb(dbPath, fixture())

    delete process.env.XDG_DATA_HOME
    assert.deepEqual(opencode2.defaultHomes(home, []), [dbPath])
    process.env.XDG_DATA_HOME = join(tmp, 'xdg')
    assert.deepEqual(opencode2.defaultHomes(home, []), [join(tmp, 'xdg', 'opencode', 'opencode.db'), dbPath])
    assert.equal(providerName('opencode2'), 'OpenCode')

    assert.deepEqual(opencode2.files(join(home, '.local', 'share', 'opencode')), [dbPath])
    assert.deepEqual(opencode2.files(dbPath), [dbPath])
    assert.deepEqual(opencode2.files(join(tmp, 'missing')), [])

    const sessions = await opencode2.read(dbPath)
    assert.equal(sessions.length, 2)
    const by = Object.fromEntries(sessions.map((s) => [s.sid, s]))
    assert.equal(by.ses_a.title, 'OpenCode 会话 A')
    assert.equal(by.ses_a.proj, '/home/me/proj-a')
    assert.equal(by.ses_a.main, true)
    assert.deepEqual(by.ses_a.entries, [
      ['msg_a1', T1, 'minimax-cn-coding-plan/DeepSeek-Flash', 340, 486 + 1079, 89728, 0, 0]
    ])
    assert.equal(by.ses_b.title, '会话 B')
    assert.deepEqual(by.ses_b.entries, [
      ['msg_b1', T2, 'zhipu/glm-4', 2000, 600, 400, 250, 0]
    ])
  } finally {
    if (oldXdg === undefined) delete process.env.XDG_DATA_HOME
    else process.env.XDG_DATA_HOME = oldXdg
    rmSync(tmp, { recursive: true, force: true })
  }
})

test('OpenCode 采集：单库多会话进摘要，大小/时间缓存命中后结果不变', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'oup-oc-'))
  const oldXdg = process.env.XDG_DATA_HOME
  delete process.env.XDG_DATA_HOME
  try {
    const home = join(tmp, 'home')
    const dbPath = join(home, '.local', 'share', 'opencode', 'opencode.db')
    makeDb(dbPath, fixture())
    const cacheFile = join(tmp, 'cache.json')

    const first = await collect({ home, tz: 'UTC', cacheFile })
    assert.equal(first.providers.opencode2.status, 'ok')
    assert.equal(first.providers.opencode2.files, 1)
    assert.deepEqual(first.providers.opencode2.roots, [dbPath])

    const sum = (model) => {
      const out = [0, 0, 0, 0, 0]
      for (const c of first.cells) if (c[2] === 'opencode2' && c[3] === model) c.slice(4).forEach((x, i) => { out[i] += x })
      return out
    }
    assert.deepEqual(sum('minimax-cn-coding-plan/DeepSeek-Flash'), [340, 1565, 89728, 0, 0])
    assert.deepEqual(sum('zhipu/glm-4'), [2000, 600, 400, 250, 0])
    const one = first.cells.find((c) => c[2] === 'opencode2' && c[3] === 'minimax-cn-coding-plan/DeepSeek-Flash')
    assert.deepEqual(one.slice(0, 4), ['2026-12-23', 10, 'opencode2', 'minimax-cn-coding-plan/DeepSeek-Flash'])

    const sessions = Object.fromEntries(first.sessions.map((s) => [s.sid, s]))
    assert.equal(sessions.ses_a.title, 'OpenCode 会话 A')
    assert.equal(sessions.ses_a.proj, 'proj-a')
    assert.equal(sessions.ses_b.title, '会话 B')
    assert.equal(sessions.ses_b.proj, 'proj-b')

    // 缓存里存的是多会话数组，并且沿用 size/mtime 判定
    const cached = JSON.parse(readFileSync(cacheFile, 'utf8'))
    assert.equal(cached.files[dbPath].sessions.length, 2)
    assert.ok(cached.files[dbPath].size > 0)
    assert.ok(cached.files[dbPath].mtime > 0)

    const second = await collect({ home, tz: 'UTC', cacheFile })
    assert.deepEqual(second.providers, first.providers)
    assert.deepEqual(second.cells, first.cells)
    assert.deepEqual(second.sessions, first.sessions)
  } finally {
    if (oldXdg === undefined) delete process.env.XDG_DATA_HOME
    else process.env.XDG_DATA_HOME = oldXdg
    rmSync(tmp, { recursive: true, force: true })
  }
})
