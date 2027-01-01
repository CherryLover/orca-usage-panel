# Multi-Machine Usage

English | [简体中文](README.zh-CN.md)

**Token usage, cost and usage limits for Claude Code, Codex, OpenCode, Antigravity and more, in one [Orca](https://www.onorca.dev) panel.** Every tool and every computer you turn on adds up to one total, with quota alerts and history that stays after old records are cleaned up. It works on a single computer too. Today's total stays in the status bar.

Orca has its own **Stats & usage** page in settings, with tokens and estimated cost for Claude Code, Codex and OpenCode, and tokens only for Muse Code, one computer at a time. This plugin adds:

- **More tools**: Antigravity, Gemini CLI, Grok Build, Hermes, Pi and DeepSeek Harness are counted as well. (Muse Code isn't yet.)
- **One total** for all the computers you turn on.
- **History that stays**: Orca's page is worked out from the records still on disk. The plugin keeps its own daily numbers, so they're still there after a tool cleans up its old records.

**[Install from the Orca plugin directory](https://orca.dev/plugins/cherrylover/orca-usage-panel)** and click **Open in Orca**.

**[Try the panel in your browser](https://cherrylover.github.io/orca-usage-panel/)**: the real panel with made-up data, nothing to install.

<!-- hero:start -->
<p align="center">
  <a href="https://cherrylover.github.io/orca-usage-panel/"><img src="images/hero.png" alt="What your AI costs and what’s left: the usage panel with today’s tokens and cost by machine, and the remaining Claude limit" width="860"></a>
</p>
<!-- hero:end -->

<sub>Screenshots use made-up data from `scripts/demo.mjs`.</sub>

## What you see

Three tabs:

- **Overview**: one sentence on how the period compares with what came before (today is compared with your 7-day average up to the same time of day), tokens and cost side by side, the split by machine, and what the cost would buy (real products at US prices, from a Costco hot dog to a private jet; in Chinese, products and prices from China). You can choose what it's measured with. Below that: the token mix (cache read, cache write, new input, output) by count and by cost, the trend, and the models.
- **Activity**: a calendar of the past year (half a year fits on screen; scroll for the rest, or use the buttons above it to see a calendar year), the hours you use it, projects, and sessions and bots. Click a day to see only that day. Sessions sort by usage or by last used; click again to reverse. A bot's sessions are combined in its row.
- **Limits**: switch between **Remaining** (default) and **Used** here or in settings. Each machine and provider has its own bar. In Remaining, the solid bar shows the quota left, the line marks the time left, and the text below forecasts the balance at reset. In Used, the line marks elapsed time and light stripes extend beyond the solid bar to show expected additional use. Forecasts start 10% into the period. Projected use up to 85% is on track. Above 85% through 100%, the bar turns yellow. It turns red if projected use exceeds 100% or the limit is already used up. When there's no forecast yet, the colour goes by what's already used. Readings more than 2 hours old get no forecast and no rating. Providers without a limit are listed with the reason, never as zero. Earlier periods appear once the plugin has recorded them itself.

And around them:

- **Time and machine filters**: today (default), 7 days, 30 days, all time, or any single day. If there's no usage yet today, the panel opens on the last 7 days, then 30 days, then all time. Once you pick a period, it stays on that. Click a machine or provider to exclude it. Overview and Activity both follow.
- **Kind words**: a short note when you rested, stayed up late or worked a lot, one a day at most. Turn it off in settings.
- **Equivalents**: click "That would buy" on the overview. Pin the thing you want to measure with, or add your own with a price. When your all-time cost reaches the price of something, it lights up, and you never lose it. The amounts come from API list prices, not what you paid.
- **Share**: a picture of today, 7 days, 30 days or the year. It shows usage, the cost and what it would buy (each has its own switch, and you can change the item just for that picture), and a name you can edit or clear. It never shows machines, projects or sessions. **Share on X** copies the picture and opens X with the text filled in, ending with `#VibeCoding` and a link to [the website](https://cherrylover.github.io/orca-usage-panel/); you paste the picture and post it yourself. You can also save the picture.
- **Costs** are estimates from API list prices, not a bill.
- **English and Chinese**: the panel follows Orca's language (Chinese in Chinese, English for everything else), or pick one in settings. The plugin name, sidebar tab and command name live in the plugin manifest, which holds one language, so they stay in English.
- **Limit alerts**: a system notification when a limit gets down to 20% left (drag the slider in settings to pick any point from 50% left to used up), when it's used up, and after it resets. Each is said once per period. Limits that cover only some models, such as Claude's Fable or Antigravity's Gemini and Claude/GPT groups, are checked separately, and the alert names which one. The slider and the alerts follow the remaining/used switch on the Limits tab. Turn alerts off in settings.
- **Status bar**: `Today 572M`; hover for today's tokens and estimated cost. Click it to open the panel, even when the sidebar is showing something else.
- **New versions**: when a newer release is out, one line under the tabs links to its notes. Updating is up to you, in Orca.

<p align="center">
  <img src="images/panel.png" alt="Overview: today's tokens and cost by machine, what the cost would buy, and the token mix" width="380">
  <img src="images/activity.png" alt="Activity: a calendar of the year, busiest hours, projects and sessions" width="380">
  <img src="images/share.png" alt="Share: a picture of today's usage with an editable name and post text" width="380">
  <img src="images/goods.png" alt="Equivalents: what today's cost would buy, the next thing to reach, and what your all-time use has earned" width="380">
  <img src="images/settings.png" alt="Sources and prices: language, machines, providers and the price table" width="380">
</p>

## Supported tools

| Tool | Tokens and cost |
| --- | --- |
| Claude Code | Yes |
| Codex | Yes, including sessions it has compressed |
| OpenCode | Yes, including models such as MiniMax used through it |
| DeepSeek Harness | Yes |
| Pi | Yes |
| Antigravity | Yes; hours are estimated |
| Grok Build | Yes |
| Hermes | Yes. It only records a total per session, so a session that runs past midnight counts on the day it started being used |
| Gemini CLI | Yes |
| Kiro | No. Its records hold credits, not token counts |
| Copilot, Cursor, OpenClaw and [others](#files-read-and-written) | Not yet. If you've used one, the panel says it isn't counted. If that's all you've used, it opens with the tools that do work and a button to ask for yours |

Limits come from Orca, so they appear for whichever accounts Orca can read a limit for. Need another tool? [Open an issue](https://github.com/CherryLover/orca-usage-panel/issues/new/choose).

## Privacy

- **Your records are only read, never changed**, and nothing is sent to third parties.
- **Remote machines and local WSL instances are off by default.** Local WSL instances are managed as external environments too; the plugin connects to one only after you tick it in settings.
- **Notifications are only about limits.** They're made on your computer and shown by Orca. If you paired the Orca mobile app, Orca also passes them to your phone.
- **It makes two kinds of network request itself**: public price lists once a day, and a check for a new version every 6 hours. Neither carries your usage, machine names or account.
- **Account emails and IDs are dropped where they are read**, never stored or sent back. No credentials are read.
- **Share pictures** never show machines, projects or sessions, and nothing is posted unless you post it.

Every path, command and stored key is listed under [Files read and written](#files-read-and-written).

## Install

Requires Orca 1.4.300 or later.

Open [Multi-Machine Usage in the Orca plugin directory](https://orca.dev/plugins/cherrylover/orca-usage-panel) and click **Open in Orca**. Orca goes straight to the plugin, ready to install.

The plugin runs its own code, so Orca asks you to approve its access first: running Node code, its own storage, agent status events, and showing desktop notifications (for limit alerts only).

After installing, only this computer is counted. Paired remote machines and local WSL instances are both managed as external environments and stay off by default; to add them, click the gear in the panel and tick them one by one under **Machines**. Untick one and the plugin stops connecting to it. If you upgrade from 0.1.0 or 0.1.1, you need to tick them again.

## How it works

```
Plugin worker on the Orca host
  ├─ This computer: read directly
  └─ Remote machines you turn on in settings (all off by default): opens a background terminal in one of
     that machine's workspaces through Orca's own connection, runs a collector script with the Node that
     ships with Orca's remote runtime, and reads the result back
```

Every machine is read the same way:

1. **Ask Orca first**: which providers and models it has used there, what the sessions are called, and where the account folders are.
2. **Then read each provider's own records** in those folders. Supported today: Claude Code, Codex, Pi, Antigravity, DeepSeek Harness, OpenCode (including models such as MiniMax used through it), Grok Build, Hermes and Gemini CLI. Other tools that left sessions on the machine are named in the panel as not counted yet.
3. **Never show unreadable as zero**: a provider Orca has used but the plugin can't read yet is marked in settings. If one session file can't be read (no permission, a broken link, damaged content), only that file is affected: the rest still counts, the foot of the panel says how many are missing, and a later refresh picks it up once it can be read.

Providers and models are not hard-coded; the lists follow whatever your Orca uses.

### History

Claude Code and others clean up old transcripts. The plugin keeps the daily numbers (by machine, hour, model and project) in its own storage, so they stay after the originals are gone. It saves them about every 15 minutes. Reading the same day again never counts it twice, and a smaller reading never replaces a larger saved one. A year takes roughly 150 KB per machine at one real machine's pace, and about 1.2 MB in a deliberately extreme test. Orca gives each plugin 5 MB.

If the same machine is in Orca twice (say, paired again while the old entry is still on), both entries read identical records. They are counted once, with a note under the machine. When the plugin can't be sure, it doesn't merge them.

Files are cached by size and modification time, and append-only logs are read from where the last read stopped, so later refreshes are fast. The plugin reads when Orca opens and every 15 minutes, reads this computer again when a local agent finishes, and refreshes on demand from the panel. The refresh icon spins while the last report stays visible. See settings for individual machines.

The panel, the status bar and limit alerts always use the latest reading. To write less to your disk, anything that can be worked out again from the records (the read cache, daily numbers, session details and machine summaries) is kept in memory and saved after the first read, then about every 15 minutes if it changed, and once more when the plugin stops or Orca quits normally. If Orca is ended abruptly, the next start reads the missing part from the records again, and nothing is counted twice. Your settings, your own prices, which machines are on, what you've reached, past limits and which alerts were sent are saved right away.

### Prices

Your own price > official pricing pages (Anthropic / OpenAI / Google / DeepSeek / xAI) > [LiteLLM](https://github.com/BerriAI/litellm) / [models.dev](https://models.dev) > a built-in snapshot.

Prices are fetched once a day. **Refresh prices** in settings lists what changed and applies it only after you confirm. A model with no listed price borrows one from its family (for example `gemini-4-hydrogen-tiered-high` uses `gemini-4-hydrogen`) and is shown in yellow.

## Good to know

- **A remote machine needs a workspace.** Orca opens remote terminals only inside a workspace. If a paired machine has none, the panel shows "No data"; open any folder in Orca on that machine.
- **What is counted.** The plugin reads all of a provider's records on the machine, so usage from a CLI or IDE outside Orca is included. Settings shows how many Orca sessions each provider has; untick a provider to leave it out.
- **Antigravity.** Its conversation database is undocumented. The usage fields (input, cache read, output, thinking) were worked out from the data, and generations carry no timestamp, so their hour is estimated from the order of steps. For Orchestrator executor turns (`gemini-flash-worker-agy`), the plugin reads the per-generation model label from the database, falling back to `orchestrator.executor` in the sibling `settings.json` and then `gemini-helium`.
- **Remote collection.** The plugin API reaches only the local Orca, so remote machines are read through Orca's own `orca` command line (`--environment`).
- **Limits belong to accounts.** Machines signed in to the same account report the same limit, so don't add them up. Orca refreshes these numbers on its own schedule; the panel says so when a reading is more than 2 hours old.
- **When alerts are sent.** The plugin reads limits every 15 minutes, so an alert can come a little late. Readings more than 2 hours old are ignored. 5-hour limits are only mentioned when they're used up and after they reset. The same limit seen on several machines is mentioned once: the plugin doesn't read accounts, so it matches the provider, the kind of limit and the reset time. Between 23:00 and 08:00 an alert waits until morning unless you used an agent in the last half hour. After installing, limits that are already past the mark are noted without an alert.
- **If no notification shows up**, press **Send a test** in settings and check that Orca is allowed to notify you in your system settings. Orca puts the plugin's id in front of the title, and clicking a notification doesn't open the panel; plugins can't change either.
- **Copying the picture** uses a command that comes with the system (see below). On Linux it needs `wl-copy` or `xclip`. If copying fails, the panel says so and you can save the picture instead.
- **Linux.** Tried on Ubuntu 24.04 (arm64, X11) with made-up records: counting, the panel, notifications, copying and saving the picture. Other distributions, a full Wayland desktop, real limits and remote machines have not been tried. There the plugin runs Orca's command as `orca-ide`, never plain `orca`, which is usually the GNOME screen reader.
- **Windows.** Tried on Windows Server 2022 with made-up records: counting, the panel, copying and saving the picture. We haven't tried real limits, notifications, or reading from Windows remote machines and WSL there; if something is off, please [open an issue](https://github.com/CherryLover/orca-usage-panel/issues/new/choose).
- **Where data goes.** A remote machine's usage summary, including session titles, project folder names and limit percentages, travels over Orca's own connection to the Orca host and is kept in the plugin's storage. Nothing is sent to third parties. The plugin makes only two kinds of network request itself: the price lists above, once a day, and a check for a new version, every 6 hours, at `https://github.com/CherryLover/orca-usage-panel/releases/latest` (reading the redirect location, falling back to `https://api.github.com/repos/CherryLover/orca-usage-panel/releases/latest` if needed). That request carries no usage, machine or account information, and the plugin never downloads or installs an update. Opening X happens only when you click **Share on X**, and only the text you see goes into the link. The text ends with `#VibeCoding`, which you can delete. The GitHub button and the new-version line open this repository in your browser. **Feedback** and **Ask for support** open a new GitHub issue in your browser with only the plugin version, Orca version and system type filled in (**Ask for support** adds the names of the tools that can't be counted); nothing is posted until you submit it there.

## Files read and written

This applies to this computer, and to a remote machine only after you turn it on. Source files are read-only and never modified.

**Orca's private local data (read-only)**

`<orcaUserData>` is `~/Library/Application Support/orca` on macOS, `~/.config/orca` on Linux, `%APPDATA%\orca` on Windows, and `~/.orca` for the remote runtime.

| Path | Used for |
| --- | --- |
| `<orcaUserData>/agent-session-domain.db` | Providers used, session names, account folders |
| `<orcaUserData>/agent-model-catalog.db` | Model display names |
| `~/.orca/bots/*/bot.json` (or `<orcaUserData>/bots/*/bot.json` if absent) | Bot names |
| `<orcaUserData>/bot-work.sqlite`, `<orcaUserData>/orchestration.db` | Matching sessions to the bot that started them |
| `<orcaUserData>/agy-sessions/*/conversations/*.db`, `<orcaUserData>/agy-sessions/*/settings.json` | Usage of Antigravity sessions in Orca (`settings.json` is only read for `orchestrator.executor` fallback when a record omits the executor label) |

The list of remote machines comes from `orca host list --include-wsl --json` (falling back to `orca environment list --json` on older Orca versions); `orca-environments.json` is not read directly.

**Agent transcripts (read-only)**

| Path | Provider |
| --- | --- |
| `~/.claude/projects/`, `$CLAUDE_CONFIG_DIR/projects/` | Claude Code |
| `~/.codex/sessions/`, `~/.codex/archived_sessions/`, and the same folders under `$CODEX_HOME`, including sessions Codex has compressed to `.jsonl.zst` | Codex |
| `~/.pi/` | Pi |
| `~/.gemini/antigravity/conversations/`, `~/.gemini/antigravity-cli/conversations/` | Antigravity (and sibling `settings.json` for `orchestrator.executor` fallback) |
| `~/.dsh/sessions/`, `$DSH_HOME/sessions/` | DeepSeek Harness |
| `opencode.db` and `opencode-*.db` in `~/.local/share/opencode/`, `$XDG_DATA_HOME/opencode/` and Orca's own OpenCode account folders (`managed-data-accounts/opencode/*/data/opencode/` in Orca's data folder); the file `$OPENCODE_DB` points to | OpenCode |
| `~/.grok/sessions/`, `$GROK_HOME/sessions/` | Grok Build |
| `state.db` and `profiles/*/state.db` in `~/.hermes/` and `$HERMES_HOME` (also `%LOCALAPPDATA%\hermes` on Windows) | Hermes |
| `~/.gemini/tmp/*/chats/` and the `.project_root` file beside it; the same folders in `$GEMINI_CLI_HOME/.gemini/` | Gemini CLI |

Other account folders recorded in Orca's sessions are read with the same layout. The plugin takes usage, model, time, project folder name, and the first user message (up to 80 characters, used as the title when Orca has no name for the session).

**Only checked for session files (never opened)**

To tell you when a tool is left out of the numbers, the plugin lists these folders and looks at whether session files exist and when they last changed. It doesn't read their contents.

| Path | Tool |
| --- | --- |
| `~/.kiro/sessions/` | Kiro |
| `~/.copilot/session-state/` | Copilot |
| `~/.cursor/projects/` | Cursor |
| `~/.qoder/projects/` | Qoder CLI |
| `~/.codebuddy/projects/` | CodeBuddy |
| `~/.omp/agent/sessions/` | OMP |
| `~/.prime/agent/sessions/` | Prime Agent |
| `~/.openclaw/agents/`, `~/.clawdbot/agents/` | OpenClaw |
| `~/.local/share/devin/cli/transcripts/`, `~/.local/share/devin/cli/agent_logs/` | Devin |
| `~/.factory/sessions/`, `~/.factory/projects/` | Droid |
| `~/.cline/data/sessions/` | Cline |
| `~/.kimi-code/sessions/` | Kimi |
| `~/.local/share/muse/sessions/` | Muse |
| `~/.zcode/cli/db/db.sqlite` | ZCode |
| `~/.jcode/sessions/` | Jcode |
| `~/.rovodev/sessions/` | Rovo Dev |

**Commands run** (on a Linux desktop, `orca` below is `orca-ide`)

| Command | Where | What is kept |
| --- | --- | --- |
| `orca host list --include-wsl --json` (fallback: `orca environment list --json`) | This computer | Names, ids and platforms of paired machines and relayed WSL instances |
| `orca terminal create/send/read/close --environment` | This computer | Runs the collector script in a background terminal on remote machines you turned on (`--shell powershell.exe` and chunked `terminal send` on Windows) and reads back the gzip+base64 result |
| `orca status --json` | This computer | Orca's version, filled in when you click **Feedback** or **Ask for support** |
| `orca plugin open <key> --panel usage --json` | This computer, only when you click the status bar item | Nothing; switches the right sidebar to this panel |
| `orca account list --json` | This computer and remote machines you turned on | For each provider: name, status, failure code, time of the reading, for each limit window its name, the group of models it covers, percentage used, length and reset time, and for prepaid accounts the currency and balance amounts. The output also contains account emails and IDs. They are dropped on that machine: never sent back, stored or logged. No refresh option is used and no credentials are read. |
| `zstd -dcq` | This computer and remote machines you turned on, only when their Node can't unpack compressed sessions itself: it is older than 22.15, or its built-in zstd fails the plugin's self-check (seen on 22.18 and 24.11; fine from 24.22.1) | Nothing; it unpacks to memory, and no unpacked copy is written |
| `osascript` (macOS), `powershell` (Windows), `wl-copy` or `xclip` (Linux) | This computer, only when you click **Share on X** | Nothing; it puts the picture on the clipboard, replacing what was there. On Linux the plugin first looks up your desktop session: file names, owners and times in `/tmp/.X11-unix`, `$XDG_RUNTIME_DIR` and `/tmp`, without opening the files |

The computer's user name is read as the default name on share pictures. It stays on this computer unless you share a picture that shows it.

**Kept in plugin storage**

| Key | Contents |
| --- | --- |
| `history.<machine>.<YYYY-MM>` | Daily numbers by hour, provider, model and project |
| `machines` | The latest summary of each machine (including limits and archived machine metadata) |
| `sessions.<machine>` | Recent session titles and daily breakdowns for each machine (split out to keep `machines` small) |
| `quota` | The last 12 periods of each limit: reset time, highest percentage seen, time of the reading |
| `quotaMode` | Limit display, `remaining` or `used` |
| `alerts` | Which limits you were told about in the current period, on which machines, and when |
| `goods` | Equivalents: what you measure with and your own items (name, price, unit, icon), one set for each language |
| `badges` | What you've reached, on which day, its name and price at the time, and the ids of the machines counted |
| `remotes`, `archivedOn`, `excluded`, `unit`, `lang`, `locale`, `care`, `shareName`, `shareShow`, `alertAt`, `alertLast`, `news` | Your choices, and whether you closed the note about a new feature |
| `prices.*` | Price lists and your own prices |
| `update` | When the plugin last checked for a new version, and the latest version it found |

**Files written outside plugin storage**

| Path | Where | Notes |
| --- | --- | --- |
| `~/.cache/orca-usage-panel/collect-v1.json` | This computer and remote machines you turned on | Cache for incremental reads (a `.tmp` appears briefly while writing). Saved about every 15 minutes on this computer, and after each read on a remote machine |
| `~/.cache/orca-usage-panel/collector-<hash>.cjs` | Remote machines you turned on | The collector script, identical to [`src/worker/collector.cjs`](src/worker/collector.cjs) (a `.b64` file appears briefly while uploading on Windows) |
| `~/.cache/orca-usage-panel/out-<nonce>.txt` | Remote machines you turned on | The result waiting to be read; deleted after the last page |
| `<system temp folder>/oup-*` | This computer and remote machines you turned on | Read-only snapshot copies of SQLite databases (used for OpenCode/Hermes, and as a fallback for small Orca databases when direct read-only open fails); deleted after use |
| `<system temp folder>/oup-share-*/usage.png` | This computer | The share picture on its way to the clipboard; deleted right after |

To clean up, delete `~/.cache/orca-usage-panel/`.

## Development and troubleshooting

```sh
node scripts/build.mjs          # bundle the collector and inline the panel (Node 22.15 or later)
node --test test/*.test.mjs     # unit and end-to-end tests (real collection, real sh channel; Node 22.15 or later, and before 24.22.1 the `zstd` command must be installed too)
node scripts/demo.mjs           # write demo pages to .orca/demo/*.html
orca plugin dev watch . --check --json   # load this folder in Orca
```

**Installing from Git.** For development, or if the plugin directory can't be reached. In Orca, go to **Settings → Plugins**, choose **Add plugin → From a Git URL…** and enter `https://github.com/CherryLover/orca-usage-panel`, or run:

```sh
orca plugin install https://github.com/CherryLover/orca-usage-panel --json
```

Orca's automatic updates only cover plugins installed from the directory. A copy installed from Git stays on its version until you update it: when the panel says a new version is out, run `orca plugin update cherrylover.multi-machine-usage`, which moves it to the newest version tag.

The refresh test runs headless Chrome or Chromium with a temporary profile and sample data. Set `CHROME_BIN` to the browser executable if it’s missing from `PATH`. Without a browser, only this test is skipped.

`panel/index.html` and `src/worker/collector.cjs` are build output. They are committed so that installing from Git needs no build. See [CONTRIBUTING.md](CONTRIBUTING.md) before sending a change, and [CLAUDE.md](CLAUDE.md) (in Chinese) for the structure and design decisions.

## License

[MIT](LICENSE)
