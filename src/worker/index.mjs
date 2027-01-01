// ============================================================================
//  Worker 组合根：唯一同时认识 Orca 和采集/报表的文件
//
//    发现设备 → 本机直接采集 / 远程经 Orca 终端采集 → 按天的数字并进历史，摘要存一份（连不上时用上次的）
//      → 按价格表算费用 → 面板请求时给数据集，状态栏显示今天的量 → 额度快用完时发通知
//
//  触发：启动时一次、之后每 15 分钟一次、面板点刷新、本机 agent 跑完一轮（只刷本机）
//
//  写盘：从原始记录能重新算出来的（采集缓存、machines、sessions.*、history.*）每次同步只更新内存，
//  15 分钟写一次，停用和退出时补写；设置、额度的往期、提醒、勋章这些算不出来的，变了马上写
//
//  远程设备默认关闭：用户在设置里逐台勾选之前，不会在那台机器上开终端、写文件或运行任何东西
// ============================================================================
import { readFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { cleanGoods, shareShowOf } from '../shared/goods.js'
import { LANGS, WORDS, langOf } from '../shared/i18n.js'
import { isRatio, quotaModeOf } from '../shared/quota.js'
import { collect, flushCache } from '../collect/main.mjs'
import { cliRun } from '../collect/orca-cli.mjs'
import { createAlerts } from './alerts.mjs'
import { createBadges, ledger, sumOf } from './badges.mjs'
import { readingsOf } from './limits.mjs'
import { cliTransport, collectRemote, firstWorktree } from './channel.mjs'
import { createClipboard } from './clipboard.mjs'
import { createHistory } from './history.mjs'
import { discoverMachines, localMachine } from './machines.mjs'
import { createOpener } from './open-panel.mjs'
import { createPriceBook } from './prices.mjs'
import { mergeQuota } from './quota-history.mjs'
import { buildReport, dayKey, providerName } from './report.mjs'
import { createPacker } from './rpc.mjs'
import { storage } from './storage.mjs'
import { foldTwins } from './twins.mjs'
import { createUpdates, latestTag } from './updates.mjs'

const SYNC_MS = 15 * 60 * 1000
const AGENT_SETTLE_MS = 5000
const AGENT_COOLDOWN_MS = 60 * 1000
const STATUS_ID = 'today'
const NEWS = 'alerts' // 更新后第一次打开要说的新功能；看过就记下这个名字
const NAME_MAX = 24
const TIMES = ['syncedAt', 'generatedAt', 'at'] // machines 里每次同步都变的时间：只有它们变了不写盘

let worker = null

export default function activate(orca) {
  worker = start(orca)
}

// 默认依赖：本机直接采集；远程环境经 Orca CLI 开终端。测试时换成假的
const DEFAULTS = {
  discover: () => discoverMachines(),
  orcaVersion: async () => (await cliRun(['status'])).runtime.appVersion,
  latestTag: () => latestTag(),
  collectLocal: (tz, opt) => collect({ tz, ...opt }), // opt.later：缓存先放内存，由 writeDown 写
  async collectEnv(envId, tz, platform) {
    const wt = await firstWorktree(envId)
    if (!wt) { const e = new Error('no-workspace'); e.code = 'no-workspace'; throw e }
    return collectRemote(cliTransport(envId, wt, { platform }), { tz, platform })
  }
}

export async function deactivate() {
  await (worker && worker.stop())
  worker = null
}

export function start(orca, deps = DEFAULTS) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const store = storage(orca)
  const prices = createPriceBook(store, { log: (m) => orca.log(m) })
  const history = createHistory(store)
  const updates = createUpdates(store, { current: ABOUT.plugin, latest: deps.latestTag, now: deps.now, log: (m) => orca.log(m) })
  const now = deps.now || Date.now
  const badges = createBadges(store)
  const alerts = createAlerts(store, { now, log: (m) => orca.log(m), show: (note) => orca.host.call('notifications.show', note) })
  const state = { agentAt: 0, lastLocalAt: 0, agentDueAt: 0, machines: [], syncing: false, syncedAt: null, timer: null, agentTimer: null, stopped: false, queued: new Set(), goods: null, historyError: false, ready: false, fresh: false, orcaVersion: '', savedSessions: new Map(), savedMachines: '', unsaved: new Set(), wroteAt: null } // ready：存着的数据读出来了；fresh：这次启动后各设备都读过一轮（成不成都算）；unsaved：读到了新摘要、还没写盘的设备；wroteAt：上次写盘的时间

  // ---------------------------------------------------------------- 会话与归档 ----
  async function hydrateSessions(m) {
    if (!m.summary) return
    const saved = await store.get(sessionsKey(m.id))
    if (Array.isArray(saved)) {
      m.summary = { ...m.summary, sessions: saved }
      state.savedSessions.set(m.id, JSON.stringify(saved))
    }
  }

  async function keepSessions(m) {
    const list = m.summary.sessions || []
    const raw = JSON.stringify(list)
    if (state.savedSessions.get(m.id) === raw) return true
    try {
      await store.set(sessionsKey(m.id), list)
      state.savedSessions.set(m.id, raw)
      return true
    } catch (e) {
      orca.log(`Couldn't save sessions of ${m.name || m.id}: ${e.message}`)
      return false
    }
  }

  // ---------------------------------------------------------------- 同步 ----
  async function loadMachines() {
    const saved = (await store.get('machines')) || {}
    await history.load().catch(() => {})
    let found
    try { found = await deps.discover() } catch (e) {
      // 问不到 Orca 的环境列表：沿用已知的设备，别把它们存下的数据丢掉
      orca.log(`Couldn't list Orca environments: ${e.message}`)
      found = state.machines.length ? state.machines.filter((m) => !m.archived) : remembered(saved).filter((m) => !m.archived)
    }
    const old = new Map(state.machines.map((m) => [m.id, m]))
    const next = []
    const seen = new Set()
    for (const m of found) {
      const prev = old.get(m.id)
      const entry = { ...(saved[m.id] || {}), ...(prev || {}), ...m, status: (prev || {}).status || 'idle' }
      if (!prev && entry.summary) await hydrateSessions(entry)
      next.push(entry)
      seen.add(m.id)
    }
    for (const id of history.machineIds()) {
      if (id === 'local' || seen.has(id)) continue
      const prev = old.get(id)
      const entry = archivedMachine(id, prev || saved[id])
      if (!prev) await hydrateSessions(entry)
      next.push(entry)
      seen.add(id)
    }
    state.machines = next
  }

  // 不计入的设备 { 'm:<id>' | 'p:<id>': true }。
  // 远程设备反过来记：只有 remotes 里明确开启过的才计入，旧版本留下的、新配对的一律是关；
  // 已移除设备的只读历史默认不计入，避免重配对重复统计，用户在设置里通过 archivedOn 手动开启
  async function excludedNow() {
    const excluded = { ...((await store.get('excluded')) || {}) }
    const remotes = (await store.get('remotes')) || {}
    const archivedOn = (await store.get('archivedOn')) || {}
    for (const m of state.machines) {
      if (m.kind === 'local') continue
      if (m.kind === 'archived') {
        if (archivedOn[m.id]) delete excluded[`m:${m.id}`]
        else excluded[`m:${m.id}`] = true
        continue
      }
      if (remotes[m.id]) delete excluded[`m:${m.id}`]
      else excluded[`m:${m.id}`] = true
    }
    return excluded
  }

  // ---------------------------------------------------------------- 写盘 ----
  // 额度的往期重算不出来，每次同步都存（没变化时 store 不会真写）
  async function keepQuota() {
    let quota = (await store.get('quota')) || {}
    for (const m of state.machines) if (m.summary && !m.archived) quota = mergeQuota(quota, m.id, m.summary.quota)
    await store.set('quota', quota)
  }

  // 新读到的并进内存里的历史。返回 true：有还没写盘的用量，原始记录已经没了，得马上写
  const absorb = () => state.machines.filter((m) => state.unsaved.has(m.id)).map((m) => history.merge(m.id, m.summary)).some(Boolean)

  // 离上次写满 15 分钟（时钟往回拨过也算到了）；启动后第一次一定写，新用户马上关掉也不会全丢
  const due = () => state.wroteAt === null || Math.abs(now() - state.wroteAt) >= SYNC_MS

  // 缓存先写：它不经过 Orca，Orca 已经断开时也写得下去。两处谁先谁后都不会漏，历史每次都从完整的记录合并。
  // 一个接一个，停用时撞上正在写的就排在它后面
  let writing = Promise.resolve()
  const writeDown = (opt) => (writing = writing.catch(() => {}).then(() => { state.wroteAt = now(); flushCache(); return persist(opt) }))

  // 按天的数字进历史（合并，只增不减），会话明细单独存 sessions.<id>，machines 里只留最近一次的摘要。
  // 只有同步时间变了不值得写一遍，等停用时（all）再补
  async function persist({ all = false } = {}) {
    const saved = {}, done = []
    for (const m of state.machines) {
      const meta = { name: m.name, ...(m.archived ? { archived: true } : {}), ...(m.platform ? { platform: m.platform } : {}), ...(m.wsl ? { wsl: true } : {}), ...(m.server ? { server: m.server } : {}) }
      if (!m.summary) { saved[m.id] = meta; continue } // 没读到过的也记个名字：下次启动时设备的顺序和颜色不变
      if (m.archived && !state.unsaved.has(m.id)) { saved[m.id] = { ...meta, syncedAt: m.syncedAt || null }; continue }
      const read = m.summary
      const kept = await keepHistory(m)
      const keptSessions = await keepSessions(m)
      if (kept && keptSessions && m.summary === read) done.push(m.id) // 写的途中又读到新的，留给下一次
      if (m.archived) { saved[m.id] = { ...meta, syncedAt: m.syncedAt || null }; continue }
      const summary = stripRoots({
        ...read,
        ...(kept ? { cells: [], projects: [] } : {}),
        ...(keptSessions ? { sessions: [] } : {})
      })
      saved[m.id] = { summary, syncedAt: m.syncedAt, ...meta }
    }
    const shape = JSON.stringify(saved, (k, v) => (TIMES.includes(k) ? undefined : v))
    if (!all && shape === state.savedMachines) return
    await store.set('machines', saved)
    state.savedMachines = shape
    for (const id of done) state.unsaved.delete(id)
  }

  async function keepHistory(m) {
    try { await history.save(m.id, m.summary); state.historyError = false; return true } catch (e) {
      state.historyError = true
      orca.log(`Couldn't save the history of ${m.name || m.id}: ${e.message}`)
      return false
    }
  }

  // 启动时先把存着的设备和历史摆出来，不等 Orca 的环境列表。旧版本的数字还在摘要里：第一次同步会换掉摘要，所以先搬进历史
  async function restore() {
    const saved = (await store.get('machines')) || {}
    state.machines = remembered(saved).map((m) => (m.archived ? archivedMachine(m.id, saved[m.id]) : { ...saved[m.id], ...m, status: 'idle' }))
    await Promise.all(state.machines.map(hydrateSessions))
    await adoptOld()
    const seen = new Set(state.machines.map((m) => m.id))
    for (const id of history.machineIds()) {
      if (id === 'local' || seen.has(id)) continue
      const entry = archivedMachine(id, saved[id])
      await hydrateSessions(entry)
      state.machines.push(entry)
      seen.add(id)
    }
    // 新装的不用说「更新时多要的权限」，只有从旧版上来的才说
    if (!(await store.get('news')) && !Object.keys(saved).length) { await store.set('news', NEWS); await badges.seen().catch((e) => orca.log(`Badges unavailable: ${e.message}`)) }
  }

  async function adoptOld() {
    await history.load().catch((e) => orca.log(`History unavailable: ${e.message}`))
    if (state.machines.some((m) => m.summary && m.summary.cells.length)) { await persist(); await keepQuota() }
  }

  // 每台设备：历史 ∪ 这次读到的；同一台机器的两个编号只算一遍
  const withRows = async () => foldTwins(state.machines.map((m) => (m.summary ? { ...m, rows: history.rows(m.id, m.summary) } : m)), await excludedNow())

  async function syncOne(m, { skipQuota = false } = {}) {
    m.status = 'syncing'
    progress()
    try {
      const prevQuota = m.summary && m.summary.quota
      const next = m.kind === 'local' ? await deps.collectLocal(tz, { skipQuota, later: true }) : await deps.collectEnv(m.envId, tz, m.platform)
      if (prevQuota && Array.isArray(prevQuota.items) && prevQuota.items.length) {
        if (!next.quota) next.quota = prevQuota
        else if (next.quota.error && (!next.quota.items || !next.quota.items.length)) {
          orca.log(`${m.name || m.id}: keeping previous quota after ${next.quota.error}`)
          next.quota = prevQuota
        }
      }
      m.summary = next
      state.unsaved.add(m.id)
      m.syncedAt = Date.now()
      m.status = 'ok'
      m.error = null
    } catch (e) {
      m.status = e.code === 'no-workspace' ? 'no-workspace' : 'error'
      m.error = e.message
      orca.log(`${m.name || m.id}: sync failed: ${e.message}`)
    }
    progress()
  }

  async function sync({ only, skipQuota = false } = {}) {
    if (state.syncing) { if (only) state.queued.add(only); return false }
    state.syncing = true
    let changed = false
    try {
      if (!only) await loadMachines()
      const excluded = await excludedNow()
      const targets = state.machines.filter((m) => m.kind !== 'archived' && (!only || m.id === only) && !excluded[`m:${m.id}`])
      const locals = targets.filter((m) => m.kind === 'local')
      const remotes = targets.filter((m) => m.kind !== 'local')
      const runRemotes = async () => {
        const q = [...remotes]
        const workers = Array.from({ length: Math.min(3, q.length) }, async () => {
          while (q.length && !state.stopped) await syncOne(q.shift(), { skipQuota })
        })
        await Promise.all(workers)
      }
      await Promise.all([...locals.map((m) => syncOne(m, { skipQuota })), runRemotes()])
      if (locals.length) state.lastLocalAt = now()
      state.syncedAt = Date.now()
      await keepQuota()
      const added = only && remotes.length // 刚开启的远程设备：第一次读到的先存下来
      const retry = !only && state.historyError // 上次历史没存上：手动刷新就再试
      if (absorb() || due() || added || retry) await writeDown()
      if (!only) firstRound()
      await autoPrices()
      await judgeBadges()
      await statusBar()
      changed = true
    } catch (e) {
      orca.log(`Sync failed: ${e.message}`)
      if (!only) firstRound()
    } finally {
      state.syncing = false
      progress()
      try { if (changed) orca.panels.post('usage.changed', { at: state.syncedAt }) } catch { /* 没有打开的面板 */ }
    }
    if (changed) alertRound() // 不等它：通知慢或发不出去，都不影响面板和下一次同步
    // 同步途中新开启的设备，接着读
    const [next] = state.queued
    if (next && !state.stopped) { state.queued.delete(next); await sync({ only: next }) }
    return true
  }

  // ---------------------------------------------------------------- 额度 ----
  // 最近一次在用是什么时候：本机看 agent 事件，各设备看会话记录
  const lastUse = () => Math.max(state.agentAt, ...state.machines.flatMap((m) => ((m.summary && m.summary.sessions) || []).map((s) => s.last || 0)))
  const limits = async () => ({ readings: readingsOf(state.machines, await excludedNow(), now()), W: WORDS[await lang()], nameOf: providerName, lastUse: lastUse(), mode: quotaModeOf(await store.get('quotaMode')) })

  async function alertRound() {
    try { await alerts.run(await limits()) } catch (e) { orca.log(`Limit alerts failed: ${e.message}`) }
  }

  // 第一轮读完就告诉面板，不等价格表；读失败也算读完，面板才不会一直停在「正在读取」
  function firstRound() {
    if (state.fresh) return
    state.fresh = true
    try { orca.panels.post('usage.changed', { at: Date.now() }) } catch { /* 没有打开的面板 */ }
  }

  function progress() {
    try {
      orca.panels.post('sync.progress', { syncing: state.syncing, machines: state.machines.map(({ id, name, kind, status, error, syncedAt }) => ({ id, name, kind, status, error, syncedAt })) })
    } catch { /* 没有打开的面板 */ }
  }

  async function autoPrices() {
    try { if (await prices.autoRefresh(await modelsInUse())) orca.log('Prices updated') } catch (e) { orca.log(`Price update failed: ${e.message}`) }
  }

  async function modelsInUse() {
    const set = new Set()
    for (const m of await withRows()) if (m.rows) for (const c of m.rows.cells) set.add(c[3])
    return [...set]
  }

  // ---------------------------------------------------------------- 等价物 ----
  // 用户的选择和自己加的东西。读不出来就抛出去，不拿空的盖掉
  async function goodsNow() {
    if (state.goods) return state.goods
    const saved = await store.get('goods')
    if (!saved && (await store.keys()).includes('goods')) throw new Error('goods unreadable')
    const clean = cleanGoods(saved)
    if (saved && JSON.stringify(saved) !== JSON.stringify(clean)) await store.set('goods', clean) // 已经不用的字段、下架的商品，顺手清掉
    return (state.goods ||= clean)
  }

  // 各设备都读过一轮、历史每个月都读得出来，才评判谁拿到了；少算一份会把日期记错
  async function judgeBadges() {
    if (!state.fresh || !history.whole) return
    try {
      const [price, excluded, sets] = [await prices.resolver(), await excludedNow(), await goodsNow()]
      const machines = (await withRows()).filter((m) => !excluded[`m:${m.id}`])
      await badges.judge({ days: ledger(machines, price, excluded), machines, sets, today: dayKey(now(), tz) })
    } catch (e) { orca.log(`Couldn't work out badges: ${e.message}`) }
  }

  // 面板要的：设置、勋章、累计。存储读不出来时没有这一块，面板按自动显示、不让改
  async function goodsView(machines) {
    try {
      const set = await goodsNow()
      await badges.load()
      const days = ledger(machines, await prices.resolver(), await excludedNow())
      return { set, ...badges.view(), sum: sumOf(days), from: days[0]?.[0] || '' }
    } catch (e) { orca.log(`Equivalents unavailable: ${e.message}`); return null }
  }

  // ---------------------------------------------------------------- 报表 ----
  async function report(machines) {
    return buildReport({ machines: machines || (await withRows()), price: await prices.resolver(), tz, excluded: await excludedNow(), quotaPast: (await store.get('quota')) || {} })
  }

  // 界面语言：worker 自己问不到 Orca 的语言，由面板打开时报上来；还没打开过就先用系统的
  const lang = async () => langOf(await store.get('lang'), (await store.get('locale')) || Intl.DateTimeFormat().resolvedOptions().locale)

  async function statusBar() {
    try {
      const W = WORDS[await lang()]
      const r = await report()
      const unit = (await store.get('unit')) || 'tok'
      const last = r.days.length - 1
      const on = new Set(r.machines.filter((m) => m.included).map((m) => m.id))
      let tok = 0, usd = 0
      for (const [k, c] of Object.entries(r.combos)) if (on.has(k.split('|')[0])) { tok += c.tok[last]; usd += c.usd[last] }
      if (!tok && !state.fresh) return // 还没读完，别先报一个 0
      await orca.host.call('statusBar.update', {
        id: STATUS_ID,
        text: W.barToday(unit === 'usd' ? `≈$${Math.round(usd)}` : short(tok)),
        tooltip: W.barTip(short(tok), `$${usd.toFixed(2)}`) // 只说今天的总数；分设备都在面板里
      })
    } catch (e) {
      orca.log(`Status bar update failed: ${e.message}`)
    }
  }

  // ---------------------------------------------------------------- 面板 ----
  const { pack, chunk } = createPacker()
  orca.panels.handle('usage.chunk', async (input) => chunk(input))
  orca.panels.handle('usage.get', async (input) => {
    const { locale } = input || {} // 命令行调用时是 null
    if (typeof locale === 'string' && locale !== (await store.get('locale'))) { await store.set('locale', locale); statusBar() }
    const machines = await withRows()
    return pack({
      report: state.ready ? await report(machines) : null, goods: state.ready ? await goodsView(machines) : null, shareShow: shareShowOf(await store.get('shareShow')), fresh: state.fresh, about: { ...ABOUT, orca: state.orcaVersion }, update: await updates.found(), syncing: state.syncing, syncedAt: state.syncedAt, historyError: state.historyError,
      quotaMode: quotaModeOf(await store.get('quotaMode')), unit: (await store.get('unit')) || 'tok', lang: (await store.get('lang')) || 'auto', care: (await store.get('care')) !== false,
      alerts: { ...await alerts.setting(), news: state.ready && (await store.get('news')) !== NEWS }, shareName: (await store.get('shareName')) ?? userName()
    })
  })
  orca.panels.handle('lang.set', async ({ lang }) => { await store.set('lang', LANGS.includes(lang) ? lang : 'auto'); statusBar(); orca.panels.post('usage.changed', { at: Date.now() }); return { ok: true } })
  orca.panels.handle('quotaMode.set', async ({ mode }) => { await store.set('quotaMode', quotaModeOf(mode)); return { ok: true } })
  orca.panels.handle('care.set', async ({ on }) => { await store.set('care', on !== false); return { ok: true } })
  orca.panels.handle('alerts.set', async ({ at, last }) => {
    if (at !== 'off' && !isRatio(at)) return { ok: false }
    await alerts.set({ at, last }, await limits())
    return { ok: true }
  })
  orca.panels.handle('alerts.test', async () => {
    try { const r = await alerts.test(WORDS[await lang()], quotaModeOf(await store.get('quotaMode'))); return { ok: !(r && r.delivered === false) } } catch (e) { orca.log(`Couldn't show a notification: ${e.message}`); return { ok: false } }
  })
  orca.panels.handle('news.seen', async () => { await store.set('news', NEWS); return { ok: true } })
  orca.panels.handle('goods.set', async ({ set }) => {
    await goodsNow()
    const next = cleanGoods(set)
    await store.set('goods', next)
    state.goods = next
    await judgeBadges() // 刚加的那件，按已有的累计可能已经够了
    return { ok: true, set: next, ...badges.view() }
  })
  orca.panels.handle('goods.seen', async () => { await badges.seen(); return { ok: true } })
  orca.panels.handle('shareShow.set', async (show) => { await store.set('shareShow', shareShowOf(show)); return { ok: true } })
  // 分享图上的名字：没改过就是电脑的用户名；清空也是一种选择，存空字符串
  orca.panels.handle('shareName.set', async ({ name }) => { await store.set('shareName', String(name ?? '').slice(0, NAME_MAX)); return { ok: true } })
  orca.panels.handle('clipboard.image', deps.clipboard || createClipboard())
  orca.panels.handle('usage.refresh', async () => {
    if (state.syncing) { progress(); return { started: false } }
    sync()
    return { started: true }
  })
  orca.panels.handle('unit.set', async ({ unit }) => { await store.set('unit', unit === 'usd' ? 'usd' : 'tok'); statusBar(); return { ok: true } })
  orca.panels.handle('filter.set', async ({ key, included }) => {
    const mid = key.startsWith('m:') ? key.slice(2) : null
    const arch = Boolean(mid && state.machines.some((m) => m.id === mid && m.archived))
    const remote = !arch && key.startsWith('m:env:')
    const name = arch ? 'archivedOn' : remote ? 'remotes' : 'excluded'
    const id = arch || remote ? key.slice(2) : key
    const set = (await store.get(name)) || {}
    if (included === (arch || remote)) set[id] = true
    else delete set[id]
    await store.set(name, set)
    // 刚开启的远程设备马上读一次，不等下一轮；已移除设备仅含历史，不触发同步
    if (remote && included) sync({ only: id })
    statusBar()
    return { ok: true }
  })
  orca.panels.handle('machine.forget', async ({ id }) => {
    const m = state.machines.find((x) => x.id === id && x.archived)
    if (!m) return { ok: false }
    await history.forget(id)
    if (typeof store.delete === 'function') await store.delete(sessionsKey(id))
    state.savedSessions.delete(id)
    state.unsaved.delete(id)
    state.machines = state.machines.filter((x) => x.id !== id)
    for (const name of ['remotes', 'archivedOn', 'excluded', 'quota']) {
      const obj = (await store.get(name)) || {}
      const k = name === 'excluded' ? `m:${id}` : id
      if (k in obj) { delete obj[k]; await store.set(name, obj) }
    }
    await writeDown()
    await statusBar()
    try { orca.panels.post('usage.changed', { at: Date.now() }) } catch { /* 没有打开的面板 */ }
    return { ok: true }
  })
  orca.panels.handle('prices.status', async () => pack({ ...(await prices.status()), rows: (await report()).prices }))
  orca.panels.handle('prices.refresh', async () => prices.refresh(await modelsInUse()))
  orca.panels.handle('prices.apply', async () => { await prices.apply(); statusBar(); orca.panels.post('usage.changed', { at: Date.now() }); return { ok: true } })
  orca.panels.handle('prices.discard', async () => { prices.discard(); return { ok: true } })
  orca.panels.handle('prices.set', async ({ model, price }) => { await prices.setManual(model, price || null); statusBar(); orca.panels.post('usage.changed', { at: Date.now() }); return { ok: true } })

  orca.commands.register('openPanel', deps.openPanel || createOpener({ log: (m) => orca.log(m) }))

  // ---------------------------------------------------------------- 事件 ----
  try {
    orca.events.on('agent.status.changed', (e) => {
      const t = now()
      state.agentAt = t
      if (state.stopped || !(e && (e.state === 'done' || (e.mainAgent && e.mainAgent.state === 'done')))) return
      const settleMs = deps.agentSettleMs ?? AGENT_SETTLE_MS
      const cooldownMs = deps.agentCooldownMs ?? AGENT_COOLDOWN_MS
      const coolUntil = state.lastLocalAt ? state.lastLocalAt + cooldownMs : 0
      if (state.agentTimer && state.agentDueAt <= coolUntil) return // 已排在冷却结束时，不再往后推，避免持续事件饿死
      const due = Math.max(t + settleMs, coolUntil)
      clearTimeout(state.agentTimer)
      state.agentDueAt = due
      state.agentTimer = setTimeout(() => {
        state.agentTimer = null
        state.agentDueAt = 0
        sync({ only: 'local', skipQuota: true })
      }, Math.max(0, due - t))
    })
  } catch (e) { orca.log(`Agent events unavailable: ${e.message}`) }

  // 到没到 6 小时由 updates 自己看；跟着同步的节拍问，电脑睡醒后也会很快补上
  async function checkUpdate() {
    if (!deps.latestTag) return
    try { if (await updates.check()) orca.panels.post('usage.changed', { at: Date.now() }) } catch (e) { orca.log(`Update check failed: ${e.message}`) }
  }

  const tick = async () => {
    checkUpdate() // 不等它：查得慢或查不到都不影响用量
    await sync()
    if (!state.stopped) state.timer = setTimeout(tick, SYNC_MS)
  }
  ;(async () => {
    await restore().catch((e) => orca.log(`Couldn't read saved data: ${e.message}`))
    state.ready = true
    progress() // 面板收到就来取存着的数据
    await statusBar()
    tick()
    if (deps.orcaVersion) state.orcaVersion = await deps.orcaVersion().then((v) => String(v || ''), () => '')
  })()

  return {
    async stop() {
      state.stopped = true
      clearTimeout(state.timer)
      clearTimeout(state.agentTimer)
      state.agentTimer = null
      state.agentDueAt = 0
      // 补写内存里攒着的。Orca 只等 2 秒，所以不等正在读的那一轮，没读完的下次启动再读
      if (state.unsaved.size) await writeDown({ all: true }).catch((e) => orca.log(`Couldn't save before stopping: ${e.message}`))
    }
  }
}

// 反馈里预填的：只有插件、Orca 的版本和系统类型
const ABOUT = { plugin: manifestVersion(), os: { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }[process.platform] || process.platform }
function manifestVersion() {
  try { return JSON.parse(readFileSync(new URL('../../orca-plugin.json', import.meta.url), 'utf8')).version } catch { return '' }
}

const stripRoots = (summary) => {
  if (!summary || !summary.providers) return summary
  let trimmed = false
  const providers = {}
  for (const [k, v] of Object.entries(summary.providers)) {
    if (v && typeof v === 'object' && 'roots' in v) {
      const { roots, ...rest } = v
      providers[k] = rest
      trimmed = true
    } else providers[k] = v
  }
  return trimmed ? { ...summary, providers } : summary
}

const sessionsKey = (mid) => `sessions.${mid}`
const userName = () => { try { return userInfo().username.slice(0, NAME_MAX) } catch { return '' } }
const archivedMachine = (id, prev = {}) => ({
  id,
  name: prev.name || id.replace(/^env:(?:wsl:)?/, ''),
  kind: 'archived',
  archived: true,
  ...(prev.platform ? { platform: prev.platform } : {}),
  ...(prev.wsl || /^env:wsl:/i.test(id) ? { wsl: true } : {}),
  ...(prev.server ? { server: prev.server } : {}),
  syncedAt: prev.syncedAt || null,
  status: 'archived',
  summary: prev.summary || { machine: { hostname: prev.name || id }, orca: { catalog: {} }, providers: {}, cells: [], projects: [], sessions: [], bots: [] }
})
const remembered = (saved) => [localMachine(), ...Object.entries(saved).filter(([id]) => id.startsWith('env:')).map(([id, m]) => (m.archived ? archivedMachine(id, m) : { id, name: m.name, kind: 'remote', envId: id.slice(4), ...(m.platform ? { platform: m.platform } : {}), ...(m.wsl || /^env:wsl:/i.test(id) ? { wsl: true } : {}), ...(m.server ? { server: m.server } : {}) }))]

function short(n) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(n >= 1e10 ? 1 : 2).replace(/\.?0+$/, '')}B`
  if (n >= 1e6) return `${n >= 1e8 ? Math.round(n / 1e6) : (n / 1e6).toFixed(1).replace(/\.0$/, '')}M`
  if (n >= 1e3) return `${Math.round(n / 1e3)}K`
  return String(Math.round(n))
}

export { providerName }
