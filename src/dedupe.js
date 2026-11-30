// Duplicate check. Two records are the same item when every key field ("checkpoint")
// matches after normalizing: case, accents, punctuation and spacing are ignored, so
// "MIT – Fellowship 2027" and "mit fellowship 2027" match.
import { db, id, now } from "./db.js";

export function normalize(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// Null when any key field is empty: such a record cannot be matched, so it is kept as new.
export function keyFor(data, keyFields) {
  if (!keyFields.length) return null;
  const parts = keyFields.map((field) => normalize(data[field]));
  return parts.some((part) => !part) ? null : parts.join(" | ");
}

export function isEmpty(data, fields) {
  return fields.every((field) => !String(data[field.name] ?? "").trim());
}

// Saves one extracted record. A duplicate is not added again: its empty fields are filled
// from the new one and the page is added to its sources. With fresh: true (the page was read
// again because it changed), values from a page that is already one of the row's sources
// replace the old ones, so a moved deadline is updated. A row is only touched (and so sent
// again to a push destination) when something in it changed.
export function saveRecord(table, raw, sourceUrl, { fresh = false } = {}) {
  const data = {};
  for (const field of table.fields) {
    const value = raw?.[field.name];
    // Nested objects and lists (from a JSON Schema) are kept as JSON text in their cell.
    data[field.name] = value === null || value === undefined ? "" : typeof value === "object" ? (Object.keys(value).length ? JSON.stringify(value) : "") : String(value).trim();
  }
  if (isEmpty(data, table.fields)) return "empty";
  const key = keyFor(data, table.key_fields);
  const existing = key ? db.prepare("SELECT * FROM rows WHERE table_id = ? AND dedupe_key = ?").get(table.id, key) : null;
  if (existing) {
    const merged = JSON.parse(existing.data);
    const sources = JSON.parse(existing.sources);
    const replace = fresh && sources.includes(sourceUrl);
    for (const field of table.fields) {
      if (data[field.name] && (replace || !merged[field.name])) merged[field.name] = data[field.name];
    }
    if (!sources.includes(sourceUrl)) sources.push(sourceUrl);
    if (JSON.stringify(merged) !== existing.data || JSON.stringify(sources) !== existing.sources) {
      db.prepare("UPDATE rows SET data = ?, sources = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(merged), JSON.stringify(sources), now(), existing.id);
    }
    return "merged";
  }
  const at = now();
  db.prepare("INSERT INTO rows (id, table_id, data, dedupe_key, sources, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
    id(), table.id, JSON.stringify(data), key, JSON.stringify([sourceUrl]), at, at,
  );
  return "added";
}

// After the key fields change: recompute every key, and fold rows that now match into one.
export function rekey(table) {
  const rows = db.prepare("SELECT * FROM rows WHERE table_id = ? ORDER BY created_at").all(table.id);
  db.prepare("UPDATE rows SET dedupe_key = NULL WHERE table_id = ?").run(table.id);
  let folded = 0;
  for (const row of rows) {
    const data = JSON.parse(row.data);
    const key = keyFor(data, table.key_fields);
    const keeper = key ? db.prepare("SELECT * FROM rows WHERE table_id = ? AND dedupe_key = ?").get(table.id, key) : null;
    if (!keeper) {
      db.prepare("UPDATE rows SET dedupe_key = ? WHERE id = ?").run(key, row.id);
      continue;
    }
    const merged = JSON.parse(keeper.data);
    for (const field of table.fields) if (!merged[field.name] && data[field.name]) merged[field.name] = data[field.name];
    const sources = [...new Set([...JSON.parse(keeper.sources), ...JSON.parse(row.sources)])];
    db.prepare("UPDATE rows SET data = ?, sources = ?, updated_at = ? WHERE id = ?").run(JSON.stringify(merged), JSON.stringify(sources), now(), keeper.id);
    db.prepare("DELETE FROM rows WHERE id = ?").run(row.id);
    folded += 1;
  }
  return folded;
}
