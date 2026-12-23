// 复制分享图：收齐才动剪贴板，临时文件用完就删，没真的复制成就不说成功
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { copyImage, createClipboard } from '../src/worker/clipboard.mjs'

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(3000, 7)])
const parts = (buf, size = 1500) => buf.toString('base64').match(new RegExp(`.{1,${size}}`, 'g'))

test('分片收齐后一次复制，顺序乱、串了号都拒绝', async () => {
  const got = []
  const h = createClipboard(async (b) => { got.push(b); return true })
  const p = parts(PNG)
  assert.ok(p.length > 1)
  for (let i = 0; i < p.length; i++) assert.deepEqual(await h({ id: 'a', i, n: p.length, part: p[i] }), { copied: i === p.length - 1 })
  assert.deepEqual(got, [PNG])
  await assert.rejects(h({ id: 'a', i: 1, n: 3, part: p[1] }), /expired/)
  await h({ id: 'a', i: 0, n: 3, part: p[0] })
  await assert.rejects(h({ id: 'b', i: 1, n: 3, part: p[1] }), /expired/)
  await assert.rejects(h({ id: 'a', i: 2, n: 3, part: p[2] }), /expired/)
})

test('不是 PNG、命令失败、系统不支持：copied 都是 false', async () => {
  const yes = createClipboard(async () => true), no = createClipboard(async () => false)
  assert.deepEqual(await yes({ id: 'a', i: 0, n: 1, part: Buffer.from('hello').toString('base64') }), { copied: false })
  assert.deepEqual(await no({ id: 'a', i: 0, n: 1, part: PNG.toString('base64') }), { copied: false })
  assert.equal(await copyImage(PNG, { platform: 'aix' }), false)
})

test('临时文件只在命令运行时存在；Linux 先 wl-copy 再 xclip', async () => {
  const seen = []
  const exec = (ok) => async (c) => { const f = c[1].at(-1); seen.push([c[0], f]); assert.deepEqual(readFileSync(f), PNG); return ok(c) }
  assert.equal(await copyImage(PNG, { platform: 'darwin', exec: exec(() => true) }), true)
  assert.equal(await copyImage(PNG, { platform: 'linux', exec: exec((c) => c[0] === 'xclip') }), true)
  assert.deepEqual(seen.map((x) => x[0]), ['osascript', 'sh', 'xclip'].map((x, i) => (i === 2 ? 'xclip' : x)))
  for (const [, f] of seen.filter(([, f]) => f)) assert.equal(existsSync(f), false)
})
