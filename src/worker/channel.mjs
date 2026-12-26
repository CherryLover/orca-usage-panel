// ============================================================================
//  Orca 通道：在远程环境的某个工作区里开一个后台终端，跑采集脚本，再把输出读回来
//
//  插件宿主 API 只看得到本机这一个 Orca 运行时；配对的远程环境
//  要经 Orca 自己的 CLI：`orca terminal create/read/close --environment <环境>`，走的是 Orca 的连接。
//
//  终端里敲的只有一行 `printf %s <base64> | base64 -d | sh`，所以 zsh / bash / fish 都一样。
//  sh 脚本：找 node（Orca 远程运行时自带的 ~/.orca-remote/runtimes/*/bin/node，没有再用 PATH 里的）
//         → 采集脚本按哈希缓存在 ~/.cache/orca-usage-panel → 运行，按页打印结果
// ============================================================================
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync, gzipSync } from 'node:zlib'
import { cliRun } from '../collect/orca-cli.mjs'

// 自己抛的错误都是代号（no-node、timeout…），面板按当前语言翻译，见 shared/i18n.js 的 errors
const TAG = '@@OUP'
const POLL_MS = 1000
const TIMEOUT_MS = 180_000
const WIN_CHUNK = 1200
const WIN_UNZIP = '$r=[Convert]::FromBase64String(([IO.File]::ReadAllText($b) -replace \'[^A-Za-z0-9+/=]\',\'\'));$ms=[IO.MemoryStream]::new($r);$gz=[IO.Compression.GzipStream]::new($ms,[IO.Compression.CompressionMode]::Decompress);$o=[IO.File]::Create($f);$gz.CopyTo($o);$o.Dispose();$gz.Dispose();$ms.Dispose();Remove-Item -Force $b'

// 采集脚本以明文提交（collector.cjs，由 scripts/build.mjs 打包）；要送去远程时才压缩
let collector = null
function loadCollector() {
  if (collector) return collector
  const code = readFileSync(new URL('./collector.cjs', import.meta.url))
  return (collector = { hash: createHash('sha256').update(code).digest('hex').slice(0, 12), b64: gzipSync(code, { level: 9 }).toString('base64') })
}

const prelude = () => [
  // 优先用 Orca 远程运行时自带的 Node（版本够新，有 node:sqlite 和 zstd），没有再用 PATH 里的
  'N=$(ls -d "$HOME"/.orca-remote/runtimes/*/bin/node 2>/dev/null | tail -n 1)',
  '[ -n "$N" ] || N=$(command -v node 2>/dev/null)',
  '[ -n "$N" ] || { echo "@@""OUP $NONCE ERROR no-node"; exit 0; }',
  'D="$HOME/.cache/orca-usage-panel"; F="$D/collector-' + loadCollector().hash + '.cjs"; mkdir -p "$D"'
].join('\n')

const script = (nonce, body) => `NONCE=${nonce}\n${prelude()}\n${body}\n`

function runScript(nonce, tz) {
  const install = `[ -f "$F" ] || "$N" -e 'require("fs").writeFileSync(process.argv[1], require("zlib").gunzipSync(Buffer.from(process.argv[2], "base64")))' "$F" '${loadCollector().b64}'`
  return script(nonce, `${install}\n"$N" "$F" run ${nonce} '${tz.replace(/[^\w/+-]/g, '')}'`)
}

const pageScript = (nonce, k) => script(nonce, `"$N" "$F" page ${nonce} ${k}`)
export const typed = (sh) => `printf %s ${Buffer.from(sh).toString('base64')} | base64 -d | sh`

const WIN_FIND_NODE = `$n=(Get-ChildItem (Join-Path $HOME '.orca-remote\\runtimes\\*\\node.exe'),(Join-Path $HOME '.orca-remote\\runtimes\\*\\bin\\node.exe') -ErrorAction SilentlyContinue|Select-Object -Last 1).FullName;if(-not $n){$n=(Get-Command node -ErrorAction SilentlyContinue).Source}`

function winRunCmd(nonce, tz) {
  const h = loadCollector().hash
  const safeTz = tz.replace(/[^\w/+-]/g, '')
  return `Remove-Module PSReadLine -ErrorAction SilentlyContinue;$d=Join-Path $HOME '.cache\\orca-usage-panel';$f=Join-Path $d 'collector-${h}.cjs';${WIN_FIND_NODE};if(-not $n){Write-Output ('@@'+'OUP ${nonce} ERROR no-node')}elseif(Test-Path $f){& $n $f run ${nonce} '${safeTz}'}else{New-Item -ItemType Directory -Force -Path $d|Out-Null;Write-Output ('@@'+'OUP ${nonce} NEED')}`
}

function winPageCmd(nonce, k) {
  const h = loadCollector().hash
  return `$d=Join-Path $HOME '.cache\\orca-usage-panel';$f=Join-Path $d 'collector-${h}.cjs';${WIN_FIND_NODE};if(-not $n){Write-Output ('@@'+'OUP ${nonce} ERROR no-node')}else{& $n $f page ${nonce} ${k}}`
}

// ---- 在终端输出里找第 k 页；没打印完返回 null ----
export function parsePage(lines, nonce, k) {
  const clean = lines.map((l) => l.trim())
  const err = clean.find((l) => l.startsWith(`${TAG} ${nonce} ERROR`))
  if (err) throw new Error(err.slice(`${TAG} ${nonce} ERROR `.length).trim() || 'collect-failed')
  const begin = clean.findIndex((l) => l.startsWith(`${TAG} ${nonce} BEGIN ${k} `))
  const end = clean.findIndex((l) => l.startsWith(`${TAG} ${nonce} END ${k}`))
  if (begin < 0 || end < begin) return null
  const pages = Number(clean[begin].split(/\s+/)[4]) || 1
  // 终端可能把长行折成几行：只留 base64 字符再拼起来
  return { pages, text: clean.slice(begin + 1, end).join('').replace(/[^A-Za-z0-9+/=]/g, '') }
}

function parseNeed(lines, nonce) {
  return lines.some((l) => l.trim() === `${TAG} ${nonce} NEED`)
}

export function decode(text) {
  return JSON.parse(gunzipSync(Buffer.from(text, 'base64')).toString('utf8'))
}

// ============================================================================
//  传输：Orca CLI（真用）/ 任意实现了 create·read·close 的对象（测试用）
// ============================================================================
export function cliTransport(envId, worktreeId, { platform } = {}) {
  const env = ['--environment', envId]
  const cursors = {}
  return {
    async create(command) {
      const shell = platform === 'win32' ? ['--shell', 'powershell.exe'] : []
      const r = await cliRun(['terminal', 'create', ...env, '--worktree', `id:${worktreeId}`, ...shell, '--title', 'Usage collector', '--command', command])
      return r.terminal.handle
    },
    async send(handle, text) {
      let retry = []
      for (let attempt = 0; ; attempt++) {
        try {
          await cliRun(['terminal', 'send', ...env, '--terminal', handle, '--text', text, '--enter', ...retry])
          return
        } catch (e) {
          if (attempt >= 2 || !/Could not connect/i.test(e.message)) throw e
          const m = e.message.match(/--retry-request\s+([0-9a-f-]+)/i)
          if (m) retry = ['--retry-request', m[1]]
          await sleep(800 * (attempt + 1))
        }
      }
    },
    // 不带游标的读取最多给 ~500 行尾巴；从 0 开始按游标往后读，读到的行不重叠，攒起来就是全部输出
    async read(handle) {
      const seen = (cursors[handle] = cursors[handle] || { at: '0', lines: [] })
      for (let i = 0; i < 50; i++) {
        const t = (await cliRun(['terminal', 'read', ...env, '--terminal', handle, '--cursor', seen.at, '--limit', '5000'])).terminal
        seen.lines.push(...(t.tail || []))
        const moved = t.nextCursor !== seen.at
        seen.at = t.nextCursor
        if (!t.limited || !moved) break
      }
      return seen.lines
    },
    close(handle) { delete cursors[handle]; return cliRun(['terminal', 'close', ...env, '--terminal', handle]).catch(() => {}) }
  }
}

// 环境里随便挑一个工作区（终端必须开在工作区里）；一个都没有返回 null
export async function firstWorktree(envId) {
  const r = await cliRun(['worktree', 'list', '--environment', envId, '--limit', '5'])
  const ws = r.worktrees || []
  return ws.length ? ws[0].id : null
}

async function uploadAndRunWin(t, handle, nonce, tz) {
  const { hash, b64 } = loadCollector()
  const safeTz = tz.replace(/[^\w/+-]/g, '')
  await t.send(handle, `$b=Join-Path $d 'collector-${hash}.cjs.b64';[IO.File]::WriteAllText($b,'')`)
  for (let i = 0; i < b64.length; i += WIN_CHUNK) {
    await t.send(handle, `[IO.File]::AppendAllText($b,'${b64.slice(i, i + WIN_CHUNK)}')`)
  }
  await t.send(handle, `try{${WIN_UNZIP};& $n $f run ${nonce} '${safeTz}'}catch{Write-Output ('@@'+'OUP ${nonce} ERROR upload-failed')}`)
}

async function runInTerminal(t, command, nonce, k, { signal, onNeed } = {}) {
  const handle = await t.create(command)
  let uploaded = false
  try {
    const until = Date.now() + TIMEOUT_MS
    while (Date.now() < until) {
      if (signal && signal.aborted) throw new Error('cancelled')
      await sleep(POLL_MS)
      const lines = await t.read(handle)
      const page = parsePage(lines, nonce, k)
      if (page) return page
      if (onNeed && !uploaded && parseNeed(lines, nonce)) {
        uploaded = true
        await onNeed(handle)
      }
    }
    throw new Error('timeout')
  } finally {
    t.close(handle)
  }
}

export async function collectRemote(transport, { tz, signal, platform } = {}) {
  const nonce = randomBytes(6).toString('hex')
  if (platform === 'win32') {
    const first = await runInTerminal(transport, winRunCmd(nonce, tz), nonce, 0, {
      signal,
      onNeed: (handle) => uploadAndRunWin(transport, handle, nonce, tz)
    })
    let text = first.text
    for (let k = 1; k < first.pages; k++) text += (await runInTerminal(transport, winPageCmd(nonce, k), nonce, k, { signal })).text
    return decode(text)
  }
  const first = await runInTerminal(transport, typed(runScript(nonce, tz)), nonce, 0, { signal })
  let text = first.text
  for (let k = 1; k < first.pages; k++) text += (await runInTerminal(transport, typed(pageScript(nonce, k)), nonce, k, { signal })).text
  return decode(text)
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)) }
