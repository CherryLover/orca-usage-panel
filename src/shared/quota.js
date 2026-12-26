// 历史和面板用同一个原始窗口名取键，只在写入 HTML 时转义。
export const windowKey = (w) => (w.name ? `${w.kind}:${w.name}` : w.kind)
export const quotaModeOf = (value) => value === 'used' ? 'used' : 'remaining'

// ---- 额度提醒：只存「已用百分比」，50 到 100 的整数，100 是用完时才说；'off' 是关。存成字符串，早先的 80 / 90 / 100 / off 原样能用 ----
export const ALERT_DEFAULT = 80
export const ALERT_SPAN = 50
export const isRatio = (v) => typeof v === 'string' && /^(?:[5-9]\d|100)$/.test(v)
// last 是关掉之前的比例，再打开时用
export const alertOf = (at, last) => {
  const kept = isRatio(at) ? at : isRatio(last) ? last : String(ALERT_DEFAULT)
  return { at: at === 'off' ? 'off' : kept, last: kept }
}

// ---- 「剩余 / 已用」是同一个数的两种说法：剩 20% = 用到 80% ----
export const flipFor = (mode, used) => (mode === 'used' ? used : 100 - used)
export const lowOf = (mode) => (mode === 'used' ? ALERT_SPAN : 0) // 滑块左端显示的数；右端总是大 50
export const nearest = (mode, x) => Math.min(lowOf(mode) + ALERT_SPAN, Math.max(lowOf(mode), Math.round(x)))
