// ============================================================================
//  面板控制器：向 worker 要报表，按状态渲染；所有交互走 data-act 委托
//  面板只做展示和筛选，读文件、联网、开终端都在 worker 里
// ============================================================================
import { cleanItem, shareShowOf } from '../shared/goods.js'
import { L, LANGS, langOf, useLang } from '../shared/i18n.js'
import { alertOf, quotaModeOf } from '../shared/quota.js'
import { paint, resetTips, settle, watchTips } from './core/dom.js'
import { choice, measure } from './core/goods.js'
import { comboKeys, period, total } from './core/model.js'
import { createSaver } from './core/save.js'
import { createSlider } from './core/slider.js'
import { shareData } from './share/card.js'
import { saveImage, sendToX } from './share/deliver.js'
import { leftText, nameFont, newShare, nextLine, xLeft } from './share/dialog.js'
import { sliderState } from './views/alerts.js'
import { errorText, ISSUE_URL, issueUrl, openLink, REPO_URL, TABS } from './views/frame.js'
import { goodsPage, mainView, topBar } from './views/main.js'
import { deviceSettings, settingsView } from './views/settings.js'

const host = globalThis.orca
const app = document.getElementById('app')
const PREFS = 'orca-usage-panel.prefs.v1'

const S = {
  // 时间段每次打开都从「今天」开始，不记忆；day 是 'YYYY-MM-DD'，calMonth 是月历正在看的 'YYYY-MM'，year 是年历正在看的年
  view: 'main', tab: 'overview', unit: 'tok', range: 'today', day: null, calOpen: false, calMonth: null, year: null,
  offDev: {}, offSrc: {}, srcOpen: false, kind: 'all', sortBy: 'use', sortDir: -1, more: false,
  sync: { syncing: false, machines: [], syncedAt: null }, refreshError: false, historyError: false,
  quotaMode: 'remaining', modeError: false,
  editing: null, priceDiff: null, priceStatus: null,
  reading: false, about: {}, update: null, linkFailed: '', // reading：插件刚启动，这一轮还没读完
  alerts: { ...alertOf(), news: false }, alertTest: null, alertError: false,
  care: true, share: null, shareName: '', shareShow: shareShowOf(), // share 不为空就是分享弹层开着；shareShow 是记住的两个开关
  goods: null, goodsError: false, goodsFresh: [], goodsForm: null, arrange: false, // 等价物：worker 给的那份，和等价物页自己的状态
  lang: 'auto' // auto 跟随 Orca；worker 存着正本（状态栏也要用），本地记一份免得打开时闪一下
}
let R = null
let syncSeq = 0
let loadSeq = 0
let modeSeq = 0
let modeWrite = null
let slider = null
let focusOn = '' // 画完以后光标放到哪：原来按的那个按钮已经不在了
// 没存上就回到确实存下的那个；滑块自己滑回去
const alertSaver = createSaver((v) => request('alerts.set', v), (saved) => {
  S.alerts = { ...S.alerts, ...saved }
  S.alertError = true
  render()
})
function setAlert(change, wait) {
  S.alerts = { ...S.alerts, ...change }
  S.alertError = false
  alertSaver.push(alertOf(S.alerts.at, S.alerts.last), wait)
}

// 等价物的设置：选哪一样、藏哪些、自己加的。整份存，没存上就回到确实存下的那份
const goodsSaver = createSaver(async (set) => {
  const res = await request('goods.set', { set })
  if (!res.ok) throw new Error('not saved')
  S.goods = { ...S.goods, ready: res.ready, got: res.got, fresh: res.fresh }
  render()
}, (set) => { S.goods = { ...S.goods, set }; S.goodsError = true; render() })
function setGoods(change) {
  if (!S.goods?.set) return
  const shelf = L.goods.shelf
  S.goods = { ...S.goods, set: { ...S.goods.set, [shelf]: { ...choice(S), ...change } } }
  S.goodsError = false
  goodsSaver.push(S.goods.set)
}
const blankItem = () => ({ name: '', price: '', unit: L.goods.unit, art: 'gift' })

async function rawRequest(name, input) {
  if (host && host.plugin && host.plugin.request) return host.plugin.request(name, input || {}, { timeoutMs: 120000 })
  if (globalThis.__PREVIEW__) return globalThis.__PREVIEW__(name, input)
  return Promise.reject(new Error(L.noOrca))
}

// 应答太大时 worker 会拆开（src/worker/rpc.mjs），这里拼回去
async function request(name, input) {
  const res = await rawRequest(name, input)
  if (res && res.__oup_json) return JSON.parse(res.__oup_json)
  if (!res || !res.__oup_rpc_id) return res
  let json = ''
  for (let i = 0; i < res.__oup_rpc_n; i++) json += (await rawRequest('usage.chunk', { id: res.__oup_rpc_id, i })).part
  return JSON.parse(json)
}

function loadPrefs() {
  try { const p = JSON.parse(localStorage.getItem(PREFS) || '{}'); S.kind = p.kind || S.kind; S.sortBy = p.sortBy === 'last' ? 'last' : 'use'; S.sortDir = p.sortDir === 1 ? 1 : -1; S.srcOpen = !!p.srcOpen; if (TABS.includes(p.tab)) S.tab = p.tab; if (LANGS.includes(p.lang)) S.lang = p.lang } catch { /* 隐私模式等 */ }
}
function savePrefs() {
  try { localStorage.setItem(PREFS, JSON.stringify({ kind: S.kind, sortBy: S.sortBy, sortDir: S.sortDir, srcOpen: S.srcOpen, tab: S.tab, lang: S.lang })) } catch { /* 忽略 */ }
}

const orcaLocale = () => (host && host.locale) || navigator.language

function render() {
  const lang = langOf(S.lang, orcaLocale())
  useLang(lang)
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
  resetTips()
  paint(app, !R || !R.days.length ? `<div class="empty pad">${R ? L.nothing : L.loading}</div>` : S.view === 'settings' ? settingsView(R, S) : S.view === 'goods' ? goodsPage(R, S) : mainView(R, S))
  settle(app)
  tendSlider()
  if (focusOn) { const el = app.querySelector?.(focusOn); focusOn = ''; if (el) el.focus() }
}

// 设置页的提醒滑块：新出现就接手，还在就把现在的设置告诉它，不在了就放手
function tendSlider() {
  const box = app.querySelector?.('.alert-live')
  if (slider && slider.box !== box) { slider.destroy(); slider = null }
  if (!box) return
  if (slider) slider.sync(sliderState(R, S))
  else slider = createSlider(box, sliderState(R, S), (used, wait) => {
    const failed = S.alertError
    setAlert({ at: String(used), last: String(used) }, wait)
    if (failed) render() // 收走上次「没存上」那句
  })
}

// 同步过程只更新原有的顶栏或设置里的设备区，正文等完整报表到齐再修补。
function renderSync() {
  const settings = S.view === 'settings'
  const target = app.querySelector?.(settings ? '.devices' : '.stick')
  if (R && target) paint(target, settings ? deviceSettings(R, S) : topBar(R, S))
  else render()
}

async function load() {
  const seq = syncSeq, id = ++loadSeq, mode = modeSeq, alertVersion = alertSaver.pending ? -1 : alertSaver.version, goodsVersion = goodsSaver.pending ? -1 : goodsSaver.version
  const pendingMode = modeWrite
  try {
    const res = await request('usage.get', { locale: orcaLocale() })
    if (id !== loadSeq) return
    if (R && !res.report?.days?.length) { S.refreshError = true; renderSync(); return }
    S.refreshError = false
    if (!pendingMode && mode === modeSeq) S.quotaMode = quotaModeOf(res.quotaMode)
    R = res.report || R // 刚启动时存着的数据还没读出来，是空的
    S.reading = res.fresh === false
    S.about = res.about || {}
    S.update = res.update || null
    S.unit = res.unit || S.unit
    S.lang = res.lang || S.lang
    S.care = res.care !== false
    if (res.alerts) {
      const { news, at, last } = res.alerts
      S.alerts = { ...S.alerts, news }
      if (alertVersion === alertSaver.version && !alertSaver.pending) { const saved = alertOf(at, last); Object.assign(S.alerts, saved); alertSaver.confirm(saved) }
    }
    S.historyError = !!res.historyError
    if (res.goods && goodsVersion === goodsSaver.version && !goodsSaver.pending) { S.goods = res.goods; goodsSaver.confirm(res.goods.set) }
    if (!S.share) { S.shareName = res.shareName || ''; S.shareShow = shareShowOf(res.shareShow) }
    // 往返期间若已有更新的同步进度或手动刷新，别用旧快照把 syncing 覆写回去
    if (seq === syncSeq) {
      S.sync.syncing = res.syncing
      S.sync.syncedAt = res.syncedAt
    }
    if (R && !S.sync.machines.length) S.sync.machines = R.machines
  } catch (e) {
    if (id !== loadSeq) return
    if (R) { S.refreshError = true; renderSync(); return }
    paint(app, `<div class="empty pad">${L.loadFailed(errorText(String(e.message || e)))}</div>`)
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
  quotaMode: (v) => {
    S.quotaMode = quotaModeOf(v)
    S.modeError = false
    const id = ++modeSeq
    // 连点时按点击顺序写入，异步返回的旧偏好不覆盖当前选择。
    modeWrite = Promise.resolve(modeWrite).then(() => request('quotaMode.set', { mode: v }))
      .catch(() => { if (id === modeSeq) { S.modeError = true; render() } })
      .finally(() => { if (id === modeSeq) modeWrite = null })
  },
  care: (v) => { S.care = v === 'on'; request('care.set', { on: S.care }) },
  alertOn: (v) => setAlert({ at: v === 'off' ? 'off' : S.alerts.last }),
  alertTry: async () => {
    alertSaver.flush()
    S.alertTest = { busy: true }
    render()
    S.alertTest = await request('alerts.test').catch(() => ({ ok: false }))
  },
  newsOk: () => { S.alerts = { ...S.alerts, news: false }; request('news.seen') },
  newsSettings: () => { ACTIONS.newsOk(); ACTIONS.view('settings') },
  tab: (v) => { S.tab = v; window.scrollTo(0, 0) },
  range: (v) => { S.range = v; S.day = null; S.more = false; S.calOpen = false },
  // 选某一天：月历、年历、趋势的柱子都走这里；点今天，或者再点一下已经选中的那天，就回到今天
  day: (v) => {
    if (v === R.today || (S.range === 'day' && S.day === v)) return ACTIONS.range('today')
    Object.assign(S, { range: 'day', day: v, calMonth: v.slice(0, 7), more: false, calOpen: false })
  },
  clearDay: () => ACTIONS.range('today'),
  year: (v) => { S.year = Number(v) },
  cal: () => { S.calOpen = !S.calOpen; if (!S.calMonth && R) S.calMonth = (S.day || R.days[R.days.length - 1]).slice(0, 7) },
  calMonth: (v) => {
    const [y, m] = S.calMonth.split('-').map(Number)
    const d = new Date(y, m - 1 + Number(v), 1)
    S.calMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
  },
  kind: (v) => { S.kind = v; S.more = false },
  // 点当前这项反向；换一项从倒序开始（最多 / 最新在前）
  sort: (v) => { S.sortDir = S.sortBy === v ? -S.sortDir : -1; S.sortBy = v },
  dev: (v) => { S.offDev = { ...S.offDev, [v]: !S.offDev[v] } },
  src: (v) => { S.offSrc = { ...S.offSrc, [v]: !S.offSrc[v] } },
  backAll: () => { S.offDev = {}; S.offSrc = {} },
  srcOpen: () => { S.srcOpen = !S.srcOpen },
  more: () => { S.more = !S.more },
  view: (v) => { S.view = v; S.editing = null; S.alertTest = null; S.alertError = false; if (v === 'settings') loadPriceStatus(); window.scrollTo(0, 0) },
  // ---- 等价物 ----
  goodsOpen: () => { S.goodsFresh = S.goods?.fresh?.[L.goods.shelf] || []; ACTIONS.goodsSeen(); ACTIONS.view('goods') },
  goodsSeen: () => {
    if (!S.goods || (!S.goods.intro && !Object.values(S.goods.fresh || {}).some((x) => x.length))) return
    S.goods = { ...S.goods, intro: false, fresh: {} }
    request('goods.seen').catch(() => {}) // 没记下的话，下次打开再说一遍，不要紧
  },
  goodsBack: () => { Object.assign(S, { arrange: false, goodsForm: null, goodsFresh: [], goodsError: false }); ACTIONS.view('main') },
  // 点一样就固定，再点一下回到自动
  goodsPick: (v) => setGoods({ pin: choice(S).pin === v ? null : v }),
  goodsMode: (v) => {
    const P = period(R, S)
    setGoods({ pin: v === 'auto' ? null : choice(S).pin || measure(total(R, comboKeys(R, S), P.from, P.to, 'usd'), S).key })
  },
  goodsArrange: () => { S.arrange = !S.arrange; S.goodsForm = null },
  goodsHide: (v) => {
    const { hide: { [v]: was, ...rest }, pin } = choice(S)
    setGoods({ hide: was ? rest : { ...rest, [v]: true }, pin: pin === v ? null : pin })
  },
  goodsAdd: () => { S.goodsForm = blankItem(); focusOn = '#good-name' },
  goodsEdit: (v) => { S.goodsForm = { ...choice(S).own.find((x) => x.id === v) }; focusOn = '#good-name' },
  goodsIcon: (v) => { S.goodsForm = { ...S.goodsForm, art: v } },
  goodsCancel: () => { S.goodsForm = null },
  goodsSave: () => {
    const { item, bad } = cleanItem(S.goodsForm)
    if (bad.length) { S.goodsForm = { ...S.goodsForm, tried: true }; focusOn = `#good-${bad[0]}`; return }
    const own = choice(S).own
    if (item.id) setGoods({ own: own.map((x) => (x.id === item.id ? item : x)) })
    else setGoods({ own: [...own, { ...item, id: `own-${Date.now().toString(36)}` }] })
    S.goodsForm = null
  },
  goodsRemove: () => {
    const { id } = S.goodsForm, { own, pin } = choice(S)
    setGoods({ own: own.filter((x) => x.id !== id), pin: pin === id ? null : pin })
    S.goodsForm = null
  },
  // ---- 分享 ----
  share: () => { S.share = newShare(S) },
  shareClose: () => { S.share = null },
  shareVeil: (v, el, ev) => { if (ev.target === el) S.share = null }, // 点到弹层外面
  shareKind: (v) => { S.share = newShare(S, v) },
  shareCost: () => showOnCard({ cost: !S.share.cost }),
  shareGoods: () => showOnCard({ goods: !S.share.goods }),
  shareLikeOpen: () => { S.share = { ...S.share, likeOpen: !S.share.likeOpen } },
  shareLike: (v) => { S.share = { ...S.share, like: v || undefined, likeOpen: false, text: null, sent: null }; focusOn = '[data-act=shareLikeOpen]' },
  shareLine: () => { S.share = nextLine(R, shareData(R, comboKeys(R, S), period(R, S), S.share.kind, S), S.share) },
  shareX: () => deliver(sendToX),
  shareSave: () => deliver(saveImage),
  refresh: () => {
    if (S.sync.syncing) return
    const seq = ++syncSeq
    S.sync.syncing = true
    S.refreshError = false
    request('usage.refresh').catch(() => {
      if (seq !== syncSeq) return
      S.sync.syncing = false
      S.refreshError = true
      renderSync()
    })
  },
  // 打不开时写出来的是 shown：反馈的地址不带预填的那一长串
  github: () => visit(REPO_URL),
  update: () => visit(S.update.url),
  feedback: () => visit(issueUrl(S.about), ISSUE_URL),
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

// 图上放什么，记住，下次打开还是这样
function showOnCard(change) {
  S.share = { ...S.share, ...change, text: null, sent: null }
  S.shareShow = { cost: S.share.cost, goods: S.share.goods }
  request('shareShow.set', S.shareShow).catch(() => {})
}

async function visit(url, shown = url) { S.linkFailed = (await openLink(host, url)) ? '' : shown }

async function deliver(send) {
  const mine = (S.share = { ...S.share, busy: true, sent: null })
  render()
  const sent = await send({ R, S, keys: comboKeys(R, S), P: period(R, S), host, request })
  if (S.share && S.share.kind === mine.kind) S.share = { ...S.share, busy: false, sent }
}

// 边打字边记，不重画；名字停下来才存
let nameTimer = null
const INPUTS = {
  shareName: (v, el) => { S.shareName = v; el.style.fontSize = nameFont(v); clearTimeout(nameTimer); nameTimer = setTimeout(() => request('shareName.set', { name: v }), 400) },
  goodsField: (v, el) => { S.goodsForm = { ...S.goodsForm, [el.dataset.field]: v }; render() },
  shareText: (v) => {
    S.share.text = v
    const left = document.getElementById('xleft')
    left.textContent = leftText(v)
    left.classList.toggle('warn', xLeft(v) < 0)
    app.querySelector('[data-act=shareX]').disabled = xLeft(v) < 0
  }
}
app.addEventListener('input', (ev) => { const fn = INPUTS[ev.target.dataset.input]; if (fn) fn(ev.target.value, ev.target) })
app.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && (S.share || S.goodsForm)) { if (S.share) S.share = null; else S.goodsForm = null; render() }
  if (ev.key === 'Enter' && !ev.isComposing && ev.target.dataset?.input === 'goodsField') { ACTIONS.goodsSave(); render() } // 输入法选字的回车不算
})

app.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-act]')
  if (!el || el.tagName === 'INPUT') return
  const fn = ACTIONS[el.dataset.act]
  if (!fn) return
  await fn(el.dataset.v, el, ev)
  if (el.dataset.act === 'refresh') return renderSync()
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
    syncSeq++
    S.sync.syncing = p.syncing
    S.sync.machines = p.machines
    if (!p.syncing) S.sync.syncedAt = Date.now()
    if (!R) load()
    else renderSync()
  })
  host.plugin.on('usage.changed', () => load())
}

addEventListener('pagehide', () => alertSaver.flush()) // 方向键刚调完就关面板，也存上
loadPrefs()
watchTips(app)
render()
load()
