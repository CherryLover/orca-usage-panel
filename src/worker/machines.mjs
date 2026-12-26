// ============================================================================
//  设备 = 本机 + Orca 里配对的每个远程环境（`orca environment list`）
//  名字照 Orca：本机用电脑名（Orca 显示的就是它），远程环境用 Orca 里的环境名
//  这里只列名单，不连接任何远程设备
// ============================================================================
import { execFileSync } from 'node:child_process'
import { hostname } from 'node:os'
import { cliRun } from '../collect/orca-cli.mjs'

function localName(platform = process.platform) {
  if (platform === 'darwin') {
    try { return execFileSync('scutil', ['--get', 'ComputerName'], { encoding: 'utf8', timeout: 2000 }).trim() } catch { /* 用主机名 */ }
  }
  return hostname().replace(/\.local$/, '')
}

export const localMachine = () => ({ id: 'local', name: localName(), kind: 'local' })

const isWslId = (id) => /^wsl:/i.test(String(id || ''))

export async function discoverMachines(run = cliRun) {
  try {
    const { hosts } = await run(['host', 'list', '--include-wsl'])
    if (Array.isArray(hosts)) {
      return [
        localMachine(),
        ...hosts
          .filter((h) => h && (h.kind === 'environment' || h.kind === 'wsl'))
          .map((h) => {
            const wsl = h.kind === 'wsl' || isWslId(h.id)
            return {
              id: `env:${h.id}`,
              name: h.name,
              kind: 'remote',
              envId: h.id,
              ...(h.platform ? { platform: h.platform } : {}),
              ...(wsl ? { wsl: true } : {}),
              ...(h.kind === 'wsl' ? { server: h.server || null } : h.server ? { server: h.server } : {})
            }
          })
      ]
    }
  } catch { /* 旧版 Orca 回退到 environment list */ }
  const { environments = [] } = await run(['environment', 'list'])
  return [
    localMachine(),
    ...environments.map((e) => ({
      id: `env:${e.id}`,
      name: e.name,
      kind: 'remote',
      envId: e.id,
      ...(e.hostPlatform ? { platform: e.hostPlatform } : {}),
      ...(isWslId(e.id) ? { wsl: true } : {})
    }))
  ]
}
