# Multi-Machine Usage

English | [简体中文](README.zh-CN.md)

An [Orca](https://www.onorca.dev) plugin that merges token usage from this computer and **every remote machine you turn on** into one sidebar panel, with today's total in the status bar.

<p align="center">
  <img src="images/panel.png" alt="Usage panel: today split by machine, hourly trend, activity heatmap, models and sessions" width="380">
  <img src="images/settings.png" alt="Sources and prices: language, machines, providers and the price table" width="380">
</p>

<sub>Screenshots use made-up data from `scripts/demo.mjs`.</sub>

## What you see

- **Overview**: how much you used today, on which machines, and how that compares with your 7-day average.
- **Time and machine filters**: today (default), 7 days, 30 days, all time, or any single day from a calendar. Click a machine to exclude it. Everything below follows.
- **Trend**: by hour for one day, by day for 7 or 30 days (click a bar to open that day), by week for all time. Stacked by machine, with details on hover.
- **Activity heatmap**: days by hours of the day, newest on top.
- **Models, sessions and bots**: most used first. Sessions can also be sorted by last used; click again to reverse. Model and session names are the ones Orca shows, and a bot's sessions are combined in its row.
- **Tokens or cost**: costs are estimates from API list prices, not a bill.
- **English and Chinese**: the panel follows Orca's language (Chinese in Chinese, English for everything else), or pick one in settings. The plugin name, sidebar tab and command name live in the plugin manifest, which holds one language, so they stay in English.
- **Status bar**: `Today 572M`; hover for the split by machine.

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
2. **Then read each provider's own records** in those folders. Supported today: Claude Code, Codex, Pi, Antigravity and OpenCode.
3. **Never show unreadable as zero**: a provider Orca has used but the plugin can't read yet is marked in settings.

Providers and models are not hard-coded; the lists follow whatever your Orca uses.

Files are cached by size and modification time, and append-only logs are read from where the last read stopped, so later refreshes are fast. The plugin reads when Orca opens and every 15 minutes, reads this computer again when a local agent finishes, and refreshes on demand from the panel.

### Prices

Your own price > official pricing pages (Anthropic / OpenAI / Google) > [LiteLLM](https://github.com/BerriAI/litellm) / [models.dev](https://models.dev) > a built-in snapshot.

Prices are fetched once a day. **Refresh prices** in settings lists what changed and applies it only after you confirm. A model with no listed price borrows one from its family (for example `gemini-4-hydrogen-tiered-high` uses `gemini-4-hydrogen`) and is shown in yellow.

## Install

Requires Orca 1.4.300 or later.

Open it from the [Orca plugin directory](https://orca.dev/plugins/cherrylover/orca-usage-panel), or in Orca go to **Settings → Plugins**, add a plugin from a Git URL, and enter:

```
https://github.com/CherryLover/orca-usage-panel
```

Or from the command line:

```sh
orca plugin install https://github.com/CherryLover/orca-usage-panel --json
```

The plugin runs its own code, so Orca asks you to approve its access first: running Node code, its own storage, and agent status events.

After installing, only this computer is counted. To add paired remote machines, click the gear in the panel and tick them one by one under **Machines**. Untick one and the plugin stops connecting to it. If you upgrade from 0.1.0 or 0.1.1, you need to tick them again.

## Good to know

- **A remote machine needs a workspace.** Orca opens remote terminals only inside a workspace. If a paired machine has none, the panel shows "No data"; open any folder in Orca on that machine.
- **What is counted.** The plugin reads all of a provider's records on the machine, so usage from a CLI or IDE outside Orca is included. Settings shows how many Orca sessions each provider has; untick a provider to leave it out.
- **Antigravity.** Its conversation database is undocumented. The usage fields (input, cache read, output, thinking) were worked out from the data, and generations carry no timestamp, so their hour is estimated from the order of steps.
- **Remote collection.** The plugin API reaches only the local Orca, so remote machines are read through Orca's own `orca` command line (`--environment`).
- **Where data goes.** A remote machine's usage summary, including session titles and project folder names, travels over Orca's own connection to the Orca host and is kept in the plugin's storage. Nothing is sent to third parties. The only network requests the plugin makes itself are for the price lists above.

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
| `<orcaUserData>/agy-sessions/*/conversations/*.db` | Usage of Antigravity sessions in Orca |

The list of remote machines comes from `orca environment list --json`; `orca-environments.json` is not read directly.

**Agent transcripts (read-only)**

| Path | Provider |
| --- | --- |
| `~/.claude/projects/`, `$CLAUDE_CONFIG_DIR/projects/` | Claude Code |
| `~/.codex/sessions/`, `~/.codex/archived_sessions/`, and the same folders under `$CODEX_HOME` | Codex |
| `~/.pi/` | Pi |
| `~/.gemini/antigravity/conversations/`, `~/.gemini/antigravity-cli/conversations/` | Antigravity |
| `~/.local/share/opencode/opencode.db`, `$XDG_DATA_HOME/opencode/opencode.db` | OpenCode |

Other account folders recorded in Orca's sessions are read with the same layout. The plugin takes usage, model, time, project folder name, and the first user message (up to 80 characters, used as the title when Orca has no name for the session).

**Files written outside plugin storage**

| Path | Where | Notes |
| --- | --- | --- |
| `~/.cache/orca-usage-panel/collect-v1.json` | This computer and remote machines you turned on | Cache for incremental reads (a `.tmp` appears briefly while writing) |
| `~/.cache/orca-usage-panel/collector-<hash>.cjs` | Remote machines you turned on | The collector script, identical to [`src/worker/collector.cjs`](src/worker/collector.cjs) |
| `~/.cache/orca-usage-panel/out-<nonce>.txt` | Remote machines you turned on | The result waiting to be read; deleted after the last page |
| `<system temp folder>/oup-*` | This computer and remote machines you turned on | Read-only snapshot copies of SQLite databases; deleted after use |

To clean up, delete `~/.cache/orca-usage-panel/`.

## Development

```sh
node scripts/build.mjs          # bundle the collector and inline the panel (Node 22.15 or later)
node --test test/*.test.mjs     # unit and end-to-end tests (real collection, real sh channel)
node scripts/demo.mjs           # write demo pages to .orca/demo/*.html
orca plugin dev watch . --check --json   # load this folder in Orca
```

`panel/index.html` and `src/worker/collector.cjs` are build output. They are committed so that installing from Git needs no build. See [CLAUDE.md](CLAUDE.md) (in Chinese) for the structure and design decisions.

## License

[MIT](LICENSE)
