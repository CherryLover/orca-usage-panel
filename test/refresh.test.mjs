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

// 把成品面板放进真浏览器跑一段 probe，拿回它的结果
function browse(t, setup, probe, report = fixture()) {
  const dir = mkdtempSync(join(tmpdir(), 'oup-browser-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const panel = readFileSync(new URL('../panel/index.html', import.meta.url), 'utf8')
  const page = panel.replace('<script>', () => `<script>(${setup})(${JSON.stringify(report)})</script><script>`)
    .replace('</body>', () => `<script>${probe}().then(r => document.body.textContent = JSON.stringify(r)).catch(e => document.body.textContent = e.stack)</script></body>`)
  const file = join(dir, 'page.html')
  writeFileSync(file, page)
  const output = execFileSync(chrome, ['--headless', '--no-first-run', '--disable-background-networking', '--user-data-dir=' + join(dir, 'profile'),
    '--window-size=360,900', '--virtual-time-budget=7000', '--dump-dom', pathToFileURL(file).href], { encoding: 'utf8', timeout: 30000, stdio: ['ignore', 'pipe', 'pipe'] })
  const result = JSON.parse(output.match(/<body>([\s\S]+?)<\/body>/)[1])
  t.diagnostic(JSON.stringify(result))
  return result
}
const needsChrome = { skip: !chrome && '请用 CHROME_BIN 指定 Chrome 或 Chromium' }

test('刷新：三页各 6 轮手动/后台同步、分片失败及恢复，正文零位移，节点复用，不白屏、不重滚', needsChrome, (t) => {
  const result = browse(t, host, 'probe')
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

// 提醒滑块：拖着的时候同步、重绘、推来新值，手里的位置和节点都不能动；松手才存
function sliderHost(report) {
  const events = {}, saves = []
  let alerts = { at: '80', last: '80' }, fail = false
  const pause = (ms = 25) => new Promise((r) => setTimeout(r, ms))
  window.orca = { locale: 'zh-CN', plugin: { on: (name, fn) => { events[name] = fn }, async request(name, input) {
    if (name === 'usage.get') return { report, fresh: true, syncing: false, alerts: { ...alerts, news: false } }
    if (name === 'alerts.set') { saves.push(input.at); if (fail) throw Error('disk'); alerts = input }
    return { ok: true, rows: [] }
  } } }
  window.probeSlider = async () => {
    const query = (s) => document.querySelector(s)
    await pause(100)
    query('[data-act=view][data-v=settings]').click()
    await pause(600)
    const input = query('.slide input'), odo = query('.odo')
    const at = () => [Number(query('.slide').style.getPropertyValue('--p')).toFixed(2), input.getAttribute('aria-valuetext')].join(' ')
    const drag = (v) => { input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })) }
    const start = at()
    input.dispatchEvent(new PointerEvent('pointerdown', { button: 0 }))
    drag(37.2)
    const held = at()
    alerts = { at: '55', last: '55' }
    events['sync.progress']({ syncing: true, machines: [{ id: 'local', status: 'syncing' }] })
    events['sync.progress']({ syncing: false, machines: [{ id: 'local', status: 'ok' }] })
    await events['usage.changed']()
    await pause(600)
    const after = at(), same = query('.slide input') === input && query('.odo') === odo && input.isConnected, before = saves.length
    input.dispatchEvent(new PointerEvent('pointerup'))
    await pause(700)
    const landed = at()
    fail = true
    query('[data-act=alertOn][data-v=off]').click()
    await pause(700)
    return { start, held, after, same, before, landed, saves, back: query('[data-act=alertOn].on').dataset.v, said: !!query('[data-key=alert-error]') }
  }
}

test('提醒滑块：拖动中重绘不打断，松手存一次；没存上就回到原来的', needsChrome, (t) => {
  assert.deepEqual(browse(t, sliderHost, 'probeSlider'), { start: '0.40 剩 20% 时通知', held: '0.74 剩 37% 时通知', after: '0.74 剩 37% 时通知', same: true, before: 0,
    landed: '0.74 剩 37% 时通知', saves: ['63', 'off'], back: 'on', said: true })
})

// 日历：切年份停在该停的地方；点某一天、清除、刷新都不动滚动位置；按钮用键盘按完，光标还在它上面
function calendarHost(report) {
  const events = {}, pause = () => new Promise((r) => setTimeout(r, 25))
  window.orca = { locale: 'en', plugin: { on: (name, fn) => { events[name] = fn }, async request(name) { return name === 'usage.get' ? { report, fresh: true, syncing: false } : { ok: true } } } }
  window.probeCalendar = async () => {
    const query = (s) => document.querySelector(s), strip = () => query('.year')
    const click = async (s) => { const el = query(s); el.focus({ preventScroll: true }); el.click(); await pause(); return el }
    const on = () => query('[data-act=year][aria-pressed=true]').textContent
    const atEnd = () => strip().scrollWidth - strip().clientWidth - strip().scrollLeft < 2
    await pause(); await pause()
    await click('[data-act=tab][data-v=activity]')
    const first = [on(), atEnd()]
    strip().scrollLeft = 120
    const node = strip(), day = query('.cell[data-act=day]').dataset.v, kept = []
    const same = () => kept.push(strip() === node && strip().scrollLeft === 120 && on() === first[0])
    await click(`.cell[data-v="${day}"]`); same()
    await click('.picked-day [data-act=clearDay]'); same()
    await events['usage.changed'](); await pause(); same()
    const button = await click('[data-act=year]:last-child')
    const old = [on() === button.textContent, document.activeElement === button, button.isConnected, strip() !== node, atEnd()]
    await click('[data-act=year]')
    return { first, kept, old, back: [on(), atEnd()], overflow: document.documentElement.scrollWidth > innerWidth }
  }
}

test('日历：切年份、点某一天、清除、刷新之后，滚动位置和选中状态都对', needsChrome, (t) => {
  const now = Date.now(), cells = Array.from({ length: 396 }, (_, n) => [new Date(now - n * 86400000).toISOString().slice(0, 10), 0, 'claude', 'm', 1e6, 0, 0, 0, 0])
  const summary = { machine: {}, orca: {}, providers: { claude: { status: 'ok' } }, bots: [], sessions: [], projects: [], cells }
  const report = buildReport({ machines: [{ id: 'local', name: 'local', kind: 'local', status: 'ok', syncedAt: now, summary }], price: () => null, tz: 'UTC', now })
  assert.deepEqual(browse(t, calendarHost, 'probeCalendar', report), { first: ['Past year', true], kept: [true, true, true], old: [true, true, true, true, true], back: ['Past year', true], overflow: false })
})
