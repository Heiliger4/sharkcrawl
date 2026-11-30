// Runs scrapes one at a time (Ollama on a CPU is busy with one page at a time anyway).
//
// Modes:
//   site   start at the address and explore the site: every list's next pages, plus the
//          sections and sub-pages it links to, down to the chosen depth. Each page is read
//          for items.
//   list   only the address and its next pages (pagination is found automatically).
//   links  the address and its next pages are lists; open each item's own page.
//
// A public Telegram channel (t.me/<name>) is read the same way whatever the mode: each post is
// an item, newest first, max_pages pages of about 20 posts back (see telegram.js).
import { createHash } from "node:crypto";
import { db, getTable, id, interruptedSites, now } from "./db.js";
import { crawl } from "./crawl.js";
import { chunks, cleanMarkdown, extractMany, extractOne, ollamaUp, pickItemLinks } from "./extract.js";
import { defaultModel } from "./models.js";
import { saveRecord } from "./dedupe.js";
import { projectSchema } from "./schema.js";
import { cancelRun, cancelled, freshRun } from "./cancel.js";
import { pushSoon } from "./push.js";
import { fetchChannelPage, isTelegram, postMarkdown, telegramChannel } from "./telegram.js";

const queue = [];
let busy = false;
let current = null;

// After a restart: start again the scrapes that were interrupted, once Ollama answers (after a
// reboot it can take a minute to come back). Gives up after 10 minutes and says so in the log.
export async function resumeInterrupted() {
  const sites = interruptedSites.map((siteId) => db.prepare("SELECT * FROM sites WHERE id = ?").get(siteId)).filter(Boolean);
  if (!sites.length) return;
  for (let waited = 0; !(await ollamaUp(defaultModel())).ok; waited += 10) {
    if (waited >= 600) return console.warn(`Not resuming ${sites.length} interrupted scrapes: Ollama is not answering`);
    await new Promise((resolve) => setTimeout(resolve, 10_000));
  }
  console.log(`Resuming ${sites.length} scrapes interrupted by the restart`);
  for (const site of sites) startRun(site);
}

export function startRun(site, { refresh = false } = {}) {
  const active = db.prepare("SELECT id FROM runs WHERE site_id = ? AND status IN ('queued','running','stopping')").get(site.id);
  if (active) return active.id;
  const runId = id();
  db.prepare("INSERT INTO runs (id, table_id, site_id, status, message, started_at) VALUES (?, ?, ?, 'queued', 'Waiting for the previous run', ?)").run(
    runId, site.table_id, site.id, now(),
  );
  queue.push({ runId, siteId: site.id, refresh });
  void next();
  return runId;
}

export function stopRun(runId) {
  const changed = db.prepare("UPDATE runs SET status = 'stopping', message = 'Stopping…' WHERE id = ? AND status = 'running'").run(runId).changes;
  if (changed && current === runId) cancelRun();
  const queued = queue.findIndex((item) => item.runId === runId);
  if (queued >= 0) {
    queue.splice(queued, 1);
    finish(runId, "stopped", "Stopped before it started");
  }
}

async function next() {
  if (busy) return;
  const item = queue.shift();
  if (!item) return;
  busy = true;
  current = item.runId;
  freshRun();
  try {
    await run(item);
  } catch (err) {
    // A stop cancels the request in flight, which lands here.
    if (cancelled() || stopping(item.runId)) finish(item.runId, "stopped", "Stopped");
    else finish(item.runId, "error", err instanceof Error ? err.message : String(err));
  } finally {
    busy = false;
    current = null;
    void next();
  }
}

function update(runId, fields) {
  const keys = Object.keys(fields);
  db.prepare(`UPDATE runs SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ?`).run(...keys.map((k) => fields[k]), runId);
}

function finish(runId, status, message) {
  update(runId, { status, message, finished_at: now() });
  // A project with a push destination sends what is still unsent (most rows went during the run).
  const run = db.prepare("SELECT table_id FROM runs WHERE id = ?").get(runId);
  if (run && getTable(run.table_id)?.push_url) pushSoon(run.table_id, 1_000, "after scrape");
}

// A run whose project or source was deleted stops too.
const stopping = (runId) => {
  const status = db.prepare("SELECT status FROM runs WHERE id = ?").get(runId)?.status;
  return !status || status === "stopping";
};

// ---- links ----

// Pages never worth opening: accounts, feeds, files, sharing, comments.
const NEVER = /\/(login|log-in|signin|sign-in|signup|sign-up|register|cart|checkout|account|my-account|wp-admin|wp-login|wp-json|xmlrpc|feed|rss|comments?|share|print|search)(\/|$|\.|\?)|\.(jpe?g|png|gif|webp|svg|ico|pdf|zip|rar|docx?|xlsx?|pptx?|mp[34]|avi|mov|css|js|xml|json)$|[?&](replytocom|share|print|s)=/i;
// Pages that are menus around items rather than items, skipped when only item pages are wanted.
const NOT_ITEMS = /\/(tag|tags|category|categories|author|page|about|about-us|contact|contact-us|privacy|privacy-policy|terms|cookie-policy|disclaimer|faq|sitemap)(\/|$|\?)/i;

const PAGE_TEXT = /^(?:(?:next|older|more)(?: (?:page|posts|results|entries))?\s*[›»>→]*|[›»>→]+|\d{1,4})$/i;
const PAGE_URL = /\/page\/\d+\/?$|[?&](page|paged|pg|p|start|offset)=\d+/i;

function sameSite(a, b) {
  return a.replace(/^www\./, "") === b.replace(/^www\./, "");
}

function parse(href) {
  try {
    const url = new URL(href);
    url.hash = "";
    return url;
  } catch {
    return null;
  }
}

// Strip tracking parameters so the same page is not opened twice under two addresses.
export function canonical(href) {
  const url = parse(href);
  if (!url) return "";
  for (const key of [...url.searchParams.keys()]) if (/^(utm_|fbclid|gclid|ref$|source$)/i.test(key)) url.searchParams.delete(key);
  return url.toString();
}

// A link to another page of the same list: page numbers, "Next", ?page=2 and the like.
export function isPagination(link, fromUrl) {
  const url = parse(link.href);
  const from = parse(fromUrl);
  if (!url || !from || !sameSite(url.host, from.host)) return false;
  const text = (link.text || "").trim();
  // Same list: /x/page/3/ belongs to /x/ (and /x/page/2/), ?page=3 to the same path. A tag's or
  // a category's own pages (/tag/love/page/2/ seen from /) are a different list.
  const base = (path) => path.replace(/\/page\/\d+\/?$/, "").replace(/\/$/, "");
  if (PAGE_URL.test(url.pathname + url.search)) return base(url.pathname) === base(from.pathname);
  // /catalogue/page-3.html seen from /catalogue/page-2.html: the same address but its number.
  const numberless = (path) => path.replace(/\d+/g, "#");
  return PAGE_TEXT.test(text) && (url.pathname.startsWith(base(from.pathname)) || numberless(url.pathname) === numberless(from.pathname));
}

// Links on the site worth following. `filter` keeps only addresses containing that text.
export function followable(links, rootUrl, { filter = "", itemsOnly = false } = {}) {
  const root = parse(rootUrl);
  const keep = filter.trim().toLowerCase();
  const out = new Map();
  for (const link of links) {
    const href = canonical(link.href);
    const url = parse(href);
    if (!url || out.has(href)) continue;
    if (!sameSite(url.host, root.host)) continue;
    if (url.pathname.length <= 1 && !url.search) continue;
    if (NEVER.test(url.pathname + url.search)) continue;
    if (itemsOnly && NOT_ITEMS.test(url.pathname)) continue;
    if (keep && !href.toLowerCase().includes(keep)) continue;
    out.set(href, { href, text: link.text || "" });
  }
  return [...out.values()];
}

// Page 1 is the address; a pattern with {page} adds pages 2..max up front.
export function patternPages(site) {
  const pages = [];
  if (site.page_pattern && site.page_pattern.includes("{page}")) {
    for (let n = 2; n <= Math.max(1, site.max_pages); n++) pages.push(site.page_pattern.replaceAll("{page}", String(n)));
  }
  return pages;
}

// ---- runs ----

const hashOf = (text) => createHash("sha1").update(text).digest("hex");

// One page that fails (a timeout, a broken page, a confused model) is counted and skipped, so a
// long scrape keeps going. Several in a row mean Crawl4AI or Ollama is down: the run ends.
const MAX_FAILS_IN_A_ROW = 3;
// Errors that will be the same on every page (the model is missing, Ollama or Crawl4AI is
// down): the run ends at once instead of failing page after page.
const FATAL = /model ['"]?[^'"\s]+['"]? not found|not downloaded|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|fetch failed|Could not reach Crawl4AI/i;
function failures(runId, counts) {
  let inARow = 0;
  return {
    read: 0,
    last: "",
    ok() {
      inARow = 0;
      this.read += 1;
    },
    // Returns an error message when the run should end, or null to go on.
    fail(url, err) {
      if (cancelled() || stopping(runId)) throw err;
      inARow += 1;
      counts.failed += 1;
      const why = err instanceof Error ? err.message : String(err);
      this.last = why;
      console.warn(`[run ${runId}] ${url}: ${why}`);
      if (FATAL.test(why)) return explain(why);
      update(runId, { failed: counts.failed, message: `Could not read ${url}: ${why}` });
      return inARow >= MAX_FAILS_IN_A_ROW ? `${MAX_FAILS_IN_A_ROW} pages in a row failed. Last: ${explain(why)}` : null;
    },
  };
}

// Turns Ollama's and Crawl4AI's errors into what to do about them.
function explain(why) {
  const missing = why.match(/model ['"]?([^'"\s]+)['"]? not found/i);
  if (missing) return `The model ${missing[1]} is not downloaded. Download it on the Models page, or pick a downloaded model in this project's Settings.`;
  if (/Could not reach Crawl4AI/i.test(why)) return "Crawl4AI (the browser that opens pages) is not answering. Check that it is running.";
  if (/ECONNREFUSED|ENOTFOUND|EAI_AGAIN|fetch failed/i.test(why)) return `Ollama or Crawl4AI is not answering (${why}). Check that both are running.`;
  return why;
}

async function run({ runId, siteId, refresh }) {
  const site = db.prepare("SELECT * FROM sites WHERE id = ?").get(siteId);
  const table = site && getTable(site.table_id);
  if (!site || !table) return finish(runId, "error", "The site or table was deleted");
  const counts = { added: 0, merged: 0, skipped: 0, failed: 0 };
  const save = (record, url, options) => {
    const result = saveRecord(table, record, url, options);
    if (result === "added") counts.added += 1;
    else if (result === "merged") counts.merged += 1;
    // Rows go to the project's push destination as they come, not only at the end.
    if ((result === "added" || result === "merged") && table.push_url) pushSoon(table.id);
    update(runId, counts);
  };
  const seen = {
    get: db.prepare("SELECT hash FROM seen_urls WHERE table_id = ? AND url = ?"),
    set: db.prepare("INSERT INTO seen_urls (table_id, url, hash) VALUES (?, ?, ?) ON CONFLICT(table_id, url) DO UPDATE SET hash = excluded.hash"),
  };
  // Check the model first: without it no page can be read.
  const model = table.model || defaultModel();
  update(runId, { status: "running", total: 1, done: 0, message: `Checking the model ${model}` });
  const up = await ollamaUp(model);
  if (!up.ok) {
    return finish(runId, "error", /not downloaded/.test(up.detail ?? "") ? explain(`model ${model} not found`) : `Ollama is not answering (${up.detail}). Check that it is running.`);
  }
  update(runId, { message: "Opening the first page" });
  const fails = failures(runId, counts);
  const result = isTelegram(site.url)
    ? await runTelegram(site, table, runId, counts, save, seen, refresh, fails)
    : site.mode === "links"
      ? await runLinks(site, table, runId, counts, save, seen, refresh, fails) : await runPages(site, table, runId, counts, save, seen, refresh, fails);
  if (result === "stopped") return finish(runId, "stopped", summary(counts, "Stopped"));
  if (typeof result === "string") return finish(runId, "error", result);
  // Every page failed: that is not a finished scrape.
  if (counts.failed && !fails.read && !counts.skipped) return finish(runId, "error", `No page could be read. ${explain(fails.last)}`);
  finish(runId, "done", summary(counts, "Finished") + (site.note ? `. ${site.note}` : ""));
}

// "site" and "list": walk pages breadth first; read each for items.
// `fetched` holds pages already downloaded in this run (by address), so they are not opened twice.
async function runPages(site, table, runId, counts, save, seen, refresh, fails, fetched = new Map()) {
  const maxDepth = site.mode === "site" ? Math.max(0, site.depth) : 0;
  const limit = Math.max(1, site.max_pages);
  const start = canonical(site.url);
  const queued = new Set([start]);
  const todo = [{ url: start, depth: 0 }, ...patternPages(site).map((url) => ({ url: canonical(url), depth: 0 }))];
  todo.forEach((item) => queued.add(item.url));
  // Progress is in steps: one per page, plus one per extra part when Ollama splits a long page.
  let opened = 0;
  let steps = 0;
  let extraParts = 0;
  const progress = (message) => update(runId, { done: steps, total: Math.max(steps + 1, Math.min(limit, opened + todo.length) + extraParts), message });

  while (todo.length && opened < limit) {
    if (stopping(runId)) return "stopped";
    const { url, depth } = todo.shift();
    progress(`Opening ${url}`);
    let page;
    try {
      page = fetched.get(url) ?? (await crawl(url));
    } catch (err) {
      page = { markdown: "", links: [], error: err instanceof Error ? err.message : String(err) };
      if (cancelled() || stopping(runId)) throw err;
    }
    fetched.delete(url);
    opened += 1;
    if (page.markdown.length < 100) {
      if (opened === 1) return page.error || "The first page came back empty";
      steps += 1;
      if (page.error) {
        const end = fails.fail(url, new Error(page.error));
        if (end) return end;
      }
      continue;
    }

    // Queue what this page leads to: next pages of a list stay at the same depth.
    const next = followable(page.links, site.url, { filter: site.link_filter || "" });
    if (opened === 1 && site.link_filter && !next.length && maxDepth > 0) {
      const all = followable(page.links, site.url).length;
      if (all) site.note = `The link filter "${site.link_filter}" matched none of the ${all} links on the first page, so no other page was opened. Edit the source to change or clear it`;
    }
    for (const link of next) {
      if (queued.has(link.href)) continue;
      const paging = isPagination(link, url);
      if (!paging && depth >= maxDepth) continue;
      queued.add(link.href);
      const item = { url: link.href, depth: paging ? depth : depth + 1 };
      // Next pages go first so a list is finished before going deeper.
      if (paging) todo.unshift(item);
      else todo.push(item);
    }

    // An unchanged page was read before: its links are followed, but Ollama skips it.
    const hash = hashOf(page.markdown);
    if (!refresh && seen.get.get(table.id, url)?.hash === hash) {
      counts.skipped += 1;
      steps += 1;
      update(runId, counts);
      continue;
    }
    let finished;
    let partsRead = 0;
    try {
      finished = await extractMany(table.fields, page.markdown, {
      model: table.model || undefined,
      schema: projectSchema(table),
      onPart: (part, parts) => {
        if (part === 0) extraParts += parts - 1;
        if (stopping(runId)) return false;
        progress(`Ollama is reading ${url}${parts > 1 ? `, part ${part + 1} of ${parts}` : ""}`);
        return true;
      },
      onRecords: (records) => {
        records.forEach((record) => save(record, url));
        steps += 1;
        partsRead += 1;
      },
      });
    } catch (err) {
      // Count the parts this page would have taken as done, so progress still adds up.
      const parts = chunks(cleanMarkdown(page.markdown)).length;
      steps += Math.max(1, parts - partsRead);
      const end = fails.fail(url, err);
      if (end) return end;
      continue;
    }
    if (!finished) return "stopped";
    fails.ok();
    seen.set.run(table.id, url, hash);
  }
  update(runId, { done: steps, total: steps });
  return null;
}

// "links": collect item links from the list and its next pages, then open each item.
async function runLinks(site, table, runId, counts, save, seen, refresh, fails) {
  const limit = Math.max(1, site.max_pages);
  const start = canonical(site.url);
  const lists = [start, ...patternPages(site).map(canonical)];
  const listed = new Set(lists);
  const items = [];
  const fetched = new Map();
  for (let i = 0; i < lists.length && i < limit; i++) {
    if (stopping(runId)) return "stopped";
    update(runId, { message: `Collecting item links from list page ${i + 1}: ${lists[i]}` });
    const page = await crawl(lists[i]);
    fetched.set(lists[i], page);
    if (!page.links.length) {
      if (i === 0) return page.error || "No links found on the page";
      continue;
    }
    const links = followable(page.links, site.url);
    for (const link of links) {
      if (isPagination(link, lists[i]) && !listed.has(link.href)) {
        listed.add(link.href);
        lists.push(link.href);
      }
    }
    const candidates = followable(page.links, site.url, { filter: site.link_filter || "", itemsOnly: true }).filter((link) => !listed.has(link.href));
    const picked = site.link_filter ? candidates.map((link) => link.href) : await pickItemLinks(table.fields, table.name, candidates, { model: table.model || undefined });
    for (const href of picked) if (!items.includes(href)) items.push(href);
    update(runId, { message: `List page ${i + 1}: ${items.length} item links so far` });
  }
  // No item has a page of its own (quotes, products listed in full...): the items are on the
  // list pages themselves, so read those instead of finishing with nothing.
  if (!items.length) {
    const pages = Math.min(lists.length, limit);
    site.note = `No item pages were found on ${pages === 1 ? "the list" : `${pages} list pages`}, so the items were read from the list ${pages === 1 ? "page" : "pages"} themselves`;
    update(runId, { message: `No item pages found: reading the items on the ${pages === 1 ? "list page" : `${pages} list pages`} instead` });
    return runPages({ ...site, mode: "list", link_filter: "" }, table, runId, counts, save, seen, refresh, fails, fetched);
  }
  update(runId, { total: items.length, done: 0 });
  for (let i = 0; i < items.length; i++) {
    if (stopping(runId)) return "stopped";
    const url = items[i];
    update(runId, { done: i, message: `Opening ${i + 1} of ${items.length}: ${url}` });
    try {
      // Every item page is opened again, so changes (a new deadline) are found; an unchanged
      // page skips the model.
      const page = await crawl(url);
      if (page.markdown.length < 100) {
        if (page.error) throw new Error(page.error);
        continue;
      }
      const hash = hashOf(page.markdown);
      const before = seen.get.get(table.id, url)?.hash;
      if (!refresh && before === hash) {
        counts.skipped += 1;
        update(runId, counts);
        fails.ok();
        continue;
      }
      update(runId, { message: `Ollama is reading ${i + 1} of ${items.length}: ${url}${before ? " (changed since last time)" : ""}` });
      save(await extractOne(table.fields, page.markdown, { model: table.model || undefined, schema: projectSchema(table) }), url, { fresh: Boolean(before) || refresh });
      seen.set.run(table.id, url, hash);
      fails.ok();
    } catch (err) {
      const end = fails.fail(url, err);
      if (end) return end;
    }
  }
  update(runId, { done: items.length });
  return null;
}

// Telegram: walk the channel back from its newest posts; each post is read on its own.
async function runTelegram(site, table, runId, counts, save, seen, refresh, fails) {
  const channel = telegramChannel(site.url);
  if (!channel) return `${site.url} is not a public Telegram channel address. Use one like https://t.me/channelname (invite links and private groups cannot be scraped)`;
  const limit = Math.max(1, site.max_pages);
  let before = null;
  let readPosts = 0;
  for (let n = 0; n < limit; n++) {
    if (stopping(runId)) return "stopped";
    update(runId, { message: `Opening @${channel}, ${n ? `posts before ${before}` : "newest posts"}` });
    let page;
    try {
      page = await fetchChannelPage(channel, before);
    } catch (err) {
      if (cancelled() || stopping(runId)) throw err;
      if (n === 0) return err instanceof Error ? err.message : String(err);
      const end = fails.fail(`@${channel}`, err);
      if (end) return end;
      break;
    }
    // Newest first, so the latest posts are in even if the run is stopped early.
    const posts = page.posts.filter((post) => post.text.length >= 20 || post.preview).reverse();
    for (const [i, post] of posts.entries()) {
      if (stopping(runId)) return "stopped";
      update(runId, { done: n, total: limit, message: `@${channel} page ${n + 1} of ${limit}: post ${i + 1} of ${posts.length} (${post.url})` });
      const markdown = postMarkdown(post, page.title);
      const hash = hashOf(markdown);
      const previous = seen.get.get(table.id, post.url)?.hash;
      if (!refresh && previous === hash) {
        counts.skipped += 1;
        update(runId, counts);
        continue;
      }
      try {
        const finished = await extractMany(table.fields, markdown, {
          model: table.model || undefined,
          schema: projectSchema(table),
          onPart: () => !stopping(runId),
          onRecords: (records) => records.forEach((record) => save(record, post.url, { fresh: Boolean(previous) || refresh })),
        });
        if (!finished) return "stopped";
        seen.set.run(table.id, post.url, hash);
        fails.ok();
        readPosts += 1;
      } catch (err) {
        const end = fails.fail(post.url, err);
        if (end) return end;
      }
    }
    if (!page.before || !page.posts.length) {
      site.note = `Reached the first post of @${channel}`;
      break;
    }
    before = page.before;
  }
  // Posts that are only a photo or a sticker have nothing to read; that is not a failure.
  if (!readPosts && !counts.skipped && !counts.failed) fails.read += 1;
  update(runId, { done: limit, total: limit });
  return null;
}

function summary(counts, word) {
  const parts = [`${counts.added} new`, `${counts.merged} duplicates merged`];
  if (counts.skipped) parts.push(`${counts.skipped} unchanged pages skipped`);
  if (counts.failed) parts.push(`${counts.failed} ${counts.failed === 1 ? "page" : "pages"} could not be read`);
  return `${word}: ${parts.join(", ")}`;
}
