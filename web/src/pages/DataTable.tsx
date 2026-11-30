import { useCallback, useEffect, useMemo, useState } from "react";
import { api, Project, Row } from "../lib/api";
import { hostOf, plural } from "../lib/format";
import { Link } from "../lib/router";
import { refreshProjects } from "../lib/store";
import { Icon } from "../ui/icons";
import { Drawer, Empty, usePoll, useToast } from "../ui/kit";

const PAGE = 50;

export function DataTable({ project, live }: { project: Project; live: boolean }) {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [data, setData] = useState<{ total: number; rows: Row[] } | null>(null);
  const [sort, setSort] = useState<{ field: string; dir: 1 | -1 } | null>(null);
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<Row | null>(null);

  useEffect(() => {
    const t = setTimeout(() => (setQuery(q), setPage(0)), 250);
    return () => clearTimeout(t);
  }, [q]);
  const load = useCallback(
    () =>
      api<{ total: number; rows: Row[] }>(`/api/tables/${project.id}/rows?limit=500&q=${encodeURIComponent(query)}`)
        .then(setData)
        .catch((e) => toast(e.message, "error")),
    [project.id, query, toast],
  );
  useEffect(() => void load(), [load]);
  usePoll(load, 4000, live && !open);

  const sorted = useMemo(() => {
    const rows = data?.rows ?? [];
    if (!sort) return rows;
    return [...rows].sort((a, b) => {
      const x = a.data[sort.field] ?? "";
      const y = b.data[sort.field] ?? "";
      if (!x && y) return 1;
      if (x && !y) return -1;
      return x.localeCompare(y, undefined, { numeric: true, sensitivity: "base" }) * sort.dir;
    });
  }, [data, sort]);
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE));
  const current = Math.min(page, pages - 1);
  const slice = sorted.slice(current * PAGE, current * PAGE + PAGE);
  const fields = project.fields;

  const deleteRow = async (row: Row) => {
    await api(`/api/rows/${row.id}`, { method: "DELETE" });
    setOpen(null);
    load();
    refreshProjects();
  };

  return (
    <section className="card flush">
      <div className="table-toolbar">
        <div className="search">
          <Icon name="search" size={16} />
          <input type="search" placeholder="Search all columns…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search rows" />
        </div>
        <span className="spacer" />
        <span className="meta">{data ? (query ? plural(data.total, "match", "matches") : data.total > data.rows.length ? `Newest ${data.rows.length} of ${data.total.toLocaleString()}` : "") : ""}</span>
        <a className="btn small" href={`/api/tables/${project.id}/export.csv`}>
          <Icon name="download" size={15} /> Export CSV
        </a>
        <a className="btn small" href={`/api/tables/${project.id}/export.json`} title="Every row with its sources, for Finders → Scrape Studio → Import">
          <Icon name="download" size={15} /> Export JSON
        </a>
      </div>
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th className="plain num">#</th>
              {fields.map((f) => {
                const on = sort?.field === f.name;
                const key = project.key_fields.includes(f.name);
                return (
                  <th key={f.name} className={`${key ? "key" : ""} ${on ? "sorted" : ""}`} title={f.hint || undefined} aria-sort={on ? (sort!.dir === 1 ? "ascending" : "descending") : "none"}>
                    <button onClick={() => setSort({ field: f.name, dir: on && sort!.dir === 1 ? -1 : 1 })}>
                      {key && <span className="key-mark" title="Checkpoint" />}
                      {f.name}
                      <span className="arrow" aria-hidden="true">
                        {on ? (sort!.dir === 1 ? "↑" : "↓") : "↕"}
                      </span>
                    </button>
                  </th>
                );
              })}
              <th className="plain">Sources</th>
              <th className="plain x">
                <span className="sr" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden" }}>
                  Actions
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            {slice.map((row, i) => (
              <tr key={row.id} tabIndex={0} onClick={(e) => !(e.target as HTMLElement).closest("a,button") && setOpen(row)} onKeyDown={(e) => e.key === "Enter" && setOpen(row)}>
                <td className="num">{current * PAGE + i + 1}</td>
                {fields.map((f, j) => (
                  <td key={f.name} className={j === 0 ? "first" : ""}>
                    <Cell value={row.data[f.name]} />
                  </td>
                ))}
                <td>
                  {row.sources.slice(0, 3).map((src) => (
                    <a key={src} className="src-chip" href={src} target="_blank" rel="noopener noreferrer" title={src}>
                      {hostOf(src)}
                    </a>
                  ))}
                  {row.sources.length > 3 && <span className="small muted">+{row.sources.length - 3}</span>}
                </td>
                <td className="x">
                  <button className="icon-btn ghost" aria-label="Delete row" title="Delete row" onClick={() => deleteRow(row)}>
                    <Icon name="trash" size={15} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {data && !slice.length && (
          <Empty icon={query ? "search" : "table"} title={query ? "No rows match" : "No data yet"} text={query ? "Try another search." : "Rows appear here as sources are scraped."}>
            {!query && (
              <Link to={`/app/p/${project.id}/sources/new`} className="btn primary small">
                <Icon name="plus" size={15} /> Add a source
              </Link>
            )}
          </Empty>
        )}
      </div>
      {sorted.length > PAGE && (
        <div className="pager">
          <button className="btn small" disabled={current === 0} onClick={() => setPage(current - 1)}>
            ← Previous
          </button>
          <span className="small muted">
            Page {current + 1} of {pages}
          </span>
          <button className="btn small" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>
            Next →
          </button>
        </div>
      )}
      {open && (
        <Drawer
          label="Row details"
          onClose={() => setOpen(null)}
          title={<h2>{open.data[fields[0]?.name] || "Row"}</h2>}
          footer={
            <button className="btn small ghost danger" onClick={() => deleteRow(open)}>
              <Icon name="trash" size={14} /> Delete row
            </button>
          }
        >
          <dl className="detail">
            {fields.map((f) => (
              <Fragmented key={f.name} label={`${f.name}${project.key_fields.includes(f.name) ? " · checkpoint" : ""}`}>
                {open.data[f.name] ? <Linkify text={open.data[f.name]} /> : <span className="muted">—</span>}
              </Fragmented>
            ))}
            <Fragmented label="Found on">
              {open.sources.map((s) => (
                <div key={s}>
                  <a href={s} target="_blank" rel="noopener noreferrer">
                    {s}
                  </a>
                </div>
              ))}
            </Fragmented>
            <Fragmented label="First seen">{new Date(open.created_at).toLocaleString()}</Fragmented>
          </dl>
        </Drawer>
      )}
    </section>
  );
}

function Fragmented({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

function Cell({ value }: { value?: string }) {
  const text = String(value ?? "").trim();
  if (!text) return <span className="none">—</span>;
  // Lists and objects from the JSON model are stored as JSON: show them as tags.
  if (/^[[{]/.test(text)) {
    try {
      const parsed = JSON.parse(text);
      const parts = Array.isArray(parsed)
        ? parsed.map((v) => (typeof v === "object" ? JSON.stringify(v) : String(v)))
        : Object.entries(parsed)
            .filter(([, v]) => v !== null && v !== "")
            .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`);
      return (
        <div className="json-cell" title={text}>
          {parts.slice(0, 6).map((p, i) => (
            <span key={i} className="tag">
              {p.length > 40 ? `${p.slice(0, 38)}…` : p}
            </span>
          ))}
          {parts.length > 6 && <span className="small muted">+{parts.length - 6}</span>}
        </div>
      );
    } catch {
      // Not JSON after all: show as text.
    }
  }
  if (/^https?:\/\/\S+$/.test(text))
    return (
      <a href={text} target="_blank" rel="noopener noreferrer">
        {hostOf(text)} ↗
      </a>
    );
  return (
    <div className="cell" title={text}>
      {text}
    </div>
  );
}

function Linkify({ text }: { text: string }) {
  return /^https?:\/\/\S+$/.test(text) ? (
    <a href={text} target="_blank" rel="noopener noreferrer">
      {text}
    </a>
  ) : (
    <>{text}</>
  );
}
