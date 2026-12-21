// ============================================================================
//  面板控制器：向 worker 要报表，按状态渲染；所有交互走 data-act 委托
//  面板只做展示和筛选，读文件、联网、开终端都在 worker 里
// ============================================================================
import { L, LANGS, langOf, useLang } from '../shared/i18n.js'
import { errorText, mainView } from './views.js'
import { settingsView } from './settings.js'

const host = globalThis.orca
const app = document.getElementById('app')
const PREFS = 'orca-usage-panel.prefs.v1'

const S = {
  // 时间段每次打开都从「今天」开始，不记忆；day 是 'YYYY-MM-DD'，calMonth 是月历正在看的 'YYYY-MM'
  view: 'main', unit: 'tok', range: 'today', day: null, calOpen: false, calMonth: null,
  offDev: {}, offSrc: {}, srcOpen: false, pick: -1, kind: 'all', sortBy: 'use', sortDir: -1, more: false,
  sync: { syncing: false, machines: [], syncedAt: null }, showStrip: false,
  editing: null, priceDiff: null, priceStatus: null,
  lang: 'auto' // auto 跟随 Orca；worker 存着正本（状态栏也要用），本地记一份免得打开时闪一下
}
let R = null

async function rawRequest(name, input) {
  if (host && host.plugin && host.plugin.request) return host.plugin.request(name, input || {}, { timeoutMs: 120000 })
  if (globalThis.__PREVIEW__) return globalThis.__PREVIEW__(name, input)
  return Promise.reject(new Error(L.noOrca))
}

async function request(name, input) {
  const res = await rawRequest(name, input)
  if (res && typeof res === 'object') {
    if (typeof res.__oup_json === 'string') return JSON.parse(res.__oup_json)
    if (res.__oup_rpc_id && Number.isInteger(res.__oup_rpc_n)) {
      const parts = []
      for (let i = 0; i < res.__oup_rpc_n; i++) {
        const chunk = await rawRequest('usage.chunk', { id: res.__oup_rpc_id, i })
        parts.push(chunk.part)
      }
      return JSON.parse(parts.join(''))
    }
  }
  return res
}

function loadPrefs() {
  try { const p = JSON.parse(localStorage.getItem(PREFS) || '{}'); S.kind = p.kind || S.kind; S.sortBy = p.sortBy === 'last' ? 'last' : 'use'; S.sortDir = p.sortDir === 1 ? 1 : -1; S.srcOpen = !!p.srcOpen; if (LANGS.includes(p.lang)) S.lang = p.lang } catch { /* 隐私模式等 */ }
}
function savePrefs() {
  try { localStorage.setItem(PREFS, JSON.stringify({ kind: S.kind, sortBy: S.sortBy, sortDir: S.sortDir, srcOpen: S.srcOpen, lang: S.lang })) } catch { /* 忽略 */ }
}

const orcaLocale = () => (host && host.locale) || navigator.language

function render() {
  const lang = langOf(S.lang, orcaLocale())
  useLang(lang)
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
  if (!R) { app.innerHTML = `<div class="empty pad">${L.loading}</div>`; return }
  if (!R.days.length) { app.innerHTML = `<div class="empty pad">${L.nothing}</div>`; return }
  const y = window.scrollY
  app.innerHTML = S.view === 'settings' ? settingsView(R, S) : mainView(R, S)
  window.scrollTo(0, y)
}

async function load() {
  try {
    const res = await request('usage.get', { locale: orcaLocale() })
    R = res.report
    S.unit = res.unit || S.unit
    S.lang = res.lang || S.lang
    S.sync.syncing = res.syncing
    S.sync.syncedAt = res.syncedAt
    if (!S.sync.machines.length) S.sync.machines = R.machines
  } catch (e) {
    app.innerHTML = `<div class="empty pad">${L.loadFailed(errorText(String(e.message || e)))}</div>`
    return
  }
  render()
}

async function loadPriceStatus() {
  try { S.priceStatus = await request('prices.status') } catch { S.priceStatus = null }
  render()
}

// ---------------------------------------------------------------- 交互 ----
const ACTIONS = {
  unit: (v) => { S.unit = v; request('unit.set', { unit: v }) },
  lang: (v) => { S.lang = v; request('lang.set', { lang: v }) },
  range: (v) => { S.range = v; S.day = null; S.pick = -1; S.calOpen = false },
  // 选某一天：月历格子、7/30 天的柱子都走这里；空值表示今天
  day: (v) => { S.range = v ? 'day' : 'today'; S.day = v || null; S.pick = -1; S.calOpen = false; if (v) S.calMonth = v.slice(0, 7) },
  cal: () => { S.calOpen = !S.calOpen; if (!S.calMonth && R) S.calMonth = (S.day || R.days[R.days.length - 1]).slice(0, 7) },
  calMonth: (v) => {
    const [y, m] = S.calMonth.split('-').map(Number)
    const d = new Date(y, m - 1 + Number(v), 1)
    S.calMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  },
  kind: (v) => { S.kind = v },
  // 点当前这项反向；换一项从倒序开始（最多 / 最新在前）
  sort: (v) => { S.sortDir = S.sortBy === v ? -S.sortDir : -1; S.sortBy = v },
  pick: (v, el) => { const i = Number(el.dataset.i); S.pick = S.pick === i ? -1 : i },
  dev: (v) => { S.offDev = { ...S.offDev, [v]: !S.offDev[v] } },
  src: (v) => { S.offSrc = { ...S.offSrc, [v]: !S.offSrc[v] } },
  srcOpen: () => { S.srcOpen = !S.srcOpen },
  more: () => { S.more = !S.more },
  view: (v) => { S.view = v; S.editing = null; if (v === 'settings') loadPriceStatus(); window.scrollTo(0, 0) },
  refresh: () => { if (S.sync.syncing) return; S.sync.syncing = true; S.showStrip = true; request('usage.refresh') },
  closeStrip: () => { S.showStrip = false },
  include: async (v, el) => { await request('filter.set', { key: v, included: el.checked }); await load() },
  edit: (v) => { S.editing = v },
  closeEdit: () => { S.editing = null },
  saveEdit: async () => {
    const price = {}
    for (const input of app.querySelectorAll('.edit input[data-field]')) {
      const x = input.value.trim()
      price[input.dataset.field] = x === '' ? null : Number(x)
    }
    if (price.in === null || Number.isNaN(price.in)) return
    await request('prices.set', { model: S.editing, price })
    S.editing = null
    await load()
  },
  clearEdit: async () => { await request('prices.set', { model: S.editing, price: null }); S.editing = null; await load() },
  priceRefresh: async () => {
    S.priceDiff = { loading: true }
    render()
    try { S.priceDiff = await request('prices.refresh') } catch (e) { S.priceDiff = { rows: [], errors: { all: e.message } } }
    render()
  },
  priceApply: async () => { await request('prices.apply'); S.priceDiff = { applied: true }; await load(); loadPriceStatus() },
  priceDiscard: () => { request('prices.discard'); S.priceDiff = null }
}

app.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-act]')
  if (!el || el.tagName === 'INPUT') return
  const fn = ACTIONS[el.dataset.act]
  if (!fn) return
  await fn(el.dataset.v, el)
  savePrefs()
  render()
})

app.addEventListener('change', async (ev) => {
  const el = ev.target
  if (el.tagName !== 'INPUT' || !el.dataset.act) return
  await ACTIONS[el.dataset.act](el.dataset.v, el)
  render()
})

// ---------------------------------------------------------------- 推送 ----
if (host && host.plugin && host.plugin.on) {
  host.plugin.on('sync.progress', (p) => {
    S.sync.syncing = p.syncing
    S.sync.machines = p.machines
    if (!p.syncing) S.sync.syncedAt = Date.now()
    render()
  })
  host.plugin.on('usage.changed', () => load())
}

loadPrefs()
render()
load()
