// ============================================================================
//  分享弹层：周期 → 图 → 费用、等价物两个开关 → 换等价物 → 发到 X 的文字 → 分享 / 保存
//  文字按 X 的算法数长度：中文算 2，链接固定 23，上限 280
// ============================================================================
import { L } from '../../shared/i18n.js'
import { dayLabel, esc, fmtTok, fmtUsd, weekday } from '../core/format.js'
import { goodsList, measure } from '../core/goods.js'
import { CROSS, seg } from '../views/frame.js'
import { CARD, cardSvg, dateAt, nameSize, shareData } from './card.js'
import { goodArt } from './goods.js'
import { picture } from './shapes.js'

export const NAME_MAX = 24
export const TAG = '#VibeCoding' // 预填在文案末尾，用户能删能改
// 预览里的名字是输入框，字号跟图上的一样缩
export const nameFont = (name) => `${((nameSize(name.trim()) / CARD.w) * 100).toFixed(2)}cqw`
const X_MAX = 280
const KINDS = ['1', '7', '30', 'year']

export function xLen(text) {
  const plain = text.replace(/https?:\/\/\S+/g, 'x'.repeat(23))
  return [...plain].reduce((n, c) => n + (c.codePointAt(0) > 0x10ff ? 2 : 1), 0)
}
export const xLeft = (text) => X_MAX - xLen(text)

// 打开时按当前看的范围选周期：看着「全部」就给今年
export const kindFor = (S) => ({ 7: '7', 30: '30', all: 'year' })[S.range] || '1'
// 每次打开、每次换周期，都随机从一句开始。两个开关是记住的；like 是这次单独换的等价物，关掉就忘
const LINES = 6
export const newShare = (S, kind = kindFor(S)) => ({ cost: true, goods: true, ...S.shareShow, ...S.share, kind, line: Math.floor(Math.random() * LINES), text: null, sent: null, busy: false })

// ---- 挑哪一句 ----
// 一个 Token 都没用的时候，只有这几句还说得通
const QUIET = { 1: 5, 7: 2, 30: 0, year: 3 }

// 这个周期的 6 句，现在不合适的那几句是空字符串；位置不变，开关费用时不会跳到别的句子
function linesOf(R, d, { cost, goods }) {
  const usd = cost && d.usd > 0 ? fmtUsd(d.usd) : '', like = goods && d.usd > 0 ? d.like : null
  const week = (i) => weekday(dateAt(R, i))
  const p = {
    day: d.today ? '' : dayLabel(R.days[d.to]), tok: fmtTok(d.total), usd, worth: like ? L.share.worth(like, !usd) : '', goods: like && like.kind !== 'tiny' ? L.share.went(like) : '',
    peak: d.peak, hot: week(d.best), calm: d.at(d.calm) < d.at(d.best) ? week(d.calm) : -1, work: d.work, rest: d.rest, best: dayLabel(R.days[d.best]), year: d.year
  }
  return L.share.lines[d.kind].map((say, i) => (d.total || i === QUIET[d.kind] ? say(p) : ''))
}

// 从 line 往后数，第一句合适的
function lineAt(lines, line) {
  const n = lines.length
  return lines.map((_, i) => (line + i) % n).find((i) => lines[i])
}

export function shareText(R, d, share) {
  const lines = linesOf(R, d, share)
  return `${lines[lineAt(lines, share.line)]}\n\n${L.share.tryIt}${L.share.link}\n${TAG}`
}

// 「换一句」：从正显示的这句往后走一句，跳过的不会让人连着看到同一句
export const nextLine = (R, d, share) => ({ ...share, line: lineAt(linesOf(R, d, share), share.line) + 1, text: null, sent: null })

export const leftText = (text) => L.share.left(xLeft(text))

// ---- 这张图用哪个等价物：默认跟概览，单独换只管这一次；不到 1% 时提一句，点了才换 ----
function likeRow(d, S, span) {
  const h = S.share, w = L.share, own = h.like !== undefined
  const art = (key) => picture('0 0 120 120', goodArt(key))
  const best = measure(d.usd, S, null)
  const cell = (key, x, name, on) => `<button data-act="shareLike" data-v="${esc(key)}" aria-pressed="${on}" class="${on ? 'on' : ''}">${art(x)}<span>${esc(name)}</span></button>`
  const grid = () => `<div class="like-grid">${cell('', measure(d.usd, S).art, w.follow, !own)}${goodsList(S).filter((g) => !g.hidden).map((g) => cell(g.key, g.art, g.name, own && h.like === g.key)).join('')}</div>`
  return `<div class="like" data-key="like"><div class="like-row">${art(d.like.art)}<div><span class="mut">${w.like} · ${own ? w.once : w.follow}</span><b>${esc(d.like.text)}</b></div><button class="more" data-act="shareLikeOpen" aria-expanded="${!!h.likeOpen}">${h.likeOpen ? w.fold : w.change}</button></div>
    ${d.like.kind === 'tiny' && best.key !== d.like.key ? `<div class="like-far"><span>${esc(w.far(span, d.like.one))}</span><button class="btn" data-act="shareLike" data-v="${esc(best.key)}">${esc(w.swap(best.name))}</button></div>` : ''}
    ${h.likeOpen ? grid() : own ? `<button class="more" data-act="shareLike" data-v="">${w.undo}</button>` : ''}${h.cost ? '' : `<div class="mut small">${w.hint}</div>`}</div>`
}

export function shareDialog(R, S, keys, P) {
  const h = S.share
  const d = shareData(R, keys, P, h.kind, S)
  const text = h.text ?? shareText(R, d, h)
  const names = KINDS.map((k) => [k, k === '1' && !d.today && h.kind === '1' ? dayLabel(R.days[d.to]) : L.share.kinds[k]])
  return `<div class="veil" data-key="share" data-act="shareVeil"><div class="sheet rise" role="dialog" aria-modal="true" aria-label="${L.share.title}">
    <div class="row-b"><span class="title">${L.share.title}</span><button class="icon" data-act="shareClose" aria-label="${L.close}">${CROSS}</button></div>
    ${seg(names, h.kind, 'shareKind')}
    <div class="card${h.kind === 'year' ? ' night' : ''}" data-key="card-${h.kind}">${cardSvg(R, d, { cost: h.cost, goods: h.goods })}<input id="sharename" style="font-size:${nameFont(S.shareName)}" data-input="shareName" value="${esc(S.shareName)}" maxlength="${NAME_MAX}" placeholder="${L.share.namePlaceholder}" aria-label="${L.share.name}" title="${L.share.name}" spellcheck="false" autocomplete="off"></div>
    <div class="show"><span class="mut">${L.share.show}</span><label><input type="checkbox" data-act="shareCost" ${h.cost ? 'checked' : ''}> ${L.cost}</label><label><input type="checkbox" data-act="shareGoods" ${h.goods ? 'checked' : ''}> ${L.share.like}</label></div>
    ${h.goods && d.usd > 0 ? likeRow(d, S, names.find(([k]) => k === h.kind)[1]) : ''}
    <div class="group"><div class="row-b"><label class="mut" for="xtext">${L.share.text}</label>${d.total ? `<button class="more" data-act="shareLine">${L.share.another}</button>` : ''}</div>
      <textarea id="xtext" data-input="shareText" rows="7">${esc(text)}</textarea><span id="xleft" class="num mut${xLeft(text) < 0 ? ' warn' : ''}">${leftText(text)}</span></div>
    <div class="send"><button class="x" data-act="shareX" ${h.busy || xLeft(text) < 0 ? 'disabled' : ''}>${h.busy ? L.share.busy : L.share.toX}</button><button class="save" data-act="shareSave" ${h.busy ? 'disabled' : ''}>${L.share.save}</button></div>
    ${h.sent ? `<div role="status" class="small ${h.sent.ok ? 'good' : 'warn'}">${h.sent.text}</div>` : ''}
  </div></div>`
}
