// ============================================================================
//  手柄位置 p 和数字 q 共用一条时间线，只有这里改它们
//    glide 走到终点；follow 跟手：手柄就在手下，数字追最近的整数，手停下就停准
// ============================================================================
import { still } from './dom.js'

const CHASE_MS = 40
const CLOSE = 0.02

// 面板各处用的 cubic-bezier(.2, .8, .2, 1)
export function curve(x) {
  const at = (a, b, s) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3
  let lo = 0, hi = 1
  for (let i = 0; i < 22; i++) { const s = (lo + hi) / 2; if (at(0.2, 0.2, s) < x) lo = s; else hi = s }
  return at(0.8, 1, (lo + hi) / 2)
}

export function createMotion(start, draw) {
  const cur = { ...start }
  let frame = 0, tick = null, goal = null, before = 0

  const loop = (now) => {
    frame = 0
    if (tick && tick(now)) tick = null
    draw(cur)
    if (tick) frame = requestAnimationFrame(loop)
  }
  const run = (fn) => { tick = fn; if (!frame) frame = requestAnimationFrame(loop) }
  const jump = (to) => { tick = null; Object.assign(cur, to); draw(cur) }

  return {
    jump,
    stop() { tick = null; cancelAnimationFrame(frame); frame = 0 },
    glide(to, ms) {
      if (still()) return jump(to)
      const from = { ...cur }, began = performance.now()
      run((now) => {
        const x = Math.min(1, Math.max(0, (now - began) / ms)), k = curve(x)
        Object.assign(cur, x === 1 ? to : { p: from.p + (to.p - from.p) * k, q: from.q + (to.q - from.q) * k })
        return x === 1
      })
    },
    follow(p, q) {
      cur.p = p
      goal = q
      if (still()) return jump({ p, q })
      draw(cur)
      if (tick) return
      before = performance.now()
      run((now) => {
        cur.q += (goal - cur.q) * (1 - Math.exp(-Math.max(0, now - before) / CHASE_MS))
        before = now
        if (Math.abs(goal - cur.q) < CLOSE) cur.q = goal
        return cur.q === goal
      })
    }
  }
}
