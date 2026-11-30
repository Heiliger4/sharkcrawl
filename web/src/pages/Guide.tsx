import { ReactNode } from "react";
import { Link } from "../lib/router";

const STEPS: { id: string; title: string; body: ReactNode }[] = [
  {
    id: "start",
    title: "Start the app",
    body: (
      <>
        <p>Sharkcrawl runs three parts on one machine: this app, Ollama (reads pages) and Crawl4AI (opens pages). With Docker:</p>
        <pre className="code">{`cp .env.example .env     # set CRAWL4AI_API_TOKEN (openssl rand -hex 32)
docker compose up -d --build`}</pre>
        <p>
          Open the app and create the admin account on the first visit. The dots at the bottom of the sidebar show whether Crawl4AI and Ollama are reachable; both should be green.
        </p>
      </>
    ),
  },
  {
    id: "model",
    title: "Download a model",
    body: (
      <>
        <p>
          Open <Link to="/app/models">Models</Link> and download one. <code>qwen2.5:7b</code> is the default and a good start (about 4.7 GB). On a server with 8 GB of memory, use <code>qwen2.5:3b</code>.
        </p>
        <p>The model you mark as default is used by every project that hasn't picked its own.</p>
      </>
    ),
  },
  {
    id: "project",
    title: "Create a project",
    body: (
      <>
        <p>
          A project is one table. Press <Link to="/app/new">New project</Link>, name it, and list the fields you want as columns, such as Title, Deadline, Country, Amount. A short note per field ("the last day to apply") helps the model.
        </p>
        <p>
          Tick <b>Checkpoint</b> on the fields that identify an item, usually Title. Two rows are the same item when every checkpoint matches (ignoring case, accents and punctuation), and they are merged instead of repeated.
        </p>
        <p>Prefer JSON? Switch to the JSON tab and paste the whole project: name, fields, model and sources.</p>
      </>
    ),
  },
  {
    id: "sources",
    title: "Add base sites",
    body: (
      <>
        <p>Add each site with its own settings, then press Add site. Choose how much to scrape:</p>
        <dl className="detail">
          <dt>Complete scrape</dt>
          <dd>Every page and branch of the site: lists, their next pages, sections and sub-pages. Stays on the site. Best for full coverage.</dd>
          <dt>Part of the site</dt>
          <dd>Only a set number of links away from the start address.</dd>
          <dt>This list only</dt>
          <dd>One listing page and its next pages. Fastest.</dd>
          <dt>Item pages</dt>
          <dd>Opens each item's own page from a list. Most detail per item. When the items have no pages of their own (like quotes listed in full), it reads the list pages instead.</dd>
        </dl>
        <p>
          The page limit is a safety stop for each run. <b>Only addresses containing</b> keeps a crawl inside part of a site, such as <code>/scholarships/</code>.
        </p>
      </>
    ),
  },
  {
    id: "scrape",
    title: "Scrape and watch",
    body: (
      <>
        <p>
          Press <b>Add and scrape</b>, or <b>Scrape all</b> on a project. The Table tab shows live progress: percent, what it is reading now, new and merged rows, and an estimate of the time left. You can close the page; scraping continues on the server.
        </p>
        <p>Without a GPU the model takes a minute or more per page, so a large site can run for hours. Stop any run at any time.</p>
      </>
    ),
  },
  {
    id: "table",
    title: "Use the table",
    body: (
      <>
        <p>Search across every column, sort by clicking a column name, click a row to see all its fields and where it was found, and press Export CSV to download everything.</p>
        <p>Scrape again later: pages that haven't changed skip the model, so re-runs mostly read what is new.</p>
      </>
    ),
  },
  {
    id: "api",
    title: "Connect other apps",
    body: (
      <>
        <p>
          In a project's <b>Settings & API</b> tab, create an API key. Give it to the other app; it works only on that project. Manage every key from <Link to="/app/admin">Admin</Link>, and see all calls in the <Link to="/app/docs">API reference</Link>.
        </p>
        <pre className="code">{`curl ${location.origin}/v2/project/rows?limit=20 -H "Authorization: Bearer sc-…"`}</pre>
      </>
    ),
  },
  {
    id: "tips",
    title: "Tips",
    body: (
      <dl className="detail">
        <dt>Rows are missing fields</dt>
        <dd>Add a clearer note to the field, or use Item pages so the model reads each item's full page.</dd>
        <dt>Duplicates slip through</dt>
        <dd>Check the checkpoints: Title alone may differ between sites. Changing checkpoints re-checks all rows.</dd>
        <dt>Too slow</dt>
        <dd>Use a smaller model, lower the page limit, add an address filter, or run on a machine with a GPU.</dd>
        <dt>A service is red</dt>
        <dd>Start Ollama and Crawl4AI (docker compose up -d), then reload.</dd>
      </dl>
    ),
  },
];

export function Guide() {
  return (
    <>
      <div className="page-head">
        <div>
          <span className="label">Guide</span>
          <h1 style={{ marginTop: 8 }}>How to use Sharkcrawl</h1>
          <p className="sub">From an empty server to a table other apps can use, in eight steps.</p>
        </div>
      </div>
      <div className="guide">
        <nav className="guide-toc" aria-label="Steps">
          {STEPS.map((s, i) => (
            <a key={s.id} href={`#${s.id}`} onClick={(e) => (e.preventDefault(), document.getElementById(s.id)?.scrollIntoView({ behavior: "smooth", block: "start" }))}>
              <span className="mono">{String(i + 1).padStart(2, "0")}</span> {s.title}
            </a>
          ))}
        </nav>
        <div className="stack">
          {STEPS.map((s, i) => (
            <section key={s.id} id={s.id} className="card guide-step">
              <span className="label">
                <span className="n">{String(i + 1).padStart(2, "0")}</span>
                Step
              </span>
              <h2>{s.title}</h2>
              <div className="guide-body">{s.body}</div>
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
