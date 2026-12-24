// ============================================================================
//  点状态栏「今日」：把右侧边栏切到我们的面板
//    清单里的 sidebar.right.toggle 只会开关侧边栏，不管现在是哪一页；插件接口里没有「打开自己的面板」，
//    所以用 Orca 自己的命令行 `orca plugin open`。它只切页，不抢焦点；停在用户上次看的页签
// ============================================================================
import { fileURLToPath } from 'node:url'
import { cliRun } from '../collect/orca-cli.mjs'

const ID = 'multi-machine-usage', PANEL = 'usage'
const TIMEOUT_MS = 8000

// Orca 不告诉插件自己的编号：装来的在 …/plugins/<发布者>.<id>/ 下面，开发目录一律是 local.<id>
export function pluginKey(file = fileURLToPath(import.meta.url)) {
  const m = new RegExp(`[\\\\/]plugins[\\\\/]([a-z0-9-]+\\.${ID})[\\\\/]`).exec(file)
  return m ? m[1] : `local.${ID}`
}

// 连点只跑一次；打不开（比如还没有工作区）只记日志，不弹错误
export function createOpener({ run = cliRun, key = pluginKey(), log = () => {} } = {}) {
  let going = null
  return () => (going ||= run(['plugin', 'open', key, '--panel', PANEL], { timeout: TIMEOUT_MS })
    .then(() => ({ opened: true }), (e) => { log(`Couldn't open the panel: ${e.message}`); return { opened: false } })
    .finally(() => { going = null }))
}
