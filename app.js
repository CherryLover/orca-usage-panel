// ============================================================================
//  官网第二版的动画和互动。没有依赖，不联网，不记录任何东西
//  规矩：每段动画都有一个不动也成立的终点；开了「减少动态效果」就直接到终点
//
//  同一份代码两处用：网页（整页滚动，面板在 iframe 里）和设计画布的画板（box 自己滚动，面板由 mount 装进去）
//  返回一个收尾函数，画板被拿走时用
// ============================================================================
function startSite(box0, D, mount) {
  const page = box0 === document.documentElement
  const $ = (s, el = box0) => el.querySelector(s), $$ = (s, el = box0) => [...el.querySelectorAll(s)]
  const gone = new AbortController(), eyes = []
  const see = (fn, opt = {}) => { const io = new IntersectionObserver(fn, { root: page ? null : box0, ...opt }); eyes.push(io); return io }
  const high = () => (page ? innerHeight : box0.clientHeight), narrow = (page ? innerWidth : box0.clientWidth) <= 860
  box0.classList.add('js')
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  const clamp = (x) => Math.max(0, Math.min(1, x)), ease = (x) => 1 - (1 - x) ** 3
  const tok = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1).replace('.0', '') + 'M' : Math.round(n / 1e3) + 'K'), usd = (n) => '$' + n.toFixed(2)
  const say = (el, s) => { if (el.textContent !== s) el.textContent = s }

  // 跑 ms 毫秒，每帧给 0..1；返回停下来的函数
  function run(ms, step, done = () => {}) {
    if (still.matches) { step(1); done(); return () => {} }
    let id, t0
    const tick = (t) => { t0 ??= t; const x = clamp((t - t0) / ms); step(x); if (x < 1) id = requestAnimationFrame(tick); else done() }
    id = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(id)
  }
  const once = (el, share, fn) => { const io = see((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); fn() } }, { threshold: share }); io.observe(el) }

  // ---- 首屏：指针走一圈，走到哪个小时，那根柱子就长出来，数字跟着涨 ----
  {
    const box = $('#dial'), hand = $('.hand'), bars = $$('.bars path'), [when, T, U] = ['#hubwhen', '#hubtok', '#hubusd'].map((s) => $(s))
    const sums = D.hours.reduce((a, [t, u]) => [...a, [a.at(-1)[0] + t, a.at(-1)[1] + u]], [[0, 0]]), all = sums.at(-1)
    const top = Math.max(...D.hours.map((h) => h[0]))
    const at = (r, a) => { const q = ((a - 90) * Math.PI) / 180; return `${(150 + r * Math.cos(q)).toFixed(1)} ${(150 + r * Math.sin(q)).toFixed(1)}` }
    const shape = (h, k) => { const r = 62 + 84 * Math.sqrt(D.hours[h][0] / top) * k, a = h * 15 + 1.6, b = h * 15 + 13.4; return `M${at(62, a)}L${at(r, a)}A${r.toFixed(1)} ${r.toFixed(1)} 0 0 1 ${at(r, b)}L${at(62, b)}A62 62 0 0 0 ${at(62, a)}Z` }
    const show = (w, t, u) => { say(when, w); say(T, tok(t)); say(U, usd(u)) }
    const hour = (h) => D.t.clock.replace('{}', h)
    const total = () => show(D.t.whole, ...all)
    let busy = !still.matches
    if (busy) {
      const draw = (x) => {
        const h = x < .14 ? (x / .14) * 9 : 9 + ((x - .14) / .86) * 15 // 夜里没用量，快一点带过去
        bars.forEach((b) => { const i = +b.dataset.h; b.setAttribute('d', shape(i, ease(clamp((h - i) / 1.6)))) })
        hand.style.transform = `rotate(${h * 15}deg)`
        const i = Math.min(23, Math.floor(h)), f = h - i
        show(hour(i), sums[i][0] + D.hours[i][0] * Math.min(1, f), sums[i][1] + D.hours[i][1] * Math.min(1, f))
      }
      draw(0)
      hand.style.opacity = 1
      setTimeout(() => run(3800, draw, () => { bars.forEach((b) => b.setAttribute('d', shape(+b.dataset.h, 1))); hand.style.transition = 'opacity .4s'; hand.style.opacity = 0; total(); busy = false }), 250)
    }
    const pick = (b) => { if (busy) return; box.classList.toggle('pick', !!b); bars.forEach((x) => x.classList.toggle('sel', x === b)); b ? show(hour(b.dataset.h), ...D.hours[b.dataset.h]) : total() }
    box.addEventListener('pointerover', (e) => pick(e.target.closest('.bars path')))
    box.addEventListener('pointerleave', () => pick(null))
    box.addEventListener('click', (e) => pick(e.target.closest('.bars path')))
  }

  // ---- 真面板：快滚到了才加载；左边的问题替你点 ----
  {
    const box = $('#screen'), asks = $$('[data-ask]')
    let frame, ready = false, wait = null
    const send = (i) => { mount ? frame(D.asks[i]) : frame.contentWindow.postMessage(D.asks[i], '*') }
    const up = () => { ready = true; box.classList.remove('loading'); box.classList.add('ready'); if (wait !== null) send(wait) }
    const open = () => {
      if (frame) return
      box.classList.add('loading')
      if (mount) { frame = mount(box); setTimeout(up, 200); return }
      frame = Object.assign(document.createElement('iframe'), { src: box.dataset.src, title: box.dataset.title })
      box.append(frame)
      setTimeout(() => box.classList.remove('loading'), 12000) // 打不开就留着截图，不一直转
    }
    if (!mount) addEventListener('message', (e) => { if (frame && e.source === frame.contentWindow && e.data.ready) up() }, { signal: gone.signal })
    see((es, io) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); open() } }, { rootMargin: '300px' }).observe(box)
    asks.forEach((b, i) => b.addEventListener('click', () => {
      asks.forEach((x) => x.setAttribute('aria-pressed', x === b))
      b.parentNode.scrollTo({ left: b.offsetLeft - (b.parentNode.clientWidth - b.offsetWidth) / 2, behavior: still.matches ? 'auto' : 'smooth' })
      open(); ready ? send(i) : (wait = i)
    }))
  }

  // ---- 100 格 ----
  {
    const cv = $('#grid'), g = cv.getContext('2d'), steps = $$('.steps li'), more = $('.keys .more')
    const COLOR = ['#8e9aef', '#4a57c4', '#28306e', '#e2574c'], N = 455
    const split = (parts) => parts.flatMap((n, k) => Array(n).fill(k))
    const byTok = split([90, 6, 2, 2]), byUsd = split([19, 31, 8, 42])
    let size = 0, now = still.matches ? 0 : -1, goal = 0, live = 0, last = 0
    const fit = () => { const dpr = Math.min(2, devicePixelRatio || 1); size = cv.clientWidth; cv.width = cv.height = size * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0); draw() }
    const box = (x, y, s, r) => { g.beginPath(); g.roundRect(x, y, s, s, r) }
    // p：-1 → 0 出现，0 → 1 从数量变成费用，1 → 2 缩小，补上没有缓存要多付的
    function draw() {
      g.clearRect(0, 0, size, size)
      const p = now, shrink = ease(clamp((p - 1) * 1.6)), big = size / 10, sm = size / 22
      for (let i = 0; i < (p > 1 ? N : 100); i++) {
        const c1 = i % 10, r1 = Math.floor(i / 10), c2 = i % 22, r2 = Math.floor(i / 22), old = i < 100
        const s = old ? big + (sm - big) * shrink : sm
        let x = old ? c1 * big + (c2 * sm - c1 * big) * shrink : c2 * sm, y = old ? r1 * big + (r2 * sm - r1 * big) * shrink : r2 * sm
        const pad = s * .07, side = s - pad * 2
        if (old) {
          const come = ease(clamp((p + 1) * 1.8 - (r1 + c1) * .045)), turn = clamp((p * 1.7 - i * .007)), flip = byTok[i] === byUsd[i] ? 1 : Math.abs(1 - 2 * turn)
          if (!come) continue
          g.fillStyle = COLOR[turn > .5 ? byUsd[i] : byTok[i]]
          const w = side * come; g.save(); g.translate(x + s / 2, y + s / 2); g.scale(Math.max(.03, flip), 1); box(-w / 2, -w / 2, w, w * .18); g.fill(); g.restore()
        } else {
          const come = ease(clamp((p - 1.3) * 2.4 - ((i - 100) / 355) * .68))
          if (!come) continue
          g.globalAlpha = come; g.strokeStyle = COLOR[3]; g.lineWidth = Math.max(1.2, s * .08)
          box(x + pad + 1, y + pad + 1 - (1 - come) * s * 2, side - 2, side * .18); g.stroke(); g.globalAlpha = 1
        }
      }
    }
    const tick = (t) => { const dt = Math.min(50, t - (last || t - 16)); last = t; const d = goal - now; if (Math.abs(d) < .002) { now = goal; draw(); live = last = 0; return } now += Math.sign(d) * Math.min(Math.abs(d), dt * .00133); draw(); live = requestAnimationFrame(tick) }
    const to = (k) => { goal = k; steps.forEach((s, i) => s.classList.toggle('on', i === k)); more.classList.toggle('on', k === 2); if (still.matches) { now = k; draw() } else live ||= requestAnimationFrame(tick) }
    const io = see((es) => es.forEach((e) => { if (e.isIntersecting) to(steps.indexOf(e.target)) }), { rootMargin: narrow ? '-68% 0px -30% 0px' : '-50% 0px -48% 0px' })
    steps[0].classList.add('on')
    once(cv, .3, () => { if (!goal) to(0); steps.forEach((s) => io.observe(s)) })
    const ro = new ResizeObserver(fit); ro.observe(cv); eyes.push(ro)
  }

  // ---- 额度：先用掉的，再是时间，最后是预计 ----
  if (!still.matches) {
    const box = $('#limit'), left = $('#left')
    box.classList.add('wait'); say(left, '100%')
    once($('.gauge'), .6, () => { box.classList.remove('wait'); run(1100, (x) => say(left, Math.round(100 - 52 * ease(x)) + '%')) })
  }

  // ---- 日历：滚到哪亮到哪；点一天看那天 ----
  {
    const cal = $('#cal'), cells = $$('i', cal), out = $('#day'), count = $('#active'), last = cells.length - 1
    const used = D.days.reduce((a, d) => [...a, a.at(-1) + (d[1] ? 1 : 0)], [0])
    let lit = cells.length, sel = -1
    const pick = (i) => {
      cells[sel]?.classList.remove('sel'); sel = Math.max(0, Math.min(last, i)); cells[sel].classList.add('sel')
      const [d, t, u, p] = D.days[sel], m = +d.slice(5, 7), n = +d.slice(8), name = D.t.dates ? `${D.t.dates[m - 1]} ${n}` : `${m} 月 ${n} 日`
      const [a, b, c] = out.children
      say(a, name); say(b, t ? `${tok(t)} · ${usd(u)}` : D.t.rest); say(c, p ? D.t.most.replace('{}', p) : '')
      cal.setAttribute('aria-valuenow', sel + 1); cal.setAttribute('aria-valuetext', out.innerText.replace(/\n/g, ' '))
    }
    if (still.matches) pick(D.best)
    else {
      const from = page ? window : box0
      lit = 0; cells.forEach((c) => c.classList.add('off')); say(count, '0')
      const grow = () => {
        const r = cal.getBoundingClientRect(), b = box0.getBoundingClientRect(), k = page ? 1 : b.height / box0.offsetHeight // 画布会缩放，换回画板自己的尺寸
        const H = high(), top = page ? r.top : (r.top - b.top) / k, p = clamp((H * .92 - top) / (H * .4 + (r.height / k) * .1)), n = Math.round(p * cells.length)
        while (lit < n) cells[lit++].classList.remove('off')
        say(count, String(used[lit]))
        if (lit === cells.length) { from.removeEventListener('scroll', on); if (sel < 0) pick(D.best) }
      }
      let q = 0; const on = () => { q ||= requestAnimationFrame(() => { q = 0; grow() }) }
      from.addEventListener('scroll', on, { passive: true, signal: gone.signal }); grow()
    }
    const hit = (e) => { const c = e.target.closest('i'); if (c && lit === cells.length) pick(+c.dataset.i) }
    cal.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') hit(e) }); cal.addEventListener('click', hit)
    cal.addEventListener('keydown', (e) => { const k = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -7, ArrowRight: 7, Home: -999, End: 999 }[e.key]; if (k) { e.preventDefault(); pick(sel + k) } })
  }

  // ---- 几台电脑：勾上才合进来 ----
  {
    const box = $('#merge'), on = $('#remote'), val = $('#remoteval'), T = $('#sumtok'), U = $('#sumusd'), [[, t1, u1], [, t2, u2]] = D.mach
    let k = 1, stop = () => {}, touched = false
    const set = (v) => {
      on.checked = v; box.classList.toggle('on', v); say(val, v ? val.dataset.on : val.dataset.off)
      const from = k; stop(); stop = run(750, (x) => { k = from + ((v ? 1 : 0) - from) * ease(x); say(T, tok(t1 + t2 * k)); say(U, usd(u1 + u2 * k)) })
    }
    on.addEventListener('change', () => { touched = true; set(on.checked) })
    if (!still.matches) { set(false); once(box, .7, () => setTimeout(() => touched || set(true), 900)) }
  }

  // ---- 分享图 ----
  {
    const box = $('#share'), pics = $$('#deck img'), btns = $$('.kinds button'), cap = $('#cap')
    const show = (k) => { box.dataset.k = k; pics.forEach((p, i) => { p.dataset.p = (i - k + 4) % 4 }); btns.forEach((b, i) => b.setAttribute('aria-pressed', i === k)); say(cap, D.cap[k]) }
    btns.forEach((b, i) => b.addEventListener('click', () => show(i)))
    pics.forEach((p, i) => p.addEventListener('click', () => show(i === +box.dataset.k ? (i + 1) % 4 : i)))
    show(0)
  }
  return () => { gone.abort(); eyes.forEach((e) => e.disconnect()) }
}
if (document.getElementById('data')) startSite(document.documentElement, JSON.parse(document.getElementById('data').textContent))
