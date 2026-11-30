import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DB_FILE = ":memory:";
const { db, id, now, getTable } = await import("../src/db.js");
const { normalize, keyFor, saveRecord, rekey } = await import("../src/dedupe.js");
const { followable, isPagination, patternPages, canonical } = await import("../src/runner.js");
const { readFields } = await import("../src/fields.js");

function makeTable(keys) {
  const tableId = id();
  const fields = [{ name: "Title", hint: "" }, { name: "Provider", hint: "" }, { name: "Deadline", hint: "" }];
  db.prepare("INSERT INTO tables (id, name, fields, key_fields, created_at) VALUES (?, ?, ?, ?, ?)").run(tableId, "T", JSON.stringify(fields), JSON.stringify(keys), now());
  return getTable(tableId);
}
const rows = (t) => db.prepare("SELECT * FROM rows WHERE table_id = ?").all(t.id).map((r) => ({ ...JSON.parse(r.data), sources: JSON.parse(r.sources) }));

test("normalize ignores case, accents and punctuation", () => {
  assert.equal(normalize("  Université – Fellowship, 2027! "), "universite fellowship 2027");
  assert.equal(keyFor({ Title: "A" }, ["Title", "Provider"]), null);
});

test("the same item from a second site is merged, not added", () => {
  const t = makeTable(["Title"]);
  assert.equal(saveRecord(t, { Title: "MIT Fellowship 2027", Provider: "", Deadline: "1 May" }, "https://a.com/1"), "added");
  assert.equal(saveRecord(t, { Title: "mit fellowship, 2027", Provider: "MIT", Deadline: "2 May" }, "https://b.com/x"), "merged");
  const [row] = rows(t);
  assert.equal(rows(t).length, 1);
  assert.equal(row.Provider, "MIT", "empty field filled from the new one");
  assert.equal(row.Deadline, "1 May", "existing value kept");
  assert.deepEqual(row.sources, ["https://a.com/1", "https://b.com/x"]);
});

test("rows with an empty checkpoint, and empty rows", () => {
  const t = makeTable(["Title", "Provider"]);
  assert.equal(saveRecord(t, { Title: "X", Provider: "" }, "u1"), "added");
  assert.equal(saveRecord(t, { Title: "X", Provider: "" }, "u2"), "added");
  assert.equal(saveRecord(t, { Title: "", Provider: null }, "u3"), "empty");
});

test("changing checkpoints folds rows that now match", () => {
  const t = makeTable(["Title", "Deadline"]);
  saveRecord(t, { Title: "Grant", Deadline: "1 May" }, "u1");
  saveRecord(t, { Title: "Grant", Deadline: "2 May", Provider: "P" }, "u2");
  assert.equal(rows(t).length, 2);
  db.prepare("UPDATE tables SET key_fields = ? WHERE id = ?").run(JSON.stringify(["Title"]), t.id);
  assert.equal(rekey(getTable(t.id)), 1);
  assert.equal(rows(t).length, 1);
  assert.equal(rows(t)[0].Provider, "P");
});

test("page pattern adds pages 2..max", () => {
  const site = { url: "https://s.com/list/", page_pattern: "https://s.com/list/page/{page}/", max_pages: 3 };
  assert.deepEqual(patternPages(site), ["https://s.com/list/page/2/", "https://s.com/list/page/3/"]);
});

test("pagination is recognised", () => {
  const from = "https://www.s.com/scholarships-list/";
  assert.ok(isPagination({ href: "https://www.s.com/scholarships-list/page/2/", text: "2" }, from));
  assert.ok(isPagination({ href: "https://s.com/list?page=3", text: "" }, "https://s.com/list"));
  assert.ok(isPagination({ href: "https://s.com/list/more", text: "Next »" }, "https://s.com/list"));
  assert.ok(!isPagination({ href: "https://s.com/grant-2027/", text: "Grant 2027" }, from));
  assert.ok(!isPagination({ href: "https://other.com/page/2/", text: "2" }, from));
});

test("followable keeps sections, drops junk, other sites and tracking duplicates", () => {
  const links = [
    { href: "https://s.com/grant-a/" }, { href: "https://s.com/grant-a/?utm_source=x" }, { href: "https://s.com/category/europe/" },
    { href: "https://other.com/y" }, { href: "https://s.com/wp-login.php" }, { href: "https://s.com/logo.png" }, { href: "https://www.s.com/feed/" },
    { href: "https://s.com/" },
  ];
  assert.deepEqual(followable(links, "https://s.com/list/").map((l) => l.href), ["https://s.com/grant-a/", "https://s.com/category/europe/"]);
  assert.deepEqual(followable(links, "https://s.com/list/", { itemsOnly: true }).map((l) => l.href), ["https://s.com/grant-a/"]);
  assert.deepEqual(followable(links, "https://s.com/list/", { filter: "category" }).map((l) => l.href), ["https://s.com/category/europe/"]);
  assert.equal(canonical("https://s.com/a/?utm_medium=x&id=4#top"), "https://s.com/a/?id=4");
});

test("fields as JSON: list, object and names", () => {
  assert.deepEqual(readFields([{ name: "Title", checkpoint: true }, { name: "Deadline", hint: "last day" }]), {
    fields: [{ name: "Title", hint: "" }, { name: "Deadline", hint: "last day" }],
    checkpoints: ["Title"],
  });
  assert.deepEqual(readFields({ Title: { hint: "name", checkpoint: true }, Amount: "how much" }).checkpoints, ["Title"]);
  assert.deepEqual(readFields(["A", "B"]).fields.map((f) => f.name), ["A", "B"]);
  assert.throws(() => readFields([{ name: "A" }, { name: "a" }]), /twice/);
  assert.throws(() => readFields([]), /at least one/);
});

test("a page read again because it changed updates its own row; other pages only fill gaps", () => {
  const t = makeTable(["Title"]);
  const updatedAt = () => db.prepare("SELECT updated_at FROM rows WHERE table_id = ?").get(t.id).updated_at;
  saveRecord(t, { Title: "Eiffel Excellence", Deadline: "2027-01-08" }, "https://a.org/eiffel");
  saveRecord(t, { Title: "Eiffel Excellence", Deadline: "2027-02-01" }, "https://b.org/eiffel");
  assert.equal(rows(t)[0].Deadline, "2027-01-08");
  saveRecord(t, { Title: "Eiffel Excellence", Deadline: "2027-01-15" }, "https://a.org/eiffel", { fresh: true });
  assert.equal(rows(t)[0].Deadline, "2027-01-15");
  const at = updatedAt();
  saveRecord(t, { Title: "Eiffel Excellence", Deadline: "2027-01-15" }, "https://a.org/eiffel", { fresh: true });
  assert.equal(updatedAt(), at, "an unchanged row is not touched");
});
