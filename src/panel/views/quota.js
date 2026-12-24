// ============================================================================
//  额度：一台机器 × 一个 provider 一块，各显示各的，不相加
//    有窗口就显示，没有窗口、没读到、出错的都进「没有额度的来源」并说明原因，不当成 0
//    预测只在这一期过了一成以上才说；过去几期只有插件自己记到的，没记到就不显示
// ============================================================================
import { L } from '../../shared/i18n.js'
import { byMain, DAY, elapsed, HOUR, hourOf, leftOf, pace, partOf, runsOut, STALE_MS, warnAt, whenOf, whenText, windowKey } from '../../shared/limits.js'
import { esc, fmtTok, fmtUsd } from '../core/format.js'
import { splitKey, total, usedBetween } from '../core/model.js'
import { headRow } from './frame.js'
import { readingPage } from './overview.js'

const BELL = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7 2.5 7h-17S6 15 6 9M10 20h4"/></svg>'
const PAST = 4
const COUNTED = ['session', 'weekly', 'monthly'] // 这几个窗口管所有模型，才能和用量对上

const clamp = (v) => Math.min(100, Math.max(0, v))

// 哪一部分、哪一段时间：[「Gemini」, 「本周」]；认不出名字的分项给一个统称
const partText = (w) => esc(partOf(w) || '') || (w.kind === 'bucket' ? L.quota.unnamed : '')
const windowName = (w) => L.quota.what(partText(w), whenText(L, w))

const dateOf = (ms) => { const d = new Date(ms); return L.date(d.getMonth() + 1, d.getDate()) }

// 这一期提醒过没有：worker 记着，按设备、种类和重置时间对上
function toldLine(S, m, p, w, now, stale) {
  const a = S.alerts || {}
  if (stale) return a.at && a.at !== 'off' ? L.quota.paused : ''
  const t = (a.told || []).find((x) => x.p === p && x.k === windowKey(w) && x.m.includes(m.id) && (x.reset && w.resetsAt ? Math.abs(x.reset - w.resetsAt) < HOUR : !x.reset === !w.resetsAt))
  if (!t) return ''
  if (w.used >= 100) return t.full ? L.quota.toldFull(whenOf(L, t.full, now)) : ''
  return t.near ? L.quota.told(whenOf(L, t.near, now)) : t.again ? L.quota.toldReset(whenOf(L, t.again, now)) : ''
}

// ctx = { R, S, m, p, now, stale }；旧读数不标黄、不预测
function windowBlock({ R, S, m, p, now, stale }, w, lead) {
  const gone = w.resetsAt && w.resetsAt <= now
  if (gone) return `<div class="quota"><div class="row-b"><span>${windowName(w)}</span></div><div class="mut">${L.quota.expired(Math.round(w.used))}</div></div>`
  const passed = elapsed(w, now), full = w.used >= 100
  const goal = lead && !stale ? pace(w, now) : null, out = goal && runsOut(w, now)
  const here = COUNTED.includes(w.kind) && w.minutes && w.resetsAt ? usedBetween(R, `${m.id}|${p}`, w.resetsAt - w.minutes * 60_000, now + HOUR) : null
  const low = !stale && w.used >= warnAt((S.alerts || {}).at)
  const left = full ? `<b class="done">${L.quota.usedUp(partText(w), whenText(L, w))}</b>` : L.quota.left(windowName(w), `<b class="num${low ? ' low' : ''}">${leftOf(w)}%</b>`)
  const told = toldLine(S, m, p, w, now, stale && lead)
  return `<div class="quota${lead ? ' lead-quota' : ''}"><div class="row-b"><span>${left}</span><span class="num mut">${w.resetsAt ? L.quota.resets(whenOf(L, w.resetsAt, now)) : ''}</span></div>
    <div class="gauge"><div class="track">${goal ? `<div class="pace" style="width:${clamp(goal).toFixed(1)}%"></div>` : ''}<div class="fill" style="width:${clamp(w.used).toFixed(1)}%;background:${full ? 'var(--bad)' : m.color}"></div></div>${lead && passed !== null ? `<div class="now" style="left:${(passed * 100).toFixed(1)}%"></div>` : ''}</div>
    ${goal ? `<div>${out ? L.quota.runsOut(hourOf(L, out, now)) : L.quota.pace(Math.round(goal))}</div><div class="mut">${L.quota.legend}</div>` : ''}
    ${told ? `<div class="told">${BELL}<span>${told}</span></div>` : ''}
    ${here && here.tok ? `<div class="row-b"><span class="mut">${L.quota.here}</span><span class="num pair"><b>${fmtTok(here.tok)}</b><span class="soft">${fmtUsd(here.usd)}</span></span></div>` : ''}</div>`
}

// 过去几期：weekly 优先；一期里最后一次读到离重置还早，就说清楚是哪天读到的
function pastBlock(R, key, past, main, now) {
  const list = ((past && past[windowKey(main)]) || []).filter((x) => x[0] <= now).slice(-PAST).reverse()
  if (!list.length) return `<div class="past mut">${L.quota.pastSoon}</div>`
  const span = main.minutes * 60_000
  const line = ([reset, used, at]) => {
    const u = COUNTED.includes(main.kind) ? usedBetween(R, key, reset - span, reset) : { tok: 0, usd: 0 }
    const note = reset - at > DAY ? ` title="${L.quota.partial(dateOf(at))}"` : ''
    return `<div class="prow num"${note}><span class="mut">${dateOf(reset - span)} – ${dateOf(reset)}${note ? ' *' : ''}</span><div class="meter"><div style="width:${clamp(used).toFixed(1)}%;background:var(--past)"></div></div><b class="${used >= 100 ? 'warn' : ''}">${used >= 100 ? L.quota.full : `${Math.round(used)}%`}</b><span>${u.tok ? fmtTok(u.tok) : ''}</span><span class="soft">${u.tok ? fmtUsd(u.usd) : ''}</span></div>`
  }
  const partial = list.filter(([reset, , at]) => reset - at > DAY)
  return `<div class="past"><div class="row-b"><b>${partOf(main) ? L.quota.pastOf(esc(partOf(main))) : L.quota.past}</b><span class="mut">${L.quota.pastNote}</span></div>${list.map(line).join('')}${partial.length ? `<div class="mut">* ${L.quota.partial(dateOf(partial[0][2]))}</div>` : ''}</div>`
}

const providerLabel = (R, id) => esc((R.providers.find((p) => p.id === id) || {}).name || id.replace(/(^|-)(\w)/g, (_, a, b) => (a ? ' ' : '') + b.toUpperCase()))
const machineTag = (m) => `<span class="mut tag"><i class="dot" style="background:${m.color}"></i>${esc(m.name)}</span>`

function card(R, S, m, item, past, now) {
  const windows = [...item.windows].sort(byMain)
  const key = `${m.id}|${item.provider}`
  const age = now - item.updatedAt, stale = age > STALE_MS
  const ctx = { R, S, m, p: item.provider, now, stale }
  return `<section class="roomy-gap"><div class="row-b"><h2 class="large">${providerLabel(R, item.provider)}</h2>${machineTag(m)}</div>
    ${stale ? `<div class="warn small">${L.quota.old(Math.floor(age / HOUR))}</div>` : ''}
    ${windows.map((w, i) => windowBlock(ctx, w, i === 0)).join('')}
    ${windows[0].minutes * 60_000 >= DAY ? pastBlock(R, key, past[item.provider], windows[0], now) : ''}</section>`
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
  const line = ({ m, p, tok, usd, why }) => `<div class="none"><span class="strong">${providerLabel(R, p)} ${machineTag(m)}</span><span class="num pair"><b>${fmtTok(tok)}</b><span class="soft">${fmtUsd(usd)}</span></span><span class="mut">${why}</span></div>`
  return `<section class="tight">${headRow(L.quota.none, L.quota.noneNote)}${rows.map(line).join('')}</section>`
}

// 会不会通知、到多少通知；点「修改」去设置
function alertsRow(S) {
  const at = (S.alerts || {}).at || '80'
  return `<div class="alerts"><span>${BELL}<span>${at === 'off' ? L.quota.alertsOff : at === '100' ? L.quota.alertsFull : L.quota.alertsOn(at)}</span></span><button class="more" data-act="view" data-v="settings">${L.quota.change}</button></div>`
}

export function quotaTab(R, S) {
  const now = R.generatedAt
  const last = R.days.length - 1
  const off = new Set(R.providers.filter((p) => !p.included).map((p) => p.id))
  const all = R.quota.map((q) => ({ q, m: R.machines.find((m) => m.id === q.mid) }))
  const shown = all.flatMap(({ q, m }) => q.items.filter((x) => x.status === 'ok' && x.windows.length && !off.has(x.provider)).map((item) => ({ q, m, item })))
  const has = new Set(shown.map(({ m, item }) => `${m.id}|${item.provider}`))
  const none = all.flatMap(({ q, m }) => Object.keys(R.combos).filter((k) => splitKey(k)[0] === m.id && !has.has(k) && !off.has(splitKey(k)[1])).map((k) => {
    const p = splitKey(k)[1]
    return { m, p, tok: total(R, [k], last - 6, last, 'tok'), usd: total(R, [k], last - 6, last, 'usd'), why: reason(q, q.items.find((x) => x.provider === p)) }
  })).filter((x) => x.tok > 0)
  if (!shown.length && !none.length && S.reading) return readingPage()
  if (!shown.length && !none.length) return `<section class="blank"><span>${L.quota.empty}</span></section>`
  return `${shown.length ? alertsRow(S) : ''}${all.length > 1 && shown.length ? `<div class="foot pad line">${L.quota.note}</div>` : ''}${shown.map(({ q, m, item }) => card(R, S, m, item, q.past, now)).join('')}${noneList(R, none)}`
}
