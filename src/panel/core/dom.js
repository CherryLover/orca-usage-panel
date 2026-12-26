// ============================================================================
//  画到页面上：按新的 HTML 原地修补旧的节点，不整块重写
//    输入框的光标、年历的滚动位置、正在走的过渡动画都因此留得住；
//    换页签的内容 data-key 不同，会整块换掉，入场动画只在这时播一次
//  另外两件事：数字滚动（data-roll）、悬停详情（data-tip）
// ============================================================================
import { esc, fmtTok, fmtUsd } from './format.js'

export const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

// ---------------------------------------------------------------- 修补 ----
export function paint(root, html) {
  const next = document.createElement(root.tagName || 'main')
  next.innerHTML = html
  patchChildren(root, next)
}

const sameKind = (a, b) => a.nodeType === b.nodeType && a.nodeName === b.nodeName && (a.nodeType !== 1 || a.dataset?.key === b.dataset?.key)

function patchChildren(old, next) {
  const a = [...old.childNodes], b = [...next.childNodes]
  if (!a.length) { for (const n of b) old.appendChild(n); return }
  if (a.length === b.length && b.every((n, i) => sameKind(a[i], n))) {
    b.forEach((n, i) => patchNode(a[i], n))
    return
  }
  // 增删或重排时按同级 key 找回原节点。先移走消失的项，后面的卡片就不必搬家。
  const keys = new Set(b.map((n) => n.dataset?.key))
  const keyed = new Map()
  for (const n of a) {
    const key = n.dataset?.key
    if (key === undefined) continue
    if (keys.has(key)) keyed.set(key, n)
    else n.remove()
  }
  let cursor = old.firstChild
  for (const n of b) {
    const match = keyed.get(n.dataset?.key) || cursor
    if (!match || !sameKind(match, n)) { old.insertBefore(n, cursor); continue }
    keyed.delete(n.dataset?.key)
    if (match !== cursor) {
      if (old.moveBefore) old.moveBefore(match, cursor)
      else old.insertBefore(match, cursor)
    }
    patchNode(match, n)
    cursor = match.nextSibling
  }
  while (cursor) { const rest = cursor.nextSibling; cursor.remove(); cursor = rest }
}

function patchNode(old, next) {
  if (old.nodeType !== 1) { if (old.data !== next.data) old.data = next.data; return }
  // 有自己的控制器的那一块（提醒滑块）：正拖着、正走着都不能动它
  if (old.dataset?.own && old.dataset.own === next.dataset?.own) return
  // 滑块位置由 settle 维护，修补时不动其 inline style
  if (old.classList?.contains('seg-thumb')) return
  // 滚动中的文本由动画持有，不要先写终值、再退回中间值。
  if (old.rolling && old.dataset.roll === next.dataset.roll && old.dataset.fmt === next.dataset.fmt && old.dataset.pct === next.dataset.pct) return
  for (const { name } of [...old.attributes]) if (!next.hasAttribute(name)) old.removeAttribute(name)
  for (const { name, value } of next.attributes) if (old.getAttribute(name) !== value) old.setAttribute(name, value)
  patchField(old, next)
  if (old.nodeName !== 'TEXTAREA') patchChildren(old, next)
}

// 表单控件的当前值不是属性：勾选跟着新的走，正在打字的那个不动
function patchField(old, next) {
  if (old.nodeName === 'INPUT' && old.type === 'checkbox') old.checked = next.hasAttribute('checked')
  else if ('value' in next && old !== document.activeElement && old.value !== next.value && old.nodeName !== 'BUTTON') old.value = next.value
}

const fmtPct = (n) => `${Math.round(n)}%`

// ---------------------------------------------------------------- 画完以后 ----
export function settle(root) {
  for (const el of root.querySelectorAll('[data-roll]')) roll(el, Number(el.dataset.roll), el.dataset.fmt === 'usd' ? fmtUsd : fmtTok)
  for (const el of root.querySelectorAll('[data-pct]')) roll(el, Number(el.dataset.pct), fmtPct)
  for (const el of root.querySelectorAll('.seg-slide')) slideSeg(el)
  for (const el of root.querySelectorAll('[data-scroll]')) {
    if (el.scrolledTo === el.dataset.scroll) continue
    el.scrolledTo = el.dataset.scroll
    el.scrollLeft = Math.max(0, el.scrollWidth * Number(el.dataset.scroll) - el.clientWidth)
  }
}

// 分段滑块：首次渲染和窗口缩放直接到位，切换选项时平滑滑过去；位置没变不碰 DOM
function slideSeg(el, snap = false) {
  const thumb = el.querySelector('.seg-thumb')
  const on = el.querySelector('button.on')
  if (!thumb || !on) return
  const x = on.offsetLeft, w = on.offsetWidth
  if (!w) return
  const pos = `${x}:${w}`
  if (el.segPos === pos) return
  const immediate = snap || el.segPos === undefined || still()
  el.segPos = pos
  if (immediate) {
    thumb.style.transition = 'none'
    thumb.style.transform = `translateX(${x}px)`
    thumb.style.width = `${w}px`
    void thumb.offsetWidth
    thumb.style.transition = ''
    return
  }
  thumb.style.transform = `translateX(${x}px)`
  thumb.style.width = `${w}px`
}

// 数字从现在显示的值走到新值；第一次画、或系统要求减少动态时直接到位
function roll(el, goal, fmt) {
  if (el.goal === goal) return
  const from = el.shown ?? goal
  const start = performance.now()
  el.goal = goal
  cancelAnimationFrame(el.rolling)
  if (from === goal || still() || fmt(from) === fmt(goal)) { el.shown = goal; el.rolling = 0; return }
  const step = (now) => {
    const k = Math.min(1, Math.max(0, (now - start) / 450))
    el.shown = from + (goal - from) * (1 - (1 - k) ** 3)
    el.textContent = fmt(el.shown)
    el.rolling = k < 1 ? requestAnimationFrame(step) : 0
  }
  el.textContent = fmt(from)
  el.rolling = requestAnimationFrame(step)
}

// ---------------------------------------------------------------- 悬停详情 ----
//  渲染时登记内容，节点上只留序号；移上去或键盘聚焦就显示
let tips = []
export const resetTips = () => { tips = [] }
export function tip(title, value, rows = [], hint = '') {
  tips.push({ title, value, rows, hint })
  return `data-tip="${tips.length - 1}"`
}

const tipHtml = (t) => `<span class="mut">${esc(t.title)}</span><b>${esc(t.value)}</b>
  ${t.rows.map((r) => `<span class="tip-row">${r.c ? `<i class="dot" style="background:${r.c}"></i>` : ''}${esc(r.n)}<span>${esc(r.v)}</span></span>`).join('')}${t.hint ? `<span class="link">${esc(t.hint)}</span>` : ''}`

export function watchTips(root) {
  const box = document.createElement('div')
  box.className = 'tip num'
  box.hidden = true
  document.body.appendChild(box)
  const hide = () => { box.hidden = true }
  const show = (ev) => {
    const el = ev.target.closest('[data-tip]')
    const t = el && tips[el.dataset.tip]
    if (!t) return hide()
    box.innerHTML = tipHtml(t)
    box.hidden = false
    const a = el.getBoundingClientRect(), b = box.getBoundingClientRect(), w = document.documentElement.clientWidth
    const x = Math.min(w - b.width - 6, Math.max(6, a.left + a.width / 2 - b.width / 2))
    box.style.left = `${x}px`
    box.style.top = `${a.top > b.height + 8 ? a.top - b.height - 6 : a.bottom + 6}px`
  }
  root.addEventListener('mouseover', show)
  root.addEventListener('focusin', (ev) => { if (ev.target.matches(':focus-visible')) show(ev) })
  for (const e of ['mouseleave', 'focusout', 'click']) root.addEventListener(e, hide)
  addEventListener('scroll', hide, true)
  addEventListener('resize', () => { for (const el of root.querySelectorAll('.seg-slide')) slideSeg(el, true) })
}
