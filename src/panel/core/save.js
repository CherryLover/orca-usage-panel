// ============================================================================
//  连着改、最后一次为准的保存：一次只有一个请求在路上，后来的排着，只留最新的
//    push(value, wait)  停下 wait 毫秒才存；onFail(saved) 最后一次没存上，回到确实存下的那个
//    pending / version  读设置的往返期间改过，就别拿读回来的旧值盖掉
// ============================================================================
export function createSaver(send, onFail) {
  let saved = null, next = null, timer = null, busy = false
  const saver = {
    version: 0,
    get pending() { return busy || next !== null },
    confirm(value) { saved = value },
    push(value, wait = 0) {
      saver.version++
      next = { value }
      clearTimeout(timer)
      timer = wait ? setTimeout(saver.flush, wait) : null
      if (!wait) saver.flush()
    },
    flush() {
      clearTimeout(timer)
      timer = null
      if (busy || !next) return
      const { value } = next
      next = null
      busy = true
      Promise.resolve().then(() => send(value)).then(() => { saved = value; return true }, () => false).then((ok) => {
        busy = false
        if (next) { if (!timer) saver.flush() } else if (!ok) { saver.version++; onFail(saved) }
      })
    }
  }
  return saver
}
