// ============================================================================
//  演示数据：用虚构的三台机器生成一份报表，套进面板，写出 .orca/demo/<view>.<语言>.html
//  README 的截图就是用它在浏览器里截的，不含任何真实用量
//    node scripts/demo.mjs && 用浏览器打开 .orca/demo/main.en.html
// ============================================================================
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { buildReport } from '../src/worker/report.mjs'
import { SNAPSHOT } from '../src/worker/price-snapshot.mjs'

const root = new URL('../', import.meta.url).pathname
const today = new Date()
const day = (n) => new Date(today.getTime() - n * 86400000).toISOString().slice(0, 10)
let seed = 7
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

// 一台机器：每天若干小时、若干 provider / 模型的用量
function summary(plan, W) {
  const cells = []
  const sessions = []
  for (let n = 45; n >= 0; n--) {
    for (const [p, model, scale] of plan) {
      if (rnd() < 0.25) continue
      for (let h = 9; h <= 23; h++) {
        if (rnd() < 0.45) continue
        const t = Math.round(scale * (0.3 + rnd()) * (h >= 14 && h <= 18 ? 1.8 : 1))
        cells.push([day(n), h, p, model, Math.round(t * 0.02), Math.round(t * 0.02), Math.round(t * 0.9), Math.round(t * 0.06), 0])
      }
    }
  }
  W.titles.forEach((title, i) => {
    const [p, model, scale] = plan[i % plan.length]
    const days = {}
    for (let n = i; n < i + 3; n++) days[day(n)] = [scale, scale, scale * 30, scale * 2, 0]
    sessions.push({ p, sid: `demo-${i}`, title, name: i % 2 ? null : title, proj: ['api', 'cli', 'web'][i % 3], model, days, last: today.getTime() - i * 3600000, bot: i === 5 ? 'bot-1' : undefined })
  })
  return {
    machine: { hostname: 'demo' }, orca: { catalog: { claude: [['claude-opus-5-5', 'Opus 5.5'], ['claude-sonnet-5-5', 'Sonnet 5.5']], codex: [['gpt-6.3-astra', 'GPT-6.3-Astra']], antigravity: [['gemini-4-neon', 'Gemini 4 Neon']] } },
    providers: Object.fromEntries(plan.map(([p]) => [p, { status: 'ok', orcaSessions: 12 }])),
    cells, sessions, bots: plan.length > 2 ? [{ id: 'bot-1', name: W.bot, agent: 'claude', tasks: 4 }] : []
  }
}

const SITE = [['claude', { src: 'anthropic', label: 'claude.com' }], ['gpt', { src: 'openai', label: 'openai.com' }], ['gemini', { src: 'google', label: 'ai.google.dev' }]]
const DEMO = {
  en: { bot: 'Release helper', titles: ['Refactor the payment retry logic', 'Add a --json flag to the CLI', 'Find out why tests fail on CI', 'Draft the release notes', 'Upgrade dependencies and fix types', 'Write the data migration script'] },
  zh: { bot: '发布助手', titles: ['重构支付模块的重试逻辑', '给 CLI 加 --json 输出', '排查测试在 CI 上偶发失败', '整理发布说明', '升级依赖并修类型错误', '写数据迁移脚本'] }
}
const machines = (W) => [

  { id: 'local', name: 'Studio', kind: 'local', status: 'ok', syncedAt: Date.now(), summary: summary([['claude', 'claude-opus-5-5', 900000], ['codex', 'gpt-6.3-astra', 300000]], W) },
  { id: 'env:a', name: 'build-mini', kind: 'remote', status: 'ok', syncedAt: Date.now(), summary: summary([['claude', 'claude-opus-5-5', 2500000], ['claude', 'claude-sonnet-5-5', 200000], ['antigravity', 'gemini-4-neon', 400000]], W) },
  { id: 'env:b', name: 'laptop', kind: 'remote', status: 'idle' }
]
const report = (W) => buildReport({ machines: machines(W), excluded: { 'm:env:b': true }, // 没开启的远程设备
  price: (m) => (SNAPSHOT[m] ? { ...SNAPSHOT[m], ...SITE.find(([p]) => m.startsWith(p))[1] } : null), tz: Intl.DateTimeFormat().resolvedOptions().timeZone })

const html = readFileSync(root + 'panel/index.html', 'utf8')
mkdirSync(root + '.orca/demo', { recursive: true })
for (const lang of ['en', 'zh']) for (const [name, prefs] of [['main', {}], ['settings', { view: 'settings' }]]) {
  seed = 7
  const res = JSON.stringify({ report: report(DEMO[lang]), unit: 'tok', syncing: false, syncedAt: Date.now(), lang })
  const inj = `<script>globalThis.__PREVIEW__=async(n)=>n==="usage.get"?${res}:n==="prices.status"?{fetchedAt:Date.now()}:{};</script>`
  const after = prefs.view ? `<script>setTimeout(()=>document.querySelector('[data-act=view][data-v=settings]').click(),300)</script>` : ''
  writeFileSync(root + `.orca/demo/${name}.${lang}.html`, html.replace('<main id="app">', inj + '<main id="app">').replace('</body>', after + '</body>').replace('<html lang="en">', '<html lang="en" class="dark">'))
}
console.log('写好了 .orca/demo/{main,settings}.{en,zh}.html')
