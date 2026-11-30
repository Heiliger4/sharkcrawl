import { useEffect, useState } from "react";
import { api, Field, Model, SourceSettings } from "../lib/api";
import { defaultLimit, hostOf, isComplete, normalUrl, Scope, SCOPES, scopeOf, sourceTags } from "../lib/format";
import { Icon } from "../ui/icons";
import { Drawer, Menu } from "../ui/kit";

// ---------- fields: form or JSON ----------
export type FieldRow = { key: number; orig: string; name: string; hint: string; checkpoint: boolean };
let rowKey = 0;
export const toRows = (fields: Field[], keys: string[]): FieldRow[] =>
  fields.map((f) => ({ key: ++rowKey, orig: f.name, name: f.name, hint: f.hint ?? "", checkpoint: keys.includes(f.name) }));
export const blankRow = (name = "", checkpoint = false): FieldRow => ({ key: ++rowKey, orig: "", name, hint: "", checkpoint });

// Reads any accepted JSON shape: a list of fields, { name, fields, sources }, or { "Title": "hint" }.
export function rowsFromJson(text: string, known: string[]) {
  const def = JSON.parse(text);
  if (!def || typeof def !== "object") throw new Error("Expected an object or a list of fields");
  const list = Array.isArray(def) ? def : def.fields ?? [];
  const entries = Array.isArray(list) ? list : Object.entries(list).map(([n, v]: [string, any]) => (v && typeof v === "object" ? { name: n, ...v } : { name: n, hint: v || "" }));
  const rows: FieldRow[] = entries
    .map((f: any) => (typeof f === "string" ? { name: f } : f))
    .map((f: any) => ({ key: ++rowKey, orig: known.includes(f.name) ? f.name : "", name: String(f.name ?? ""), hint: String(f.hint ?? f.description ?? ""), checkpoint: f.checkpoint === true || f.key === true }));
  return { rows, name: Array.isArray(def) ? undefined : def.name, sources: Array.isArray(def) ? undefined : def.sources, model: Array.isArray(def) ? undefined : def.model };
}

export function FieldRows({ rows, setRows }: { rows: FieldRow[]; setRows: (r: FieldRow[]) => void }) {
  const update = (key: number, patch: Partial<FieldRow>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  return (
    <div className="form-grid" style={{ gap: 8 }}>
      <div className="fields-head">
        <span>Field</span>
        <span>What it means</span>
        <span title="Rows with the same values in every checkpoint are merged">Duplicates</span>
        <span />
      </div>
      <div className="field-rows">
        {rows.map((r) => (
          <div key={r.key} className="field-row">
            <input value={r.name} placeholder="Field name" maxLength={60} aria-label="Field name" onChange={(e) => update(r.key, { name: e.target.value })} />
            <input value={r.hint} placeholder="e.g. the last day to apply" maxLength={300} aria-label="What it means" title="A short note helps the model fill this field" onChange={(e) => update(r.key, { hint: e.target.value })} />
            <label className="key-toggle" title="Checkpoint: rows matching on every checkpoint are the same item">
              <input type="checkbox" checked={r.checkpoint} onChange={(e) => update(r.key, { checkpoint: e.target.checked })} /> Checkpoint
            </label>
            <button type="button" className="icon-btn ghost" aria-label="Remove field" title="Remove field" onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>
              <Icon name="x" size={16} />
            </button>
          </div>
        ))}
      </div>
      <div>
        <button type="button" className="btn ghost small" onClick={() => setRows([...rows, blankRow()])}>
          <Icon name="plus" size={15} /> Add field
        </button>
      </div>
    </div>
  );
}

export function rowsToFields(rows: FieldRow[]) {
  const list = rows.filter((r) => r.name.trim());
  return {
    fields: list.map((r) => ({ name: r.name.trim(), hint: r.hint.trim(), checkpoint: r.checkpoint })),
    renames: Object.fromEntries(list.filter((r) => r.orig && r.orig !== r.name.trim()).map((r) => [r.orig, r.name.trim()])),
  };
}

export function Seg<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string; icon?: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="tablist">
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={value === o.value} className={value === o.value ? "on" : ""} onClick={() => onChange(o.value)}>
          {o.icon && <Icon name={o.icon} size={14} />} {o.label}
        </button>
      ))}
    </div>
  );
}

// ---------- scrape settings for one site ----------
export const emptySettings = (): SourceSettings => ({ mode: "site", depth: "all" });

export function SourceSettingsForm({ value, onChange }: { value: SourceSettings; onChange: (v: SourceSettings) => void }) {
  const scope = scopeOf(value);
  const [showPattern, setShowPattern] = useState(Boolean(value.page_pattern));
  const setScope = (next: Scope) => {
    // A limit left at the old scope's default follows the new scope's default.
    const keepLimit = value.max_pages && value.max_pages !== defaultLimit(scope) ? value.max_pages : undefined;
    onChange({
      ...value,
      mode: next === "complete" || next === "depth" ? "site" : next,
      depth: next === "complete" ? "all" : next === "depth" ? (typeof value.depth === "number" ? value.depth : 2) : undefined,
      max_pages: keepLimit,
    });
  };
  return (
    <div className="form-grid">
      <div className="field">
        How much to scrape
        <div className="modes" role="radiogroup" aria-label="How much to scrape">
          {SCOPES.map((s) => (
            <label key={s.value} className="mode" title={s.text}>
              <input type="radio" checked={scope === s.value} onChange={() => setScope(s.value)} />
              {s.title}
              {s.value === "complete" && (
                <span className="star" title="Recommended">
                  Rec
                </span>
              )}
            </label>
          ))}
        </div>
      </div>
      <div className="row">
        <label className="field" style={{ flex: "1 1 140px" }} title="Safety stop: the most pages one run opens">
          Page limit
          <input type="number" min={1} max={20000} placeholder={String(defaultLimit(scope))} value={value.max_pages ?? ""} onChange={(e) => onChange({ ...value, max_pages: e.target.value ? Number(e.target.value) : undefined })} />
        </label>
        {scope === "depth" && (
          <label className="field" style={{ flex: "1 1 120px" }} title="How many links away from the start address to go">
            Depth
            <input type="number" min={0} max={20} value={typeof value.depth === "number" ? value.depth : 2} onChange={(e) => onChange({ ...value, depth: Number(e.target.value) || 0 })} />
          </label>
        )}
        <label className="field grow" title="Only follow addresses that contain this text, to stay inside part of a site">
          Only addresses containing
          <input placeholder="/scholarships/  (optional)" value={value.link_filter ?? ""} onChange={(e) => onChange({ ...value, link_filter: e.target.value || undefined })} />
        </label>
      </div>
      {showPattern ? (
        <label className="field" title="For lists whose next pages are not linked: page 1 is the address, pages 2 and on use this pattern">
          Page number pattern
          <input placeholder="https://example.com/list/page/{page}/" value={value.page_pattern ?? ""} onChange={(e) => onChange({ ...value, page_pattern: e.target.value || undefined })} />
        </label>
      ) : (
        <div>
          <button type="button" className="btn ghost small" title="For lists whose next pages are not linked" onClick={() => setShowPattern(true)}>
            <Icon name="plus" size={14} /> Page number pattern
          </button>
        </div>
      )}
    </div>
  );
}

// ---------- site addresses, each with its own settings ----------
export type SiteEntry = { url: string; settings: SourceSettings };

export function useUrlEntry() {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  // Splits what was typed or pasted into addresses; returns the good ones and keeps the rest.
  const take = (): string[] | null => {
    setError("");
    const parts = text.split(/[\s,]+/).filter(Boolean);
    if (!parts.length) return [];
    const good: string[] = [];
    const bad: string[] = [];
    parts.forEach((p) => {
      const u = normalUrl(p);
      if (u) good.push(u);
      else bad.push(p);
    });
    setText(bad.join(" "));
    if (bad.length) setError(`Not a web address: ${bad.join(", ")}`);
    return bad.length ? null : good;
  };
  return { text, setText, error, take };
}

export function SiteCards({ entries, onEdit, onRemove }: { entries: SiteEntry[]; onEdit?: (i: number) => void; onRemove: (i: number) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!entries.length) return null;
  return (
    <div className="form-grid" style={{ gap: 8 }}>
      <div className="added-head">
        Added <span className="count">{entries.length}</span>
      </div>
      <div className="url-items">
        {entries.map((e, i) => (
          <div key={e.url} className="url-item" role="button" tabIndex={0} aria-label={`Show settings for ${hostOf(e.url)}`} onClick={() => setOpen(i)} onKeyDown={(ev) => (ev.key === "Enter" || ev.key === " ") && ev.target === ev.currentTarget && (ev.preventDefault(), setOpen(i))}>
            <span className="favicon">{hostOf(e.url).slice(0, 1).toUpperCase()}</span>
            <div className="url-main">
              <div className="url-line">
                <b>{hostOf(e.url)}</b>
                <span title={e.url}>{e.url}</span>
              </div>
              <div className="chips">
                {sourceTags({ ...e.settings, url: e.url }).map((t, k) => (
                  <span key={t} className={`tag ${k === 0 ? "strong" : ""}`}>
                    {t}
                  </span>
                ))}
              </div>
            </div>
            <div onClick={(ev) => ev.stopPropagation()}>
              <Menu
                label={`Options for ${e.url}`}
                items={[...(onEdit ? [{ label: "Edit", icon: "edit", note: "Back into the form", onSelect: () => onEdit(i) }] : []), { label: "Remove", icon: "trash", danger: true, onSelect: () => onRemove(i) }]}
              />
            </div>
          </div>
        ))}
      </div>
      {open !== null && entries[open] && (
        <SiteDetails
          url={entries[open].url}
          settings={entries[open].settings}
          onClose={() => setOpen(null)}
          onEdit={onEdit ? () => (setOpen(null), onEdit(open)) : undefined}
          onRemove={() => (setOpen(null), onRemove(open))}
        />
      )}
    </div>
  );
}

export function SiteDetails({ url, settings, onClose, onEdit, onRemove }: { url: string; settings: Partial<SourceSettings>; onClose: () => void; onEdit?: () => void; onRemove?: () => void }) {
  const scope = scopeOf(settings as SourceSettings);
  const info = SCOPES.find((s) => s.value === scope);
  const pages = Number(settings.max_pages) || defaultLimit(scope);
  return (
    <Drawer
      label="Site settings"
      onClose={onClose}
      title={
        <div className="title-row">
          <span className="favicon lg">{hostOf(url).slice(0, 1).toUpperCase()}</span>
          <div>
            <h2>{hostOf(url)}</h2>
            <a href={url} target="_blank" rel="noopener noreferrer">
              {url}
            </a>
          </div>
        </div>
      }
      footer={
        <>
          {onRemove && (
            <button className="btn small ghost danger" onClick={onRemove}>
              Remove
            </button>
          )}
          {onEdit && (
            <button className="btn small primary" onClick={onEdit}>
              Edit settings
            </button>
          )}
        </>
      }
    >
      <dl className="detail">
        <dt>How much to scrape</dt>
        <dd>
          {info?.title}
          <div className="muted">{info?.text}</div>
        </dd>
        <dt>Page limit</dt>
        <dd>
          {pages.toLocaleString()} pages<div className="muted">{settings.max_pages ? "Set by you" : "The default for this scope"}</div>
        </dd>
        {settings.mode === "site" && (
          <>
            <dt>Depth</dt>
            <dd>{isComplete(settings as SourceSettings) ? "Every branch, no limit" : `${settings.depth} links away from the start`}</dd>
          </>
        )}
        <dt>Only addresses containing</dt>
        <dd>{settings.link_filter ? <code>{settings.link_filter}</code> : <span className="muted">Not set</span>}</dd>
        <dt>Page number pattern</dt>
        <dd>{settings.page_pattern ? <code>{settings.page_pattern}</code> : <span className="muted">Not set</span>}</dd>
      </dl>
    </Drawer>
  );
}

// ---------- model picker ----------
export function useModels() {
  const [data, setData] = useState<{ installed: Model[]; default: string; error: string | null } | null>(null);
  useEffect(() => {
    api("/api/models")
      .then(setData)
      .catch((e) => setData({ installed: [], default: "", error: e.message }));
  }, []);
  return data;
}

export function ModelSelect({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const models = useModels();
  if (!models) return <p className="muted small">Loading models…</p>;
  return (
    <div className="radio-list">
      <label className="radio-row">
        <input type="radio" checked={!value} onChange={() => onChange(null)} />
        <div className="grow">
          <b>App default</b> <span className="muted">· {models.default}</span>
          <div className="small muted">Follows the default set on the Models page.</div>
        </div>
      </label>
      {models.installed.filter((m) => !m.embedding).map((m) => (
        <label key={m.name} className="radio-row">
          <input type="radio" checked={value === m.name} onChange={() => onChange(m.name)} />
          <div className="grow">
            <code>{m.name}</code>
            <span className="small muted">
              {" "}
              · {m.parameters ?? ""} {m.quantization ?? ""}
            </span>
          </div>
        </label>
      ))}
      {value && !models.installed.some((m) => m.name === value) && (
        <p className="note">
          <code>{value}</code> is not downloaded. Download it on the Models page, or pick another.
        </p>
      )}
      {models.error && <p className="error-box">Ollama: {models.error}</p>}
    </div>
  );
}
