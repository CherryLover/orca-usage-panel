// ============================================================================
//  演示数据：用虚构的三台机器生成一份报表，套进面板，写出 .orca/demo/<view>.<语言>.html
//  README 的截图就是用它在浏览器里截的，不含任何真实用量
//    node scripts/demo.mjs && 用浏览器打开 .orca/demo/main.en.html
// ============================================================================
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cleanGoods } from '../src/shared/goods.js'
import { judge, ledger, sumOf } from '../src/worker/badges.mjs'
import { buildReport } from '../src/worker/report.mjs'
import { SNAPSHOT } from '../src/worker/price-snapshot.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const today = new Date()
const day = (n) => new Date(today.getTime() - n * 86400000).toISOString().slice(0, 10)
let seed = 7
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

// 一台机器：每天若干小时、若干 provider / 模型的用量。早几个月用得少，最近两个月多；偶尔歇一天
const PROJECTS = ['checkout-api', 'docs-site', 'mobile-app', 'infra']
function summary(plan, W) {
  const cells = []
  const projects = new Map()
  const sessions = []
  for (let n = 190; n >= 0; n--) {
    if (rnd() < (n > 60 ? 0.55 : 0.08) || n === 17) continue
    for (const [p, model, scale] of plan) {
      if (rnd() < 0.25) continue
      for (let h = 9; h <= 23; h++) {
        if (rnd() < (n > 60 ? 0.75 : 0.45)) continue
        const t = Math.round(scale * (0.3 + rnd()) * (h >= 14 && h <= 18 ? 1.8 : 1))
        const v = [Math.round(t * 0.02), Math.round(t * 0.02), Math.round(t * 0.9), Math.round(t * 0.06), 0]
        cells.push([day(n), h, p, model, ...v])
        const proj = p === 'antigravity' ? null : PROJECTS[Math.floor(rnd() * rnd() * 4)]
        const k = JSON.stringify([day(n), p, proj, model])
        projects.set(k, (projects.get(k) || [0, 0, 0, 0, 0]).map((x, i) => x + v[i]))
      }
    }
  }
  W.titles.forEach((title, i) => {
    const [p, model, scale] = plan[i % plan.length]
    const days = {}
    for (let n = i; n < i + 3; n++) days[day(n)] = [scale, scale, scale * 30, scale * 2, 0]
    sessions.push({ p, sid: `demo-${i}`, title, name: i % 2 ? null : title, proj: PROJECTS[i % 4], model, days, last: today.getTime() - i * 3600000, bot: i === 5 ? 'bot-1' : undefined })
  })
  return {
    machine: { hostname: 'demo' }, orca: { catalog: { claude: [['claude-opus-5-5', 'Opus 5.5'], ['claude-sonnet-5-5', 'Sonnet 5.5']], codex: [['gpt-6.3-astra', 'GPT-6.3-Astra']], antigravity: [['gemini-4-neon', 'Gemini 4 Neon']] } },
    providers: Object.fromEntries(plan.map(([p]) => [p, { status: 'ok', orcaSessions: 12 }]).concat(plan.length > 2 ? [['kiro', { status: 'no-reader', orcaSessions: 0, last: today.getTime() - 9 * 86400000 }]] : [])),
    cells, projects: [...projects].map(([k, v]) => [...JSON.parse(k), ...v]), quota: quota(plan), sessions, bots: plan.length > 2 ? [{ id: 'bot-1', name: W.bot, agent: 'claude', tasks: 4 }] : []
  }
}

// 额度：Claude 有周额度和 5 小时额度，Codex 只有周额度，Antigravity 这台没登录
const HOUR = 3600000
function quota(plan) {
  const now = Date.now()
  const win = (kind, used, minutes, left) => ({ kind, name: null, used, minutes, resetsAt: now + left * HOUR })
  const items = [
    { provider: 'claude', status: 'ok', failure: null, updatedAt: now, windows: [win('session', 29, 300, 2), win('weekly', 52, 10080, 61)] },
    { provider: 'codex', status: 'ok', failure: null, updatedAt: now - 5 * HOUR, windows: [win('weekly', 75, 10080, 30)] },
    { provider: 'antigravity', status: 'unavailable', failure: 'missing-credentials', updatedAt: now, windows: [] }
  ]
  return { at: now, error: null, items: items.filter((x) => plan.some(([p]) => p === x.provider)) }
}
const WEEK = 168 * HOUR
const quotaPast = Object.fromEntries(['local', 'env:a'].map((mid) => [mid, { claude: { weekly: [100, 56, 61].map((used, i) => { const at = Date.now() + 61 * HOUR - (i + 1) * WEEK; return [at, used, at - HOUR] }) } }]))

const SITE = [['claude', { src: 'anthropic', label: 'claude.com' }], ['gpt', { src: 'openai', label: 'openai.com' }], ['gemini', { src: 'google', label: 'ai.google.dev' }]]
const DEMO = {
  en: { bot: 'Release helper', titles: ['Refactor the payment retry logic', 'Add a --json flag to the CLI', 'Find out why tests fail on CI', 'Draft the release notes', 'Upgrade dependencies and fix types', 'Write the data migration script'] },
  zh: { bot: '发布助手', titles: ['重构支付模块的重试逻辑', '给 CLI 加 --json 输出', '排查测试在 CI 上偶发失败', '整理发布说明', '升级依赖并修类型错误', '写数据迁移脚本'] }
}
const machines = (W) => [

  { id: 'local', name: 'desktop', kind: 'local', status: 'ok', syncedAt: Date.now(), summary: summary([['claude', 'claude-opus-5-5', 900000], ['codex', 'gpt-6.3-astra', 300000]], W) },
  { id: 'env:a', name: 'build-mini', kind: 'remote', status: 'ok', syncedAt: Date.now(), summary: summary([['claude', 'claude-opus-5-5', 2500000], ['claude', 'claude-sonnet-5-5', 200000], ['antigravity', 'gemini-4-neon', 400000]], W) },
  { id: 'env:b', name: 'laptop', kind: 'remote', status: 'idle' }
]
const price = (m) => (SNAPSHOT[m] ? { ...SNAPSHOT[m], ...SITE.find(([p]) => m.startsWith(p))[1] } : null)
const report = (all) => buildReport({ machines: all, quotaPast, excluded: { 'm:env:b': true }, // 没开启的远程设备
  price, tz: Intl.DateTimeFormat().resolvedOptions().timeZone })

// 等价物：两个月前开始用这个版本，之前拿下的写「某天前」，之后的有准日期
function goods(all) {
  const read = all.filter((m) => m.summary).map((m) => ({ ...m, rows: m.summary }))
  const days = ledger(read, price), set = cleanGoods()
  const at = (n) => ({ days: days.filter(([d]) => d <= day(n)), machines: read, sets: set, today: day(n) })
  const { got } = judge(judge({}, at(60)), at(0))
  return { set, ready: true, got, fresh: { zh: [], en: [] }, intro: false, sum: sumOf(days), from: days[0][0] }
}

const html = readFileSync(root + 'panel/index.html', 'utf8')
const outDir = process.argv[2] || join(root, '.orca', 'demo')
mkdirSync(outDir, { recursive: true })
// 每一页：页面打开后替用户点一下
const PAGES = { main: null, activity: '[data-v=activity]', quota: '[data-v=quota]', share: '[data-act=share]', settings: '[data-v=settings]', goods: '[data-act=goodsOpen]' }
for (const lang of ['en', 'zh']) for (const [name, press] of Object.entries(PAGES)) {
  seed = 7
  const all = machines(DEMO[lang])
  const res = JSON.stringify({ report: report(all), goods: goods(all), unit: 'tok', syncing: false, syncedAt: Date.now(), lang, care: true, alerts: { at: '80', news: false }, shareName: 'alex' })
  const inj = `<script>globalThis.__PREVIEW__=async(n)=>n==="usage.get"?${res}:n==="prices.status"?{fetchedAt:Date.now()}:{ok:true};</script>`
  const after = press ? `<script>setTimeout(()=>document.querySelector('${press}').click(),300)</script>` : ''
  writeFileSync(join(outDir, `${name}.${lang}.html`), html.replace('<main id="app">', () => inj + '<main id="app">').replace('</body>', after + '</body>').replace('<html lang="en">', '<html lang="en" class="dark">'))
}
console.log(`写好了 ${outDir}`)
