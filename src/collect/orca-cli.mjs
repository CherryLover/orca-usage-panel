// ============================================================================
//  Orca 自己的命令行：找到它、跑一条命令、拿 JSON
//  worker 用它问环境和开远程终端；采集端在每台机器上用它读额度
// ============================================================================
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { posix, win32 } from 'node:path'

const inApp = (dir) => posix.join(dir, 'Applications', 'Orca.app', 'Contents', 'Resources', 'bin', 'orca')

// Linux 桌面版的命令叫 orca-ide：裸的 orca 在那里通常是 GNOME 的读屏软件，叫起来会开始念屏幕
const NAME = { win32: 'orca.exe', linux: 'orca-ide' }
// 安装脚本认的几个目录；/usr/bin 是 deb / rpm 登记的，~/.local/bin 是 AppImage 登记的
const onLinux = (home) => [
  '/usr/bin/orca-ide',
  ...['Orca', 'orca-ide', 'orca'].map((d) => `/opt/${d}/resources/bin/orca-ide`),
  posix.join(home, '.local', 'bin', 'orca-ide')
]
// 叫 orca 的只信远程运行时自己放的那一个（…/cli/bin/orca），环境变量指过来的也一样
const safeOnLinux = (c) => posix.isAbsolute(c) && (posix.basename(c) !== 'orca' || c.endsWith('/cli/bin/orca'))

export function orcaCli({
  env = process.env,
  platform = process.platform,
  resourcesPath = process.resourcesPath,
  execPath = process.execPath,
  home = homedir(),
  exists = existsSync
} = {}) {
  const win = platform === 'win32', linux = platform === 'linux'
  const p = win ? win32 : posix
  const bin = NAME[platform] || 'orca'
  const candidates = [
    env.ORCA_CLI,
    env.ORCA_CLI_COMMAND,
    resourcesPath && p.join(resourcesPath, 'bin', bin),
    win && execPath && p.join(p.dirname(execPath), 'resources', 'bin', bin),
    win && env.LOCALAPPDATA && p.join(env.LOCALAPPDATA, 'Programs', 'orca', 'resources', 'bin', bin),
    win && p.join(home, 'AppData', 'Local', 'Programs', 'orca', 'resources', 'bin', bin),
    ...(linux ? onLinux(home) : win ? [] : [inApp('/'), inApp(home)]),
    p.join(home, '.orca', 'cli', 'bin', bin), // 只装了远程运行时的机器
    linux && p.join(home, '.orca', 'cli', 'bin', 'orca') // 旧一些的远程运行时只放这个名字
  ].filter((c) => c && (!linux || safeOnLinux(c)))
  return candidates.find((c) => exists(c)) || (linux ? bin : 'orca')
}

export function cliRun(args, { cli = orcaCli(), timeout = 60_000 } = {}) {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  return new Promise((resolve, reject) => {
    execFile(cli, [...args, '--json'], { timeout, maxBuffer: 64 * 1024 * 1024, env, windowsHide: true }, (error, stdout) => {
      let out = null
      try { out = JSON.parse(stdout) } catch { /* 不是 JSON */ }
      if (out && out.ok) return resolve(out.result)
      reject(new Error((out && out.error && out.error.message) || (error && error.message) || 'cli-failed'))
    })
  })
}
