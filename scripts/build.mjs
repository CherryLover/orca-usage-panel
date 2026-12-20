// ============================================================================
//  构建：
//   1. 采集端 src/collect/cli.mjs → 打成一个 cjs 脚本 → gzip+base64 → src/worker/payload.mjs
//      （worker 经终端把它送到远程机器上运行）
//   2. 面板 src/panel/* → 内联成一个 panel/index.html（Orca 面板只认内联脚本和样式）
// ============================================================================
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const root = new URL('../', import.meta.url).pathname
const read = (p) => readFileSync(root + p, 'utf8')

// ---- 1. 采集脚本 ----
execFileSync('npx', ['-y', 'esbuild@0.24.0', 'src/collect/cli.mjs', '--bundle', '--platform=node', '--format=cjs',
  '--target=node22', '--minify', '--legal-comments=none', '--outfile=dist/collector.cjs'], { cwd: root, stdio: 'inherit' })
const code = readFileSync(root + 'dist/collector.cjs')
const hash = createHash('sha256').update(code).digest('hex').slice(0, 12)
writeFileSync(root + 'src/worker/payload.mjs', [
  '// 由 scripts/build.mjs 生成，勿手改：采集脚本（gzip + base64）',
  `export const COLLECTOR_HASH = '${hash}'`,
  `export const COLLECTOR_B64 = '${gzipSync(code, { level: 9 }).toString('base64')}'`,
  ''
].join('\n'))
console.log(`collector ${code.length} B → payload ${hash}`)

// ---- 2. 面板 ----
const flatten = (src) => src.replace(/^import [^\n]*\n/gm, '').replace(/^export \{[^\n]*\n/gm, '').replace(/^export (?=(const|function|let|class|async function) )/gm, '')
const modules = ['src/panel/format.js', 'src/panel/model.js', 'src/panel/charts.js', 'src/panel/views.js', 'src/panel/settings.js', 'src/panel/app.js']
const script = modules.map((p) => `// ---- ${p}\n${flatten(read(p))}`).join('\n')
const html = read('src/panel/panel.html')
  .replace('/* PANEL_CSS */', () => read('src/panel/panel.css'))
  .replace('/* PANEL_JS */', () => `;(() => {\n'use strict'\n${script}\n})()`)
writeFileSync(root + 'panel/index.html', html)
console.log('panel/index.html built')
