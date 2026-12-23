// ============================================================================
//  合并：各机器的摘要 + 价格 → 面板要的数据集
//  天数组从最早有数据的一天到今天；按 (设备|provider) 组合存每天的 Token 和费用，
//  模型、会话按天稀疏存，面板按选中的范围和筛选自己求和
// ============================================================================
import { normalize } from './prices.mjs'

const COLORS = ['#5b9cf5', '#f0a04b', '#b892f5', '#5ec4b6', '#e8b339', '#ef7d95', '#8fd16a', '#c4c7cd']
// provider 显示名：Orca 界面里的叫法；不认识的照 id 显示
const PROVIDER_NAMES = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity', pi: 'Pi', gemini: 'Gemini', opencode: 'OpenCode', opencode2: 'OpenCode', grok: 'Grok', dsh: 'DeepSeek', copilot: 'Copilot', cursor: 'Cursor', kimi: 'Kimi', droid: 'Droid', 'qwen-code': 'Qwen Code' }
const MAX_DAYS = 400

export const providerName = (id) => PROVIDER_NAMES[id] || id

export function dayKey(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}`
}

function dayList(first, last) {
  const out = []
  for (let t = Date.parse(first + 'T00:00:00Z'); out.length < MAX_DAYS + 1; t += 86400000) {
    const d = new Date(t).toISOString().slice(0, 10)
    out.push(d)
    if (d >= last) break
  }
  return out.slice(-MAX_DAYS)
}

// 一个格子的费用：缓存写没有单价时按输入价算
export function costOf(v, p) {
  if (!p) return 0
  const pin = p.in || 0
  return (v[0] * pin + v[1] * (p.out || 0) + v[2] * (p.cr ?? pin) + v[3] * (p.cw5 ?? pin) + v[4] * (p.cw1h ?? p.cw5 ?? pin)) / 1e6
}

export function buildReport({ machines, price, tz, now = Date.now(), excluded = {} }) {
  const today = dayKey(now, tz)
  const withData = machines.filter((m) => m.summary)
  let first = today
  for (const m of withData) for (const c of m.summary.cells) if (c[0] < first) first = c[0]
  const days = dayList(first, today)
  const DI = new Map(days.map((d, i) => [d, i]))

  const labels = {}
  for (const m of withData) for (const [p, list] of Object.entries(m.summary.orca.catalog || {})) for (const [id, label] of list) labels[id] = { label, provider: p }

  const combos = {}
  const modelDays = {}
  const used = new Map() // model → { provider, tok }
  const priceOf = new Map()
  const priced = (model) => { if (!priceOf.has(model)) priceOf.set(model, price(model)); return priceOf.get(model) }

  for (const m of withData) {
    for (const [day, hour, p, model, ...v] of m.summary.cells) {
      const i = DI.get(day)
      if (i === undefined) continue
      const tok = v[0] + v[1] + v[2] + v[3] + v[4]
      const usd = costOf(v, priced(model))
      const k = `${m.id}|${p}`
      const c = combos[k] || (combos[k] = { tok: new Array(days.length).fill(0), usd: new Array(days.length).fill(0), heat: {} })
      c.tok[i] += tok
      c.usd[i] += usd
      const hk = `${i}|${hour}`
      const hc = c.heat[hk] || (c.heat[hk] = [0, 0])
      hc[0] += tok; hc[1] += usd
      const mk = `${k}|${model}`
      const md = modelDays[mk] || (modelDays[mk] = {})
      const cell = md[i] || (md[i] = [0, 0])
      cell[0] += tok; cell[1] += usd
      const u = used.get(model) || { provider: p, tok: 0, kinds: [0, 0, 0, 0, 0] }
      u.tok += tok
      v.forEach((x, j) => { u.kinds[j] += x })
      used.set(model, u)
    }
  }

  return {
    generatedAt: now, tz, today, days,
    machines: machines.map((m, i) => ({
      id: m.id, name: m.name || (m.summary && m.summary.machine.hostname) || m.id, local: m.kind === 'local',
      color: COLORS[i % COLORS.length], status: m.status, error: m.error || null, syncedAt: m.syncedAt || null,
      included: !excluded[`m:${m.id}`], providers: m.summary ? m.summary.providers : {}
    })),
    providers: providerList(withData, excluded),
    combos: Object.fromEntries(Object.entries(combos).map(([k, c]) => [k, { tok: c.tok.map(r6), usd: c.usd.map(r4), heat: Object.entries(c.heat).map(([ih, [t, u]]) => [...ih.split('|').map(Number), t, r4(u)]) }])),
    models: Object.entries(modelDays).map(([mk, d]) => {
      const [mid, p, ...rest] = mk.split('|')
      const model = rest.join('|')
      return { mid, p, model, days: Object.entries(d).map(([i, [t, u]]) => [Number(i), t, r4(u)]) }
    }),
    labels: Object.fromEntries([...used.keys()].map((id) => [id, labels[id] ? labels[id].label : null])),
    prices: [...used].sort((a, b) => b[1].tok - a[1].tok).map(([model, u]) => ({ model, provider: u.provider, label: labels[model] ? labels[model].label : null, tok: u.tok, price: priced(model) })),
    sessions: sessionsOf(withData, DI, priced),
    bots: withData.flatMap((m) => (m.summary.bots || []).map((b) => ({ ...b, mid: m.id })))
  }
}

function providerList(withData, excluded) {
  const map = {}
  for (const m of withData) {
    for (const [id, info] of Object.entries(m.summary.providers || {})) {
      const p = map[id] || (map[id] = { id, name: providerName(id), machines: [], orcaSessions: 0, status: info.status, models: new Set(), included: !excluded[`p:${id}`] })
      p.machines.push(m.id)
      p.orcaSessions += info.orcaSessions || 0
      if (info.status === 'ok') p.status = 'ok'
    }
    for (const c of m.summary.cells) if (map[c[2]]) map[c[2]].models.add(c[3])
  }
  return Object.values(map).map((p) => ({ ...p, models: [...p.models] }))
}

function sessionsOf(withData, DI, priced) {
  const out = []
  for (const m of withData) {
    for (const s of m.summary.sessions) {
      const p = priced(s.model)
      const days = Object.entries(s.days).map(([d, v]) => [DI.get(d), v[0] + v[1] + v[2] + v[3] + v[4], r4(costOf(v, p))]).filter((x) => x[0] !== undefined)
      if (!days.length) continue
      out.push({ mid: m.id, p: s.p, sid: s.sid, name: s.name || null, title: s.title || null, proj: s.proj, model: s.orcaModel || s.model, bot: s.bot || null, last: s.last, days })
    }
  }
  return out
}

const r6 = (x) => Math.round(x)
const r4 = (x) => Math.round(x * 10000) / 10000

export { normalize }
