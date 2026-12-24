// ============================================================================
//  Orca 自己的命令行：找到它、跑一条命令、拿 JSON
//  worker 用它问环境和开远程终端；采集端在每台机器上用它读额度
// ============================================================================
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { posix, win32 } from 'node:path'

const inApp = (dir) => posix.join(dir, 'Applications', 'Orca.app', 'Contents', 'Resources', 'bin', 'orca')

export function orcaCli({
  env = process.env,
  platform = process.platform,
  resourcesPath = process.resourcesPath,
  execPath = process.execPath,
  home = homedir(),
  exists = existsSync
} = {}) {
  const p = platform === 'win32' ? win32 : posix
  const bin = platform === 'win32' ? 'orca.exe' : 'orca'
  const candidates = [
    env.ORCA_CLI,
    env.ORCA_CLI_COMMAND,
    resourcesPath && p.join(resourcesPath, 'bin', bin),
    platform === 'win32' && execPath && p.join(p.dirname(execPath), 'resources', 'bin', bin),
    platform === 'win32' && env.LOCALAPPDATA && p.join(env.LOCALAPPDATA, 'Programs', 'orca', 'resources', 'bin', bin),
    platform === 'win32' && p.join(home, 'AppData', 'Local', 'Programs', 'orca', 'resources', 'bin', bin),
    platform !== 'win32' && inApp('/'),
    platform !== 'win32' && inApp(home),
    p.join(home, '.orca', 'cli', 'bin', bin) // 只装了远程运行时的机器
  ].filter(Boolean)
  return candidates.find((c) => exists(c)) || 'orca'
}

export function cliRun(args, { cli = orcaCli(), timeout = 60_000 } = {}) {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  return new Promise((resolve, reject) => {
    execFile(cli, [...args, '--json'], { timeout, maxBuffer: 64 * 1024 * 1024, env }, (error, stdout) => {
      let out = null
      try { out = JSON.parse(stdout) } catch { /* 不是 JSON */ }
      if (out && out.ok) return resolve(out.result)
      reject(new Error((out && out.error && out.error.message) || (error && error.message) || 'cli-failed'))
    })
  })
}
