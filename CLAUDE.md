# orca-usage-panel · Multi-Machine Usage（多设备用量）

Orca 插件：把本机和用户开启的远程设备的 Token 用量合进右侧边栏一个面板，状态栏显示今天的量。

## 核心原则

**不写死 provider / 模型。** 每台机器先问 Orca（会话记录、模型目录）用过哪些 provider，再找读取器去读各家原生记录。
Orca 用过但没有读取器的 provider 报成 `no-reader`，面板上标出来，不当成 0。

**远程设备默认关闭。** 只有 storage 的 `remotes` 里明确开启过的设备，才会开终端、写文件、运行采集脚本。
旧版本留下的数据、新配对的环境都不算同意（`test/consent.test.mjs` 守着这条）。动到读写路径时同步改 README 的「读写哪些文件」。

**界面文案只写在 `src/shared/i18n.js`。** 中英两套键一一对应，视图里不写死文字（`test/i18n.test.mjs` 守着）；worker 抛的错误用代号，由面板翻译。
语言 = 设置里手选的 zh / en，选 auto 时跟随 Orca。正本在 storage 的 `lang`；`locale` 是面板打开时报上来的 Orca 语言（worker 自己问不到）。
清单（名字、描述、标签）只支持一种语言，用英文。插件 id 和仓库名不能改：改了目录会当成新插件，已安装的收不到更新。README.md 英文、README.zh-CN.md 中文，要一起改。

## 数据流

```
worker (Orca 主机, Node 24)
  ├─ machines.mjs   设备 = 本机 + `orca environment list` 里配对的远程环境；名字照 Orca
  ├─ 本机：collect/main.mjs 直接 import
  ├─ 已开启的远程：channel.mjs 调 Orca 自己的 CLI（`orca terminal create/read/close --environment`）
  │        在那台的第一个工作区开后台终端，敲一行 `printf <b64> | base64 -d | sh`
  │        → 用 ~/.orca-remote 的 Node 跑采集脚本 → gzip+base64 分页打印 → 按游标读回
  │        （插件宿主 API 的 workspace.list / terminal.* 只看得到本机运行时，够不着配对环境）
  ├─ prices.mjs     手动 > 官网(Anthropic/OpenAI/Google) > LiteLLM/models.dev > 内置快照
  └─ report.mjs     各机摘要 + 价格 → 面板数据集
panel (iframe)      只做展示与筛选，plugin.request / plugin.on 和 worker 说话
```

## 目录

```
orca-plugin.json        清单：trusted-worker；storage:own、agent:read
scripts/build.mjs       采集端打包成 src/worker/collector.cjs（明文，送去远程时才压缩）；面板内联成 panel/index.html
src/collect/            在每台机器上跑；只用 Node 内置模块
  main.mjs              入口：问 Orca → 读取器 → 按文件缓存增量读 → 去重 → 天×小时×provider×模型
  orca-db.mjs           Orca 数据目录：会话记录（provider/模型/会话名/账号目录/原生 id）、模型目录、Bot 链
  cli.mjs               远程入口：run / page，带 nonce 的分页标记
  util.mjs              SQLite 拷贝只读、递归列文件、增量读行
  readers/              一个 provider 一个文件，index.mjs 登记（key = Orca provider id）
src/shared/i18n.js      中英文案、语言判断；面板和 worker（状态栏）共用
src/worker/
  index.mjs             组合根：同步调度（启动 / 15 分钟 / 手动 / 本机 agent 完成）、面板接口、状态栏
  machines.mjs          设备发现与命名
  channel.mjs           Orca CLI 终端通道；传输可替换（测试用真 sh）
  prices.mjs            价格表（storage: prices.fetched / prices.manual）
  price-sources.mjs     各价格源解析
  price-snapshot.mjs    内置快照
  report.mjs            合并成面板数据集、费用公式
  storage.mjs           插件存储：单 key 限 256 KB，大值 gzip 分片，两组轮换保证写断了也不丢
  rpc.mjs               面板应答：限 1 万个对象，超了转 JSON 或分片（面板 request() 拼回）
  collector.cjs         生成文件，勿手改
src/panel/              format / model / charts / views / settings / app，构建时拼成一个脚本
test/                   units（解析、分页、费用）+ panel（运行面板成品、模拟点击）+ limits（存储 / 应答 / 分页上限）+ i18n（中英文案一致、不漏翻）+ consent（远程默认关闭） + build（提交的产物和源码一致）+ e2e（假宿主，真采集，真 sh 通道）
scripts/demo.mjs        虚构数据的演示页，README 截图用
images/                 README 截图（演示数据，*.zh.png 是中文版）
```

## 开发

- 构建：`node scripts/build.mjs`（需要 Node ≥ 22.15；本机用 `~/.orca-remote/runtimes/*/bin/node`）
- 测试：`node --test test/*.test.mjs`
- 在 Orca 里加载：`orca plugin dev watch <插件目录> --check --json`（首次需在 Orca 里批准）

## 已知的不确定

- Antigravity 用量字段是对照 contextUsage 推出来的（2 输入 / 5 缓存读 / 3 输出 / 9 思考 / 10 工具输入）
- 生成本身没有时间戳，按顺序映射到步骤时间
- 远程环境在 Orca 里没有任何工作区时读不了（Orca 要求远程终端开在工作区里）
- 不带游标的 terminal read 最多返回 ~500 行，必须按游标读
