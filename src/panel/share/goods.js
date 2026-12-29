// ============================================================================
//  等价物插画：日常物件（车船飞机在 rides.js）。120×120，圆底 + 一样东西
//  只画这类东西的样子：不画标志、不写牌子、不画品牌角色。键见 shared/goods.js
// ============================================================================
import { GENERIC } from './generic.js'
import { RIDES } from './rides.js'
import { area, disc, ground, ink, oval, shrink, slab, water } from './shapes.js'

const THINGS = {
  // 视频会员：播放窗口和飘过的弹幕
  video: ['#d4ecfb', () => [
    ground(94, 36), area(slab(17, 32, 86, 58, 8), '#2f3342'), area(slab(22, 37, 76, 41, 4), '#6fc3ea'), area('M22 78V66q16-12 32-3t26-5t18 2v18z', '#3f8fc4'),
    ink('M30 45h17M68 43h22', '#ffffff', 4), ink('M52 52h24', '#ffe27a', 4), ink('M28 58h12M80 58h11', '#ffb3c6', 4), area('M54 60l14 8l-14 8z', '#ffffff'),
    ink('M24 84h72', '#5b6172', 3), ink('M24 84h30', '#ff8fab', 3), area(disc(54, 84, 3.4), '#ffffff')
  ]],
  // 炸鸡套餐：纸盒里的鸡腿，前面两个蛋挞
  meal: ['#ffe9c7', () => [
    ground(95, 40), ink('M52 40L44 24M70 40l9-15', '#fff6e6', 6), area(disc(42, 22, 4), '#fff6e6'), area(disc(47, 20, 4), '#fff6e6'), area(disc(77, 21, 4), '#fff6e6'), area(disc(82, 24, 4), '#fff6e6'),
    area('M38 58q-4-20 14-24q15 1 13 24z', '#c9742c'), area('M58 58q-2-21 13-23q16 3 12 23z', '#dd8c3d'), area('M66 41q4-4 9-2q-6 3-8 9z', '#f6bd74'), area(disc(47, 45, 1.8), '#8f4514'), area(disc(54, 51, 1.8), '#8f4514'),
    area('M31 54h58l-6 38H37z', '#e2574c'), area('M64 54h25l-6 38H60z', '#c4453c'), area('M33 65h54l-1.6 10H34.6z', '#fff6e6'),
    ...[27, 92].flatMap((x) => [area(`M${x - 13} 82h26l-4 13q-9 3-18 0z`, '#d99a4e'), area(oval(x, 82, 13, 4.6), '#f6cf86'), area(oval(x, 82, 9.6, 3), '#ffc736'), area(oval(x + 2, 82, 2.6, 1), '#b5611f')])
  ], .95],
  // 火锅
  hotpot: ['#ffe0c2', () => [
    ground(94, 34), ink('M44 30q-5-6 0-12M60 28q-5-6 0-12M76 30q-5-6 0-12', '#ffffff', 4), area(slab(20, 50, 12, 8, 3), '#3b2a2a'),
    area(slab(88, 50, 12, 8, 3), '#3b2a2a'), area('M28 48h64l-5 34q-1 10-12 10H45q-11 0-12-10z', '#4b3636'),
    area('M66 48h26l-5 34q-1 10-12 10H62q8-20 4-44z', '#352424'), area(oval(60, 48, 32, 10), '#e2574c'),
    area('M60 38a32 10 0 0 1 0 20q-5-10 0-20z', '#f7ede0'), area(oval(76, 48, 13, 6), '#f3c98a'), area(disc(42, 47, 4), '#ffb25c'),
    area(disc(49, 52, 3), '#7fae5a'), area(disc(70, 47, 3), '#ffffff'), area(disc(78, 50, 3), '#7fae5a')
  ]],
  // 仓储超市会员：会员卡和装满的购物车
  club: ['#dbe6ff', () => [
    ground(100, 38), '<g transform="rotate(-10 44 38)">', area(slab(17, 22, 50, 32, 5), '#2f5fb3'), area(slab(17, 29, 50, 6, 0.01), '#1f4486'), ink('M23 43h16M23 48h10', '#ffffff', 2.4), '</g>',
    area(slab(48, 38, 20, 24, 2), '#d99a4e'), area(slab(55, 38, 5, 24, 0.01), '#f3dcc0'), area(slab(70, 30, 15, 32, 4), '#7fae5a'), area(slab(73, 25, 9, 7, 2), '#4f8a5b'), area(disc(91, 55, 8), '#ffb25c'),
    ink('M25 56h10l9 32h48', '#51556a', 4), area('M37 60h66l-7 23H44z', '#ffffff'), ink('M52 61l3 21M66 61l1 21M80 61l-1 21M92 61l-4 21M40 70h59', '#aab2c1', 1.8), ink('M37 60h66l-7 23H44z', '#51556a', 2.6),
    ...[51, 88].flatMap((x) => [area(disc(x, 95, 5), '#2b2e36'), area(disc(x, 95, 2), '#c3cad8')])
  ]],
  // 主题乐园：烟花下的城堡
  castle: ['#2b2a5e', () => [
    ...[[28, 34, '#ffb25c'], [93, 38, '#ff8fab'], [44, 18, '#8fd0ee']].map(([x, y, c]) => ink([0, 1, 2, 3, 4, 5, 6, 7].map((q) => { const a = (q * Math.PI) / 4; return `M${(x + 3.5 * Math.cos(a)).toFixed(1)} ${(y + 3.5 * Math.sin(a)).toFixed(1)}L${(x + 9 * Math.cos(a)).toFixed(1)} ${(y + 9 * Math.sin(a)).toFixed(1)}` }).join(''), c, 2)),
    area(water(60, 60, 56, 92, 0, 1), '#4f8a5b'), area('M30 62h12v34H30zM78 62h12v34H78z', '#d3d9f2'), area('M42 66h36v30H42z', '#eef0fb'), area('M52 46h16v24H52z', '#ffffff'), area('M60 46h8v24h-8z', '#d3d9f2'),
    area('M27 63l9-19l9 19zM75 63l9-19l9 19z', '#7a86e8'), area('M48 47l12-25l12 25z', '#a58bff'), area('M42 66v-5h5v5h6v-5h5v5h5v-5h5v5h5v-5h5v5z', '#eef0fb'),
    ink('M60 22v-7M36 44v-5M84 44v-5', '#ffffff', 1.6), area('M60 14l8 2.5l-8 2.5z', '#ff7d8b'), area('M53 96V84a7 7 0 0 1 14 0v12z', '#5d3c6b'), area(slab(57.5, 52, 5, 8, 2.5), '#ffe27a'), area(slab(34, 70, 4, 7, 2), '#ffe27a'), area(slab(82, 70, 4, 7, 2), '#ffe27a')
  ]],
  // 耳机：打开的充电盒和一对耳机
  earbuds: ['#cfd6fb', () => [
    ground(99, 32), ...[[43, 1], [77, -1]].flatMap(([x, s]) => [area(slab(x - 4, 28, 8, 30, 4), '#ffffff'), area(oval(x + s * 3, 30, 11, 10), '#ffffff'), area(oval(x + s * 9.5, 31, 4, 5.6), '#3a4050'), ink(`M${x} 48v6`, '#c3cad8', 2)]),
    area('M27 66q0-14 14-14h38q14 0 14 14v2H27z', '#e8ecf7'), area('M31 66q1-10 11-10h36q10 0 11 10z', '#aab2d6'), area('M27 66h66v12q0 19-19 19H46q-19 0-19-19z', '#ffffff'), area('M78 66h15v12q0 19-19 19h-8q14-6 12-31z', '#e1e6f3'), area(disc(60, 77, 2.4), '#7fd8a8'), ink('M27 66h66', '#c3cad8', 1.6)
  ]],
  // 平板：支起来看剧，旁边一支笔
  tablet: ['#ffdfe9', () => [
    ground(94, 42), area(slab(15, 30, 80, 58, 7), '#2f3342'), area(slab(20, 35, 70, 48, 3), '#7a86e8'), area('M20 83V68q14-14 30-4t22-9t18 5v23z', '#4a57a3'), area(disc(76, 47, 6), '#ffe27a'),
    area(disc(55, 58, 12), '#ffffff', .95), area('M51 51.5l11 6.5l-11 6.5z', '#4a57a3'), ink('M26 78h58', '#ffffff', 2.4, .5), ink('M26 78h20', '#ff8fab', 2.4),
    '<g transform="rotate(16 100 62)">', area(slab(97, 34, 6, 50, 2), '#ffffff'), area('M97 84h6l-3 8z', '#c3cad8'), area(slab(97, 40, 6, 3, 0.01), '#c3cad8'), '</g>'
  ]],
  // 手机
  phone: ['#ffdccf', () => [
    ground(100, 22), area(slab(39, 20, 42, 78, 8), '#2f3342'), area(slab(43, 25, 34, 68, 4), '#7a86e8'),
    area('M43 74q10-10 18-3t16-6v24q0 4-4 4H47q-4 0-4-4z', '#4a57a3'), area(disc(66, 44, 7), '#ffe27a'), area(slab(54, 27.5, 12, 3.6, 1.8), '#2f3342'),
    ink('M54 89h12', '#ffffff', 2)
  ]],
  // 笔记本电脑
  laptop: ['#d6e8f5', () => [
    ground(94, 42), area(slab(30, 32, 60, 44, 4), '#3a4050'), area(slab(34, 36, 52, 36, 1.5), '#7ab8ff'), area('M34 72V60q12-14 24-3t28-7v22z', '#4a80c0'),
    area(disc(74, 46, 5), '#fff0b8'), area('M20 80h80l-6 10H26z', '#c3cad8'), area('M20 78h80v4H20z', '#e8ecf4'), area(slab(51, 78, 18, 3, 1.5), '#8c95a8')
  ]],
  // 人形机器人：打招呼
  robot: ['#e4dcfa', () => [
    ground(101, 28), ink('M40 52L26 40l2-15', '#8c95a8', 7), ink('M80 52l11 13l-3 13', '#8c95a8', 7), area(disc(28, 23, 5), '#3a4050'), area(disc(88, 80, 5), '#3a4050'),
    ink('M52 74l-3 13v9M68 74l3 13v9', '#8c95a8', 8), area(slab(40, 94, 16, 7, 3.5), '#3a4050'), area(slab(65, 94, 16, 7, 3.5), '#3a4050'), area(disc(49.5, 86, 4), '#51556a'), area(disc(70.5, 86, 4), '#51556a'),
    area('M39 48q0-5 5-5h32q5 0 5 5l-6 25q-1 4-5 4H50q-4 0-5-4z', '#e8ecf4'), area('M66 43h10q5 0 5 5l-6 25q-1 4-5 4h-7z', '#c6ccd8'), area(disc(41, 49, 6), '#51556a'), area(disc(79, 49, 6), '#51556a'), area(disc(60, 57, 5), '#5bb7d6'), area(disc(60, 57, 2.2), '#ffffff'),
    area(slab(56, 36, 8, 9, 2), '#51556a'), area(slab(45, 14, 30, 25, 11), '#e8ecf4'), area(slab(49, 19, 22, 14, 7), '#23253a'), ink('M55 25v2.5M65 25v2.5', '#8fe6ff', 3)
  ]],
  // 热狗
  hotdog: ['#ffe3b0', () => [
    ground(91, 40), '<g transform="rotate(-12 60 62)">', area(slab(17, 46, 86, 30, 15), '#c98a45'), area(slab(9, 50, 102, 18, 9), '#b5432f'), ink('M18 54h60', '#e0745c', 2.6), area('M16 64q44 7 88 0q2 21-18 21H34q-20 0-18-21z', '#eab46d'), area('M20 74q40 9 80 0q-4 11-14 11H34q-10 0-14-11z', '#d99a4e'),
    ink('M19 60l7-6l7 7l7-7l7 7l7-7l7 7l7-7l7 7l7-7l7 7l7-7l5 5', '#ffd23f', 4.4), '</g>'
  ]],
  // 整只烤鸡：黑色托盘
  chicken: ['#ffe6bf', () => [
    ground(95, 42), ink('M48 27q-5-6 0-12M62 24q-5-6 0-12M76 27q-5-6 0-12', '#ffffff', 4),
    area('M24 74q-3-24 18-33q20-8 38 3q18 11 16 30z', '#c9742c'), area('M24 74q-3-24 18-33q9-4 18-3q-22 10-22 36z', '#dd8c3d'), area('M40 48q8-6 17-5q-9 4-13 11z', '#f6bd74', .9),
    area('M66 74q-6-15 6-21q14-6 21 6q3 5 7 5q5-4 8 0q1 3-2 4q1 4-3 5q-4 0-5-4z', '#b5611f'), area('M71 70q-3-9 5-13q8-3 13 3', '#c9742c'), area(disc(36, 62, 1.6), '#8f4514'), area(disc(52, 53, 1.6), '#8f4514'), area(disc(63, 49, 1.4), '#8f4514'),
    area('M14 72h92l-8 18q-2 5-8 5H30q-6 0-8-5z', '#2b2e36'), area(slab(11, 70, 98, 6, 3), '#3f434e'), ink('M31 84h40', '#565b68', 2.4), area('M22 70q4-7 10-3q5-4 9 3z', '#7fae5a')
  ]],
  // 音乐会员：唱片和音符
  music: ['#d3f0dc', () => [
    ground(98, 32), area(disc(52, 62, 33), '#2b2e36'), ink(disc(52, 62, 27), '#454a57', 1.6), ink(disc(52, 62, 21), '#454a57', 1.6), ink('M30 48a26 26 0 0 1 14-11', '#8c95a8', 3), area(disc(52, 62, 12), '#ffb25c'), area(disc(52, 62, 3), '#fff6e6'),
    ink('M80 72V34l20-6v36', '#7a5bc4', 5), area('M80 34l20-6v9l-20 6z', '#7a5bc4'), area(oval(74, 73, 8, 6), '#7a5bc4'), area(oval(94, 65, 8, 6), '#7a5bc4')
  ]],
  // 影视会员：屏幕和爆米花
  film: ['#ffd9d2', () => [
    ground(97, 40), area(slab(14, 26, 74, 50, 5), '#2b2e36'), area(slab(18, 30, 66, 42, 2.5), '#4b3a7a'), area('M18 72V60q18-13 34-3t32-9v24z', '#2f2356'), area(disc(36, 43, 6), '#ffe27a'), ink('M51 76v10M36 88h30', '#51556a', 4),
    ...[[73, 56, 7], [83, 51, 8], [94, 55, 7], [88, 60, 7], [78, 61, 6]].map(([x, y, r]) => area(disc(x, y, r), '#fff3c4')), area(disc(81, 52, 2.4), '#f3cf6a'), area(disc(92, 57, 2.4), '#f3cf6a'),
    area('M64 62h39l-5 35H69z', '#ffffff'), area('M64 62h8l3 35h-6zM80 62h8l-1 35h-6zM96 62h7l-5 35h-5z', '#e2574c')
  ], .92],
  // 大水杯：带把手和吸管
  tumbler: ['#dcefd9', () => [
    ground(102, 22), ink('M65 34l5-20h9', '#ffffff', 4.6), ink('M78 44h12q5 0 5 5v12q0 5-5 6l-13 2', '#c25a78', 6.6), area('M35 40h46l-5 34q-1 3-2 6l-1 17q0 4-4 4H47q-4 0-4-4l-1-17q-1-3-2-6z', '#f29bb2'), area('M66 40h15l-5 34q-1 3-2 6l-1 17q0 4-4 4h-9q7-30 6-61z', '#dc7d98'),
    area(slab(32, 31, 52, 11, 4), '#ffd9e3'), area(slab(32, 37, 52, 5, 2), '#e9a9bc'), ink('M43 50l3 26', '#ffffff', 3, .7), ink('M42.5 80h31', '#c25a78', 1.6)
  ]],
  // 白色低帮球鞋
  sneaker: ['#c4daf5', () => [
    ground(93, 44), area('M17 74V46q0-6 6-7q10 5 20-3l6-2q9 19 28 25q24 3 27 16v7H17z', '#ffffff'), area('M17 74V60q11 4 20 0q8 12 26 13h41v9H17z', '#e3e9f3'), area('M76 59q25 2 28 16l-25-2q-4-7-3-14z', '#f4f7fb'), ink('M76 59q-1 8 4 14', '#c3cad8', 1.6),
    ink('M46 45l10-5M50 51l10-5M55 57l10-6', '#8c95a8', 2.8), ink('M17 60q11 4 20 0q8 12 26 13', '#c3cad8', 1.6), ...[[84, 64], [89, 66.5], [84, 69], [90, 71]].map(([x, y]) => area(disc(x, y, 1.1), '#aab2c1')),
    area(slab(14, 78, 94, 12, 5), '#ffffff'), ink('M18 84h86', '#c3cad8', 1.8), ink('M23 41q9 4 18-2', '#aab2c1', 2)
  ]],
  // 掌机：两边的手柄能拆
  handheld: ['#d8d9f7', () => [
    ground(88, 46), area(slab(30, 38, 60, 44, 2), '#23252c'), area(slab(34, 42, 52, 36, 1.5), '#7ecbb0'), area('M34 78V68q12-9 22-2t30-7v19z', '#3f9d78'), area(disc(74, 51, 4.6), '#ffe27a'), area(slab(47, 58, 7, 9, 2), '#e2574c'), area(disc(50.5, 55.5, 3.6), '#ffd0b0'), ink('M58 60h12', '#ffffff', 3),
    area('M29 38v44h-7q-12 0-12-12V50q0-12 12-12z', '#51556a'), area('M91 38v44h7q12 0 12-12V50q0-12-12-12z', '#51556a'), area(disc(20, 50, 5), '#23252c'), area(disc(20, 50, 2.6), '#8c95a8'), area(disc(100, 69, 5), '#23252c'), area(disc(100, 69, 2.6), '#8c95a8'),
    ink('M20 65v9M15.5 69.5h9', '#e8ecf4', 3), ...[[100, 46], [100, 55], [95.5, 50.5], [104.5, 50.5]].map(([x, y]) => area(disc(x, y, 2), '#e8ecf4'))
  ]]
}

const GOOD_ART = { ...THINGS, ...RIDES, ...GENERIC }
// [底色, 画法, 缩放]：长的东西缩一点，不伸出圆外
export function goodArt(key) {
  const [paper, draw, k = 1] = GOOD_ART[key] || GOOD_ART.gift // 勋章里存着的旧图可能已经没有了
  return area(disc(60, 60, 56), paper) + (k === 1 ? draw().join('') : shrink(k, 60, 64, draw()))
}
