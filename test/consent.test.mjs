// 远程设备默认关闭：没有逐台开启之前，不连接、不开终端、不运行任何东西
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mainView } from '../src/panel/views/main.js'
import { settingsView } from '../src/panel/views/settings.js'
import { useLang } from '../src/shared/i18n.js'
import { start } from '../src/worker/index.mjs'
import { discoverMachines } from '../src/worker/machines.mjs'

useLang('zh')
const until = async (ok) => { for (let i = 0; i < 200 && !(await ok()); i++) await new Promise((r) => setTimeout(r, 5)); assert.ok(await ok(), '等超时') }
const summary = () => ({ machine: {}, orca: { catalog: {} }, providers: { claude: { status: 'ok', orcaSessions: 1 } }, cells: [[new Date().toISOString().slice(0, 10), 0, 'claude', 'm', 5e6, 0, 0, 0, 0]], sessions: [], bots: [] })

function setup({ stored = {}, collectEnv = async () => summary(), discover } = {}) {
  const store = { 'prices.fetched': { at: Date.now(), tables: {} }, ...stored }
  const handlers = {}
  const calls = []
  const orca = {
    log() {}, events: { on() {} }, commands: { register() {} },
    panels: { handle: (n, fn) => { handlers[n] = fn }, post() {} },
    host: { call: async (m, { key, value } = {}) => { if (m === 'storage.get') return { value: store[key] ?? null }; if (m === 'storage.set') store[key] = structuredClone(value); return {} } }
  }
  const worker = start(orca, {
    discover: discover || (async () => [{ id: 'local', name: '本机', kind: 'local' }, { id: 'env:a', name: 'A', kind: 'remote', envId: 'a' }, { id: 'env:b', name: 'B', kind: 'remote', envId: 'b' }]),
    collectLocal: async () => summary(),
    collectEnv: (id) => { calls.push(id); return collectEnv(id) }
  })
  const get = () => handlers['usage.get']()
  const settled = async () => { const r = await get(); return r.syncedAt && !r.syncing }
  return { store, handlers, calls, worker, get, settled }
}
const S = { tab: 'overview', care: true, unit: 'tok', range: 'today', offDev: {}, offSrc: {}, kind: 'all', sortBy: 'use', sortDir: -1, sync: { machines: [] } }

test('启动和手动刷新都不碰没开启的远程设备，界面说明还有几台没开启', async () => {
  const t = setup()
  await until(t.settled)
  await t.handlers['usage.refresh']()
  await until(t.settled)
  assert.deepEqual(t.calls, [])
  const { report: R } = await t.get()
  assert.deepEqual(R.machines.map((m) => m.included), [true, false, false])
  assert.match(mainView(R, S), /还有 2 台远程设备默认未开启，去设置里开启/)
  assert.match(settingsView(R, S), /远程和 WSL 设备默认关闭，需逐台勾选开启/)
  assert.match(settingsView(R, S), /orca account list --json/, '开启之前就说清楚会跑这条命令')
  await t.worker.stop()
})

test('旧版本升级上来：存过远程数据也不算同意', async () => {
  const t = setup({ stored: { machines: { 'env:a': { name: 'A', syncedAt: 1, summary: summary() } }, excluded: { 'm:env:b': true } } })
  await until(t.settled)
  assert.deepEqual(t.calls, [])
  assert.equal((await t.get()).report.machines[1].included, false)
  await t.worker.stop()
})

test('开启一台马上只读这一台；关掉后刷新不再连接', async () => {
  const t = setup()
  await until(t.settled)
  await t.handlers['filter.set']({ key: 'm:env:a', included: true })
  await until(async () => t.calls.length === 1 && t.settled())
  assert.deepEqual(t.calls, ['a'])
  assert.deepEqual((await t.get()).report.machines.map((m) => m.included), [true, true, false])
  await t.handlers['filter.set']({ key: 'm:env:a', included: false })
  await t.handlers['usage.refresh']()
  await until(t.settled)
  assert.deepEqual(t.calls, ['a'])
  await t.worker.stop()
})

test('同步途中开启的设备，这轮结束后接着读', async () => {
  let release
  const t = setup({ stored: { remotes: { 'env:a': true } }, collectEnv: (id) => (id === 'a' ? new Promise((r) => { release = () => r(summary()) }) : Promise.resolve(summary())) })
  await until(() => t.calls.length === 1)
  await t.handlers['filter.set']({ key: 'm:env:b', included: true })
  assert.deepEqual(t.calls, ['a'])
  release()
  await until(() => t.calls.length === 2)
  assert.deepEqual(t.calls, ['a', 'b'])
  await t.worker.stop()
})

test('问不到环境列表：沿用存下的设备和数据', async () => {
  const t = setup({ stored: { remotes: { 'env:a': true }, machines: { 'env:a': { name: 'A', syncedAt: 1, summary: summary() } } }, discover: async () => { throw new Error('CLI 不可用') } })
  await until(t.settled)
  assert.deepEqual((await t.get()).report.machines.map((m) => m.id), ['local', 'env:a'])
  assert.ok(t.store.machines['env:a'].summary)
  await t.worker.stop()
})

test('设备名单优先来自 `orca host list --include-wsl`，包含 WSL 实例', async () => {
  const seen = []
  const list = await discoverMachines(async (args) => {
    seen.push(args.join(' '))
    return {
      hosts: [
        { kind: 'local', id: 'local', name: 'this machine', platform: 'darwin' },
        { kind: 'ssh', id: 'ssh-1', name: 'github.com' },
        { kind: 'environment', id: 'x', name: '工作机', platform: 'win32' },
        { kind: 'wsl', id: 'relayed-wsl:x:wsl%3Aubuntu', name: 'Ubuntu on 工作机', platform: 'linux', server: '工作机' }
      ]
    }
  })
  assert.deepEqual(seen, ['host list --include-wsl'])
  assert.deepEqual(list.slice(1), [
    { id: 'env:x', name: '工作机', kind: 'remote', envId: 'x', platform: 'win32' },
    { id: 'env:relayed-wsl:x:wsl%3Aubuntu', name: 'Ubuntu on 工作机', kind: 'remote', envId: 'relayed-wsl:x:wsl%3Aubuntu', platform: 'linux', wsl: true, server: '工作机' }
  ])
})

test('旧版 Orca 问不到 host list 时回退到 `orca environment list`', async () => {
  const seen = []
  const list = await discoverMachines(async (args) => {
    seen.push(args.join(' '))
    if (args[0] === 'host') throw new Error('unknown command')
    return {
      environments: [
        { id: 'x', name: '工作机', hostPlatform: 'linux', endpoints: [] },
        { id: 'wsl:ubuntu-26.04', name: 'Ubuntu-26.04', hostPlatform: 'linux', endpoints: [] }
      ]
    }
  })
  assert.deepEqual(seen, ['host list --include-wsl', 'environment list'])
  assert.deepEqual(list.slice(1), [
    { id: 'env:x', name: '工作机', kind: 'remote', envId: 'x', platform: 'linux' },
    { id: 'env:wsl:ubuntu-26.04', name: 'Ubuntu-26.04', kind: 'remote', envId: 'wsl:ubuntu-26.04', platform: 'linux', wsl: true }
  ])
})

test('Windows 本地 WSL（kind: environment, id: wsl:...）识别为 wsl: true 且默认关闭', async () => {
  const found = await discoverMachines(async () => ({
    hosts: [
      { kind: 'local', id: 'local', name: 'DESKTOP', platform: 'win32' },
      { kind: 'environment', id: 'wsl:ubuntu-26.04', name: 'Ubuntu-26.04', platform: 'linux' }
    ]
  }))
  assert.deepEqual(found.slice(1), [
    { id: 'env:wsl:ubuntu-26.04', name: 'Ubuntu-26.04', kind: 'remote', envId: 'wsl:ubuntu-26.04', platform: 'linux', wsl: true }
  ])

  const t = setup({ discover: async () => found })
  await until(t.settled)
  await t.handlers['usage.refresh']()
  await until(t.settled)
  assert.deepEqual(t.calls, [])
  const { report: R } = await t.get()
  assert.equal(R.machines[1].wsl, true)
  assert.equal(R.machines[1].included, false)
  assert.match(mainView(R, S), /还有 1 台 WSL 设备默认未开启，去设置里开启/)
  await t.worker.stop()

  // 旧缓存没有 wsl 字段时，remembered() 也从 env:wsl:... 推导出 wsl: true
  const t2 = setup({
    stored: { machines: { 'env:wsl:ubuntu-26.04': { name: 'Ubuntu-26.04' } } },
    discover: async () => { throw new Error('CLI 不可用') }
  })
  await until(t2.settled)
  const { report: R2 } = await t2.get()
  assert.equal(R2.machines[1].wsl, true)
  assert.equal(R2.machines[1].included, false)
  await t2.worker.stop()
})
