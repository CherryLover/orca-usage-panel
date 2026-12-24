// ============================================================================
//  解 zstd：优先用 Node 自带的，没有或者靠不住就用系统的 zstd 命令，都没有抛 no-zstd
//  靠不住：22.15 起就有自带的，但早期版本整文件解压时只解第一帧、文件被截断也不报错（24.22.1 起正常）。
//  不查版本号，每个进程拿两个十几字节的样本试一次（sound）
//  整个文件边解边切行，不把解开的内容全放进内存；读坏了抛 bad-zstd，由 main.mjs 记成「没算进来」
// ============================================================================
import { spawn, spawnSync } from 'node:child_process'
import { createReadStream, existsSync } from 'node:fs'
import { StringDecoder } from 'node:string_decoder'
import * as zlib from 'node:zlib'

const COMMANDS = ['/opt/homebrew/bin/zstd', '/usr/local/bin/zstd', '/usr/bin/zstd', '/bin/zstd']
const MAX_LINE = 16 * 1024 * 1024 // 比这还长的行是工具输出或图片，不会是用量，跳过

const failed = (code) => Object.assign(new Error(code), { code })
const command = () => COMMANDS.find((p) => existsSync(p)) || 'zstd' // 界面程序的 PATH 里常常没有 homebrew

// 一小段（可以是接在一起的几帧）；each 是把它切成单帧的函数，Node 自带的一次只解一帧
// 交进来的都是量过长度的完整单帧，上面那两个毛病碰不到，所以这里不用自检
export function unzstd(buf, each, native = zlib.zstdDecompressSync) {
  if (!buf.length) return ''
  if (native) { try { return each(buf).map((b) => native(b).toString('utf8')).join('') } catch { throw failed('bad-zstd') } }
  const r = spawnSync(command(), ['-dcq'], { input: buf, maxBuffer: 1024 * 1024 * 1024 })
  if (r.error) throw failed(r.error.code === 'ENOENT' ? 'no-zstd' : 'bad-zstd')
  if (r.status) throw failed('bad-zstd')
  return r.stdout.toString('utf8')
}

// 整个文件：每解出一块就把其中完整的行交给 onLines
export async function zstdLines(path, onLines, { native = zlib.createZstdDecompress, cli = command() } = {}) {
  const lines = splitter(onLines)
  for await (const chunk of native && (await sound(native)) ? viaNode(path, native) : viaCommand(path, cli)) lines.push(chunk)
  lines.end()
}

// ---- 自检：两帧接在一起要解出两帧，截掉尾巴的一帧要报错 ----
const TWO = Buffer.from('KLUv/SACEQAAQQootS/9IAIRAABCCg==', 'base64') // "A\n" + "B\n"
const CUT = Buffer.from('KLUv/SACEQA=', 'base64') // "A\n" 那一帧少了最后 3 字节
const checked = new Map()

function sound(create) {
  if (!checked.has(create)) checked.set(create, Promise.all([drain(create, TWO), drain(create, CUT)]).then(([two, cut]) => two === 'A\nB\n' && cut === null))
  return checked.get(create)
}

// 解出来的文字；出错是 null
function drain(create, buf) {
  return new Promise((resolve) => {
    const out = []
    try { create().on('data', (d) => out.push(d)).on('end', () => resolve(Buffer.concat(out).toString('utf8'))).on('error', () => resolve(null)).end(buf) } catch { resolve(null) }
  })
}

async function* viaNode(path, create) {
  const file = createReadStream(path)
  const out = create()
  file.on('error', (e) => out.destroy(e))
  try { yield* file.pipe(out) } catch { throw failed('bad-zstd') } finally { file.destroy() }
}

async function* viaCommand(path, cli) {
  const p = spawn(cli, ['-dcq', '--', path], { stdio: ['ignore', 'pipe', 'ignore'] })
  const done = new Promise((resolve) => { p.on('error', (e) => resolve(e.code === 'ENOENT' ? 'no-zstd' : 'bad-zstd')); p.on('close', (code) => resolve(code === 0 ? null : 'bad-zstd')) })
  // 读完了就等它自己退出：先杀掉会拿不到退出码，坏文件就被当成好的了；中途不读了才杀
  let drained = false
  try { yield* p.stdout; drained = true } finally { if (!drained) p.kill() }
  const why = await done
  if (why) throw failed(why)
}

function splitter(onLines) {
  const text = new StringDecoder('utf8')
  let rest = ''
  let skipping = false // 正在跳过一条超长的行
  return {
    push(chunk) {
      const parts = (rest + text.write(chunk)).split('\n')
      rest = parts.pop()
      if (skipping && parts.length) { parts.shift(); skipping = false }
      if (skipping || rest.length > MAX_LINE) { rest = ''; skipping = true }
      if (parts.length) onLines(parts)
    },
    end() { if (rest && !skipping) onLines([rest]) }
  }
}
