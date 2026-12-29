// ============================================================================
//  等价物：费用相当于什么。中英文各一套真实商品，按各自市场的售价由低到高排
//    [编号, 当地售价, 图（panel/share/goods.js 的键）, 说法, 英文复数]
//  编号记在用户的勋章和选择里：发布后不能改、不能挪给别的商品。换商品就用新编号，旧的勋章照样留着
//  价格和汇率都写死，不联网。每次发版前逐条复查，来源和口径见 CLAUDE.md「等价物」
//  2026-12-24 查证，12-26 复查；「起」= 起售价
// ============================================================================
export const CNY_PER_USD = 6.7004 // 外汇交易中心中间价，2026-12-25

export const GOODS_ZH = [
  ['bili', 15, 'video', '个月 B站大会员'], // 连续包月
  ['kfc-v50', 49.99, 'meal', '顿肯德基 V50'],
  ['haidilao', 97, 'hotpot', '顿海底捞'], // 2026 中期财报人均
  ['sams', 260, 'club', '年山姆会员'], // 普通会员
  ['sh-disney', 475, 'castle', '张上海迪士尼门票'], // 平日最低档
  ['airpods-5', 999, 'earbuds', '副 AirPods 5'],
  ['ipad', 3799, 'tablet', '台 iPad'], // 起
  ['iphone-17', 6799, 'phone', '部 iPhone 17'], // 起
  ['macbook-pro', 15999, 'laptop', '台 MacBook Pro'], // 起
  ['zx-820rr', 43800, 'sportbike', '辆张雪 820RR'], // 起
  ['wuling-hongguang', 54800, 'van', '辆五菱宏光'], // 起
  ['unitree-g1', 85000, 'robot', '台宇树 G1 机器人'], // 起
  ['su7', 219900, 'fastback', '辆小米 SU7'], // 起
  ['aito-m9', 479800, 'suv', '辆问界 M9'], // 起
  ['yangwang-u8', 1008000, 'offroader', '辆仰望 U8'], // 起
  ['eh216-s', 2390000, 'evtol', '架亿航 EH216-S'], // 2024 年官方指导价
  ['ferrari-12c', 5988000, 'coupe', '辆法拉利 12Cilindri'] // 指导价
]

export const GOODS_EN = [
  ['costco-hotdog', 1.5, 'hotdog', 'Costco hot dog', 'Costco hot dogs'],
  ['costco-chicken', 4.99, 'chicken', 'Costco rotisserie chicken', 'Costco rotisserie chickens'],
  ['spotify', 12.99, 'music', 'month of Spotify Premium', 'months of Spotify Premium'],
  ['netflix', 26.99, 'film', 'month of Netflix Premium', 'months of Netflix Premium'],
  ['stanley', 50, 'tumbler', 'Stanley Quencher', 'Stanley Quenchers'],
  ['af1', 115, 'sneaker', 'pair of Air Force 1s', 'pairs of Air Force 1s'],
  ['airpods-pro', 249, 'earbuds', 'pair of AirPods Pro', 'pairs of AirPods Pro'],
  ['switch-2', 499.99, 'handheld', 'Nintendo Switch 2', 'Nintendo Switch 2 consoles'],
  ['iphone-18-pro', 1199, 'phone', 'iPhone 18 Pro', 'iPhone 18 Pros'], // 起
  ['macbook-pro', 1999, 'laptop', 'MacBook Pro', 'MacBook Pros'], // 起
  ['honda-grom', 3599, 'minibike', 'Honda Grom', 'Honda Groms'],
  ['vespa', 5799, 'scooter', 'Vespa Primavera', 'Vespa Primaveras'],
  ['harley-nightster', 9999, 'motorcycle', 'Harley Nightster', 'Harley Nightsters'],
  ['corolla', 23325, 'car', 'Toyota Corolla', 'Toyota Corollas'], // 起
  ['model-3', 38630, 'sedan', 'Tesla Model 3', 'Tesla Model 3s'], // 起
  ['rivian-r1t', 79990, 'pickup', 'Rivian R1T', 'Rivian R1Ts'], // 起
  ['porsche-911', 137850, 'sportscar', 'Porsche 911', 'Porsche 911s'], // 起
  ['airstream', 198400, 'trailer', 'Airstream Classic', 'Airstream Classics'], // 起
  ['temerario', 386649, 'wedge', 'Lamborghini Temerario', 'Lamborghini Temerarios'],
  ['virgin-galactic', 750000, 'space', 'Virgin Galactic seat', 'Virgin Galactic seats'],
  ['mclaren-w1', 2100000, 'hypercar', 'McLaren W1', 'McLaren W1s'], // 媒体口径
  ['vision-jet', 3600000, 'plane', 'Cirrus Vision Jet', 'Cirrus Vision Jets'] // 媒体口径
]

// ---- 用户自己的设置：按清单各记各的 { pin: 用哪一样衡量（空 = 自动）, hide: { 编号: true }, own: [自己加的] } ----
export const SHELVES = { zh: { rate: CNY_PER_USD, goods: GOODS_ZH }, en: { rate: 1, goods: GOODS_EN } }
export const ICONS = ['coffee', 'keyboard', 'gpu', 'camera', 'book', 'bag', 'gift', 'star', 'phone', 'laptop', 'handheld', 'earbuds', 'sneaker', 'car', 'motorcycle', 'plane']
export const LIMIT = { name: 20, unit: 3, price: 1e9, own: 30 }

// 控制字符和改变书写方向的字符会弄乱画面、弄坏导出的图
const plain = (x, n) => [...String(x ?? '').replace(/[\p{Cc}\u2028-\u202e\u2066-\u2069\ufffe\uffff]/gu, ' ').replace(/\p{Cs}/gu, '').replace(/\s+/g, ' ').trim()].slice(0, n).join('').trim()
const cents = (x) => {
  const raw = String(x ?? '').replace(/[,，\s]/g, '')
  return /^\d+(\.\d*)?$/.test(raw) ? Math.round(Number(raw) * 100) / 100 : 0
}

// 自己加的一件：填得不对的字段名放在 bad 里
export function cleanItem({ id, name, price, unit, art } = {}) {
  const item = { id, name: plain(name, LIMIT.name), price: cents(price), unit: plain(unit, LIMIT.unit), art: ICONS.includes(art) ? art : 'gift' }
  const bad = [...(item.name ? [] : ['name']), ...(item.price > 0 && item.price <= LIMIT.price ? [] : ['price'])]
  return { item, bad }
}

// 清单上的每一件，从便宜到贵。raw 接在数量后面：中文是「台 iPad」，英文是单数
const UNIT = { zh: /^(个月|.)\s?/, en: /^(month|pair) of / }
const gap = (unit, name) => (/^[\x20-\x7e]/.test(name) ? `${unit} ${name}` : unit + name)
export function itemsOf(shelf, set = {}) {
  const base = SHELVES[shelf].goods.map(([key, price, art, raw, many]) => ({ key, price, art, raw, many, name: raw.replace(UNIT[shelf], '') }))
  const own = (set.own || []).map((x) => ({ key: x.id, price: x.price, art: x.art, name: x.name, raw: shelf === 'zh' ? gap(x.unit || '件', x.name) : x.name, custom: true }))
  return [...base, ...own].map((g) => ({ ...g, hidden: !!(set.hide || {})[g.key] })).sort((a, b) => a.price - b.price)
}

// 存之前过一遍：坏的条目丢掉；选的那件没了或藏起来了，就回到自动
function cleanShelf(shelf, set) {
  const own = [], seen = new Set()
  for (const x of Array.isArray(set?.own) ? set.own.slice(0, LIMIT.own) : []) {
    const { item, bad } = cleanItem(x || {})
    if (bad.length || !/^own-[a-z0-9]{1,24}$/.test(item.id) || seen.has(item.id)) continue
    seen.add(item.id)
    own.push(item)
  }
  const known = new Set(SHELVES[shelf].goods.map(([key]) => key))
  const hide = Object.fromEntries(Object.keys(set?.hide || {}).filter((k) => known.has(k) && set.hide[k] === true).map((k) => [k, true]))
  const pin = (known.has(set?.pin) && !hide[set.pin]) || seen.has(set?.pin) ? set.pin : null
  return { pin, hide, own }
}
export const cleanGoods = (all) => Object.fromEntries(Object.keys(SHELVES).map((k) => [k, cleanShelf(k, all?.[k])]))

// 分享图上放什么：两个开关，默认都开。只记过「不放费用」的，等价物也不放——从它能推出费用
export const shareShowOf = (x) => ({ cost: x?.cost !== false, goods: x?.goods === undefined ? x?.cost !== false : x.goods !== false })
