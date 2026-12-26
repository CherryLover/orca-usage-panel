// 历史和面板用同一个原始窗口名取键，只在写入 HTML 时转义。
export const windowKey = (w) => (w.name ? `${w.kind}:${w.name}` : w.kind)
export const ALERT_AT = ['80', '90', '100', 'off'] // 用到多少时通知
export const quotaModeOf = (value) => value === 'used' ? 'used' : 'remaining'
