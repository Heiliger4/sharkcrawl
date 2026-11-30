// Accounts and sessions. Anyone can create an account while sign-ups are open; each user
// sees only their own projects and keys. The first account is an admin, and admins see and
// manage everything. Passwords are scrypt hashes; a signed HTTP-only cookie keeps a user
// signed in for 7 days, and raising session_version signs that user out everywhere.
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { db, getSetting, id, now, setSetting } from "./db.js";

const COOKIE = "fs_session";
const WEEK = 7 * 24 * 3600;

function secret() {
  let value = getSetting("session_secret");
  if (!value) {
    value = randomBytes(32).toString("hex");
    setSetting("session_secret", value);
  }
  return value;
}

export const hashPassword = (password, salt = randomBytes(16).toString("hex")) => `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;

function samePassword(password, stored) {
  const [salt, hash] = String(stored).split(":");
  if (!salt || !hash) return false;
  const a = Buffer.from(scryptSync(String(password), salt, 64).toString("hex"));
  const b = Buffer.from(hash);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const userCount = () => db.prepare("SELECT COUNT(*) AS n FROM users").get().n;
export const allowSignup = () => getSetting("allow_signup", "1") === "1";
export const setAllowSignup = (on) => setSetting("allow_signup", on ? "1" : "0");

export function publicUser(u) {
  return u && { id: u.id, username: u.username, role: u.role, disabled: Boolean(u.disabled), created_at: u.created_at, last_login_at: u.last_login_at };
}

export function validUsername(name) {
  return /^[\w.@-]{3,40}$/.test(String(name ?? "").trim());
}

export function createUser(username, password, role = "user") {
  const name = String(username).trim();
  if (!validUsername(name)) throw Object.assign(new Error("Use 3 to 40 letters, numbers or . _ - @ for the username"), { status: 400 });
  if (String(password).length < 10) throw Object.assign(new Error("Use at least 10 characters for the password"), { status: 400 });
  if (db.prepare("SELECT 1 FROM users WHERE username = ?").get(name)) throw Object.assign(new Error("That username is taken"), { status: 409 });
  const userId = id();
  db.prepare("INSERT INTO users (id, username, hash, role, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?)").run(userId, name, hashPassword(password), role, now(), now());
  // The first admin takes over projects made before accounts existed.
  if (role === "admin") db.prepare("UPDATE tables SET owner_id = ? WHERE owner_id IS NULL").run(userId);
  return db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
}

// The user for a username and password, or null. With no accounts yet, APP_PASSWORD
// signs in as "admin" and creates that admin account.
export function checkLogin(username, password) {
  const name = String(username ?? "").trim();
  if (!userCount() && process.env.APP_PASSWORD && name.toLowerCase() === "admin" && password === process.env.APP_PASSWORD) {
    return createUser("admin", password.length >= 10 ? password : `${password}${randomBytes(8).toString("hex")}`, "admin");
  }
  const user = db.prepare("SELECT * FROM users WHERE username = ?").get(name);
  if (!user || user.disabled || !samePassword(password, user.hash)) return null;
  db.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").run(now(), user.id);
  return user;
}

export function changePassword(userId, password) {
  if (String(password).length < 10) throw Object.assign(new Error("Use at least 10 characters for the new password"), { status: 400 });
  db.prepare("UPDATE users SET hash = ?, session_version = session_version + 1 WHERE id = ?").run(hashPassword(password), userId);
  return db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
}

export const passwordMatches = (user, password) => samePassword(password, user.hash);

const sign = (payload) => createHmac("sha256", secret()).update(payload).digest("base64url");

export function sessionCookie(user, req) {
  const payload = Buffer.from(JSON.stringify({ u: user.id, v: user.session_version, exp: Math.floor(Date.now() / 1000) + WEEK })).toString("base64url");
  const secure = req.headers["x-forwarded-proto"] === "https" || req.socket?.encrypted ? "; Secure" : "";
  return `${COOKIE}=${payload}.${sign(payload)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${WEEK}${secure}`;
}

export const clearCookie = () => `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;

// The signed-in user (full row), or null.
export function currentUser(req) {
  const raw = String(req.headers.cookie || "")
    .split(/;\s*/)
    .find((c) => c.startsWith(`${COOKIE}=`));
  if (!raw) return null;
  const [payload, sig] = raw.slice(COOKIE.length + 1).split(".");
  if (!payload || !sig) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (data.exp < Date.now() / 1000) return null;
    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(data.u);
    if (!user || user.disabled || user.session_version !== data.v) return null;
    return user;
  } catch {
    return null;
  }
}

export function status(req) {
  const user = currentUser(req);
  return { setup: userCount() === 0, signed_in: Boolean(user), user: publicUser(user), allow_signup: allowSignup(), env_password: !userCount() && Boolean(process.env.APP_PASSWORD) };
}

// Slows down password guessing: 8 attempts per address per 10 minutes.
const attempts = new Map();
export function allowAttempt(ip) {
  const t = Date.now();
  const list = (attempts.get(ip) ?? []).filter((x) => t - x < 10 * 60_000);
  if (list.length >= 8) return false;
  list.push(t);
  attempts.set(ip, list);
  return true;
}
export const clearAttempts = (ip) => attempts.delete(ip);
