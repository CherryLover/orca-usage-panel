// ============================================================================
//  Linux 上的桌面在哪：给 wl-copy / xclip 补上 DISPLAY、WAYLAND_DISPLAY、XAUTHORITY
//
//  Orca 不把这几个变量传给插件，父进程的环境也读不到，所以按套接字找：
//    Wayland  $XDG_RUNTIME_DIR/wayland-N        X11  /tmp/.X11-unix/XN
//  只认自己的桌面。X 服务器也可能由登录管理器用 root 开着，那种排在自己的后面；别的用户的一律不碰
// ============================================================================
import { lstatSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const X_DIR = '/tmp/.X11-unix'
const TRIES = 3 // 一个连不上就换下一个，别没完没了
const COOKIE = /^(\.mutter-Xwaylandauth\..+|xauth_.+|Xauthority)$/ // GNOME、KDE / SDDM、GDM 各自的放法；~/.Xauthority 不用说，xclip 自己会找

function look(dir) {
  try { return readdirSync(dir).map((name) => ({ name, path: join(dir, name) })) } catch { return [] }
}

function stat(path) {
  try { const s = lstatSync(path); return { uid: s.uid, at: s.mtimeMs, socket: s.isSocket(), file: s.isFile() } } catch { return null }
}

// 返回两组环境变量，按该先试谁排好；一个都没找到就给一组空的，照原样试一次
export function linuxDisplays({ env = process.env, uid = process.getuid?.(), list = look, info = stat } = {}) {
  const runtime = env.XDG_RUNTIME_DIR || `/run/user/${uid}`
  const found = (dir, name) => list(dir).filter((f) => name.test(f.name)).map((f) => ({ ...f, ...info(f.path) }))
  const newest = (a, b) => b.at - a.at

  const wayland = found(runtime, /^wayland-\d+$/).filter((f) => f.socket && f.uid === uid).sort(newest).map((f) => ({ WAYLAND_DISPLAY: f.name }))
  const cookie = [runtime, join(runtime, 'gdm'), '/tmp'].flatMap((d) => found(d, COOKIE)).filter((f) => f.file && f.uid === uid).sort(newest)[0]
  const auth = env.XAUTHORITY || !cookie ? {} : { XAUTHORITY: cookie.path }
  const x11 = found(X_DIR, /^X\d+$/).filter((f) => f.socket && (f.uid === uid || f.uid === 0))
    .sort((a, b) => (a.uid === 0) - (b.uid === 0) || newest(a, b)).map((f) => ({ DISPLAY: `:${f.name.slice(1)}`, ...auth }))

  const pick = (given, all) => (given || !all.length ? [{}] : all.slice(0, TRIES))
  return { wayland: pick(env.WAYLAND_DISPLAY, wayland), x11: pick(env.DISPLAY, x11) }
}
