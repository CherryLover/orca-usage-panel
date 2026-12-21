// ============================================================================
//  Worker 组合根：唯一同时认识 Orca 和采集/报表的文件
//
//    发现设备 → 本机直接采集 / 远程经 Orca 终端采集 → 存下摘要（连不上时用上次的）
//      → 按价格表算费用 → 面板请求时给数据集，状态栏显示今天的量
//
//  触发：启动时一次、之后每 15 分钟一次、面板点刷新、本机 agent 跑完一轮（只刷本机）
//
//  远程设备默认关闭：用户在设置里逐台勾选之前，不会在那台机器上开终端、写文件或运行任何东西
// ============================================================================
import { gunzipSync, gzipSync } from 'node:zlib'
import { LANGS, WORDS, langOf } from '../shared/i18n.js'
import { collect } from '../collect/main.mjs'
import { cliTransport, collectRemote, firstWorktree } from './channel.mjs'
import { discoverMachines, localMachine } from './machines.mjs'
import { createPriceBook } from './prices.mjs'
import { buildReport, providerName } from './report.mjs'

const SYNC_MS = 15 * 60 * 1000
const AGENT_SETTLE_MS = 5000
const STATUS_ID = 'today'

let worker = null

export default function activate(orca) {
  worker = start(orca)
}

// 默认依赖：本机直接采集；远程环境经 Orca CLI 开终端。测试时换成假的
const DEFAULTS = {
  discover: () => discoverMachines(),
  collectLocal: (tz) => collect({ tz }),
  async collectEnv(envId, tz) {
    const wt = await firstWorktree(envId)
    if (!wt) { const e = new Error('no-workspace'); e.code = 'no-workspace'; throw e }
    return collectRemote(cliTransport(envId, wt), { tz })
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
  const state = { machines: [], syncing: false, syncedAt: null, timer: null, agentTimer: null, stopped: false, queued: new Set() }

  // ---------------------------------------------------------------- 同步 ----
  async function loadMachines() {
    const saved = (await store.get('machines')) || {}
    let found
    try { found = await deps.discover() } catch (e) {
      // 问不到 Orca 的环境列表：沿用已知的设备，别把它们存下的数据丢掉
      orca.log(`Couldn't list Orca environments: ${e.message}`)
      found = state.machines.length ? state.machines : remembered(saved)
    }
    const old = new Map(state.machines.map((m) => [m.id, m]))
    state.machines = found.map((m) => ({ ...(saved[m.id] || {}), ...(old.get(m.id) || {}), ...m, status: (old.get(m.id) || {}).status || 'idle' }))
  }

  // 不计入的设备 { 'm:<id>' | 'p:<id>': true }。
  // 远程设备反过来记：只有 remotes 里明确开启过的才计入，旧版本留下的、新配对的一律是关
  async function excludedNow() {
    const excluded = { ...((await store.get('excluded')) || {}) }
    const remotes = (await store.get('remotes')) || {}
    for (const m of state.machines) {
      if (m.kind === 'local') continue
      if (remotes[m.id]) delete excluded[`m:${m.id}`]
      else excluded[`m:${m.id}`] = true
    }
    return excluded
  }

  async function persist() {
    const saved = {}
    for (const m of state.machines) if (m.summary) saved[m.id] = { summary: m.summary, syncedAt: m.syncedAt, name: m.name }
    await store.set('machines', saved)
  }

  async function syncOne(m) {
    m.status = 'syncing'
    progress()
    try {
      m.summary = m.kind === 'local' ? await deps.collectLocal(tz) : await deps.collectEnv(m.envId, tz)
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

  async function sync({ only } = {}) {
    if (state.syncing) { if (only) state.queued.add(only); return false }
    state.syncing = true
    try {
      if (!only) await loadMachines()
      const excluded = await excludedNow()
      const targets = state.machines.filter((m) => (!only || m.id === only) && !excluded[`m:${m.id}`])
      await Promise.all(targets.map(syncOne))
      state.syncedAt = Date.now()
      await persist()
      await autoPrices()
      orca.panels.post('usage.changed', { at: state.syncedAt })
      await statusBar()
    } catch (e) {
      orca.log(`Sync failed: ${e.message}`)
    } finally {
      state.syncing = false
      progress()
    }
    // 同步途中新开启的设备，接着读
    const [next] = state.queued
    if (next && !state.stopped) { state.queued.delete(next); await sync({ only: next }) }
    return true
  }

  function progress() {
    try {
      orca.panels.post('sync.progress', { syncing: state.syncing, machines: state.machines.map(({ id, name, kind, status, error, syncedAt }) => ({ id, name, kind, status, error, syncedAt })) })
    } catch { /* 没有打开的面板 */ }
  }

  async function autoPrices() {
    try { if (await prices.autoRefresh(modelsInUse())) orca.log('Prices updated') } catch (e) { orca.log(`Price update failed: ${e.message}`) }
  }

  function modelsInUse() {
    const set = new Set()
    for (const m of state.machines) if (m.summary) for (const c of m.summary.cells) set.add(c[3])
    return [...set]
  }

  // ---------------------------------------------------------------- 报表 ----
  async function report() {
    return buildReport({ machines: state.machines, price: await prices.resolver(), tz, excluded: await excludedNow() })
  }

  // 界面语言：worker 自己问不到 Orca 的语言，由面板打开时报上来；还没打开过就先用系统的
  const lang = async () => langOf(await store.get('lang'), (await store.get('locale')) || Intl.DateTimeFormat().resolvedOptions().locale)

  async function statusBar() {
    try {
      const W = WORDS[await lang()]
      const r = await report()
      const unit = (await store.get('unit')) || 'tok'
      const last = r.days.length - 1
      const per = r.machines.filter((m) => m.included).map((m) => {
        let tok = 0, usd = 0
        for (const [k, c] of Object.entries(r.combos)) if (k.startsWith(m.id + '|')) { tok += c.tok[last]; usd += c.usd[last] }
        return { name: m.name, tok, usd, status: m.status }
      })
      const tok = per.reduce((a, x) => a + x.tok, 0)
      const usd = per.reduce((a, x) => a + x.usd, 0)
      const lines = per.sort((a, b) => b.tok - a.tok).map((x) => `${x.name}  ${short(x.tok)}${tok ? `  ${Math.round((x.tok / tok) * 100)}%` : ''}${x.status === 'error' ? `  ${W.barStale}` : ''}`)
      await orca.host.call('statusBar.update', {
        id: STATUS_ID,
        text: W.barToday(unit === 'usd' ? `≈$${Math.round(usd)}` : short(tok)),
        tone: per.some((x) => x.status === 'error') ? 'warning' : 'neutral',
        tooltip: [W.barTip(short(tok), `$${usd.toFixed(2)}`), ...lines].join('\n')
      })
    } catch (e) {
      orca.log(`Status bar update failed: ${e.message}`)
    }
  }

  // ---------------------------------------------------------------- 面板 ----
  const rpcBuffers = new Map()
  let rpcSeq = 0
  const RPC_CHUNK = 180_000
  const RPC_OBJ_LIMIT = 8_000
  function countObjects(val, limit) {
    let n = 0
    const stack = [val]
    while (stack.length) {
      const cur = stack.pop()
      if (!cur || typeof cur !== 'object') continue
      if (++n > limit) return n
      if (Array.isArray(cur)) {
        for (let i = 0; i < cur.length; i++) if (cur[i] && typeof cur[i] === 'object') stack.push(cur[i])
      } else {
        for (const v of Object.values(cur)) if (v && typeof v === 'object') stack.push(v)
      }
    }
    return n
  }
  function packRpc(data) {
    const json = JSON.stringify(data)
    if (json.length <= RPC_CHUNK && countObjects(data, RPC_OBJ_LIMIT) <= RPC_OBJ_LIMIT) return data
    if (json.length <= RPC_CHUNK) return { __oup_json: json }
    const id = String(++rpcSeq)
    const chunks = []
    for (let i = 0; i < json.length; i += RPC_CHUNK) chunks.push(json.slice(i, i + RPC_CHUNK))
    rpcBuffers.set(id, chunks)
    const t = setTimeout(() => rpcBuffers.delete(id), 120_000)
    if (t.unref) t.unref()
    return { __oup_rpc_id: id, __oup_rpc_n: chunks.length }
  }
  orca.panels.handle('usage.chunk', async ({ id, i }) => {
    const chunks = rpcBuffers.get(String(id))
    if (!chunks || i < 0 || i >= chunks.length) throw new Error('expired')
    const part = chunks[i]
    if (i === chunks.length - 1) rpcBuffers.delete(String(id))
    return { part }
  })
  orca.panels.handle('usage.get', async (input) => {
    const { locale } = input || {} // 命令行调用时是 null
    if (typeof locale === 'string' && locale !== (await store.get('locale'))) { await store.set('locale', locale); statusBar() }
    return packRpc({ report: await report(), syncing: state.syncing, syncedAt: state.syncedAt, unit: (await store.get('unit')) || 'tok', lang: (await store.get('lang')) || 'auto' })
  })
  orca.panels.handle('lang.set', async ({ lang }) => { await store.set('lang', LANGS.includes(lang) ? lang : 'auto'); statusBar(); orca.panels.post('usage.changed', { at: Date.now() }); return { ok: true } })
  orca.panels.handle('usage.refresh', async () => { sync(); return { started: true } })
  orca.panels.handle('unit.set', async ({ unit }) => { await store.set('unit', unit === 'usd' ? 'usd' : 'tok'); statusBar(); return { ok: true } })
  orca.panels.handle('filter.set', async ({ key, included }) => {
    const remote = key.startsWith('m:env:')
    const name = remote ? 'remotes' : 'excluded'
    const id = remote ? key.slice(2) : key
    const set = (await store.get(name)) || {}
    if (included === remote) set[id] = true
    else delete set[id]
    await store.set(name, set)
    // 刚开启的远程设备马上读一次，不等下一轮
    if (remote && included) sync({ only: id })
    statusBar()
    return { ok: true }
  })
  orca.panels.handle('prices.status', async () => packRpc({ ...(await prices.status()), rows: (await report()).prices }))
  orca.panels.handle('prices.refresh', async () => prices.refresh(modelsInUse()))
  orca.panels.handle('prices.apply', async () => { await prices.apply(); statusBar(); orca.panels.post('usage.changed', { at: Date.now() }); return { ok: true } })
  orca.panels.handle('prices.discard', async () => { prices.discard(); return { ok: true } })
  orca.panels.handle('prices.set', async ({ model, price }) => { await prices.setManual(model, price || null); statusBar(); orca.panels.post('usage.changed', { at: Date.now() }); return { ok: true } })

  // ---------------------------------------------------------------- 事件 ----
  try {
    orca.events.on('agent.status.changed', (e) => {
      if (state.stopped || !(e && (e.state === 'done' || (e.mainAgent && e.mainAgent.state === 'done')))) return
      clearTimeout(state.agentTimer)
      state.agentTimer = setTimeout(() => sync({ only: 'local' }), AGENT_SETTLE_MS)
    })
  } catch (e) { orca.log(`Agent events unavailable: ${e.message}`) }

  const tick = async () => {
    await sync()
    if (!state.stopped) state.timer = setTimeout(tick, SYNC_MS)
  }
  ;(async () => { await loadMachines(); await statusBar(); tick() })()

  return {
    async stop() {
      state.stopped = true
      clearTimeout(state.timer)
      clearTimeout(state.agentTimer)
    }
  }
}

const remembered = (saved) => [localMachine(), ...Object.entries(saved).filter(([id]) => id.startsWith('env:')).map(([id, m]) => ({ id, name: m.name, kind: 'remote', envId: id.slice(4) }))]

const STORE_CHUNK = 150_000

function storage(orca) {
  const rawGet = async (key) => { try { return (await orca.host.call('storage.get', { key })).value } catch { return null } }
  const rawSet = async (key, value) => { await orca.host.call('storage.set', { key, value }) }
  return {
    async get(key) {
      const v = await rawGet(key)
      if (v && typeof v === 'object' && v.__oup_chunked === 1 && Number.isInteger(v.n) && v.n > 0) {
        const parts = []
        for (let i = 0; i < v.n; i++) {
          const c = await rawGet(`${key}#c${i}`)
          if (typeof c !== 'string') return null
          parts.push(c)
        }
        try { return JSON.parse(gunzipSync(Buffer.from(parts.join(''), 'base64')).toString('utf8')) } catch { return null }
      }
      return v
    },
    async set(key, value) {
      const raw = JSON.stringify(value)
      if (raw === undefined || Buffer.byteLength(raw, 'utf8') <= STORE_CHUNK) {
        await rawSet(key, value)
        return
      }
      const b64 = gzipSync(Buffer.from(raw, 'utf8')).toString('base64')
      const n = Math.ceil(b64.length / STORE_CHUNK)
      for (let i = 0; i < n; i++) {
        await rawSet(`${key}#c${i}`, b64.slice(i * STORE_CHUNK, (i + 1) * STORE_CHUNK))
      }
      await rawSet(key, { __oup_chunked: 1, n })
    }
  }
}

function short(n) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(n >= 1e10 ? 1 : 2).replace(/\.?0+$/, '')}B`
  if (n >= 1e6) return `${n >= 1e8 ? Math.round(n / 1e6) : (n / 1e6).toFixed(1).replace(/\.0$/, '')}M`
  if (n >= 1e3) return `${Math.round(n / 1e3)}K`
  return String(Math.round(n))
}

export { providerName }
