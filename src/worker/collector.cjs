// 由 scripts/build.mjs 从 src/collect/ 打包生成，勿手改
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// src/collect/cli.mjs
var import_node_fs12 = require("node:fs");
var import_node_os4 = require("node:os");
var import_node_path15 = require("node:path");
var import_node_zlib = require("node:zlib");

// src/collect/main.mjs
var import_node_fs11 = require("node:fs");
var import_node_os3 = require("node:os");
var import_node_path14 = require("node:path");

// src/shared/cost.js
var totalOf = (v) => v[0] + v[1] + v[2] + v[3] + v[4];

// src/collect/orca-db.mjs
var import_node_fs2 = require("node:fs");
var import_node_path2 = require("node:path");

// src/collect/util.mjs
var import_node_fs = require("node:fs");
var import_node_os = require("node:os");
var import_node_path = require("node:path");
var MAX_COPY_BYTES = 256 * 1024 * 1024;
async function withDb(path, fn) {
  if (!(0, import_node_fs.existsSync)(path)) return null;
  const DatabaseSync = await sqlite();
  try {
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      db.exec("PRAGMA busy_timeout = 3000");
      return fn(db);
    } finally {
      db.close();
    }
  } catch {
    const s = stat(path);
    if (!s || s.size > MAX_COPY_BYTES) return null;
    const dir2 = (0, import_node_fs.mkdtempSync)((0, import_node_path.join)((0, import_node_os.tmpdir)(), "oup-"));
    try {
      for (const ext of ["", "-wal", "-shm"]) if ((0, import_node_fs.existsSync)(path + ext)) (0, import_node_fs.copyFileSync)(path + ext, (0, import_node_path.join)(dir2, (0, import_node_path.basename)(path) + ext), import_node_fs.constants.COPYFILE_FICLONE);
      const db = new DatabaseSync((0, import_node_path.join)(dir2, (0, import_node_path.basename)(path)));
      try {
        return fn(db);
      } finally {
        db.close();
      }
    } catch {
      return null;
    } finally {
      (0, import_node_fs.rmSync)(dir2, { recursive: true, force: true });
    }
  }
}
async function sqlite() {
  try {
    return (await import("node:sqlite")).DatabaseSync;
  } catch {
    throw Object.assign(new Error("no-sqlite"), { code: "no-sqlite" });
  }
}
async function withSnapshot(path, fn) {
  const DatabaseSync = await sqlite();
  const dir2 = (0, import_node_fs.mkdtempSync)((0, import_node_path.join)((0, import_node_os.tmpdir)(), "oup-"));
  try {
    const copy = (0, import_node_path.join)(dir2, "copy.db");
    snapshot(path, copy);
    const db = new DatabaseSync(copy);
    try {
      return fn(db);
    } finally {
      db.close();
    }
  } catch (e) {
    throw Object.assign(new Error(`bad-db: ${e.message}`), { code: "bad-db" });
  } finally {
    (0, import_node_fs.rmSync)(dir2, { recursive: true, force: true });
  }
}
function snapshot(path, copy) {
  for (let left = 3; left; left--) {
    const before = (0, import_node_fs.statSync)(path);
    (0, import_node_fs.copyFileSync)(path, copy, import_node_fs.constants.COPYFILE_FICLONE);
    if ((0, import_node_fs.existsSync)(path + "-wal")) (0, import_node_fs.copyFileSync)(path + "-wal", copy + "-wal", import_node_fs.constants.COPYFILE_FICLONE);
    const after = (0, import_node_fs.statSync)(path);
    if (before.mtimeMs === after.mtimeMs && before.size === after.size) return;
    (0, import_node_fs.rmSync)(copy + "-wal", { force: true });
  }
  throw new Error("busy");
}
function walStamp(path) {
  const s = stat(path + "-wal");
  return s && s.size ? `${s.size}:${s.mtime}` : "";
}
function walk(dir2, keep, out = []) {
  let names;
  try {
    names = (0, import_node_fs.readdirSync)(dir2, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const d of names) {
    const p = (0, import_node_path.join)(dir2, d.name);
    if (d.isDirectory()) walk(p, keep, out);
    else if (keep(d.name)) out.push(p);
  }
  return out;
}
function subdirs(dir2) {
  try {
    return (0, import_node_fs.readdirSync)(dir2, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => (0, import_node_path.join)(dir2, d.name));
  } catch {
    return [];
  }
}
function stat(path) {
  try {
    const s = (0, import_node_fs.statSync)(path);
    return { size: s.size, mtime: Math.floor(s.mtimeMs) };
  } catch {
    return null;
  }
}
var CHUNK = 16 * 1024 * 1024;
function* readNewLines(path, offset, size, chunk = CHUNK) {
  const fd = (0, import_node_fs.openSync)(path, "r");
  try {
    let half = [];
    for (let at = offset, n; at < size; at += n) {
      const buf2 = Buffer.allocUnsafe(Math.min(chunk, size - at));
      n = (0, import_node_fs.readSync)(fd, buf2, 0, buf2.length, at);
      if (!n) return;
      const got = buf2.subarray(0, n), end = got.lastIndexOf(10);
      if (end < 0) {
        half.push(got);
        continue;
      }
      const whole = Buffer.concat([...half, got.subarray(0, end)]);
      half = [got.subarray(end + 1)];
      yield { lines: whole.toString("utf8").split("\n"), offset: at + end + 1 };
    }
  } finally {
    (0, import_node_fs.closeSync)(fd);
  }
}
function json(line) {
  if (!line || line.charCodeAt(0) !== 123) return null;
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}
var num = (v) => typeof v === "number" && v > 0 ? v : 0;
function firstLine(text) {
  if (typeof text !== "string") return null;
  const t = text.replace(/\s+/g, " ").trim();
  return !t || t[0] === "<" || t[0] === "[" ? null : t.slice(0, 80);
}
function textOf(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return null;
  return content.filter((c) => c && c.type === "text").map((c) => c.text).join(" ");
}

// src/collect/orca-db.mjs
var askWith = (db) => async (path, fn, state) => {
  const rows = await db(path, fn).catch((e) => {
    if (e.code === "no-sqlite") return null;
    throw e;
  });
  if (rows === null && (0, import_node_fs2.existsSync)(path)) state.failed = true;
  return rows;
};
function orcaDirs(home) {
  const dirs = [
    (0, import_node_path2.join)(home, "Library", "Application Support", "orca"),
    (0, import_node_path2.join)(home, ".config", "orca"),
    process.env.APPDATA && (0, import_node_path2.join)(process.env.APPDATA, "orca"),
    (0, import_node_path2.join)(home, ".orca")
  ];
  return dirs.filter((d) => d && (0, import_node_fs2.existsSync)((0, import_node_path2.join)(d, "agent-session-domain.db")));
}
function titleOf(v) {
  if (typeof v === "string") return v || null;
  if (v && typeof v === "object" && typeof v.title === "string") return v.title || null;
  return null;
}
async function sessionRecords(dir2, ask, state) {
  const rows = await ask((0, import_node_path2.join)(dir2, "agent-session-domain.db"), (db) => db.prepare("select session_id, adopted_native_id as native, record_json from agent_session_records").all(), state);
  return (rows || []).map((r) => {
    let o;
    try {
      o = JSON.parse(r.record_json);
    } catch {
      return null;
    }
    const chain = Array.isArray(o.providerHandleChain) ? o.providerHandleChain : [];
    const natives = new Set([r.native].filter(Boolean));
    for (const c of chain) for (const [k, v] of Object.entries(c && c.handle || {})) if (typeof v === "string" && k !== "provider" && k !== "leafUuid") natives.add(v);
    return {
      orcaId: r.session_id,
      provider: o.provider,
      model: o.options && o.options.model,
      name: titleOf(o.conversationName) || titleOf(o.providerConversationTitle),
      home: o.accountHome && o.accountHome.path,
      natives: [...natives]
    };
  }).filter((r) => r && r.provider);
}
async function modelCatalog(dir2, ask, state) {
  const rows = await ask((0, import_node_path2.join)(dir2, "agent-model-catalog.db"), (db) => db.prepare("select key, value from rows").all(), state);
  const out = {};
  const zlib2 = await import("node:zlib");
  for (const r of rows || []) {
    try {
      const raw = String(r.value);
      const text = raw.startsWith("z1:") ? zlib2.zstdDecompressSync(Buffer.from(raw.slice(3), "base64")).toString("utf8") : raw;
      const models = (JSON.parse(text).discovered || {}).models || [];
      const id = String(r.key).split("\0")[0];
      const list = out[id] = out[id] || [];
      for (const [mid, label2] of models.map((m) => [modelId(m.id), m.label])) if (!list.some((x) => x[0] === mid)) list.push([mid, label2 || mid]);
    } catch {
    }
  }
  return out;
}
function modelId(id) {
  try {
    const pair = JSON.parse(id);
    return Array.isArray(pair) ? String(pair.at(-1)) : id;
  } catch {
    return id;
  }
}
async function bots(dir2, home, ask, state) {
  const botDir = [(0, import_node_path2.join)(home, ".orca", "bots"), (0, import_node_path2.join)(dir2, "bots")].find((d) => (0, import_node_fs2.existsSync)(d));
  if (!botDir) return [];
  const list = [];
  for (const name of (0, import_node_fs2.readdirSync)(botDir)) {
    try {
      list.push(JSON.parse((0, import_node_fs2.readFileSync)((0, import_node_path2.join)(botDir, name, "bot.json"), "utf8")));
    } catch {
    }
  }
  if (!list.length) return [];
  const work = await ask((0, import_node_path2.join)(dir2, "bot-work.sqlite"), (db) => db.prepare("select bot_id, task_id, dispatch_id from bot_work").all(), state) || [];
  const assign = await ask((0, import_node_path2.join)(dir2, "orchestration.db"), (db) => db.prepare("select id, assignee_orca_session_id as s from dispatch_contexts where assignee_orca_session_id is not null").all(), state) || [];
  const byDispatch = new Map(assign.map((a) => [a.id, a.s]));
  return list.map((b) => {
    const mine = work.filter((w) => w.bot_id === b.id);
    return {
      id: b.id,
      name: b.name,
      agent: b.agent,
      tasks: new Set(mine.map((w) => w.task_id)).size,
      orcaSessions: [...new Set(mine.map((w) => byDispatch.get(w.dispatch_id)).filter(Boolean))]
    };
  });
}
var memo = /* @__PURE__ */ new Map();
var ORCA_DBS = ["agent-session-domain.db", "agent-model-catalog.db", "bot-work.sqlite", "orchestration.db"];
function stampFile(path) {
  const s = stat(path);
  return s ? `${s.size}:${s.mtime}:${walStamp(path)}` : "";
}
function botsStamp(dir2, home) {
  const botDir = [(0, import_node_path2.join)(home, ".orca", "bots"), (0, import_node_path2.join)(dir2, "bots")].find((d) => (0, import_node_fs2.existsSync)(d));
  if (!botDir) return "";
  try {
    return (0, import_node_fs2.readdirSync)(botDir).sort().map((name) => {
      const s = stat((0, import_node_path2.join)(botDir, name, "bot.json"));
      return s ? `${name}:${s.size}:${s.mtime}` : name;
    }).join(",");
  } catch {
    return "";
  }
}
function orcaStamp(dirs, home) {
  return dirs.map((dir2) => [dir2, ...ORCA_DBS.map((f) => stampFile((0, import_node_path2.join)(dir2, f))), botsStamp(dir2, home)].join("|")).join("||");
}
async function readOrca(home, { db = withDb } = {}) {
  const dirs = orcaDirs(home);
  const stamp = orcaStamp(dirs, home);
  const cached = memo.get(home);
  if (cached && cached.stamp === stamp) {
    return {
      dirs: [...cached.data.dirs],
      records: cached.data.records.map((r) => ({ ...r })),
      catalog: cached.data.catalog,
      bots: cached.data.bots
    };
  }
  const state = { failed: false };
  const ask = askWith(db);
  const out = { dirs: [], records: [], catalog: {}, bots: [] };
  for (const dir2 of dirs) {
    out.dirs.push(dir2);
    out.records.push(...await sessionRecords(dir2, ask, state));
    Object.assign(out.catalog, await modelCatalog(dir2, ask, state));
    out.bots.push(...await bots(dir2, home, ask, state));
  }
  if (dirs.length && !state.failed) memo.set(home, { stamp, data: out });
  return {
    dirs: [...out.dirs],
    records: out.records.map((r) => ({ ...r })),
    catalog: out.catalog,
    bots: out.bots
  };
}

// src/collect/orca-cli.mjs
var import_node_child_process = require("node:child_process");
var import_node_fs3 = require("node:fs");
var import_node_os2 = require("node:os");
var import_node_path3 = require("node:path");
var inApp = (dir2) => import_node_path3.posix.join(dir2, "Applications", "Orca.app", "Contents", "Resources", "bin", "orca");
var NAME = { win32: "orca.exe", linux: "orca-ide" };
var onLinux = (home) => [
  "/usr/bin/orca-ide",
  ...["Orca", "orca-ide", "orca"].map((d) => `/opt/${d}/resources/bin/orca-ide`),
  import_node_path3.posix.join(home, ".local", "bin", "orca-ide")
];
var safeOnLinux = (c) => import_node_path3.posix.isAbsolute(c) && (import_node_path3.posix.basename(c) !== "orca" || c.endsWith("/cli/bin/orca"));
function orcaCli({
  env = process.env,
  platform = process.platform,
  resourcesPath = process.resourcesPath,
  execPath = process.execPath,
  home = (0, import_node_os2.homedir)(),
  exists = import_node_fs3.existsSync
} = {}) {
  const win = platform === "win32", linux = platform === "linux";
  const p = win ? import_node_path3.win32 : import_node_path3.posix;
  const bin = NAME[platform] || "orca";
  const candidates = [
    env.ORCA_CLI,
    env.ORCA_CLI_COMMAND,
    resourcesPath && p.join(resourcesPath, "bin", bin),
    win && execPath && p.join(p.dirname(execPath), "resources", "bin", bin),
    win && env.LOCALAPPDATA && p.join(env.LOCALAPPDATA, "Programs", "orca", "resources", "bin", bin),
    win && p.join(home, "AppData", "Local", "Programs", "orca", "resources", "bin", bin),
    ...linux ? onLinux(home) : win ? [] : [inApp("/"), inApp(home)],
    p.join(home, ".orca", "cli", "bin", bin),
    // 只装了远程运行时的机器
    linux && p.join(home, ".orca", "cli", "bin", "orca")
    // 旧一些的远程运行时只放这个名字
  ].filter((c) => c && (!linux || safeOnLinux(c)));
  return candidates.find((c) => exists(c)) || (linux ? bin : "orca");
}
function cliRun(args, { cli = orcaCli(), timeout = 6e4 } = {}) {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  return new Promise((resolve2, reject) => {
    (0, import_node_child_process.execFile)(cli, [...args, "--json"], { timeout, maxBuffer: 64 * 1024 * 1024, env, windowsHide: true }, (error, stdout) => {
      let out = null;
      try {
        out = JSON.parse(stdout);
      } catch {
      }
      if (out && out.ok) return resolve2(out.result);
      reject(new Error(out && out.error && out.error.message || error && error.message || "cli-failed"));
    });
  });
}

// src/collect/quota.mjs
var WINDOWS = ["session", "weekly", "fableWeekly", "monthly"];
var TIMEOUT_MS = 25e3;
var code = (v) => typeof v === "string" && /^[a-z][a-z0-9-]{0,39}$/.test(v) ? v : null;
var label = (v) => typeof v === "string" && /^[\p{L}\p{N} .·:+/()_-]{1,40}$/u.test(v) ? v : null;
var finite = (v) => Number.isFinite(v) ? v : null;
var currency = (v) => typeof v === "string" && /^[A-Z]{3}$/.test(v) ? v : null;
function pickBalance(b) {
  if (!b || typeof b !== "object" || b.available !== true || !Array.isArray(b.entries)) return [];
  return b.entries.map((e) => {
    if (!e || typeof e !== "object") return null;
    const c = currency(e.currencyCode), total = finite(e.total);
    if (!c || total === null || total < 0) return null;
    const granted = finite(e.granted), toppedUp = finite(e.toppedUp);
    return { currency: c, total, granted: granted !== null && granted >= 0 ? granted : null, toppedUp: toppedUp !== null && toppedUp >= 0 ? toppedUp : null };
  }).filter(Boolean);
}
var slug = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, "-");
function poolOf(w) {
  const group = label(w.group);
  if (!group) return { part: null, pool: null };
  const short = group.replace(/\s+models$/i, "").replace(/\s+and\s+/gi, "/").trim() || group;
  const known = /^(gemini|3p)-(?:weekly|5h)$/.exec(typeof w.id === "string" ? w.id : "");
  const odd = w.windowMinutes > 0 ? null : label(w.windowName);
  return { part: odd ? `${short} ${odd}` : short, pool: slug([known ? known[1] : short, odd].filter(Boolean).join(" ")) };
}
function pickWindow(kind, w) {
  if (!w || finite(w.usedPercent) === null) return null;
  const bucket = kind === "bucket";
  return { kind, name: bucket ? label(w.name) : null, ...bucket ? poolOf(w) : { part: null, pool: null }, used: w.usedPercent, minutes: finite(w.windowMinutes), resetsAt: finite(w.resetsAt) };
}
var same = (a, b) => a.used === b.used && a.minutes === b.minutes && a.resetsAt === b.resetsAt;
function pickProvider(e) {
  const buckets = (Array.isArray(e.buckets) ? e.buckets : []).map((w) => pickWindow("bucket", w)).filter(Boolean);
  const plain = buckets.some((b) => b.pool) ? [] : WINDOWS.map((k) => pickWindow(k, e[k])).filter((w) => w && !buckets.some((b) => same(b, w)));
  const balance = pickBalance(e.prepaidBalance);
  return {
    provider: code(e.provider),
    status: code(e.status) || "unavailable",
    failure: code(e.usageMetadata && e.usageMetadata.failureKind),
    updatedAt: finite(e.updatedAt),
    windows: [...plain, ...buckets],
    ...balance.length ? { balance } : {}
  };
}
function pickQuota(result) {
  const all = Object.values(result && result.rateLimits || {});
  return all.filter((e) => e && typeof e === "object" && !Array.isArray(e) && code(e.provider) && "status" in e).map(pickProvider);
}
async function readQuota(run = cliRun) {
  try {
    return { at: Date.now(), error: null, items: pickQuota(await run(["account", "list"], { timeout: TIMEOUT_MS })) };
  } catch {
    return { at: Date.now(), error: "cli-failed", items: [] };
  }
}

// src/collect/readers/antigravity.mjs
var import_node_fs4 = require("node:fs");
var import_node_path4 = require("node:path");
var WORKER_MODEL = "gemini-flash-worker-agy";
var READER_VERSION = "v2";
var LABEL_IDS = {
  "gemini helium": "gemini-helium",
  "gemini 4 helium": "gemini-helium",
  "gemini hydrogen": "gemini-4-hydrogen",
  "gemini 4 hydrogen": "gemini-4-hydrogen",
  "gemini neon": "gemini-4-neon",
  "gemini 4 neon": "gemini-4-neon",
  "gemini carbon": "gemini-4-carbon",
  "gemini 4 carbon": "gemini-4-carbon",
  "gemini argon": "gemini-4-argon",
  "gemini 4 argon": "gemini-4-argon"
};
var ID_ALIASES = { "gemini-4-helium": "gemini-helium" };
var ORCH_LABELS = {
  neon: "gemini-pro-orchestrator-neon",
  carbon: "gemini-pro-orchestrator"
};
var MODEL_ID_RE = /^[a-z0-9][a-z0-9._-]{0,99}$/;
var SPEC_ID_RE = /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)*$/i;
function modelFromSpec(raw, { allowOrchestrator = false } = {}) {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s || s.length > 120) return null;
  const orch = /^orchestrator\s*\(([^)]+)\)$/i.exec(s);
  if (orch) {
    if (!allowOrchestrator) return null;
    const inner = orch[1].trim().toLowerCase();
    return ORCH_LABELS[inner] || modelFromSpec(orch[1]);
  }
  const cleaned = s.replace(/(?:\s*\([^)]*\))+\s*$/, "").trim();
  if (!cleaned) return null;
  const low = cleaned.toLowerCase();
  if (LABEL_IDS[low]) return LABEL_IDS[low];
  if (/^claude\s+/i.test(cleaned)) {
    const id = low.replace(/[\s.]+/g, "-");
    return MODEL_ID_RE.test(id) ? id : null;
  }
  if (/^(?:gemini\s+\d|gpt[\s-])/i.test(cleaned)) {
    const id = low.replace(/\s+/g, "-");
    return MODEL_ID_RE.test(id) ? id : null;
  }
  if (SPEC_ID_RE.test(cleaned) && cleaned.includes("-")) {
    let id = low.split("/").pop();
    id = id.replace(/^(.+-.+)-(?:low|medium|high|xhigh|max)$/, "$1");
    id = ID_ALIASES[id] || id;
    if (id === WORKER_MODEL || id.length > 100 || !MODEL_ID_RE.test(id)) return null;
    return id;
  }
  return null;
}
function resolveModel(rawId, rawLabel, fallbackExecutor = null) {
  const id = String(rawId || "").trim();
  if (!id) return modelFromSpec(rawLabel, { allowOrchestrator: true }) || "?";
  if (id === WORKER_MODEL) return modelFromSpec(rawLabel) || fallbackExecutor || WORKER_MODEL;
  return id;
}
function rootOf(dbPath) {
  let dir2 = (0, import_node_path4.dirname)(dbPath);
  for (; ; ) {
    if ((0, import_node_path4.basename)(dir2) === "conversations") return (0, import_node_path4.dirname)(dir2);
    const up = (0, import_node_path4.dirname)(dir2);
    if (up === dir2) return (0, import_node_path4.dirname)((0, import_node_path4.dirname)(dbPath));
    dir2 = up;
  }
}
var settingsMemo = /* @__PURE__ */ new Map();
function readExecutorSetting(dbPath) {
  const file = (0, import_node_path4.join)(rootOf(dbPath), "settings.json");
  const s = stat(file);
  if (!s) {
    settingsMemo.delete(file);
    return null;
  }
  const stamp = `${s.size}:${s.mtime}`;
  const hit = settingsMemo.get(file);
  if (hit && hit.stamp === stamp) return hit.executor;
  let executor = null;
  try {
    const raw = JSON.parse((0, import_node_fs4.readFileSync)(file, "utf8"));
    executor = modelFromSpec(raw && raw.orchestrator && raw.orchestrator.executor);
  } catch {
  }
  settingsMemo.set(file, { stamp, executor });
  return executor;
}
var antigravity_default = {
  id: "antigravity",
  mode: "file",
  // Orca 自己开的 Antigravity 会话在 <Orca 数据目录>/agy-sessions/<账号>/conversations，文件名就是 Orca 记的原生 id
  defaultHomes: (home, orcaDirs2 = []) => [
    (0, import_node_path4.join)(home, ".gemini", "antigravity-cli"),
    (0, import_node_path4.join)(home, ".gemini", "antigravity"),
    ...orcaDirs2.flatMap((d) => subdirs((0, import_node_path4.join)(d, "agy-sessions")))
  ],
  files: (root) => walk((0, import_node_path4.join)(root, "conversations"), (n) => n.endsWith(".db")),
  stamp: (path) => `${READER_VERSION}|${walStamp(path)}|${readExecutorSetting(path) || ""}`,
  async read(path, mtime) {
    const rows = await withDb(path, (db) => ({
      gens: db.prepare("select 1 from sqlite_master where name = 'gen_metadata'").get() ? db.prepare("select data from gen_metadata order by idx").all() : [],
      // 刚建好、还没生成过的库没有这张表
      steps: safe(() => db.prepare("select metadata from steps order by idx").all(), [])
    }));
    if (!rows) throw Object.assign(new Error("bad-db"), { code: "bad-db" });
    const st = { sid: (0, import_node_path4.basename)(path, ".db"), proj: null, title: null, entries: [] };
    const times = rows.steps.map((s) => seconds(s.metadata)).filter(Boolean).sort((a, b) => a - b);
    let execSetting;
    const fallback = () => execSetting === void 0 ? execSetting = readExecutorSetting(path) : execSetting;
    rows.gens.forEach((g, i) => {
      const one = first(fields(buf(g.data)), 1);
      if (!one) return;
      const f = fields(one);
      const u = fields(first(f, 4) || Buffer.alloc(0));
      const n = (k) => Number(first(u, k) || 0);
      const rawId = (first(f, 19) || Buffer.alloc(0)).toString("utf8");
      const rawLabel = (first(f, 21) || Buffer.alloc(0)).toString("utf8");
      const model = resolveModel(rawId, rawLabel, rawId.trim() === WORKER_MODEL ? fallback() : null);
      const at = times.length ? times[Math.round(i * (times.length - 1) / Math.max(1, rows.gens.length - 1))] * 1e3 : mtime;
      st.entries.push([null, at, model, n(2) + n(10), n(3) + n(9), n(5), 0, 0]);
    });
    return st;
  }
};
function buf(v) {
  return Buffer.isBuffer(v) ? v : Buffer.from(v || []);
}
function safe(fn, dflt) {
  try {
    return fn();
  } catch {
    return dflt;
  }
}
function varint(b, i) {
  let r = 0, mul = 1;
  for (; ; ) {
    if (i >= b.length) throw new Error("eof");
    const c = b[i++];
    r += (c & 127) * mul;
    mul *= 128;
    if (c < 128) return [r, i];
  }
}
function fields(b) {
  const out = [];
  let i = 0;
  try {
    while (i < b.length) {
      let k, v;
      [k, i] = varint(b, i);
      const w = k % 8;
      if (w === 0) [v, i] = varint(b, i);
      else if (w === 2) {
        let l;
        [l, i] = varint(b, i);
        v = b.subarray(i, i + l);
        i += l;
      } else if (w === 1) {
        v = null;
        i += 8;
      } else if (w === 5) {
        v = null;
        i += 4;
      } else break;
      if (i > b.length) break;
      out.push([Math.floor(k / 8), v]);
    }
  } catch {
  }
  return out;
}
function first(list, f) {
  const x = list.find((e) => e[0] === f);
  return x ? x[1] : void 0;
}
function seconds(meta2) {
  const one = first(fields(buf(meta2)), 1);
  const s = one && first(fields(one), 1);
  return typeof s === "number" && s > 15e8 && s < 25e8 ? s : 0;
}

// src/collect/readers/claude.mjs
var import_node_path5 = require("node:path");
var claude_default = {
  id: "claude",
  mode: "lines",
  defaultHomes: (home) => [process.env.CLAUDE_CONFIG_DIR, (0, import_node_path5.join)(home, ".claude")],
  files: (root) => walk((0, import_node_path5.join)(root, "projects"), (n) => n.endsWith(".jsonl")),
  parse(lines, st) {
    for (const line of lines) {
      if (!line.includes('"usage"') && st.title) {
        if (!st.proj && line.includes('"cwd"')) meta(json(line), st);
        continue;
      }
      const o = json(line);
      if (!o) continue;
      meta(o, st);
      const m = o.message;
      const u = o.type === "assistant" && m && m.usage;
      if (!u) continue;
      const cc = u.cache_creation || {};
      const cw1h = num(cc.ephemeral_1h_input_tokens);
      const cw5 = cc.ephemeral_5m_input_tokens !== void 0 ? num(cc.ephemeral_5m_input_tokens) : num(u.cache_creation_input_tokens) - cw1h;
      st.entries.push([`${m.id}:${o.requestId}`, Date.parse(o.timestamp), m.model, num(u.input_tokens), num(u.output_tokens), num(u.cache_read_input_tokens), cw5, cw1h]);
    }
  }
};
function meta(o, st) {
  if (!o) return;
  if (!st.sid && o.sessionId) st.sid = o.sessionId;
  if (!st.proj && o.cwd) st.proj = o.cwd;
  if (!st.title && o.type === "user" && o.message) st.title = firstLine(textOf(o.message.content));
}

// src/collect/readers/codex.mjs
var import_node_path6 = require("node:path");
var READER_VERSION2 = "v2";
var codex_default = {
  id: "codex",
  mode: "lines",
  defaultHomes: (home) => [process.env.CODEX_HOME, (0, import_node_path6.join)(home, ".codex")],
  files: (root) => [...walk((0, import_node_path6.join)(root, "sessions"), isRollout), ...walk((0, import_node_path6.join)(root, "archived_sessions"), isRollout)],
  choose: oneEach,
  stamp: () => READER_VERSION2,
  parse(lines, st) {
    for (const line of lines) {
      const o = json(line);
      const p = o && o.payload;
      if (!p) continue;
      if (o.type === "session_meta") {
        st.sid = st.sid || p.id;
        st.proj = st.proj || p.cwd;
      } else if (o.type === "turn_context") st.model = p.model || st.model;
      else if (p.type === "user_message" && !st.title) st.title = firstLine(p.message);
      else if (p.type === "token_count") delta(o, p, st);
    }
  }
};
function isRollout(name) {
  return /^rollout-.*\.jsonl(\.zst)?$/.test(name);
}
function oneEach(files) {
  const kept = /* @__PURE__ */ new Map();
  for (const f of files) {
    const name = (0, import_node_path6.basename)(f).replace(/\.zst$/, "");
    kept.set(name, kept.has(name) ? current(kept.get(name), f) : f);
  }
  return [...kept.values()];
}
function current(a, b) {
  const [sa, sb] = [stat(a), stat(b)];
  if (!sa || !sb) return sa ? a : b;
  const [za, zb] = [a, b].map((f) => f.endsWith(".zst"));
  if (za === zb) return sb.size > sa.size ? b : a;
  const [plain, zst, sp, sz] = za ? [b, a, sb, sa] : [a, b, sa, sb];
  return sz.size > 0 && sz.mtime > sp.mtime ? zst : plain;
}
function usage(u) {
  const cached = num(u.cached_input_tokens);
  return [Math.max(0, num(u.input_tokens) - cached), num(u.output_tokens), cached];
}
function delta(o, p, st) {
  const t = p.info && p.info.total_token_usage;
  if (!t) return;
  const cur = usage(t);
  if (!st.last && cur[0] + cur[1] + cur[2] === 0) return;
  let last = st.last;
  if (!last) {
    const l = p.info.last_token_usage;
    const lCur = l && usage(l);
    last = lCur && cur.some((v, i) => v > lCur[i]) ? cur.map((v, i) => Math.max(0, v - lCur[i])) : [0, 0, 0];
  }
  const d = cur.map((v, i) => Math.max(0, v - last[i]));
  st.last = cur;
  if (d[0] + d[1] + d[2] > 0) st.entries.push([null, Date.parse(o.timestamp), st.model || "?", d[0], d[1], d[2], 0, 0]);
}

// src/collect/readers/dsh.mjs
var import_node_fs6 = require("node:fs");
var import_node_path7 = require("node:path");

// src/collect/zstd.mjs
var import_node_child_process2 = require("node:child_process");
var import_node_fs5 = require("node:fs");
var import_node_string_decoder = require("node:string_decoder");
var zlib = __toESM(require("node:zlib"), 1);
var COMMANDS = ["/opt/homebrew/bin/zstd", "/usr/local/bin/zstd", "/usr/bin/zstd", "/bin/zstd"];
var MAX_LINE = 16 * 1024 * 1024;
var failed = (code2) => Object.assign(new Error(code2), { code: code2 });
var command = () => COMMANDS.find((p) => (0, import_node_fs5.existsSync)(p)) || "zstd";
function unzstd(buf2, each, native = zlib.zstdDecompressSync) {
  if (!buf2.length) return "";
  if (native) {
    try {
      return each(buf2).map((b) => native(b).toString("utf8")).join("");
    } catch {
      throw failed("bad-zstd");
    }
  }
  const r = (0, import_node_child_process2.spawnSync)(command(), ["-dcq"], { input: buf2, maxBuffer: 1024 * 1024 * 1024 });
  if (r.error) throw failed(r.error.code === "ENOENT" ? "no-zstd" : "bad-zstd");
  if (r.status) throw failed("bad-zstd");
  return r.stdout.toString("utf8");
}
async function zstdLines(path, onLines, { native = zlib.createZstdDecompress, cli = command() } = {}) {
  const lines = splitter(onLines);
  for await (const chunk of native && await sound(native) ? viaNode(path, native) : viaCommand(path, cli)) lines.push(chunk);
  lines.end();
}
var TWO = Buffer.from("KLUv/SACEQAAQQootS/9IAIRAABCCg==", "base64");
var CUT = Buffer.from("KLUv/SACEQA=", "base64");
var checked = /* @__PURE__ */ new Map();
function sound(create) {
  if (!checked.has(create)) checked.set(create, Promise.all([drain(create, TWO), drain(create, CUT)]).then(([two, cut]) => two === "A\nB\n" && cut === null));
  return checked.get(create);
}
function drain(create, buf2) {
  return new Promise((resolve2) => {
    const out = [];
    try {
      create().on("data", (d) => out.push(d)).on("end", () => resolve2(Buffer.concat(out).toString("utf8"))).on("error", () => resolve2(null)).end(buf2);
    } catch {
      resolve2(null);
    }
  });
}
async function* viaNode(path, create) {
  const file = (0, import_node_fs5.createReadStream)(path);
  const out = create();
  file.on("error", (e) => out.destroy(e));
  try {
    yield* file.pipe(out);
  } catch {
    throw failed("bad-zstd");
  } finally {
    file.destroy();
  }
}
async function* viaCommand(path, cli) {
  const p = (0, import_node_child_process2.spawn)(cli, ["-dcq", "--", path], { stdio: ["ignore", "pipe", "ignore"] });
  const done = new Promise((resolve2) => {
    p.on("error", (e) => resolve2(e.code === "ENOENT" ? "no-zstd" : "bad-zstd"));
    p.on("close", (code2) => resolve2(code2 === 0 ? null : "bad-zstd"));
  });
  let drained = false;
  try {
    yield* p.stdout;
    drained = true;
  } finally {
    if (!drained) p.kill();
  }
  const why = await done;
  if (why) throw failed(why);
}
function splitter(onLines) {
  const text = new import_node_string_decoder.StringDecoder("utf8");
  let rest = "";
  let skipping = false;
  return {
    push(chunk) {
      const parts = (rest + text.write(chunk)).split("\n");
      rest = parts.pop();
      if (skipping && parts.length) {
        parts.shift();
        skipping = false;
      }
      if (skipping || rest.length > MAX_LINE) {
        rest = "";
        skipping = true;
      }
      if (parts.length) onLines(parts);
    },
    end() {
      if (rest && !skipping) onLines([rest]);
    }
  };
}

// src/collect/readers/dsh.mjs
var isLog = (name) => /^session(\.v\d+)?\.jsonl(\.zstd)?$/.test(name);
var WANTED = /^\{"type":\s?"(session|session\/title|user\/message|assistant\/message|compaction\/summary)"/;
var dsh_default = {
  id: "dsh",
  mode: "lines",
  defaultHomes: (home) => [process.env.DSH_HOME, (0, import_node_path7.join)(home, ".dsh")],
  files: (root) => walk((0, import_node_path7.join)(root, "sessions"), isLog),
  readNew: (path, offset, size) => path.endsWith(".zstd") ? [readNewFrames(path, offset, size)] : readNewLines(path, offset, size),
  parse(lines, st) {
    for (const line of lines) if (WANTED.test(line)) take(json(line), st);
  }
};
function readNewFrames(path, offset, size) {
  const buf2 = Buffer.alloc(Math.max(0, size - offset));
  const fd = (0, import_node_fs6.openSync)(path, "r");
  try {
    (0, import_node_fs6.readSync)(fd, buf2, 0, buf2.length, offset);
  } finally {
    (0, import_node_fs6.closeSync)(fd);
  }
  if (offset && buf2.length > 4 && !isFrame(buf2, 0)) return readNewFrames(path, 0, size);
  let at = 0;
  for (let end; end = frameEnd(buf2, at); at = end) ;
  return { lines: unzstd(buf2.subarray(0, at), frames).split("\n").filter(Boolean), offset: offset + at };
}
function frames(buf2) {
  const out = [];
  for (let at = 0, end; end = frameEnd(buf2, at); at = end) if (buf2.readUInt32LE(at) === ZSTD) out.push(buf2.subarray(at, end));
  return out;
}
var ZSTD = 4247762216;
var isSkip = (magic) => magic >= 407710288 && magic <= 407710303;
var isFrame = (b, at) => b.readUInt32LE(at) === ZSTD || isSkip(b.readUInt32LE(at));
function frameEnd(b, at) {
  if (at + 8 > b.length || !isFrame(b, at)) return 0;
  if (isSkip(b.readUInt32LE(at))) return within(b, at + 8 + b.readUInt32LE(at + 4));
  const flags = b[at + 4];
  const single = flags >> 5 & 1;
  let p = at + 5 + (single ? 0 : 1) + [0, 1, 2, 4][flags & 3] + [single, 2, 4, 8][flags >> 6];
  for (let last = 0; !last; ) {
    if (p + 3 > b.length) return 0;
    const head = b.readUIntLE(p, 3);
    last = head & 1;
    p += 3 + ((head >> 1 & 3) === 1 ? 1 : head >> 3);
  }
  return within(b, p + (flags >> 2 & 1) * 4);
}
var within = (b, end) => end <= b.length ? end : 0;
function take(o, st) {
  if (!o) return;
  if (o.type === "session") return st.main === void 0 ? header(o, st) : void 0;
  const d = o.data || {};
  if (o.type === "session/title") st.title = firstLine(d.title) || st.title;
  else if (o.type === "user/message") st.title = st.title || (fromUser(d) ? firstLine(textOf(d.content)) : null);
  else if (d.usage) usage2(o, d, st);
}
function header(o, st) {
  const sub = o.origin === "subagent" || o.delegationDepth > 0;
  Object.assign(st, { sid: o.id, at: num(o.createdAt), proj: o.cwd, main: !sub, parent: sub ? o.parentSession : null });
}
var fromUser = (d) => !d.source || !d.source.kind || d.source.kind === "user";
function usage2(o, d, st) {
  const u = d.usage;
  const id = d.compactionId || d.message && d.message.id;
  const model = d.model || d.message && d.message.source && d.message.source.model;
  st.entries.push([id ? `dsh:${id}` : null, o.time, model || "?", num(u.inputTokens), num(u.outputTokens), num(u.cacheReadTokens), num(u.cacheWriteTokens), 0]);
}

// src/collect/readers/gemini.mjs
var import_node_fs7 = require("node:fs");
var import_node_path8 = require("node:path");
var gemini_default = {
  id: "gemini",
  mode: "lines",
  defaultHomes: (home) => [process.env.GEMINI_CLI_HOME, home].filter(Boolean).map((h) => (0, import_node_path8.join)(h, ".gemini")),
  files: (root) => subdirs((0, import_node_path8.join)(root, "tmp")).flatMap((d) => walk((0, import_node_path8.join)(d, "chats"), (name) => /\.jsonl?$/.test(name))),
  *readNew(path, offset, size) {
    yield { lines: [JSON.stringify({ where: whereOf(path) })], offset };
    if (path.endsWith(".json")) yield { lines: [(0, import_node_fs7.readFileSync)(path, "utf8")], offset: 0 };
    else yield* readNewLines(path, offset, size);
  },
  parse(lines, st) {
    const at = new Map(st.entries.map((e, i) => [e[0], i]));
    for (const line of lines) {
      const o = json(line);
      if (!o) continue;
      if (o.where) Object.assign(st, o.where);
      const head = o.$set || o;
      if (head.sessionId || head.summary) header2(head, st);
      for (const m of head.messages || [o]) message(m, st, at);
    }
  }
};
function whereOf(path) {
  const up = (0, import_node_path8.dirname)(path), nested = (0, import_node_path8.basename)(up) !== "chats";
  const dir2 = (0, import_node_path8.dirname)(nested ? (0, import_node_path8.dirname)(up) : up);
  let proj = null;
  try {
    proj = (0, import_node_fs7.readFileSync)((0, import_node_path8.join)(dir2, ".project_root"), "utf8").trim() || null;
  } catch {
  }
  return { proj, main: !nested, parent: nested ? (0, import_node_path8.basename)(up) : null };
}
function header2(h, st) {
  st.sid = h.sessionId || st.sid;
  st.at = Date.parse(h.startTime) || st.at || 0;
  st.title = firstLine(h.summary) || st.title;
}
function message(m, st, at) {
  if (!m || !m.id) return;
  if (m.type === "user") st.title = st.title || firstLine(said(m.content));
  const t = m.type === "gemini" && m.tokens;
  if (!t) return;
  const cached = num(t.cached);
  const entry = [`gemini:${m.id}`, Date.parse(m.timestamp), m.model || "?", Math.max(0, num(t.input) - cached) + num(t.tool), num(t.output) + num(t.thoughts), cached, 0, 0];
  if (at.has(entry[0])) st.entries[at.get(entry[0])] = entry;
  else at.set(entry[0], st.entries.push(entry) - 1);
}
var said = (c) => typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => x && x.text || "").join(" ") : c && c.text;

// src/collect/readers/grok.mjs
var import_node_fs8 = require("node:fs");
var import_node_path9 = require("node:path");
var WANTED2 = /"sessionUpdate":\s?"(turn_completed|subagent_spawned|subagent_finished)"/;
var LAG = 2e3;
var grok_default = {
  id: "grok",
  mode: "lines",
  defaultHomes: (home) => [process.env.GROK_HOME, (0, import_node_path9.join)(home, ".grok")],
  files: (root) => subdirs((0, import_node_path9.join)(root, "sessions")).flatMap(subdirs).map((d) => (0, import_node_path9.join)(d, "updates.jsonl")).filter(stat),
  *readNew(path, offset, size) {
    yield { lines: [summaryOf(path)], offset };
    yield* readNewLines(path, offset, size);
  },
  parse(lines, st) {
    for (const line of lines) {
      if (line.startsWith('{"summary":')) header3(json(line).summary, st);
      else if (WANTED2.test(line.slice(0, 400))) take2(json(line), st);
    }
  },
  settle
};
function summaryOf(path) {
  try {
    return JSON.stringify({ summary: JSON.parse((0, import_node_fs8.readFileSync)((0, import_node_path9.join)((0, import_node_path9.dirname)(path), "summary.json"), "utf8")) });
  } catch {
    return "";
  }
}
function header3(s, st) {
  const sub = /^subagent/.test(s.session_kind || "");
  Object.assign(st, {
    sid: s.info && s.info.id || st.sid,
    at: Date.parse(s.created_at) || 0,
    proj: s.info && s.info.cwd || null,
    title: firstLine(s.generated_title) || firstLine(s.session_summary),
    main: !sub,
    parent: sub ? s.parent_session_id || null : null,
    model: s.current_model_id || null
  });
}
function take2(o, st) {
  const p = o && o.params, u = p && p.update;
  if (!u) return;
  const at = p._meta && p._meta.agentTimestampMs || num(o.timestamp) * 1e3;
  const kids = st.kids ||= {};
  if (u.sessionUpdate === "subagent_spawned") kids[u.child_session_id] = [u.parent_prompt_id || null, at, 0];
  else if (u.sessionUpdate === "subagent_finished") {
    if (kids[u.child_session_id]) kids[u.child_session_id][2] = at;
  } else turn(u, at, st, kids);
}
function turn(u, at, st, kids) {
  for (const [sid, [prompt, from, to]] of Object.entries(kids)) {
    if (prompt !== u.prompt_id) continue;
    if (to && u.usage) (st.folded ||= []).push([sid, from, to]);
    delete kids[sid];
  }
  if (!u.usage) return;
  const byModel = Object.entries(u.usage.modelUsage || {});
  for (const [model, x] of byModel.length ? byModel : [[st.model || "?", u.usage]]) {
    const cr = num(x.cachedReadTokens), cw = num(x.cacheCreationTokens);
    const v = [Math.max(0, num(x.inputTokens) - cr - cw), num(x.outputTokens), cr, cw, 0];
    if (v.some(Boolean)) st.entries.push([`grok:${u.prompt_id}|${model}|${v.join()}`, at, model, ...v]);
  }
}
function settle(sessions) {
  const bySid = new Map(sessions.map((st) => [st.sid, st]));
  for (const [sid, from, to] of sessions.flatMap((st) => st.folded || [])) {
    const child = bySid.get(sid);
    if (child) child.entries = child.entries.filter((e) => e[1] < from || e[1] > to + LAG);
  }
}

// src/collect/readers/hermes.mjs
var import_node_path10 = require("node:path");
var KINDS = ["input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens"];
var MAIN = ["", "voice_chat"];
var hermes_default = {
  id: "hermes",
  mode: "file",
  defaultHomes: (home) => [process.env.HERMES_HOME, (0, import_node_path10.join)(home, ".hermes"), process.env.LOCALAPPDATA && (0, import_node_path10.join)(process.env.LOCALAPPDATA, "hermes")],
  files: (root) => [root, ...subdirs((0, import_node_path10.join)(root, "profiles"))].map((d) => (0, import_node_path10.join)(d, "state.db")).filter(stat),
  stamp: walStamp,
  read: (path) => withSnapshot(path, readAll)
};
function readAll(db) {
  const columns = (table) => new Set(db.prepare(`pragma table_info(${table})`).all().map((c) => c.name));
  const has = columns("sessions");
  if (!has.size && !db.prepare("select count(*) as n from sqlite_master").get().n) return [];
  if (!KINDS.every((k) => has.has(k))) throw new Error("unknown schema");
  const pick = (name) => has.has(name) ? `s.${name}` : "null";
  const rows = db.prepare(`select s.id, s.model, s.parent_session_id as parent, s.started_at as started, ${pick("title")} as title, ${pick("cwd")} as cwd, ${KINDS.map((k) => `s.${k}`).join(", ")},
      (select min(timestamp) from messages m where m.session_id = s.id and m.role = 'assistant') as first,
      (select substr(content, 1, 400) from messages m where m.session_id = s.id and m.role = 'user' order by m.id limit 1) as said
    from sessions s`).all();
  const used = usageRows(db, columns("session_model_usage"));
  return rows.map((s) => session(s, used.get(s.id) || [])).filter((st) => st.entries.length);
}
function usageRows(db, has) {
  const map = /* @__PURE__ */ new Map();
  if (!has.size) return map;
  const task = has.has("task") ? "coalesce(task, '')" : "''";
  const sql = `select session_id as sid, model, ${task} as task, min(first_seen) as first, ${KINDS.map((k) => `sum(${k}) as ${k}`).join(", ")} from session_model_usage group by 1, 2, 3`;
  for (const r of db.prepare(sql).all()) map.set(r.sid, [...map.get(r.sid) || [], r]);
  return map;
}
var kinds = (r) => KINDS.map((k) => num(r[k]));
function session(s, used) {
  const start = Number(s.first || s.started);
  const st = { sid: s.id, at: Number(s.started) * 1e3, proj: s.cwd || null, title: firstLine(s.title) || firstLine(s.said), main: !s.parent, parent: s.parent || null, entries: [] };
  const add2 = (model, task, at, v) => {
    if (v.some(Boolean)) st.entries.push([`hermes:${s.id}|${model}|${task}`, Math.round(at * 1e3), model, ...v, 0]);
  };
  for (const r of used) add2(r.model || "?", r.task, Math.max(start, Number(r.first) || 0), kinds(r));
  const seen = used.filter((r) => MAIN.includes(r.task)).map(kinds);
  add2(s.model || "?", "rest", start, kinds(s).map((v, i) => Math.max(0, v - seen.reduce((n, r) => n + r[i], 0))));
  return st;
}

// src/collect/readers/opencode.mjs
var import_node_fs9 = require("node:fs");
var import_node_path11 = require("node:path");
var DB = /^opencode(-[\w.-]*)?\.db$/;
var DEFAULT_TITLE = /^(New|Child) session - \d{4}-/;
var opencode_default = {
  id: "opencode",
  aliases: ["opencode2"],
  // Orca 的会话记录里，OpenCode 2 是另一个 id，数据在同一个库
  mode: "file",
  // OPENCODE_DB 可以把库指到别处；Orca 里加的 OpenCode 账号各有一份数据目录
  defaultHomes: (home, orcaDirs2 = []) => {
    const data = [process.env.XDG_DATA_HOME, (0, import_node_path11.join)(home, ".local", "share")].filter(Boolean).map((d) => (0, import_node_path11.join)(d, "opencode"));
    const accounts = orcaDirs2.flatMap((d) => subdirs((0, import_node_path11.join)(d, "managed-data-accounts", "opencode"))).map((d) => (0, import_node_path11.join)(d, "data", "opencode"));
    return [...data, ...accounts, customDb(data[0])];
  },
  files: databases,
  stamp: walStamp,
  // 新写的先进 -wal，主文件的大小和时间都不变
  read: (path) => withSnapshot(path, readAll2),
  settle: settle2
};
function customDb(data) {
  const file = (process.env.OPENCODE_DB || "").trim();
  if (!file || file === ":memory:") return null;
  return (0, import_node_path11.isAbsolute)(file) ? file : (0, import_node_path11.resolve)(data, file);
}
function databases(root) {
  try {
    if ((0, import_node_fs9.statSync)(root).isFile()) return [root];
    return (0, import_node_fs9.readdirSync)(root).filter((n) => DB.test(n)).sort().map((n) => (0, import_node_path11.join)(root, n));
  } catch {
    return [];
  }
}
function readAll2(db) {
  const columns = (table) => new Set(db.prepare(`pragma table_info(${table})`).all().map((c) => c.name));
  const has = Object.fromEntries(["session_v2", "session", "session_message", "message"].map((t) => [t, columns(t)]));
  if (!has.session_message.size && !has.message.size) {
    if (!db.prepare("select count(*) as n from sqlite_master").get().n) return [];
    throw new Error("unknown schema");
  }
  const sessions = /* @__PURE__ */ new Map();
  for (const table of ["session_v2", "session"]) for (const s of sessionRows(db, table, has[table])) if (!sessions.has(s.id)) sessions.set(s.id, blank(s));
  const seen = /* @__PURE__ */ new Set();
  for (const table of ["session_message", "message"]) {
    for (const row of has[table].size ? messageRows(db, table) : []) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      if (!sessions.has(row.sid)) sessions.set(row.sid, blank({ id: row.sid }));
      const st = sessions.get(row.sid);
      const entry = entryOf(row, st);
      if (entry) st.entries.push(entry);
    }
  }
  return [...sessions.values()].filter((st) => st.entries.length).map(({ model, ...st }) => st);
}
var FIELDS = ["id", "parent_id", "title", "directory", "time_created", "model"];
function sessionRows(db, table, has) {
  if (!has.has("id")) return [];
  return db.prepare(`select ${FIELDS.map((f) => has.has(f) ? f : `null as ${f}`).join(", ")} from ${table}`).all();
}
function blank(s) {
  return {
    sid: s.id,
    at: num(s.time_created),
    proj: s.directory || null,
    title: DEFAULT_TITLE.test(s.title || "") ? null : s.title || null,
    main: !s.parent_id,
    parent: s.parent_id || null,
    model: parse(s.model),
    entries: []
  };
}
var PARTS = ["$.tokens", "$.time.created", "$.model", "$.providerID", "$.modelID"].map((p) => `'${p}'`).join(", ");
function messageRows(db, table) {
  const which = table === "message" ? "json_extract(data, '$.role') = 'assistant'" : "type in ('assistant', 'compaction')";
  return db.prepare(`select id, session_id as sid, time_created as at, case when json_valid(data) then json_extract(data, ${PARTS}) end as parts
    from ${table} where case when json_valid(data) then ${which} end order by time_created, id`).all();
}
function entryOf(row, st) {
  const [tokens, created, model, providerID, modelID] = parse(row.parts) || [];
  if (!tokens) return null;
  const cache = tokens.cache || {};
  const v = [num(tokens.input), num(tokens.output) + num(tokens.reasoning), num(cache.read), num(cache.write), 0];
  return v.some(Boolean) ? [row.id, num(created) || num(row.at), modelOf(modelID ? { providerID, modelID } : model || st.model), ...v] : null;
}
function parse(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
function modelOf(m) {
  const id = m && (m.id || m.modelID);
  return !id ? "?" : m.providerID ? `${m.providerID}/${id}` : id;
}
function settle2(sessions) {
  const first2 = /* @__PURE__ */ new Map();
  for (const st of [...sessions].sort((a, b) => a.at - b.at)) {
    st.entries = st.entries.map((e) => {
      const print = e.slice(1).join("|");
      const old = first2.get(print);
      if (!old) first2.set(print, { id: e[0], sid: st.sid });
      return old && old.sid !== st.sid && !st.parent ? [old.id, ...e.slice(1)] : e;
    });
  }
}

// src/collect/readers/pi.mjs
var import_node_path12 = require("node:path");
var pi_default = {
  id: "pi",
  mode: "lines",
  defaultHomes: (home) => [(0, import_node_path12.join)(home, ".pi")],
  files: (root) => walk(root, (n) => n.endsWith(".jsonl")),
  parse(lines, st) {
    for (const line of lines) {
      const o = json(line);
      if (!o) continue;
      if (o.type === "session" && o.cwd) st.proj = st.proj || o.cwd;
      if (o.type === "session" && o.id) st.sid = st.sid || o.id;
      const m = o.message;
      if (!m) continue;
      if (m.role === "user" && !st.title) st.title = firstLine(textOf(m.content));
      const u = m.usage;
      if (!u) continue;
      st.entries.push([null, Date.parse(o.timestamp), m.model || "?", num(u.input), num(u.output), num(u.cacheRead), num(u.cacheWrite), 0]);
    }
  }
};

// src/collect/readers/index.mjs
var READERS = Object.fromEntries([claude_default, codex_default, pi_default, antigravity_default, dsh_default, opencode_default, grok_default, hermes_default, gemini_default].map((r) => [r.id, r]));
var ALIAS = Object.fromEntries(Object.values(READERS).flatMap((r) => (r.aliases || []).map((a) => [a, r.id])));

// src/collect/unread.mjs
var import_node_fs10 = require("node:fs");
var import_node_path13 = require("node:path");
var JSONL = /\.jsonl$/;
var RULES = {
  kiro: [[".kiro/sessions/cli", 0, /\.json$/], [".kiro/sessions", 2, /\/sess_[^/]+\/session\.json$/]],
  copilot: [[".copilot/session-state", 3, JSONL]],
  cursor: [[".cursor/projects", 4, /\/agent-transcripts\/.+\.jsonl$/]],
  qoder: [[".qoder/projects", 2, JSONL]],
  codebuddy: [[".codebuddy/projects", 2, JSONL]],
  omp: [[".omp/agent/sessions", 2, JSONL]],
  "prime-agent": [[".prime/agent/sessions", 2, JSONL]],
  openclaw: [[".openclaw/agents", 2, /\/sessions\/[^/]+\.jsonl$/], [".clawdbot/agents", 2, /\/sessions\/[^/]+\.jsonl$/]],
  devin: [[".local/share/devin/cli/transcripts", 2, /\.json$/], [".local/share/devin/cli/agent_logs", 2, /\.json$/]],
  droid: [[".factory/sessions", 2, JSONL], [".factory/projects", 2, JSONL]],
  cline: [[".cline/data/sessions", 1, /^([^/]+)\/\1\.json$/]],
  kimi: [[".kimi-code/sessions", 3, /(^|\/)session_[^/]+\/state\.json$/]],
  muse: [[".local/share/muse/sessions", 4, /(^|\/)session\.jsonl$/]],
  zcode: [[".zcode/cli/db", 0, /^db\.sqlite$/]],
  jcode: [[".jcode/sessions", 0, /^session_.+\.json$/]],
  rovo: [[".rovodev/sessions", 2, /\/metadata\.json$/]]
};
function unreadTools(home, known) {
  const out = {};
  for (const [id, rules] of Object.entries(RULES)) {
    if (known[id]) continue;
    const last = Math.max(0, ...rules.map(([dir2, depth, like]) => newest((0, import_node_path13.join)(home, dir2), depth, like, "")));
    if (last) out[id] = last;
  }
  return out;
}
function newest(dir2, depth, like, prefix) {
  let list;
  try {
    list = (0, import_node_fs10.readdirSync)(dir2, { withFileTypes: true });
  } catch {
    return 0;
  }
  let last = 0;
  for (const d of list) {
    const rel = prefix + d.name;
    if (d.isDirectory()) {
      if (depth > 0) last = Math.max(last, newest((0, import_node_path13.join)(dir2, d.name), depth - 1, like, `${rel}/`));
    } else if (like.test(rel)) last = Math.max(last, touched((0, import_node_path13.join)(dir2, d.name)));
  }
  return last;
}
function touched(path) {
  const s = stat(path);
  return !s ? 0 : s.mtime > Date.now() ? 1 : s.mtime;
}

// src/collect/main.mjs
var CACHE_VERSION = 1;
var MIN_SESSION_TOKENS = 1e3;
var MAX_TIME = 864e13;
var memCache = /* @__PURE__ */ new Map();
var stampOf = (file) => {
  const s = stat(file);
  return s ? `${s.size}:${s.mtime}` : "";
};
async function collect({ home = (0, import_node_os3.homedir)(), tz = "UTC", cacheFile = defaultCache(home), quota = readQuota, skipQuota = false, later = false } = {}) {
  const orca = await readOrca(home);
  for (const r of orca.records) r.provider = ALIAS[r.provider] || r.provider;
  const cache = loadCache(cacheFile);
  const providers = {};
  const units = [];
  const used = new Set(orca.records.map((r) => r.provider));
  const unread = unreadTools(home, READERS);
  for (const id of /* @__PURE__ */ new Set([...used, ...Object.keys(READERS), ...Object.keys(unread)])) {
    const reader = READERS[id];
    if (!reader) {
      providers[id] = { status: "no-reader", orcaSessions: count(orca.records, id), last: unread[id] || null };
      continue;
    }
    const roots = rootsFor(reader, home, orca);
    const found = [...new Set(roots.flatMap((r) => reader.files(r)))];
    const files = reader.choose ? reader.choose(found) : found;
    if (!files.length && !used.has(id)) continue;
    providers[id] = { status: files.length ? "ok" : "no-data", files: files.length, orcaSessions: count(orca.records, id) };
    const read = [];
    for (const f of files) {
      const one = await readFile(reader, f, cache);
      if (one) read.push(one);
    }
    units.push(...read);
    providers[id].lost = lostOf(read);
  }
  keepCache(cacheFile, cache, units);
  if (!later) flushCache(cacheFile);
  return { ...summarize({ orca, providers, units: bySession(units), tz }), quota: skipQuota ? null : await quota() };
}
function bySession(units) {
  const flat = units.flatMap(({ st, ...u }) => (Array.isArray(st) ? st : [st]).map((one) => ({ ...u, st: one === st ? st : { ...one } })));
  for (const r of Object.values(READERS)) if (r.settle) r.settle(flat.filter((u) => u.provider === r.id).map((u) => u.st));
  return flat;
}
function defaultCache(home) {
  return (0, import_node_path14.join)(home, ".cache", "orca-usage-panel", `collect-v${CACHE_VERSION}.json`);
}
function count(records, id) {
  return records.filter((r) => r.provider === id).length;
}
function rootsFor(reader, home, orca) {
  const fromOrca = orca.records.filter((r) => r.provider === reader.id && r.home).map((r) => r.home);
  return [...new Set([...reader.defaultHomes(home, orca.dirs), ...fromOrca].filter(Boolean))];
}
async function readFile(reader, path, cache) {
  const old = cache.files[path];
  const unit = { provider: reader.id, path };
  try {
    const s = (0, import_node_fs11.statSync)(path), now = { size: s.size, mtime: Math.floor(s.mtimeMs), wal: reader.stamp ? reader.stamp(path) : void 0 };
    if (old && old.size === now.size && old.mtime === now.mtime && old.wal === now.wal) return { ...unit, ...old, hit: true };
    return { ...unit, ...now, ...await readAs(reader, path, now, old), hit: false };
  } catch (e) {
    if (gone(path)) return null;
    return { ...unit, ...old || { st: blank2() }, lost: LOST.includes(e.code) ? e.code : "unreadable", keep: !!old, hit: !!old };
  }
}
async function readAs(reader, path, { size, mtime, wal }, old) {
  if (reader.mode === "file") return { st: await reader.read(path, mtime) };
  if (path.endsWith(".zst")) return { st: await readPacked(reader, path) };
  const resume = old && size > old.size && old.wal === wal;
  const st = resume ? structuredClone(old.st) : blank2();
  let offset = resume ? old.offset : 0;
  for (const part of (reader.readNew || readNewLines)(path, offset, size)) {
    reader.parse(part.lines, st);
    offset = part.offset;
  }
  return { offset, st };
}
function gone(path) {
  try {
    (0, import_node_fs11.lstatSync)(path);
    return false;
  } catch (e) {
    return e.code === "ENOENT";
  }
}
var LOST = ["no-zstd", "bad-zstd", "no-sqlite", "bad-db"];
var blank2 = () => ({ sid: null, proj: null, title: null, entries: [] });
async function readPacked(reader, path) {
  const st = blank2();
  await zstdLines(path, (lines) => reader.parse(lines, st));
  return st;
}
function lostOf(units) {
  const why = units.filter((u) => u.lost).map((u) => u.lost);
  return why.length ? { n: why.length, why: new Set(why).size === 1 ? why[0] : "unreadable" } : null;
}
function loadCache(file) {
  const stamp = stampOf(file);
  const hit = memCache.get(file);
  if (hit && hit.stamp === stamp) return hit.cache;
  let cache = { v: CACHE_VERSION, files: {} };
  try {
    const c = JSON.parse((0, import_node_fs11.readFileSync)(file, "utf8"));
    if (c.v === CACHE_VERSION) cache = c;
  } catch {
  }
  memCache.set(file, { cache, stamp, dirty: false });
  return cache;
}
function keepCache(file, cache, units) {
  const files = {};
  const slot = memCache.get(file);
  for (const u of units) {
    if (u.lost && !u.keep) continue;
    files[u.path] = { size: u.size, mtime: u.mtime, wal: u.wal, offset: u.offset, st: u.st };
    if (!u.hit || !(u.path in cache.files)) slot.dirty = true;
  }
  if (Object.keys(files).length !== Object.keys(cache.files).length || !stat(file)) slot.dirty = true;
  cache.files = files;
}
function flushCache(only) {
  for (const [file, slot] of memCache) {
    if (!slot.dirty || only && only !== file) continue;
    try {
      (0, import_node_fs11.mkdirSync)((0, import_node_path14.dirname)(file), { recursive: true });
      (0, import_node_fs11.writeFileSync)(file + ".tmp", JSON.stringify(slot.cache));
      (0, import_node_fs11.renameSync)(file + ".tmp", file);
      Object.assign(slot, { stamp: stampOf(file), dirty: false });
    } catch {
    }
  }
}
function summarize({ orca, providers, units, tz }) {
  const bucket = bucketer(tz);
  const seen = /* @__PURE__ */ new Set();
  const cells = /* @__PURE__ */ new Map();
  const bySid = /* @__PURE__ */ new Map();
  const best = fullest(units);
  const rootOf2 = parents(units);
  for (const u of [...units].sort((a, b) => (a.st.at || 0) - (b.st.at || 0))) {
    const sid = rootOf2(u.st.sid || (0, import_node_path14.basename)(u.path).replace(/\.\w+$/, ""));
    const s = session2(bySid, u, sid);
    for (const e of u.st.entries) {
      if (e[0]) {
        if (seen.has(e[0])) continue;
        seen.add(e[0]);
      }
      if (!(e[1] > 0 && e[1] <= MAX_TIME)) continue;
      const v = (e[0] ? best.get(e[0]) : e).slice(3, 8);
      const total = totalOf(v);
      if (!total) continue;
      const model = e[2] || "?";
      const [day, hour] = bucket(e[1]).split("|");
      const key = `${day}|${hour}|${u.provider}|${model}`;
      add(cells, key, v);
      add(s.byModel, `${day}|${model}`, v);
      const d = s.days[day] || (s.days[day] = [0, 0, 0, 0, 0]);
      for (let k = 0; k < 5; k++) d[k] += v[k];
      s.models[model] = (s.models[model] || 0) + total;
      s.total += total;
      s.last = Math.max(s.last, e[1]);
    }
  }
  const sessions = [...bySid.values()].filter((s) => s.total >= MIN_SESSION_TOKENS).map((s) => ({
    p: s.p,
    sid: s.sid,
    title: s.title,
    proj: s.proj,
    last: s.last,
    days: s.days,
    model: Object.keys(s.models).sort((a, b) => s.models[b] - s.models[a])[0]
  }));
  linkOrca(sessions, orca);
  return {
    v: 1,
    machine: { hostname: (0, import_node_os3.hostname)(), platform: process.platform },
    tz,
    generatedAt: Date.now(),
    orca: { dirs: orca.dirs, catalog: orca.catalog },
    providers,
    cells: [...cells].map(([k, v]) => {
      const [day, hour, p, m] = k.split("|");
      return [day, Number(hour), p, m, ...v];
    }),
    projects: projectsOf(bySid.values()),
    sessions,
    bots: orca.bots.map(({ id, name, agent, tasks }) => ({ id, name, agent, tasks }))
  };
}
function fullest(units) {
  const best = /* @__PURE__ */ new Map();
  for (const u of units) for (const e of u.st.entries) {
    const old = e[0] && best.get(e[0]);
    if (e[0] && (!old || e[4] > old[4])) best.set(e[0], e);
  }
  return best;
}
function parents(units) {
  const up = new Map(units.filter((u) => u.st.parent).map((u) => [u.st.sid, u.st.parent]));
  return (sid) => {
    for (const seen = /* @__PURE__ */ new Set(); up.has(sid) && !seen.has(sid); sid = up.get(sid)) seen.add(sid);
    return sid;
  };
}
function add(map, key, v) {
  const c = map.get(key) || [0, 0, 0, 0, 0];
  for (let k = 0; k < 5; k++) c[k] += v[k];
  map.set(key, c);
}
function projectsOf(sessions) {
  const map = /* @__PURE__ */ new Map();
  for (const s of sessions) for (const [k, v] of s.byModel) add(map, JSON.stringify([k.slice(0, 10), s.p, s.proj, k.slice(11)]), v);
  return [...map].map(([k, v]) => [...JSON.parse(k), ...v]);
}
function session2(map, u, sid) {
  const key = `${u.provider}|${sid}`;
  let s = map.get(key);
  if (!s) map.set(key, s = { p: u.provider, sid, title: null, proj: null, days: {}, models: {}, byModel: /* @__PURE__ */ new Map(), total: 0, last: 0 });
  const main2 = u.st.main ?? (0, import_node_path14.basename)(u.path).startsWith(sid);
  if (u.st.title && (main2 || !s.title)) s.title = u.st.title;
  if (typeof u.st.proj === "string" && u.st.proj && (main2 || !s.proj)) s.proj = (0, import_node_path14.basename)(u.st.proj);
  return s;
}
function linkOrca(sessions, orca) {
  const byNative = /* @__PURE__ */ new Map();
  for (const r of orca.records) for (const n of r.natives) byNative.set(n, r);
  const botOf = /* @__PURE__ */ new Map();
  for (const b of orca.bots) for (const s of b.orcaSessions) botOf.set(s, b.id);
  for (const s of sessions) {
    const r = byNative.get(s.sid);
    if (!r) continue;
    s.name = r.name || null;
    s.orcaModel = r.model || null;
    if (botOf.has(r.orcaId)) s.bot = botOf.get(r.orcaId);
  }
}
function bucketer(tz) {
  const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
  const memo2 = /* @__PURE__ */ new Map();
  return (ms) => {
    const h = Math.floor(ms / 9e5);
    let v = memo2.get(h);
    if (!v) {
      const p = Object.fromEntries(fmt.formatToParts(new Date(h * 9e5)).map((x) => [x.type, x.value]));
      v = `${p.year}-${p.month}-${p.day}|${Number(p.hour)}`;
      memo2.set(h, v);
    }
    return v;
  };
}

// src/collect/cli.mjs
var LINE = 76;
var PAGE_LINES = 900;
var TAG = ["@@", "OUP"].join("");
var dir = (0, import_node_path15.join)((0, import_node_os4.homedir)(), ".cache", "orca-usage-panel");
var outFile = (nonce) => (0, import_node_path15.join)(dir, `out-${nonce.replace(/[^\w-]/g, "")}.txt`);
function page(nonce, k) {
  const lines = (0, import_node_fs12.readFileSync)(outFile(nonce), "utf8").split("\n");
  const n = Math.max(1, Math.ceil(lines.length / PAGE_LINES));
  process.stdout.write(`
${TAG} ${nonce} BEGIN ${k} ${n}
`);
  process.stdout.write(lines.slice(k * PAGE_LINES, (k + 1) * PAGE_LINES).join("\n"));
  process.stdout.write(`
${TAG} ${nonce} END ${k}
`);
  if (k >= n - 1) (0, import_node_fs12.rmSync)(outFile(nonce), { force: true });
}
async function main([cmd, nonce, arg]) {
  try {
    if (cmd === "page") return page(nonce, Number(arg) || 0);
    const summary = await collect({ tz: arg || "UTC" });
    const b64 = (0, import_node_zlib.gzipSync)(JSON.stringify(summary)).toString("base64");
    (0, import_node_fs12.mkdirSync)(dir, { recursive: true });
    (0, import_node_fs12.writeFileSync)(outFile(nonce), b64.match(new RegExp(`.{1,${LINE}}`, "g")).join("\n"));
    page(nonce, 0);
  } catch (error) {
    process.stdout.write(`
${TAG} ${nonce} ERROR ${String(error && error.message || error).replace(/\s+/g, " ").slice(0, 300)}
`);
  }
}
main(process.argv.slice(2));
