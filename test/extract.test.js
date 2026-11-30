import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanMarkdown, parseAnswer, repeating, salvage, wantsUrls } from "../src/extract.js";

test("a cut-off list keeps its complete items, once each", () => {
  const text = '{"items":[{"quote":"A \\"b\\" }","author":"X"},{"quote":"C","author":"Y"},{"quote":"C","author":"Y"},{"quote":"D","au';
  assert.deepEqual(salvage(text), { items: [{ quote: 'A "b" }', author: "X" }, { quote: "C", author: "Y" }] });
  assert.deepEqual(parseAnswer('{"items":[]}'), { items: [] });
  assert.deepEqual(parseAnswer('{"name":"cut'), {});
  assert.deepEqual(parseAnswer(""), {});
});

test("a model writing the same thing over and over is noticed", () => {
  const item = '{"quote":"The same line again and again, word for word","author":"Somebody"},';
  assert.equal(repeating(`{"items":[${item.repeat(20)}`), true);
  const varied = Array.from({ length: 40 }, (_, i) => `{"quote":"Line number ${i} is different","author":"Author ${i}"},`).join("");
  assert.equal(repeating(`{"items":[${varied}`), false);
});

test("link addresses are dropped unless a field asks for them", () => {
  const md = "Tags: [humor](https://quotes.toscrape.com/tag/humor/page/1/) ![x](a.png)\n\n\n\nEnd";
  assert.equal(cleanMarkdown(md), "Tags: humor \n\nEnd".replace(" \n", "\n"));
  assert.match(cleanMarkdown(md, { keepUrls: true }), /humor \(https:\/\/quotes\.toscrape\.com\/tag\/humor\/page\/1\/\)/);
  assert.equal(wantsUrls('- "quote" (string)\n- "author" (string)'), false);
  for (const f of ['- "product_url" (string)', '- "imageUrl" (string)', '- "link" (string)', '- "website" (string)', '- "x" (string): the photo']) assert.equal(wantsUrls(f), true, f);
});
