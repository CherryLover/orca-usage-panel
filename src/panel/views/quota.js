// ============================================================================
//  额度：一台机器 × 一个 provider 一块，各显示各的，不相加
//    有窗口就显示，没有窗口、没读到、出错的都进「没有额度的来源」并说明原因，不当成 0
//    预测只在这一期过了一成以上才说；还不能预测时按已用多少分级；读数太旧就不预测、不分级
//    过去几期只有插件自己记到的，没记到就不显示
// ============================================================================
import { L } from '../../shared/i18n.js'
import { quotaModeOf, windowKey } from '../../shared/quota.js'
import { esc, fmtTok, fmtUsd, hm } from '../core/format.js'
import { splitKey, total, usedBetween } from '../core/model.js'
import { headRow, seg } from './frame.js'
import { readingPage } from './overview.js'

const HOUR = 3600_000
const DAY = 24 * HOUR
const STALE_HOURS = 2
const ENOUGH = 0.1 // 时间过了这么多才预测
const PAST = 4
const COUNTED = ['session', 'weekly', 'monthly'] // 这几个窗口管所有模型，才能和用量对上

const MAIN_FIRST = ['weekly', 'monthly', 'bucket', 'fableWeekly', 'session']
const rank = (w) => MAIN_FIRST.indexOf(w.kind)
const clamp = (v) => Math.min(100, Math.max(0, v))

function windowName(w) {
  if (w.name) return L.quota.named(esc(w.name))
  return w.kind === 'session' ? L.quota.hours(Math.round((w.minutes || 300) / 60)) : L.quota[w.kind]
}

const clock = (ms, now) => (Math.abs(ms - now) < DAY && new Date(ms).getDate() === new Date(now).getDate() ? hm(ms) : L.quota.at(L.week[new Date(ms).getDay()], hm(ms)))
const dateOf = (ms) => { const d = new Date(ms); return L.date(d.getMonth() + 1, d.getDate()) }

// 风险和预测都按消耗量计算。剩余条只画当前余量，预测留在文字里。
// 读数太旧（stale）：之后又用了多少不知道，只有这一期已经用完了还能肯定
function gaugeValues(w, now, usedMode, stale) {
  const used = clamp(w.used)
  // 先用毫秒算出已过时间，最后再除，避免 1 - 剩余比例的浮点误差使预测跨档。
  const span = w.minutes * 60_000
  const elapsed = span - (w.resetsAt - now)
  const passed = w.resetsAt && span > 0 && elapsed >= 0 && elapsed <= span ? elapsed / span : null
  const goal = !stale && passed >= ENOUGH && used > 0 && used < 100 ? used * span / elapsed : null
  const known = stale ? used >= 100 && w.resetsAt : true
  const level = goal ?? used
  const risk = !known ? 'unknown' : used >= 100 ? 'exhausted' : level > 100 ? 'over' : level > 85 ? 'fast' : 'safe'
  const axis = (value) => usedMode ? value : 100 - value
  const value = axis(used)
  const time = passed === null ? null : axis(passed * 100)
  const stripeWidth = usedMode && goal !== null ? clamp(goal) - used : 0
  return { value, time, risk, goal, stripeWidth }
}

function windowBlock(R, key, w, now, lead, usedMode, stale) {
  const id = esc(windowKey(w))
  if (w.resetsAt && w.resetsAt <= now) return `<div class="quota" data-key="${id}"><div>${windowName(w)}</div><div class="mut">${L.quota.expired(Math.round(clamp(w.used)))}</div></div>`
  const { value, time, risk, goal, stripeWidth } = gaugeValues(w, now, usedMode, stale)
  const here = COUNTED.includes(w.kind) && w.minutes && w.resetsAt ? usedBetween(R, key, w.resetsAt - w.minutes * 60_000, now + HOUR) : null
  const title = (usedMode ? L.quota.spent : L.quota.left)(windowName(w), `<b class="num" data-pct="${Math.round(value)}">${Math.round(value)}%</b>`)
  const forecast = goal === null ? '' : goal > 100 ? L.quota.over : usedMode ? L.quota.pace(Math.round(goal)) : L.quota.paceLeft(Math.round(100 - goal))
  return `<div class="quota${lead ? ' lead-quota' : ''}" data-key="${id}" data-risk="${risk}">
    <div class="row-b quota-head"><span>${title}</span><span class="num mut">${w.resetsAt ? L.quota.resets(clock(w.resetsAt, now)) : ''}</span></div>
    <div class="gauge"><div class="track"><div class="fill" data-key="fill" style="width:${value.toFixed(1)}%"></div><div class="pace${stripeWidth > 0 ? '' : ' off'}" data-key="pace" style="left:${value.toFixed(1)}%;width:${stripeWidth.toFixed(1)}%"></div></div>${time !== null ? `<div class="now" data-key="now" style="left:${time.toFixed(1)}%"></div>` : ''}</div>
    ${risk !== 'unknown' && (lead || goal || risk !== 'safe') ? `<div class="forecast"><span class="risk">${L.quota.risk[risk]}</span>${goal ? `<span>${forecast}</span>` : ''}</div>` : ''}
    ${here && here.tok ? `<div class="row-b"><span class="mut">${L.quota.here}</span><span class="num pair"><b>${fmtTok(here.tok)}</b><span class="soft">${fmtUsd(here.usd)}</span></span></div>` : ''}</div>`
}

export function quotaSwitch(S) {
  return seg([['remaining', L.quota.remaining], ['used', L.quota.used]], quotaModeOf(S.quotaMode), 'quotaMode', { slide: true, key: 'quota-mode' })
}

function quotaTools(S, usedMode, showLegend) {
  return `<div class="quota-tools"><div class="row-b"><b>${L.quota.mode}</b>${quotaSwitch(S)}</div>
    ${showLegend ? `<div class="quota-legend mut"><span data-key="fill"><i class="fill"></i>${usedMode ? L.quota.used : L.quota.quotaLeft}</span>
      ${usedMode ? `<span data-key="pace"><i class="pace"></i>${L.quota.future}</span>` : ''}
      <span data-key="time"><i></i>${usedMode ? L.quota.timePassed : L.quota.timeLeft}</span></div>` : ''}</div>`
}

// 过去几期：weekly 优先；一期里最后一次读到离重置还早，就说清楚是哪天读到的
function pastBlock(R, key, past, main, now) {
  const list = ((past && past[windowKey(main)]) || []).filter((x) => x[0] <= now).slice(-PAST).reverse()
  if (!list.length) return ''
  const span = main.minutes * 60_000
  const line = ([reset, used, at]) => {
    const u = COUNTED.includes(main.kind) ? usedBetween(R, key, reset - span, reset) : { tok: 0, usd: 0 }
    const note = reset - at > DAY ? ` title="${L.quota.partial(dateOf(at))}"` : ''
    return `<div class="prow num"${note}><span class="mut">${dateOf(reset - span)} – ${dateOf(reset)}${note ? ' *' : ''}</span><div class="meter"><div style="width:${clamp(used).toFixed(1)}%;background:var(--past)"></div></div><b class="${used >= 100 ? 'warn' : ''}">${used >= 100 ? L.quota.full : `${Math.round(used)}%`}</b><span>${u.tok ? fmtTok(u.tok) : ''}</span><span class="soft">${u.tok ? fmtUsd(u.usd) : ''}</span></div>`
  }
  const partial = list.filter(([reset, , at]) => reset - at > DAY)
  return `<div class="past"><div class="row-b"><b>${L.quota.past}</b><span class="mut">${L.quota.pastNote}</span></div>${list.map(line).join('')}${partial.length ? `<div class="mut">* ${L.quota.partial(dateOf(partial[0][2]))}</div>` : ''}</div>`
}

const providerLabel = (R, id) => esc((R.providers.find((p) => p.id === id) || {}).name || id.replace(/(^|-)(\w)/g, (_, a, b) => (a ? ' ' : '') + b.toUpperCase()))
const machineTag = (m) => `<span class="mut tag"><i class="dot" style="background:${m.color}"></i>${esc(m.name)}</span>`

const CURRENCY_SYM = { CNY: '¥', USD: '$', EUR: '€' }
const fmtBalance = (amount, curr) => `${CURRENCY_SYM[curr] || `${esc(curr)} `}${amount.toFixed(2)}`

function balanceBlock(entries) {
  return entries.map((e) => `<div class="balance" data-key="balance:${esc(e.currency)}">
    <div class="row-b"><span class="mut">${L.quota.balance}</span><b class="num balance-val">${fmtBalance(e.total, e.currency)}</b></div>
    ${e.toppedUp > 0 && e.granted > 0 ? `<div class="sub num">${L.quota.balanceSplit(fmtBalance(e.toppedUp, e.currency), fmtBalance(e.granted, e.currency))}</div>` : ''}</div>`).join('')
}

function card(R, m, item, past, now, usedMode) {
  const windows = [...item.windows].sort((a, b) => rank(a) - rank(b))
  const key = `${m.id}|${item.provider}`
  const old = Math.floor((now - item.updatedAt) / HOUR)
  return `<section class="roomy-gap quota-card" data-key="${esc(key)}" style="--device:${m.color}"><div class="row-b"><h2 class="large">${providerLabel(R, item.provider)}</h2>${machineTag(m)}</div>
    ${old >= STALE_HOURS ? `<div class="warn small">${L.quota.old(old)}</div>` : ''}
    ${windows.map((w, i) => windowBlock(R, key, w, now, i === 0, usedMode, old >= STALE_HOURS)).join('')}
    ${item.balance && item.balance.length ? balanceBlock(item.balance) : ''}
    ${windows.length && windows[0].minutes * 60_000 >= DAY ? pastBlock(R, key, past[item.provider], windows[0], now) : ''}</section>`
}

// 为什么没有：先看命令有没有跑成，再看这一家给的说法
function reason(q, item) {
  const why = L.quota.why
  if (q.error) return why[q.error] || why.error
  if (!item) return why.absent
  return why[item.failure] || (item.status === 'ok' ? why['no-window'] : why[item.status] || why.error)
}

function noneList(R, rows) {
  if (!rows.length) return ''
  const line = ({ m, p, tok, usd, why }) => `<div class="none" data-key="${esc(m.id)}|${esc(p)}"><span class="strong">${providerLabel(R, p)} ${machineTag(m)}</span><span class="num pair"><b>${fmtTok(tok)}</b><span class="soft">${fmtUsd(usd)}</span></span><span class="mut">${why}</span></div>`
  return `<section class="tight" data-key="none">${headRow(L.quota.none, L.quota.noneNote)}${rows.map(line).join('')}</section>`
}

export function quotaTab(R, S) {
  const now = R.generatedAt
  const last = R.days.length - 1
  const off = new Set(R.providers.filter((p) => !p.included).map((p) => p.id))
  const all = R.quota.map((q) => ({ q, m: R.machines.find((m) => m.id === q.mid) }))
  const shown = all.flatMap(({ q, m }) => q.items.filter((x) => x.status === 'ok' && (x.windows.length || (x.balance && x.balance.length)) && !off.has(x.provider)).map((item) => ({ q, m, item })))
  const has = new Set(shown.map(({ m, item }) => `${m.id}|${item.provider}`))
  const none = all.flatMap(({ q, m }) => Object.keys(R.combos).filter((k) => splitKey(k)[0] === m.id && !has.has(k) && !off.has(splitKey(k)[1])).map((k) => {
    const p = splitKey(k)[1]
    return { m, p, tok: total(R, [k], last - 6, last, 'tok'), usd: total(R, [k], last - 6, last, 'usd'), why: reason(q, q.items.find((x) => x.provider === p)) }
  })).filter((x) => x.tok > 0)
  if (!shown.length && !none.length && S.reading) return readingPage()
  const usedMode = S.quotaMode === 'used'
  const tools = quotaTools(S, usedMode, shown.some(({ item }) => item.windows.some((w) => !w.resetsAt || w.resetsAt > now)))
  if (!shown.length && !none.length) return `${tools}<section class="blank"><span>${L.quota.empty}</span></section>`
  return `${tools}${all.length > 1 && shown.length ? `<div class="foot pad line">${L.quota.note}</div>` : ''}${shown.map(({ q, m, item }) => card(R, m, item, q.past, now, usedMode)).join('')}${noneList(R, none)}`
}
