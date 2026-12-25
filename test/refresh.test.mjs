// 真浏览器跑面板成品。用快照、进度、分片模拟宿主，不碰用户的浏览器资料或用量。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { buildReport } from '../src/worker/report.mjs'

const browsers = ['google-chrome', 'chromium', 'chromium-browser', 'chrome.exe']
const chrome = process.env.CHROME_BIN || (process.env.PATH || '').split(delimiter).filter(Boolean)
  .flatMap((dir) => browsers.map((name) => join(dir, name))).find((p) => existsSync(p))

function fixture() {
  const now = Date.now(), day = new Date(now).toISOString().slice(0, 10)
  const usage = [12345, 0, 0, 0, 0]
  const summary = {
    machine: {}, orca: {}, providers: { claude: { status: 'ok' } }, bots: [],
    cells: [[day, 0, 'claude', 'm', ...usage]], projects: [[day, 'claude', 'project', 'm', ...usage]],
    sessions: [{ p: 'claude', sid: 'one', name: 'demo', model: 'm', last: now, days: { [day]: usage } }],
    quota: { items: ['claude', 'codex'].map((provider) => ({ provider, status: 'ok', updatedAt: now,
      windows: [{ kind: 'weekly', minutes: 10080, resetsAt: now + 84 * 3600000, used: 40 }] })) }
  }
  return buildReport({ machines: [{ id: 'local', name: 'local', kind: 'local', status: 'ok', syncedAt: now, summary }], price: () => null, tz: 'UTC', now })
}

function host(report) {
  const events = {}, pause = () => new Promise((r) => setTimeout(r, 25))
  let parts, fail = false, clicks = 0
  window.orca = { locale: 'zh-CN', plugin: {
    on: (name, fn) => { events[name] = fn },
    async request(name, input) {
      if (name === 'usage.refresh') { clicks++; return { started: true } }
      if (name === 'quotaMode.set') return { ok: true }
      if (name === 'usage.chunk') { await pause(); if (fail) throw Error('expired'); return { part: parts[input.i] } }
      const json = JSON.stringify({ report, fresh: true, syncing: false })
      parts = [json.slice(0, 50), json.slice(50)]
      return { __oup_rpc_id: '1', __oup_rpc_n: parts.length }
    }
  } }
  window.probe = async () => {
    const query = (s) => document.querySelector(s)
    const rows = []
    await pause(); await pause(); await pause()
    for (const tab of ['overview', 'activity', 'quota']) {
      query('[data-act=tab][data-v=' + tab + ']').click()
      await pause()
      document.getAnimations().forEach((a) => a.finish())
      const body = query('.rise')
      const nodes = [body, ...body.querySelectorAll('section,.mrow,.sess,.quota,.gauge,.year,[data-roll]')]
      const top = body.getBoundingClientRect().top
      let shift = 0, empty = 0, replaced = 0, rolls = 0, samples = 0
      const removed = new Set()
      const observer = new MutationObserver((records) => {
        for (const record of records) for (const n of record.removedNodes) if (nodes.includes(n)) removed.add(n)
      })
      observer.observe(document.querySelector('#app'), { subtree: true, childList: true })
      const sample = () => {
        const current = query('.rise')
        samples++
        if (!current?.innerText.trim() || !current.offsetHeight || +getComputedStyle(current).opacity === 0) empty++
        if (current) shift = Math.max(shift, Math.abs(current.getBoundingClientRect().top - top))
        if (nodes.some((n) => !n.isConnected)) replaced++
        if (nodes.some((n) => n.rolling)) rolls++
      }
      for (let cycle = 0; cycle < 6; cycle++) {
        if (cycle % 2 === 0) { query('[data-act=refresh]').click(); await pause(); sample() }
        const push = (syncing, status) => {
          events['sync.progress']({ syncing, machines: [{ id: 'local', status }] })
          sample()
        }
        push(true, 'syncing')
        await pause(); sample()
        push(true, 'ok')
        push(false, 'ok')
        report.quota[0].items[0].windows[0].used++
        fail = cycle === 3
        const loading = events['usage.changed']()
        await pause(); sample()
        await loading; sample()
        await pause(); sample()
      }
      if (tab === 'quota') {
        const cards = [...body.querySelectorAll('section')]
        const data = report.quota[0].items
        const first = cards[0]
        data.unshift({ ...data[1], provider: 'new' })
        await events['usage.changed']()
        if (body.querySelectorAll('section')[1] !== first) replaced++
        data.shift()
        await events['usage.changed']()
        if (body.querySelector('section') !== first) replaced++
        sample()
      }
      observer.disconnect()
      rows.push({ tab, nodes: nodes.length, samples, shift, empty, replaced, removed: removed.size, rolls })
    }
    // 切换剩余/已用：验证进度条与分段滑块原地复用且滑块位移正确
    const fill = query('.track .fill'), pace = query('.track .pace'), nowLine = query('.gauge .now'), thumb = query('.seg-slide .seg-thumb')
    const remThumb = { transform: thumb.style.transform, width: thumb.style.width }
    query('[data-act=quotaMode][data-v=used]').click()
    await pause()
    const usedMode = {
      sameNodes: query('.track .fill') === fill && query('.track .pace') === pace && query('.gauge .now') === nowLine && query('.seg-slide .seg-thumb') === thumb,
      paceVisible: !pace.classList.contains('off'),
      thumb: { transform: thumb.style.transform, width: thumb.style.width },
      fillWidth: fill.style.width
    }
    query('[data-act=quotaMode][data-v=remaining]').click()
    await pause()
    const backMode = {
      sameNodes: query('.track .fill') === fill && query('.track .pace') === pace && query('.gauge .now') === nowLine && query('.seg-slide .seg-thumb') === thumb,
      paceHidden: pace.classList.contains('off'),
      thumb: { transform: thumb.style.transform, width: thumb.style.width }
    }
    return { rows, clicks, width: query('.track .fill').style.width, remThumb, usedMode, backMode }
  }
}

test('刷新：三页各 6 轮手动/后台同步、分片失败及恢复，正文零位移，节点复用，不白屏、不重滚', { skip: !chrome && '请用 CHROME_BIN 指定 Chrome 或 Chromium' }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'oup-browser-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const panel = readFileSync(new URL('../panel/index.html', import.meta.url), 'utf8')
  const page = panel.replace('<script>', () => `<script>(${host})(${JSON.stringify(fixture())})</script><script>`)
    .replace('</body>', '<script>probe().then(r => document.body.textContent = JSON.stringify(r)).catch(e => document.body.textContent = e.stack)</script></body>')
  const file = join(dir, 'refresh.html')
  writeFileSync(file, page)
  const output = execFileSync(chrome, ['--headless', '--no-first-run', '--disable-background-networking', '--user-data-dir=' + join(dir, 'profile'),
    '--window-size=360,900', '--virtual-time-budget=7000', '--dump-dom', pathToFileURL(file).href], { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] })
  const result = JSON.parse(output.match(/<body>([\s\S]+?)<\/body>/)[1])
  t.diagnostic(JSON.stringify(result))
  assert.equal(result.clicks, 9)
  assert.equal(result.width, '42%')
  assert.equal(result.usedMode.sameNodes, true)
  assert.equal(result.usedMode.paceVisible, true)
  assert.equal(result.usedMode.fillWidth, '58%')
  assert.notEqual(result.usedMode.thumb.transform, result.remThumb.transform)
  assert.equal(result.backMode.sameNodes, true)
  assert.equal(result.backMode.paceHidden, true)
  assert.deepEqual(result.backMode.thumb, result.remThumb)
  for (const row of result.rows) {
    assert.ok(row.nodes >= 5 && row.samples >= 42)
    assert.deepEqual([row.shift, row.empty, row.replaced, row.removed, row.rolls], [0, 0, 0, 0, 0], row.tab)
  }
})
