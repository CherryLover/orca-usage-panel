// ============================================================================
//  设备 = 本机 + Orca 里配对的每个远程环境（orca-environments.json）
//  名字照 Orca：本机用电脑名（Orca 显示的就是它），远程环境用 Orca 里的环境名
// ============================================================================
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import { join } from 'node:path'

export function orcaUserData(home = homedir(), platform = process.platform) {
  if (platform === 'darwin') return join(home, 'Library', 'Application Support', 'orca')
  if (platform === 'win32') return join(process.env.APPDATA || join(home, 'AppData', 'Roaming'), 'orca')
  return join(process.env.XDG_CONFIG_HOME || join(home, '.config'), 'orca')
}

function localName(platform = process.platform) {
  if (platform === 'darwin') {
    try { return execFileSync('scutil', ['--get', 'ComputerName'], { encoding: 'utf8', timeout: 2000 }).trim() } catch { /* 用主机名 */ }
  }
  return hostname().replace(/\.local$/, '')
}

export function environments(userData = orcaUserData()) {
  try { return JSON.parse(readFileSync(join(userData, 'orca-environments.json'), 'utf8')).environments || [] } catch { return [] }
}

export function discoverMachines({ userData = orcaUserData() } = {}) {
  return [
    { id: 'local', name: localName(), kind: 'local' },
    ...environments(userData).map((e) => ({ id: `env:${e.id}`, name: e.name, kind: 'remote', envId: e.id }))
  ]
}
