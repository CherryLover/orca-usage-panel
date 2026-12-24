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

test('darwin / linux：查找 Orca.app 与 ~/.orca/cli/bin/orca', () => {
  const macApp = '/Applications/Orca.app/Contents/Resources/bin/orca'
  const userMacApp = '/Users/alice/Applications/Orca.app/Contents/Resources/bin/orca'
  const remoteCli = '/home/alice/.orca/cli/bin/orca'
  assert.equal(orcaCli({ platform: 'darwin', env: {}, resourcesPath: undefined, execPath: '/usr/bin/node', home: '/Users/alice', exists: makeExists(new Set([macApp, userMacApp])) }), macApp)
  assert.equal(orcaCli({ platform: 'darwin', env: {}, resourcesPath: undefined, execPath: '/usr/bin/node', home: '/Users/alice', exists: makeExists(new Set([userMacApp])) }), userMacApp)
  assert.equal(orcaCli({ platform: 'linux', env: {}, resourcesPath: undefined, execPath: '/usr/bin/node', home: '/home/alice', exists: makeExists(new Set([remoteCli])) }), remoteCli)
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
