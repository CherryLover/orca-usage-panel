// ============================================================================
//  主视图「用量」：顶栏 → 刷新进度 → 筛选区（时间 / 选日期 / 设备 / 来源）
//               → 概览 → 用量趋势 → 活动热力图 → 模型 → 会话与 Bot
//  筛选区是唯一的筛选入口，下面每个区块都按同一个 period() 和设备 / 来源过滤
// ============================================================================
import { L } from '../shared/i18n.js'
import { calendar, heatmap, trend } from './charts.js'
import { dayLabel, dayWeek, esc, fmtTok, fmtUsd, hm, md } from './format.js'
import { byMachine, comboKeys, modelLabel, period, splitKey, sum, unpricedModels } from './model.js'

const GEAR = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/></svg>'
const CAL = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>'
export const REFRESH = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/></svg>'

export const seg = (items, cur, act) => `<div class="seg">${items.map(([v, l]) => `<button data-act="${act}" data-v="${v}" aria-pressed="${cur === v}" class="${cur === v ? 'on' : ''}">${l}</button>`).join('')}</div>`

// 时间段的叫法：概览标题、模型 / 会话的副标题都用它
function periodName(R, S, P) {
  const last = R.days.length - 1
  if (P.single) return P.from === last ? L.today : dayLabel(R.days[P.from])
  return S.range === 'all' ? L.allTime : L.lastDays(S.range)
}

function header(R, S) {
  const syncing = S.sync.syncing
  const sub = syncing ? L.refreshing : L.headline(R.machines.filter((m) => m.included).length, hm(S.sync.syncedAt || R.generatedAt))
  return `<header class="top"><div><div class="title">${L.usage}</div><div class="sub">${sub}</div></div>
    <div class="tools">${seg([['tok', L.token], ['usd', L.cost]], S.unit, 'unit')}
    <button class="icon${syncing ? ' busy' : ''}" data-act="refresh" title="${L.refreshTip}" aria-label="${L.refreshUsage}"><span class="${syncing ? 'spin' : ''}">${REFRESH}</span></button>
    <button class="icon" data-act="view" data-v="settings" title="${L.settings}" aria-label="${L.settings}">${GEAR}</button></div></header>`
}

// worker 报的错误是代号（no-node、timeout…），认识的翻成当前语言，其余原样显示
export const errorText = (e) => esc(L.errors[e] || e || '')

export function syncRows(R, S) {
  const live = new Map((S.sync.machines || []).map((m) => [m.id, m]))
  return R.machines.filter((m) => m.included).map((m) => {
    const x = live.get(m.id) || m
    const st = x.status
    const text = st === 'syncing' ? L.reading : st === 'ok' ? L.syncedAt(hm(x.syncedAt)) : st === 'error' ? L.offline(errorText(x.error)) : st === 'no-workspace' ? L.noWorkspace : L.queued
    const cls = st === 'error' || st === 'no-workspace' ? 'warn' : st === 'ok' ? 'good' : ''
    return `<div class="srow"><i style="background:${m.color}"></i><span>${esc(m.name)} <em>${m.local ? L.thisMachine : L.viaOrca}</em></span><span class="num ${cls}">${text}</span></div>`
  }).join('')
}

function syncStrip(R, S) {
  if (!S.sync.syncing && !S.showStrip) return ''
  const done = !S.sync.syncing
  const on = new Set(R.machines.filter((m) => m.included).map((m) => m.id))
  const ms = (S.sync.machines || []).filter((m) => on.has(m.id))
  const bad = ms.filter((m) => m.status === 'error' || m.status === 'no-workspace').length
  const title = done ? L.syncDone(ms.length - bad, bad) : L.syncRunning
  return `<div class="strip"><div class="strip-head"><b>${title}</b>${done ? '<button data-act="closeStrip">${L.close}</button>' : ''}</div>${syncRows(R, S)}</div>`
}

const unreadable = (m) => (m.status === 'no-workspace' || !m.syncedAt ? L.unreadable : null)

// ---- 筛选区：时间段 + 选日期 + 设备 + 来源 ----
function filterBar(R, S, P, fmt) {
  const dayOn = S.range === 'day' && P.single && P.from !== R.days.length - 1
  const dayChip = `<button class="daychip${dayOn ? ' on' : ''}" data-act="cal" aria-expanded="${S.calOpen}">${CAL}${dayOn ? dayWeek(R.days[P.from]) : L.pickDay}</button>`
  const dKeys = comboKeys(R, S, 'dev')
  const chips = R.machines.filter((m) => m.included).map((m) => {
    const off = !!S.offDev[m.id]
    return `<button class="chip${off ? ' off' : ''}" data-act="dev" data-v="${esc(m.id)}" aria-pressed="${!off}"><i style="background:${off ? 'var(--off)' : m.color}"></i>${esc(m.name)}<span class="num">${unreadable(m) || fmt(byMachine(R, dKeys, m.id, P.from, P.to, S.unit))}</span></button>`
  }).join('')
  const closed = R.machines.filter((m) => !m.local && !m.included).length
  const invite = closed ? `<button class="more" data-act="view" data-v="settings">${L.invite(closed)}</button>` : ''
  const sKeys = comboKeys(R, S, 'src')
  const unpriced = unpricedModels(R)
  const srcs = R.providers.filter((p) => p.included)
  const rows = srcs.map((p) => {
    const v = sKeys.filter((k) => splitKey(k)[1] === p.id).reduce((a, k) => a + sum(R, k, P.from, P.to, S.unit), 0)
    const allUnpriced = p.models.length && p.models.every((m) => unpriced.has(m))
    return `<label class="src${S.offSrc[p.id] ? ' off' : ''}"><input type="checkbox" data-act="src" data-v="${esc(p.id)}" ${S.offSrc[p.id] ? '' : 'checked'}><span>${esc(p.name)}</span><span class="num muted">${S.unit === 'usd' && allUnpriced ? L.unpriced : fmt(v)}</span></label>`
  }).join('')
  const offSrc = srcs.filter((p) => S.offSrc[p.id]).length
  const offDev = R.machines.filter((m) => m.included && S.offDev[m.id]).length
  const rangeCur = dayOn ? null : S.range === 'day' ? 'today' : S.range
  return `<section class="filters"><div class="row-b">${seg([['today', L.today], ['7', L.ranges[7]], ['30', L.ranges[30]], ['all', L.ranges.all]], rangeCur, 'range')}${dayChip}</div>
    ${S.calOpen ? calendar(R, S, comboKeys(R, S)) : ''}
    <div class="group"><div class="cap">${L.machinesCap}</div><div class="chips">${chips}</div>${invite}</div>
    <div class="group"><button class="expander" data-act="srcOpen" aria-expanded="${S.srcOpen}"><span class="cap">${L.providersCap}</span><span class="muted">${offSrc ? L.excluded(offSrc) : L.allIn} <b style="display:inline-block;transform:rotate(${S.srcOpen ? 90 : 0}deg)">›</b></span></button>
    ${S.srcOpen ? `<div class="box">${rows}</div><div class="foot">${L.providersFoot}</div>` : ''}</div>
    <div class="foot">${L.filterNote(offDev)}</div></section>`
}

// ---- 概览：选中的时间段；单日对比前 7 日日均，一段时间对比上一段 ----
function overview(R, S, keys, P, fmt) {
  const last = R.days.length - 1
  const ms = R.machines.filter((m) => m.included && !S.offDev[m.id])
  const vals = ms.map((m) => byMachine(R, keys, m.id, P.from, P.to, S.unit))
  const tot = vals.reduce((a, b) => a + b, 0)
  let base = 0, compare = ''
  if (P.single) {
    for (const m of ms) base += byMachine(R, keys, m.id, P.from - 7, P.from - 1, S.unit)
    base /= 7
    compare = L.weekAvg(fmt(base))
  } else if (S.range !== 'all') {
    const len = P.to - P.from + 1
    for (const m of ms) base += byMachine(R, keys, m.id, P.from - len, P.from - 1, S.unit)
    compare = L.prevSpan(len, fmt(base))
  }
  const d = base ? Math.round(((tot - base) / base) * 100) : 0
  const title = P.single ? (P.from === last ? L.titleToday(dayWeek(R.days[last]), hm(R.generatedAt)) : L.titleDay(dayWeek(R.days[P.from])))
    : S.range === 'all' ? L.titleAll(dayLabel(R.days[0])) : `${L.lastDays(S.range)} · ${dayLabel(R.days[P.from])}–${dayLabel(R.days[P.to])}`
  const delta = base ? `<span class="num ${d >= 0 ? 'up' : 'down'}">${d >= 0 ? '↑' : '↓'} ${Math.abs(d)}% ${P.single ? L.vsWeek : L.vsPrev(S.range)}</span>` : ''
  const rows = ms.map((m, i) => ({ m, v: vals[i], p: tot ? (vals[i] / tot) * 100 : 0 })).sort((a, b) => b.v - a.v)
  return `<section><div class="row-b"><span class="muted">${title}</span><span class="muted num">${compare}</span></div>
    <div class="big"><span class="num">${fmt(tot)}</span>${delta}</div>
    <div class="share">${rows.map((r) => `<div style="width:${r.p.toFixed(2)}%;background:${r.m.color}"></div>`).join('')}</div>
    <div class="list">${rows.map((r) => `<div class="drow"><i style="background:${r.m.color}"></i><span>${esc(r.m.name)} <em>${r.m.local ? L.thisMachine : L.remote}${r.m.status === 'error' ? ` · ${L.stale}` : ''}</em></span>
      <span class="num strong">${unreadable(r.m) || fmt(r.v)}</span><span class="num muted">${r.v ? Math.round(r.p) + '%' : '—'}</span></div>`).join('')}</div></section>`
}

function models(R, S, keys, P, fmt) {
  const on = new Set(keys)
  const agg = {}
  for (const m of R.models) {
    if (!on.has(`${m.mid}|${m.p}`)) continue
    for (const [i, t, u] of m.days) if (i >= P.from && i <= P.to) agg[m.model] = (agg[m.model] || 0) + (S.unit === 'usd' ? u : t)
  }
  const unpriced = unpricedModels(R)
  const list = Object.entries(agg).filter(([id, v]) => v > 0 || (S.unit === 'usd' && unpriced.has(id))).sort((a, b) => b[1] - a[1])
  const top = list.length ? list[0][1] || 1 : 1
  const total = list.reduce((a, [, v]) => a + v, 0) || 1
  const rows = list.slice(0, 8).map(([id, v]) => {
    const label = R.labels[id]
    const p = R.prices.find((x) => x.model === id)
    const sub = label ? esc((R.providers.find((x) => x.id === (p && p.provider)) || {}).name || '') : `<em class="warn">${L.notInOrca}</em>`
    const value = S.unit === 'usd' && unpriced.has(id) ? L.unpriced : fmt(v)
    return `<div class="mrow"><div class="row-b"><span>${esc(label || id)} <em>${sub}</em></span><span class="num strong">${value} <em>${Math.round((v / total) * 100)}%</em></span></div>
      <div class="meter"><div style="width:${Math.max(1, (v / top) * 100).toFixed(1)}%"></div></div></div>`
  }).join('')
  return `<section><div class="row-b"><b>${L.models}</b><span class="muted">${periodName(R, S, P)} · ${L.mostFirst}</span></div>${rows || `<div class="empty">${L.noModels}</div>`}</section>`
}

// 排序依据；L.orders 里是 [正序, 倒序] 的说法
const SORTS = {
  use: { label: (S) => (S.unit === 'usd' ? L.sorts.cost : L.sorts.use), of: (r) => r.v },
  last: { label: () => L.sorts.last, of: (r) => r.last }
}
const sortWord = (S, id) => L.orders[id][S.sortDir < 0 ? 1 : 0]

function sortBar(S) {
  const btns = Object.keys(SORTS).map((id) => {
    const on = S.sortBy === id
    const name = SORTS[id].label(S)
    const tip = on ? L.sortOn(sortWord(S, id)) : L.sortBy(name)
    return `<button class="${on ? 'on' : ''}" data-act="sort" data-v="${id}" aria-pressed="${on}" title="${tip}">${name}${on ? (S.sortDir < 0 ? ' ↓' : ' ↑') : ''}</button>`
  }).join('')
  return `<div class="sorts"><span>${L.sort}</span>${btns}</div>`
}

function sessions(R, S, P, fmt) {
  const included = new Set(R.machines.filter((m) => m.included && !S.offDev[m.id]).map((m) => m.id))
  const okP = new Set(R.providers.filter((p) => p.included && !S.offSrc[p.id]).map((p) => p.id))
  const mach = new Map(R.machines.map((m) => [m.id, m]))
  const val = (s) => s.days.reduce((a, [i, t, u]) => a + (i >= P.from && i <= P.to ? (S.unit === 'usd' ? u : t) : 0), 0)
  const live = R.sessions.filter((s) => included.has(s.mid) && okP.has(s.p))
  const rows = []
  if (S.kind !== 'bot') for (const s of live) if (!s.bot) { const v = val(s); if (v > 0) rows.push({ s, v, last: s.last, bot: null }) }
  if (S.kind !== 'sess') {
    for (const b of R.bots) {
      const mine = live.filter((s) => s.bot === b.id && s.mid === b.mid)
      const v = mine.reduce((a, s) => a + val(s), 0)
      if (v > 0) rows.push({ v, last: Math.max(...mine.map((s) => s.last)), bot: b, mine, s: mine[0] })
    }
  }
  // 先排全部再截取；相同时按用量从多到少
  const { of } = SORTS[S.sortBy]
  rows.sort((a, b) => (of(a) - of(b)) * S.sortDir || b.v - a.v)
  const html = rows.slice(0, S.more ? 60 : 10).map((r) => {
    const m = mach.get(r.s.mid)
    if (r.bot) {
      return `<div class="sess"><span class="stitle"><b class="badge bot">BOT</b><span>${esc(r.bot.name)}</span></span><span class="num strong">${fmt(r.v)}</span>
        <span class="smeta"><i style="background:${m.color}"></i>${esc(m.name)} · ${L.botMeta(r.bot.tasks, r.mine.length)} · ${esc(modelLabel(R, r.s.model))}</span><span class="num muted">${md(r.last)}</span></div>`
    }
    const named = !!r.s.name
    return `<div class="sess"><span class="stitle">${named ? '' : `<b class="badge" title="${L.firstMsgTip}">${L.firstMsg}</b>`}<span class="${named ? '' : 'dim'}">${esc(r.s.name || r.s.title || L.untitled)}</span></span><span class="num strong">${fmt(r.v)}</span>
      <span class="smeta"><i style="background:${m.color}"></i>${esc(m.name)} · ${esc(r.s.proj || '—')} · ${esc(modelLabel(R, r.s.model))}</span><span class="num muted">${md(r.last)}</span></div>`
  }).join('')
  const kinds = seg([['all', L.kinds.all], ['sess', L.kinds.sess], ['bot', L.kinds.bot]], S.kind, 'kind')
  return `<section><div class="row-b"><div><b>${L.sessions}</b><div class="sub">${periodName(R, S, P)} · ${L.total(rows.length, sortWord(S, S.sortBy))}</div></div>${kinds}</div>
    ${sortBar(S)}
    ${html || `<div class="empty">${L.noSessions}</div>`}
    ${rows.length > 10 ? `<button class="more" data-act="more">${S.more ? L.close : L.showMore(rows.length)}</button>` : ''}</section>`
}

export function mainView(R, S) {
  const fmt = S.unit === 'usd' ? fmtUsd : fmtTok
  const keys = comboKeys(R, S)
  const P = period(R, S)
  return `${header(R, S)}${syncStrip(R, S)}${filterBar(R, S, P, fmt)}${overview(R, S, keys, P, fmt)}
    <section>${trend(R, S, keys, P)}</section><section>${heatmap(R, S, keys, P)}</section>
    ${models(R, S, keys, P, fmt)}${sessions(R, S, P, fmt)}
    <div class="foot pad">${L.mainFoot}</div>`
}
