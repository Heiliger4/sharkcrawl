# Sharkcrawl

Describe the JSON you want, add the sites to take it from, and get one clean table. Items found on more than one site are merged, not repeated. People sign in with their own accounts, and other apps use it through **its own API and SDKs** (JavaScript and Python, in `sdk/`), with credits and tokens tracked per key, and free.

- **Crawl4AI** opens each page in a headless browser, scrolls to the bottom, and returns its text and links.
- **Ollama** reads the text and fills your fields. Admins download and choose models in the dashboard.
- **The server** (`src/`, Node 22.13+, no dependencies, one SQLite file) runs scrapes, accounts, the dashboard API and the public `/v1` and `/v2` API.
- **The web app** (`web/`, React built with [Farm](https://farmjs.dev)) is the public website (Home, Features, How it works, Developers, Models, Pricing, each its own page) and the dashboard, dark by default with a light mode.

The in-app **Guide** (`/app/guide`) walks through using it step by step.

## Run it

With Docker (everything on one machine):

```bash
cp .env.example .env          # set CRAWL4AI_API_TOKEN from: openssl rand -hex 32
docker compose up -d --build  # builds the web app, starts Ollama and Crawl4AI
```

Open http://localhost:4100 and press **Dashboard**. On the first visit you create the **admin** account. Then download a model on **Models** (the first start also pulls `OLLAMA_MODEL`).

Without Docker, with Ollama and Crawl4AI already running:

```bash
npm run build                 # builds web/ into web/dist
npm start                     # reads .env (CRAWL4AI_API_TOKEN and the rest) when it exists
```

Working on the web app: `npm run dev` (server with reload on :4100) and `npm run dev:web` (Farm dev server on :9000, forwarding `/api` and `/v1` to :4100). Tests: `npm test`.

## Accounts

- **The first account is the admin**, created on the first visit. Projects made before accounts existed belong to that admin.
- **Anyone can create an account** on the sign-in page while sign-ups are open. Each person sees and manages only their own projects, rows, sources and API keys; someone else's project answers "not found".
- **Admins** see everything: on **Admin**, every project with its owner and the API keys that belong to it, every user (with project and key counts, last sign-in), and one list of all keys. Admins can add users, make someone admin, disable or delete a user, revoke any key, and close sign-ups so only people they add can join. Only admins download, remove or change models.
- Passwords are scrypt hashes (at least 10 characters). A signed HTTP-only cookie keeps you signed in for 7 days. Changing a password or disabling a user signs them out everywhere. Sign-in and sign-up attempts are limited to 8 per address per 10 minutes.
- If `APP_PASSWORD` is set and no account exists yet, signing in as `admin` with it creates the admin account.

## The dashboard

| Page | What it is for |
|---|---|
| **Overview** | Rows, projects, running scrapes and API keys at a glance; recent activity. An admin sees every project with its owner. |
| **Project → Table** | Live scrape progress (percent, what it is reading, new and merged rows, time left), stat cards, and the table: search, sort, paging, row details, CSV export. |
| **Project → Sources** | One card per base site with its own progress, Scrape, Stop, Edit and Remove. **Add source** has its own page; each site keeps its own settings. |
| **Project → JSON model** | The project's JSON Schema, built in a tree editor (types, arrays, nested objects, required) or pasted as JSON. Top-level properties are the table columns; lists and objects show as tags. Checkpoints decide duplicates. |
| **Project → Settings & API** | The project's model, its API keys (shown once, revocable) with credits and tokens this month and optional limits, and SDK examples. |
| **Usage** | Credits and tokens per day, by key, by endpoint, and (admins) by user. |
| **Models** | Installed models and the default. Admins also download (with progress) and remove models, from a catalog of chat models by family with size variants; any name from ollama.com/library works. |
| **Admin** | Projects & keys (with credits and key limits), Users (with monthly credit limits), All keys, and Settings (who can sign up, default rate limit). Admins only. |
| **Account** | Your password, and sign out. |
| **Guide** / **API reference** | How to use it, and every API endpoint. |

**Scopes for a site.** *Complete scrape* (the default) follows every list, every next page and every branch, staying on the site. *Part of the site* stops a set number of links away. *This list only* reads one listing and its next pages. *Item pages* opens each item's own page. The page limit is a safety stop for each run.

**Duplicates.** Two rows are the same item when every checkpoint field matches, ignoring case, accents and punctuation. A match is merged: empty fields are filled in and the new page is added to its sources. Changing checkpoints re-checks all rows.

**Re-scrapes.** Pages that have not changed skip the model, but their links are still followed, so new items are found.

## API for other apps

Create a key in a project's **Settings & API** tab and send it as `Authorization: Bearer sc-…`. Keys are stored hashed and can be revoked at any time by their owner or an admin. A key belongs to one project: that project's model reads the pages, and its JSON model is used whenever JSON is asked for without a schema.

**SDKs.** `sdk/js` (JavaScript with types, no dependencies: Node 18+, Bun, Deno) and `sdk/python` (Python 3.8+, standard library only). Install them with `npm install ./sdk/js` and `pip install ./sdk/python`, or download them from any running server at `/sdk/sharkcrawl.mjs`, `/sdk/sharkcrawl.d.ts` and `/sdk/sharkcrawl.py`. Both read `SHARKCRAWL_API_KEY` and `SHARKCRAWL_URL` when not given.

```js
import Sharkcrawl from "sharkcrawl";
const shark = new Sharkcrawl({ apiKey: "sc-…", baseUrl: "https://your-server" });
const doc = await shark.scrape("https://example.org/item", { formats: ["markdown", "json"] });
const site = await shark.crawl("https://example.org", { limit: 100, onProgress: (s) => console.log(s.completed) });
const { rows } = await shark.project.rows({ limit: 20 });
```

| Method | Path | Does | Credits |
|---|---|---|---|
| POST | `/v2/scrape` | One page: `markdown`, `html`, `rawHtml`, `links`, `images`, `summary`, `json` (`schema?`, `prompt?`) | 1, +4 for json or summary |
| POST, GET, DELETE | `/v2/crawl`, `/v2/crawl/:id`, `/v2/crawl/:id/errors` | A site in the background, its status (paged with `?skip=`), cancel, failures | 1 per page, +4 with json |
| POST, GET, DELETE | `/v2/batch/scrape`, `/v2/batch/scrape/:id` | Many addresses in the background | 1 per page, +4 with json |
| POST | `/v2/map` | A site's addresses from links, sitemap.xml and robots.txt | 1 |
| POST, GET | `/v2/extract`, `/v2/extract/:id` | JSON from addresses (`/*` reads a section) | 5 per address |
| GET | `/v2/team/credit-usage`, `/v2/team/token-usage` | Remaining credits and tokens this month | 0 |

Screenshots are not available; unknown formats are skipped with a `warning`. Older `/v1/…` paths and keys starting with `fc-` or `fsk_` still work. Background jobs run one at a time and are kept 7 days.

**Project endpoints** (the key's project table):

| Method | Path | Does |
|---|---|---|
| GET | `/v2/project` | Name, model, JSON model, checkpoints, sources, row count |
| GET | `/v2/project/rows?limit=&offset=&q=&since=` | Rows, newest first; `since` = changed after an ISO time |
| GET, POST | `/v2/project/sources` | List sources; add `{ url, mode, depth, max_pages }` or `{ sources: [...] }`, with `run: true` to start |
| POST | `/v2/project/scrape` | Scrape every source, or `{ source_id }` |
| GET | `/v2/project/runs`, POST `/v2/project/runs/:id/stop` | Recent runs with progress; stop one |
| POST | `/v2/project/extract` | Read one page with the project's JSON model: `{ url, save? }` (5 credits) |

**Credits and limits.** Every call is counted per key and per user each calendar month (UTC), with the model's tokens. Nothing is limited unless set: an admin can give a user a monthly credit limit, a key can have its own credit limit and requests-per-minute limit, and Admin → Settings has a default rate limit for all keys.

The API allows browser requests (CORS), but keep keys on your servers. Errors look like `{ "success": false, "error": "…", "code": "…" }`: 400, 401 (missing, wrong or revoked key), 402 (insufficient credits), 404, 409, 429 (rate limit), 500.

## Sending rows to another app

A project can send its rows to another app after every scrape that adds or changes rows: Settings & API → **Send rows to an app** takes an address and a key (sent as `Authorization: Bearer …`; kept on the server and never shown again). **Send all rows now** sends everything, for the first time or after changing the address. The last result is shown on the card.

The body is `{ "source": "sharkcrawl", "project": "…", "rows": [ { "data": {...}, "sources": [url], "updated_at": "…" } ] }`, 100 rows per request. Finders takes it at `/api/ingest/scholarships` (Scrape Studio → Import → Connect Sharkcrawl gives the address and key). The table also has **Export JSON**, every row with its sources, which Finders' Import button reads.

## Hosting on a VPS

- **Memory:** about 8 GB in use with `qwen2.5:7b` (model about 5 GB, browser 1–2 GB). Take a 12 GB server, or use `qwen2.5:3b` on 8 GB.
- **Speed:** with no GPU, expect one to a few minutes per page. A complete scrape of a big site can take days; it keeps going with the browser closed. A GPU (uncomment the block in `compose.yaml`) makes it many times faster.
- **HTTPS:** keep `APP_PUBLISH=127.0.0.1:4100` and put Caddy in front (it sets `X-Forwarded-Proto`, so the session cookie is marked Secure):

  ```
  scrape.yourdomain.com {
    reverse_proxy 127.0.0.1:4100
  }
  ```

  Open only ports 22, 80 and 443. If the server is public, decide whether sign-ups should be open (Admin → Settings).
- **Data** lives in the `data` Docker volume (`/data/sharkcrawl.db`): accounts, projects, rows and keys. Back it up by copying that file.
- **Limits:** this Crawl4AI version refuses page scripts sent from outside, so "Load more" buttons are not clicked; lists that load on scroll and numbered or "Next" pages are followed.

## Dashboard API

The dashboard uses JSON routes under `/api` (signed-in users; each sees their own projects, admins see all): `tables`, `tables/:id/{rows,sites,run,runs,definition,keys,export.csv}`, `sites/:id`, `runs/:id/stop`, `rows/:id`, `keys/:id` (PATCH for limits), `usage`, `models`, `overview`, and `auth/{status,setup,signup,login,logout,password}`. Admin only: `models/pull`, `models/:name`, `settings`, `admin/{users,projects,keys,settings}` (PATCH `admin/users/:id` for a credit limit).
