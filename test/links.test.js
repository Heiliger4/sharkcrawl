import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DB_FILE = ":memory:";
const { followable, isPagination } = await import("../src/runner.js");

const page = (href, text = "") => ({ href, text });

test("next pages belong to the same list, not to a tag's or another path's list", () => {
  const root = "https://quotes.toscrape.com/";
  assert.equal(isPagination(page("https://quotes.toscrape.com/page/2/"), root), true);
  assert.equal(isPagination(page("https://quotes.toscrape.com/page/3/"), "https://quotes.toscrape.com/page/2/"), true);
  assert.equal(isPagination(page("https://quotes.toscrape.com/page/2/", "Next →"), root), true);
  assert.equal(isPagination(page("https://quotes.toscrape.com/tag/change/page/1/"), root), false);
  assert.equal(isPagination(page("https://site.com/scholarships/page/2/"), "https://site.com/scholarships/"), true);
  assert.equal(isPagination(page("https://site.com/jobs?page=2"), "https://site.com/jobs"), true);
  assert.equal(isPagination(page("https://site.com/other?page=2"), "https://site.com/jobs"), false);
  assert.equal(isPagination(page("https://other.com/page/2/"), root), false);
});

test("item links skip menus, accounts and other sites", () => {
  const links = [
    page("https://quotes.toscrape.com/login"),
    page("https://quotes.toscrape.com/tag/love/"),
    page("https://quotes.toscrape.com/author/Albert-Einstein"),
    page("https://www.goodreads.com/quotes"),
    page("https://quotes.toscrape.com/page/2/"),
  ];
  // quotes.toscrape.com: no item has a page of its own, which is what makes "Item pages" fall back to the list.
  assert.deepEqual(
    followable(links, "https://quotes.toscrape.com/", { itemsOnly: true }).map((l) => l.href),
    [],
  );
  assert.deepEqual(
    followable([page("https://site.com/scholarships/daad-epos/"), page("https://site.com/category/europe/")], "https://site.com/", { itemsOnly: true }).map((l) => l.href),
    ["https://site.com/scholarships/daad-epos/"],
  );
});

test("numbered pages like page-2.html keep going past page 2", () => {
  const from = "https://books.toscrape.com/catalogue/page-2.html";
  assert.equal(isPagination({ href: "https://books.toscrape.com/catalogue/page-3.html", text: "next" }, from), true);
  assert.equal(isPagination({ href: "https://books.toscrape.com/catalogue/page-1.html", text: "previous" }, from), false);
  assert.equal(isPagination({ href: "https://books.toscrape.com/catalogue/a-light-in-the-attic_1000/index.html", text: "A Light in the Attic" }, from), false);
  assert.equal(isPagination({ href: "https://example.org/list/3", text: "Next page »" }, "https://example.org/list/2"), true);
  assert.equal(isPagination({ href: "https://example.org/blog/older", text: "Older posts →" }, "https://example.org/blog"), true);
});
