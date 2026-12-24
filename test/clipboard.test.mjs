// 复制分享图：收齐才动剪贴板，临时文件用完就删，没真的复制成就不说成功
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { copyImage, createClipboard } from '../src/worker/clipboard.mjs'
import { linuxDisplays } from '../src/worker/linux-display.mjs'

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
  assert.equal(await copyImage(PNG, { platform: 'linux', exec: exec((c) => c[0] === 'xclip'), displays: () => ({ wayland: [{}], x11: [{}] }) }), true)
  assert.deepEqual(seen.map((x) => x[0]), ['osascript', 'sh', 'xclip'].map((x, i) => (i === 2 ? 'xclip' : x)))
  for (const [, f] of seen.filter(([, f]) => f)) assert.equal(existsSync(f), false)
})

// 一台假的 Linux：{ 路径: [属主, 时间, 'socket' | 'file'] }
const desk = (files, env = {}) => linuxDisplays({
  env: { XDG_RUNTIME_DIR: '/run/user/1000', ...env }, uid: 1000,
  list: (dir) => Object.keys(files).filter((p) => p.slice(0, p.lastIndexOf('/')) === dir).map((path) => ({ name: path.slice(dir.length + 1), path })),
  info: (p) => ({ uid: files[p][0], at: files[p][1], socket: files[p][2] !== 'file', file: files[p][2] === 'file' })
})

test('Linux 桌面：Orca 没传变量时按套接字补上；一个都没有就照原样试一次', () => {
  assert.deepEqual(desk({ '/tmp/.X11-unix/X99': [1000, 1] }), { wayland: [{}], x11: [{ DISPLAY: ':99' }] })
  assert.deepEqual(desk({ '/run/user/1000/wayland-1': [1000, 1], '/run/user/1000/wayland-1.lock': [1000, 1, 'file'] }), { wayland: [{ WAYLAND_DISPLAY: 'wayland-1' }], x11: [{}] })
  assert.deepEqual(desk({}), { wayland: [{}], x11: [{}] })
  assert.deepEqual(desk({ '/tmp/.X11-unix/X0': [1000, 1], '/run/user/1000/wayland-0': [1000, 1] }, { DISPLAY: ':7', WAYLAND_DISPLAY: 'wayland-7' }), { wayland: [{}], x11: [{}] }, '已经有的不改')
})

test('Linux 桌面：不碰别的用户的；自己的在前，root 开的 X 在后，新的在前，最多试 3 个', () => {
  const x = (o) => desk(o).x11.map((e) => e.DISPLAY)
  assert.deepEqual(x({ '/tmp/.X11-unix/X0': [0, 9], '/tmp/.X11-unix/X1': [1000, 1], '/tmp/.X11-unix/X2': [1000, 5], '/tmp/.X11-unix/X1024': [120, 9], '/tmp/.X11-unix/X3': [1000, 6, 'file'] }), [':2', ':1', ':0'])
  assert.deepEqual(x({ '/tmp/.X11-unix/X5': [1001, 9] }), [undefined])
  assert.deepEqual(desk({ '/run/user/1000/wayland-0': [1001, 9] }).wayland, [{}])
  assert.equal(x(Object.fromEntries(Array.from({ length: 6 }, (_, i) => [`/tmp/.X11-unix/X${i}`, [1000, i]]))).length, 3)
})

test('Linux 桌面：要授权的 X 带上自己最新的那份凭据；已经指明的不改', () => {
  const files = { '/tmp/.X11-unix/X0': [1000, 1], '/run/user/1000/.mutter-Xwaylandauth.AB12': [1000, 3, 'file'], '/run/user/1000/gdm/Xauthority': [1000, 2, 'file'], '/tmp/xauth_other': [1001, 9, 'file'] }
  assert.deepEqual(desk(files).x11, [{ DISPLAY: ':0', XAUTHORITY: '/run/user/1000/.mutter-Xwaylandauth.AB12' }])
  assert.deepEqual(desk(files, { XAUTHORITY: '/home/alice/.Xauthority' }).x11, [{ DISPLAY: ':0' }])
})

test('Linux 复制：带着补上的变量逐个试，成了就停；都不成返回 false（面板会让改用保存图片）', async () => {
  const displays = () => ({ wayland: [{ WAYLAND_DISPLAY: 'wayland-1' }], x11: [{ DISPLAY: ':1' }, { DISPLAY: ':0' }] })
  const tried = [], exec = (ok) => async ([cmd, , env]) => { tried.push([cmd, Object.values(env)[0]].join(' ')); return ok(env) }
  assert.equal(await copyImage(PNG, { platform: 'linux', displays, exec: exec((e) => e.DISPLAY === ':1') }), true)
  assert.deepEqual(tried.splice(0), ['sh wayland-1', 'xclip :1'])
  assert.equal(await copyImage(PNG, { platform: 'linux', displays, exec: exec(() => false) }), false)
  assert.deepEqual(tried, ['sh wayland-1', 'xclip :1', 'xclip :0'])
})
