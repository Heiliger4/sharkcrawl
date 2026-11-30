// Credits: every API call costs credits, counted per key and per user each
// calendar month. It is all free; credits exist so usage is visible and can be limited.
// An admin can give a user a monthly credit limit; a key can have its own limit and a
// requests-per-minute rate limit. Empty limits mean unlimited.
import { db, getSetting, now } from "./db.js";

export const COSTS = {
  page: 1, // scrape, crawl or batch: each page read
  json: 4, // extra, when the model fills a JSON schema for a page
  map: 1, // one site map
  extractUrl: 5, // extract: each address read and filled
};

export const UNLIMITED = 1_000_000_000;

const httpError = (status, message, code) => Object.assign(new Error(message), { status, code });

export function monthStart(date = new Date()) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)).toISOString();
}
export function monthEnd(date = new Date()) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1) - 1).toISOString();
}

// Writes what a call cost. ctx: { key, user_id }.
export function record(ctx, endpoint, credits, tokens = 0) {
  if (!credits && !tokens) return;
  db.prepare("INSERT INTO usage (key_id, user_id, table_id, endpoint, credits, tokens, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
    ctx.key?.id ?? null, ctx.user_id ?? null, ctx.key?.table_id ?? null, endpoint, Math.round(credits), Math.round(tokens), now(),
  );
}

function sums(where, args) {
  const row = db.prepare(`SELECT COALESCE(SUM(credits), 0) AS credits, COALESCE(SUM(tokens), 0) AS tokens, COUNT(*) AS calls FROM usage WHERE ${where} AND created_at >= ?`).get(...args, monthStart());
  return { credits: row.credits, tokens: row.tokens, calls: row.calls };
}
export const keyMonth = (keyId) => sums("key_id = ?", [keyId]);
export const userMonth = (userId) => sums("user_id = ?", [userId]);

// What a key may still spend this month: the smaller of its own limit and its owner's.
export function remaining(key, userId) {
  const user = userId ? db.prepare("SELECT credit_limit FROM users WHERE id = ?").get(userId) : null;
  const left = [];
  if (key?.credit_limit != null) left.push(key.credit_limit - keyMonth(key.id).credits);
  if (user?.credit_limit != null) left.push(user.credit_limit - userMonth(userId).credits);
  return left.length ? Math.max(0, Math.min(...left)) : UNLIMITED;
}

// Refuses a call that would go past a limit, with 402.
export function ensure(ctx, needed) {
  if (remaining(ctx.key, ctx.user_id) < needed) {
    throw httpError(402, "Insufficient credits to perform this request. Ask the admin to raise your monthly credit limit, or wait for next month.", "insufficient_credits");
  }
}

// Requests per minute per key (429 past it). The admin sets the default.
const windows = new Map();
export function defaultRateLimit() {
  return Number(getSetting("default_rate_limit", "60")) || 60;
}
export function rateLimit(key) {
  const limit = key.rate_limit ?? defaultRateLimit();
  const t = Date.now();
  const list = (windows.get(key.id) ?? []).filter((x) => t - x < 60_000);
  if (list.length >= limit) throw httpError(429, "Request rate limit exceeded. Please wait and try again later.", "rate_limited");
  list.push(t);
  windows.set(key.id, list);
}

// Usage for the dashboard: per day, per key and per endpoint, over the last `days` days.
// `scope` limits it to one user's keys (members) or leaves it open (admins).
export function report({ userId = null, days = 30 } = {}) {
  const since = new Date(Date.now() - days * 86400_000).toISOString();
  const where = userId ? "u.user_id = ? AND u.created_at >= ?" : "u.created_at >= ?";
  const args = userId ? [userId, since] : [since];
  const daily = db.prepare(`SELECT substr(u.created_at, 1, 10) AS day, SUM(u.credits) AS credits, SUM(u.tokens) AS tokens, COUNT(*) AS calls FROM usage u WHERE ${where} GROUP BY day ORDER BY day`).all(...args);
  const byEndpoint = db.prepare(`SELECT u.endpoint, SUM(u.credits) AS credits, SUM(u.tokens) AS tokens, COUNT(*) AS calls FROM usage u WHERE ${where} GROUP BY u.endpoint ORDER BY credits DESC`).all(...args);
  const byKey = db
    .prepare(
      `SELECT u.key_id, k.name, k.prefix, t.name AS project, SUM(u.credits) AS credits, SUM(u.tokens) AS tokens, COUNT(*) AS calls
       FROM usage u LEFT JOIN api_keys k ON k.id = u.key_id LEFT JOIN tables t ON t.id = u.table_id WHERE ${where} GROUP BY u.key_id ORDER BY credits DESC`,
    )
    .all(...args);
  const byUser = userId
    ? []
    : db
        .prepare(
          `SELECT u.user_id, us.username, us.credit_limit, SUM(u.credits) AS credits, SUM(u.tokens) AS tokens, COUNT(*) AS calls
           FROM usage u LEFT JOIN users us ON us.id = u.user_id WHERE ${where} GROUP BY u.user_id ORDER BY credits DESC`,
        )
        .all(...args);
  const month = userId ? userMonth(userId) : sums("1 = 1", []);
  const limit = userId ? db.prepare("SELECT credit_limit FROM users WHERE id = ?").get(userId)?.credit_limit ?? null : null;
  return { days, month: { ...month, limit, start: monthStart(), end: monthEnd() }, daily, byEndpoint, byKey, byUser };
}
