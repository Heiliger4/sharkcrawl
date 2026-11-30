import { CodeWindow } from "../ui/code";

type Endpoint = { m: "GET" | "POST" | "DELETE"; path: string; text: string; sdk?: string; credits?: string };

const CORE: Endpoint[] = [
  { m: "POST", path: "/v2/scrape", sdk: "scrape(url, opts)", text: "One page now. formats: markdown, html, rawHtml, links, images, summary, json ({ type: \"json\", schema?, prompt? }). Without a schema, json uses the key's project JSON model.", credits: "1, +4 for json or summary" },
  { m: "POST", path: "/v2/crawl", sdk: "crawl(url, opts) · startCrawl", text: "A site, in the background: limit, maxDiscoveryDepth, includePaths, excludePaths, crawlEntireDomain, sitemap (skip | include | only), scrapeOptions. Answers { id, url }.", credits: "1 per page, +4 with json" },
  { m: "GET", path: "/v2/crawl/:id", sdk: "getCrawl(id)", text: "Status: scraping, completed, failed or cancelled, with total, completed, creditsUsed, data[] and next (paging with ?skip=)." },
  { m: "DELETE", path: "/v2/crawl/:id", sdk: "cancelCrawl(id)", text: "Cancel a crawl." },
  { m: "GET", path: "/v2/crawl/:id/errors", sdk: "crawlErrors(id)", text: "Pages that failed." },
  { m: "POST", path: "/v2/batch/scrape", sdk: "batchScrape(urls, opts)", text: "Many addresses, in the background, with the same options as scrape. GET and DELETE /v2/batch/scrape/:id for status and cancel.", credits: "1 per page, +4 with json" },
  { m: "POST", path: "/v2/map", sdk: "map(url, opts)", text: "The addresses on a site, from its links and sitemap: search, limit, sitemap.", credits: "1" },
  { m: "POST", path: "/v2/extract", sdk: "extract(urls, opts)", text: "One JSON object from one or more addresses (\"https://site.com/blog/*\" reads that section): schema, prompt, showSources. GET /v2/extract/:id for the result.", credits: "5 per address" },
  { m: "GET", path: "/v2/team/credit-usage", sdk: "usage()", text: "Credits used and left this month (the key's or its owner's limit), and the billing period. /v2/team/token-usage for tokens." },
];

const PROJECT: Endpoint[] = [
  { m: "GET", path: "/v2/project", sdk: "project.get()", text: "The key's project: name, model, JSON model (schema), checkpoints, sources, row count." },
  { m: "GET", path: "/v2/project/rows", sdk: "project.rows(opts)", text: "The project's table, newest first: limit, offset, q (search), since (changed after an ISO time)." },
  { m: "POST", path: "/v2/project/sources", sdk: "project.addSources(list)", text: "Add sites to the project, each with mode (site | list | links), depth, max_pages. run: true starts them." },
  { m: "POST", path: "/v2/project/scrape", sdk: "project.scrape()", text: "Re-scrape every source, or one ({ source_id }). Rows are merged by the checkpoints." },
  { m: "GET", path: "/v2/project/runs", sdk: "project.runs()", text: "Recent project scrapes with progress. POST /v2/project/runs/:id/stop stops one." },
  { m: "POST", path: "/v2/project/extract", sdk: "project.extract(url)", text: "Read one page into rows with the project's JSON model; save: true adds them to the table.", credits: "5" },
];

function Table({ list }: { list: Endpoint[] }) {
  return (
    <div>
      {list.map((e) => (
        <div key={e.m + e.path} className="endpoint">
          <span className={`method ${e.m === "POST" ? "post" : e.m === "DELETE" ? "del" : ""}`}>{e.m}</span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <code>{e.path}</code>
            {e.sdk && <span className="sdk-call">{e.sdk}</span>}
            <p className="small muted" style={{ marginTop: 3 }}>
              {e.text}
            </p>
          </div>
          {e.credits && <span className="chip">{e.credits} cr</span>}
        </div>
      ))}
    </div>
  );
}

export function Docs() {
  const base = location.origin;
  return (
    <>
      <div className="page-head">
        <div>
          <span className="label">API reference</span>
          <h1 style={{ marginTop: 8 }}>The Sharkcrawl API</h1>
          <p className="sub">Scrape, crawl, map and extract from your apps, with the Sharkcrawl SDK for JavaScript and Python, or plain HTTP.</p>
        </div>
      </div>
      <div className="stack" style={{ maxWidth: 1100 }}>
        <section className="card form-grid">
          <span className="label">Quick start</span>
          <p className="muted">
            Create a key in a project's <b>Settings & API</b> tab and send it as <code>Authorization: Bearer sc-…</code>. The key belongs to that project: its model reads the pages, and its JSON model is used whenever you ask for JSON without a schema. Base URL: <code>{base}</code>
          </p>
          <CodeWindow
            title="quickstart"
            files={[
              {
                name: "app.ts",
                lang: "ts",
                code: `import Sharkcrawl from "./sharkcrawl.mjs";

const shark = new Sharkcrawl({ apiKey: "sc-…", baseUrl: "${base}" });

// Markdown and structured JSON for one page
const page = await shark.scrape("https://example.org/item", {
  formats: ["markdown", "json"],
  schema: {
    type: "object",
    properties: { title: { type: "string" }, deadline: { type: "string" } },
  },
});

// Every page of a site (waits until done)
const site = await shark.crawl("https://example.org", {
  limit: 100,
  onProgress: (s) => console.log(s.completed, "/", s.total),
});`,
              },
              {
                name: "app.py",
                lang: "py",
                code: `from sharkcrawl import Sharkcrawl

shark = Sharkcrawl(api_key="sc-…", base_url="${base}")

page = shark.scrape("https://example.org/item", formats=["markdown", "json"])
links = shark.map("https://example.org", search="scholarship")
print(shark.usage()["remainingCredits"])`,
              },
              {
                name: "install.sh",
                lang: "sh",
                code: `# The SDKs come from your own server: no package registry needed
curl -O ${base}/sdk/sharkcrawl.mjs    # JavaScript (Node 18+, Bun, Deno)
curl -O ${base}/sdk/sharkcrawl.d.ts   # its TypeScript types
curl -O ${base}/sdk/sharkcrawl.py     # Python 3.8+, standard library only

# Or install from the repository
npm install ./sdk/js
pip install ./sdk/python`,
              },
              {
                name: "terminal",
                lang: "sh",
                code: `curl -X POST ${base}/v2/scrape \\
  -H "Authorization: Bearer sc-…" \\
  -H "Content-Type: application/json" \\
  -d '{ "url": "https://example.org/item", "formats": ["markdown", { "type": "json" }] }'`,
              },
              {
                name: "response.json",
                lang: "json",
                code: `{
  "success": true,
  "data": {
    "markdown": "# Example item ...",
    "json": { "title": "Example item", "deadline": "31 March" },
    "metadata": { "title": "Example item", "sourceURL": "https://example.org/item", "statusCode": 200 }
  }
}`,
              },
            ]}
          />
        </section>

        <section className="card">
          <span className="label">Scrape, crawl, map, extract</span>
          <p className="small muted" style={{ margin: "6px 0 8px" }}>
            Each endpoint with the SDK method that calls it. Long jobs run in the background; the SDK's <code>crawl</code>, <code>batchScrape</code> and <code>extract</code> wait for them and gather every page.
          </p>
          <Table list={CORE} />
        </section>

        <section className="card">
          <span className="label">Project</span>
          <p className="small muted" style={{ margin: "6px 0 8px" }}>
            The key's project: its table, sources and scheduled scrapes.
          </p>
          <Table list={PROJECT} />
        </section>

        <section className="card form-grid">
          <span className="label">Credits, limits and errors</span>
          <p className="muted">
            Credits are counted per key and per user each month. It's free; an admin may set a monthly credit limit for a user, and a key can have its own credit and rate limits.
          </p>
          <p className="muted">
            Errors look like <code>{'{ "success": false, "error": "…", "code": "…" }'}</code>, and the SDKs throw them as <code>SharkcrawlError</code> with <code>status</code> and <code>code</code>. 400 bad request, 401 missing or wrong key, 402 insufficient credits, 404 not found, 409 already finished, 429 rate limit, 500 the page could not be read.
          </p>
        </section>
      </div>
    </>
  );
}
