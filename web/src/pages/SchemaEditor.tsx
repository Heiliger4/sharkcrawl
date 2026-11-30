// The project's JSON model: a JSON Schema for one item, built visually or written as JSON.
// Top-level properties are the table's columns; checkpoints (top-level, simple types) decide duplicates.
import { useState } from "react";
import { Icon } from "../ui/icons";
import { Seg } from "./parts";

export type JsonSchema = {
  type: string | string[];
  description?: string;
  properties?: Record<string, JsonSchema>;
  items?: JsonSchema;
  required?: string[];
  enum?: (string | number | boolean)[];
  // Written by the model (a description, an article) rather than copied from the page.
  "x-write"?: boolean;
};

type Kind = "string" | "number" | "integer" | "boolean" | "object" | "array";
export type Prop = { key: number; orig: string; name: string; kind: Kind; itemKind: Kind; description: string; required: boolean; checkpoint: boolean; write: boolean; children: Prop[] };

let seq = 0;
const newProp = (name = "", kind: Kind = "string"): Prop => ({ key: ++seq, orig: "", name, kind, itemKind: "string", description: "", required: false, checkpoint: false, write: false, children: [] });
const KINDS: Kind[] = ["string", "number", "integer", "boolean", "object", "array"];

export function propsFromSchema(schema: JsonSchema | null | undefined, checkpoints: string[] = [], top = true): Prop[] {
  if (!schema?.properties) return [];
  const required = new Set(schema.required ?? []);
  return Object.entries(schema.properties).map(([name, s]) => {
    const kind = (Array.isArray(s.type) ? s.type.find((t) => t !== "null") ?? "string" : s.type) as Kind;
    const itemKind = (s.items ? (Array.isArray(s.items.type) ? s.items.type[0] : s.items.type) : "string") as Kind;
    return {
      key: ++seq,
      orig: top ? name : "",
      name,
      kind: KINDS.includes(kind) ? kind : "string",
      itemKind: KINDS.includes(itemKind) ? itemKind : "string",
      description: s.description ?? "",
      required: required.has(name),
      checkpoint: top && checkpoints.includes(name),
      write: s["x-write"] === true && kind === "string",
      children: kind === "object" ? propsFromSchema(s, [], false) : kind === "array" && itemKind === "object" ? propsFromSchema(s.items, [], false) : [],
    };
  });
}

export function schemaFromProps(props: Prop[]): JsonSchema {
  const named = props.filter((p) => p.name.trim());
  const out: JsonSchema = { type: "object", properties: {} };
  for (const p of named) {
    const s: JsonSchema = { type: p.kind };
    if (p.description.trim()) s.description = p.description.trim();
    if (p.write && p.kind === "string") s["x-write"] = true;
    if (p.kind === "object") Object.assign(s, schemaFromProps(p.children), { description: s.description });
    if (p.kind === "array") s.items = p.itemKind === "object" ? schemaFromProps(p.children) : { type: p.itemKind };
    if (!s.description) delete s.description;
    out.properties![p.name.trim()] = s;
  }
  const required = named.filter((p) => p.required || p.checkpoint).map((p) => p.name.trim());
  if (required.length) out.required = required;
  return out;
}

export const checkpointsOf = (props: Prop[]) => props.filter((p) => p.checkpoint && p.name.trim()).map((p) => p.name.trim());
export const renamesOf = (props: Prop[]) => Object.fromEntries(props.filter((p) => p.orig && p.name.trim() && p.orig !== p.name.trim()).map((p) => [p.orig, p.name.trim()]));
export const starterProps = () => [Object.assign(newProp("title"), { description: "the item's name", required: true, checkpoint: true }), newProp("url"), newProp("description")];

export function SchemaEditor({ props, setProps }: { props: Prop[]; setProps: (p: Prop[]) => void }) {
  const [tab, setTab] = useState<"visual" | "json">("visual");
  const [json, setJson] = useState("");
  const [error, setError] = useState("");
  const switchTab = (next: "visual" | "json") => {
    setError("");
    if (next === tab) return;
    if (next === "json") setJson(JSON.stringify(schemaFromProps(props), null, 2));
    else {
      try {
        const parsed = JSON.parse(json);
        const keep = checkpointsOf(props);
        const fresh = propsFromSchema(parsed, keep);
        // Keep original names, so renames made before are still known.
        for (const p of fresh) p.orig = props.find((o) => o.name === p.name)?.orig ?? "";
        setProps(fresh);
      } catch (e) {
        return setError(`The JSON is not valid: ${(e as Error).message}`);
      }
    }
    setTab(next);
  };
  return (
    <div className="form-grid">
      <div className="card-head" style={{ margin: 0 }}>
        <div>
          <span className="label">JSON model</span>
          <p className="small muted" style={{ marginTop: 4 }}>
            The shape of one item, as JSON Schema. Top-level properties become table columns.
          </p>
        </div>
        <Seg
          value={tab}
          onChange={(v) => switchTab(v as "visual" | "json")}
          options={[
            { value: "visual", label: "Builder", icon: "columns" },
            { value: "json", label: "JSON Schema", icon: "code" },
          ]}
        />
      </div>
      {tab === "visual" ? (
        <PropList props={props} setProps={setProps} top />
      ) : (
        <textarea
          className="code"
          rows={20}
          spellCheck={false}
          value={json}
          onChange={(e) => setJson(e.target.value)}
          onBlur={() => {
            try {
              setProps(propsFromSchema(JSON.parse(json), checkpointsOf(props)));
              setError("");
            } catch (e) {
              setError(`The JSON is not valid: ${(e as Error).message}`);
            }
          }}
          aria-label="JSON Schema"
        />
      )}
      {error && <p className="error-box">{error}</p>}
      {tab === "visual" && (
        <p className="small muted">
          <span className="key-mark" /> Checkpoint: rows that match on every checkpoint are the same item and get merged. Required: the model should always fill it. Write: the model writes this text itself (a description, an article) from the page's facts.
        </p>
      )}
    </div>
  );
}

function PropList({ props, setProps, top = false, depth = 0 }: { props: Prop[]; setProps: (p: Prop[]) => void; top?: boolean; depth?: number }) {
  const update = (key: number, patch: Partial<Prop>) => setProps(props.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  return (
    <div className={`schema-list ${top ? "top" : ""}`}>
      {props.map((p) => {
        const nested = p.kind === "object" || (p.kind === "array" && p.itemKind === "object");
        return (
          <div key={p.key} className="schema-prop">
            <div className="schema-row">
              <input className="mono-in" value={p.name} placeholder="property" maxLength={60} aria-label="Property name" onChange={(e) => update(p.key, { name: e.target.value.replace(/\s+/g, "_") })} />
              <select value={p.kind} aria-label="Type" onChange={(e) => update(p.key, { kind: e.target.value as Kind, checkpoint: ["object", "array"].includes(e.target.value) ? false : p.checkpoint, write: e.target.value === "string" && p.write })}>
                {KINDS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
              {p.kind === "array" ? (
                <select value={p.itemKind} aria-label="List of" onChange={(e) => update(p.key, { itemKind: e.target.value as Kind })}>
                  {KINDS.filter((k) => k !== "array").map((k) => (
                    <option key={k} value={k}>
                      of {k}
                    </option>
                  ))}
                </select>
              ) : (
                <span />
              )}
              <input
                value={p.description}
                placeholder={p.write ? "What to write: length, sections, tone" : "What it means (helps the model)"}
                maxLength={p.write ? 1500 : 300}
                aria-label="Description"
                title={p.description || undefined}
                onChange={(e) => update(p.key, { description: e.target.value })}
              />
              <label className="tick" title={p.kind === "string" ? "The model writes this (a description, a summary, an article) from the page's facts, instead of copying it" : "Only text can be written"}>
                <input type="checkbox" disabled={p.kind !== "string"} checked={p.write} onChange={(e) => update(p.key, { write: e.target.checked })} /> Write
              </label>
              <label className="tick" title="The model should always fill it">
                <input type="checkbox" checked={p.required} onChange={(e) => update(p.key, { required: e.target.checked })} /> Req
              </label>
              {top ? (
                <label className="tick" title={nested ? "Only simple values can be checkpoints" : "Rows matching on every checkpoint are merged"}>
                  <input type="checkbox" disabled={p.kind === "object" || p.kind === "array"} checked={p.checkpoint} onChange={(e) => update(p.key, { checkpoint: e.target.checked })} /> Key
                </label>
              ) : (
                <span />
              )}
              <button type="button" className="icon-btn ghost" aria-label={`Remove ${p.name || "property"}`} title="Remove" onClick={() => setProps(props.filter((x) => x.key !== p.key))}>
                <Icon name="x" size={15} />
              </button>
            </div>
            {nested && depth < 4 && (
              <div className="schema-children">
                <PropList props={p.children} setProps={(children) => update(p.key, { children })} depth={depth + 1} />
              </div>
            )}
          </div>
        );
      })}
      <div>
        <button type="button" className="btn ghost small" onClick={() => setProps([...props, newProp()])}>
          <Icon name="plus" size={14} /> {top ? "Add property" : "Add nested property"}
        </button>
      </div>
    </div>
  );
}
