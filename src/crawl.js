import { cancelled, requestSignal } from "./cancel.js";

// Crawl4AI: opens a page in a headless browser and returns its text as markdown, its HTML,
// its links and metadata.
//
// opts (all optional, as the API takes them):
//   signal          cancels this request (API jobs); without it, the running scrape's Stop does
//   onlyMainContent leave out navigation, headers, footers and sidebars
//   includeTags     CSS selectors to keep;  excludeTags: tag names to drop
//   waitFor         milliseconds to wait after the page loads;  timeout: page timeout in ms
const BASE = (process.env.CRAWL4AI_URL || "http://127.0.0.1:11235").replace(/\/$/, "");
const TOKEN = process.env.CRAWL4AI_API_TOKEN || "";

export async function crawl(url, opts = {}) {
  let last = { markdown: "", links: [], error: "Could not reach Crawl4AI" };
  const params = { cache_mode: "bypass", stream: false, scan_full_page: true, scroll_delay: 0.3, max_scroll_steps: 25, delay_before_return_html: 1 };
  if (opts.waitFor) params.delay_before_return_html = Math.min(60, Math.max(0, Number(opts.waitFor) / 1000));
  if (opts.timeout) params.page_timeout = Math.min(300_000, Math.max(5_000, Number(opts.timeout)));
  const excluded = [...(opts.onlyMainContent ? ["nav", "footer", "header", "aside", "form"] : []), ...(Array.isArray(opts.excludeTags) ? opts.excludeTags : [])].filter((t) => /^[a-z][a-z0-9-]*$/i.test(t));
  if (excluded.length) params.excluded_tags = [...new Set(excluded)];
  if (Array.isArray(opts.includeTags) && opts.includeTags.length) params.css_selector = opts.includeTags.join(", ");
  const timeoutMs = Math.max(90_000, (params.page_timeout ?? 60_000) + 30_000);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${BASE}/crawl`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}) },
        body: JSON.stringify({
          urls: [url],
          browser_config: { type: "BrowserConfig", params: { headless: true } },
          // Scroll to the bottom first, so lists that load more items as you scroll are complete.
          crawler_config: { type: "CrawlerRunConfig", params },
        }),
        signal: opts.signal ? AbortSignal.any([AbortSignal.timeout(timeoutMs), opts.signal]) : requestSignal(timeoutMs),
      });
      const body = await res.json().catch(() => null);
      const result = body?.results?.[0];
      if (!res.ok || !result) {
        last = { markdown: "", links: [], error: errorText(body?.detail ?? body?.error) || `Crawl4AI answered ${res.status}` };
      } else {
        const md = typeof result.markdown === "string" ? result.markdown : result.markdown?.raw_markdown || result.markdown?.fit_markdown || "";
        const links = [...(result.links?.internal ?? []), ...(result.links?.external ?? [])]
          .map((link) => ({ href: absolute(link.href, result.url || url), text: String(link.text || link.title || "").replace(/\s+/g, " ").trim() }))
          .filter((link) => link.href);
        const failed = result.success === false || (result.status_code && result.status_code >= 400);
        const meta = result.metadata ?? {};
        last = {
          markdown: md.trim(),
          links,
          html: result.cleaned_html ?? "",
          rawHtml: result.html ?? "",
          statusCode: result.status_code ?? null,
          url: result.redirected_url || result.url || url,
          metadata: { title: meta.title ?? meta["og:title"] ?? "", description: meta.description ?? meta["og:description"] ?? "", language: meta.language ?? meta.lang ?? "", keywords: meta.keywords ?? "", ogImage: meta["og:image"] ?? "" },
          error: failed ? result.error_message || `The page answered ${result.status_code}` : "",
        };
        if (!last.error || last.markdown.length > 200) return last;
      }
    } catch (err) {
      if (opts.signal ? opts.signal.aborted : cancelled()) throw err;
      last = { markdown: "", links: [], error: err instanceof Error ? err.message : "Crawl4AI request failed" };
    }
  }
  return last;
}

export async function crawlerUp() {
  try {
    return (await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(4000) })).ok;
  } catch {
    return false;
  }
}

function absolute(href, base) {
  try {
    const url = new URL(String(href || ""), base);
    url.hash = "";
    return /^https?:$/.test(url.protocol) ? url.toString() : "";
  } catch {
    return "";
  }
}

function errorText(value) {
  if (!value) return "";
  return typeof value === "string" ? value : JSON.stringify(value);
}
