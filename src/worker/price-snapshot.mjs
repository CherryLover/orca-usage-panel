// ============================================================================
//  内置价格快照：网络全挂时的最后兜底。取自各家官网（USD / 百万 Token）
//  只放常见模型；别的模型靠联网拉取，或在面板里手动填
// ============================================================================
// 按核对日期分组，面板上显示的是那个模型自己的日期
const CHECKED = {
  '2026-12-20': {
    'claude-fable-5-2': { in: 8, out: 40, cr: 0.2, cw5: 10, cw1h: 16 },
    'claude-fable-5-1': { in: 10, out: 50, cr: 0.25, cw5: 12.5, cw1h: 20 },
    'claude-fable-5': { in: 10, out: 50, cr: 1, cw5: 12.5, cw1h: 20 },
    'claude-opus-5-5': { in: 4, out: 20, cr: 0.2, cw5: 5, cw1h: 8 },
    'claude-opus-5': { in: 5, out: 25, cr: 0.5, cw5: 6.25, cw1h: 10 },
    'claude-opus-4-8': { in: 5, out: 25, cr: 0.5, cw5: 6.25, cw1h: 10 },
    'claude-sonnet-5-5': { in: 2, out: 10, cr: 0.1, cw5: 2.5, cw1h: 4 },
    'claude-sonnet-5': { in: 2, out: 10, cr: 0.2, cw5: 2.5, cw1h: 4 },
    'claude-haiku-5-5': { in: 0.1, out: 0.5, cr: 0.01, cw5: 0.125, cw1h: 0.2 },
    'claude-haiku-4-5': { in: 1, out: 5, cr: 0.1, cw5: 1.25, cw1h: 2 },
    'gpt-6.3-astra': { in: 8, out: 40, cr: 0.4, cw5: null, cw1h: null },
    'gpt-6.2-astra': { in: 8, out: 40, cr: 0.4, cw5: null, cw1h: null },
    'gpt-6.2-sol': { in: 2, out: 10, cr: 0.1, cw5: null, cw1h: null },
    'gpt-5.5': { in: 5, out: 30, cr: 0.5, cw5: null, cw1h: null },
    'gemini-4-neon': { in: 3, out: 15, cr: 0.15, cw5: null, cw1h: null },
    'gemini-4-hydrogen': { in: 1.5, out: 7.5, cr: 0.075, cw5: null, cw1h: null },
    'gemini-4-carbon': { in: 4, out: 20, cr: 0.2, cw5: null, cw1h: null }
  },
  '2026-12-23': {
    // DeepSeek：取自 api-docs.deepseek.com，高峰价；旧名 v4-flash 官方按 Flash 计费
    'deepseek-flash': { in: 0.3, out: 1.2, cr: 0.006, cw5: null, cw1h: null },
    'deepseek-v4-flash': { in: 0.3, out: 1.2, cr: 0.006, cw5: null, cw1h: null },
    'deepseek-v4-pro': { in: 1.32, out: 3.96, cr: 0.044, cw5: null, cw1h: null }
  },
  '2026-12-24': {
    // MiniMax：取自 platform.minimax.io 价格总览，标准价
    'minimax-m4': { in: 0.8, out: 3.1, cr: 0.05, cw5: null, cw1h: null },
    'minimax-m4-highspeed': { in: 1.6, out: 6.2, cr: 0.1, cw5: null, cw1h: null },
    'minimax-m3.1-flash': { in: 0.15, out: 0.6, cr: 0.015, cw5: null, cw1h: null },
    // xAI：取自 docs.x.ai，提示不到 20 万 Token 的那一档
    'grok-4.7': { in: 2, out: 6, cr: 0.5, cw5: null, cw1h: null },
    'grok-4.6': { in: 2, out: 6, cr: 0.5, cw5: null, cw1h: null },
    'grok-4.5': { in: 2, out: 6, cr: 0.3, cw5: null, cw1h: null },
    // OpenCode 限时免费模型，取自 models.dev
    'minimax-m3.1-flash-free': { in: 0, out: 0, cr: 0, cw5: null, cw1h: null },
    'deepseek-v4.1-flash-free': { in: 0, out: 0, cr: 0, cw5: null, cw1h: null }
  },
  '2026-12-31': {
    // Google：取自 ai.google.dev/gemini-api/docs/pricing
    'gemini-helium': { in: 1.5, out: 7.5, cr: 0.075, cw5: null, cw1h: null }
  }
}

export const SNAPSHOT = Object.assign({}, ...Object.values(CHECKED))
export const checkedOn = (id) => Object.keys(CHECKED).find((date) => id in CHECKED[date])
