// A project's JSON model: a JSON Schema for one item, as the API's `schema`. Its
// top-level properties are the table's columns; nested objects and arrays are kept whole.
//
// A text property with "x-write": true is written by the model rather than copied from the
// page (a description, a summary, a full article), following its description, from the facts
// on the page only.
const TYPES = new Set(["string", "number", "integer", "boolean", "array", "object", "null"]);
const MAX_DEPTH = 6;
const MAX_PROPS = 60;

const bad = (message) => Object.assign(new Error(message), { status: 400 });

// Checks a schema and returns a clean copy holding only what models understand.
export function normalizeSchema(input, path = "schema", depth = 0) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw bad(`${path} must be a JSON Schema object`);
  if (depth > MAX_DEPTH) throw bad(`${path} is nested too deeply (at most ${MAX_DEPTH} levels)`);
  const out = {};
  let type = input.type;
  if (type === undefined) type = input.properties ? "object" : input.items ? "array" : "string";
  const types = Array.isArray(type) ? type : [type];
  if (!types.length || types.some((t) => !TYPES.has(t))) throw bad(`${path}.type must be one of ${[...TYPES].join(", ")}`);
  out.type = Array.isArray(type) ? types : type;
  // Written fields carry instructions (length, sections, format), so they may say more.
  const write = input["x-write"] === true && types.includes("string");
  if (write) out["x-write"] = true;
  if (typeof input.description === "string" && input.description.trim()) out.description = input.description.trim().slice(0, write ? 1500 : 500);
  if (typeof input.title === "string" && input.title.trim()) out.title = input.title.trim().slice(0, 120);
  if (Array.isArray(input.enum)) out.enum = input.enum.slice(0, 100).filter((v) => ["string", "number", "boolean"].includes(typeof v));
  if (typeof input.format === "string") out.format = input.format.slice(0, 40);
  if (types.includes("object")) {
    const props = input.properties ?? {};
    if (typeof props !== "object" || Array.isArray(props)) throw bad(`${path}.properties must be an object`);
    const names = Object.keys(props);
    if (names.length > MAX_PROPS) throw bad(`${path} has more than ${MAX_PROPS} properties`);
    out.properties = {};
    for (const name of names) {
      const key = name.trim().slice(0, 60);
      if (!key) throw bad(`${path} has a property with an empty name`);
      out.properties[key] = normalizeSchema(props[name], `${path}.${key}`, depth + 1);
    }
    if (Array.isArray(input.required)) out.required = input.required.filter((r) => typeof r === "string" && r in out.properties);
  }
  if (types.includes("array")) out.items = input.items ? normalizeSchema(input.items, `${path}[]`, depth + 1) : { type: "string" };
  return out;
}

// The root of a project schema must be an object with at least one property.
export function readProjectSchema(input) {
  const raw = typeof input === "string" ? parseJson(input) : input;
  const schema = normalizeSchema(raw);
  if (schema.type !== "object" || !Object.keys(schema.properties ?? {}).length) throw bad("The schema must be an object with at least one property");
  return schema;
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch (err) {
    throw bad(`The schema is not valid JSON: ${err.message}`);
  }
}

// Old projects only have a list of text fields: turn it into a schema.
export function schemaFromFields(fields) {
  return {
    type: "object",
    properties: Object.fromEntries(fields.map((f) => [f.name, { type: "string", ...(f.hint ? { description: f.hint } : {}) }])),
    required: fields.map((f) => f.name),
  };
}

// The table's columns: the schema's top-level properties.
export function fieldsFromSchema(schema) {
  return Object.entries(schema.properties ?? {}).map(([name, s]) => ({ name, hint: s.description ?? "", type: Array.isArray(s.type) ? s.type.join("|") : s.type }));
}

// The schema to give the model for a project.
export const projectSchema = (table) => table.schema ?? schemaFromFields(table.fields);

// Describes a schema in words for the prompt (models follow descriptions better that way).
export function describeSchema(schema, indent = "") {
  return Object.entries(schema.properties ?? {})
    .map(([name, s]) => {
      const type = Array.isArray(s.type) ? s.type.join(" or ") : s.type;
      const kind = s["x-write"] ? `${type}, WRITE` : `${type}${s.type === "array" && s.items?.type ? ` of ${s.items.type}` : ""}`;
      const line = `${indent}- "${name}" (${kind})${s.description ? `: ${s.description}` : ""}`;
      const nested = s.type === "object" ? describeSchema(s, `${indent}  `) : s.type === "array" && s.items?.type === "object" ? describeSchema(s.items, `${indent}  `) : "";
      return nested ? `${line}\n${nested}` : line;
    })
    .join("\n");
}

// The top-level properties the model writes ("x-write": true).
export function writtenFields(schema) {
  return Object.entries(schema?.properties ?? {})
    .filter(([, s]) => s["x-write"] === true)
    .map(([name]) => name);
}
