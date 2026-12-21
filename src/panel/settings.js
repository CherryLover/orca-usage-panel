// ============================================================================
//  设置视图「数据来源与价格」（齿轮进入）：设备 → Provider → 价格
// ============================================================================
import { esc, fmtTok, fmtUsd, hm, priceText } from './format.js'
import { modelLabel } from './model.js'
import { REFRESH, syncRows } from './views.js'

const KIND = { in: '输入', out: '输出', cr: '缓存读', cw5: '缓存写 5m', cw1h: '缓存写 1h' }

function devices(R, S) {
  const syncing = S.sync.syncing
  const live = new Map((S.sync.machines || []).map((m) => [m.id, m]))
  const rows = R.machines.map((m) => {
    const x = live.get(m.id) || m
    const state = !m.included ? (m.local ? '不计入' : '未开启') : x.status === 'syncing' ? '读取中…' : x.status === 'error' ? '连接失败' : x.status === 'no-workspace' ? '没有工作区，读不了' : x.syncedAt ? `${hm(x.syncedAt)} 已同步` : '未读取'
    const warn = m.included && (x.status === 'error' || x.status === 'no-workspace')
    return `<label class="setrow"><i style="background:${m.included ? m.color : 'var(--off)'}"></i>
      <span class="grow"><span>${esc(m.name)}</span><em>${m.local ? '本机' : '远程环境'}${m.included && x.error ? ' · ' + esc(x.error) : ''}</em></span>
      <span class="num ${warn ? 'warn' : 'muted'}">${state}</span><input type="checkbox" data-act="include" data-v="m:${esc(m.id)}" ${m.included ? 'checked' : ''} aria-label="${m.local ? '计入' : '开启'} ${esc(m.name)}"></label>`
  }).join('')
  return `<section><div class="row-b"><div><b>设备</b><div class="sub">来自 Orca 的环境列表 · ${syncing ? '正在读取…' : `上次刷新 ${hm(S.sync.syncedAt || R.generatedAt)}`}</div></div>
    <button class="btn" data-act="refresh"><span class="${syncing ? 'spin' : ''}">${REFRESH}</span>${syncing ? '刷新中' : '刷新用量'}</button></div>${rows}
    <div class="foot"><b>远程设备默认关闭。</b>勾选一台，表示允许插件经 Orca 的连接，在那台机器的一个工作区里开后台终端、运行采集脚本，并在它的 <span class="mono">~/.cache/orca-usage-panel/</span> 里存脚本和缓存。勾选后马上读一次，之后打开 Orca 时和每 15 分钟各读一次；取消勾选就不再连接。连不上的保留上次读到的数据。Orca 里没有任何工作区的环境读不了，在那台机器上打开一个文件夹就行。</div></section>`
}

function providers(R) {
  const mach = new Map(R.machines.map((m) => [m.id, m.name]))
  const last = R.days.length - 1
  const rows = R.providers.map((p) => {
    let tok = 0
    for (const [k, c] of Object.entries(R.combos)) if (k.endsWith('|' + p.id)) for (let i = Math.max(0, last - 29); i <= last; i++) tok += c.tok[i]
    const state = p.status === 'no-reader' ? '<span class="warn">Orca 用过，插件还不会读</span>' : `${fmtTok(tok)} · 30 天`
    const models = p.models.map((m) => esc(modelLabel(R, m))).join(' · ') || '—'
    return `<div class="prov"><label class="row-b"><span><input type="checkbox" data-act="include" data-v="p:${esc(p.id)}" ${p.included ? 'checked' : ''}> ${esc(p.name)} <em class="mono">${esc(p.id)}</em></span><span class="num">${state}</span></label>
      <div class="sub">${p.machines.map((id) => esc(mach.get(id) || id)).join(' · ')} · Orca 会话 ${p.orcaSessions} 个</div><div class="sub">${models}</div></div>`
  }).join('')
  return `<section><div class="row-b"><b>Provider</b><span class="muted">Orca 用过、或在这几台机器上读到了用量的</span></div>${rows}
    <div class="foot">列表不是写死的：先看每台机器上 Orca 的会话记录用过哪些 provider，再按 Orca 记下的账号目录去读各家自己的记录。「Orca 会话 0 个」表示这台机器上的用量来自 Orca 之外（直接用 CLI 或 IDE），不想算进来就取消勾选。</div></section>`
}

function priceRow(R, r) {
  const p = r.price
  const label = esc(r.label || r.model)
  const src = !p ? '<span class="warn">官网和公开价格表都没有 · 点笔填价</span>'
    : p.src === 'manual' ? '<span class="manual">手动</span>'
      : p.via ? `<span class="warn">${esc(p.label)} · 套用 ${esc(p.via)}</span>` : `<span class="muted">${esc(p.label)}</span>`
  const cw = p ? (p.cw5 !== null && p.cw5 !== undefined ? `${priceText(p.cw5)} / ${priceText(p.cw1h)}` : '—') : '—'
  return `<tr><td><div>${label}</div><div class="sub">${src}</div></td><td class="num">${p ? priceText(p.in) : '—'}</td><td class="num">${p ? priceText(p.out) : '—'}</td>
    <td class="num">${p ? priceText(p.cr) : '—'}</td><td class="num">${cw}</td><td><button class="pen" data-act="edit" data-v="${esc(r.model)}" aria-label="改 ${label} 的价格">✎</button></td></tr>`
}

function editForm(R, S) {
  const r = R.prices.find((x) => x.model === S.editing)
  if (!r) return ''
  const p = r.price || {}
  const input = (k) => `<label><span>${KIND[k]}</span><input class="num" data-field="${k}" inputmode="decimal" value="${p[k] ?? ''}"></label>`
  return `<div class="edit"><b>改价：${esc(r.label || r.model)}</b><div class="sub">USD / 百万 Token。手动价优先于官方价，刷新价格时不会被覆盖。</div>
    <div class="fields">${['in', 'out', 'cr', 'cw5', 'cw1h'].map(input).join('')}</div>
    <div class="actions"><button class="btn primary" data-act="saveEdit">保存</button>${p.src === 'manual' ? '<button class="btn" data-act="clearEdit">恢复自动价格</button>' : ''}<button class="btn" data-act="closeEdit">取消</button></div></div>`
}

function diff(S) {
  const d = S.priceDiff
  if (!d) return ''
  if (d.loading) return '<div class="diff">正在从官网和公开价格表拉取…</div>'
  if (d.applied) return '<div class="diff good">已应用新价格，费用已按新价格重算。</div>'
  const errs = Object.entries(d.errors || {}).map(([k, e]) => `${k}：${esc(e)}`).join('；')
  if (!d.rows.length) return `<div class="diff">价格没有变化。${errs ? `<div class="sub warn">拉取失败的来源：${errs}（沿用上次的）</div>` : ''}<button class="btn" data-act="priceDiscard">好</button></div>`
  return `<div class="diff"><b>拉到了新价格，有 ${d.rows.length} 处变化</b>${d.rows.map((r) => `<div class="row-b"><span>${esc(r.model)} ${KIND[r.field]}</span><span class="num">${priceText(r.from)} → ${priceText(r.to)} <em>${esc(r.src)}</em></span></div>`).join('')}
    ${errs ? `<div class="sub warn">拉取失败的来源：${errs}</div>` : ''}<div class="actions"><button class="btn primary" data-act="priceApply">应用</button><button class="btn" data-act="priceDiscard">忽略</button></div></div>`
}

function prices(R, S) {
  const last = R.days.length - 1
  let usd = 0
  for (const c of Object.values(R.combos)) for (let i = Math.max(0, last - 29); i <= last; i++) usd += c.usd[i]
  const unpriced = R.prices.filter((r) => !r.price).length
  return `<section><div class="row-b"><div><b>价格</b><div class="sub">${S.priceStatus ? `上次拉取 ${S.priceStatus.fetchedAt ? hm(S.priceStatus.fetchedAt) : '还没有'} · 每天自动拉一次` : ''}</div></div>
    <button class="btn" data-act="priceRefresh">${REFRESH}刷新价格</button></div>
    <div class="big small"><span class="num">≈ ${fmtUsd(usd)}</span><span class="muted">最近 30 天，按 API 标价估算${unpriced ? ` · ${unpriced} 个模型未定价不计` : ''}</span></div>
    ${diff(S)}${editForm(R, S)}
    <table class="prices"><thead><tr><th>模型</th><th>输入</th><th>输出</th><th>缓存读</th><th>缓存写 5m/1h</th><th></th></tr></thead><tbody>${R.prices.map((r) => priceRow(R, r)).join('')}</tbody></table>
    <div class="foot">官网优先，公开价格表兜底：手动改价 &gt; 官方价格页（Anthropic / OpenAI / Google）&gt; LiteLLM / models.dev &gt; 内置快照。官网上找不到的模型套用同系列价格，标黄。单位都是 USD / 百万 Token。</div></section>`
}

export function settingsView(R, S) {
  return `<header class="top"><div class="back"><button class="icon" data-act="view" data-v="main" aria-label="返回用量">‹</button><div><div class="title">数据来源与价格</div><div class="sub">设备、provider、模型都以 Orca 识别的为准</div></div></div></header>
    ${S.sync.syncing ? `<div class="strip">${syncRows(R, S)}</div>` : ''}${devices(R, S)}${providers(R)}${prices(R, S)}`
}
