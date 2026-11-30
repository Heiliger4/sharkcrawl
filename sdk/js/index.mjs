// Sharkcrawl for JavaScript: scrape, crawl, map and extract with your Sharkcrawl server.
// No dependencies. Works in Node 18+, Bun, Deno and browsers (keep keys on servers).
//
//   import Sharkcrawl from "sharkcrawl";
//   const shark = new Sharkcrawl({ apiKey: "sc-…", baseUrl: "https://scrape.example.com" });
//   const page = await shark.scrape("https://example.org", { formats: ["markdown", "json"] });

const env = (name) => (typeof process !== "undefined" && process.env ? process.env[name] : undefined);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class SharkcrawlError extends Error {
  constructor(message, status, code, body) {
    super(message);
    this.name = "SharkcrawlError";
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

// "json" (with schema / prompt from the options) becomes the format object the API takes.
function formatsOf(opts) {
  const list = opts.formats ?? ["markdown"];
  return list.map((f) => (f === "json" ? { type: "json", ...(opts.schema ? { schema: opts.schema } : {}), ...(opts.prompt ? { prompt: opts.prompt } : {}) } : f));
}

function scrapeBody(opts = {}) {
  const { formats, schema, prompt, ...rest } = opts;
  return { ...rest, formats: formatsOf({ formats, schema, prompt }) };
}

export class Sharkcrawl {
  /**
   * @param {{ apiKey?: string, baseUrl?: string, timeout?: number }} [options]
   *   apiKey  defaults to SHARKCRAWL_API_KEY; baseUrl to SHARKCRAWL_URL or http://localhost:4100.
   *   timeout per request in ms (default 30 minutes: a local model can take a while).
   */
  constructor({ apiKey, baseUrl, timeout = 30 * 60_000 } = {}) {
    this.apiKey = apiKey ?? env("SHARKCRAWL_API_KEY");
    if (!this.apiKey) throw new SharkcrawlError("An API key is needed: new Sharkcrawl({ apiKey: \"sc-…\" })", 401, "NO_KEY");
    this.baseUrl = String(baseUrl ?? env("SHARKCRAWL_URL") ?? "http://localhost:4100").replace(/\/+$/, "");
    this.timeout = timeout;
    this.project = new Project(this);
  }

  async request(method, path, body) {
    const url = /^https?:\/\//.test(path) ? path : `${this.baseUrl}${path}`;
    let res;
    try {
      res = await fetch(url, {
        method,
        headers: { Authorization: `Bearer ${this.apiKey}`, ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(this.timeout),
      });
    } catch (err) {
      throw new SharkcrawlError(`Could not reach ${this.baseUrl}: ${err.message}`, 0, "NETWORK");
    }
    const text = await res.text();
    let data;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { error: text };
    }
    if (!res.ok || data.success === false) throw new SharkcrawlError(data.error || data.message || `HTTP ${res.status}`, res.status, data.code, data);
    return data;
  }

  // ---- one page ----
  /** Reads one page now. Formats: markdown, html, rawHtml, links, images, summary, json. */
  async scrape(url, opts = {}) {
    return (await this.request("POST", "/v2/scrape", { url, ...scrapeBody(opts) })).data;
  }

  // ---- whole sites ----
  /** Starts a crawl in the background. Returns { id, url }. */
  startCrawl(url, opts = {}) {
    const { scrapeOptions, ...rest } = opts;
    return this.request("POST", "/v2/crawl", { url, ...rest, ...(scrapeOptions ? { scrapeOptions: scrapeBody(scrapeOptions) } : {}) });
  }
  getCrawl(id, { skip } = {}) {
    return this.request("GET", `/v2/crawl/${id}${skip ? `?skip=${skip}` : ""}`);
  }
  cancelCrawl(id) {
    return this.request("DELETE", `/v2/crawl/${id}`);
  }
  crawlErrors(id) {
    return this.request("GET", `/v2/crawl/${id}/errors`);
  }
  /** Crawls a site and waits until it is done. Returns the status with every page in data. */
  async crawl(url, { pollInterval = 2, onProgress, ...opts } = {}) {
    const { id } = await this.startCrawl(url, opts);
    return this.#wait(`/v2/crawl/${id}`, pollInterval, onProgress);
  }

  // ---- many pages ----
  startBatchScrape(urls, opts = {}) {
    return this.request("POST", "/v2/batch/scrape", { urls, ...scrapeBody(opts) });
  }
  getBatchScrape(id, { skip } = {}) {
    return this.request("GET", `/v2/batch/scrape/${id}${skip ? `?skip=${skip}` : ""}`);
  }
  cancelBatchScrape(id) {
    return this.request("DELETE", `/v2/batch/scrape/${id}`);
  }
  async batchScrape(urls, { pollInterval = 2, onProgress, ...opts } = {}) {
    const { id } = await this.startBatchScrape(urls, opts);
    return this.#wait(`/v2/batch/scrape/${id}`, pollInterval, onProgress);
  }

  // ---- addresses ----
  /** The addresses on a site, from its links and sitemap: [{ url, title? }]. */
  async map(url, opts = {}) {
    return (await this.request("POST", "/v2/map", { url, ...opts })).links;
  }

  // ---- structured data ----
  startExtract(urls, opts = {}) {
    return this.request("POST", "/v2/extract", { urls: Array.isArray(urls) ? urls : [urls], ...opts });
  }
  getExtract(id) {
    return this.request("GET", `/v2/extract/${id}`);
  }
  /** One JSON object from one or more addresses ("https://site.com/blog/*" reads a section). */
  async extract(urls, { pollInterval = 2, ...opts } = {}) {
    const { id } = await this.startExtract(urls, opts);
    for (;;) {
      const r = await this.getExtract(id);
      if (r.status !== "processing") return r;
      await sleep(pollInterval * 1000);
    }
  }

  // ---- account ----
  /** Credits and tokens used this month by this key, and what is left. */
  async usage() {
    const [c, t] = await Promise.all([this.request("GET", "/v2/team/credit-usage"), this.request("GET", "/v2/team/token-usage")]);
    return { ...c.data, usedTokens: t.data.usedTokens, remainingTokens: t.data.remainingTokens };
  }

  async #wait(path, pollInterval, onProgress) {
    let status;
    for (;;) {
      status = await this.request("GET", path);
      onProgress?.(status);
      if (status.status !== "scraping") break;
      await sleep(pollInterval * 1000);
    }
    const data = [...status.data];
    for (let next = status.next; next; ) {
      const page = await this.request("GET", next);
      data.push(...page.data);
      next = page.next;
    }
    return { ...status, data, next: null };
  }
}

// The key's project: its table, sources and scheduled scrapes.
class Project {
  constructor(client) {
    this.c = client;
  }
  /** Name, model, JSON model (schema), checkpoints, sources and row count. */
  get() {
    return this.c.request("GET", "/v2/project");
  }
  /** Rows, newest first. since: only rows changed after this ISO time. */
  rows({ limit, offset, q, since } = {}) {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ limit, offset, q, since })) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
    return this.c.request("GET", `/v2/project/rows${p.size ? `?${p}` : ""}`);
  }
  sources() {
    return this.c.request("GET", "/v2/project/sources");
  }
  /** sources: [{ url, mode?: "site" | "list" | "links", depth?, max_pages? }] or one address. */
  addSources(sources, { run = false } = {}) {
    const list = (Array.isArray(sources) ? sources : [sources]).map((s) => (typeof s === "string" ? { url: s } : s));
    return this.c.request("POST", "/v2/project/sources", { sources: list, run });
  }
  scrape({ sourceId, refresh } = {}) {
    return this.c.request("POST", "/v2/project/scrape", { ...(sourceId ? { source_id: sourceId } : {}), ...(refresh ? { refresh: true } : {}) });
  }
  runs() {
    return this.c.request("GET", "/v2/project/runs");
  }
  stopRun(id) {
    return this.c.request("POST", `/v2/project/runs/${id}/stop`);
  }
  /** Reads one page into rows with the project's JSON model; save: true adds them to the table. */
  extract(url, { save = false } = {}) {
    return this.c.request("POST", "/v2/project/extract", { url, save });
  }
}

export default Sharkcrawl;
