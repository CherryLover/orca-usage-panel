// ============================================================================
//  读取器登记表：key 是 Orca 的 provider id
//  Orca 用过、但这里没有读取器的 provider，会被原样报上去（面板标「还不会读」），不会当成 0
// ============================================================================
import antigravity from './antigravity.mjs'
import claude from './claude.mjs'
import codex from './codex.mjs'
import opencode2 from './opencode2.mjs'
import pi from './pi.mjs'

export const READERS = Object.fromEntries([claude, codex, opencode2, pi, antigravity].map((r) => [r.id, r]))
