# orca-usage-panel · Multi-Machine Usage（多设备用量）

Orca 插件：把本机和用户开启的远程设备的 Token 用量合进右侧边栏一个面板，状态栏显示今天的量，额度快用完时发通知。

## 核心原则

**不写死 provider / 模型。** 每台机器先问 Orca（会话记录、模型目录）用过哪些 provider，再找读取器去读各家原生记录。
没有读取器的（Orca 用过的，或 `collect/unread.mjs` 发现留有会话文件的）报成 `no-reader`，面板上写明工具和设备，不当成 0。
`unread.mjs` 只看文件在不在和修改时间，不打开；路径必须有 Orca 源码或实测依据，加一条就同步改两份 README。
同一个工具在 Orca 里有两个 id 的（`opencode2` 和 `opencode`）：采集时按读取器的 `aliases` 归到一个；以前存下的摘要由 `report.mjs` 的 `SAME_TOOL` 并。

**远程设备和本机 WSL 默认关闭。** 只有 storage 的 `remotes` 里明确开启过的设备，才会开终端、写文件、运行采集脚本。
旧版本留下的数据、新配对的环境都不算同意（`test/consent.test.mjs` 守着这条）。动到读写路径时同步改 README 的「读写哪些文件」。

**一个坏文件只丢它自己。** 没权限、失效的链接、解析器抛错、超大文件，都只影响那一个：`main.mjs` 的 `readFile` 接住，沿用上次读到的，缓存里的大小和偏移不动，下次从原来的位置再试。
算进「少了几个」（`lost`，同一工具原因不止一种时只说读不出来）；列出来以后被删的直接跳过，不算。读取器读不了就抛错，别返回空的当 0。文件分块读，只在换行处切（`test/badfiles.test.mjs` 守着）。

**历史只增不减。** 原始记录会被各家工具清掉，所以每次采完把「天 × provider」并进历史（先在内存，按下面的节拍写进 storage 的 `history.<设备>.<月>`）。
合并时整组比总量、留大的那组，不逐格取最大（换时区时同一批 Token 会落到别的小时，逐格取会算两遍）。
读不出来的月份不写，免得拿半份盖掉完整的（`test/history.test.mjs` 守着）。

**重算得出来的攒着写，重算不出来的马上写。** Orca 每写一个键都重写整份 storage.json，采集缓存也是整份重写，以前 agent 每跑完一轮就写一遍，用得多的人一天要写好几 GB。
- 攒着写（内存里总是最新的，面板、状态栏、提醒都从内存拿）：采集缓存、`machines`、`sessions.*`、`history.*`。启动后第一次同步完写，之后离上次写满 15 分钟的那次同步才写，没变不写（`machines` 里只有时间变了也不写），停用和退出时补写。
- 马上写：其余所有键。设置、手动价格、`remotes`、`goods`、`badges`、`quota`（额度往期）、`alerts` 都算不回来。新加的键拿不准就归这类。
- 例外，不等 15 分钟：刚开启的远程设备第一次读完；还没写下去的用量，原始记录却没了（`history.merge` 返回 true）；移除设备；历史上次没存上，又点了刷新。
- 缓存里每个文件的偏移和数字在同一份 JSON 里，先写 `.tmp` 再改名；历史每次从完整的记录合并。所以停在哪一步，重启后都不漏不重。唯一会丢的：没写下去就被强行结束，而原始记录在重启前也被删了。
- Orca 停插件时只等 2 秒就强杀，所以 `stop()` 不等正在读的那一轮；先写缓存，它不经过 Orca。远程的采集脚本每次是新进程，照旧读完就写。
入口是 `index.mjs` 的 `writeDown`，别绕过它直接写这几个键（`test/fewer-writes.test.mjs` 守着）。

**额度只带走白名单里的数字。** `orca account list --json` 的返回里有账号邮箱和 ID，`collect/quota.mjs` 在那台机器上就只挑
provider、状态、失败代号、窗口、百分比、重置时间；出错只给代号。不带 refresh 参数，不读凭据（`test/quota.test.mjs` 守着）。
分模型的额度（Antigravity 的 Gemini 一组、Claude/GPT 一组，Claude 的 Fable）各算各的。同一个分项有两套键，别混用：
额度页和往期照来源的原名显示、按 `shared/quota.js` 的 `windowKey`（kind + 原名）存取，改了它已存的往期就对不上；
提醒按 `worker/limits.mjs` 的 `alertKey`（组的编号 + 窗口长短），不跟着文案变。认不出名字的分项只在额度页列出来，不拿去提醒。
Fable 用完别的模型还能用，账号的用完 Fable 也用不了；提醒的说法都在 `worker/limits.mjs`（谁、哪段时间、还有什么能用）。
额度页有「剩余 / 已用」两种看法（storage: `quotaMode`），风险四级按预测的用量分，两种看法结论一致；还不能预测时按已用多少分（同样 85 / 100）；读数超过 2 小时不预测、不分级，只有这一期已经用完的照说。
额度跟着账号走，按「设备 + provider」各显示各的，绝不相加；没有额度的说原因，不当成 0；前几期只画自己记到的。

**提醒宁可少说，不说错。** 比例只存「已用百分比」（storage: `alertAt`，50–100 的整数字符串，`off` 是关；`alertLast` 是关掉前的比例）。
「剩余 / 已用」只是说法，跟着 `quotaMode`，切换不改提醒点。每个额度的每一期记成一个 track（storage: `alerts`），同一期同一比例只说一次，先记再发，发失败才撤回。
第一次读到、换比例、关掉期间都只悄悄记下（told = 0），不补发；换比例时连读数旧的设备一起记，先记下再存比例，但不碰「用完」那一条；重置要等到读到新一期、而且那一期真说过才说；超过 2 小时的读数不算。
认同一个额度靠「来源 + 种类 + 重置时间相差不到 5 分钟」，不读账号；同一台设备上允许漂 1 小时。规则逐条守在 `test/alerts.test.mjs`。
通知在同步结束、面板已经收到新数据之后才发，不等它。`notifications:show` 只用来说额度。

**勋章拿到就不收回，日期不装准。** 等价物有两笔账：用哪一样衡量跟着选的时间走（`core/goods.js` 的 `measure`）；勋章只看累计，由 worker 按全部历史算（不受面板 400 天限制），拿到时连日期、名字、价格一起存进 `badges`，面板只照存的显示。
各设备都读过一轮、历史每个月都读得出来才评判；日期只有「一直在看着、亲眼看到够了」才算准，其余一律写「某天前」（规则在 `worker/badges.mjs` 顶部）。累计按现在计入的设备算，移除设备会变小。`badges`、`goods` 的键在却读不出来就不写，免得盖掉。
中英文两套清单的选择、自己加的、勋章各记各的（storage: `goods`、`badges`）。商品编号发布后不改、不挪用。自己加的改了价格会重新算，这是唯一会收回的情况。自带商品不能改价、不能藏（藏过，用户说没用，12-29 去掉了）。都守在 `test/badges.test.mjs`。

**同一批记录只算一遍，宁可不合并。** 一台机器在 Orca 里可能有两个编号（重新配对、配对了两次），以前两边都算，总数翻倍。
只看记录、不看名字：某一天有 3 格以上（同一小时、来源、模型，五类 Token 全一样，输出 ≥ 200）对得上才算认出来；九成以上的「天 × 来源」对得上就整台并过去，否则（克隆的系统）只去掉一样的那几天。
规则只在 `worker/twins.mjs`，`index.mjs` 的 `withRows()` 之后全是去过重的行：报表、状态栏、勋章累计都从那里拿，别另算。并过去的编号 `twin` 指着留下的那个，面板数设备用 `countedMachines`。

**分享图上没有设备、项目、会话名，也没有网址。** 只有用量、费用和等价物（两个开关，storage: `shareShow`；关掉费用时图和文字都不能出现金额）、插件名和自己写的名字（`test/views.test.mjs` 守着）。
网址加过又去掉了：太长，图不干净（用户 2026-12-26 定），只留在发到 X 的文字里，别加回图上。底部左边是插件名，名字在右边。
复制没成功就说没成功。

**界面文案只写在 `src/shared/i18n.js`。** 中英两套键一一对应，视图里不写死文字（`test/i18n.test.mjs` 守着）；worker 抛的错误用代号，由面板翻译。
语言 = 设置里手选的 zh / en，选 auto 时跟随 Orca。正本在 storage 的 `lang`；`locale` 是面板打开时报上来的 Orca 语言（worker 自己问不到）。
清单（名字、描述、标签）只支持一种语言，用英文；只有描述后面接一句中文，给中文用户搜。
描述管着别人搜不搜得到：Orca 里搜插件是拿整句搜索词在名字、描述、作者、编号、类别里找一模一样的一段，不拆词；卡片只显示前两行。要保住的词守在 `test/build.test.mjs`，说法必须和实际功能一致。
安装只推荐从插件页装，Orca 只自动更新从那里装的；Git 地址装只写在 README 的「开发和排错」。插件 id 和仓库名不能改：改了目录会当成新插件，已安装的收不到更新。README.md 英文、README.zh-CN.md 中文，要一起改。

## 数据流

```
worker (Orca 主机, Node 24)
  ├─ machines.mjs   设备 = 本机 + `orca host list --include-wsl` 里的远程环境和 WSL（旧版 Orca 退回 `orca environment list`）；名字照 Orca
  ├─ 本机：collect/main.mjs 直接 import
  ├─ 已开启的远程：channel.mjs 调 Orca 自己的 CLI（`orca terminal create/read/close --environment`）
  │        在那台的第一个工作区开后台终端，敲一行 `printf <b64> | base64 -d | sh`
  │        → 用 ~/.orca-remote 的 Node 跑采集脚本 → gzip+base64 分页打印 → 按游标读回
  │        Windows 远程走 PowerShell：脚本用 `terminal send` 分片送过去；最多同时读 3 台
  │        （插件宿主 API 的 workspace.list / terminal.* 只看得到本机运行时，够不着配对环境）
  ├─ history.mjs    各机「天 × 小时 × provider × 模型」「天 × 项目」并进历史，15 分钟写一次盘；报表读的是历史 ∪ 这次读到的
  ├─ quota-history.mjs  每个额度窗口按期记最高百分比，留 12 期
  ├─ alerts.mjs     额度提醒：读数 → 归到某一期 → 说过没有 → 夜里等不等 → 合成一条通知
  ├─ open-panel.mjs 点「今日」：用 `orca plugin open` 切到我们的面板（插件接口里没有这个，也不为它多要权限）
  ├─ clipboard.mjs  分享图：面板分片送来 PNG → 临时文件 → 系统自带命令放进剪贴板（Linux 先由 linux-display.mjs 找到桌面）
  ├─ prices.mjs     手动 > 官网(Anthropic/OpenAI/Google/DeepSeek/xAI) > LiteLLM/models.dev > 内置快照
  ├─ updates.mjs    每 6 小时问一次 GitHub 有没有新的正式版；只提醒，不下载；地址自己拼，不用返回里的
  └─ report.mjs     各机摘要 + 价格 → 面板数据集
panel (iframe)      只做展示与筛选，plugin.request / plugin.on 和 worker 说话
  S（状态）→ period() + comboKeys() → 三个页签 → HTML 字符串 → dom.js 原地修补
  概览、活动、分享读同一段时间、同一组 keys；额度不受筛选影响
  打开 X 和 GitHub 用 shell.openExternal，存图用 files.saveAs：都不用额外权限，但要在用户点击之后很快调用
```

## 目录

```
orca-plugin.json        清单：trusted-worker；storage:own、agent:read、notifications:show；一个状态栏项 today
CONTRIBUTING.md         给外部贡献者的规则；.github/ISSUE_TEMPLATE 两个模板（保留空白 issue，面板的「反馈」用它预填）
scripts/build.mjs       采集端打包成 src/worker/collector.cjs（明文，送去远程时才压缩）；面板内联成 panel/index.html
src/collect/            在每台机器上跑；只用 Node 内置模块
  main.mjs              入口：问 Orca → 读取器 → 按文件缓存增量读（`later` 时先放内存，`flushCache` 写盘）→ 去重 → 天×小时×provider×模型，另有天×项目
  unread.mjs            哪些工具有会话文件但还不会读（只 stat，不打开）
  orca-cli.mjs          找到并调用 Orca 自己的 CLI（worker 也用它）。Linux 桌面版叫 orca-ide，绝不退到裸 orca（GNOME 读屏软件）；叫 orca 的只信远程运行时的 …/cli/bin/orca
  quota.mjs             跑 `orca account list`，按白名单挑额度数字
  orca-db.mjs           Orca 数据目录：会话记录（provider/模型/会话名/账号目录/原生 id）、模型目录、Bot 链
  cli.mjs               远程入口：run / page，带 nonce 的分页标记
  zstd.mjs              解压 .zst / .zstd：Node 自带的 → 系统 zstd 命令 → 都没有就报 no-zstd
  util.mjs              SQLite 拷贝只读（withDb 读不了当没有；withSnapshot 读不了会报 bad-db）、递归列文件、分块增量读行
  readers/              一个 provider 一个文件，index.mjs 登记（key = Orca provider id）
src/shared/i18n.js      中英文案、语言判断；面板和 worker（状态栏）共用
src/shared/goods.js     等价物的商品（带编号）、售价、汇率；用户设置的校验、清单合并；发版前按「等价物」一节复查
src/shared/cost.js      价格 → 费用公式；五类 Token 的顺序 [输入, 输出, 缓存读, 缓存写5m, 缓存写1h] 全仓库一致
src/shared/quota.js     额度页和往期共用的键、剩余 / 已用、提醒的比例（校验、剩余和已用互换）
src/worker/
  index.mjs             组合根：同步调度（启动 / 15 分钟 / 手动 / 本机 agent 完成）、写盘的节拍、面板接口、状态栏
  machines.mjs          设备发现与命名
  channel.mjs           Orca CLI 终端通道；传输可替换（测试用真 sh）
  prices.mjs            价格表（storage: prices.fetched / prices.manual）
  price-sources.mjs     各价格源解析
  price-snapshot.mjs    内置快照
  report.mjs            合并成面板数据集
  history.mjs           历史：分组、合并、按月读写；最新的和已落盘的分开记
  quota-history.mjs     额度的历史（storage: quota）
  twins.mjs             同一台机器的两个编号：认出来、并到一起（总数的唯一入口）
  badges.mjs            累计费用、勋章的评判和存档（storage: badges）
  alerts.mjs            额度提醒的规则、措辞和发送（storage: alerts、alertAt、alertLast）
  limits.mjs            提醒用的算法：认哪一项额度、几点用完、还有什么能用、时间写法
  open-panel.mjs        点「今日」打开面板
  clipboard.mjs         图片进系统剪贴板（osascript / powershell / wl-copy、xclip）
  linux-display.mjs     Orca 不传 DISPLAY 等变量，按套接字和属主补上
  storage.mjs           插件存储：单 key 限 256 KB，超过 16 KB 就 gzip、还大就分片，两组轮换保证写断了也不丢
  updates.mjs           新版本提醒（storage: update）；跟着 15 分钟的同步节拍问，到没到点自己看
  rpc.mjs               面板应答：限 1 万个对象，超了转 JSON 或分片（面板 request() 拼回）
  collector.cjs         生成文件，勿手改
src/panel/              构建时按 build.mjs 里的顺序拼成一个脚本，所以顶层名字不能重复、常量要先于使用者
  app.js                控制器：状态 S、向 worker 要数据、data-act 委托
  core/                 不认识具体页面：format 格式、model 数据运算、goods 等价物怎么写和累计拿下了哪些、insight 结论/关怀该说哪句、dom 修补 + 数字滚动 + 悬停详情；提醒滑块：slider 交互、motion 时间线、odometer 逐位进位的数字、save 连着存时最后一次为准
                        滑块那一块带 `data-own`，重绘时 dom 不碰它，位置和文字只由 slider.js 改；新值经 sync() 交给它，正拖着就等松手
  views/                页签和设置：frame 外壳与小件、filters 筛选区、goods 等价物（概览入口、消息、整页）、overview、activity、sessions、quota、alerts 额度显示和提醒、settings、main 组装
  share/                shapes 画图小件、goods + rides + generic 等价物插画（日常物件 / 车船飞机 / 自己加东西用的通用图标）、care 5 张关怀、card 分享图 SVG、dialog 弹层、挑哪句文案、文案长度、deliver 送出去
test/                   units（解析、分页、费用）+ badfiles（坏文件只丢自己、分块读、超过 512 MB）+ readers（dsh、Claude 去重、漏统计提示、DeepSeek 价格）+ opencode（新旧表、-wal、分叉、读取失败）+ grok（分叉、子代理、xAI 价格）+ hermes（新旧库、差额、算在哪天）+ gemini（新旧文件、重写的消息）+ history（历史）+ fewer-writes（多久写一次盘、哪些马上写、中途被关掉不漏不重）+ quota（额度白名单）+ alerts（额度提醒、状态栏提示、点击打开面板）+ clipboard（剪贴板）+ limits（存储 / 应答 / 分页上限）
                        + views（结论、关怀、年历、额度页、分享）+ panel（运行面板成品、模拟点击）+ i18n（中英文案一致、不漏翻）
                        + startup（启动时的读取状态、反馈链接）+ firstopen（没选过时看哪一段、年初的日历、从来没有用量）+ slider（进位、换算、连着存、拖动中来新值）+ refresh（真浏览器里刷新不闪、不位移，拖动中重绘不打断，要 CHROME_BIN，没设就跳过）+ channel（Windows 远程通道）+ limits（应答的对象数）+ badges（等价物和勋章）+ twins（同一台机器的两个编号，和不该合并的反例）+ updates（新版本提醒、GitHub 入口）+ consent（远程默认关闭）+ build（提交的产物和源码一致）+ e2e（假宿主，真采集，真 sh 通道）
.gstack/pregate.json     提交前检查：src/panel 挪走的旧文件由哪些测试接着守
scripts/demo.mjs        虚构数据的演示页，README 截图用
images/                 README 截图（演示数据，*.zh.png 是中文版）；hero*.png 是 README 主图；store/ 是官网插件页的图标、封面、截图，写在清单里，随版本 tag 生效（Orca 限制：封面和截图 ≤1 / 1.5 MB，说明 ≤120 字符，alt ≤160）
```

## 开发

- 构建：`node scripts/build.mjs`（需要 Node ≥ 22.15；本机用 `~/.orca-remote/runtimes/*/bin/node`）
- 测试：`node --test test/*.test.mjs`（同样需要 Node ≥ 22.15：测试数据要用自带的 zstd 压缩。22.18、24.11 自带的整文件解压只解第一帧、截断不报错，`zstd.mjs` 自检后改用系统的 `zstd` 命令，所以这些版本上还要装有它；24.22.1 起不需要。实测通过：22.18.0、24.11.0、24.22.1、24.22.3、24.24.0、26.13.1、26.15.1）
- 在 Orca 里加载：`orca plugin dev watch <插件目录> --check --json`（首次需在 Orca 里批准）

## 口径

- **今天比平时**：今天到现在，比前 7 天每天到同一钟点的平均（`model.js` 的 `totalByNow`）。正在过的小时按过了几分算；连不上的设备两边都只算到它上次同步。
  所有来源和历史都带小时，不会缺；Antigravity 的小时是推出来的。记录不够 7 天、平时到这时还不到一天的一成，就不比。
  过去某一天仍按整天比；关怀里「干了不少活」按整天比，免得上午就说。
- Claude 同一条消息写多行：数字取输出最大的那行，时间取第一次出现的那行（换天会让历史两天各算一次）
- Codex 会把闲置的会话压成 `.jsonl.zst`：同名的只读一份，原文件优先，除非压缩的那份更新；解不开的不算进来，在面板底部说明。分叉子会话或分页续接分卷的首条 `token_count` 若带着继承来的累计基线，首条只计 `last_token_usage`
- dsh 的分叉、子会话会整段抄父会话的记录：按消息 id 去重，算在先建的会话上；压缩上下文的请求也算用量
- OpenCode 新旧两套表会并存（升级后旧表原样留着）：同一消息 id 以新表为准。分叉把消息连用量抄进新会话、换新 id：
  创建时间（毫秒）+ 模型 + 各类 Token 都相同就是抄来的，只算原来那份；有父会话的子会话不可能是分叉，一律照算
- OpenCode 起标题的请求只记在会话总数里、没有自己的时间，不算进来，所以会比 Orca 的会话总数略少
- OpenCode 先写 `-wal`，缓存要连它的大小和时间一起比；读库失败沿用上次的数字并提示，不当成 0
- Grok 按轮记用量：输入含缓存，输出含推理。分叉抄来的按 prompt_id 去重。子代理在派它的那一轮里做完的，已经并进父会话那一轮，
  从子会话里去掉；后台跑、那一轮结束后才做完的没有并，照算。压缩上下文的请求 Grok 自己不记，所以会略少。
  自带的费用按订阅折过，不用；`~/.grok/agent-host*`（桌面版）没有样本，不读
- Hermes 只有累计值：每个会话 × 模型整份算在开始用的那天，不跟着往后挪，否则历史里两天各留一份。它默认每天清晨开新会话，跨天的少
- Gemini CLI 四项（input、output、thoughts、tool）加起来是总数，input 含缓存；同一条消息会写多次，按 id 留最后一次；退回的照算
- Kiro 不做：`~/.kiro` 和 kiro-cli 的库里 Token 数一律是 0，只有 credits 和上下文占比，换算不出 Token
- xAI 提示到 20 万 Token 换贵一倍的档，价格表只有一格，取便宜的那档；`grok-4.x-build` 官方没有单独标价，套 `grok-4.x`
- DeepSeek 分高峰 / 空闲两档，价格表只有一格，取高峰价，空闲时段会偏高

## 等价物

`src/shared/goods.js`：中英文各一套真实商品（17 / 22 档），不是互相翻译。中文先按 `CNY_PER_USD` 把费用换成人民币，再和国内售价比；英文直接按美元。
选品看有没有互联网记忆；只写商品名，插图只画这类东西的样子，不画标志、不画品牌角色。相邻两档不超过 4 倍。没有统一官方价的（咖啡、电影票）不选。

**每次发版前复查**（价格写死，不联网）：
1. 汇率：[外汇交易中心中间价](https://www.chinamoney.com.cn/chinese/bkccpr/)，改 `CNY_PER_USD` 和旁边的日期。
2. 逐条打开下面的来源核对，改 `goods.js` 和这里；顺序必须从便宜到贵（测试守着）。
3. 换了商品：用新编号，旧编号别再用；在 `share/goods.js` 或 `share/rides.js` 补图，跑 `test/views.test.mjs`（名字太长、没有图、挤成一档都会失败）。

2026-12-24 逐条核对过；2027-01-01 发 0.4.4 前复查：汇率换成 2026-12-31 的 6.6988（元旦不公布，取最近一天），39 样的来源全部重新打开，价格都没变。肯德基 V50：[游民星空](https://www.gamersky.com/news/202608/2192833.shtml) 说 2026 年 8 月的套餐仍是 50 元，49.99 是用户定的写法。Stanley 官网这次打开了，40 oz 标 $50；12-29 时多家零售商标成 $45（Target、SCHEELS、[DealNews](https://www.dealnews.com/products/Stanley-1913/Stanley-40-oz-H2-0-Flowstate-Quencher-Tumbler/538750.html)），这次没再查，要不要改等用户定：

| 中文 | 售价 | 口径 | 来源 |
| --- | --- | --- | --- |
| B站大会员 | ¥15 | 连续包月价，B站自己写在应用页上；单月价没查到现行官方数 | [App Store](https://apps.apple.com/cn/app/id736536022) |
| 肯德基 V50 | ¥49.99 | 按 49.99 算；官方限量「V我50」套餐卖 50 元（4 块原味鸡加 6 个蛋挞），现价没查到 | [界面新闻](https://www.jiemian.com/article/9002820.html) |
| 海底捞 | ¥97 | 不是标价，是 2026 中期财报的人均消费 | [新京报](https://www.bjnews.com.cn/detail/1787656134129519.html) |
| 山姆会员 | ¥260 | 普通会员一年的年费 | [新京报](https://www.bjnews.com.cn/detail/1797411295169744.html) |
| 上海迪士尼门票 | ¥475 | 平日成人票，最低一档；最高 799 | [澎湃新闻](https://www.thepaper.cn/newsDetail_forward_31470505) |
| AirPods 5 | ¥999 | 不带无线充电盒 | [Apple 官网](https://www.apple.com.cn/shop/buy-airpods/airpods-5) |
| iPad | ¥3,799 | 起售价 | [Apple 官网](https://www.apple.com.cn/shop/buy-ipad) |
| iPhone 17 | ¥6,799 | 起售价 | [Apple 官网](https://www.apple.com.cn/shop/buy-iphone) |
| MacBook Pro | ¥15,999 | 起售价 | [Apple 官网](https://www.apple.com.cn/shop/buy-mac/macbook-pro) |
| 张雪 820RR | ¥43,800 | 820RR 标准版起售价，不含上牌保险 | [IT之家](https://www.ithome.com/0/936/011.htm) |
| 五菱宏光 | ¥54,800 | 新款家族起售价 | [汽车之家](https://www.autohome.com.cn/2139/) |
| 宇树 G1 机器人 | ¥85,000 | 官网起售价 | [宇树官网](https://www.unitree.com/cn/g1) |
| 小米 SU7 | ¥219,900 | 新一代标准版起售价；小米官网打不开价格 | [新浪科技](https://finance.sina.cn/tech/2026-03-19/detail-inhrpwvq4535774.d.html?vt=4) |
| 问界 M9 | ¥479,800 | 新一代官方建议零售价起 | [新华网](https://www.news.cn/auto/20260528/fb89200cdf874b5fa7cd299a667c3b01/c.html) |
| 仰望 U8 | ¥1,008,000 | 2026 款起售价 | [汽车之家](https://www.autohome.com.cn/news/202603/1312788.html) |
| 亿航 EH216-S | ¥2,390,000 | 2024-04 起的官方指导价，没查到之后调过价 | [界面新闻](https://www.jiemian.com/article/10930884.html) |
| 法拉利 12Cilindri | ¥5,988,000 | Coupe 国内指导价 | [汽车之家](https://www.autohome.com.cn/news/202406/1297436.html) |

| 英文 | 售价 | 口径 | 来源 |
| --- | --- | --- | --- |
| Costco hot dog | $1.50 | 热狗加汽水，1985 年起没涨过 | [Fortune](https://fortune.com/2026/03/21/costco-hot-dog-price-1-50-ceo-confirms/) |
| Costco rotisserie chicken | $4.99 | 仓库店价，Costco 官网不标 | [Good Morning America](https://goodmorningamerica.com/food/story/rotisserie-chicken-protein-grocery-store-prices-134198428) |
| month of Spotify Premium | $12.99 | 个人版月费 | [Spotify](https://www.spotify.com/us/premium/) |
| month of Netflix Premium | $26.99 | 最高档月费 | [Netflix](https://help.netflix.com/en/node/24926) |
| Stanley Quencher | $50 | 40 oz 标价，个别颜色在打折 | [Stanley](https://www.stanley1913.com/products/adventure-quencher-travel-tumbler-40-oz) |
| pair of Air Force 1s | $115 | Air Force 1 '07 标价 | [Nike](https://www.nike.com/t/air-force-1-07-mens-shoes-jBrhbr/CW2288-111) |
| pair of AirPods Pro | $249 | AirPods Pro 3 | [Apple](https://www.apple.com/shop/buy-airpods/airpods-pro-3) |
| Nintendo Switch 2 | $499.99 | 单机价 | [Nintendo](https://www.nintendo.com/us/store/products/nintendo-switch-2-system-123669/) |
| iPhone 18 Pro | $1,199 | 起售价 | [Apple](https://www.apple.com/shop/buy-iphone) |
| MacBook Pro | $1,999 | 起售价 | [Apple](https://www.apple.com/shop/buy-mac/macbook-pro) |
| Honda Grom | $3,599 | 2026 款标价，不含运费 | [Motorcycle.com](https://www.motorcycle.com/specs/honda/standard/2026/grom/base/detail.html) |
| Vespa Primavera | $5,799 | 2027 款 150 标价，不含运费 | [Motorcycle.com](https://www.motorcycle.com/specs/vespa/scooter/2027/primavera/150/detail.html) |
| Harley Nightster | $9,999 | 2027 款标价，不含运费 | [Harley-Davidson](https://www.harley-davidson.com/us/en/motorcycles/nightster.html) |
| Toyota Corolla | $23,325 | 起售标价，不含运费 | [Toyota](https://www.toyota.com/corolla/) |
| Tesla Model 3 | $38,630 | 2027 款起价；特斯拉官网拦截，没能核对 | [Car and Driver](https://www.caranddriver.com/tesla/model-3) |
| Rivian R1T | $79,990 | 2027 款起价，不含运费 | [Rivian](https://rivian.com/r1t) |
| Porsche 911 | $137,850 | 2027 款起价；保时捷官网拦截，没能核对 | [Car and Driver](https://www.caranddriver.com/porsche/911) |
| Airstream Classic | $198,400 | 起价 | [Airstream](https://www.airstream.com/travel-trailers/) |
| Lamborghini Temerario | $386,649 | 起价 | [Car and Driver](https://www.caranddriver.com/lamborghini/temerario) |
| Virgin Galactic seat | $750,000 | 2026 年重新开卖的票价 | [The Register](https://www.theregister.com/2026/04/01/virgin_galactic_ticket_sales/) |
| McLaren W1 | $2,100,000 | 媒体口径「约 210 万」，另有媒体写 260 万 | [The Drive](https://www.thedrive.com/news/new-2-1-million-mclaren-w1-is-a-rear-drive-hybrid-with-a-great-power-to-weight-ratio) |
| Cirrus Vision Jet | $3,600,000 | G3 基础价，媒体口径「约 360 万」 | [AeroTime](https://www.aerotime.aero/articles/cirrus-vision-jet-g3-launch) |

## 启动

先摆出存着的历史（`ready`），再问 Orca 有哪些设备、逐台读；第一轮读完（`fresh`，失败也算）之前，数字是 0 就显示「正在读取」，不说没用、不评价、不分享 0。

时间段不记忆。用户没点过（`S.range` 是 null）时由 `model.js` 的 `rangeOf` 挑：今天 → 近 7 天 → 近 30 天 → 全部，取第一段有用量的，并用小字说明；今天开始有用量就回到今天。点过就照点的，点了今天就是今天的空页。概览、活动、等价物、分享都从 `period()` 拿，别直接读 `S.range`；状态栏一直是今天（`test/firstopen.test.mjs` 守着）。

从来没有过用量的人不说「歇着」（`overview.js` 的 `startPage`）：有会话文件没读出来就先说这个；发现了不支持的工具就写明是哪个、能去提需求；什么都没有就说支持哪些。
支持列表是报表里的 `supported`，从 `readers/index.mjs` 的登记来，别另写一份。有历史、只是选的那段没用，才说关心的话。

日历默认是「最近一年」（截止今天的 12 个月，`S.year` 是 null），年初才不会几乎全空；上面一排按钮切到自然年：今年总在，以前的年份有用量才列（`model.js` 的 `yearsOf`）。一屏半年，左右滑。下面的天数、最多的一天只数画出来的格子；「连续到今天」只放在最近一年下面。

## 已知的不确定

- Antigravity 用量字段是对照 contextUsage 推出来的（2 输入 / 5 缓存读 / 3 输出 / 9 思考 / 10 工具输入）
- 生成本身没有时间戳，按顺序映射到步骤时间
- 远程环境在 Orca 里没有任何工作区时读不了（Orca 要求远程终端开在工作区里）
- 不带游标的 terminal read 最多返回 ~500 行，必须按游标读
- 历史体积：一台真实机器 90 天约 36 KB（一年约 150 KB / 台）；全随机的极端数据一年 1.2 MB / 台。Orca 给每个插件 5 MB
- OpenCode 新表（session_v2）没有真实数据核对过，照 OpenCode 源码和虚构数据做的；旧表用真实的库逐天核对过
- Windows 只在 Windows Server 2022 + Orca 1.4.321 上用虚构记录试过：四种来源的读取、剪贴板、保存图片、额度命令能调通；远程设备和真实额度没试过。Linux 只在 Ubuntu 24.04 arm64 + X11 + Orca 1.4.321 上用虚构记录试过：四种来源的读取、三个页面、通知、剪贴板、保存图片；真实的 GNOME / KDE 桌面（要 XAUTHORITY 的 X 只用 Xvfb 试过复制）、完整的 Wayland 会话、rpm / AppImage、真实额度和远程设备没试过
- 关怀里的「忙到很晚」按运行 Orca 的这台电脑的时区算
