import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { cliRun, orcaCli } from '../src/collect/orca-cli.mjs'

const makeExists = (set) => (p) => set.has(p)

test('win32：按优先级查找 orca.exe，全部不存在时回退到 orca', () => {
  const base = {
    platform: 'win32',
    env: {
      ORCA_CLI: 'C:\\custom\\orca.exe',
      ORCA_CLI_COMMAND: 'C:\\cmd\\orca.exe',
      LOCALAPPDATA: 'C:\\Users\\alice\\AppData\\Local'
    },
    resourcesPath: 'C:\\res\\resources',
    execPath: 'C:\\app\\Orca.exe',
    home: 'C:\\Users\\alice'
  }
  const order = [
    'C:\\custom\\orca.exe',
    'C:\\cmd\\orca.exe',
    'C:\\res\\resources\\bin\\orca.exe',
    'C:\\app\\resources\\bin\\orca.exe',
    'C:\\Users\\alice\\AppData\\Local\\Programs\\orca\\resources\\bin\\orca.exe',
    'C:\\Users\\alice\\.orca\\cli\\bin\\orca.exe'
  ]
  for (let i = 0; i < order.length; i++) {
    assert.equal(orcaCli({ ...base, exists: makeExists(new Set(order.slice(i))) }), order[i])
  }
  const fromHome = 'C:\\Users\\bob\\AppData\\Local\\Programs\\orca\\resources\\bin\\orca.exe'
  assert.equal(orcaCli({ platform: 'win32', env: {}, resourcesPath: undefined, execPath: 'C:\\other\\node.exe', home: 'C:\\Users\\bob', exists: makeExists(new Set([fromHome])) }), fromHome)
  assert.equal(orcaCli({ ...base, exists: makeExists(new Set()) }), 'orca')
})

test('darwin：查找 Orca.app，都没有时回退到 orca', () => {
  const macApp = '/Applications/Orca.app/Contents/Resources/bin/orca'
  const userMacApp = '/Users/alice/Applications/Orca.app/Contents/Resources/bin/orca'
  assert.equal(orcaCli({ platform: 'darwin', env: {}, resourcesPath: undefined, execPath: '/usr/bin/node', home: '/Users/alice', exists: makeExists(new Set([macApp, userMacApp])) }), macApp)
  assert.equal(orcaCli({ platform: 'darwin', env: {}, resourcesPath: undefined, execPath: '/usr/bin/node', home: '/Users/alice', exists: makeExists(new Set([userMacApp])) }), userMacApp)
  const remoteCli = '/Users/alice/.orca/cli/bin/orca'
  assert.equal(orcaCli({ platform: 'darwin', env: {}, resourcesPath: undefined, home: '/Users/alice', exists: makeExists(new Set([remoteCli])) }), remoteCli)
  assert.equal(orcaCli({ platform: 'darwin', env: {}, resourcesPath: undefined, home: '/Users/alice', exists: () => false }), 'orca')
})

test('linux：只找 orca-ide，按 deb / rpm / AppImage / 远程运行时的位置，都没有时回退到 orca-ide', () => {
  const base = { platform: 'linux', env: {}, resourcesPath: '/opt/Orca/resources', home: '/home/alice' }
  const order = [
    '/opt/Orca/resources/bin/orca-ide',
    '/usr/bin/orca-ide',
    '/opt/orca-ide/resources/bin/orca-ide',
    '/opt/orca/resources/bin/orca-ide',
    '/home/alice/.local/bin/orca-ide',
    '/home/alice/.orca/cli/bin/orca-ide',
    '/home/alice/.orca/cli/bin/orca' // 旧的远程运行时
  ]
  for (let i = 0; i < order.length; i++) assert.equal(orcaCli({ ...base, exists: makeExists(new Set(order.slice(i))) }), order[i])
  assert.equal(orcaCli({ ...base, exists: () => false }), 'orca-ide')
})

test('linux：绝不碰裸的 orca（GNOME 读屏软件），环境变量指过去也不行', () => {
  const screenReader = new Set(['orca', '/usr/bin/orca', '/usr/local/bin/orca', '/bin/orca', '/home/alice/.local/bin/orca', './orca'])
  const base = { platform: 'linux', resourcesPath: undefined, home: '/home/alice', exists: makeExists(screenReader) }
  for (const c of [undefined, ...screenReader]) {
    assert.equal(orcaCli({ ...base, env: { ORCA_CLI: c } }), 'orca-ide', `ORCA_CLI=${c}`)
    assert.equal(orcaCli({ ...base, env: { ORCA_CLI_COMMAND: c } }), 'orca-ide', `ORCA_CLI_COMMAND=${c}`)
  }
  // 指明的照用：自己装的位置，和远程终端里 Orca 自己设的那个
  for (const c of ['/srv/tools/orca-ide', '/home/alice/.orca/cli/bin/orca']) assert.equal(orcaCli({ ...base, env: { ORCA_CLI_COMMAND: c }, exists: makeExists(new Set([c])) }), c)
})

test('cliRun：剔除 ELECTRON_RUN_AS_NODE，避免子进程误入 Node 模式', async () => {
  const prev = process.env.ELECTRON_RUN_AS_NODE
  const dir = mkdtempSync(join(tmpdir(), 'oup-cli-'))
  try {
    process.env.ELECTRON_RUN_AS_NODE = '1'
    const script = join(dir, 'check.cjs')
    writeFileSync(script, 'console.log(JSON.stringify({ ok: true, result: { hasElectronRunAsNode: Boolean(process.env.ELECTRON_RUN_AS_NODE) } }))\n')
    const res = await cliRun([script], { cli: process.execPath })
    assert.deepEqual(res, { hasElectronRunAsNode: false })
  } finally {
    if (prev === undefined) delete process.env.ELECTRON_RUN_AS_NODE
    else process.env.ELECTRON_RUN_AS_NODE = prev
    rmSync(dir, { recursive: true, force: true })
  }
})
