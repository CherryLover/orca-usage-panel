// ============================================================================
//  构建：
//   1. 采集端 src/collect/cli.mjs → 打成一个 cjs 脚本 src/worker/collector.cjs（明文，方便审阅）
//      （用户开启某台远程设备后，worker 经终端把它送过去运行）
//   2. 面板 src/panel/* → 内联成一个 panel/index.html（Orca 面板只认内联脚本和样式）
// ============================================================================
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const out = process.argv[2] ? process.argv[2].replace(/\/?$/, '/') : root // 测试时构建到别处，和提交的产物比对
const read = (p) => readFileSync(root + p, 'utf8')

// ---- 1. 采集脚本 ----
const esbuildArgs = ['-y', 'esbuild@0.24.0', 'src/collect/cli.mjs', '--bundle', '--platform=node', '--format=cjs',
  '--target=node22', '--charset=utf8', '--legal-comments=none', '--banner:js=// 由 scripts/build.mjs 从 src/collect/ 打包生成，勿手改', `--outfile=${out}src/worker/collector.cjs`]
const winNpx = process.platform === 'win32' ? join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js') : ''
if (winNpx && existsSync(winNpx)) execFileSync(process.execPath, [winNpx, ...esbuildArgs], { cwd: root, stdio: 'inherit' })
else execFileSync('npx', esbuildArgs, { cwd: root, stdio: 'inherit' })

// ---- 2. 面板 ----
const flatten = (src) => src.replace(/^import [^\n]*\n/gm, '').replace(/^export \{[^\n]*\n/gm, '').replace(/^export (?=(const|function|let|class|async function) )/gm, '')
// 顺序就是拼接顺序：被用到的常量要在前面。顶层名字在所有文件里不能重复（拼成一个作用域）
const modules = ['src/shared/goods.js', 'src/shared/i18n.js', 'src/shared/cost.js', 'src/shared/quota.js',
  ...['format', 'model', 'dom', 'goods', 'insight', 'motion', 'odometer', 'save', 'slider'].map((n) => `src/panel/core/${n}.js`), ...['shapes', 'rides', 'generic', 'goods', 'care', 'card'].map((n) => `src/panel/share/${n}.js`),
  'src/panel/views/frame.js', 'src/panel/share/dialog.js', 'src/panel/share/deliver.js',
  ...['filters', 'goods', 'overview', 'sessions', 'activity', 'quota', 'alerts', 'settings', 'main'].map((n) => `src/panel/views/${n}.js`), 'src/panel/app.js']
const script = modules.map((p) => `// ---- ${p}\n${flatten(read(p))}`).join('\n')
const html = read('src/panel/panel.html')
  .replace('/* PANEL_CSS */', () => read('src/panel/panel.css') + read('src/panel/slider.css') + read('src/panel/goods.css'))
  .replace('/* PANEL_JS */', () => `;(() => {\n'use strict'\n${script}\n})()`)
mkdirSync(out + 'panel', { recursive: true })
writeFileSync(out + 'panel/index.html', html)
console.log('panel/index.html built')
