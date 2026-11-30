import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DB_FILE = ":memory:";
delete process.env.APP_PASSWORD;
const { db, id, now } = await import("../src/db.js");
const auth = await import("../src/auth.js");
const keys = await import("../src/keys.js");

const req = (cookie = "") => ({ headers: { cookie }, socket: {} });

test("first run needs an admin; the first admin takes over older projects", () => {
  const old = id();
  db.prepare("INSERT INTO tables (id, name, fields, key_fields, created_at) VALUES (?, ?, ?, ?, ?)").run(old, "Old", "[]", "[]", now());
  assert.equal(auth.status(req()).setup, true);
  const admin = auth.createUser("admin", "correct horse battery", "admin");
  assert.equal(auth.status(req()).setup, false);
  assert.equal(db.prepare("SELECT owner_id FROM tables WHERE id = ?").get(old).owner_id, admin.id);
});

test("accounts: sign in, wrong passwords, taken names, short passwords", () => {
  assert.equal(auth.checkLogin("ADMIN", "correct horse battery")?.role, "admin", "usernames ignore case");
  assert.equal(auth.checkLogin("admin", "wrong password!!"), null);
  const user = auth.createUser("maria", "a long enough password");
  assert.equal(user.role, "user");
  assert.throws(() => auth.createUser("Maria", "a long enough password"), /taken/);
  assert.throws(() => auth.createUser("bob", "short"), /10 characters/);
  assert.throws(() => auth.createUser("x", "a long enough password"), /3 to 40/);
});

test("sessions end when the password changes or the user is disabled", () => {
  const user = auth.checkLogin("maria", "a long enough password");
  const cookie = auth.sessionCookie(user, req()).split(";")[0];
  assert.equal(auth.currentUser(req(cookie))?.username, "maria");
  assert.equal(auth.currentUser(req(cookie.slice(0, -2) + "xx")), null, "a tampered cookie is refused");
  auth.changePassword(user.id, "another long password");
  assert.equal(auth.currentUser(req(cookie)), null, "changing the password signs out everywhere");
  const fresh = auth.checkLogin("maria", "another long password");
  const cookie2 = auth.sessionCookie(fresh, req()).split(";")[0];
  db.prepare("UPDATE users SET disabled = 1, session_version = session_version + 1 WHERE id = ?").run(user.id);
  assert.equal(auth.currentUser(req(cookie2)), null);
  assert.equal(auth.checkLogin("maria", "another long password"), null, "a disabled user cannot sign in");
});

test("sign-ups can be closed", () => {
  assert.equal(auth.allowSignup(), true);
  auth.setAllowSignup(false);
  assert.equal(auth.status(req()).allow_signup, false);
  auth.setAllowSignup(true);
});

test("password guessing is slowed down", () => {
  for (let i = 0; i < 8; i++) assert.ok(auth.allowAttempt("1.2.3.4"));
  assert.ok(!auth.allowAttempt("1.2.3.4"));
  auth.clearAttempts("1.2.3.4");
  assert.ok(auth.allowAttempt("1.2.3.4"));
});

test("API keys: shown once, stored hashed, counted, revocable", () => {
  const tableId = id();
  db.prepare("INSERT INTO tables (id, name, fields, key_fields, created_at) VALUES (?, ?, ?, ?, ?)").run(tableId, "P", "[]", "[]", now());
  const created = keys.createKey(tableId, "app");
  assert.match(created.key, /^sc-/);
  assert.ok(!db.prepare("SELECT * FROM api_keys").all().some((r) => JSON.stringify(r).includes(created.key)), "the key itself is not stored");
  assert.equal(keys.verifyKey(created.key).table_id, tableId);
  keys.verifyKey(created.key);
  assert.equal(keys.listAllKeys().find((k) => k.id === created.id).request_count, 2);
  assert.equal(keys.verifyKey("fsk_wrong"), null);
  keys.revokeKey(created.id);
  assert.equal(keys.verifyKey(created.key), null);
});
