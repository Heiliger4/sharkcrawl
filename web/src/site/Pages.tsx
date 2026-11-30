import { Link } from "../lib/router";
import { Icon } from "../ui/icons";
import { CodeWindow } from "../ui/code";
import { Cta, PageHero, SectionHead, useReveal } from "./Site";

// ---------- Features ----------
const FEATURE_GROUPS = [
  {
    label: "Scraping",
    items: [
      ["globe", "Complete site scrapes", "Start at a base site and follow every list, next page, section and sub-page, staying on the site."],
      ["layers", "Infinite scroll", "Pages are scrolled to the bottom before reading, so lists that load as you scroll are complete."],
      ["refresh", "Cheap re-scrapes", "Unchanged pages skip the model; their links are still followed to find new items."],
      ["stop", "Stop any time", "Every run can be stopped instantly, even in the middle of a model read."],
    ],
  },
  {
    label: "Structured data",
    items: [
      ["code", "JSON Schema", "Types, nested objects, lists, descriptions and required fields, built visually or pasted."],
      ["merge", "Checkpoints", "Rows matching on your checkpoint fields are the same item: merged, never repeated."],
      ["table", "A real table", "Grid lines, sort, search, paging, row details and CSV export."],
      ["cpu", "Per-project models", "Choose the Ollama model each project reads with. Download more from the dashboard."],
    ],
  },
  {
    label: "API and teams",
    items: [
      ["key", "Keys per project", "Each key carries its project's model and JSON model. Revoke in one click."],
      ["bolt", "Credits and tokens", "Counted per key and per user each month, with optional limits (402) and rate limits (429)."],
      ["home", "Accounts", "People sign up, make their own projects, and see only their own data."],
      ["shield", "Admin", "Every project with its owner and keys, every user, sign-up control."],
    ],
  },
];

const COMPARE = [
  ["Price per page", "free", "paid per credit"],
  ["Where it runs", "your server", "their cloud"],
  ["Which model reads pages", "yours, per project", "theirs"],
  ["Where scraped data lives", "your database", "their servers, then yours"],
  ["Saved JSON model per project", "yes", "usually per request"],
  ["A table that merges duplicates", "yes", "build it yourself"],
];

export function Features() {
  useReveal([]);
  return (
    <>
      <PageHero label="Features" title={<>Built for <em>structured</em> scraping</>} text="Everything you need to turn many websites into one dataset, and to let other apps use it." />
      {FEATURE_GROUPS.map((g, gi) => (
        <section key={g.label} className="s-block">
          <SectionHead n={`0${gi + 1}`} label={g.label} title={g.label === "Scraping" ? "Reads whole sites, not just pages" : g.label === "Structured data" ? "Your shape, every time" : "Ready for other apps and teams"} />
          <div className="feature-grid">
            {g.items.map(([icon, title, text], k) => (
              <div key={title} className="f-card reveal" style={{ transitionDelay: `${k * 70}ms` }}>
                <span className="b-icon">
                  <Icon name={icon} size={19} />
                </span>
                <h3>{title}</h3>
                <p>{text}</p>
              </div>
            ))}
          </div>
        </section>
      ))}
      <section className="s-block">
        <SectionHead n="04" label="Compared" title="Sharkcrawl and pay-per-page scraping APIs" text="The same jobs: scrape, crawl, map, extract. Different trade-offs." />
        <div className="compare reveal">
          <table className="data-table">
            <thead>
              <tr>
                <th className="plain" />
                <th className="plain">Sharkcrawl</th>
                <th className="plain">Hosted scraping APIs</th>
              </tr>
            </thead>
            <tbody>
              {COMPARE.map(([what, us, them]) => (
                <tr key={what} style={{ cursor: "default" }}>
                  <td className="first">{what}</td>
                  <td>{us === "no" ? <span className="none">—</span> : <span className="chip key">{us}</span>}</td>
                  <td className="muted">{them}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <Cta />
    </>
  );
}

// ---------- How it works ----------
const FLOW = [
  { n: "01", title: "Define the JSON model", text: "Describe one item: its properties, types and what each means. Mark the checkpoints that identify an item.", code: `{
  "title":    { "type": "string" },
  "deadline": { "type": "string" },
  "countries": { "type": "array", "items": { "type": "string" } }
}` },
  { n: "02", title: "Pick a model", text: "Choose an Ollama model for the project, or use the default. Bigger models read more carefully; smaller ones are faster.", code: `project.model = "qwen2.5:7b"   # ~4.7 GB
# or  "qwen2.5:3b"            # fits 8 GB servers` },
  { n: "03", title: "Add sites, or call the API", text: "Give base sites a scope (complete site, part of it, one list, item pages), or let apps call /v2/scrape and /v2/crawl with a key.", code: `POST /v2/crawl
{ "url": "https://scholars4dev.com", "limit": 500 }` },
  { n: "04", title: "Crawl4AI opens each page", text: "A real browser loads every page, scrolls to the bottom, and turns it into clean text and links.", code: `GET  https://scholars4dev.com/page/2/
→ 12,840 characters · 96 links` },
  { n: "05", title: "The model fills your shape", text: "The page text and your schema go to the model, which answers with JSON in exactly that shape.", code: `{ "title": "DAAD EPOS", "deadline": "31 Aug",
  "countries": ["Germany"] }` },
  { n: "06", title: "Merged into one table", text: "Rows matching on the checkpoints merge; empty cells fill from other sites. Credits are counted per key.", code: `+238 new · 19 merged · 5 credits per page` },
];

export function HowItWorks() {
  useReveal([]);
  return (
    <>
      <PageHero label="How it works" title={<>From sites to <em>a living table</em></>} text="Six steps, all on your server. Here is what happens between a web address and a row." />
      <section className="s-block">
        <div className="timeline">
          {FLOW.map((f) => (
            <div key={f.n} className="t-item reveal">
              <div className="t-marker">
                <span>{f.n}</span>
              </div>
              <div className="t-body">
                <h3>{f.title}</h3>
                <p>{f.text}</p>
              </div>
              <pre className="t-code">{f.code}</pre>
            </div>
          ))}
        </div>
      </section>
      <Cta />
    </>
  );
}

// ---------- Developers ----------
const ENDPOINTS = [
  ["POST", "/v2/scrape", "One page: markdown, html, links, images, summary, json"],
  ["POST", "/v2/crawl", "A whole site in the background, with status and cancel"],
  ["POST", "/v2/batch/scrape", "Many addresses in the background"],
  ["POST", "/v2/map", "Every address on a site, with search"],
  ["POST", "/v2/extract", "JSON from several pages at once"],
  ["GET", "/v2/team/credit-usage", "Credits left this month"],
  ["GET", "/v2/project/rows", "Your project's table"],
  ["POST", "/v2/project/scrape", "Re-scrape the project's sources"],
];

export function Developers() {
  useReveal([]);
  return (
    <>
      <PageHero label="Developers" title={<>An API with teeth, <em>on your server</em></>} text="The Sharkcrawl SDK for JavaScript and Python, or plain HTTP. One key per project, and your JSON comes back in the shape you saved.">
        <div className="actions center">
          <Link to="/app" className="btn primary large">
            Get a key <Icon name="key" size={15} />
          </Link>
          <Link to="/app/docs" className="btn large">
            Full reference
          </Link>
        </div>
      </PageHero>
      <section className="s-block split">
        <div className="reveal">
          <SectionHead n="01" label="SDKs" title="Our own SDKs" text="Small, typed, and with no dependencies. Download them straight from your server, or install them from the repository." />
          <ul className="checks">
            <li>
              <Icon name="check" size={15} /> JavaScript (Node, Bun, Deno) with TypeScript types
            </li>
            <li>
              <Icon name="check" size={15} /> Python 3.8+, standard library only
            </li>
            <li>
              <Icon name="check" size={15} /> Crawls wait, report progress and page through results
            </li>
          </ul>
        </div>
        <div className="reveal">
          <CodeWindow
            title="sdk"
            files={[
              {
                name: "index.ts",
                lang: "ts",
                code: `import Sharkcrawl from "sharkcrawl";

const shark = new Sharkcrawl({ apiKey: process.env.SHARKCRAWL_API_KEY, baseUrl: "https://scrape.you.dev" });

const page = await shark.scrape("https://example.org", {
  formats: ["markdown", "links", "json"],
});
const links = await shark.map("https://example.org", { search: "blog" });
const site = await shark.crawl("https://example.org", { limit: 100 });
const { rows } = await shark.project.rows({ limit: 50 });`,
              },
              {
                name: "main.py",
                lang: "py",
                code: `from sharkcrawl import Sharkcrawl

shark = Sharkcrawl(api_key="sc-…", base_url="https://scrape.you.dev")
page = shark.scrape("https://example.org", formats=["markdown"])
print(page["markdown"][:200])`,
              },
              { name: "install.sh", lang: "sh", code: `# straight from your server
curl -O https://scrape.you.dev/sdk/sharkcrawl.mjs
curl -O https://scrape.you.dev/sdk/sharkcrawl.py

# or from the repository
npm install ./sdk/js
pip install ./sdk/python` },
            ]}
          />
        </div>
      </section>
      <section className="s-block">
        <SectionHead n="02" label="Endpoints" title="Everything you call" />
        <div className="ep-grid">
          {ENDPOINTS.map(([m, p, t], k) => (
            <div key={p} className="ep reveal" style={{ transitionDelay: `${k * 50}ms` }}>
              <span className={`method ${m === "POST" ? "post" : ""}`}>{m}</span>
              <code>{p}</code>
              <span className="small muted">{t}</span>
            </div>
          ))}
        </div>
      </section>
      <section className="s-block split">
        <div className="reveal">
          <CodeWindow
            title="response"
            files={[
              {
                name: "crawl-status.json",
                lang: "json",
                code: `{
  "success": true,
  "status": "completed",
  "total": 42,
  "completed": 42,
  "creditsUsed": 210,
  "expiresAt": "2026-11-26T09:00:00Z",
  "next": null,
  "data": [{ "markdown": "...", "json": { "title": "..." } }]
}`,
              },
            ]}
          />
        </div>
        <div className="reveal">
          <SectionHead n="03" label="Credits" title="Counted, not charged" text="Each page costs 1 credit, plus 4 when a model fills JSON; a map costs 1; extract costs 5 per address. Admins can set monthly limits per user and per key." />
        </div>
      </section>
      <Cta />
    </>
  );
}

// ---------- Models ----------
const FAMILIES = [
  ["Qwen", "Alibaba", "qwen2.5 · qwen3 · qwen2.5-coder", "The default. Strong at following a JSON Schema."],
  ["Llama", "Meta", "llama3.1 · llama3.2 · llama3.3", "Reliable general models from 1B to 70B."],
  ["Gemma", "Google", "gemma2 · gemma3", "Careful readers, good at formats."],
  ["Mistral", "Mistral AI", "mistral · mistral-nemo · mixtral", "Long pages with large context windows."],
  ["Phi", "Microsoft", "phi3 · phi3.5 · phi4", "Small models that punch above their size."],
  ["DeepSeek", "DeepSeek", "deepseek-r1", "Thinks before answering; slower, thorough."],
];

export function ModelsSite() {
  useReveal([]);
  return (
    <>
      <PageHero label="Models" title={<>Bring <em>your own model</em></>} text="Every project reads with an Ollama model you choose. Download from a catalog in the dashboard, or type any name from the Ollama library." />
      <section className="s-block">
        <div className="feature-grid">
          {FAMILIES.map(([name, by, tags, text], k) => (
            <div key={name} className="f-card reveal" style={{ transitionDelay: `${k * 60}ms` }}>
              <span className="label">{by}</span>
              <h3>{name}</h3>
              <code className="small">{tags}</code>
              <p>{text}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="s-block split">
        <div className="reveal">
          <SectionHead n="01" label="Sizing" title="Pick for your server" text="On a CPU, a 7B model takes a minute or more per page and needs about 8 GB of memory with the browser. A 3B model fits 8 GB servers. With a GPU, everything is many times faster." />
        </div>
        <div className="reveal">
          <table className="data-table size-table">
            <thead>
              <tr>
                <th className="plain">Model</th>
                <th className="plain">Download</th>
                <th className="plain">Server memory</th>
              </tr>
            </thead>
            <tbody>
              {[
                ["qwen2.5:3b", "1.9 GB", "8 GB"],
                ["qwen2.5:7b", "4.7 GB", "12 GB"],
                ["llama3.1:8b", "4.9 GB", "12 GB"],
                ["qwen2.5:14b", "9.0 GB", "16–24 GB"],
              ].map((r) => (
                <tr key={r[0]} style={{ cursor: "default" }}>
                  <td className="first mono">{r[0]}</td>
                  <td>{r[1]}</td>
                  <td>{r[2]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <Cta />
    </>
  );
}

// ---------- Pricing ----------
export function Pricing() {
  useReveal([]);
  return (
    <>
      <PageHero label="Pricing" title={<>Free. <em>Really.</em></>} text="You run it, so there's nothing to pay per page. Credits still exist, so you can see usage and set limits for people and keys." />
      <section className="s-block">
        <div className="price-grid">
          <div className="price-card reveal">
            <span className="label">Self-hosted</span>
            <h3>$0</h3>
            <p className="muted">Everything included. Your server, your models, your data.</p>
            <ul className="checks">
              {["Unlimited projects and users", "The Sharkcrawl API and SDKs", "Whole-site crawls and scheduled scrapes", "Admin, keys, credits and limits"].map((x) => (
                <li key={x}>
                  <Icon name="check" size={15} /> {x}
                </li>
              ))}
            </ul>
            <Link to="/app/new" className="btn primary block">
              Start free
            </Link>
          </div>
          <div className="price-card accent reveal">
            <span className="label">What you need</span>
            <h3>A server</h3>
            <p>A machine with about 12 GB of memory runs the 7B model and the browser. A GPU makes it much faster.</p>
            <ul className="checks">
              {["Docker Compose: one command", "Ollama and Crawl4AI included", "Works on a home PC or a small VPS"].map((x) => (
                <li key={x}>
                  <Icon name="check" size={15} /> {x}
                </li>
              ))}
            </ul>
            <Link to="/app/guide" className="btn block">
              Read the guide
            </Link>
          </div>
        </div>
      </section>
      <section className="s-block">
        <SectionHead n="01" label="Credits" title="What a call costs" center />
        <div className="cost-strip reveal">
          {[
            ["1", "per page scraped or crawled"],
            ["+4", "when a model fills JSON"],
            ["1", "per site map"],
            ["5", "per address in extract"],
          ].map(([n, t]) => (
            <div key={t}>
              <b>{n}</b>
              <span>{t}</span>
            </div>
          ))}
        </div>
      </section>
      <Cta />
    </>
  );
}
