"""Sharkcrawl for Python: scrape, crawl, map and extract with your Sharkcrawl server.

Standard library only (Python 3.8+).

    from sharkcrawl import Sharkcrawl
    shark = Sharkcrawl(api_key="sc-...", base_url="https://scrape.example.com")
    page = shark.scrape("https://example.org", formats=["markdown", "json"])
"""

import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request

__version__ = "1.0.0"
__all__ = ["Sharkcrawl", "SharkcrawlError"]


class SharkcrawlError(Exception):
    def __init__(self, message, status=0, code=None, body=None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.body = body


def _formats(formats, schema, prompt):
    out = []
    for f in formats or ["markdown"]:
        if f == "json":
            obj = {"type": "json"}
            if schema:
                obj["schema"] = schema
            if prompt:
                obj["prompt"] = prompt
            out.append(obj)
        else:
            out.append(f)
    return out


def _scrape_body(options):
    options = dict(options)
    formats = options.pop("formats", None)
    schema = options.pop("schema", None)
    prompt = options.pop("prompt", None)
    options["formats"] = _formats(formats, schema, prompt)
    return options


class _Project:
    """The key's project: its table, sources and scheduled scrapes."""

    def __init__(self, client):
        self._c = client

    def get(self):
        return self._c.request("GET", "/v2/project")

    def rows(self, limit=None, offset=None, q=None, since=None):
        params = {k: v for k, v in {"limit": limit, "offset": offset, "q": q, "since": since}.items() if v not in (None, "")}
        query = "?" + urllib.parse.urlencode(params) if params else ""
        return self._c.request("GET", "/v2/project/rows" + query)

    def sources(self):
        return self._c.request("GET", "/v2/project/sources")

    def add_sources(self, sources, run=False):
        if not isinstance(sources, list):
            sources = [sources]
        sources = [{"url": s} if isinstance(s, str) else s for s in sources]
        return self._c.request("POST", "/v2/project/sources", {"sources": sources, "run": run})

    def scrape(self, source_id=None, refresh=False):
        body = {}
        if source_id:
            body["source_id"] = source_id
        if refresh:
            body["refresh"] = True
        return self._c.request("POST", "/v2/project/scrape", body)

    def runs(self):
        return self._c.request("GET", "/v2/project/runs")

    def stop_run(self, run_id):
        return self._c.request("POST", "/v2/project/runs/%s/stop" % run_id, {})

    def extract(self, url, save=False):
        return self._c.request("POST", "/v2/project/extract", {"url": url, "save": save})


class Sharkcrawl:
    """A client for a Sharkcrawl server.

    api_key defaults to SHARKCRAWL_API_KEY; base_url to SHARKCRAWL_URL or http://localhost:4100.
    timeout is per request, in seconds (default 30 minutes: a local model can take a while).
    """

    def __init__(self, api_key=None, base_url=None, timeout=1800):
        self.api_key = api_key or os.environ.get("SHARKCRAWL_API_KEY")
        if not self.api_key:
            raise SharkcrawlError('An API key is needed: Sharkcrawl(api_key="sc-...")', 401, "NO_KEY")
        self.base_url = (base_url or os.environ.get("SHARKCRAWL_URL") or "http://localhost:4100").rstrip("/")
        self.timeout = timeout
        self.project = _Project(self)

    def request(self, method, path, body=None):
        url = path if path.startswith(("http://", "https://")) else self.base_url + path
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(url, data=data, method=method)
        req.add_header("Authorization", "Bearer " + self.api_key)
        if data is not None:
            req.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as res:
                status, text = res.status, res.read().decode()
        except urllib.error.HTTPError as err:
            status, text = err.code, err.read().decode()
        except urllib.error.URLError as err:
            raise SharkcrawlError("Could not reach %s: %s" % (self.base_url, err.reason), 0, "NETWORK")
        try:
            out = json.loads(text) if text else {}
        except ValueError:
            out = {"error": text}
        if status >= 400 or out.get("success") is False:
            raise SharkcrawlError(out.get("error") or out.get("message") or "HTTP %d" % status, status, out.get("code"), out)
        return out

    # ---- one page ----
    def scrape(self, url, **options):
        """Reads one page now. formats: markdown, html, rawHtml, links, images, summary, json."""
        return self.request("POST", "/v2/scrape", dict(url=url, **_scrape_body(options)))["data"]

    # ---- whole sites ----
    def start_crawl(self, url, **options):
        scrape_options = options.pop("scrape_options", None)
        body = dict(url=url, **options)
        if scrape_options:
            body["scrapeOptions"] = _scrape_body(scrape_options)
        return self.request("POST", "/v2/crawl", body)

    def get_crawl(self, crawl_id, skip=None):
        return self.request("GET", "/v2/crawl/%s%s" % (crawl_id, "?skip=%d" % skip if skip else ""))

    def cancel_crawl(self, crawl_id):
        return self.request("DELETE", "/v2/crawl/%s" % crawl_id)

    def crawl_errors(self, crawl_id):
        return self.request("GET", "/v2/crawl/%s/errors" % crawl_id)

    def crawl(self, url, poll_interval=2, on_progress=None, **options):
        """Crawls a site and waits until it is done. Returns the status with every page in data."""
        job = self.start_crawl(url, **options)
        return self._wait("/v2/crawl/%s" % job["id"], poll_interval, on_progress)

    # ---- many pages ----
    def start_batch_scrape(self, urls, **options):
        return self.request("POST", "/v2/batch/scrape", dict(urls=urls, **_scrape_body(options)))

    def get_batch_scrape(self, job_id, skip=None):
        return self.request("GET", "/v2/batch/scrape/%s%s" % (job_id, "?skip=%d" % skip if skip else ""))

    def cancel_batch_scrape(self, job_id):
        return self.request("DELETE", "/v2/batch/scrape/%s" % job_id)

    def batch_scrape(self, urls, poll_interval=2, on_progress=None, **options):
        job = self.start_batch_scrape(urls, **options)
        return self._wait("/v2/batch/scrape/%s" % job["id"], poll_interval, on_progress)

    # ---- addresses ----
    def map(self, url, **options):
        """The addresses on a site, from its links and sitemap: [{"url", "title"?}]."""
        return self.request("POST", "/v2/map", dict(url=url, **options))["links"]

    # ---- structured data ----
    def start_extract(self, urls, **options):
        return self.request("POST", "/v2/extract", dict(urls=urls if isinstance(urls, list) else [urls], **options))

    def get_extract(self, job_id):
        return self.request("GET", "/v2/extract/%s" % job_id)

    def extract(self, urls, poll_interval=2, **options):
        """One JSON object from one or more addresses ("https://site.com/blog/*" reads a section)."""
        job = self.start_extract(urls, **options)
        while True:
            result = self.get_extract(job["id"])
            if result.get("status") != "processing":
                return result
            time.sleep(poll_interval)

    # ---- account ----
    def usage(self):
        """Credits and tokens used this month by this key, and what is left."""
        credits = self.request("GET", "/v2/team/credit-usage")["data"]
        tokens = self.request("GET", "/v2/team/token-usage")["data"]
        return dict(credits, usedTokens=tokens["usedTokens"], remainingTokens=tokens["remainingTokens"])

    def _wait(self, path, poll_interval, on_progress):
        while True:
            status = self.request("GET", path)
            if on_progress:
                on_progress(status)
            if status["status"] != "scraping":
                break
            time.sleep(poll_interval)
        data = list(status["data"])
        nxt = status.get("next")
        while nxt:
            page = self.request("GET", nxt)
            data.extend(page["data"])
            nxt = page.get("next")
        return dict(status, data=data, next=None)
