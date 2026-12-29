// ============================================================================
//  勋章：累计费用够买哪一件，就记下哪一件
//
//    storage: badges  { at, devs, quiet, got: { zh: { 编号: [哪天, 准不准, 名字, 图, 当时的价] }, en }, fresh: { zh: [编号], en } }
//      at     上一次评判是哪天；devs 参加过评判的设备；fresh 拿到了还没给用户看过的；quiet 第一次的介绍不用说（说过了，或者是新装的）
//
//  只增不减：拿到就存下来，之后调价、换汇率、移除设备、商品下架都不收回。只有自己加的那几件，改了价格就重新算
//
//  日期只有一种情况算准：一直在看着，亲眼看到它够了。其余都是「某天前」——
//    第一次评判（装插件以前的记录不全）、这次有设备没读到、有设备刚加入、够了的那天早于上次评判（多半是价格变了）
// ============================================================================
import { costOf, totalOf } from '../shared/cost.js'
import { itemsOf, SHELVES } from '../shared/goods.js'

const KEY = 'badges'
const each = (fn) => Object.fromEntries(Object.keys(SHELVES).map((k) => [k, fn(k)]))

// 同一台机器配对了两次，两个编号下面是同一批记录：同一天、同一来源里一半以上的格子一模一样，就只算大的那份
function dedupe(groups) {
  const kept = []
  for (const g of groups.sort((a, b) => b.tok - a.tok)) {
    if (!kept.some((k) => [...g.cells].filter((c) => k.cells.has(c)).length * 2 >= g.cells.size)) kept.push(g)
  }
  return kept
}

// 计入的设备和来源，从有记录的第一天起每天的费用：[[哪天, 美元]]，不受面板 400 天的限制
export function ledger(machines, price, excluded = {}) {
  const priced = new Map()
  const priceOf = (model) => { if (!priced.has(model)) priced.set(model, price(model)); return priced.get(model) }
  const groups = new Map() // 'day|provider' → 设备 → 那天的一份
  for (const m of machines) {
    if (!m.rows || excluded[`m:${m.id}`]) continue
    for (const [day, hour, p, model, ...v] of m.rows.cells) {
      if (excluded[`p:${p}`]) continue
      const k = `${day}|${p}`
      const byDevice = groups.get(k) || new Map()
      const g = byDevice.get(m.id) || { tok: 0, usd: 0, cells: new Set() }
      g.tok += totalOf(v)
      g.usd += costOf(v, priceOf(model))
      g.cells.add(`${hour}|${model}|${v}`)
      groups.set(k, byDevice.set(m.id, g))
    }
  }
  const days = new Map()
  for (const [k, byDevice] of groups) {
    const day = k.slice(0, 10)
    for (const g of dedupe([...byDevice.values()])) days.set(day, (days.get(day) || 0) + g.usd)
  }
  return [...days].sort(([a], [b]) => (a < b ? -1 : 1))
}

export const sumOf = (days) => days.reduce((s, [, usd]) => s + usd, 0)

// 累计第一次够这么多美元是哪天；还不够是空的
function dayFor(days, usd) {
  let sum = 0
  return days.find(([, x]) => (sum += x) >= usd)?.[0]
}

// 评判一轮，返回新的一份。machines 是计入的设备，steady = 这一轮每台都读到了
export function judge(book, { days, machines, sets, today }) {
  const read = machines.filter((m) => m.summary)
  const ok = read.filter((m) => m.status === 'ok')
  const known = new Set(book.devs || [])
  const watching = !!book.at && ok.length === read.length && read.every((m) => known.has(m.id))
  const got = each((k) => ({ ...book.got?.[k] })), fresh = each((k) => [...(book.fresh?.[k] || [])])
  for (const shelf of Object.keys(SHELVES)) {
    const items = itemsOf(shelf, sets[shelf]), own = new Map(items.filter((g) => g.custom).map((g) => [g.key, g.price]))
    // 自己加的：删了就一起走，改了价格重新算
    for (const [key, b] of Object.entries(got[shelf])) if (key.startsWith('own-') && own.get(key) !== b[4]) delete got[shelf][key]
    for (const g of items) {
      if (got[shelf][g.key]) continue
      const day = dayFor(days, g.price / SHELVES[shelf].rate)
      if (!day) continue
      got[shelf][g.key] = [day, watching && day >= book.at, g.name, g.art, g.price]
      if (book.at && !g.hidden) fresh[shelf].push(g.key)
    }
    fresh[shelf] = [...new Set(fresh[shelf])].filter((key) => got[shelf][key])
  }
  return { ...book, at: today, devs: [...new Set([...known, ...ok.map((m) => m.id)])], got, fresh }
}

export function createBadges(store) {
  let book = null // 读出来之前是空的
  let writing = Promise.resolve()

  // key 在、内容读不出来：不能当成没有，否则会从头评判，把日期盖掉
  async function load() {
    if (book) return book
    const saved = await store.get(KEY)
    if (!saved && (await store.keys()).includes(KEY)) throw new Error('badges unreadable')
    return (book ||= saved || {})
  }
  // 先落盘再算数；一个接一个写，后来的看得到前面的结果
  const update = (change) => (writing = writing.catch(() => {}).then(async () => {
    const old = await load(), next = change(old)
    if (JSON.stringify(next) !== JSON.stringify(old)) { await store.set(KEY, next); book = next }
    return book
  }))

  return {
    load,
    judge: (input) => update((b) => judge(b, input)),
    // 介绍和「新拿下」都看过了
    seen: () => update((b) => ({ ...b, quiet: true, fresh: each(() => []) })),
    // 面板要的：还没评判过就说没有
    view: () => ({ ready: !!book?.at, got: book?.got || each(() => ({})), fresh: book?.fresh || each(() => []), intro: !!book?.at && !book.quiet })
  }
}
