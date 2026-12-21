// ============================================================================
//  图表：趋势柱（按设备堆叠；单日按小时、7/30 天按日、全部按周）、活动热力图（新的在上）、选日期的月历
// ============================================================================
import { L } from '../shared/i18n.js'
import { dayLabel, dayWeek, esc, exactTok, exactUsd, fmtTok, fmtUsd, shortTok } from './format.js'
import { bucketValue, buckets, sum } from './model.js'

const HEAT = ['var(--heat0)', 'var(--h1)', 'var(--h2)', 'var(--h3)', 'var(--h4)']
const H = 150
const level = (v, max) => (v <= 0 ? 0 : Math.min(4, 1 + Math.floor(Math.sqrt(v / max) * 3.999)))

function when(R, S, P, bk) {
  if (P.single) return `${dayLabel(R.days[P.from])} ${bk.label}–${String((bk.hour + 1) % 24).padStart(2, '0')}:00`
  return S.range === 'all' ? L.weekOf(bk.label) : dayWeek(R.days[bk.from])
}

export function trend(R, S, keys, P) {
  const usd = S.unit === 'usd'
  const fmt = usd ? fmtUsd : fmtTok
  const short = usd ? exactUsd : shortTok
  const B = buckets(R, S, P)
  const ms = R.machines.filter((m) => m.included && !S.offDev[m.id])
  const stack = B.map((bk) => ms.map((m) => bucketValue(R, keys, m.id, bk, S.unit)))
  const tot = stack.map((s) => s.reduce((a, x) => a + x, 0))
  const max = Math.max(...tot, usd ? 0.01 : 1000)
  const nice = Math.pow(10, Math.floor(Math.log10(max)))
  const top = Math.ceil(max / nice) * nice
  const n = B.length
  const drill = !P.single && S.range !== 'all'
  const last = R.days.length - 1
  const bars = B.map((bk, i) => {
    const third = i < n / 3 ? 'l' : i >= (n * 2) / 3 ? 'r' : 'c'
    const devs = ms.map((m, j) => (stack[i][j] ? `<div class="tip-row"><i style="background:${m.color}"></i>${esc(m.name)}<span>${short(stack[i][j])}</span></div>` : '')).join('')
    const segs = ms.map((m, j) => (stack[i][j] ? `<div style="height:${Math.max(1, Math.round((stack[i][j] / top) * H))}px;background:${m.color}"></div>` : '')).join('')
    const label = when(R, S, P, bk)
    const act = drill ? `data-act="day" data-v="${bk.from === last ? '' : R.days[bk.from]}"` : `data-act="pick" data-i="${i}"`
    return `<button class="bar${S.pick === i ? ' picked' : ''}" ${act} aria-label="${esc(label + ' ' + fmt(tot[i]))}">${segs}
      <div class="tip tip-${third}" style="bottom:${Math.min(H, Math.round((tot[i] / top) * H)) + 6}px"><div class="tip-date">${esc(label)}</div>
      <div class="tip-total"><b>${short(tot[i])}</b>${usd ? '' : `<span>${exactTok(tot[i])}</span>`}</div>${devs}${drill ? '<div class="tip-hint">${L.drill}</div>' : ''}</div></button>`
  }).join('')
  const xs = P.single ? ['0', '6', '12', '18', '23']
    : B.filter((b, i) => i % Math.ceil(n / 5) === 0 || i === n - 1).slice(0, 6).map((b) => b.label)
  const caption = (P.single ? L.byHour : S.range === 'all' ? L.byWeek : L.byDay) + (usd ? ` · ${L.estimated}` : '')
  return `<div class="row-b"><b>${L.trend}</b><span class="muted">${caption}</span></div>
    <div class="chart"><div class="yaxis num"><span>${fmt(top)}</span><span>${fmt(top / 2)}</span><span>0</span></div>
      <div class="plot" style="gap:${n > 20 ? 2 : 4}px"><div class="grid g0"></div><div class="grid g1"></div>${bars}</div>
      <div></div><div class="xaxis num">${xs.map((x) => `<span>${x}</span>`).join('')}</div></div>`
}

export function heatmap(R, S, keys, P) {
  const last = R.days.length - 1
  const rows = (P.single ? [{ from: P.from, to: P.from, label: dayLabel(R.days[P.from]) }] : buckets(R, S, P)).slice().reverse()
  const grid = rows.map(() => new Array(24).fill(0))
  const hourTot = new Array(24).fill(0)
  for (const k of keys) {
    for (const [i, h, t] of R.combos[k].heat) {
      for (let r = 0; r < rows.length; r++) if (i >= rows[r].from && i <= rows[r].to) { grid[r][h] += t; hourTot[h] += t }
    }
  }
  const hmax = Math.max(1, ...grid.map((r) => Math.max(...r)))
  const cellH = rows.length > 14 ? 9 : 14
  const body = rows.map((b, r) => {
    const isToday = b.from === last && b.to === last
    return `<div class="hrow"><span class="num${b.to === last ? ' now' : ''}">${isToday ? L.today : b.label}</span>${grid[r].map((v, h) =>
      `<div title="${b.label} ${h}:00 · ${fmtTok(v)}" style="height:${cellH}px;background:${HEAT[level(v, hmax)]}"></div>`).join('')}</div>`
  }).join('')
  let best = 0, bh = 0
  for (let h = 0; h < 24; h++) { const w = hourTot[h] + hourTot[(h + 1) % 24] + hourTot[(h + 2) % 24]; if (w > best) { best = w; bh = h } }
  const all = hourTot.reduce((a, b) => a + b, 0)
  const hours = Array.from({ length: 24 }, (_, i) => `<span>${i % 6 === 0 ? i : ''}</span>`).join('')
  const what = P.single ? L.heatDay : S.range === 'all' ? L.heatWeeks : L.heatDays
  return `<div class="row-b"><b>${L.activity}</b><span class="muted">${what}</span></div>
    <div class="hrow hhead num"><span></span>${hours}</div><div class="hrows">${body}</div>
    <div class="hfoot"><span>${all ? L.busiest(bh, (bh + 3) % 24, Math.round((best / all) * 100)) : L.noActivity}</span>
    <span class="legend">${L.less}${HEAT.map((c) => `<i style="background:${c}"></i>`).join('')}${L.more}</span></div>`
}

// ---- 选日期：月历，有用量的日子按当天总量深浅，带数字 ----
export function calendar(R, S, keys) {
  const usd = S.unit === 'usd'
  const fmt = usd ? fmtUsd : fmtTok
  const last = R.days.length - 1
  const index = new Map(R.days.map((d, i) => [d, i]))
  const month = S.calMonth || R.days[last].slice(0, 7)
  const first = new Date(month + '-01T00:00:00')
  const lead = (first.getDay() + 6) % 7
  const dim = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  const totals = R.days.map((d, i) => keys.reduce((s, k) => s + sum(R, k, i, i, S.unit), 0))
  const max = Math.max(1e-9, ...totals)
  const picked = S.range === 'day' ? S.day : S.range === 'today' ? R.days[last] : null
  const cells = Array.from({ length: lead }, () => '<span></span>')
  for (let d = 1; d <= dim; d++) {
    const day = `${month}-${String(d).padStart(2, '0')}`
    const i = index.get(day)
    if (i === undefined) { cells.push(`<span class="cal-day none num">${d}</span>`); continue }
    const v = totals[i]
    const lv = level(v, max)
    cells.push(`<button class="cal-day num${day === picked ? ' sel' : ''}${i === last ? ' today' : ''}${lv >= 3 ? ' deep' : ''}" style="background:${HEAT[lv]}" data-act="day" data-v="${i === last ? '' : day}" title="${dayLabel(day)} · ${fmt(v)}"><span>${d}</span><em>${v > 0 ? fmt(v) : ''}</em></button>`)
  }
  const firstMonth = R.days[0].slice(0, 7)
  const lastMonth = R.days[last].slice(0, 7)
  return `<div class="cal"><div class="row-b"><button class="icon small" data-act="calMonth" data-v="-1" ${month <= firstMonth ? 'disabled' : ''} aria-label="${L.prevMonth}">‹</button>
    <b>${L.month(...month.split('-').map(Number))}</b><button class="icon small" data-act="calMonth" data-v="1" ${month >= lastMonth ? 'disabled' : ''} aria-label="${L.nextMonth}">›</button></div>
    <div class="cal-grid cal-head">${L.calHead.map((w) => `<span>${w}</span>`).join('')}</div>
    <div class="cal-grid">${cells.join('')}</div><div class="foot">${L.calFoot}</div></div>`
}
