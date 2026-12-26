// ============================================================================
//  等价物：费用相当于什么。中英文各一套真实商品，按各自市场的售价由低到高排
//    [当地售价, 图（panel/share/goods.js 的键）, 说法, 英文复数]
//  价格和汇率都写死，不联网。每次发版前逐条复查，来源和口径见 CLAUDE.md「等价物」
//  2026-12-24 查证，12-26 复查；「起」= 起售价
// ============================================================================
export const CNY_PER_USD = 6.7004 // 外汇交易中心中间价，2026-12-25

export const GOODS_ZH = [
  [15, 'video', '个月 B站大会员'], // 连续包月
  [49.99, 'meal', '顿肯德基 V50'],
  [97, 'hotpot', '顿海底捞'], // 2026 中期财报人均
  [260, 'club', '年山姆会员'], // 普通会员
  [475, 'castle', '张上海迪士尼门票'], // 平日最低档
  [999, 'earbuds', '副 AirPods 5'],
  [3799, 'tablet', '台 iPad'], // 起
  [6799, 'phone', '部 iPhone 17'], // 起
  [15999, 'laptop', '台 MacBook Pro'], // 起
  [43800, 'sportbike', '辆张雪 820RR'], // 起
  [54800, 'van', '辆五菱宏光'], // 起
  [85000, 'robot', '台宇树 G1 机器人'], // 起
  [219900, 'fastback', '辆小米 SU7'], // 起
  [479800, 'suv', '辆问界 M9'], // 起
  [1008000, 'offroader', '辆仰望 U8'], // 起
  [2390000, 'evtol', '架亿航 EH216-S'], // 2024 年官方指导价
  [5988000, 'coupe', '辆法拉利 12Cilindri'] // 指导价
]

export const GOODS_EN = [
  [1.5, 'hotdog', 'Costco hot dog', 'Costco hot dogs'],
  [4.99, 'chicken', 'Costco rotisserie chicken', 'Costco rotisserie chickens'],
  [12.99, 'music', 'month of Spotify Premium', 'months of Spotify Premium'],
  [26.99, 'film', 'month of Netflix Premium', 'months of Netflix Premium'],
  [50, 'tumbler', 'Stanley Quencher', 'Stanley Quenchers'],
  [115, 'sneaker', 'pair of Air Force 1s', 'pairs of Air Force 1s'],
  [249, 'earbuds', 'pair of AirPods Pro', 'pairs of AirPods Pro'],
  [499.99, 'handheld', 'Nintendo Switch 2', 'Nintendo Switch 2 consoles'],
  [1199, 'phone', 'iPhone 18 Pro', 'iPhone 18 Pros'], // 起
  [1999, 'laptop', 'MacBook Pro', 'MacBook Pros'], // 起
  [3599, 'minibike', 'Honda Grom', 'Honda Groms'],
  [5799, 'scooter', 'Vespa Primavera', 'Vespa Primaveras'],
  [9999, 'motorcycle', 'Harley Nightster', 'Harley Nightsters'],
  [23325, 'car', 'Toyota Corolla', 'Toyota Corollas'], // 起
  [38630, 'sedan', 'Tesla Model 3', 'Tesla Model 3s'], // 起
  [79990, 'pickup', 'Rivian R1T', 'Rivian R1Ts'], // 起
  [137850, 'sportscar', 'Porsche 911', 'Porsche 911s'], // 起
  [198400, 'trailer', 'Airstream Classic', 'Airstream Classics'], // 起
  [386649, 'wedge', 'Lamborghini Temerario', 'Lamborghini Temerarios'],
  [750000, 'space', 'Virgin Galactic seat', 'Virgin Galactic seats'],
  [2100000, 'hypercar', 'McLaren W1', 'McLaren W1s'], // 媒体口径
  [3600000, 'plane', 'Cirrus Vision Jet', 'Cirrus Vision Jets'] // 媒体口径
]
