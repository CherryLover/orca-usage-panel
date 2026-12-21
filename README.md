# 多设备用量 · Orca Usage Panel

[Orca](https://www.onorca.dev) 插件：把本机和你开启的**每台远程设备**上的 Token 用量合进右侧边栏一个面板，状态栏常驻今天的用量。

> An Orca plugin that merges token usage from every machine Orca reaches (this computer, plus the paired remote environments you turn on; remote collection is off by default) into one sidebar panel: today at a glance, trends, an hour-by-day heatmap, model and session breakdowns, and an estimated cost at API list prices. Providers and models are discovered from Orca itself, never hard-coded. UI is in Chinese.

<p align="center">
  <img src="images/panel.png" alt="用量面板：今天的用量按设备拆分、按小时的趋势、热力图、模型和会话" width="380">
  <img src="images/settings.png" alt="数据来源与价格：设备、provider、价格表" width="380">
</p>

<sub>截图用的是 `scripts/demo.mjs` 生成的虚构数据。</sub>

## 能看到什么

- **今日概览**：今天一共用了多少，主要花在哪几台机器上，和前 7 天的日均比。
- **时间和设备筛选**：今天（默认）/ 7 天 / 30 天 / 全部，或者在月历里点某一天只看那一天；设备芯片点一下就剔除。下面所有区块都跟着变。
- **用量趋势**：单日按小时，7 / 30 天按日（点柱子进入那一天），全部按周；按设备堆叠，悬停显示每台机器的用量。
- **活动热力图**：日期 × 0–24 点，新的一天在最上面，一眼看出一天里什么时候用得最多。
- **模型对比**、**会话与 Bot**：默认按用量从多到少；会话还能按最近使用排，再点一下就反过来；会话名、模型名用 Orca 里的叫法，Bot 派出去的会话合并到 Bot 那一行。
- **Token / 费用切换**：费用按 API 标价估算，是参考值，不是账单。
- **状态栏**：`今日 572M`，悬停看每台机器的占比。

## 怎么工作

```
Orca 主机上的插件 worker
  ├─ 本机：直接读
  └─ 你在设置里开启的远程设备（默认全部关闭）：经 Orca 自己的连接，在那台机器的一个工作区里开后台终端，
     跑一段采集脚本（用 Orca 远程运行时自带的 Node），再把结果读回来
```

每台机器上的采集都是同一套流程：

1. **先问 Orca**：这台机器上 Orca 用过哪些 provider、哪些模型、会话叫什么、账号目录在哪（Orca 的会话记录和模型目录）。
2. **再读各家自己的记录**：每个 provider 一个读取器，按 Orca 记下的账号目录去读。目前有 Claude Code、Codex、Pi、Antigravity。
3. **读不了的不装作 0**：Orca 用过、但插件还没有读取器的 provider，会在设置页标出来。

provider 和模型都不写死：换一台电脑、换一个人用，面板里的列表跟着他自己的 Orca 走。

文件按大小和修改时间缓存，追加写的记录只读新增部分，所以后面的刷新很快。打开 Orca 时读一次，之后每 15 分钟一次；本机 agent 跑完一轮会单独刷新本机；面板上也可以手动刷新。

### 价格

手动改价 > 官方价格页（Anthropic / OpenAI / Google）> [LiteLLM](https://github.com/BerriAI/litellm) / [models.dev](https://models.dev) > 内置快照。

每天自动拉一次；在设置页点「刷新价格」会先列出哪些价格变了，确认后才应用。官方价格页上找不到的模型，按同系列价格套用（比如 `gemini-4-hydrogen-tiered-high` 套 `gemini-4-hydrogen`），并标黄提示。

## 安装

需要 Orca 1.4.300 或更新的版本。

在 Orca 里打开 **设置 → 插件 → 添加插件 → 从 Git 地址**，填：

```
https://github.com/CherryLover/orca-usage-panel
```

或者用命令行：

```sh
orca plugin install https://github.com/CherryLover/orca-usage-panel --json
```

插件会运行自己的代码，Orca 会先让你确认它要的权限：运行 Node 代码、插件自己的存储、接收 agent 状态变化。

装好后只统计本机。要加上配对的远程设备，点面板右上角的齿轮，在「设备」里逐台勾选；取消勾选就不再连接那台机器。从 0.1.0 / 0.1.1 升级上来的也要重新勾选一次。

## 需要知道的

- **远程环境要有工作区**：Orca 只允许在工作区里开远程终端。如果一台配对的机器在 Orca 里一个项目都没有，面板会标「读不了」，在那台机器上的 Orca 里随便打开一个文件夹就行。
- **统计口径**：读的是这台机器上这个 provider 的全部记录，所以在 Orca 之外直接用 CLI 或 IDE 的用量也会算进来。设置页会写出每个 provider 在 Orca 里有多少会话，不想算的可以取消勾选。
- **Antigravity**：它的对话库没有公开文档，用量字段（输入 / 缓存读取 / 输出 / 思考）是对照数据推出来的；每次生成也没有自带时间戳，按步骤时间顺序估算到小时。
- **远程采集的实现**：插件 API 只能访问本机的 Orca，所以远程环境是通过调用 Orca 自带的 `orca` 命令行（`--environment`）来开终端、读输出的。
- **数据去向**：远程设备的用量摘要（含会话标题、项目目录名）经 Orca 自己的连接传回 Orca 主机，存在插件自己的存储里，不发给任何第三方。插件自己发起的联网请求只有拉取上面列出的价格表。

## 读写哪些文件 · Files read and written

本机上始终适用；远程设备只有在你开启之后才适用。所有源文件都只读，不会修改。
*Applies to this computer, and to a remote machine only after you turn it on. Source files are never modified.*

**Orca 的本地数据 · Orca's private local data (read-only)**

Orca 数据目录 `<orcaUserData>` 是 macOS 的 `~/Library/Application Support/orca`、Linux 的 `~/.config/orca`、Windows 的 `%APPDATA%\orca`，远程运行时是 `~/.orca`。

| 路径 | 用来做什么 |
| --- | --- |
| `<orcaUserData>/agent-session-domain.db` | 用过哪些 provider、会话名、账号目录 |
| `<orcaUserData>/agent-model-catalog.db` | 模型的显示名 |
| `~/.orca/bots/*/bot.json`（没有时读 `<orcaUserData>/bots/*/bot.json`） | Bot 名字 |
| `<orcaUserData>/bot-work.sqlite`、`<orcaUserData>/orchestration.db` | 把 Bot 派出的会话归到 Bot 名下 |
| `<orcaUserData>/agy-sessions/*/conversations/*.db` | Orca 里 Antigravity 会话的用量 |

远程设备的名单来自 `orca environment list --json`，不直接读 `orca-environments.json`。

**Agent 的会话记录 · Agent transcripts (read-only)**

| 路径 | Provider |
| --- | --- |
| `~/.claude/projects/`、`$CLAUDE_CONFIG_DIR/projects/` | Claude Code |
| `~/.codex/sessions/`、`~/.codex/archived_sessions/`，以及 `$CODEX_HOME` 下的同名目录 | Codex |
| `~/.pi/` | Pi |
| `~/.gemini/antigravity/conversations/`、`~/.gemini/antigravity-cli/conversations/` | Antigravity |

Orca 会话记录里登记的其他账号目录，也按同样的结构读取。从记录里取的是用量、模型、时间、项目目录名，以及第一句用户输入（最多 80 个字，会话在 Orca 里没有名字时当标题用）。

**写在插件存储之外的文件 · Files written outside plugin storage**

| 路径 | 在哪台机器 | 说明 |
| --- | --- | --- |
| `~/.cache/orca-usage-panel/collect-v1.json` | 本机和已开启的远程设备 | 增量读取的缓存（写入时短暂出现 `.tmp`） |
| `~/.cache/orca-usage-panel/collector-<hash>.cjs` | 已开启的远程设备 | 采集脚本，内容就是仓库里的 [`src/worker/collector.cjs`](src/worker/collector.cjs) |
| `~/.cache/orca-usage-panel/out-<nonce>.txt` | 已开启的远程设备 | 待读回的结果，最后一页读完就删 |
| `<系统临时目录>/oup-*` | 本机和已开启的远程设备 | SQLite 库的只读快照副本，用完就删 |

不想用了，删掉 `~/.cache/orca-usage-panel/` 就清干净了。

## 开发

```sh
node scripts/build.mjs          # 打包采集脚本、内联面板（需要 Node ≥ 22.15）
node --test test/*.test.mjs     # 单元测试 + 端到端测试（真实采集、真实 sh 通道）
node scripts/demo.mjs           # 生成演示页面 .orca/demo/*.html
orca plugin dev watch . --check --json   # 在 Orca 里加载开发目录
```

目录结构和设计决定见 [CLAUDE.md](CLAUDE.md)。

`panel/index.html` 和 `src/worker/collector.cjs` 是构建产物，也提交到仓库里，这样从 Git 安装不需要构建。

## License

[MIT](LICENSE)
