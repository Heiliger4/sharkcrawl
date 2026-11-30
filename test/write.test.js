import { test } from "node:test";
import assert from "node:assert/strict";

process.env.DB_FILE = ":memory:";
const { describeSchema, normalizeSchema, writtenFields } = await import("../src/schema.js");

test("text fields can be written by the model; other types cannot", () => {
  const schema = normalizeSchema({
    type: "object",
    properties: {
      title: { type: "string" },
      article: { type: "string", "x-write": true, description: "A full article. ".repeat(60) },
      amount: { type: "number", "x-write": true },
    },
  });
  assert.equal(schema.properties.article["x-write"], true);
  assert.equal(schema.properties.amount["x-write"], undefined);
  // Written fields may carry longer instructions than copied ones.
  assert.ok(schema.properties.article.description.length > 500);
  assert.deepEqual(writtenFields(schema), ["article"]);
  assert.match(describeSchema(schema), /- "article" \(string, WRITE\): A full article/);
  assert.match(describeSchema(schema), /- "amount" \(number\)/);
});
