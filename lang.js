// 语言：只有打开入口页（英文，data-zh 给出中文页地址）时才自动换，按「上次手动选的 → 浏览器首选语言」
// 直接打开中文页永远不跳走，别人分享的链接打开就是那一页；没有 JS 时靠右上角的链接切换
;(() => {
  const KEY = 'usage-site-lang', self = document.currentScript, zh = self.dataset.zh
  const saved = () => { try { return localStorage.getItem(KEY) } catch { return null } }
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('#other')
    if (a) try { localStorage.setItem(KEY, zh ? 'zh' : 'en') } catch { /* 存不了就只换这一次 */ }
  }, true)
  if (!zh) return
  const to = new URL(zh, location.href)
  if (document.referrer.split(/[?#]/)[0] === to.href) return // 刚从中文页点过来，存不了选择时也不会弹回去
  if ((saved() || navigator.language || '').toLowerCase().startsWith('zh')) location.replace(to.href + location.search + location.hash)
})()
