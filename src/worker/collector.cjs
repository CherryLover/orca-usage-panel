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
var import_node_fs5 = require("node:fs");
var import_node_os3 = require("node:os");
var import_node_path9 = require("node:path");
var import_node_zlib = require("node:zlib");

// src/collect/main.mjs
var import_node_fs4 = require("node:fs");
var import_node_os2 = require("node:os");
var import_node_path8 = require("node:path");

// src/collect/orca-db.mjs
var import_node_fs2 = require("node:fs");
var import_node_path2 = require("node:path");

// src/collect/util.mjs
var import_node_fs = require("node:fs");
var import_node_os = require("node:os");
var import_node_path = require("node:path");
async function withDb(path, fn) {
  if (!(0, import_node_fs.existsSync)(path)) return null;
  const { DatabaseSync } = await import("node:sqlite");
  const dir2 = (0, import_node_fs.mkdtempSync)((0, import_node_path.join)((0, import_node_os.tmpdir)(), "oup-"));
  try {
    for (const ext of ["", "-wal", "-shm"]) if ((0, import_node_fs.existsSync)(path + ext)) (0, import_node_fs.copyFileSync)(path + ext, (0, import_node_path.join)(dir2, (0, import_node_path.basename)(path) + ext));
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
function readNewLines(path, offset, size) {
  if (size <= offset) return { lines: [], offset };
  const buf2 = Buffer.alloc(size - offset);
  const fd = (0, import_node_fs.openSync)(path, "r");
  try {
    (0, import_node_fs.readSync)(fd, buf2, 0, buf2.length, offset);
  } finally {
    (0, import_node_fs.closeSync)(fd);
  }
  const end = buf2.lastIndexOf(10);
  if (end < 0) return { lines: [], offset };
  return { lines: buf2.subarray(0, end).toString("utf8").split("\n"), offset: offset + end + 1 };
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
function orcaDirs(home) {
  const dirs = [
    (0, import_node_path2.join)(home, "Library", "Application Support", "orca"),
    (0, import_node_path2.join)(home, ".config", "orca"),
    process.env.APPDATA && (0, import_node_path2.join)(process.env.APPDATA, "orca"),
    (0, import_node_path2.join)(home, ".orca")
  ];
  return dirs.filter((d) => d && (0, import_node_fs2.existsSync)((0, import_node_path2.join)(d, "agent-session-domain.db")));
}
async function sessionRecords(dir2) {
  const rows = await withDb((0, import_node_path2.join)(dir2, "agent-session-domain.db"), (db) => db.prepare("select session_id, adopted_native_id as native, record_json from agent_session_records").all());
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
      name: o.conversationName || o.providerConversationTitle || null,
      home: o.accountHome && o.accountHome.path,
      natives: [...natives]
    };
  }).filter((r) => r && r.provider);
}
async function modelCatalog(dir2) {
  const rows = await withDb((0, import_node_path2.join)(dir2, "agent-model-catalog.db"), (db) => db.prepare("select key, value from rows").all());
  const out = {};
  const zlib = await import("node:zlib");
  for (const r of rows || []) {
    try {
      const raw = String(r.value);
      const text = raw.startsWith("z1:") ? zlib.zstdDecompressSync(Buffer.from(raw.slice(3), "base64")).toString("utf8") : raw;
      const models = (JSON.parse(text).discovered || {}).models || [];
      const id = String(r.key).split("\0")[0];
      const list = out[id] = out[id] || [];
      for (const m of models) if (!list.some((x) => x[0] === m.id)) list.push([m.id, m.label || m.id]);
    } catch {
    }
  }
  return out;
}
async function bots(dir2, home) {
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
  const work = await withDb((0, import_node_path2.join)(dir2, "bot-work.sqlite"), (db) => db.prepare("select bot_id, task_id, dispatch_id from bot_work").all()) || [];
  const assign = await withDb((0, import_node_path2.join)(dir2, "orchestration.db"), (db) => db.prepare("select id, assignee_orca_session_id as s from dispatch_contexts where assignee_orca_session_id is not null").all()) || [];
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
async function readOrca(home) {
  const out = { dirs: [], records: [], catalog: {}, bots: [] };
  for (const dir2 of orcaDirs(home)) {
    out.dirs.push(dir2);
    out.records.push(...await sessionRecords(dir2));
    Object.assign(out.catalog, await modelCatalog(dir2));
    out.bots.push(...await bots(dir2, home));
  }
  return out;
}

// src/collect/readers/antigravity.mjs
var import_node_path3 = require("node:path");
var antigravity_default = {
  id: "antigravity",
  mode: "file",
  // Orca 自己开的 Antigravity 会话在 <Orca 数据目录>/agy-sessions/<账号>/conversations，文件名就是 Orca 记的原生 id
  defaultHomes: (home, orcaDirs2 = []) => [
    (0, import_node_path3.join)(home, ".gemini", "antigravity-cli"),
    (0, import_node_path3.join)(home, ".gemini", "antigravity"),
    ...orcaDirs2.flatMap((d) => subdirs((0, import_node_path3.join)(d, "agy-sessions")))
  ],
  files: (root) => walk((0, import_node_path3.join)(root, "conversations"), (n) => n.endsWith(".db")),
  async read(path, mtime) {
    const rows = await withDb(path, (db) => ({
      gens: db.prepare("select data from gen_metadata order by idx").all(),
      steps: safe(() => db.prepare("select metadata from steps order by idx").all(), [])
    }));
    const st = { sid: (0, import_node_path3.basename)(path, ".db"), proj: null, title: null, entries: [] };
    if (!rows) return st;
    const times = rows.steps.map((s) => seconds(s.metadata)).filter(Boolean).sort((a, b) => a - b);
    rows.gens.forEach((g, i) => {
      const one = first(fields(buf(g.data)), 1);
      if (!one) return;
      const f = fields(one);
      const u = fields(first(f, 4) || Buffer.alloc(0));
      const n = (k) => Number(first(u, k) || 0);
      const model = (first(f, 19) || Buffer.from("?")).toString("utf8");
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
var import_node_path4 = require("node:path");
var claude_default = {
  id: "claude",
  mode: "lines",
  defaultHomes: (home) => [process.env.CLAUDE_CONFIG_DIR, (0, import_node_path4.join)(home, ".claude")],
  files: (root) => walk((0, import_node_path4.join)(root, "projects"), (n) => n.endsWith(".jsonl")),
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
var import_node_path5 = require("node:path");
var codex_default = {
  id: "codex",
  mode: "lines",
  defaultHomes: (home) => [process.env.CODEX_HOME, (0, import_node_path5.join)(home, ".codex")],
  files: (root) => [...walk((0, import_node_path5.join)(root, "sessions"), isRollout), ...walk((0, import_node_path5.join)(root, "archived_sessions"), isRollout)],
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
  return name.startsWith("rollout-") && name.endsWith(".jsonl");
}
function delta(o, p, st) {
  const t = p.info && p.info.total_token_usage;
  if (!t) return;
  const cached = num(t.cached_input_tokens);
  const cur = [num(t.input_tokens) - cached, num(t.output_tokens), cached];
  const last = st.last || [0, 0, 0];
  const d = cur.map((v, i) => Math.max(0, v - last[i]));
  st.last = cur;
  if (d[0] + d[1] + d[2] > 0) st.entries.push([null, Date.parse(o.timestamp), st.model || "?", d[0], d[1], d[2], 0, 0]);
}

// src/collect/readers/opencode2.mjs
var import_node_fs3 = require("node:fs");
var import_node_path6 = require("node:path");
var DB = "opencode.db";
var opencode2_default = {
  id: "opencode2",
  mode: "file",
  defaultHomes: (home) => [
    ...process.env.XDG_DATA_HOME ? [(0, import_node_path6.join)(process.env.XDG_DATA_HOME, "opencode", DB)] : [],
    (0, import_node_path6.join)(home, ".local", "share", "opencode", DB)
  ],
  files: (root) => {
    const path = (0, import_node_path6.basename)(root) === DB ? root : (0, import_node_path6.join)(root, DB);
    return (0, import_node_fs3.existsSync)(path) ? [path] : [];
  },
  async read(path) {
    const rows = await withDb(path, (db) => ({
      sessions: db.prepare("select id, title, directory from session_v2").all(),
      messages: db.prepare("select id, session_id, data from session_message where type = 'assistant' order by time_created, seq").all()
    }));
    if (!rows) return [];
    const sessions = new Map(rows.sessions.map((s) => [s.id, {
      sid: s.id,
      proj: s.directory || null,
      title: s.title || null,
      main: true,
      entries: []
    }]));
    for (const row of rows.messages) {
      const st = sessions.get(row.session_id);
      if (!st) continue;
      const data = parse(row.data);
      const tokens = data && data.tokens;
      if (!tokens) continue;
      const cache = tokens.cache || {};
      st.entries.push([
        row.id,
        num(data.time && data.time.created),
        modelOf(data.model),
        num(tokens.input),
        num(tokens.output) + num(tokens.reasoning),
        num(cache.read),
        num(cache.write),
        0
      ]);
    }
    return [...sessions.values()];
  }
};
function parse(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}
function modelOf(model) {
  const id = model && model.id;
  if (!id) return "?";
  return model.providerID ? `${model.providerID}/${id}` : id;
}

// src/collect/readers/pi.mjs
var import_node_path7 = require("node:path");
var pi_default = {
  id: "pi",
  mode: "lines",
  defaultHomes: (home) => [(0, import_node_path7.join)(home, ".pi")],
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
var READERS = Object.fromEntries([claude_default, codex_default, opencode2_default, pi_default, antigravity_default].map((r) => [r.id, r]));

// src/collect/main.mjs
var CACHE_VERSION = 1;
var MIN_SESSION_TOKENS = 1e3;
async function collect({ home = (0, import_node_os2.homedir)(), tz = "UTC", cacheFile = defaultCache(home) } = {}) {
  const orca = await readOrca(home);
  const cache = loadCache(cacheFile);
  const providers = {};
  const units = [];
  const used = new Set(orca.records.map((r) => r.provider));
  for (const id of /* @__PURE__ */ new Set([...used, ...Object.keys(READERS)])) {
    const reader = READERS[id];
    if (!reader) {
      providers[id] = { status: "no-reader", orcaSessions: count(orca.records, id) };
      continue;
    }
    const roots = rootsFor(reader, home, orca);
    const files = [...new Set(roots.flatMap((r) => reader.files(r)))];
    if (!files.length && !used.has(id)) continue;
    providers[id] = { status: files.length ? "ok" : "no-data", roots, files: files.length, orcaSessions: count(orca.records, id) };
    for (const f of files) units.push(await readFile(reader, f, cache));
  }
  saveCache(cacheFile, cache, units);
  return summarize({ orca, providers, units, tz });
}
function defaultCache(home) {
  return (0, import_node_path8.join)(home, ".cache", "orca-usage-panel", `collect-v${CACHE_VERSION}.json`);
}
function count(records, id) {
  return records.filter((r) => r.provider === id).length;
}
function rootsFor(reader, home, orca) {
  const fromOrca = orca.records.filter((r) => r.provider === reader.id && r.home).map((r) => r.home);
  return [...new Set([...reader.defaultHomes(home, orca.dirs), ...fromOrca].filter(Boolean))];
}
async function readFile(reader, path, cache) {
  const s = stat(path);
  const old = cache.files[path];
  if (old && s && old.size === s.size && old.mtime === s.mtime) return { provider: reader.id, path, ...old };
  if (reader.mode === "file") {
    const result = await reader.read(path, s ? s.mtime : Date.now());
    const many = Array.isArray(result);
    return { provider: reader.id, path, size: s.size, mtime: s.mtime, ...many ? { sessions: result } : { st: result } };
  }
  const resume = old && s && s.size > old.size;
  const st = resume ? old.st : { sid: null, proj: null, title: null, entries: [] };
  const { lines, offset } = readNewLines(path, resume ? old.offset : 0, s ? s.size : 0);
  reader.parse(lines, st);
  return { provider: reader.id, path, size: s.size, mtime: s.mtime, offset, st };
}
function loadCache(file) {
  try {
    const c = JSON.parse((0, import_node_fs4.readFileSync)(file, "utf8"));
    if (c.v === CACHE_VERSION) return c;
  } catch {
  }
  return { v: CACHE_VERSION, files: {} };
}
function saveCache(file, cache, units) {
  const files = {};
  for (const u of units) files[u.path] = { size: u.size, mtime: u.mtime, offset: u.offset, st: u.st, sessions: u.sessions };
  try {
    (0, import_node_fs4.mkdirSync)((0, import_node_path8.dirname)(file), { recursive: true });
    (0, import_node_fs4.writeFileSync)(file + ".tmp", JSON.stringify({ v: CACHE_VERSION, files }));
    (0, import_node_fs4.renameSync)(file + ".tmp", file);
  } catch {
  }
  cache.files = files;
}
function summarize({ orca, providers, units, tz }) {
  const bucket = bucketer(tz);
  const seen = /* @__PURE__ */ new Set();
  const cells = /* @__PURE__ */ new Map();
  const bySid = /* @__PURE__ */ new Map();
  for (const u of units) {
    for (const st of u.sessions || [u.st]) {
      const one = { ...u, st };
      const sid = st.sid || (0, import_node_path8.basename)(u.path).replace(/\.\w+$/, "");
      const s = session(bySid, one, sid);
      for (const e of st.entries) {
        if (e[0]) {
          if (seen.has(e[0])) continue;
          seen.add(e[0]);
        }
        if (!(e[1] > 0)) continue;
        const v = e.slice(3, 8);
        const total = v[0] + v[1] + v[2] + v[3] + v[4];
        if (!total) continue;
        const model = e[2] || "?";
        const [day, hour] = bucket(e[1]).split("|");
        const key = `${day}|${hour}|${u.provider}|${model}`;
        const c = cells.get(key) || [0, 0, 0, 0, 0];
        const d = s.days[day] || (s.days[day] = [0, 0, 0, 0, 0]);
        for (let k = 0; k < 5; k++) {
          c[k] += v[k];
          d[k] += v[k];
        }
        cells.set(key, c);
        s.models[model] = (s.models[model] || 0) + total;
        s.total += total;
        s.last = Math.max(s.last, e[1]);
      }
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
    machine: { hostname: (0, import_node_os2.hostname)(), platform: process.platform },
    tz,
    generatedAt: Date.now(),
    orca: { dirs: orca.dirs, catalog: orca.catalog },
    providers,
    cells: [...cells].map(([k, v]) => {
      const [day, hour, p, m] = k.split("|");
      return [day, Number(hour), p, m, ...v];
    }),
    sessions,
    bots: orca.bots.map(({ id, name, agent, tasks }) => ({ id, name, agent, tasks }))
  };
}
function session(map, u, sid) {
  const key = `${u.provider}|${sid}`;
  let s = map.get(key);
  if (!s) map.set(key, s = { p: u.provider, sid, title: null, proj: null, days: {}, models: {}, total: 0, last: 0 });
  const main2 = u.st.main ?? (0, import_node_path8.basename)(u.path).startsWith(sid);
  if (u.st.title && (main2 || !s.title)) s.title = u.st.title;
  if (u.st.proj && (main2 || !s.proj)) s.proj = (0, import_node_path8.basename)(u.st.proj);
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
  const memo = /* @__PURE__ */ new Map();
  return (ms) => {
    const h = Math.floor(ms / 9e5);
    let v = memo.get(h);
    if (!v) {
      const p = Object.fromEntries(fmt.formatToParts(new Date(h * 9e5)).map((x) => [x.type, x.value]));
      v = `${p.year}-${p.month}-${p.day}|${Number(p.hour)}`;
      memo.set(h, v);
    }
    return v;
  };
}

// src/collect/cli.mjs
var LINE = 76;
var PAGE_LINES = 900;
var TAG = ["@@", "OUP"].join("");
var dir = (0, import_node_path9.join)((0, import_node_os3.homedir)(), ".cache", "orca-usage-panel");
var outFile = (nonce) => (0, import_node_path9.join)(dir, `out-${nonce.replace(/[^\w-]/g, "")}.txt`);
function page(nonce, k) {
  const lines = (0, import_node_fs5.readFileSync)(outFile(nonce), "utf8").split("\n");
  const n = Math.max(1, Math.ceil(lines.length / PAGE_LINES));
  process.stdout.write(`
${TAG} ${nonce} BEGIN ${k} ${n}
`);
  process.stdout.write(lines.slice(k * PAGE_LINES, (k + 1) * PAGE_LINES).join("\n"));
  process.stdout.write(`
${TAG} ${nonce} END ${k}
`);
  if (k >= n - 1) (0, import_node_fs5.rmSync)(outFile(nonce), { force: true });
}
async function main([cmd, nonce, arg]) {
  try {
    if (cmd === "page") return page(nonce, Number(arg) || 0);
    const summary = await collect({ tz: arg || "UTC" });
    const b64 = (0, import_node_zlib.gzipSync)(JSON.stringify(summary)).toString("base64");
    (0, import_node_fs5.mkdirSync)(dir, { recursive: true });
    (0, import_node_fs5.writeFileSync)(outFile(nonce), b64.match(new RegExp(`.{1,${LINE}}`, "g")).join("\n"));
    page(nonce, 0);
  } catch (error) {
    process.stdout.write(`
${TAG} ${nonce} ERROR ${String(error && error.message || error).replace(/\s+/g, " ").slice(0, 300)}
`);
  }
}
main(process.argv.slice(2));
