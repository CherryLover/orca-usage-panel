// ============================================================================
//  额度：在这台机器上跑一次 `orca account list --json`，只挑额度数字
//
//  返回里带着账号邮箱和 ID。所以这里是白名单：下面没写到的字段一律不碰，
//  出错也只给代号，不把原文带出去（test/quota.test.mjs 守着）
//  只读 Orca 已经拿到的数字，不带任何 refresh 参数，不读登录凭据
// ============================================================================
import { cliRun } from './orca-cli.mjs'

const WINDOWS = ['session', 'weekly', 'fableWeekly', 'monthly']
const TIMEOUT_MS = 10_000

const code = (v) => (typeof v === 'string' && /^[a-z][a-z0-9-]{0,39}$/.test(v) ? v : null)
const label = (v) => (typeof v === 'string' && /^[\p{L}\p{N} .·:+/()_-]{1,40}$/u.test(v) ? v : null)
const finite = (v) => (Number.isFinite(v) ? v : null)
const currency = (v) => (typeof v === 'string' && /^[A-Z]{3}$/.test(v) ? v : null)

function pickBalance(b) {
  if (!b || typeof b !== 'object' || b.available !== true || !Array.isArray(b.entries)) return []
  return b.entries.map((e) => {
    if (!e || typeof e !== 'object') return null
    const c = currency(e.currencyCode), total = finite(e.total)
    if (!c || total === null || total < 0) return null
    const granted = finite(e.granted), toppedUp = finite(e.toppedUp)
    return { currency: c, total, granted: granted !== null && granted >= 0 ? granted : null, toppedUp: toppedUp !== null && toppedUp >= 0 ? toppedUp : null }
  }).filter(Boolean)
}

// 分模型的额度（Antigravity 的 Gemini 一组、Claude/GPT 一组，每组又分每周和 5 小时）
//   额度页照来源的原名显示（name）；part 和 pool 只给提醒用
//   part 给人看：Gemini Models → Gemini，Claude and GPT models → Claude/GPT
//   pool 给程序认：能从来源的编号认出是哪一组就用它，组名改了写法也还是同一个；窗口长短由 minutes 区分
const slug = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, '-')
function poolOf(w) {
  const group = label(w.group)
  if (!group) return { part: null, pool: null }
  const short = group.replace(/\s+models$/i, '').replace(/\s+and\s+/gi, '/').trim() || group
  const known = /^(gemini|3p)-(?:weekly|5h)$/.exec(typeof w.id === 'string' ? w.id : '')
  const odd = w.windowMinutes > 0 ? null : label(w.windowName) // 不知道多长的窗口，靠它自己的叫法分开
  return { part: odd ? `${short} ${odd}` : short, pool: slug([known ? known[1] : short, odd].filter(Boolean).join(' ')) }
}

function pickWindow(kind, w) {
  if (!w || finite(w.usedPercent) === null) return null
  const bucket = kind === 'bucket'
  return { kind, name: bucket ? label(w.name) : null, ...(bucket ? poolOf(w) : { part: null, pool: null }), used: w.usedPercent, minutes: finite(w.windowMinutes), resetsAt: finite(w.resetsAt) }
}

const same = (a, b) => a.used === b.used && a.minutes === b.minutes && a.resetsAt === b.resetsAt

function pickProvider(e) {
  const buckets = (Array.isArray(e.buckets) ? e.buckets : []).map((w) => pickWindow('bucket', w)).filter(Boolean)
  // 有的 provider 把某个分项再抄一份成 weekly / session：只留分项
  const plain = buckets.some((b) => b.pool) ? [] : WINDOWS.map((k) => pickWindow(k, e[k])).filter((w) => w && !buckets.some((b) => same(b, w)))
  const balance = pickBalance(e.prepaidBalance)
  return {
    provider: code(e.provider), status: code(e.status) || 'unavailable',
    failure: code(e.usageMetadata && e.usageMetadata.failureKind), updatedAt: finite(e.updatedAt), windows: [...plain, ...buckets],
    ...(balance.length ? { balance } : {})
  }
}

export function pickQuota(result) {
  const all = Object.values((result && result.rateLimits) || {})
  return all.filter((e) => e && typeof e === 'object' && !Array.isArray(e) && code(e.provider) && 'status' in e).map(pickProvider)
}

// 命令跑不起来（没装、没启动、超时）不影响用量采集
export async function readQuota(run = cliRun) {
  try { return { at: Date.now(), error: null, items: pickQuota(await run(['account', 'list'], { timeout: TIMEOUT_MS })) } } catch { return { at: Date.now(), error: 'cli-failed', items: [] } }
}
