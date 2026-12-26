// 提醒滑块：里程表进位、剩余和已用的换算、连着存、重绘不打断。用假的页面元素，不要浏览器
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSlider } from '../src/panel/core/slider.js'
import { curve } from '../src/panel/core/motion.js'
import { odometer, wheels } from '../src/panel/core/odometer.js'
import { createSaver } from '../src/panel/core/save.js'
import { alertOf, flipFor, isRatio, nearest } from '../src/shared/quota.js'
import { useLang, WORDS } from '../src/shared/i18n.js'
import { passedLimits, sliderState } from '../src/panel/views/alerts.js'

const at = (q) => wheels(q).map((w) => Number(w.pos.toFixed(4)))
const near = (a, b) => Math.abs(a - b) < 1e-6

test('里程表：个位先滚，只有过 9 / 0 的那一格才带动高位；往回一样', () => {
  assert.deepEqual([80, 79.5, 79, 78.5, 78].map(at), [[0, 8, 0], [0, 7.5, 9.5], [0, 7, 9], [0, 7, 8.5], [0, 7, 8]])
  assert.deepEqual([99, 99.5, 100].map(at), [[0, 9, 9], [0.5, 9.5, 9.5], [1, 0, 0]])
  assert.deepEqual([10, 9.5, 9].map(at), [[0, 1, 0], [0, 0.5, 9.5], [0, 0, 9]])
  for (let q = 0; q <= 100; q += 0.05) {
    const [h, t, o] = wheels(q)
    const step = Math.max(0, o.pos - 9)
    assert.ok(near(t.pos % 1, step) || near(Math.abs((t.pos % 1) - step), 1), `十位 ${q}`)
    if (o.pos <= 9) assert.ok(near(t.pos, Math.round(t.pos)) && near(h.pos, Math.round(h.pos)), `没过 9 不许动高位 ${q}`)
  }
  for (let n = 0; n <= 100; n++) { const [h, t, o] = at(n); assert.equal(h * 100 + t * 10 + o, n) }
})

test('里程表：不露前导 0，位数变化时平滑展开', () => {
  const seen = (q) => wheels(q).map((w) => Number(w.seen.toFixed(2)))
  assert.deepEqual([5, 9.5, 10, 99, 99.25, 100].map(seen), [[0, 0, 1], [0, 0.5, 1], [0, 1, 1], [0, 1, 1], [0.25, 1, 1], [1, 1, 1]])
  assert.match(odometer(5), /under10 under100/)
  assert.doesNotMatch(odometer(100), /under/)
  assert.ok(curve(0) < 1e-3 && curve(1) > 0.999 && curve(0.3) > 0.6)
})

test('剩余和已用是同一个数：来回换算不变，范围夹得住', () => {
  for (let used = 50; used <= 100; used++) for (const mode of ['remaining', 'used']) {
    assert.equal(flipFor(mode, flipFor(mode, used)), used)
    assert.equal(nearest(mode, flipFor(mode, used)), flipFor(mode, used))
    assert.ok(isRatio(String(used)))
  }
  assert.deepEqual([nearest('remaining', -5), nearest('remaining', 60), nearest('used', 20), nearest('used', 83.4)], [0, 50, 50, 83])
  assert.deepEqual(alertOf('off', '65'), { at: 'off', last: '65' })
  assert.deepEqual(alertOf('off'), { at: 'off', last: '80' })
})

const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms))
function gate() { const calls = []; return { calls, send: (v) => new Promise((ok, no) => calls.push({ v, ok, no })) } }

test('保存：一次一个，只留最新的；中间那次没存上不管，最后一次没存上才回退', async () => {
  const g = gate(), back = []
  const s = createSaver(g.send, (v) => back.push(v))
  s.confirm(80)
  s.push(70); s.push(71); s.push(72)
  await wait()
  assert.deepEqual(g.calls.map((c) => c.v), [70])
  g.calls[0].no(new Error('x'))
  await wait()
  assert.deepEqual(g.calls.map((c) => c.v), [70, 72], '71 被盖掉，不发')
  assert.deepEqual([back, s.pending], [[], true])
  g.calls[1].ok()
  await wait()
  s.push(60)
  await wait()
  g.calls[2].no(new Error('x'))
  await wait()
  assert.deepEqual([back, s.pending], [[72], false], '回到真正存下的那个')
})

test('保存：连着按方向键只存一次；关面板时马上存', async () => {
  const g = gate(), s = createSaver(g.send, () => {})
  s.push(79, 20); s.push(78, 20)
  await wait(5)
  assert.deepEqual([g.calls.length, s.pending], [0, true])
  await wait(40)
  assert.deepEqual(g.calls.map((c) => c.v), [78])
  g.calls[0].ok()
  await wait()
  s.push(77, 1000)
  s.flush()
  await wait()
  assert.equal(g.calls[1].v, 77)
  g.calls[1].ok()
})

// ---------------------------------------------------------------- 假页面 ----
function element() {
  const el = new EventTarget(), cls = new Set(), attrs = {}
  return Object.assign(el, { attrs, textContent: '', style: { setProperty: (k, v) => { el.style[k] = v } }, children: [], setAttribute: (k, v) => { attrs[k] = v },
    classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), has: (c) => cls.has(c), replace: (a, b) => { cls.delete(a); cls.add(b) }, toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) } })
}
function rig(first = {}) {
  globalThis.matchMedia = () => ({ matches: true }) // 减少动态效果：直接到位，好核对
  globalThis.addEventListener ||= () => {}
  globalThis.cancelAnimationFrame ||= () => {}
  const parts = {}, get = (s) => (parts[s] ||= element())
  get('.odo').children = [0, 1, 2].map(() => Object.assign(element(), { firstElementChild: element() }))
  get('.ends').children = [element(), element()]
  Object.assign(get('input'), first.mode === 'used' ? { min: 50, max: 100 } : { min: 0, max: 50 })
  const saves = [], base = { used: 80, mode: 'remaining', words: WORDS.zh.alert, over: (u) => (u <= 85 ? `过线 ${u}` : ''), ...first }
  const slider = createSlider({ querySelector: get }, base, (used, ms) => saves.push([used, ms]))
  const input = get('input')
  const fire = (type, more = {}) => input.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), more))
  return { slider, input, saves, base, get, fire, drag: (v) => { input.value = v; fire('input') }, p: () => get('.slide').style['--p'], say: () => input.attrs['aria-valuetext'] }
}

test('滑块：松手才存，存的是已用百分比；没动不存', async () => {
  const x = rig()
  assert.deepEqual([x.p(), x.say()], [0.4, '剩 20% 时通知'])
  x.fire('pointerdown'); x.drag(27.4)
  assert.deepEqual([x.say(), x.saves], ['剩 27% 时通知', []])
  x.fire('pointerup'); x.fire('change'); await wait(5)
  assert.deepEqual([x.saves, x.p(), x.get('.over').textContent], [[[73, 0]], 0.54, '过线 73'])
  x.fire('pointerdown'); x.fire('pointercancel'); await wait(5)
  assert.equal(x.saves.length, 1)
})

test('滑块：拖着的时候重绘、来了新值和新模式，都等松手再处理', async () => {
  const x = rig()
  x.fire('pointerdown'); x.drag(30.2)
  const p = x.p()
  x.slider.sync({ ...x.base, used: 60, mode: 'used' })
  assert.deepEqual([x.p(), x.say(), x.input.min], [p, '剩 30% 时通知', 0])
  x.drag(35)
  x.fire('pointerup'); await wait(5)
  assert.deepEqual([x.saves, x.say(), x.input.min], [[[65, 0]], '用到 65% 时通知', 50], '比例听手里的，模式听新的')
  // 手里没改，就用新来的比例
  const y = rig()
  y.fire('pointerdown')
  y.slider.sync({ ...y.base, used: 60 })
  y.fire('pointerup'); await wait(5)
  assert.deepEqual([y.saves, y.say()], [[], '剩 40% 时通知'])
})

test('滑块：键盘一次 1%、翻页 5%、到头为止；读屏软件直接改也存；放手以后不再动', async () => {
  const x = rig({ mode: 'used' })
  const key = (k, more) => x.fire('keydown', { key: k, ...more })
  key('ArrowRight'); key('PageDown'); key('End'); key('ArrowRight'); key('Home')
  assert.deepEqual(x.saves, [[81, 300], [76, 300], [100, 300], [50, 300]])
  key('ArrowRight', { metaKey: true })
  assert.equal(x.saves.length, 4)
  x.drag(66)
  assert.deepEqual(x.saves.at(-1), [66, 300])
  x.fire('pointerdown'); x.drag(90)
  x.slider.destroy()
  x.fire('pointerup'); await wait(5)
  assert.equal(x.saves.length, 5, '拖到一半页面没了：不存')
})

test('没存上：滑块回到原来的位置', () => {
  const x = rig()
  x.fire('keydown', { key: 'ArrowRight' })
  assert.equal(x.say(), '剩 21% 时通知')
  x.slider.sync({ ...x.base, used: 80 })
  assert.deepEqual([x.say(), x.p(), Number(x.input.value)], ['剩 20% 时通知', 0.4, 20])
})

test('过线的提示：只列会按比例提醒的，同一个账号只说一次，说法跟着模式', () => {
  const now = Date.now(), H = 3600_000
  const w = (kind, used, more = {}) => ({ kind, name: null, part: null, used, minutes: kind === 'session' ? 300 : 10080, resetsAt: now + 50 * H, ...more })
  const item = (provider, windows, updatedAt = now) => ({ provider, status: 'ok', updatedAt, windows })
  const R = { generatedAt: now, providers: ['claude', 'codex', 'x', 'no'].map((id) => ({ id, name: id.toUpperCase(), included: id !== 'no' })), quota: [
    { items: [item('claude', [w('weekly', 85), w('session', 95), w('fableWeekly', 90)]), item('codex', [w('weekly', 99)], now - 3 * H), item('no', [w('weekly', 88)])] },
    { items: [item('claude', [w('weekly', 86)]), item('x', [w('weekly', 100), w('monthly', 70), w('bucket', 97)])] }] }
  assert.deepEqual(passedLimits(R, 80).map((x) => [x.provider, x.w.used]), [['claude', 90], ['claude', 86]])
  assert.deepEqual(passedLimits(R, 100), [])
  const say = (quotaMode) => sliderState(R, { quotaMode, alerts: { at: '80', last: '80' } }).over(86)
  useLang('zh')
  assert.match(say('remaining'), /^CLAUDE 的 Fable 本周只剩 10%，CLAUDE 本周只剩 14%，都已经过线了。/)
  assert.match(say('used'), /用到 90%/)
  useLang('en')
  assert.match(say('used'), /CLAUDE Fable has used 90% this week, CLAUDE has used 86% this week\./)
  useLang('zh')
})
