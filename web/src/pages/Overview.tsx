import { useEffect, useState } from "react";
import { ACTIVE, api, Overview as Data } from "../lib/api";
import { ago, hostOf, plural, runLabel } from "../lib/format";
import { Link } from "../lib/router";
import { Icon } from "../ui/icons";
import { Empty, usePoll } from "../ui/kit";

export function Overview() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const load = () =>
    api<Data>("/api/overview")
      .then((d) => (setData(d), setError("")))
      .catch((e) => setError(e.message));
  useEffect(() => void load(), []);
  usePoll(load, data?.totals.active ? 3000 : 15000);

  if (error) return <div className="error-box">{error}</div>;
  if (!data) return <p className="muted">Loading…</p>;
  const { totals, projects, runs } = data;

  if (!projects.length) {
    return (
      <div className="card">
        <Empty icon="table" title="Start your first project" text="A project is one table: the fields you want, and the sites to take them from.">
          <Link to="/app/new" className="btn primary">
            <Icon name="plus" size={16} /> New project
          </Link>
        </Empty>
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>Overview</h1>
          <p className="sub">{totals.active ? <span className="live"><span className="dot running pulse" /> {plural(totals.active, "scrape")} running</span> : "Everything at a glance"}</p>
        </div>
        <Link to="/app/new" className="btn primary">
          <Icon name="plus" size={16} /> New project
        </Link>
      </div>

      <div className="stat-cards">
        <Stat icon="table" label="Rows" value={totals.rows.toLocaleString()} note={`+${totals.added_week.toLocaleString()} in the last 7 days`} highlight />
        <Stat icon="layers" label="Projects" value={String(totals.projects)} note={plural(totals.sources, "source")} />
        <Stat icon="bolt" label="Scraping now" value={String(totals.active)} note={totals.active ? "Live" : "Idle"} live={totals.active > 0} />
        <Stat icon="key" label="API keys" value={String(totals.keys)} note={totals.keys ? "Active, across projects" : "Create one in a project's settings"} to="/app/docs" />
      </div>

      <div className="two-col">
        <section className="card flush">
          <div className="card-head pad">
            <h2>Projects</h2>
          </div>
          <div className="list" style={{ marginTop: 6 }}>
            {projects.map((p) => (
              <Link key={p.id} to={`/app/p/${p.id}`} className="list-item">
                <span className="favicon">{p.name.slice(0, 1).toUpperCase()}</span>
                <div className="grow">
                  <div className="title">{p.name}</div>
                  <div className="sub">
                    {p.owner ? `${p.owner} · ` : ""}
                    {plural(p.sources, "source")} · {p.model ?? `${data.default_model} (default)`}
                    {p.keys ? ` · ${plural(p.keys, "key")}` : ""}
                  </div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div className="num">{p.rows.toLocaleString()}</div>
                  <div className="small muted">{p.updated_at ? ago(p.updated_at) : "no rows yet"}</div>
                </div>
              </Link>
            ))}
          </div>
        </section>

        <section className="card flush">
          <div className="card-head pad">
            <h2>Recent activity</h2>
          </div>
          {runs.length ? (
            <div className="list" style={{ marginTop: 6 }}>
              {runs.map((r) => (
                <Link key={r.id} to={`/app/p/${r.table_id}`} className="list-item">
                  <span className={`dot ${r.status} ${ACTIVE.includes(r.status) ? "pulse" : ""}`} />
                  <div className="grow">
                    <div className="title">
                      {hostOf(r.url ?? "")} <span className="muted" style={{ fontWeight: 400 }}>· {r.project}</span>
                    </div>
                    <div className="sub">
                      {runLabel(r.status)} · {r.added} new · {r.merged} merged
                    </div>
                  </div>
                  <span className="small muted">{ago(r.finished_at || r.started_at)}</span>
                </Link>
              ))}
            </div>
          ) : (
            <Empty icon="bolt" title="No scrapes yet" text="Runs from every project show up here." />
          )}
        </section>
      </div>
    </div>
  );
}

function Stat({ icon, label, value, note, to, live, highlight }: { icon: string; label: string; value: string; note: string; to?: string; live?: boolean; highlight?: boolean }) {
  const body = (
    <>
      <span className="stat-label">
        <Icon name={icon} size={14} /> {label}
      </span>
      <b className="stat-value">{value}</b>
      <span className="stat-note">{note}</span>
    </>
  );
  return to ? (
    <Link to={to} className={`stat-card ${live ? "live" : ""} ${highlight ? "highlight" : ""}`}>
      {body}
    </Link>
  ) : (
    <div className={`stat-card ${live ? "live" : ""} ${highlight ? "highlight" : ""}`}>{body}</div>
  );
}
