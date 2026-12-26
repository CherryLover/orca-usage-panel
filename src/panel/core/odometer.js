// ============================================================================
//  里程表式的数字：三位都由同一个连续值 q 算出来，不各自做动画
//    个位一直滚；高一位只在低位从 9 走到 0 的那一格里跟着走一格，往回就反着滚
//    seen 是这一位露出多少：不到 10 没有十位，不到 100 没有百位，也就没有前导 0
// ============================================================================
const ODO_ROW = 26 // 一格的高，和 slider.css 里的一致

const carry = (q, unit) => Math.floor(q / unit) + Math.max(0, (q % unit) - (unit - 1))
export function wheels(q) {
  const tens = carry(q, 10), hundreds = carry(q, 100)
  return [{ pos: hundreds, seen: Math.min(1, hundreds) }, { pos: tens % 10, seen: Math.min(1, tens) }, { pos: q % 10, seen: 1 }]
}

const wheelCss = ({ pos, seen }) => ({ width: `${seen.toFixed(3)}ch`, opacity: seen.toFixed(3), move: `translateY(${(-pos * ODO_ROW).toFixed(2)}px)` })
const CELLS = [...'01234567890'].map((d) => `<b>${d}</b>`).join('')
const wheelHtml = ({ width, opacity, move }) => `<span class="wheel" style="width:${width};opacity:${opacity}"><span style="transform:${move}">${CELLS}</span></span>`
export const odometer = (q) => `<span class="odo num${q < 10 ? ' under10' : ''}${q < 100 ? ' under100' : ''}">${wheels(q).map((w) => wheelHtml(wheelCss(w))).join('')}<span>%</span></span>`

export function turn(odo, q) {
  // 这两段里高位的 0 是前导 0，留空
  odo.classList.toggle('under10', q < 10)
  odo.classList.toggle('under100', q < 100)
  wheels(q).forEach((w, i) => {
    const { width, opacity, move } = wheelCss(w), el = odo.children[i]
    Object.assign(el.style, { width, opacity })
    el.firstElementChild.style.transform = move
  })
}
