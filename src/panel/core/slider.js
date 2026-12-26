// ============================================================================
//  额度提醒的滑块：页面重绘时这一块不修补（data-own），里面的位置、数字、文字都只由这里改
//    sync(state)  重绘后告诉它现在的 { used, mode, over(list), words }；正拖着就先记下，松手再说
//    commit(used, wait)  松手存一次；方向键连着调的，停下再存
// ============================================================================
import { ALERT_DEFAULT, ALERT_SPAN, flipFor, lowOf, nearest } from '../../shared/quota.js'
import { createMotion } from './motion.js'
import { turn } from './odometer.js'

const SWAP_MS = 450
const LAND_MS = 250
const KEY_WAIT = 300
const KEYS = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -5, PageUp: 5, Home: -99, End: 99 }
export const alongOf = (mode, x) => (x - lowOf(mode)) / ALERT_SPAN

export function createSlider(box, first, commit) {
  const $ = (s) => box.querySelector(s)
  const slide = $('.slide'), input = $('input'), odo = $('.odo'), bye = new AbortController()
  let state = first, later = null, held = false, moved = false, landing = null
  const motion = createMotion({ p: 0, q: 0 }, ({ p, q }) => { slide.style.setProperty('--p', p); turn(odo, q) })
  const place = (x) => ({ p: alongOf(state.mode, x), q: x })

  function say(x) {
    const { mode, words } = state, end = flipFor(mode, x) === 100
    $('.lead-in').textContent = words.lead[mode]
    $('.tail').textContent = words.tail(mode, end)
    input.setAttribute('aria-valuetext', words.say(mode, x))
  }

  // 不跟着手走的那些：两端的字、默认值的刻度、过线的提示
  function dress() {
    const { mode, words } = state, low = lowOf(mode)
    if (Number(input.min) !== low) { input.min = 0; input.max = 100; input.min = low; input.max = low + ALERT_SPAN } // 先放宽再收紧，免得值被夹住
    input.setAttribute('aria-label', words.aria[mode])
    $('.def').style.left = `${alongOf(mode, flipFor(mode, ALERT_DEFAULT)) * 100}%`
    words.ends(mode).forEach((t, i) => { $('.ends').children[i].textContent = t })
    const text = moved ? state.over(state.used) : ''
    if (text) $('.over').textContent = text // 收起时字先留着，跟着一起收
    $('.passed').classList.toggle('shut', !text)
  }

  function put(x, ms) { input.value = x; say(x); motion.glide(place(x), ms) }

  function sync(next) {
    if (held) { later = next; return }
    const same = next.used === state.used && next.mode === state.mode
    const swap = next.mode !== state.mode
    state = next
    if (swap) slide.classList.remove('land')
    dress()
    if (same) say(flipFor(state.mode, state.used))
    else put(flipFor(state.mode, state.used), SWAP_MS)
  }

  function choose(x, ms, wait) {
    const used = flipFor(state.mode, x)
    put(x, ms)
    if (used === state.used) return
    state = { ...state, used }
    moved = true
    dress()
    commit(used, wait)
  }

  function land() {
    if (!held) return
    held = false
    slide.classList.replace('hold', 'land')
    const before = state.used, next = later
    later = null
    choose(nearest(state.mode, input.value), LAND_MS, 0)
    // 拖动中来的新值：手里改了比例就以手里的为准，模式和文字照新的
    if (next) sync(state.used === before ? next : { ...next, used: state.used })
  }

  const o = { signal: bye.signal }
  const soon = () => { clearTimeout(landing); landing = setTimeout(land, 0) } // 等浏览器把最后的位置写进 input
  input.addEventListener('pointerdown', (e) => { if (e.button) return; clearTimeout(landing); held = true; motion.stop(); slide.classList.remove('land'); slide.classList.add('hold') }, o)
  input.addEventListener('input', () => {
    if (!held) return choose(nearest(state.mode, input.value), SWAP_MS, KEY_WAIT) // 读屏软件直接改的
    const raw = Number(input.value), x = nearest(state.mode, raw)
    motion.follow(alongOf(state.mode, raw), x)
    say(x)
  }, o)
  for (const e of ['pointerup', 'pointercancel', 'lostpointercapture', 'change', 'blur']) input.addEventListener(e, soon, o)
  addEventListener('blur', soon, o)
  input.addEventListener('keydown', (e) => {
    const go = KEYS[e.key]
    if (!go || e.altKey || e.ctrlKey || e.metaKey) return
    e.preventDefault()
    if (!held) choose(nearest(state.mode, Number(input.value) + go), SWAP_MS, KEY_WAIT)
  }, o)
  slide.addEventListener('animationend', () => slide.classList.remove('land'), o)

  const x = flipFor(state.mode, state.used)
  input.value = x
  say(x)
  dress()
  motion.jump(place(x))
  return { box, sync, destroy() { bye.abort(); clearTimeout(landing); motion.stop(); held = false } }
}
