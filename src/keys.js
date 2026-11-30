// API keys let other apps use one project: read its rows, add sources, start scrapes and
// extract pages with its fields and model. The key is shown once; only its hash is stored.
import { createHash, randomBytes } from "node:crypto";
import { db, id, now } from "./db.js";

const hashOf = (key) => createHash("sha256").update(key).digest("hex");

export function createKey(tableId, name) {
  // "sc-" for Sharkcrawl, so keys are easy to spot in apps and settings.
  const key = `sc-${randomBytes(24).toString("hex")}`;
  const keyId = id();
  db.prepare("INSERT INTO api_keys (id, table_id, name, prefix, hash, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    keyId, tableId, name, key.slice(0, 12), hashOf(key), now(),
  );
  return { ...publicKey(db.prepare("SELECT * FROM api_keys WHERE id = ?").get(keyId)), key };
}

export function listKeys(tableId) {
  return db.prepare("SELECT * FROM api_keys WHERE table_id = ? ORDER BY created_at DESC").all(tableId).map(publicKey);
}

export function revokeKey(keyId) {
  return db.prepare("UPDATE api_keys SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").run(now(), keyId).changes > 0;
}

// Every key, newest first, with its project's name (for the admin page).
export function listAllKeys() {
  return db
    .prepare("SELECT k.*, t.name AS project FROM api_keys k JOIN tables t ON t.id = k.table_id ORDER BY k.revoked_at IS NOT NULL, k.created_at DESC")
    .all()
    .map((row) => ({ ...publicKey(row), project: row.project }));
}

export function deleteKey(keyId) {
  return db.prepare("DELETE FROM api_keys WHERE id = ?").run(keyId).changes > 0;
}

// The key row for a presented key, or null. Marks it used.
export function verifyKey(presented) {
  if (typeof presented !== "string" || !/^(sc-|fc-|fsk_)/.test(presented)) return null;
  const row = db.prepare("SELECT * FROM api_keys WHERE hash = ? AND revoked_at IS NULL").get(hashOf(presented));
  if (!row) return null;
  db.prepare("UPDATE api_keys SET last_used_at = ?, request_count = request_count + 1 WHERE id = ?").run(now(), row.id);
  return row;
}

function publicKey(row) {
  return {
    id: row.id, table_id: row.table_id, name: row.name, prefix: row.prefix, created_at: row.created_at, last_used_at: row.last_used_at, revoked_at: row.revoked_at,
    request_count: row.request_count ?? 0, credit_limit: row.credit_limit ?? null, rate_limit: row.rate_limit ?? null,
  };
}
