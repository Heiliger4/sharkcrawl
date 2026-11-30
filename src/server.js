// Sharkcrawl: describe the JSON you want, add sites, get one de-duplicated table and an API.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, normalize as normalizePath } from "node:path";
import { fileURLToPath } from "node:url";
import { AsyncLocalStorage } from "node:async_hooks";
import { db, getTable, id, now, parseRow, parseTable, setSetting } from "./db.js";
import { rekey, saveRecord } from "./dedupe.js";
import { readFields } from "./fields.js";
import { fieldsFromSchema, projectSchema, readProjectSchema, schemaFromFields, writtenFields } from "./schema.js";
import { registerApi, stopped, untilGone } from "./api.js";
import * as usage from "./usage.js";
import { pushPendingAll, pushRows, pushSettings, pushSoon, validPushUrl } from "./push.js";
import { crawl, crawlerUp } from "./crawl.js";
import { extractMany, ollamaUp, WRITE_MINUTES } from "./extract.js";
import { resumeInterrupted, startRun, stopRun } from "./runner.js";
import { isTelegram, telegramChannel } from "./telegram.js";
import { cancelPull, defaultModel, deleteModel, dismissPull, listModels, pullStatus, setDefaultModel, startPull, validModelName } from "./models.js";
import { CATALOG, SUGGESTED } from "./catalog.js";
import { createKey, deleteKey, listAllKeys, listKeys, revokeKey, verifyKey } from "./keys.js";
import * as auth from "./auth.js";

const PORT = Number(process.env.PORT) || 4100;
const HOST = process.env.HOST || "127.0.0.1";
// The built web app (web/dist, from `npm run build`); STATIC_DIR overrides it.
const PUBLIC = process.env.STATIC_DIR || fileURLToPath(new URL("../web/dist/", import.meta.url));
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".ico": "image/x-icon", ".json": "application/json", ".woff2": "font/woff2", ".txt": "text/plain",
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const routes = [];
const route = (method, path, handler) => routes.push({ method, parts: path.split("/").filter(Boolean), handler });
// Routes for other apps: /v1/..., authenticated with a project API key instead of the password.
const v1 = (method, path, handler) => {
  route(method, `/v1${path}`, handler);
  route(method, `/v2${path}`, handler);
};

function match(parts, path) {
  const segs = path.split("/").filter(Boolean);
  if (segs.length !== parts.length) return null;
  const params = {};
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].startsWith(":")) params[parts[i].slice(1)] = decodeURIComponent(segs[i]);
    else if (parts[i] !== segs[i]) return null;
  }
  return params;
}

// ---- validation ----
function cleanKeys(input, fields, fallback = []) {
  const names = new Set(fields.map((f) => f.name));
  const keys = Array.isArray(input) ? input : fallback;
  return [...new Set(keys.map(String))].filter((name) => names.has(name));
}

function cleanUrl(value, label = "address") {
  try {
    const url = new URL(String(value ?? "").trim());
    if (!/^https?:$/.test(url.protocol)) throw new Error();
    return url.toString();
  } catch {
    throw new HttpError(400, `Enter a full ${label} starting with http:// or https://`);
  }
}

// Who is asking, for the request being handled: { user } for the dashboard, { key } for /v1.
const requestCtx = new AsyncLocalStorage();
const me = () => requestCtx.getStore()?.user ?? null;
const isAdmin = () => me()?.role === "admin";

function requireAdmin() {
  if (!isAdmin()) throw new HttpError(403, "Only an admin can do this");
}

// A project the caller may use: their own, any project for an admin, or the API key's project.
// Someone else's project answers "not found", so its existence is not revealed.
function requireTable(tableId) {
  const table = getTable(tableId);
  const store = requestCtx.getStore();
  const allowed = table && (store?.key ? store.key.table_id === table.id : isAdmin() || table.owner_id === me()?.id);
  if (!allowed) throw new HttpError(404, "Project not found");
  return table;
}

// The same check for things that belong to a project.
function requireOwned(sql, rowId, what) {
  const row = db.prepare(sql).get(rowId);
  if (!row) throw new HttpError(404, `${what} not found`);
  requireTable(row.table_id);
  return row;
}
const requireSite = (siteId) => requireOwned("SELECT * FROM sites WHERE id = ?", siteId, "Source");

// ---- routes ----
route("GET", "/api/health", async () => {
  const [crawler, ollama] = await Promise.all([crawlerUp(), ollamaUp()]);
  return { ok: crawler && ollama.ok, crawl4ai: { ok: crawler }, ollama, model: defaultModel() };
});

// Your projects; an admin sees every project, with its owner.
route("GET", "/api/tables", () => {
  const sql = `SELECT t.*, u.username AS owner, (SELECT COUNT(*) FROM rows r WHERE r.table_id = t.id) AS row_count
    FROM tables t LEFT JOIN users u ON u.id = t.owner_id ${isAdmin() ? "" : "WHERE t.owner_id = ?"} ORDER BY t.created_at DESC`;
  return db.prepare(sql).all(...(isAdmin() ? [] : [me().id])).map(parseTable);
});

// { schema } (JSON Schema, checkpoints in key_fields) or { fields } (list with checkpoint flags).
function readModel(body) {
  if (body.schema !== undefined) {
    const schema = readProjectSchema(body.schema);
    const checkpoints = body.key_fields ?? body.checkpoints;
    return { schema, fields: fieldsFromSchema(schema), checkpoints: Array.isArray(checkpoints) ? checkpoints : [] };
  }
  const { fields, checkpoints } = readFields(body.fields);
  return { schema: schemaFromFields(fields), fields, checkpoints };
}

route("POST", "/api/tables", ({ body }) => {
  const name = String(body.name ?? "").trim().slice(0, 80);
  if (!name) throw new HttpError(400, "Name the table");
  // The JSON model: a JSON Schema for one item, or (older style) a list of fields.
  const { schema, fields, checkpoints } = readModel(body);
  const sources = readSources(body.sources);
  const tableId = id();
  const model = body.model && validModelName(body.model) ? body.model.trim() : null;
  db.prepare("INSERT INTO tables (id, name, fields, key_fields, model, schema, owner_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
    tableId, name, JSON.stringify(fields), JSON.stringify(cleanKeys(body.key_fields ?? body.checkpoints, fields, checkpoints)), model, JSON.stringify(schema), me().id, now(),
  );
  const table = getTable(tableId);
  const added = addSources(table, sources);
  if (body.run === true) added.forEach((site) => startRun(site));
  return { ...table, sources_added: added.length };
});

route("GET", "/api/tables/:id", ({ params }) => requireTable(params.id));

// Rename, add or remove fields, change the duplicate checkpoints. Changing the checkpoints
// re-checks the rows already saved and merges those that now count as the same item.
route("PATCH", "/api/tables/:id", ({ params, body }) => {
  const table = requireTable(params.id);
  const name = body.name === undefined ? table.name : String(body.name).trim().slice(0, 80) || table.name;
  const read = body.schema === undefined && body.fields === undefined ? { schema: projectSchema(table), fields: table.fields, checkpoints: table.key_fields } : readModel(body);
  const fields = read.fields;
  const sources = readSources(body.sources);
  const keys = cleanKeys(body.key_fields ?? body.checkpoints, fields, body.fields === undefined && body.schema === undefined ? table.key_fields : read.checkpoints);
  let model = table.model ?? null;
  if (body.model !== undefined) {
    if (body.model === null || body.model === "") model = null;
    else if (!validModelName(body.model)) throw new HttpError(400, "That is not a model name, like qwen2.5:7b");
    else model = body.model.trim();
  }
  db.prepare("UPDATE tables SET name = ?, fields = ?, key_fields = ?, model = ?, schema = ? WHERE id = ?").run(name, JSON.stringify(fields), JSON.stringify(keys), model, JSON.stringify(read.schema), table.id);
  // A renamed field keeps its values: move them to the new name in every row.
  const renames = Object.entries(body.renames && typeof body.renames === "object" ? body.renames : {}).filter(
    ([from, to]) => table.fields.some((f) => f.name === from) && fields.some((f) => f.name === to),
  );
  if (renames.length) {
    const rows = db.prepare("SELECT id, data FROM rows WHERE table_id = ?").all(table.id);
    const save = db.prepare("UPDATE rows SET data = ? WHERE id = ?");
    for (const row of rows) {
      const data = JSON.parse(row.data);
      const moved = { ...data };
      for (const [from] of renames) delete moved[from];
      for (const [from, to] of renames) moved[to] = data[from] ?? "";
      save.run(JSON.stringify(moved), row.id);
    }
  }
  const newSources = addSources(table, sources);
  const updated = getTable(table.id);
  const keysChanged = JSON.stringify(keys) !== JSON.stringify(table.key_fields) || renames.some(([from]) => table.key_fields.includes(from));
  return { ...updated, folded: keysChanged ? rekey(updated) : 0, sources_added: newSources.length };
});

route("DELETE", "/api/tables/:id", ({ params }) => {
  requireTable(params.id);
  db.prepare("DELETE FROM tables WHERE id = ?").run(params.id);
  return { ok: true };
});

route("GET", "/api/tables/:id/rows", ({ params, query }) => {
  requireTable(params.id);
  const q = (query.get("q") || "").trim().toLowerCase();
  const limit = Math.min(500, Math.max(1, Number(query.get("limit")) || 200));
  const offset = Math.max(0, Number(query.get("offset")) || 0);
  const where = q ? "AND lower(data) LIKE ?" : "";
  const args = q ? [params.id, `%${q}%`] : [params.id];
  const total = db.prepare(`SELECT COUNT(*) AS n FROM rows WHERE table_id = ? ${where}`).get(...args).n;
  const rows = db.prepare(`SELECT * FROM rows WHERE table_id = ? ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...args, limit, offset);
  return { total, rows: rows.map(parseRow) };
});

function requireIdle(tableId) {
  const active = db.prepare("SELECT 1 FROM runs WHERE table_id = ? AND status IN ('queued','running','stopping')").get(tableId);
  if (active) throw new HttpError(409, "Stop the running scrapes first");
}

// Clear the data: every row, and the memory of which pages were read, so the next run
// reads every page again. Fields and sources stay.
route("DELETE", "/api/tables/:id/rows", ({ params }) => {
  requireTable(params.id);
  requireIdle(params.id);
  const removed = db.prepare("DELETE FROM rows WHERE table_id = ?").run(params.id).changes;
  db.prepare("DELETE FROM seen_urls WHERE table_id = ?").run(params.id);
  return { removed };
});

// Remove every source (and its run history). Rows stay.
route("DELETE", "/api/tables/:id/sites", ({ params }) => {
  requireTable(params.id);
  requireIdle(params.id);
  const removed = db.prepare("DELETE FROM sites WHERE table_id = ?").run(params.id).changes;
  return { removed };
});

route("DELETE", "/api/rows/:id", ({ params }) => {
  requireOwned("SELECT * FROM rows WHERE id = ?", params.id, "Row");
  db.prepare("DELETE FROM rows WHERE id = ?").run(params.id);
  return { ok: true };
});

// Every row with its sources, for importing into another app (Finders → Scrape Studio → Import).
route("GET", "/api/tables/:id/export.json", ({ params }) => {
  const table = requireTable(params.id);
  const rows = db.prepare("SELECT * FROM rows WHERE table_id = ? ORDER BY created_at").all(table.id).map(parseRow);
  const body = { project: table.name, exported_at: now(), schema: projectSchema(table), checkpoints: table.key_fields, rows };
  const filename = `${table.name.replace(/[^\w-]+/g, "-").replace(/^-|-$/g, "") || "table"}.json`;
  return { raw: JSON.stringify(body, null, 2), type: "application/json; charset=utf-8", headers: { "Content-Disposition": `attachment; filename="${filename}"` } };
});

// Push: where this project's rows are sent after each scrape. The key is never sent back.
route("GET", "/api/tables/:id/push", ({ params }) => pushSettings(requireTable(params.id)));

route("PATCH", "/api/tables/:id/push", ({ params, body }) => {
  const table = requireTable(params.id);
  let url = table.push_url ?? null;
  if (body.url !== undefined) {
    url = body.url ? validPushUrl(body.url) : null;
    if (body.url && !url) throw new HttpError(400, "The address must start with https:// or http://");
  }
  let key = table.push_key;
  if (body.clear_key === true) key = null;
  else if (typeof body.key === "string" && body.key.trim()) key = body.key.trim().slice(0, 500);
  db.prepare("UPDATE tables SET push_url = ?, push_key = ? WHERE id = ?").run(url, key, table.id);
  // A new destination has received nothing: every row is unsent for it.
  if (url !== (table.push_url ?? null)) db.prepare("UPDATE rows SET pushed_at = NULL, finders_state = NULL, finders_id = NULL WHERE table_id = ?").run(table.id);
  if (url) pushSoon(table.id, 2_000, "new address");
  return pushSettings(getTable(table.id));
});

// Send every row now (the first time, or after changing the destination).
route("POST", "/api/tables/:id/push", async ({ params }) => {
  const table = requireTable(params.id);
  if (!table.push_url) throw new HttpError(400, "Set the address to send rows to first");
  const status = await pushRows(table.id, { all: true, reason: "manual" });
  if (status?.status === "busy") throw new HttpError(409, "Already sending this project's rows");
  return pushSettings(getTable(table.id));
});

route("GET", "/api/tables/:id/export.csv", ({ params }) => {
  const table = requireTable(params.id);
  const rows = db.prepare("SELECT * FROM rows WHERE table_id = ? ORDER BY created_at").all(table.id).map(parseRow);
  const cell = (value) => {
    const text = String(value ?? "");
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const header = [...table.fields.map((f) => f.name), "Sources", "First seen"];
  const lines = [header.map(cell).join(",")];
  for (const row of rows) lines.push([...table.fields.map((f) => row.data[f.name]), row.sources.join(" "), row.created_at].map(cell).join(","));
  const filename = `${table.name.replace(/[^\w-]+/g, "-").replace(/^-|-$/g, "") || "table"}.csv`;
  return { raw: `﻿${lines.join("\r\n")}`, type: "text/csv; charset=utf-8", headers: { "Content-Disposition": `attachment; filename="${filename}"` } };
});

route("GET", "/api/tables/:id/sites", ({ params }) => {
  requireTable(params.id);
  const sites = db.prepare("SELECT * FROM sites WHERE table_id = ? ORDER BY created_at").all(params.id);
  const lastRun = db.prepare("SELECT * FROM runs WHERE site_id = ? ORDER BY started_at DESC LIMIT 1");
  return sites.map((site) => ({ ...site, last_run: lastRun.get(site.id) ?? null }));
});

// Depth stored for "every branch". Page limits stop a run that would never end.
const ALL_DEPTH = 99;
const MAX_PAGES = 20000;

// A source is a site the table is filled from. Checks everything before anything is saved.
function readSource(input) {
  const body = typeof input === "string" ? { url: input } : input || {};
  const url = cleanUrl(body.url);
  // A public Telegram channel: its posts are the items, max_pages pages of ~20 posts back.
  if (isTelegram(url)) {
    const channel = telegramChannel(url);
    if (!channel) throw new HttpError(400, "Only public Telegram channels can be scraped. Use the channel's address, like https://t.me/channelname (not an invite link)");
    const pages = Math.min(500, Math.max(1, Number(body.max_pages) || 10));
    return { url: `https://t.me/${channel}`, mode: "list", page_pattern: null, max_pages: pages, depth: 0, link_filter: null, anyMode: true };
  }
  const mode = ["site", "list", "links"].includes(body.mode) ? body.mode : "site";
  const pattern = String(body.page_pattern ?? "").trim();
  if (pattern && !pattern.includes("{page}")) throw new HttpError(400, "The page pattern needs {page} where the page number goes");
  if (pattern) cleanUrl(pattern.replaceAll("{page}", "2"), "page pattern");
  // The page limit is the safety stop: how many pages a run opens at most.
  // Depth: how many links away from the start a whole-site crawl goes. "all" (the default,
  // a complete scrape) follows every branch; the crawl never leaves the site either way.
  const depthIn = body.complete === true ? "all" : body.depth;
  const rawDepth = depthIn === "" || depthIn === null || depthIn === undefined || depthIn === "all" ? NaN : Number(depthIn);
  const depth = Number.isFinite(rawDepth) ? Math.min(20, Math.max(0, rawDepth)) : ALL_DEPTH;
  const complete = mode === "site" && depth >= ALL_DEPTH;
  const maxPages = Math.min(MAX_PAGES, Math.max(1, Number(body.max_pages) || (complete ? 5000 : mode === "site" ? 300 : 100)));
  // A plain address (no mode given) matches an existing source at that address, whatever its mode.
  const anyMode = typeof input === "string" || !body.mode;
  return { url, mode, page_pattern: pattern || null, max_pages: maxPages, depth, link_filter: String(body.link_filter ?? "").trim() || null, anyMode };
}

function readSources(input) {
  if (input === undefined || input === null) return [];
  const list = typeof input === "string" ? input.split(/[\s,]+/).filter(Boolean) : input;
  if (!Array.isArray(list)) throw new HttpError(400, "Sources must be a list");
  if (list.length > 100) throw new HttpError(400, "Up to 100 sources at once");
  return list.map(readSource);
}

function insertSource(tableId, source) {
  const siteId = id();
  db.prepare("INSERT INTO sites (id, table_id, url, mode, page_pattern, max_pages, depth, link_filter, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    siteId, tableId, source.url, source.mode, source.page_pattern, source.max_pages, source.depth, source.link_filter, now(),
  );
  return db.prepare("SELECT * FROM sites WHERE id = ?").get(siteId);
}

// Sources the table does not have yet: the same address and mode is the same source.
function addSources(table, sources) {
  const existing = db.prepare("SELECT url, mode FROM sites WHERE table_id = ?").all(table.id);
  const has = (source) => existing.some((site) => site.url === source.url && (source.anyMode || site.mode === source.mode));
  return sources.filter((source) => !has(source)).map((source) => insertSource(table.id, source));
}

// One address, or several at once: { urls: [...] } or { urls: "one per line" } with shared settings.
route("POST", "/api/tables/:id/sites", ({ params, body }) => {
  const table = requireTable(params.id);
  const { urls, url, run, sources, ...settings } = body;
  // { sources: [{ url, mode, ... }] } gives each site its own settings; { urls } shares one set.
  const list =
    sources !== undefined ? readSources(sources) : urls !== undefined ? readSources(urls).map((s) => readSource({ ...settings, url: s.url })) : [readSource(body)];
  if (!list.length) throw new HttpError(400, "Enter at least one address");
  const added = addSources(table, list);
  const runs = run === false ? [] : added.map((site) => startRun(site));
  return { added: added.length, skipped: list.length - added.length, sites: added, run_ids: runs };
});

route("POST", "/api/tables/:id/run", ({ params, body }) => {
  const table = requireTable(params.id);
  const sites = db.prepare("SELECT * FROM sites WHERE table_id = ? ORDER BY created_at").all(table.id);
  if (!sites.length) throw new HttpError(400, "Add a source first");
  return { run_ids: sites.map((site) => startRun(site, { refresh: body.refresh === true })) };
});

// The whole table as JSON: name, fields with checkpoints, and sources. POST it to
// /api/tables to make a copy, or paste it in the page's JSON tab.
route("GET", "/api/tables/:id/definition", ({ params }) => {
  const table = requireTable(params.id);
  return definitionOf(table);
});

function definitionOf(table) {
  const sites = db.prepare("SELECT * FROM sites WHERE table_id = ? ORDER BY created_at").all(table.id);
  return {
    name: table.name,
    ...(table.model ? { model: table.model } : {}),
    schema: projectSchema(table),
    checkpoints: table.key_fields,
    sources: sites.map((site) => {
      const source = { url: site.url, mode: site.mode, max_pages: site.max_pages };
      if (site.mode === "site") source.depth = site.depth >= ALL_DEPTH ? "all" : site.depth;
      if (site.page_pattern) source.page_pattern = site.page_pattern;
      if (site.link_filter) source.link_filter = site.link_filter;
      return source;
    }),
  };
}

// Change one source's address or settings. Not while it is scraping.
route("PATCH", "/api/sites/:id", ({ params, body }) => {
  const site = requireSite(params.id);
  const active = db.prepare("SELECT 1 FROM runs WHERE site_id = ? AND status IN ('queued','running','stopping')").get(site.id);
  if (active) throw new HttpError(409, "Stop the run first");
  const next = readSource({ url: site.url, ...body });
  const clash = db.prepare("SELECT 1 FROM sites WHERE table_id = ? AND url = ? AND mode = ? AND id <> ?").get(site.table_id, next.url, next.mode, site.id);
  if (clash) throw new HttpError(409, "This project already has that address with the same scope");
  db.prepare("UPDATE sites SET url = ?, mode = ?, page_pattern = ?, max_pages = ?, depth = ?, link_filter = ? WHERE id = ?").run(
    next.url, next.mode, next.page_pattern, next.max_pages, next.depth, next.link_filter, site.id,
  );
  return db.prepare("SELECT * FROM sites WHERE id = ?").get(site.id);
});

route("POST", "/api/sites/:id/run", ({ params, body }) => {
  const site = requireSite(params.id);
  return { run_id: startRun(site, { refresh: body.refresh === true }) };
});

route("DELETE", "/api/sites/:id", ({ params }) => {
  requireSite(params.id);
  const active = db.prepare("SELECT id FROM runs WHERE site_id = ? AND status IN ('queued','running','stopping')").get(params.id);
  if (active) throw new HttpError(409, "Stop the run first");
  db.prepare("DELETE FROM sites WHERE id = ?").run(params.id);
  return { ok: true };
});

route("GET", "/api/tables/:id/runs", ({ params }) =>
  requireTable(params.id) &&
  db.prepare("SELECT runs.*, sites.url FROM runs JOIN sites ON sites.id = runs.site_id WHERE runs.table_id = ? ORDER BY started_at DESC LIMIT 20").all(params.id),
);

route("POST", "/api/runs/:id/stop", ({ params }) => {
  requireOwned("SELECT * FROM runs WHERE id = ?", params.id, "Run");
  stopRun(params.id);
  return { ok: true };
});

// ---- accounts ----
// Routes under /api/auth answer without a session; every other /api route needs one.
route("GET", "/api/auth/status", ({ req }) => auth.status(req));

// The very first account, made on the first visit, is the admin.
route("POST", "/api/auth/setup", ({ req, body, reply }) => {
  if (auth.userCount()) throw new HttpError(409, "An admin already exists. Sign in instead.");
  const user = auth.createUser(body.username, String(body.password ?? ""), "admin");
  reply.cookie = auth.sessionCookie(user, req);
  return { ok: true, user: auth.publicUser(user) };
});

route("POST", "/api/auth/signup", ({ req, body, reply }) => {
  if (!auth.userCount()) throw new HttpError(409, "Create the admin account first");
  if (!auth.allowSignup()) throw new HttpError(403, "Sign-ups are closed. Ask the admin for an account.");
  const ip = req.socket.remoteAddress || "?";
  if (!auth.allowAttempt(ip)) throw new HttpError(429, "Too many attempts. Wait 10 minutes and try again.");
  const user = auth.createUser(body.username, String(body.password ?? ""), "user");
  reply.cookie = auth.sessionCookie(user, req);
  return { ok: true, user: auth.publicUser(user) };
});

route("POST", "/api/auth/login", ({ req, body, reply }) => {
  const ip = req.socket.remoteAddress || "?";
  if (!auth.allowAttempt(ip)) throw new HttpError(429, "Too many attempts. Wait 10 minutes and try again.");
  const user = auth.checkLogin(body.username, String(body.password ?? ""));
  if (!user) throw new HttpError(401, "Wrong username or password");
  auth.clearAttempts(ip);
  reply.cookie = auth.sessionCookie(user, req);
  return { ok: true, user: auth.publicUser(user) };
});

route("POST", "/api/auth/logout", ({ reply }) => {
  reply.cookie = auth.clearCookie();
  return { ok: true };
});

route("POST", "/api/auth/password", ({ req, body, reply }) => {
  const user = auth.currentUser(req);
  if (!user) throw new HttpError(401, "Sign in first");
  if (!auth.passwordMatches(user, String(body.current ?? ""))) throw new HttpError(400, "The current password is wrong");
  const updated = auth.changePassword(user.id, String(body.password ?? ""));
  reply.cookie = auth.sessionCookie(updated, req);
  return { ok: true };
});

// ---- admin: users, every project with its keys, every key ----
const userStats = `SELECT u.*,
  (SELECT COUNT(*) FROM tables t WHERE t.owner_id = u.id) AS projects,
  (SELECT COUNT(*) FROM api_keys k JOIN tables t ON t.id = k.table_id WHERE t.owner_id = u.id AND k.revoked_at IS NULL) AS keys
  FROM users u`;

route("GET", "/api/admin/users", () => {
  requireAdmin();
  return db
    .prepare(`${userStats} ORDER BY u.created_at`)
    .all()
    .map((u) => ({ ...auth.publicUser(u), projects: u.projects, keys: u.keys, credit_limit: u.credit_limit ?? null, month: usage.userMonth(u.id) }));
});

route("POST", "/api/admin/users", ({ body }) => {
  requireAdmin();
  const user = auth.createUser(body.username, String(body.password ?? ""), body.role === "admin" ? "admin" : "user");
  return auth.publicUser(user);
});

route("PATCH", "/api/admin/users/:id", ({ params, body }) => {
  requireAdmin();
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(params.id);
  if (!user) throw new HttpError(404, "User not found");
  if (user.id === me().id && (body.role === "user" || body.disabled === true)) throw new HttpError(400, "You can't remove your own admin access or disable yourself");
  if (body.role === "admin" || body.role === "user") db.prepare("UPDATE users SET role = ? WHERE id = ?").run(body.role, user.id);
  // Disabling signs the user out everywhere; their API keys keep working until revoked.
  if (typeof body.disabled === "boolean") db.prepare("UPDATE users SET disabled = ?, session_version = session_version + 1 WHERE id = ?").run(body.disabled ? 1 : 0, user.id);
  if (body.password) auth.changePassword(user.id, String(body.password));
  if (body.credit_limit !== undefined) {
    const v = body.credit_limit === null || body.credit_limit === "" ? null : Math.max(0, Math.round(Number(body.credit_limit)));
    db.prepare("UPDATE users SET credit_limit = ? WHERE id = ?").run(Number.isFinite(v) ? v : null, user.id);
  }
  return auth.publicUser(db.prepare("SELECT * FROM users WHERE id = ?").get(user.id));
});

// Deleting a user deletes their projects, data and keys.
route("DELETE", "/api/admin/users/:id", ({ params }) => {
  requireAdmin();
  if (params.id === me().id) throw new HttpError(400, "You can't delete your own account");
  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(params.id);
  if (!user) throw new HttpError(404, "User not found");
  const running = db.prepare("SELECT 1 FROM runs JOIN tables t ON t.id = runs.table_id WHERE t.owner_id = ? AND runs.status IN ('queued','running','stopping')").get(user.id);
  if (running) throw new HttpError(409, "Stop this user's running scrapes first");
  const projects = db.prepare("DELETE FROM tables WHERE owner_id = ?").run(user.id).changes;
  db.prepare("DELETE FROM users WHERE id = ?").run(user.id);
  return { ok: true, projects_deleted: projects };
});

// Every project with its owner and its keys, for the admin's "projects and keys" view.
route("GET", "/api/admin/projects", () => {
  requireAdmin();
  const projects = db
    .prepare(
      `SELECT t.id, t.name, t.model, t.created_at, u.username AS owner, u.id AS owner_id,
         (SELECT COUNT(*) FROM rows r WHERE r.table_id = t.id) AS rows,
         (SELECT COUNT(*) FROM sites s WHERE s.table_id = t.id) AS sources
       FROM tables t LEFT JOIN users u ON u.id = t.owner_id ORDER BY u.username, t.created_at DESC`,
    )
    .all();
  const keys = listAllKeys().map((k) => ({ ...k, month: usage.keyMonth(k.id) }));
  return projects.map((p) => ({ ...p, keys: keys.filter((k) => k.table_id === p.id) }));
});

route("GET", "/api/admin/keys", () => {
  requireAdmin();
  const owners = new Map(db.prepare("SELECT t.id, u.username FROM tables t LEFT JOIN users u ON u.id = t.owner_id").all().map((r) => [r.id, r.username]));
  return listAllKeys().map((k) => ({ ...k, owner: owners.get(k.table_id) ?? null, month: usage.keyMonth(k.id) }));
});

route("GET", "/api/admin/settings", () => {
  requireAdmin();
  return { allow_signup: auth.allowSignup(), default_model: defaultModel(), default_rate_limit: usage.defaultRateLimit() };
});

route("PATCH", "/api/admin/settings", ({ body }) => {
  requireAdmin();
  if (typeof body.allow_signup === "boolean") auth.setAllowSignup(body.allow_signup);
  if (body.default_rate_limit !== undefined) setSetting("default_rate_limit", Math.min(10_000, Math.max(1, Math.round(Number(body.default_rate_limit) || 60))));
  return { allow_signup: auth.allowSignup(), default_model: defaultModel(), default_rate_limit: usage.defaultRateLimit() };
});

// ---- dashboard overview: totals across your projects (all projects for an admin) ----
const scope = (alias) => (isAdmin() ? "" : `WHERE ${alias}.owner_id = ?`);
const scopeArgs = () => (isAdmin() ? [] : [me().id]);
route("GET", "/api/overview", () => {
  const projects = db
    .prepare(
      `SELECT t.id, t.name, t.model, (SELECT username FROM users WHERE id = t.owner_id) AS owner,
         (SELECT COUNT(*) FROM rows r WHERE r.table_id = t.id) AS rows,
         (SELECT COUNT(*) FROM sites s WHERE s.table_id = t.id) AS sources,
         (SELECT COUNT(*) FROM api_keys k WHERE k.table_id = t.id AND k.revoked_at IS NULL) AS keys,
         (SELECT MAX(updated_at) FROM rows r WHERE r.table_id = t.id) AS updated_at
       FROM tables t ${scope("t")} ORDER BY t.created_at DESC`,
    )
    .all(...scopeArgs());
  const runs = db
    .prepare(`SELECT runs.*, sites.url, tables.name AS project FROM runs JOIN sites ON sites.id = runs.site_id JOIN tables ON tables.id = runs.table_id ${scope("tables")} ORDER BY runs.started_at DESC LIMIT 12`)
    .all(...scopeArgs());
  const active = db.prepare(`SELECT COUNT(*) AS n FROM runs JOIN tables ON tables.id = runs.table_id ${scope("tables")} ${isAdmin() ? "WHERE" : "AND"} runs.status IN ('queued','running','stopping')`).get(...scopeArgs()).n;
  const week = new Date(Date.now() - 7 * 86400_000).toISOString();
  const addedWeek = db.prepare(`SELECT COUNT(*) AS n FROM rows JOIN tables ON tables.id = rows.table_id ${scope("tables")} ${isAdmin() ? "WHERE" : "AND"} rows.created_at > ?`).get(...scopeArgs(), week).n;
  return {
    totals: {
      projects: projects.length,
      rows: projects.reduce((n, p) => n + p.rows, 0),
      sources: projects.reduce((n, p) => n + p.sources, 0),
      keys: projects.reduce((n, p) => n + p.keys, 0),
      active,
      added_week: addedWeek,
    },
    projects,
    runs,
    default_model: defaultModel(),
  };
});

// ---- models ----
route("GET", "/api/models", async () => {
  let installed = [];
  let error = null;
  try {
    installed = await listModels();
  } catch (err) {
    error = err.message;
  }
  return { installed, default: defaultModel(), suggested: SUGGESTED, catalog: CATALOG, pulls: pullStatus(), error };
});

route("POST", "/api/models/pull", ({ body }) => {
  requireAdmin();
  const name = String(body.name ?? "").trim();
  if (!validModelName(name)) throw new HttpError(400, "Enter a model name from ollama.com/library, like qwen2.5:7b");
  const { controller, ...job } = startPull(name);
  return job;
});

route("POST", "/api/models/pull/cancel", ({ body }) => {
  requireAdmin();
  const name = String(body.name ?? "").trim();
  if (!cancelPull(name)) throw new HttpError(409, "That model is not downloading");
  return { ok: true };
});

route("POST", "/api/models/pull/dismiss", ({ body }) => {
  requireAdmin();
  dismissPull(String(body.name ?? "").trim());
  return { ok: true };
});

route("DELETE", "/api/models/:name", async ({ params }) => {
  requireAdmin();
  const name = params.name;
  const users = db.prepare("SELECT name FROM tables WHERE model = ?").all(name).map((t) => t.name);
  if (users.length) throw new HttpError(409, `Used by ${users.join(", ")}. Pick another model there first.`);
  await deleteModel(name);
  return { ok: true };
});

route("GET", "/api/settings", () => ({ default_model: defaultModel() }));

route("PATCH", "/api/settings", ({ body }) => {
  requireAdmin();
  if (body.default_model !== undefined) {
    if (body.default_model && !validModelName(body.default_model)) throw new HttpError(400, "That is not a model name, like qwen2.5:7b");
    setDefaultModel(body.default_model || null);
  }
  return { default_model: defaultModel() };
});

// ---- API keys (managed here, used on /v1) ----
route("GET", "/api/tables/:id/keys", ({ params }) => {
  requireTable(params.id);
  return listKeys(params.id).map((k) => ({ ...k, month: usage.keyMonth(k.id) }));
});

route("POST", "/api/tables/:id/keys", ({ params, body }) => {
  requireTable(params.id);
  const name = String(body.name ?? "").trim().slice(0, 60) || "API key";
  return createKey(params.id, name);
});

const requireKey = (keyId) => requireOwned("SELECT * FROM api_keys WHERE id = ?", keyId, "Key");

route("POST", "/api/keys/:id/revoke", ({ params }) => {
  requireKey(params.id);
  if (!revokeKey(params.id)) throw new HttpError(404, "Key not found or already revoked");
  return { ok: true };
});

// A key's monthly credit limit and requests per minute (empty = unlimited / the default).
route("PATCH", "/api/keys/:id", ({ params, body }) => {
  requireKey(params.id);
  const limit = (v, max) => (v === null || v === "" ? null : Math.min(max, Math.max(0, Math.round(Number(v)))));
  if (body.credit_limit !== undefined) db.prepare("UPDATE api_keys SET credit_limit = ? WHERE id = ?").run(limit(body.credit_limit, usage.UNLIMITED), params.id);
  if (body.rate_limit !== undefined) db.prepare("UPDATE api_keys SET rate_limit = ? WHERE id = ?").run(limit(body.rate_limit, 10_000), params.id);
  if (typeof body.name === "string" && body.name.trim()) db.prepare("UPDATE api_keys SET name = ? WHERE id = ?").run(body.name.trim().slice(0, 60), params.id);
  return { ok: true };
});

// Credits and tokens: your own usage, or everyone's for an admin (?all=1).
route("GET", "/api/usage", ({ query }) => {
  const days = Math.min(365, Math.max(1, Number(query.get("days")) || 30));
  const all = isAdmin() && query.get("all") === "1";
  return { ...usage.report({ userId: all ? null : me().id, days }), costs: usage.COSTS, default_rate_limit: usage.defaultRateLimit() };
});

route("DELETE", "/api/keys/:id", ({ params }) => {
  requireKey(params.id);
  if (!deleteKey(params.id)) throw new HttpError(404, "Key not found");
  return { ok: true };
});

// ---- project API for other apps: /v2/project/... (and /v1), scoped to the key's project ----
// (scrape, crawl, batch, map, extract and usage are in api.js.)
v1("GET", "/project", ({ key }) => {
  const table = requireTable(key.table_id);
  const rows = db.prepare("SELECT COUNT(*) AS n FROM rows WHERE table_id = ?").get(table.id).n;
  return { success: true, id: table.id, ...definitionOf(table), model: table.model || defaultModel(), rows };
});

v1("GET", "/project/rows", ({ key, query }) => {
  const q = (query.get("q") || "").trim().toLowerCase();
  const limit = Math.min(1000, Math.max(1, Number(query.get("limit")) || 100));
  const offset = Math.max(0, Number(query.get("offset")) || 0);
  const since = query.get("since");
  const where = [q ? "lower(data) LIKE ?" : "", since ? "updated_at > ?" : ""].filter(Boolean).map((w) => ` AND ${w}`).join("");
  const args = [key.table_id, ...(q ? [`%${q}%`] : []), ...(since ? [since] : [])];
  const total = db.prepare(`SELECT COUNT(*) AS n FROM rows WHERE table_id = ?${where}`).get(...args).n;
  const rows = db.prepare(`SELECT * FROM rows WHERE table_id = ?${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...args, limit, offset);
  return { total, limit, offset, rows: rows.map((r) => ({ id: r.id, ...parseRow(r) })) };
});

v1("GET", "/project/sources", ({ key }) => {
  const lastRun = db.prepare("SELECT id, status, done, total, added, merged, failed, started_at, finished_at FROM runs WHERE site_id = ? ORDER BY started_at DESC LIMIT 1");
  return db.prepare("SELECT * FROM sites WHERE table_id = ? ORDER BY created_at").all(key.table_id).map((site) => ({ ...site, last_run: lastRun.get(site.id) ?? null }));
});

v1("POST", "/project/sources", ({ key, body }) => {
  const table = requireTable(key.table_id);
  const list = body.sources !== undefined ? readSources(body.sources) : [readSource(body)];
  const added = addSources(table, list);
  const runs = body.run === true ? added.map((site) => startRun(site)) : [];
  return { added: added.length, skipped: list.length - added.length, sources: added, run_ids: runs };
});

v1("POST", "/project/scrape", ({ key, body }) => {
  const sites = db.prepare("SELECT * FROM sites WHERE table_id = ? ORDER BY created_at").all(key.table_id);
  const chosen = body.source_id ? sites.filter((s) => s.id === body.source_id) : sites;
  if (!chosen.length) throw new HttpError(body.source_id ? 404 : 400, body.source_id ? "Source not found" : "This project has no sources");
  return { run_ids: chosen.map((site) => startRun(site, { refresh: body.refresh === true })) };
});

v1("GET", "/project/runs", ({ key }) =>
  db.prepare("SELECT runs.*, sites.url FROM runs JOIN sites ON sites.id = runs.site_id WHERE runs.table_id = ? ORDER BY started_at DESC LIMIT 50").all(key.table_id),
);

v1("POST", "/project/runs/:id/stop", ({ key, params }) => {
  const run = db.prepare("SELECT id FROM runs WHERE id = ? AND table_id = ?").get(params.id, key.table_id);
  if (!run) throw new HttpError(404, "Run not found");
  stopRun(run.id);
  return { ok: true };
});

// Read one page now with this project's fields and model. Takes as long as Ollama needs
// (often a minute or more on a CPU). { save: true } also adds the records to the table.
let extracting = 0;
v1("POST", "/project/extract", async ({ key, body, req }) => {
  const table = requireTable(key.table_id);
  const url = cleanUrl(body.url);
  if (extracting >= 2) throw new HttpError(429, "Two extractions are already running; try again shortly");
  extracting += 1;
  let signal;
  try {
    const ctx = { key, user_id: table.owner_id };
    usage.rateLimit(key);
    usage.ensure(ctx, usage.COSTS.page + usage.COSTS.json);
    signal = untilGone(req, (17 + WRITE_MINUTES * writtenFields(projectSchema(table)).length) * 60_000);
    const page = await crawl(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]) });
    if (page.markdown.length < 100) throw new HttpError(422, page.error || "The page came back empty");
    const records = [];
    let tokens = 0;
    await extractMany(table.fields, page.markdown, {
      model: table.model || undefined,
      schema: projectSchema(table),
      signal,
      onRecords: (found) => records.push(...found),
      onTokens: (t) => (tokens += t),
    });
    usage.record(ctx, "project/extract", usage.COSTS.page + usage.COSTS.json, tokens);
    const clean = records.filter((r) => r && Object.values(r).some((v) => v !== null && v !== "" && !(Array.isArray(v) && !v.length)));
    let saved = null;
    if (body.save === true) {
      saved = { added: 0, merged: 0 };
      for (const record of clean) {
        const result = saveRecord(table, record, url);
        if (result === "added") saved.added += 1;
        if (result === "merged") saved.merged += 1;
      }
    }
    return { url, model: table.model || defaultModel(), records: clean, saved };
  } catch (err) {
    throw (signal && stopped(signal)) ?? err;
  } finally {
    signal?.done();
    extracting -= 1;
  }
});

registerApi(route);

// ---- server ----
async function readBody(req) {
  let size = 0;
  const parts = [];
  for await (const part of req) {
    size += part.length;
    if (size > 1_000_000) throw new HttpError(413, "Request too large");
    parts.push(part);
  }
  if (!parts.length) return {};
  try {
    return JSON.parse(Buffer.concat(parts).toString());
  } catch {
    throw new HttpError(400, "Send JSON");
  }
}

// The SDKs, to download straight from your server (they are also in sdk/ to install).
const SDK_DIR = fileURLToPath(new URL("../sdk/", import.meta.url));
const SDK_FILES = {
  "/sdk/sharkcrawl.mjs": ["js/index.mjs", "text/javascript; charset=utf-8"],
  "/sdk/sharkcrawl.d.ts": ["js/index.d.ts", "text/plain; charset=utf-8"],
  "/sdk/sharkcrawl.py": ["python/sharkcrawl.py", "text/x-python; charset=utf-8"],
};
async function serveSdk(path, res) {
  const entry = SDK_FILES[path];
  if (!entry || !existsSync(join(SDK_DIR, entry[0]))) throw new HttpError(404, "Not found");
  res.writeHead(200, { "Content-Type": entry[1], "Access-Control-Allow-Origin": "*", "Cache-Control": "no-cache" });
  res.end(await readFile(join(SDK_DIR, entry[0])));
}

async function serveStatic(path, res) {
  if (!existsSync(PUBLIC)) {
    res.writeHead(503, { "Content-Type": "text/plain" });
    return res.end("The web app is not built yet. Run: npm run build");
  }
  let file = normalizePath(join(PUBLIC, path === "/" ? "index.html" : decodeURIComponent(path)));
  if (!file.startsWith(PUBLIC)) throw new HttpError(404, "Not found");
  // Pages of the app (/app/..., /docs) are routes of index.html.
  if (!extname(file) || !existsSync(file)) {
    if (extname(file) && !file.endsWith(".html")) throw new HttpError(404, "Not found");
    file = join(PUBLIC, "index.html");
  }
  const content = await readFile(file);
  // Built files have hashed names and can be cached; index.html is re-checked every load.
  const cache = file.endsWith("index.html") ? "no-cache" : "public, max-age=31536000, immutable";
  res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream", "Cache-Control": cache });
  res.end(content);
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Max-Age": "600",
};

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://local");
  // /v1 and /v2: the API for other apps, authenticated with API keys.
  const isV1 = url.pathname.startsWith("/v1/") || url.pathname.startsWith("/v2/");
  const extra = isV1 ? { ...CORS } : {};
  try {
    let key = null;
    let user = null;
    if (isV1) {
      if (req.method === "OPTIONS") {
        res.writeHead(204, CORS);
        return res.end();
      }
      const header = req.headers.authorization || "";
      key = verifyKey(header.startsWith("Bearer ") ? header.slice(7).trim() : String(req.headers["x-api-key"] || ""));
      if (!key) throw new HttpError(401, "Unauthorized: Invalid token. Send your API key as Authorization: Bearer sc-...");
    } else if (url.pathname.startsWith("/api/")) {
      user = auth.currentUser(req);
      // The pages are public; the dashboard's data needs a signed-in user.
      if (!user && url.pathname !== "/api/health" && !url.pathname.startsWith("/api/auth/")) throw new HttpError(401, "Sign in to the dashboard");
    }
    if (url.pathname.startsWith("/sdk/")) return await serveSdk(url.pathname, res);
    if (!isV1 && !url.pathname.startsWith("/api/")) return await serveStatic(url.pathname, res);
    for (const r of routes) {
      if (r.method !== req.method) continue;
      if (isV1 !== (r.parts[0] === "v1" || r.parts[0] === "v2")) continue;
      const params = match(r.parts, url.pathname);
      if (!params) continue;
      const body = req.method === "POST" || req.method === "PATCH" ? await readBody(req) : {};
      const reply = {};
      const result = await requestCtx.run({ user, key }, () => r.handler({ params, body, query: url.searchParams, key, req, reply }));
      if (reply.cookie) extra["Set-Cookie"] = reply.cookie;
      if (result && result.raw !== undefined) {
        res.writeHead(200, { "Content-Type": result.type, ...result.headers, ...extra });
        return res.end(result.raw);
      }
      res.writeHead(200, { "Content-Type": "application/json", ...extra });
      return res.end(JSON.stringify(result));
    }
    throw new HttpError(404, "Not found");
  } catch (err) {
    const status = Number.isInteger(err?.status) ? err.status : 500;
    if (status === 500) console.error(err);
    if (!res.headersSent) res.writeHead(status, { "Content-Type": "application/json", ...extra });
    const message = status === 500 && !err.code ? "An unexpected error occurred on the server." : err.message;
    // The API answers { success: false, error, code }; `message` is kept for the dashboard.
    res.end(JSON.stringify(isV1 ? { success: false, error: message, ...(err.code ? { code: err.code } : {}), message } : { message }));
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Sharkcrawl on http://${HOST}:${PORT}`);
  // Rows that had not reached their push destination before a restart go now, and scrapes
  // the restart interrupted carry on.
  pushPendingAll();
  void resumeInterrupted().catch((err) => console.warn(`Could not resume scrapes: ${err.message}`));
});
