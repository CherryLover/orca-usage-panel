// ============================================================================
//  外壳：顶栏 → 页签 → 刷新进度，和几个到处都用的小零件
// ============================================================================
import { L } from '../../shared/i18n.js'
import { esc, hm } from '../core/format.js'
import { comboKeys, total } from '../core/model.js'

const icon = (size, body, w = 2) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" aria-hidden="true">${body}</svg>`
const GEAR = icon(15, '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>')
const SHARE = icon(15, '<path d="M12 15V3M7 8l5-5 5 5M5 13v7h14v-7"/>')
export const CAL = icon(13, '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>')
export const CROSS = icon(12, '<path d="M5 5l14 14M19 5L5 19"/>', 2.5)
export const REFRESH = icon(15, '<path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/>')

export const seg = (items, cur, act) => `<div class="seg">${items.map(([v, l]) => `<button data-act="${act}" data-v="${v}" aria-pressed="${cur === v}" class="${cur === v ? 'on' : ''}">${l}</button>`).join('')}</div>`
export const headRow = (title, note = '') => `<div class="row-b"><h2>${title}</h2><span class="mut">${note}</span></div>`

// 按设备分段的横条：颜色只代表设备
export function deviceBar(machines, dev, max, of) {
  const parts = machines.map((m) => [m, dev[m.id] ? of(dev[m.id]) : 0]).filter(([, v]) => v > 0)
  return `<div class="meter">${parts.map(([m, v]) => `<div class="grow-x" style="width:${((v / max) * 100).toFixed(2)}%;background:${m.color}"></div>`).join('')}</div>`
}

// 悬停详情里的设备明细
export const deviceTips = (machines, dev, of, fmt) => machines.filter((m) => dev[m.id] && of(dev[m.id]) > 0).map((m) => ({ c: m.color, n: m.name, v: fmt(of(dev[m.id])) }))

export function header(R, S) {
  const syncing = S.sync.syncing
  const sub = syncing ? L.refreshing : L.headline(R.machines.filter((m) => m.included).length, hm(S.sync.syncedAt || R.generatedAt))
  const last = R.days.length - 1
  const wait = S.reading && !total(R, comboKeys(R, S), last, last, 'tok') // 今天的还没读出来，先不分享 0
  return `<header class="top"><div><div class="title">${L.usage}</div><div class="sub">${sub}</div></div>
    <div class="tools"><button class="icon" data-act="share"${wait ? ' disabled' : ''} title="${L.share.title}" aria-label="${L.share.title}">${SHARE}</button>
    <button class="icon${syncing ? ' busy' : ''}" data-act="refresh" title="${L.refreshTip}" aria-label="${L.refreshUsage}"><span class="${syncing ? 'spin' : ''}">${REFRESH}</span></button>
    <button class="icon" data-act="view" data-v="settings" title="${L.settings}" aria-label="${L.settings}">${GEAR}</button></div></header>`
}

// ---- 反馈：在系统浏览器里打开 GitHub 的新 issue。预填的只有版本和系统，发不发、写什么都在网页上由用户决定 ----
const ISSUE_URL = 'https://github.com/CherryLover/orca-usage-panel/issues/new'
export function issueUrl({ plugin, orca, os } = {}) {
  const env = [plugin && `Multi-Machine Usage ${plugin}`, orca && `Orca ${orca}`, os].filter(Boolean).join(' · ')
  return `${ISSUE_URL}?body=${encodeURIComponent(L.feedback.body(env))}`
}

// Orca 第一次会问要不要打开 github.com；用户点了取消不算失败
export async function openIssue(host, about) {
  try { const r = await host.shell.openExternal(issueUrl(about)); return r.opened === true || r.reason === 'cancelled' } catch { return false }
}

export const feedbackLink = () => `<button class="feedback" data-act="feedback" title="${L.feedback.tip}">${L.feedback.button} ↗</button>`
export const feedbackFailure = (S) => (S.feedbackFailed ? `<div class="warn">${L.feedback.failed(`<span class="mono">${ISSUE_URL}</span>`)}</div>` : '')

export const TABS = ['overview', 'activity', 'quota']
export const tabBar = (S) => `<div class="tabs" role="tablist">${TABS.map((t) => `<button role="tab" data-act="tab" data-v="${t}" aria-selected="${S.tab === t}">${L.tabs[t]}</button>`).join('')}</div>`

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

export function syncStrip(R, S) {
  if (!S.sync.syncing && !S.showStrip) return ''
  const done = !S.sync.syncing
  const on = new Set(R.machines.filter((m) => m.included).map((m) => m.id))
  const ms = (S.sync.machines || []).filter((m) => on.has(m.id))
  const bad = ms.filter((m) => m.status === 'error' || m.status === 'no-workspace').length
  const title = done ? L.syncDone(ms.length - bad, bad) : L.syncRunning
  return `<div class="strip" data-key="strip"><div class="strip-head"><b>${title}</b>${done ? `<button data-act="closeStrip">${L.close}</button>` : ''}</div>${syncRows(R, S)}</div>`
}
