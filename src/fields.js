// Field definitions. Accepted shapes:
//   [{ "name": "Title", "hint": "...", "checkpoint": true }, ...]
//   { "Title": "hint", "Deadline": { "hint": "...", "checkpoint": false } }
//   ["Title", "Deadline"]
function badRequest(message) {
  return Object.assign(new Error(message), { status: 400 });
}

// Fields come as a list [{ name, hint, checkpoint }] or as an object { "Name": "hint" } or
// { "Name": { hint, checkpoint } }. A plain list of names works too: ["Title", "Deadline"].
export function readFields(input) {
  let list = input;
  if (list && typeof list === "object" && !Array.isArray(list)) {
    list = Object.entries(list).map(([name, value]) =>
      value && typeof value === "object" ? { name, ...value } : { name, hint: typeof value === "string" ? value : "" },
    );
  }
  if (!Array.isArray(list) || list.length === 0) throw badRequest("Add at least one field");
  const fields = [];
  const checkpoints = [];
  for (const item of list) {
    const entry = typeof item === "string" ? { name: item } : item;
    const name = String(entry?.name ?? "").trim().slice(0, 60);
    if (!name) continue;
    if (fields.some((f) => f.name.toLowerCase() === name.toLowerCase())) throw badRequest(`The field "${name}" is listed twice`);
    fields.push({ name, hint: String(entry?.hint ?? entry?.description ?? "").trim().slice(0, 300) });
    if (entry?.checkpoint === true || entry?.key === true) checkpoints.push(name);
  }
  if (!fields.length) throw badRequest("Add at least one field");
  if (fields.length > 30) throw badRequest("Up to 30 fields");
  return { fields, checkpoints };
}

