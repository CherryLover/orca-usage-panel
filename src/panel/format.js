// ============================================================================
//  格式化：Token 走 K/M/B，费用走 $；悬停用精确值（Token 到个位、费用到分）
// ============================================================================
export function fmtTok(n) {
  if (n >= 1e9) return (n / 1e9).toFixed(n >= 1e10 ? 1 : 2).replace(/\.?0+$/, '') + 'B'
  if (n >= 1e6) return (n >= 1e8 ? Math.round(n / 1e6) : (n / 1e6).toFixed(1).replace(/\.0$/, '')) + 'M'
  if (n >= 1e3) return Math.round(n / 1e3) + 'K'
  return n > 0 ? String(Math.round(n)) : '0'
}

export function fmtUsd(v) {
  if (v >= 1000) return '$' + (v / 1000).toFixed(1).replace(/\.0$/, '') + 'k'
  if (v >= 10) return '$' + Math.round(v)
  return v > 0 ? '$' + v.toFixed(2) : '$0'
}

export const exactTok = (n) => Math.round(n).toLocaleString('en-US') + ' tokens'
export const exactUsd = (v) => '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
}

export function hm(ms) {
  if (!ms) return '—'
  const d = new Date(ms)
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
}

export function md(ms) {
  const d = new Date(ms)
  return String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') + ' ' + hm(ms)
}

export const dayLabel = (day) => day.slice(5).replace('-', '/')

export function priceText(v) {
  if (v === null || v === undefined) return '—'
  return '$' + (v >= 1 ? +v.toFixed(2) : +v.toFixed(4))
}

// 悬停详情用：保留两位小数，一眼看清量级（212.22M、1.65B）
export function shortTok(n) {
  if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B'
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M'
  if (n >= 1e3) return (n / 1e3).toFixed(2) + 'K'
  return n > 0 ? String(Math.round(n)) : '0'
}

const WEEK = ['日', '一', '二', '三', '四', '五', '六']
export const weekday = (day) => '周' + WEEK[new Date(day + 'T00:00:00').getDay()]
export const dayWeek = (day) => `${dayLabel(day)} ${weekday(day)}`
