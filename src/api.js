// The Sharkcrawl API for other apps (and the Sharkcrawl SDKs in sdk/). Every endpoint is at
// /v2; /v1 keeps the older response shapes for apps written against it.
// A key belongs to one project: the project's model is used, and its JSON Schema is the
// default whenever JSON is asked for without a schema.
//
//   POST /scrape            one page now: markdown, html, rawHtml, links, images, summary, json
//   POST /crawl             a site, in the background; GET /crawl/:id, DELETE /crawl/:id, /crawl/:id/errors
//   POST /batch/scrape      many addresses, in the background; GET/DELETE /batch/scrape/:id
//   POST /map               the addresses on a site (links + sitemap)
//   POST /extract           JSON from one or more addresses, in the background; GET /extract/:id
//   GET  /team/credit-usage, /team/token-usage
import { randomUUID } from "node:crypto";
import { db, getTable, now } from "./db.js";
import { crawl } from "./crawl.js";
import { extractJson, WRITE_MINUTES } from "./extract.js";
import { canonical, followable } from "./runner.js";
import { normalizeSchema, projectSchema, writtenFields } from "./schema.js";
import * as usage from "./usage.js";

const DAY = 86400_000;
const PAGE_SIZE = 100;
const fail = (status, message, code) => Object.assign(new Error(message), { status, code });

// ---------- helpers ----------
// Aborts when the caller hangs up (curl stopped, app closed), so the model stops working
// on an answer nobody will read; and when `ms` runs out.
export function untilGone(req, ms) {
  const c = new AbortController();
  const socket = req.socket;
  const gone = () => c.abort(new Error("The caller closed the connection"));
  if (socket.destroyed) gone();
  else socket.once("close", gone);
  const signal = AbortSignal.any([c.signal, AbortSignal.timeout(ms)]);
  signal.addEventListener("abort", () => socket.off("close", gone), { once: true });
  return Object.assign(signal, { done: () => socket.off("close", gone) });
}

// The error to answer with when `signal` stopped the work: 499 when the caller left (nobody
// reads it, and it is not logged as a failure), 504 when the time ran out.
export function stopped(signal) {
  if (!signal.aborted) return null;
  return signal.reason?.name === "TimeoutError" ? fail(504, "The page took too long to read", "TIMEOUT") : fail(499, "The caller closed the connection", "CANCELLED");
}

function contextOf(key) {
  const table = getTable(key.table_id);
  if (!table) throw fail(404, "This key's project no longer exists");
  return { key, table, user_id: table.owner_id, model: table.model || undefined };
}

function cleanUrl(value) {
  try {
    const url = new URL(String(value ?? "").trim());
    if (!/^https?:$/.test(url.protocol)) throw new Error();
    return url.toString();
  } catch {
    throw fail(400, `Invalid URL: ${String(value ?? "").slice(0, 200) || "(empty)"}`, "BAD_REQUEST");
  }
}

function originOf(req) {
  const proto = req.headers["x-forwarded-proto"] || (req.socket?.encrypted ? "https" : "http");
  return `${proto}://${req.headers["x-forwarded-host"] || req.headers.host}`;
}

// The formats a request asks for. v1: strings + jsonOptions; v2: strings or { type, ... } objects.
function readFormats(opts = {}) {
  const list = Array.isArray(opts.formats) && opts.formats.length ? opts.formats : ["markdown"];
  const want = new Set();
  const warnings = [];
  let json = null;
  for (const f of list) {
    const type = typeof f === "string" ? f : f?.type;
    if (type === "json" || type === "extract") {
      const o = typeof f === "object" ? f : {};
      const legacy = opts.jsonOptions ?? opts.extract ?? { schema: opts.schema, prompt: opts.prompt };
      json = { schema: o.schema ?? legacy.schema ?? null, prompt: o.prompt ?? legacy.prompt ?? null, systemPrompt: o.systemPrompt ?? legacy.systemPrompt ?? null };
      want.add("json");
    } else if (["markdown", "html", "rawHtml", "links", "images", "summary"].includes(type)) want.add(type);
    else if (type) warnings.push(`The "${type}" format is not available on this server and was skipped.`);
  }
  if (!want.size) want.add("markdown");
  return { want, json, warnings };
}

const costOf = (f) => usage.COSTS.page + (f.want.has("json") ? usage.COSTS.json : 0) + (f.want.has("summary") ? usage.COSTS.json : 0);

function schemaFor(ctx, json) {
  if (!json) return null;
  if (json.schema) return normalizeSchema(typeof json.schema === "string" ? JSON.parse(json.schema) : json.schema);
  return json.prompt ? null : projectSchema(ctx.table);
}

function imagesOf(markdown, base) {
  const out = new Set();
  for (const m of markdown.matchAll(/!\[[^\]]*]\(([^)\s]+)/g)) {
    try {
      out.add(new URL(m[1], base).toString());
    } catch {
      // skip broken image addresses
    }
  }
  return [...out];
}

// Reads one page and builds a document. Returns { doc, links, credits, tokens, warnings }.
async function scrapePage(ctx, url, opts, formats, signal, version) {
  const page = await crawl(url, { signal, onlyMainContent: opts.onlyMainContent !== false, includeTags: opts.includeTags, excludeTags: opts.excludeTags, waitFor: opts.waitFor, timeout: opts.timeout });
  const metadata = {
    title: page.metadata?.title ?? "",
    description: page.metadata?.description ?? "",
    language: page.metadata?.language ?? "",
    keywords: page.metadata?.keywords ?? "",
    ogImage: page.metadata?.ogImage ?? "",
    sourceURL: url,
    url: page.url ?? url,
    statusCode: page.statusCode ?? (page.error ? 0 : 200),
    error: page.error || null,
  };
  if (!page.markdown && page.error) return { doc: { metadata }, links: [], credits: 0, tokens: 0, warnings: [], failed: page.error };
  const doc = { metadata };
  const warnings = [...formats.warnings];
  let credits = usage.COSTS.page;
  let tokens = 0;
  const count = (t) => (tokens += t);
  if (formats.want.has("markdown")) doc.markdown = page.markdown;
  if (formats.want.has("html")) doc.html = page.html;
  if (formats.want.has("rawHtml")) doc.rawHtml = page.rawHtml;
  if (formats.want.has("links")) doc.links = [...new Set(page.links.map((l) => l.href))];
  if (formats.want.has("images")) doc.images = imagesOf(page.markdown, page.url ?? url);
  if (formats.want.has("json")) {
    try {
      doc.json = await extractJson(page.markdown, { schema: schemaFor(ctx, formats.json), prompt: formats.json?.prompt, systemPrompt: formats.json?.systemPrompt, model: ctx.model, signal, onTokens: count });
      if (version === "v1") doc.llm_extraction = doc.json;
      credits += usage.COSTS.json;
    } catch (err) {
      if (signal?.aborted) throw err;
      warnings.push(`JSON extraction failed: ${err.message}`);
    }
  }
  if (formats.want.has("summary")) {
    try {
      const r = await extractJson(page.markdown, { schema: { type: "object", properties: { summary: { type: "string" } }, required: ["summary"] }, prompt: "Summarize this page in two to four sentences.", model: ctx.model, signal, onTokens: count });
      doc.summary = r.summary ?? "";
      credits += usage.COSTS.json;
    } catch (err) {
      if (signal?.aborted) throw err;
      warnings.push(`Summary failed: ${err.message}`);
    }
  }
  if (warnings.length) doc.warning = warnings.join(" ");
  return { doc, links: page.links, credits, tokens, warnings };
}

// ---------- background jobs: one at a time, each with its own cancel switch ----------
const queue = [];
const controllers = new Map();
let busy = false;

function enqueue(jobId, work) {
  queue.push({ jobId, work });
  void pump();
}

async function pump() {
  if (busy) return;
  const item = queue.shift();
  if (!item) return;
  busy = true;
  const ac = new AbortController();
  controllers.set(item.jobId, ac);
  try {
    await item.work(ac.signal);
  } catch (err) {
    if (!ac.signal.aborted) updateJob(item.jobId, { status: "failed", error: err.message, completed_at: now() });
  } finally {
    controllers.delete(item.jobId);
    busy = false;
    void pump();
  }
}

function createJob(kind, version, ctx, request, total = 0) {
  const id = randomUUID();
  const created = new Date();
  db.prepare("INSERT INTO jobs (id, kind, version, key_id, user_id, table_id, status, request, total, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    id, kind, version, ctx.key.id, ctx.user_id, ctx.table.id, kind === "extract" ? "processing" : "scraping", JSON.stringify(request), total, created.toISOString(), new Date(created.getTime() + DAY).toISOString(),
  );
  return id;
}

function updateJob(id, fields) {
  const keys = Object.keys(fields);
  db.prepare(`UPDATE jobs SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`).run(...keys.map((k) => fields[k]), id);
}

const jobStatus = (id) => db.prepare("SELECT status FROM jobs WHERE id = ?").get(id)?.status;

function getJob(id, key, kind) {
  const job = db.prepare("SELECT * FROM jobs WHERE id = ?").get(id);
  if (!job || job.table_id !== key.table_id || (kind && job.kind !== kind)) throw fail(404, `${kind === "extract" ? "Extract" : kind === "batch" ? "Batch scrape" : "Crawl"} job not found.`);
  return job;
}

function cancelJob(job) {
  if (["completed", "failed", "cancelled"].includes(job.status)) throw fail(409, "This job already finished.");
  updateJob(job.id, { status: "cancelled", completed_at: now() });
  controllers.get(job.id)?.abort(new Error("Cancelled"));
  const at = queue.findIndex((q) => q.jobId === job.id);
  if (at >= 0) queue.splice(at, 1);
}

// Reads a list of pages for a crawl or batch job and stores each document.
async function scrapeInto(ctx, jobId, url, opts, formats, signal, version) {
  const cost = costOf(formats);
  if (usage.remaining(ctx.key, ctx.user_id) < cost) throw fail(402, "Insufficient credits to continue this job.", "insufficient_credits");
  const r = await scrapePage(ctx, url, opts, formats, signal, version);
  db.prepare("INSERT INTO job_pages (job_id, url, doc, error, created_at) VALUES (?, ?, ?, ?, ?)").run(jobId, url, r.failed ? null : JSON.stringify(r.doc), r.failed ?? null, now());
  if (r.credits || r.tokens) {
    usage.record(ctx, "crawl", r.credits, r.tokens);
    db.prepare("UPDATE jobs SET credits = credits + ?, tokens = tokens + ? WHERE id = ?").run(r.credits, r.tokens, jobId);
  }
  return r;
}

// ---------- crawl ----------
function readCrawl(body, version) {
  const url = cleanUrl(body.url);
  const toRegex = (list) =>
    (Array.isArray(list) ? list : []).slice(0, 1000).map((p) => {
      try {
        return new RegExp(p);
      } catch {
        throw fail(400, `Invalid path pattern: ${p}`, "BAD_REQUEST");
      }
    });
  return {
    url,
    limit: Math.min(10_000, Math.max(1, Number(body.limit) || 10_000)),
    maxDepth: version === "v1" ? Number(body.maxDepth ?? 10) : body.maxDiscoveryDepth != null ? Number(body.maxDiscoveryDepth) : Infinity,
    include: toRegex(body.includePaths),
    exclude: toRegex(body.excludePaths),
    onFullUrl: body.regexOnFullURL === true,
    entireDomain: body.crawlEntireDomain === true || body.allowBackwardLinks === true,
    sitemap: version === "v1" ? (body.ignoreSitemap === true ? "skip" : "include") : body.sitemap ?? "include",
    ignoreQuery: body.ignoreQueryParameters === true,
    scrapeOptions: body.scrapeOptions ?? {},
  };
}

function crawlAllows(c, href) {
  const u = new URL(href);
  const start = new URL(c.url);
  const base = start.pathname.endsWith("/") ? start.pathname : start.pathname.replace(/[^/]*$/, "");
  if (!c.entireDomain && !u.pathname.startsWith(base)) return false;
  const target = c.onFullUrl ? u.toString() : u.pathname;
  if (c.include.length && !c.include.some((re) => re.test(target))) return false;
  if (c.exclude.some((re) => re.test(target))) return false;
  return true;
}

async function runCrawl(ctx, jobId, c, version, signal) {
  const formats = readFormats(c.scrapeOptions);
  const seen = new Set();
  const norm = (href) => {
    const u = new URL(canonical(href));
    if (c.ignoreQuery) u.search = "";
    return u.toString();
  };
  const todo = [{ url: norm(c.url), depth: 0 }];
  seen.add(todo[0].url);
  if (c.sitemap !== "skip") {
    for (const href of await sitemapUrls(c.url, signal)) {
      const n = norm(href);
      if (!seen.has(n) && crawlAllows(c, n)) {
        seen.add(n);
        todo.push({ url: n, depth: 1 });
      }
    }
    if (c.sitemap === "only") todo.splice(1, 0); // keep the start page too
  }
  let done = 0;
  while (todo.length && done < c.limit) {
    if (signal.aborted || jobStatus(jobId) === "cancelled") return;
    const { url, depth } = todo.shift();
    updateJob(jobId, { total: Math.min(c.limit, done + todo.length + 1) });
    let r;
    try {
      r = await scrapeInto(ctx, jobId, url, c.scrapeOptions, formats, signal, version);
    } catch (err) {
      if (signal.aborted) return;
      if (err.status === 402) {
        updateJob(jobId, { status: "completed", error: err.message, completed_at: now() });
        return;
      }
      db.prepare("INSERT INTO job_pages (job_id, url, doc, error, created_at) VALUES (?, ?, NULL, ?, ?)").run(jobId, url, err.message, now());
      done += 1;
      continue;
    }
    done += 1;
    updateJob(jobId, { completed: done });
    if (c.sitemap === "only" || depth >= c.maxDepth) continue;
    for (const link of followable(r.links, c.url)) {
      const n = norm(link.href);
      if (seen.has(n) || !crawlAllows(c, n)) continue;
      seen.add(n);
      todo.push({ url: n, depth: depth + 1 });
    }
  }
  updateJob(jobId, { status: "completed", total: done, completed: done, completed_at: now() });
}

// The site's sitemap addresses (sitemap.xml, nested sitemaps, and robots.txt entries).
async function sitemapUrls(start, signal, max = 5000) {
  const origin = new URL(start).origin;
  const out = new Set();
  const visit = new Set();
  const todo = [`${origin}/sitemap.xml`];
  try {
    const robots = await fetch(`${origin}/robots.txt`, { signal: AbortSignal.any([AbortSignal.timeout(8000), signal ?? AbortSignal.timeout(8000)]) });
    if (robots.ok) for (const m of (await robots.text()).matchAll(/^\s*sitemap:\s*(\S+)/gim)) todo.push(m[1]);
  } catch {
    // no robots.txt
  }
  while (todo.length && visit.size < 10 && out.size < max) {
    const map = todo.shift();
    if (visit.has(map)) continue;
    visit.add(map);
    try {
      const res = await fetch(map, { signal: AbortSignal.any([AbortSignal.timeout(10_000), signal ?? AbortSignal.timeout(10_000)]) });
      if (!res.ok) continue;
      const xml = await res.text();
      const locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, "&"));
      if (/<sitemapindex/i.test(xml)) todo.push(...locs);
      else locs.forEach((l) => out.size < max && out.add(l));
    } catch {
      // unreachable sitemap
    }
  }
  return [...out].filter((u) => {
    try {
      return new URL(u).host.replace(/^www\./, "") === new URL(start).host.replace(/^www\./, "");
    } catch {
      return false;
    }
  });
}

function jobPages(job, query, req, path) {
  const skip = Math.max(0, Number(query.get("skip")) || 0);
  const limit = Math.min(PAGE_SIZE, Math.max(1, Number(query.get("limit")) || PAGE_SIZE));
  const rows = db.prepare("SELECT doc FROM job_pages WHERE job_id = ? AND doc IS NOT NULL ORDER BY id LIMIT ? OFFSET ?").all(job.id, limit + 1, skip);
  const more = rows.length > limit;
  return {
    data: rows.slice(0, limit).map((r) => JSON.parse(r.doc)),
    next: more ? `${originOf(req)}${path}?skip=${skip + limit}` : null,
  };
}

function statusBody(job, query, req, path) {
  const { data, next } = jobPages(job, query, req, path);
  const body = { success: true, status: job.status, total: job.total, completed: job.completed, creditsUsed: job.credits, expiresAt: job.expires_at, next, data };
  if (job.version === "v2") {
    body.createdAt = job.created_at;
    if (job.completed_at) {
      body.completedAt = job.completed_at;
      body.duration = Math.round((new Date(job.completed_at) - new Date(job.created_at)) / 1000);
    }
  }
  if (job.error) body.warning = job.error;
  return body;
}

function errorsBody(job) {
  const rows = db.prepare("SELECT id, url, error, created_at FROM job_pages WHERE job_id = ? AND error IS NOT NULL ORDER BY id").all(job.id);
  return { success: true, errors: rows.map((r) => ({ id: String(r.id), timestamp: r.created_at, url: r.url, error: r.error })), robotsBlocked: [] };
}

// ---------- map ----------
async function mapSite(ctx, body, version, signal) {
  const url = cleanUrl(body.url);
  const limit = Math.min(30_000, Math.max(1, Number(body.limit) || 5000));
  const mode = version === "v1" ? (body.sitemapOnly ? "only" : body.ignoreSitemap === true ? "skip" : "include") : body.sitemap ?? "include";
  const found = new Map();
  if (mode !== "only") {
    const page = await crawl(url, { signal, timeout: body.timeout });
    found.set(canonical(url), "");
    for (const l of followable(page.links, url)) if (!found.has(l.href)) found.set(l.href, l.text);
  }
  if (mode !== "skip") for (const u of await sitemapUrls(url, signal)) if (!found.has(u)) found.set(u, "");
  let list = [...found.entries()].map(([u, title]) => ({ url: u, title }));
  const search = String(body.search ?? "").trim().toLowerCase();
  if (search) {
    const words = search.split(/\s+/);
    list = list
      .map((l) => ({ ...l, score: words.filter((w) => `${l.url} ${l.title}`.toLowerCase().includes(w)).length }))
      .filter((l) => l.score)
      .sort((a, b) => b.score - a.score);
  }
  list = list.slice(0, limit);
  return version === "v1" ? list.map((l) => l.url) : list.map((l) => (l.title ? { url: l.url, title: l.title } : { url: l.url }));
}

// ---------- extract ----------
function mergeResults(results, schema) {
  const out = {};
  for (const r of results) {
    if (!r || typeof r !== "object") continue;
    for (const [k, v] of Object.entries(r)) {
      if (v === null || v === undefined || v === "") continue;
      if (Array.isArray(v)) {
        const prev = Array.isArray(out[k]) ? out[k] : [];
        const seen = new Set(prev.map((x) => JSON.stringify(x)));
        out[k] = [...prev, ...v.filter((x) => !seen.has(JSON.stringify(x)))];
      } else if (out[k] === undefined || out[k] === "") out[k] = v;
    }
  }
  if (schema?.properties) for (const k of Object.keys(schema.properties)) if (!(k in out)) out[k] = schema.properties[k].type === "array" ? [] : null;
  return out;
}

async function runExtract(ctx, jobId, urls, schema, body, signal) {
  const results = [];
  const sources = [];
  for (const url of urls) {
    if (signal.aborted || jobStatus(jobId) === "cancelled") return;
    if (usage.remaining(ctx.key, ctx.user_id) < usage.COSTS.extractUrl) {
      updateJob(jobId, { error: "Stopped early: insufficient credits." });
      break;
    }
    let tokens = 0;
    try {
      const page = await crawl(url, { signal, onlyMainContent: true });
      if (!page.markdown) throw new Error(page.error || "The page came back empty");
      results.push(await extractJson(page.markdown, { schema, prompt: body.prompt, systemPrompt: body.systemPrompt, model: ctx.model, signal, onTokens: (t) => (tokens += t) }));
      sources.push(url);
      usage.record(ctx, "extract", usage.COSTS.extractUrl, tokens);
      db.prepare("UPDATE jobs SET credits = credits + ?, tokens = tokens + ?, completed = completed + 1 WHERE id = ?").run(usage.COSTS.extractUrl, tokens, jobId);
    } catch (err) {
      if (signal.aborted) return;
      db.prepare("INSERT INTO job_pages (job_id, url, doc, error, created_at) VALUES (?, ?, NULL, ?, ?)").run(jobId, url, err.message, now());
    }
  }
  const data = results.length === 1 && !schema ? results[0] : mergeResults(results, schema);
  updateJob(jobId, { status: results.length ? "completed" : "failed", data: JSON.stringify({ data, sources }), completed_at: now(), ...(results.length ? {} : { error: "No page could be read" }) });
}

// "https://site.com/blog/*" means pages under that path: map the site and take up to 10.
async function expandUrls(list, signal) {
  const out = [];
  for (const raw of list) {
    if (String(raw).endsWith("/*")) {
      const base = cleanUrl(String(raw).slice(0, -1));
      const links = await mapSite(null, { url: base, limit: 50 }, "v1", signal);
      out.push(base, ...links.filter((l) => l.startsWith(base) && l !== base).slice(0, 9));
    } else out.push(cleanUrl(raw));
  }
  return [...new Set(out)].slice(0, 50);
}

// ---------- routes ----------
export function registerApi(route) {
  const both = (method, path, handler) => {
    route(method, `/v1${path}`, (args) => handler({ ...args, version: "v1" }));
    route(method, `/v2${path}`, (args) => handler({ ...args, version: "v2" }));
  };

  both("POST", "/scrape", async ({ key, body, version, req }) => {
    const ctx = contextOf(key);
    usage.rateLimit(key);
    const url = cleanUrl(body.url);
    const formats = readFormats(body);
    usage.ensure(ctx, costOf(formats));
    // Fields the model writes (articles, descriptions) need more time on a CPU.
    const writes = formats.want.has("json") ? writtenFields(schemaFor(ctx, formats.json)).length : 0;
    const timeout = Math.max(60_000, Number(body.timeout) || 0) + (formats.want.has("json") || formats.want.has("summary") ? 15 * 60_000 : 0) + writes * WRITE_MINUTES * 60_000;
    const signal = untilGone(req, timeout);
    const r = await scrapePage(ctx, url, body, formats, signal, version)
      .catch((err) => {
        throw stopped(signal) ?? err;
      })
      .finally(() => signal.done());
    if (r.failed) {
      usage.record(ctx, "scrape", 0, 0);
      throw fail(500, `Could not read the page: ${r.failed}`, "SCRAPE_ALL_ENGINES_FAILED");
    }
    usage.record(ctx, "scrape", r.credits, r.tokens);
    return { success: true, data: r.doc, ...(r.doc.warning ? { warning: r.doc.warning } : {}) };
  });

  both("POST", "/crawl", ({ key, body, version, req }) => {
    const ctx = contextOf(key);
    usage.rateLimit(key);
    const c = readCrawl(body, version);
    usage.ensure(ctx, costOf(readFormats(c.scrapeOptions)));
    const id = createJob("crawl", version, ctx, body, 1);
    enqueue(id, (signal) => runCrawl(ctx, id, c, version, signal));
    return { success: true, id, url: `${originOf(req)}/${version}/crawl/${id}` };
  });
  both("GET", "/crawl/:id", ({ key, params, query, req, version }) => statusBody(getJob(params.id, key, "crawl"), query, req, `/${version}/crawl/${params.id}`));
  both("DELETE", "/crawl/:id", ({ key, params }) => {
    cancelJob(getJob(params.id, key, "crawl"));
    return { success: true, status: "cancelled" };
  });
  both("GET", "/crawl/:id/errors", ({ key, params }) => errorsBody(getJob(params.id, key, "crawl")));
  both("DELETE", "/crawl/:id/errors", ({ key, params }) => errorsBody(getJob(params.id, key, "crawl")));

  both("POST", "/batch/scrape", ({ key, body, version, req }) => {
    const ctx = contextOf(key);
    usage.rateLimit(key);
    if (!Array.isArray(body.urls) || !body.urls.length) throw fail(400, "urls must be a non-empty list", "BAD_REQUEST");
    const ignoreInvalid = body.ignoreInvalidURLs ?? version === "v2";
    const urls = [];
    const invalid = [];
    for (const u of body.urls.slice(0, 1000)) {
      try {
        urls.push(cleanUrl(u));
      } catch (err) {
        if (!ignoreInvalid) throw err;
        invalid.push(u);
      }
    }
    const formats = readFormats(body);
    usage.ensure(ctx, costOf(formats));
    const id = createJob("batch", version, ctx, body, urls.length);
    enqueue(id, async (signal) => {
      let done = 0;
      for (const url of urls) {
        if (signal.aborted || jobStatus(id) === "cancelled") return;
        try {
          await scrapeInto(ctx, id, url, body, formats, signal, version);
        } catch (err) {
          if (signal.aborted) return;
          if (err.status === 402) {
            updateJob(id, { status: "completed", error: err.message, completed_at: now() });
            return;
          }
          db.prepare("INSERT INTO job_pages (job_id, url, doc, error, created_at) VALUES (?, ?, NULL, ?, ?)").run(id, url, err.message, now());
        }
        updateJob(id, { completed: ++done });
      }
      updateJob(id, { status: "completed", completed_at: now() });
    });
    return { success: true, id, url: `${originOf(req)}/${version}/batch/scrape/${id}`, invalidURLs: invalid.length ? invalid : version === "v1" ? [] : null };
  });
  both("GET", "/batch/scrape/:id", ({ key, params, query, req, version }) => statusBody(getJob(params.id, key, "batch"), query, req, `/${version}/batch/scrape/${params.id}`));
  both("DELETE", "/batch/scrape/:id", ({ key, params }) => {
    cancelJob(getJob(params.id, key, "batch"));
    return { success: true, status: "cancelled" };
  });
  both("GET", "/batch/scrape/:id/errors", ({ key, params }) => errorsBody(getJob(params.id, key, "batch")));
  both("DELETE", "/batch/scrape/:id/errors", ({ key, params }) => errorsBody(getJob(params.id, key, "batch")));

  both("POST", "/map", async ({ key, body, version, req }) => {
    const ctx = contextOf(key);
    usage.rateLimit(key);
    usage.ensure(ctx, usage.COSTS.map);
    const signal = untilGone(req, Math.max(60_000, Number(body.timeout) || 0));
    const links = await mapSite(ctx, body, version, signal)
      .catch((err) => {
        throw stopped(signal) ?? err;
      })
      .finally(() => signal.done());
    usage.record(ctx, "map", usage.COSTS.map, 0);
    return { success: true, links };
  });

  both("POST", "/extract", async ({ key, body, version }) => {
    const ctx = contextOf(key);
    usage.rateLimit(key);
    if (body.enableWebSearch) throw fail(400, "Web search is not available on this server. Give the addresses in urls.", "BAD_REQUEST");
    if (!Array.isArray(body.urls) || !body.urls.length) throw fail(400, "urls must be a non-empty list", "BAD_REQUEST");
    const schema = body.schema ? normalizeSchema(body.schema) : body.prompt ? null : projectSchema(ctx.table);
    usage.ensure(ctx, usage.COSTS.extractUrl);
    const invalid = [];
    const listed = [];
    for (const u of body.urls) {
      try {
        if (!String(u).endsWith("/*")) cleanUrl(u);
        listed.push(u);
      } catch (err) {
        if (body.ignoreInvalidURLs === false) throw err;
        invalid.push(u);
      }
    }
    const id = createJob("extract", version, ctx, body, listed.length);
    enqueue(id, async (signal) => {
      const urls = await expandUrls(listed, signal);
      updateJob(id, { total: urls.length });
      await runExtract(ctx, id, urls, schema, body, signal);
    });
    return { success: true, id, invalidURLs: invalid.length ? invalid : null };
  });
  both("GET", "/extract/:id", ({ key, params }) => {
    const job = getJob(params.id, key, "extract");
    const result = job.data ? JSON.parse(job.data) : { data: null, sources: [] };
    return {
      success: job.status !== "failed",
      status: job.status,
      data: result.data,
      expiresAt: job.expires_at,
      creditsUsed: job.credits,
      tokensUsed: job.tokens,
      ...(job.error ? { error: job.error } : {}),
      ...(JSON.parse(job.request).showSources ? { sources: result.sources } : {}),
    };
  });
  both("DELETE", "/extract/:id", ({ key, params }) => {
    cancelJob(getJob(params.id, key, "extract"));
    return { success: true, status: "cancelled" };
  });

  both("GET", "/team/credit-usage", ({ key, version }) => {
    const ctx = contextOf(key);
    const remaining = usage.remaining(key, ctx.user_id);
    const user = ctx.user_id ? db.prepare("SELECT credit_limit FROM users WHERE id = ?").get(ctx.user_id) : null;
    const limits = [key.credit_limit, user?.credit_limit].filter((v) => v != null);
    const plan = limits.length ? Math.min(...limits) : usage.UNLIMITED;
    const used = usage.keyMonth(key.id).credits;
    return version === "v1"
      ? { success: true, data: { remaining_credits: remaining, plan_credits: plan, used_credits: used, billing_period_start: usage.monthStart(), billing_period_end: usage.monthEnd() } }
      : { success: true, data: { remainingCredits: remaining, planCredits: plan, usedCredits: used, billingPeriodStart: usage.monthStart(), billingPeriodEnd: usage.monthEnd() } };
  });
  both("GET", "/team/token-usage", ({ key, version }) => {
    const used = usage.keyMonth(key.id).tokens;
    return version === "v1"
      ? { success: true, data: { remaining_tokens: usage.UNLIMITED, plan_tokens: usage.UNLIMITED, used_tokens: used, billing_period_start: usage.monthStart(), billing_period_end: usage.monthEnd() } }
      : { success: true, data: { remainingTokens: usage.UNLIMITED, planTokens: usage.UNLIMITED, usedTokens: used, billingPeriodStart: usage.monthStart(), billingPeriodEnd: usage.monthEnd() } };
  });
}

// Finished jobs are kept for a week, then removed.
setInterval(() => {
  db.prepare("DELETE FROM jobs WHERE created_at < ?").run(new Date(Date.now() - 7 * DAY).toISOString());
}, 3600_000).unref();
