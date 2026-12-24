# Contributing

Issues and pull requests are welcome, in English or Chinese. 中英文都可以。

## Run it

```sh
node scripts/build.mjs          # after changing src/, rebuild and commit the output
node --test test/*.test.mjs
orca plugin dev watch . --check --json   # try it in Orca
```

Use Node 24.22.1 or later. 22.15 and up also work if the `zstd` command is installed. There is nothing to `npm install`; the build fetches esbuild through `npx`.

## Before you open a pull request

- **Made-up data only.** No real transcripts, session titles, project names, machine names, user names or emails in code, tests, screenshots or commit messages. `node scripts/demo.mjs` writes demo pages for screenshots.
- **Commit the build output** (`panel/index.html`, `src/worker/collector.cjs`). A test checks that it matches the source.
- **Interface text** goes in `src/shared/i18n.js`, in both English and Chinese.
- **New paths, commands or network requests** must be listed in both `README.md` and `README.zh-CN.md`.
- **Don't change** the plugin id or its permissions without an issue first.

## Adding a tool

Add a reader in `src/collect/readers/` and register it in `index.mjs`. Say how you confirmed the record format, which fields overlap (cached or reasoning tokens), and how the same usage is kept from being counted twice. [CLAUDE.md](CLAUDE.md) (in Chinese) explains the structure.
