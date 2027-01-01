# Multi-Machine Usage 官网

`gh-pages` 分支，和插件代码（`main`）没有共同历史，发布在 <https://cherrylover.github.io/orca-usage-panel/>。推送后 GitHub Pages 自动更新。

- `index.html` 英文，`zh/index.html` 中文，两页结构一致，改一页就要改另一页
- `styles.css`、`app.js` 两页共用，没有第三方代码，也不联网、不记录访客。改了要同时改两页和 `404.html` 里 `?v=` 后面的值
- `demo/panel.*.html` 是插件 v0.4.4 的面板代码（`main` 的 `panel/index.html`）加虚构数据，时间固定在 2026-12-24 23:40；数据和 `main` 的 `scripts/demo.mjs` 一样，只在 2025 年 12 月多补了几天很轻的用量，让日历有以前的年份可选；刷新、设置、发布这些按钮隐藏了。插件发新版后要重新生成
- 开了系统的「减少动态效果」就直接显示动画的最后一格；关掉 JavaScript 也能读完全部内容
- `img/` 里的用量都是虚构的演示数据，不要放真实截图；`step1`、`step2` 截自 Orca 官网的插件页
- `fonts/` 是 [Geist](https://github.com/vercel/geist-font)，SIL OFL 1.1，见 `fonts/OFL.txt`
- 功能、测试范围和联网说明要和 `main` 的 README 一致
