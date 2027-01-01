# 多设备用量 · Multi-Machine Usage

[English](README.md) | 简体中文

**在 [Orca](https://www.onorca.dev) 的一个面板里看 AI 用量、费用和额度：Claude Code、Codex、OpenCode、Antigravity 等工具都算。** 各种工具、你开启的几台电脑合成一个总数，额度快用完会提醒，原始记录清掉了历史还在。只有一台电脑也能用。今天的用量常驻状态栏。

Orca 设置里自带一个 **统计和使用情况** 页，能看 Claude Code、Codex、OpenCode 的 Token 和估算费用，Muse Code 只有 Token，一次看一台电脑。这个插件多了：

- **更多工具**：Antigravity、Gemini CLI、Grok Build、Hermes、Pi、DeepSeek Harness 也算进来。（Muse Code 还不支持。）
- **几台电脑一个总数**：你开启的设备都加在一起。
- **历史不丢**：自带的页面按硬盘上还在的记录来算；插件自己存着每天的数字，工具清掉旧记录以后还看得到。

**[从 Orca 官网的插件页安装](https://orca.dev/plugins/cherrylover/orca-usage-panel)**，点 **Open in Orca** 就行。

**[先在网页上试玩](https://cherrylover.github.io/orca-usage-panel/zh/)**：真实的面板，装的是虚构数据，不用安装。

<!-- hero:start -->
<p align="center">
  <a href="https://cherrylover.github.io/orca-usage-panel/zh/"><img src="images/hero.zh.png" alt="AI 花了多少，额度还剩多少：用量面板里今天的 Token、按设备拆分的费用，和 Claude 的剩余额度" width="860"></a>
</p>
<!-- hero:end -->

<sub>截图用的是 `scripts/demo.mjs` 生成的虚构数据。</sub>

## 能看到什么

三个页签：

- **概览**：一句话说清这段时间和之前比怎么样（今天只和前 7 天到同一时刻的平均比）；Token 和费用并排；按设备拆分；这些费用相当于什么（都是真实商品、国内售价，从 B站大会员到法拉利；英文界面另有一套美国的），用哪一样来衡量可以自己定。下面是 Token 构成（缓存读、缓存写、新输入、输出，按数量和按费用各一条）、趋势和模型。
- **活动**：最近一年的日历（一屏半年，可以左右滑；上面的按钮切到某个自然年）、什么时候在用、项目、会话与 Bot。点一天就只看那天。会话能按用量或最近使用排，再点一下反过来；Bot 派出去的会话合并到 Bot 那一行。
- **额度**：在这里或设置页切换「剩余」（默认）和「已用」。每台设备、每个来源分别显示。「剩余」用实心条表示当前余量，竖线表示剩余时间比例，条下写出重置时预计还剩多少。「已用」的竖线表示已过时间比例，实心条右边的浅色斜纹表示预计还要用的部分。周期过了一成开始预测。预计用量不超过 85% 时显示「充裕」，超过 85% 但不超过 100% 时标黄，提示「偏快」。预计用量超过 100% 时标红，提示「预计用完」。实际已用达到 100% 时标红，提示「已耗尽」。还不能预测时，按已用多少来分。读数超过 2 小时就不预测、不分级。没有额度的来源会列出原因，不当成 0。前几期要等插件自己记录到了才会出现。

另外还有：

- **时间和设备筛选**：今天（默认）/ 7 天 / 30 天 / 全部，或者只看某一天。今天还没用的话，打开时先看近 7 天；7 天也没有就近 30 天，再没有就全部。自己选过就按选的来；设备和来源点一下就剔除。概览和活动都跟着变。
- **关怀**：歇着、熬夜、用得多的时候说一句，一天最多一句，设置里能关。
- **等价物**：点概览里的「这些费用相当于」进去。能固定用哪一样衡量，也能加自己的东西和价格。累计费用够买哪一样，那一样就点亮，拿到了不收回；金额按 API 标价折算，不是真实花费。
- **分享**：今天、7 天、30 天、今年各有一张图。图上只有用量、费用和等价物（各有一个开关，等价物还能单独换）和一个能改能清空的名字，没有设备、项目和会话。点「分享到 X」会先复制图片，再打开填好文字的 X（末尾带 `#VibeCoding` 和[官网](https://cherrylover.github.io/orca-usage-panel/zh/)链接），由你自己贴图、自己发出去；也可以把图片存下来。
- **费用**按 API 标价估算，是参考值，不是账单。
- **中英文界面**：默认跟随 Orca 的界面语言（中文以外显示英文），也可以在设置页手动选中文或 English。插件名、侧边栏标签和命令名写在插件清单里，Orca 只支持一种语言，所以固定是英文。
- **额度提醒**：额度剩 20%（设置里拖滑块，从剩 50% 到用完时都行）、用完和重置时，各发一条系统通知，同一期里各说一次。只管一部分模型的额度（Claude 的 Fable，Antigravity 的 Gemini 和 Claude/GPT 两组）各算各的，通知里会写明是哪一个。滑块和通知都跟着额度页的「剩余 / 已用」说。设置里能关。
- **状态栏**：`今日 572M`，悬停看今天的 Token 和估算费用。点一下打开面板，侧边栏正显示别的页也会切过来。
- **新版本**：出了新版，页签下面会多一行，点开看更新了什么。要不要升级由你在 Orca 里决定。

<p align="center">
  <img src="images/panel.zh.png" alt="概览：今天的 Token 和费用、按设备拆分、费用相当于什么、Token 构成" width="380">
  <img src="images/activity.zh.png" alt="活动：最近一年的日历、什么时候在用、项目和会话" width="380">
  <img src="images/share.zh.png" alt="分享：今天用量的图，名字和文字都能改" width="380">
  <img src="images/goods.zh.png" alt="等价物：今天的费用相当于什么、下一件还差多少、累计拿下了哪些" width="380">
  <img src="images/settings.zh.png" alt="数据来源与价格：设备、provider、价格表" width="380">
</p>

## 支持哪些工具

| 工具 | Token 和费用 |
| --- | --- |
| Claude Code | 支持 |
| Codex | 支持，包括被它压缩过的会话 |
| OpenCode | 支持，包括通过它用的 MiniMax 等模型 |
| DeepSeek Harness | 支持 |
| Pi | 支持 |
| Antigravity | 支持，小时是估算的 |
| Grok Build | 支持 |
| Hermes | 支持；它只记每个会话的总数，跨天的会话算在开始用的那天 |
| Gemini CLI | 支持 |
| Kiro | 不支持：它的记录里只有 credits，没有 Token 数 |
| Copilot、Cursor、OpenClaw 等（[完整列表](#读写哪些文件)） | 还不支持；你用过的话，面板会写明没算进来；只用过这些的，打开就会看到现在支持哪些工具，可以直接去提需求 |

额度由 Orca 提供，Orca 能读到哪些账号的额度，这里就显示哪些。想要支持别的工具，[提个 issue](https://github.com/CherryLover/orca-usage-panel/issues/new/choose)。

## 隐私

- **你的记录只读不改**，也不发给任何第三方。
- **远程设备和本机 WSL 实例默认关闭**，本机 WSL 同样按外部环境管理，需要在设置里手动勾选后才会连接。
- **通知只用来说额度**：在你的电脑上生成，由 Orca 弹出。配对了 Orca 手机端的，Orca 会把它也转到手机上。
- **插件自己只发起两种联网请求**：每天拉一次公开价格表，每 6 小时查一次新版本。都不带你的用量、设备名和账号。
- **账号邮箱和 ID 在读到的那台机器上就丢掉**，不存也不传回；不读登录凭据。
- **分享图**上没有设备、项目和会话；你自己不发，就什么都不会发出去。

每个路径、命令和存储的键都列在[读写哪些文件](#读写哪些文件)里。

## 安装

需要 Orca 1.4.300 或更新的版本。

打开 [Orca 官网的插件页](https://orca.dev/plugins/cherrylover/orca-usage-panel)，点 **Open in Orca**，会直接跳到 Orca 里的这个插件，点安装就行。

插件会运行自己的代码，Orca 会先让你确认它要的权限：运行 Node 代码、插件自己的存储、接收 agent 状态变化、显示桌面通知（只用来提醒额度）。

装好后只统计本机。配对的远程设备和本机 WSL 实例同样按外部环境管理、默认关闭；要加上它们，点面板右上角的齿轮，在「设备」里逐台勾选；取消勾选就不再连接那台机器。从 0.1.0 / 0.1.1 升级上来的也要重新勾选一次。

## 怎么工作

```
Orca 主机上的插件 worker
  ├─ 本机：直接读
  └─ 你在设置里开启的远程设备（默认全部关闭）：经 Orca 自己的连接，在那台机器的一个工作区里开后台终端，
     跑一段采集脚本（用 Orca 远程运行时自带的 Node），再把结果读回来
```

每台机器上的采集都是同一套流程：

1. **先问 Orca**：这台机器上 Orca 用过哪些 provider、哪些模型、会话叫什么、账号目录在哪（Orca 的会话记录和模型目录）。
2. **再读各家自己的记录**：每个 provider 一个读取器，按 Orca 记下的账号目录去读。目前有 Claude Code、Codex、Pi、Antigravity、DeepSeek Harness、OpenCode（包括通过它用的 MiniMax 等模型）、Grok Build、Hermes、Gemini CLI。
3. **读不了的不装作 0**：机器上留有会话记录、但插件还没有读取器的工具，会在面板底部和设置页写明。某个会话文件读不出来（没有权限、链接失效、内容坏了），只影响它自己，别的照常统计，面板底部写明少了几个；能读了下次会补上。

provider 和模型都不写死：换一台电脑、换一个人用，面板里的列表跟着他自己的 Orca 走。

### 历史

Claude Code 等工具会清理旧的会话记录。插件会把每天的数字（按设备、小时、模型、项目）存进自己的存储，大约 15 分钟存一次，原始记录没了也还在。同一天读多少次都不会重复算，读到的变少了也不会盖掉已经存下的更大的数。按一台真实机器的用量估算，一年一台大约 150 KB；故意造的极端数据约 1.2 MB。Orca 给每个插件 5 MB。

同一台机器在 Orca 里有两个编号时（比如移除后重新配对、旧的还开着），两边读到的记录一模一样，只算一遍，设备下面会写明。认不准就不合并，照旧各算各的。

文件按大小和修改时间缓存，追加写的记录只读新增部分，所以后面的刷新很快。打开 Orca 时读一次，之后每 15 分钟一次；本机 agent 跑完一轮会单独刷新本机；面板上也可以手动刷新。刷新时图标旋转，原有报表留在原位，设备进度可在设置页查看。

面板、状态栏和额度提醒用的总是刚读到的数。为了少写硬盘，能从会话记录重新算出来的（读取缓存、每天的数字、会话明细、设备摘要）先放在内存里：第一次读完存一次，之后有变化才存，大约 15 分钟一次，插件停用或正常退出 Orca 时再补存一次。Orca 被强行结束的话，下次打开会从会话记录里把差的那段再读一遍，不会重复算。设置、你改的价格、开了哪些设备、拿下的等价物、额度的往期、提醒过没有，这些都是马上存。

### 价格

手动改价 > 官方价格页（Anthropic / OpenAI / Google / DeepSeek / xAI）> [LiteLLM](https://github.com/BerriAI/litellm) / [models.dev](https://models.dev) > 内置快照。

每天自动拉一次；在设置页点「刷新价格」会先列出哪些价格变了，确认后才应用。官方价格页上找不到的模型，按同系列价格套用（比如 `gemini-4-hydrogen-tiered-high` 套 `gemini-4-hydrogen`），并标黄提示。

## 需要知道的

- **远程环境要有工作区**：Orca 只允许在工作区里开远程终端。如果一台配对的机器在 Orca 里一个项目都没有，面板会标「读不了」，在那台机器上的 Orca 里随便打开一个文件夹就行。
- **统计口径**：读的是这台机器上这个 provider 的全部记录，所以在 Orca 之外直接用 CLI 或 IDE 的用量也会算进来。设置页会写出每个 provider 在 Orca 里有多少会话，不想算的可以取消勾选。
- **Antigravity**：它的对话库没有公开文档，用量字段（输入 / 缓存读取 / 输出 / 思考）是对照数据推出来的；每次生成也没有自带时间戳，按步骤时间顺序估算到小时。Orchestrator 执行轮（`gemini-flash-worker-agy`）优先读库里每次生成记录的实际模型显示名，缺省时回退到同目录上级 `settings.json` 的 `orchestrator.executor`，再不行则按 `gemini-helium` 估算。
- **远程采集的实现**：插件 API 只能访问本机的 Orca，所以远程环境是通过调用 Orca 自带的 `orca` 命令行（`--environment`）来开终端、读输出的。
- **额度是跟着账号走的**：几台机器登的是同一个账号，读到的就是同一份额度，不要相加。这些数字由 Orca 自己刷新；读到的数字超过 2 小时，面板会标出来。
- **提醒什么时候发**：插件每 15 分钟读一次额度，所以可能晚一会儿；超过 2 小时的旧读数不拿来提醒。5 小时额度只在用完和重置时说。几台机器看到的是同一个额度时只说一次：插件不读账号，靠来源、额度种类和重置时间来认。晚上 11 点到早上 8 点，半小时内没在用就留到早上。刚装好时已经过了线的只记下，不补发。
- **没看到通知**：在设置里点「发一条试试」，再看看系统设置里有没有允许 Orca 发通知。标题前的插件编号是 Orca 加的，点通知也不会打开面板，这两点插件改不了。
- **复制图片**用的是系统自带的命令（见下面），Linux 上需要有 `wl-copy` 或 `xclip`。没复制成会直接说，可以改用保存图片。
- **Linux**：在 Ubuntu 24.04（arm64、X11）上用虚构记录试过统计、面板、通知、复制和保存图片。别的发行版、完整的 Wayland 桌面、真实额度和远程设备还没试过。那里调用的 Orca 命令是 `orca-ide`，绝不用裸的 `orca`，那通常是 GNOME 的读屏软件。
- **Windows**：在 Windows Server 2022 上用虚构记录试过统计、面板、复制和保存图片。真实额度、通知，以及读取 Windows 远程设备和 WSL，我们还没有实机试过；遇到问题请[提 issue](https://github.com/CherryLover/orca-usage-panel/issues/new/choose)。
- **数据去向**：远程设备的用量摘要（含会话标题、项目目录名、额度百分比）经 Orca 自己的连接传回 Orca 主机，存在插件自己的存储里，不发给任何第三方。插件自己发起的联网请求只有两种：每天拉一次上面列出的价格表；每 6 小时问一次 `https://github.com/CherryLover/orca-usage-panel/releases/latest` 有没有新版本（读跳转地址，拿不到时再回退到 `https://api.github.com/repos/CherryLover/orca-usage-panel/releases/latest`）。查新版本的请求不带任何用量、设备或账号信息，插件也不会自己下载或安装更新。只有你点了「分享到 X」才会打开 X，链接里只带你看到的那段文字。文案末尾带了 `#VibeCoding`，可以删掉。GitHub 按钮和新版本那一行会在浏览器里打开本仓库。点「反馈」或「提个需求」会在浏览器里打开 GitHub 的新 issue 页，只预填插件版本、Orca 版本和系统类型（提需求时再加上还不能统计的工具名），你在网页上提交之前什么都不会发出去。

## 读写哪些文件

本机上始终适用；远程设备只有在你开启之后才适用。所有源文件都只读，不会修改。

**Orca 的本地数据（只读）**

Orca 数据目录 `<orcaUserData>` 是 macOS 的 `~/Library/Application Support/orca`、Linux 的 `~/.config/orca`、Windows 的 `%APPDATA%\orca`，远程运行时是 `~/.orca`。

| 路径 | 用来做什么 |
| --- | --- |
| `<orcaUserData>/agent-session-domain.db` | 用过哪些 provider、会话名、账号目录 |
| `<orcaUserData>/agent-model-catalog.db` | 模型的显示名 |
| `~/.orca/bots/*/bot.json`（没有时读 `<orcaUserData>/bots/*/bot.json`） | Bot 名字 |
| `<orcaUserData>/bot-work.sqlite`、`<orcaUserData>/orchestration.db` | 把 Bot 派出的会话归到 Bot 名下 |
| `<orcaUserData>/agy-sessions/*/conversations/*.db`、`<orcaUserData>/agy-sessions/*/settings.json` | Orca 里 Antigravity 会话的用量（`settings.json` 仅在记录缺少执行模型名时读取 `orchestrator.executor` 作为回退） |

远程设备的名单来自 `orca host list --include-wsl --json`（旧版 Orca 回退到 `orca environment list --json`），不直接读 `orca-environments.json`。

**Agent 的会话记录（只读）**

| 路径 | Provider |
| --- | --- |
| `~/.claude/projects/`、`$CLAUDE_CONFIG_DIR/projects/` | Claude Code |
| `~/.codex/sessions/`、`~/.codex/archived_sessions/`，以及 `$CODEX_HOME` 下的同名目录，包括 Codex 压缩成 `.jsonl.zst` 的会话 | Codex |
| `~/.pi/` | Pi |
| `~/.gemini/antigravity/conversations/`、`~/.gemini/antigravity-cli/conversations/` | Antigravity（记录缺少执行模型名时也会读同目录上级的 `settings.json` 取 `orchestrator.executor`） |
| `~/.dsh/sessions/`、`$DSH_HOME/sessions/` | DeepSeek Harness |
| `~/.local/share/opencode/`、`$XDG_DATA_HOME/opencode/`、Orca 自己的 OpenCode 账号目录（Orca 数据目录下的 `managed-data-accounts/opencode/*/data/opencode/`）里的 `opencode.db` 和 `opencode-*.db`；`$OPENCODE_DB` 指向的文件 | OpenCode |
| `~/.grok/sessions/`、`$GROK_HOME/sessions/` | Grok Build |
| `~/.hermes/` 和 `$HERMES_HOME`（Windows 上还有 `%LOCALAPPDATA%\hermes`）下的 `state.db`、`profiles/*/state.db` | Hermes |
| `~/.gemini/tmp/*/chats/`，以及同一层的 `.project_root`；`$GEMINI_CLI_HOME/.gemini/` 下的同名目录 | Gemini CLI |

Orca 会话记录里登记的其他账号目录，也按同样的结构读取。从记录里取的是用量、模型、时间、项目目录名，以及第一句用户输入（最多 80 个字，会话在 Orca 里没有名字时当标题用）。

**只看有没有会话文件（不打开）**

为了告诉你哪些工具没算进来，插件会列出下面这些目录，看会话文件在不在、最近什么时候改过，不读里面的内容。

| 路径 | 工具 |
| --- | --- |
| `~/.kiro/sessions/` | Kiro |
| `~/.copilot/session-state/` | Copilot |
| `~/.cursor/projects/` | Cursor |
| `~/.qoder/projects/` | Qoder CLI |
| `~/.codebuddy/projects/` | CodeBuddy |
| `~/.omp/agent/sessions/` | OMP |
| `~/.prime/agent/sessions/` | Prime Agent |
| `~/.openclaw/agents/`、`~/.clawdbot/agents/` | OpenClaw |
| `~/.local/share/devin/cli/transcripts/`、`~/.local/share/devin/cli/agent_logs/` | Devin |
| `~/.factory/sessions/`、`~/.factory/projects/` | Droid |
| `~/.cline/data/sessions/` | Cline |
| `~/.kimi-code/sessions/` | Kimi |
| `~/.local/share/muse/sessions/` | Muse |
| `~/.zcode/cli/db/db.sqlite` | ZCode |
| `~/.jcode/sessions/` | Jcode |
| `~/.rovodev/sessions/` | Rovo Dev |

**会运行的命令**（Linux 桌面版上，下面的 `orca` 是 `orca-ide`）

| 命令 | 在哪台机器 | 留下什么 |
| --- | --- | --- |
| `orca host list --include-wsl --json`（回退：`orca environment list --json`） | 本机 | 配对设备与 WSL 实例的名字、ID 和平台 |
| `orca terminal create/send/read/close --environment` | 本机 | 在已开启的远程设备后台终端里运行采集脚本（Windows 上使用 `--shell powershell.exe` 并通过 `terminal send` 分片上传）并读回 gzip+base64 结果 |
| `orca status --json` | 本机 | Orca 的版本号，点「反馈」或「提个需求」时预填 |
| `orca plugin open <key> --panel usage --json` | 本机，只在你点状态栏「今日」时 | 什么都不留；把右侧边栏切到本面板 |
| `orca account list --json` | 本机和已开启的远程设备 | 每个来源的名字、状态、失败代号、读取时间，每个额度窗口的名字、管哪一组模型、已用百分比、时长、重置时间，以及预付账户的币种和余额数字。返回里还有账号邮箱和 ID，在那台机器上就丢掉，不传回、不存、不写日志。不带刷新参数，不读登录凭据。 |
| `zstd -dcq` | 本机和已开启的远程设备，只在那台的 Node 自己解不开压缩过的会话时：低于 22.15，或者自带的 zstd 没通过插件的自检（22.18、24.11 上见过，24.22.1 起正常） | 什么都不留；直接解到内存，不写解开后的文件 |
| `osascript`（macOS）、`powershell`（Windows）、`wl-copy` 或 `xclip`（Linux） | 本机，只在你点「分享到 X」时 | 什么都不留；把图片放进剪贴板，会换掉原来的内容。Linux 上会先找你的桌面会话：看 `/tmp/.X11-unix`、`$XDG_RUNTIME_DIR` 和 `/tmp` 里的文件名、属主和时间，不打开文件 |

电脑的用户名会读出来，当分享图上的默认名字。除非你把带名字的图分享出去，否则它不会离开这台电脑。

**存在插件存储里的内容**

| 键 | 内容 |
| --- | --- |
| `history.<设备>.<YYYY-MM>` | 每天的数字，按小时、provider、模型、项目 |
| `machines` | 每台设备最近一次的摘要（含额度和已移除设备的元信息） |
| `sessions.<设备>` | 每台设备最近的会话标题与按天明细（拆出以减小 `machines` 体积） |
| `quota` | 每个额度最近 12 期：重置时间、见过的最高百分比、读取时间 |
| `quotaMode` | 额度显示，`remaining`（剩余）或 `used`（已用） |
| `alerts` | 这一期哪些额度提醒过、在哪些设备上读到的、什么时候说的 |
| `goods` | 等价物：用哪一样衡量、你自己加的（名字、价格、单位、图标），中英文界面各一份 |
| `badges` | 拿下了哪些、哪天拿下的、当时的名字和价格，算进来过的设备编号 |
| `remotes`、`archivedOn`、`excluded`、`unit`、`lang`、`locale`、`care`、`shareName`、`shareShow`、`alertAt`、`alertLast`、`news` | 你的各项选择，以及新功能说明看过没有 |
| `prices.*` | 价格表和你改过的价格 |
| `update` | 上次查新版本的时间，和查到的最新版本号 |

**写在插件存储之外的文件**

| 路径 | 在哪台机器 | 说明 |
| --- | --- | --- |
| `~/.cache/orca-usage-panel/collect-v1.json` | 本机和已开启的远程设备 | 增量读取的缓存（写入时短暂出现 `.tmp`）。本机大约 15 分钟存一次，远程设备每次读完就存 |
| `~/.cache/orca-usage-panel/collector-<hash>.cjs` | 已开启的远程设备 | 采集脚本，内容就是仓库里的 [`src/worker/collector.cjs`](src/worker/collector.cjs)（Windows 首次上传时短暂出现 `.b64`） |
| `~/.cache/orca-usage-panel/out-<nonce>.txt` | 已开启的远程设备 | 待读回的结果，最后一页读完就删 |
| `<系统临时目录>/oup-*` | 本机和已开启的远程设备 | SQLite 库的只读快照副本（OpenCode / Hermes 使用；Orca 自身的库优先直接只读打开，失败且库不大时才退回副本），用完就删 |
| `<系统临时目录>/oup-share-*/usage.png` | 本机 | 正要放进剪贴板的分享图，放完就删 |

不想用了，删掉 `~/.cache/orca-usage-panel/` 就清干净了。

## 开发和排错

```sh
node scripts/build.mjs          # 打包采集脚本、内联面板（需要 Node ≥ 22.15）
node --test test/*.test.mjs     # 单元测试 + 端到端测试（真实采集、真实 sh 通道；需要 Node 22.15 或更新，低于 24.22.1 时还要装有 `zstd` 命令）
node scripts/demo.mjs           # 生成演示页面 .orca/demo/*.html
orca plugin dev watch . --check --json   # 在 Orca 里加载开发目录
```

**从 Git 地址安装**：开发时用，或者打不开插件页时用。在 Orca 里打开 **设置 → 插件 → 添加插件 → 从 Git 地址**，填 `https://github.com/CherryLover/orca-usage-panel`；或者用命令行：

```sh
orca plugin install https://github.com/CherryLover/orca-usage-panel --json
```

Orca 只会自动更新从插件页装的插件。从 Git 装的会一直停在那个版本，要自己更新：面板上提示有新版本时，运行 `orca plugin update cherrylover.multi-machine-usage`，会换到最新的版本标签。

刷新测试用临时配置目录和虚构数据运行无头 Chrome 或 Chromium。浏览器不在 `PATH` 里时，可将 `CHROME_BIN` 设为浏览器可执行文件的路径。找不到浏览器时只跳过这一项。

想提交改动，先看 [CONTRIBUTING.md](CONTRIBUTING.md)；目录结构和设计决定见 [CLAUDE.md](CLAUDE.md)。

`panel/index.html` 和 `src/worker/collector.cjs` 是构建产物，也提交到仓库里，这样从 Git 安装不需要构建。

## License

[MIT](LICENSE)
