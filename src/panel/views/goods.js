// ============================================================================
//  等价物：概览里的入口、概览顶上的消息、等价物页
//  上半页说「用什么衡量」（跟着选的时间走），下半页是勋章（只看累计）；加东西的表单夹在中间
// ============================================================================
import { ICONS, LIMIT, cleanItem } from '../../shared/goods.js'
import { L } from '../../shared/i18n.js'
import { dayLabel, esc, fmtUsd } from '../core/format.js'
import { cash, choice, measure, moneyRate, partOf, tally } from '../core/goods.js'
import { comboKeys, period, total } from '../core/model.js'
import { goodArt } from '../share/goods.js'
import { picture } from '../share/shapes.js'
import { linkFailure, seg } from './frame.js'

const art = (key) => picture('0 0 120 120', goodArt(key))
const stroke = (size, w, body) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`
const PIN = stroke(11, 2.4, '<path d="M9 3h6l-1 7 4 4H6l4-4zM12 14v7"/>')
const TICK = stroke(10, 4, '<path d="M5 13l5 5L20 7"/>')
const GO = stroke(9, 3, '<path d="M9 5l7 7-7 7"/>')
const RAYS = `<svg class="rays" viewBox="0 0 120 120" aria-hidden="true">${Array.from({ length: 12 }, (_, i) => `<path d="M60 3v9" stroke="${['#f0a04b', '#e2574c', '#8fb8ff'][i % 3]}" stroke-width="4" stroke-linecap="round" transform="rotate(${i * 30} 60 60)"/>`).join('')}</svg>`

// ---- 概览里的那一块：整块能点 ----
export function goodsEntry(S, usd) {
  const m = measure(usd, S)
  return `<button class="worth goods-go" data-act="goodsOpen">${art(m.art)}<div><span class="mut">${L.worthCap}</span><b>${esc(m.text)}</b></div><span class="goods-tag${m.pinned ? ' on' : ''}">${m.pinned ? PIN + L.goods.pinned : L.goods.auto}${GO}</span></button>`
}

// ---- 概览顶上的消息：新拿下的只说最贵的那件；更新后第一次只说总数 ----
const NEWS_ACTIONS = () => `<div class="actions"><button class="btn primary" data-act="goodsOpen">${L.goods.look}</button><button class="btn" data-act="goodsSeen">${L.goods.ok}</button></div>`
export function goodsNews(S) {
  if (!S.goods?.set) return ''
  const t = tally(S)
  if (S.goods.intro) {
    return `<div class="news" data-key="goods-intro"><b>${L.goods.intro}</b><span>${L.goods.introSub(t.got.length)}</span>${t.got.length ? `<div class="goods-row">${t.got.map((g) => art(g.art)).join('')}</div>` : ''}${NEWS_ACTIONS()}</div>`
  }
  const fresh = new Set(S.goods.fresh?.[L.goods.shelf])
  const g = t.got.findLast((x) => fresh.has(x.key) && x.one)
  if (!g) return ''
  return `<div class="news goods-won" data-key="goods-${esc(g.key)}"><div class="medal">${RAYS}${art(g.art)}</div><div><b>${esc(L.goods.won(g.one))}</b><span>${L.goods.wonSub(t.got.length)}</span>${NEWS_ACTIONS()}</div></div>`
}

// ---- 等价物页 ----
const dayText = (day, R) => (day.slice(0, 4) === R.today.slice(0, 4) ? dayLabel(day) : L.goods.inYear(day.slice(0, 4), dayLabel(day)))

function tile(g, R, S, top) {
  const w = L.goods, cur = choice(S).pin === g.key, edit = S.arrange
  const when = g.badge && (g.badge.sure ? dayText(g.badge.day, R) : w.by(dayText(g.badge.day, R)))
  const sub = edit && !g.gone ? (g.custom ? `✎ ${w.edit}` : g.hidden ? w.show : w.hide) : when || cash(g.price)
  const tag = edit ? (g.custom ? w.own : '') : cur ? w.using : (S.goodsFresh || []).includes(g.key) ? w.fresh : g.custom ? w.own : ''
  const tone = edit ? '' : cur ? 'use' : tag === w.fresh ? 'fresh' : ''
  const times = !edit && g.badge && g.key === top && g.r >= 2 ? `<em class="times">×${Math.floor(g.r).toLocaleString('en-US')}</em>` : ''
  const act = g.gone ? 'disabled' : `data-act="${!edit ? 'goodsPick' : g.custom ? 'goodsEdit' : 'goodsHide'}" data-v="${esc(g.key)}" aria-pressed="${edit ? g.hidden : cur}"`
  return `<button class="ware${g.badge ? ' got' : ''}${cur ? ' cur' : ''}${g.hidden ? ' off' : ''}" data-key="good:${esc(g.key)}" ${act}><span class="art">${art(g.art)}${g.badge ? `<i class="tick">${TICK}</i>` : ''}${times}</span>${tag ? `<em class="${tone}">${tag}</em>` : ''}<b>${esc(g.name)}</b><span class="mut num">${sub}</span></button>`
}

const goal = (g, name, note) => `<div class="goal">${art(g.art)}<div><div class="row-b"><b class="cut">${esc(name)}</b><b class="num">${partOf(g.r)}</b></div><div class="track"><div class="fill" style="width:${Math.min(100, Math.max(1, g.r * 100)).toFixed(1)}%"></div></div><div class="row-b mut num"><span>${note}</span><span>${L.goods.left(cash(Math.max(0, g.left)))}</span></div></div></div>`

function form(S, usd, cap) {
  const w = L.goods, f = S.goodsForm
  if (!f) return ''
  const { item, bad } = cleanItem(f)
  const field = (k, more) => `<label class="f-${k}"><span>${w.field[k]}</span><input id="good-${k}" data-field="${k}" data-input="goodsField" value="${esc(f[k])}" autocomplete="off" spellcheck="false"${f.tried && bad.includes(k) ? ' aria-invalid="true"' : ''} ${more}></label>`
  const show = measure(usd, { goods: { set: { [w.shelf]: { own: [{ ...item, id: 'own-x', name: item.name || '…', price: item.price || 1 }], hide: {} } } } }, 'own-x')
  return `<section class="goods-form" data-key="form"><h2>${f.id ? w.editTitle : w.addTitle}</h2><div class="mut">${f.id ? w.repriced : w.formSub}</div>
    <div class="fields">${field('name', `maxlength="${LIMIT.name}"`)}${field('price', 'inputmode="decimal" maxlength="14"')}${w.unit ? field('unit', `maxlength="${LIMIT.unit}"`) : ''}</div>
    ${f.tried && bad.length ? `<div class="warn small" role="alert">${bad.map((k) => w.bad[k]).join(L.goods.shelf === 'zh' ? '，' : ', ')}</div>` : ''}
    <div class="group"><span class="mut">${w.icon}</span><div class="goods-icons">${ICONS.map((k) => `<button data-act="goodsIcon" data-v="${k}" aria-pressed="${f.art === k}" class="${f.art === k ? 'on' : ''}" aria-label="${w.icons[k]}" title="${w.icons[k]}">${art(k)}</button>`).join('')}</div></div>
    <div class="group"><span class="mut">${w.preview}</span><div class="worth">${art(f.art)}<div><span class="mut">${cap}</span><b>${item.price ? esc(show.text) : '…'}</b></div></div></div>
    <div class="actions"><button class="btn primary" data-act="goodsSave">${L.save}</button><button class="btn" data-act="goodsCancel">${L.cancel}</button>${f.id ? `<button class="btn" data-act="goodsRemove">${w.remove}</button>` : ''}</div></section>`
}

export function goodsView(R, S, span) {
  const w = L.goods, P = period(R, S), usd = total(R, comboKeys(R, S), P.from, P.to, 'usd')
  const m = measure(usd, S), t = tally(S), set = choice(S), cap = w.cap(span)
  const list = (S.arrange ? t.list : t.open).filter((g) => !g.badge), got = S.arrange ? t.list.filter((g) => g.badge) : t.got
  const built = t.open.filter((g) => !g.custom), hidden = t.list.length - t.open.length
  const mine = t.open.find((g) => g.key === set.pin && !g.badge && g.key !== t.next?.key)
  const tiles = (gs) => gs.map((g) => tile(g, R, S, t.top)).join('')
  const add = S.goodsForm ? '' : set.own.length >= LIMIT.own ? `<div class="mut">${w.full(LIMIT.own)}</div>` : `<button class="ware add" data-key="add" data-act="goodsAdd"><span class="art"><i>+</i></span><b>${w.add}</b><span class="mut">${w.own}</span></button>`
  const lock = !S.goods?.set
  return `<header class="top"><div class="back"><button class="icon" data-act="goodsBack" aria-label="${L.back}">‹</button><div><div class="title">${w.title}</div><div class="sub">${w.sub}</div></div></div><div class="tools"><button class="btn" data-act="goodsArrange" aria-pressed="${!!S.arrange}"${lock ? ' disabled' : ''}>${S.arrange ? w.done : w.arrange}</button></div></header>${linkFailure(S)}
    ${lock || S.goodsError ? `<div class="foot note warn" role="alert">${lock ? w.unavailable : w.failed}</div>` : ''}
    <section><div class="row-b"><h2>${w.how}</h2>${seg([['auto', w.auto], ['pick', w.pick]], m.pinned ? 'pick' : 'auto', 'goodsMode', { slide: true })}</div>
      <div class="worth goods-big">${art(m.art)}<div><span class="mut">${cap}</span><b>${esc(m.text)}</b></div></div><div class="mut">${S.arrange ? w.arrangeSub : w.hint}</div></section>
    <section><div><h2>${w.total}</h2>${t.from ? `<div class="mut num">${w.from(dayText(t.from, R), cash(t.paid), fmtUsd(t.paid / moneyRate()))}</div>` : ''}</div>
      ${t.next ? goal(t.next, t.next.nth ? w.nth(t.next.nth, t.next.one) : t.next.name, w.next) : ''}${mine ? goal({ ...mine, left: mine.price - t.paid }, mine.name, w.yours) : ''}</section>
    ${form(S, usd, cap)}<section class="goods-list">${t.ready ? `<h2>${w.got(built.filter((g) => g.badge).length, built.length)}</h2>${got.length ? `<div class="goods-grid">${tiles(got)}</div>` : `<div class="mut">${w.zero}</div>`}` : `<div class="mut">${L.loading}</div>`}
      ${list.length ? `<h2>${w.ahead(list.length)}</h2>` : ''}<div class="goods-grid">${tiles(list)}${lock ? '' : add}</div>
      <div class="foot">${t.from ? w.rules(dayText(t.from, R)) : ''}${hidden && !S.arrange ? `<div>${w.hidden(hidden)}</div>` : ''}</div></section>`
}
