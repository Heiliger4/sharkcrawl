// Sends a project's rows to another app as they are scraped: a "push" destination per
// project, an HTTPS address plus a key sent as Authorization: Bearer.
// Built for Finders' ingest API (POST /api/ingest/scholarships), and works with any app that
// takes the same body:
//   { "source": "sharkcrawl", "project": "<name>", "rows": [ { "data": {...}, "sources": [url], "updated_at": "…" } ] }
//
// Each row remembers which version was delivered (pushed_at = the updated_at that was sent),
// so nothing is lost: rows are sent while a scrape runs (shortly after they are saved), again
// whenever they change, after an app restart, and after a failed send (retried with a growing
// wait). Before sending, Finders' read-only check (POST <address>/known) says which rows it
// already has, so each row is marked "new" or "update" for Finders.
import { db, getTable, now, parseRow } from "./db.js";

const BATCH = 25;
const SOON_MS = 20_000;
const RETRY_MS = [60_000, 120_000, 300_000, 600_000, 900_000];
const running = new Set();
const timers = new Map();
const retries = new Map();
// Destinations without the read-only check (another app, or an older Finders).
const noKnownCheck = new Set();

const pendingSql = "table_id = ? AND (pushed_at IS NULL OR pushed_at <> updated_at)";

export function pushSettings(table) {
  const counts = table.push_url
    ? db
        .prepare(
          `SELECT
             SUM(CASE WHEN pushed_at IS NULL OR pushed_at <> updated_at THEN 1 ELSE 0 END) AS pending,
             SUM(CASE WHEN finders_state = 'new' THEN 1 ELSE 0 END) AS new_rows,
             SUM(CASE WHEN finders_state = 'update' THEN 1 ELSE 0 END) AS known_rows,
             SUM(CASE WHEN finders_state = 'maybe' THEN 1 ELSE 0 END) AS maybe_rows
           FROM rows WHERE table_id = ?`,
        )
        .get(table.id)
    : {};
  return {
    url: table.push_url || null,
    has_key: Boolean(table.push_key),
    key_hint: table.push_key ? `${table.push_key.slice(0, 8)}…` : null,
    status: table.push_status ? JSON.parse(table.push_status) : null,
    pending: counts.pending ?? 0,
    // What Finders' read-only check said about the rows sent: new to it, already there, or a close call.
    in_destination: { new: counts.new_rows ?? 0, already: counts.known_rows ?? 0, maybe: counts.maybe_rows ?? 0 },
    next_retry_at: retries.get(table.id)?.at ?? null,
  };
}

export function validPushUrl(value) {
  try {
    const url = new URL(String(value).trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

// Send this project's unsent rows in a little while (more rows saved meanwhile go together).
export function pushSoon(tableId, delay = SOON_MS, reason = "while scraping") {
  if (timers.has(tableId) || retries.has(tableId)) return;
  const timer = setTimeout(() => {
    timers.delete(tableId);
    void pushRows(tableId, { reason }).catch(() => {});
  }, delay);
  timer.unref?.();
  timers.set(tableId, timer);
}

// On start: every project with a destination sends what it had not delivered yet.
export function pushPendingAll() {
  for (const { id } of db.prepare("SELECT id FROM tables WHERE push_url IS NOT NULL").all()) {
    if (db.prepare(`SELECT 1 FROM rows WHERE ${pendingSql} LIMIT 1`).get(id)) pushSoon(id, 5_000, "after restart");
  }
}

// Sends unsent and changed rows; with all: true, every row again.
export async function pushRows(tableId, { all = false, reason = "manual" } = {}) {
  const table = getTable(tableId);
  if (!table?.push_url) return null;
  if (running.has(tableId)) return { status: "busy" };
  running.add(tableId);
  const status = { at: now(), reason, ok: true, sent: 0, created: 0, updated: 0, held: 0, skipped: 0, failed: 0, error: null };
  try {
    const rows = db.prepare(`SELECT * FROM rows WHERE ${all ? "table_id = ?" : pendingSql} ORDER BY created_at`).all(tableId);
    const mark = db.prepare("UPDATE rows SET pushed_at = ?, finders_state = COALESCE(?, finders_state), finders_id = COALESCE(?, finders_id) WHERE id = ? AND updated_at = ?");
    for (let i = 0; i < rows.length; i += BATCH) {
      const raw = rows.slice(i, i + BATCH);
      const batch = raw.map(parseRow).map((row) => ({ data: row.data, sources: row.sources, updated_at: row.updated_at }));
      const known = await knownCheck(table, batch);
      const answer = await post(table, table.push_url, { source: "sharkcrawl", project: table.name, rows: batch });
      status.sent += batch.length;
      for (const key of ["created", "updated", "held", "skipped", "failed"]) status[key] += Number(answer[key]) || 0;
      raw.forEach((row, n) => {
        const said = known?.[n];
        const state = !said ? null : said.known ? "update" : said.maybe ? "maybe" : "new";
        mark.run(row.updated_at, state, said?.scholarship_id ?? null, row.id, row.updated_at);
      });
    }
    retries.delete(tableId);
  } catch (err) {
    status.ok = false;
    status.error = err instanceof Error ? err.message : String(err);
    retryLater(tableId);
  } finally {
    running.delete(tableId);
    status.pending = db.prepare(`SELECT COUNT(*) AS n FROM rows WHERE ${pendingSql}`).get(tableId).n;
    db.prepare("UPDATE tables SET push_status = ? WHERE id = ?").run(JSON.stringify(status), tableId);
  }
  // Rows saved while this send was going.
  if (status.ok && status.pending) pushSoon(tableId);
  return status;
}

function retryLater(tableId) {
  const tries = (retries.get(tableId)?.tries ?? 0) + 1;
  const wait = RETRY_MS[Math.min(tries, RETRY_MS.length) - 1];
  const previous = retries.get(tableId)?.timer;
  if (previous) clearTimeout(previous);
  const timer = setTimeout(() => {
    const entry = retries.get(tableId);
    if (entry) retries.set(tableId, { ...entry, timer: null, at: null });
    void pushRows(tableId, { reason: "retry" }).catch(() => {});
  }, wait);
  timer.unref?.();
  retries.set(tableId, { tries, timer, at: new Date(Date.now() + wait).toISOString() });
}

// Finders' read-only check, at <ingest address>/known. Null when the destination has none.
async function knownCheck(table, batch) {
  const url = `${table.push_url.replace(/\/+$/, "")}/known`;
  if (noKnownCheck.has(url)) return null;
  try {
    const answer = await post(table, url, { rows: batch });
    return Array.isArray(answer.results) && answer.results.length === batch.length ? answer.results : null;
  } catch (err) {
    if (/^(404|405)\b/.test(err.message)) noKnownCheck.add(url);
    else throw err;
    return null;
  }
}

async function post(table, url, body) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(table.push_key ? { Authorization: `Bearer ${table.push_key}` } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10 * 60_000),
  });
  const text = await res.text();
  let answer = {};
  try {
    answer = text ? JSON.parse(text) : {};
  } catch {
    answer = { message: text.slice(0, 200) };
  }
  if (!res.ok) throw new Error(`${res.status}: ${[answer.message].flat().join(" ") || answer.error || res.statusText}`);
  return answer;
}
