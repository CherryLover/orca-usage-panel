// ============================================================================
//  设置里的「额度显示 + 额度提醒」：两行放在一起，用同一个「剩余 / 已用」
//    滑块那一块画出来以后归 core/slider.js 管，这里只给第一次的样子
// ============================================================================
import { L } from '../../shared/i18n.js'
import { ALERT_DEFAULT, ALERT_SPAN, alertOf, flipFor, lowOf, quotaModeOf, windowKey } from '../../shared/quota.js'
import { odometer } from '../core/odometer.js'
import { alongOf } from '../core/slider.js'
import { seg } from './frame.js'
import { quotaSwitch } from './quota.js'

const A_DAY = 86400_000
const FRESH_MS = 2 * 3600_000
const MAX_OVER = 3

// 这一期已经过了提醒点的：只看会按比例提醒的那些（一天以上、读数不旧、还没用完、认得出名字）
export function passedLimits(R, at) {
  if (at >= 100) return []
  const found = new Map()
  const off = new Set(R.providers.filter((p) => !p.included).map((p) => p.id))
  for (const q of R.quota) for (const item of q.items) {
    if (item.status !== 'ok' || off.has(item.provider) || R.generatedAt - item.updatedAt > FRESH_MS) continue
    for (const w of item.windows) {
      const short = w.minutes ? w.minutes * 60_000 < A_DAY : w.kind === 'session'
      const nameless = w.kind === 'bucket' && !(w.part || w.name)
      if (short || nameless || w.used < at || w.used >= 100 || (w.resetsAt && w.resetsAt <= R.generatedAt)) continue
      const id = `${item.provider}|${windowKey(w)}` // 几台设备同一个账号只说一次，说用得最多的
      if (!found.has(id) || found.get(id).w.used < w.used) found.set(id, { provider: item.provider, w })
    }
  }
  return [...found.values()].sort((a, b) => b.w.used - a.w.used)
}

const spanWord = (w) => (w.kind === 'monthly' || w.minutes >= 28 * 1440 ? L.quota.monthly : w.kind === 'weekly' || w.kind === 'fableWeekly' || w.minutes === 7 * 1440 ? L.quota.weekly : '')
function overText(R, mode, at) {
  const list = passedLimits(R, at)
  if (!list.length) return ''
  const lines = list.slice(0, MAX_OVER).map(({ provider, w }) => {
    const name = (R.providers.find((p) => p.id === provider) || {}).name || provider
    const part = w.kind === 'fableWeekly' ? 'Fable' : w.part || w.name
    const used = Math.min(99, Math.round(w.used))
    return L.alert.passed(mode, part ? L.limits.part(name, part) : name, spanWord(w), flipFor(mode, used))
  })
  return L.alert.over(lines, list.length)
}

export function sliderState(R, S) {
  const mode = quotaModeOf(S.quotaMode)
  return { used: Number(alertOf(S.alerts.at, S.alerts.last).last), mode, words: L.alert, over: (at) => overText(R, mode, at) }
}

const MARKS = [0, 20, 40, 60, 80, 100].map((x) => `<i style="left:${x}%"></i>`).join('')

function sliderHtml(used, mode) {
  const T = L.alert, x = flipFor(mode, used), low = lowOf(mode), [from, to] = T.ends(mode)
  return `<div class="alert-live" data-own="slider">
    <div class="level" aria-hidden="true"><span class="lead-in">${T.lead[mode]}</span>${odometer(x)}<span class="tail num">${T.tail(mode, used === 100)}</span></div>
    <div><div class="slide" style="--p:${alongOf(mode, x)}"><div class="rail"><div class="bar-on"></div></div><div class="marks">${MARKS}<i class="def" style="left:${alongOf(mode, flipFor(mode, ALERT_DEFAULT)) * 100}%"></i></div><span class="knob"></span><input type="range" min="${low}" max="${low + ALERT_SPAN}" step="any" value="${x}" aria-label="${T.aria[mode]}" aria-valuetext="${T.say(mode, x)}"></div>
    <div class="ends num"><span>${from}</span><span>${to}</span></div></div>
    <div class="fold passed shut"><div><div class="over" role="status"></div></div></div></div>`
}

export function alertSection(S) {
  const T = L.alert, { at, last } = alertOf((S.alerts || {}).at, (S.alerts || {}).last), test = S.alertTest
  const sent = test && !test.busy ? `<div role="status" class="small ${test.ok ? 'good' : 'warn'}">${test.ok ? L.alertSent : L.alertFailed}</div>` : ''
  return `<section id="alerts" class="linked" data-key="alerts"><div class="row-b"><div><b>${L.quota.mode}</b><div class="sub">${T.modeSub}</div></div>${quotaSwitch(S)}</div>${S.modeError ? `<div class="foot warn">${L.modeFailed}</div>` : ''}
    <div class="row-b"><div><b>${T.title}</b><div class="sub">${T.sub}</div></div>${seg([['on', T.on], ['off', T.off]], at === 'off' ? 'off' : 'on', 'alertOn', { slide: true, key: 'alert-on' })}</div>
    ${S.alertError ? `<div role="status" class="foot warn" data-key="alert-error">${T.failed}</div>` : ''}
    <div class="fold main${at === 'off' ? ' shut' : ''}" data-key="alert-fold"><div>${sliderHtml(Number(last), quotaModeOf(S.quotaMode))}
      <div class="foot">${L.alertFoot}</div><button class="btn try" data-act="alertTry"${test && test.busy ? ' disabled' : ''}>${L.alertTry}</button>${sent}</div></div></section>`
}
