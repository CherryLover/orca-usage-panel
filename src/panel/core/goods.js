// ============================================================================
//  等价物：费用相当于什么、累计拿下了哪些。纯函数，字在 i18n.js，商品和价格在 shared/goods.js
//    measure  跟着选的那段时间走，用哪一样由用户定，没定就自动
//    tally    只看累计，拿没拿到以 worker 存下的勋章为准，不在这里判断
// ============================================================================
import { itemsOf, SHELVES } from '../../shared/goods.js'
import { L } from '../../shared/i18n.js'

const NOTHING = { pin: null, hide: {}, own: [] }
export const choice = (S) => S.goods?.set?.[L.goods.shelf] || NOTHING
export const goodsList = (S) => itemsOf(L.goods.shelf, choice(S))
export const moneyRate = () => SHELVES[L.goods.shelf].rate
export const cash = (v) => L.goods.coin + (v >= 100 || Number.isInteger(v) ? Math.round(v).toLocaleString('en-US') : v.toFixed(2))
const count = (n) => (n < 9.95 ? n.toFixed(1).replace('.0', '') : Math.round(n).toLocaleString('en-US'))
export const partOf = (r) => `${Math.min(99, Math.floor(r * 100 + 1e-9))}%` // 往下取整：没到就不写 100%

// 自动 = 买得起的里面最贵的，自己加的和藏起来的不挑；一样都买不起，就说离最便宜的还差多少
export function measure(usd, S, key = choice(S).pin) {
  const all = goodsList(S), paid = usd * moneyRate()
  const mine = key && all.find((g) => g.key === key && !g.hidden)
  const built = all.filter((g) => !g.custom), seen = built.filter((g) => !g.hidden)
  const auto = seen.length ? seen : built
  const g = mine || auto.findLast((x) => paid >= x.price) || auto[0]
  const r = paid / g.price
  const kind = r >= 1 ? 'many' : r >= 0.01 ? 'part' : 'tiny'
  const one = L.goods.one(g)
  return { ...g, r, kind, one, pinned: !!mine, text: kind === 'many' ? L.goods.many(count(r), g) : kind === 'part' ? L.goods.part(one, partOf(r)) : L.goods.tiny(one) }
}

// 累计：已经拿下的、还没到的、下一件。最贵的也拿下了，就数它的第 2 件、第 3 件
export function tally(S) {
  const { got = {}, sum = 0, from = '', ready = false } = S.goods || {}
  const mine = got[L.goods.shelf] || {}
  const paid = sum * moneyRate()
  const badge = (key) => mine[key] && { day: mine[key][0], sure: mine[key][1] }
  const list = goodsList(S).map((g) => ({ ...g, one: L.goods.one(g), badge: badge(g.key), r: paid / g.price }))
  const known = new Set(list.map((g) => g.key))
  // 清单上已经没有的商品：勋章照留，名字和图用当时存的
  const gone = Object.entries(mine).filter(([key]) => !known.has(key)).map(([key, [, , name, art, price]]) => ({ key, name, art, price, badge: badge(key), gone: true, hidden: false }))
  const open = list.filter((g) => !g.hidden)
  const top = open.at(-1)
  const goal = open.find((g) => !g.badge)
  const nth = top ? Math.max(2, Math.floor(top.r) + 1) : 0
  const next = goal ? { ...goal, left: goal.price - paid } : top && { ...top, nth, r: Math.max(0, top.r - nth + 1), left: top.price * nth - paid }
  return { ready, from, paid, list, open, gone, next, top: top?.key, got: open.filter((g) => g.badge).concat(gone) }
}
