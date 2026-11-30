// Storage: one SQLite file. A "table" is a set of fields you want from sites; sites feed
// it; runs are scrapes of a site; rows are the records, one per unique item.
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";

// Installs from before the rename keep their database file.
const file = process.env.DB_FILE || (existsSync("./data/field-scraper.db") && !existsSync("./data/sharkcrawl.db") ? "./data/field-scraper.db" : "./data/sharkcrawl.db");
if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });

export const db = new DatabaseSync(file);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS tables (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    fields TEXT NOT NULL,        -- JSON [{ name, hint }]
    key_fields TEXT NOT NULL,    -- JSON [field name], the duplicate checkpoints
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sites (
    id TEXT PRIMARY KEY,
    table_id TEXT NOT NULL REFERENCES tables(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    mode TEXT NOT NULL,          -- "site", "list" or "links" (see runner.js)
    page_pattern TEXT,           -- e.g. https://site.com/page/{page}/
    max_pages INTEGER NOT NULL DEFAULT 1,
    link_filter TEXT,            -- only open links containing this text
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY,
    table_id TEXT NOT NULL REFERENCES tables(id) ON DELETE CASCADE,
    site_id TEXT NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
    status TEXT NOT NULL,        -- queued, running, stopping, done, stopped, error
    done INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL DEFAULT 0,
    added INTEGER NOT NULL DEFAULT 0,
    merged INTEGER NOT NULL DEFAULT 0,
    skipped INTEGER NOT NULL DEFAULT 0,
    message TEXT NOT NULL DEFAULT '',
    started_at TEXT NOT NULL,
    finished_at TEXT
  );
  CREATE TABLE IF NOT EXISTS rows (
    id TEXT PRIMARY KEY,
    table_id TEXT NOT NULL REFERENCES tables(id) ON DELETE CASCADE,
    data TEXT NOT NULL,          -- JSON { field: value }
    dedupe_key TEXT,             -- normalized key fields; null when they are empty
    sources TEXT NOT NULL,       -- JSON [url], every page this record was seen on
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS rows_key ON rows(table_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
  CREATE INDEX IF NOT EXISTS rows_table ON rows(table_id, created_at);
  CREATE TABLE IF NOT EXISTS seen_urls (
    table_id TEXT NOT NULL REFERENCES tables(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    PRIMARY KEY (table_id, url)
  );
`);
// Columns added after the first version.
function addColumn(table, column, definition) {
  const has = db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column);
  if (!has) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}
addColumn("sites", "depth", "INTEGER NOT NULL DEFAULT 2");
addColumn("seen_urls", "hash", "TEXT");
// The Ollama model this project reads pages with; empty means the app's default.
addColumn("tables", "model", "TEXT");

db.exec(`
  -- API keys for other apps. Each key belongs to one project; only its hash is kept.
  CREATE TABLE IF NOT EXISTS api_keys (
    id TEXT PRIMARY KEY,
    table_id TEXT NOT NULL REFERENCES tables(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    prefix TEXT NOT NULL,
    hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    last_used_at TEXT,
    revoked_at TEXT
  );
  -- App-wide settings, such as the default model.
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);

addColumn("api_keys", "request_count", "INTEGER NOT NULL DEFAULT 0");

db.exec(`
  -- People who sign in. The first account is an admin; admins see and manage everything.
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',      -- 'admin' or 'user'
    disabled INTEGER NOT NULL DEFAULT 0,
    session_version INTEGER NOT NULL DEFAULT 1,  -- raised to sign a user out everywhere
    created_at TEXT NOT NULL,
    last_login_at TEXT
  );
`);
// Each project belongs to the user who made it. Projects from before accounts existed
// are given to the first admin.
addColumn("tables", "owner_id", "TEXT");
// The project's JSON Schema for one item (what the model fills). Fields are its top-level properties.
addColumn("tables", "schema", "TEXT");
// Monthly credit limits (empty = unlimited) and a per-key rate limit (requests per minute).
addColumn("users", "credit_limit", "INTEGER");
addColumn("api_keys", "credit_limit", "INTEGER");
// Push: send the project's rows to another app (Finders' ingest API, say) after each scrape.
addColumn("tables", "push_url", "TEXT");
addColumn("tables", "push_key", "TEXT");
addColumn("tables", "push_status", "TEXT");
// Per row: the version delivered to the push destination (its updated_at when sent), and what
// the destination's read-only check said: "new" to it, already there ("update"), or "maybe".
addColumn("rows", "pushed_at", "TEXT");
addColumn("rows", "finders_state", "TEXT");
addColumn("rows", "finders_id", "TEXT");
addColumn("api_keys", "rate_limit", "INTEGER");
// Pages a run could not read (counted and skipped).
addColumn("runs", "failed", "INTEGER NOT NULL DEFAULT 0");

db.exec(`
  -- Every API call that costs credits: who made it, with which key, and what it cost.
  CREATE TABLE IF NOT EXISTS usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key_id TEXT,
    user_id TEXT,
    table_id TEXT,
    endpoint TEXT NOT NULL,
    credits INTEGER NOT NULL DEFAULT 0,
    tokens INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS usage_key ON usage(key_id, created_at);
  CREATE INDEX IF NOT EXISTS usage_user ON usage(user_id, created_at);
  -- Background API jobs (crawl, batch scrape and extract) and their pages.
  CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,            -- crawl, batch, extract
    version TEXT NOT NULL,         -- v1 or v2: the response shape the caller expects
    key_id TEXT,
    user_id TEXT,
    table_id TEXT,
    status TEXT NOT NULL,          -- scraping, processing, completed, failed, cancelled
    request TEXT NOT NULL,
    total INTEGER NOT NULL DEFAULT 0,
    completed INTEGER NOT NULL DEFAULT 0,
    credits INTEGER NOT NULL DEFAULT 0,
    tokens INTEGER NOT NULL DEFAULT 0,
    data TEXT,                     -- extract result
    error TEXT,
    created_at TEXT NOT NULL,
    completed_at TEXT,
    expires_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS job_pages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    doc TEXT,
    error TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS job_pages_job ON job_pages(job_id, id);
`);
// Jobs that were running when the app stopped will not resume.
db.prepare("UPDATE jobs SET status = 'failed', error = 'The server restarted during this job', completed_at = ? WHERE status IN ('scraping','processing')").run(new Date().toISOString());

export function getSetting(key, fallback = null) {
  return db.prepare("SELECT value FROM settings WHERE key = ?").get(key)?.value ?? fallback;
}

export function setSetting(key, value) {
  if (value === null || value === undefined || value === "") db.prepare("DELETE FROM settings WHERE key = ?").run(key);
  else db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, String(value));
}

// Runs that were going or waiting when the app stopped (a reboot, an update) carry on in a new
// run once the app is back (runner.resumeInterrupted). Pages read before are unchanged, so they
// skip the model and the new run catches up quickly. A run being stopped stays stopped.
export const interruptedSites = db
  .prepare("SELECT DISTINCT site_id FROM runs WHERE status IN ('queued','running') ORDER BY started_at")
  .all()
  .map((row) => row.site_id);
db.prepare("UPDATE runs SET status = 'stopped', message = ?, finished_at = ? WHERE status IN ('queued','running','stopping')").run(
  "The app restarted during this run; it carries on in a new run",
  new Date().toISOString(),
);

export function now() {
  return new Date().toISOString();
}

export const id = () => randomUUID();

export function parseTable(row) {
  if (!row) return null;
  const { push_key, ...rest } = row;
  const table = { ...rest, fields: JSON.parse(row.fields), key_fields: JSON.parse(row.key_fields), schema: row.schema ? JSON.parse(row.schema) : null };
  // The push key is a secret for another app: readable here, never sent in a JSON answer.
  Object.defineProperty(table, "push_key", { value: push_key ?? null, enumerable: false });
  return table;
}

export function parseRow(row) {
  return { id: row.id, data: JSON.parse(row.data), sources: JSON.parse(row.sources), created_at: row.created_at, updated_at: row.updated_at };
}

export function getTable(tableId) {
  return parseTable(db.prepare("SELECT * FROM tables WHERE id = ?").get(tableId));
}
