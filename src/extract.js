import http from "node:http";
import https from "node:https";
import { requestSignal } from "./cancel.js";
import { OLLAMA, defaultModel, sameModel } from "./models.js";
import { describeSchema, writtenFields } from "./schema.js";

// Ollama: reads page text and fills the fields you defined. Uses structured output
// (a JSON schema), so the answer always has exactly your fields. Each project can use its
// own model; without one, the app's default model is used.
const TIMEOUT = Number(process.env.OLLAMA_TIMEOUT_MS) || 600_000;
const CHUNK = Number(process.env.CHUNK_CHARS) || 6000;

export async function ollamaUp(model = defaultModel()) {
  try {
    const res = await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return { ok: false, detail: `answered ${res.status}` };
    const { models = [] } = await res.json();
    const has = models.some((m) => sameModel(m.name, model));
    return has ? { ok: true } : { ok: false, detail: `model ${model} is not downloaded` };
  } catch {
    return { ok: false, detail: `no answer at ${OLLAMA}` };
  }
}

// opts: { model, signal, onTokens } — signal defaults to the running scrape's (so Stop
// cancels it); onTokens gets the tokens the model read and wrote, for usage counts.
//
// Small models sometimes fall into a loop, writing the same item again and again until they
// hit num_predict; the JSON is then cut off. A loop is spotted while it streams and ended
// early, and a cut-off answer keeps the items that were complete (see salvage()).
async function ask(system, prompt, schema, numPredict = 2048, opts = {}) {
  const body = {
    model: opts.model || defaultModel(),
    // Streamed, so Ollama's text arrives as it is written.
    stream: true,
    format: schema,
    messages: [
      { role: "system", content: system },
      { role: "user", content: prompt },
    ],
    options: { temperature: 0, num_ctx: 8192, num_predict: numPredict },
  };
  let text = "";
  let checked = 0;
  const outer = opts.signal ?? requestSignal(opts.timeout ?? TIMEOUT);
  const looping = new AbortController();
  const signal = AbortSignal.any([outer, looping.signal]);
  try {
    await streamLines(`${OLLAMA}/api/chat`, body, signal, (msg) => {
      if (msg.error) throw new Error(`Ollama: ${msg.error}`);
      text += msg.message?.content ?? "";
      if (msg.done) opts.onTokens?.((msg.prompt_eval_count ?? 0) + (msg.eval_count ?? 0));
      if (text.length - checked >= 400) {
        checked = text.length;
        if (repeating(text)) looping.abort(new Error("The model repeated itself"));
      }
    });
  } catch (err) {
    if (!looping.signal.aborted || outer.aborted) throw err;
  }
  return parseAnswer(text);
}

// The model is writing the same thing over and over: the last 160 characters already
// appear three times before.
export function repeating(text) {
  if (text.length < 1200) return false;
  const tail = text.slice(-160);
  let count = 0;
  for (let at = text.indexOf(tail); at >= 0 && at < text.length - 160; at = text.indexOf(tail, at + 1)) if (++count >= 3) return true;
  return false;
}

export function parseAnswer(text) {
  try {
    return JSON.parse(text || "{}");
  } catch {
    return salvage(text);
  }
}

// From cut-off JSON like {"items":[{...},{...},{"na  keeps {"items":[{...},{...}]}; for a
// single cut-off object, gives {}. Repeated identical items (a loop) are kept once.
export function salvage(text) {
  const start = text.indexOf("[");
  if (start < 0 || !/^\s*\{\s*"[^"]+"\s*:\s*\[/.test(text)) return {};
  const key = text.slice(text.indexOf('"') + 1, text.indexOf('"', text.indexOf('"') + 1));
  const items = [];
  const seen = new Set();
  let depth = 0;
  let from = -1;
  let inString = false;
  for (let i = start + 1; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === "{") {
      if (depth++ === 0) from = i;
    } else if (c === "}") {
      if (--depth === 0 && from >= 0) {
        const raw = text.slice(from, i + 1);
        try {
          if (!seen.has(raw)) items.push(JSON.parse(raw));
          seen.add(raw);
        } catch {
          // a broken item: skip it
        }
        from = -1;
      }
    } else if (c === "]" && depth === 0) break;
  }
  return { [key]: items };
}

// POSTs JSON and calls onLine for each JSON line of the reply. Uses node:http rather than
// fetch: fetch gives up when a reply's headers take over 5 minutes, and on a CPU Ollama can
// spend longer than that reading a long page before it answers.
function streamLines(url, body, signal, onLine) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const client = target.protocol === "https:" ? https : http;
    const payload = JSON.stringify(body);
    const req = client.request(
      target,
      { method: "POST", headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) }, signal },
      (res) => {
        let buffer = "";
        res.setEncoding("utf8");
        if (res.statusCode >= 400) {
          res.on("data", (c) => (buffer += c));
          res.on("end", () => reject(new Error(`Ollama answered ${res.statusCode}: ${buffer.slice(0, 200)}`)));
          return;
        }
        res.on("data", (chunk) => {
          buffer += chunk;
          let nl;
          try {
            while ((nl = buffer.indexOf("\n")) >= 0) {
              const line = buffer.slice(0, nl).trim();
              buffer = buffer.slice(nl + 1);
              if (line) onLine(JSON.parse(line));
            }
          } catch (err) {
            req.destroy(err);
          }
        });
        res.on("end", () => {
          try {
            if (buffer.trim()) onLine(JSON.parse(buffer.trim()));
            resolve();
          } catch (err) {
            reject(err);
          }
        });
        res.on("error", reject);
      },
    );
    req.on("error", (err) => reject(signal?.aborted ? signal.reason ?? err : err));
    req.end(payload);
  });
}

const SYSTEM = "You extract data from web page text. Copy values as the page states them. Use an empty string when the page does not state a value. Never invent values.";

// Fields marked WRITE are composed by the model, not copied. They get room to write: about
// 1,200 more tokens each (a long article is 800–1,000), within the 8,192-token context, and
// time to write them: 10 more minutes each, since a CPU writes only a few tokens a second.
export const WRITE_MINUTES = 10;
function writing(schema, base) {
  const written = writtenFields(schema);
  if (!written.length) return { note: "", tokens: base, timeout: TIMEOUT };
  return {
    note: `\n\nFields marked WRITE are not copied from the page: write them yourself in clear, natural English, following each field's instructions. Use only facts the page states; never invent names, amounts, dates or requirements. Leave a written field empty only when the page has nothing to say about it.`,
    tokens: Math.min(6144, base + 1200 * written.length),
    timeout: TIMEOUT + WRITE_MINUTES * 60_000 * written.length,
  };
}

function fieldList(fields) {
  return fields.map((f) => `- "${f.name}"${f.hint ? `: ${f.hint}` : ""}`).join("\n");
}

function objectSchema(fields) {
  return {
    type: "object",
    properties: Object.fromEntries(fields.map((f) => [f.name, { type: "string" }])),
    required: fields.map((f) => f.name),
  };
}

// Images and link targets are noise for the model: a page of tags or menus can be more
// addresses than text, which makes reading slow and pulls wrong values into fields. Link
// addresses are kept only when the fields ask for them (keepUrls), and then only short ones.
export function cleanMarkdown(md, { keepUrls = false } = {}) {
  return md
    .replace(/!\[[^\]]*]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)]\(([^)\s]+)[^)]*\)/g, (_, text, url) => (!keepUrls || url.length > 120 ? text : `${text} (${url})`))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Whether the wanted fields include addresses: a link, URL, website, image or source.
const URL_WORDS = /\b(url|uri|link|links|href|website|web site|site|homepage|image|images|img|photo|picture|logo|source)\b|_url\b|url$/i;
export function wantsUrls(text) {
  return URL_WORDS.test(String(text || "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]/g, " ")) || /format"?:\s*"?ur[il]/i.test(String(text || ""));
}

export function chunks(text, size = CHUNK) {
  const out = [];
  let current = "";
  for (const line of text.split("\n")) {
    if (current.length + line.length > size && current) {
      out.push(current);
      current = "";
    }
    current += `${line.slice(0, size)}\n`;
  }
  if (current.trim()) out.push(current);
  return out;
}

// A page that lists many items: every item on it becomes a record. Long pages are read
// in parts; onPart(index, count) runs before each part and stops the page when it returns false,
// and onRecords gets each part's records as soon as they are read.
// `schema` (the project's JSON Schema for one item) replaces the plain field list when given.
export async function extractMany(fields, markdown, { onPart = () => true, onRecords = () => {}, model, signal, schema: itemSchema, onTokens } = {}) {
  const schema = { type: "object", properties: { items: { type: "array", items: itemSchema ?? objectSchema(fields) } }, required: ["items"] };
  const wanted = itemSchema ? describeSchema(itemSchema) : fieldList(fields);
  const parts = chunks(cleanMarkdown(markdown, { keepUrls: wantsUrls(wanted) }));
  const write = writing(itemSchema, 4096);
  for (let i = 0; i < parts.length; i++) {
    if (onPart(i, parts.length) === false) return false;
    const part = parts[i];
    const answer = await ask(
      SYSTEM,
      `Find every separate item listed in this page text and give these fields for each:\n${wanted}\n\nSkip menus, ads, footers and anything that is not one of the listed items. If there are no items, return an empty list.${write.note}\n\nPage text:\n${part}`,
      schema,
      write.tokens,
      { model, signal, onTokens, timeout: write.timeout },
    );
    onRecords(Array.isArray(answer.items) ? answer.items : []);
  }
  return true;
}

// A page about one item: it becomes one record.
export async function extractOne(fields, markdown, { model, signal, schema, onTokens } = {}) {
  const wanted = schema ? describeSchema(schema) : fieldList(fields);
  const text = cleanMarkdown(markdown, { keepUrls: wantsUrls(wanted) }).slice(0, CHUNK * 2);
  const write = writing(schema, 1024);
  return ask(SYSTEM, `This page describes one item. Give these fields:\n${wanted}${write.note}\n\nPage text:\n${text}`, schema ?? objectSchema(fields), write.tokens, { model, signal, onTokens, timeout: write.timeout });
}

// The API's "json" format: one JSON object for the whole page, shaped by `schema` (or, with
// only a prompt, whatever the prompt asks for).
export async function extractJson(markdown, { schema, prompt, systemPrompt, model, signal, onTokens } = {}) {
  // With only a prompt it is unknown what is wanted, so addresses stay in.
  const keepUrls = schema ? wantsUrls(`${prompt ?? ""}\n${describeSchema(schema) || JSON.stringify(schema)}`) : true;
  const text = cleanMarkdown(markdown, { keepUrls }).slice(0, CHUNK * 2);
  const parts = [];
  if (prompt) parts.push(prompt);
  if (schema) parts.push(`Return JSON matching this structure:\n${describeSchema(schema) || JSON.stringify(schema)}${writing(schema, 0).note}`);
  if (!parts.length) parts.push("Extract the main facts of this page as JSON.");
  const write = writing(schema, 2048);
  return ask(systemPrompt || SYSTEM, `${parts.join("\n\n")}\n\nPage text:\n${text}`, schema ?? "json", write.tokens, { model, signal, onTokens, timeout: write.timeout });
}

// From all links on a listing page, the ones that open a single item.
export async function pickItemLinks(fields, tableName, links, { model } = {}) {
  const picked = new Set();
  for (let start = 0; start < links.length; start += 120) {
    const batch = links.slice(start, start + 120);
    const lines = batch.map((link, i) => `${i + 1}. ${link.text || "(no text)"} -> ${link.href}`).join("\n");
    const answer = await ask(
      "You sort the links of a listing page. Return JSON only.",
      `A table named "${tableName}" collects items with these fields:\n${fieldList(fields)}\n\nWhich of these links open the page of ONE such item? Leave out menus, categories, tags, pagination, authors, social media, login and ads.\n\n${lines}\n\nAnswer with the numbers of the item links.`,
      { type: "object", properties: { numbers: { type: "array", items: { type: "integer" } } }, required: ["numbers"] },
      1024,
      { model },
    );
    for (const n of Array.isArray(answer.numbers) ? answer.numbers : []) {
      const link = batch[n - 1];
      if (link) picked.add(link.href);
    }
  }
  return [...picked];
}
