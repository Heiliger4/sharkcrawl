import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { ACTIVE, api, Project, Run, Site, SourceSettings } from "../lib/api";
import { ago, duration, hostOf, isComplete, normalUrl, plural, runLabel, sourceTags } from "../lib/format";
import { Link, navigate } from "../lib/router";
import { refreshProjects, useStore } from "../lib/store";
import { Icon } from "../ui/icons";
import { Empty, Menu, Ring, useAsk, usePoll, useToast } from "../ui/kit";
import { DataTable } from "./DataTable";
import { SiteDetails, SourceSettingsForm } from "./parts";
import { checkpointsOf, JsonSchema, Prop, propsFromSchema, renamesOf, SchemaEditor, schemaFromProps } from "./SchemaEditor";
import { Settings } from "./Settings";
import { toSource, useSourcePicker } from "./SourcePicker";

export type View = "table" | "sources" | "add-source" | "edit-source" | "fields" | "settings";
export type Ctx = { project: Project; sites: Site[]; runs: Run[]; reload: () => Promise<void> };

export function ProjectPage({ id, view, siteId }: { id: string; view: View; siteId?: string }) {
  const [project, setProject] = useState<Project | null>(null);
  const [sites, setSites] = useState<Site[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [missing, setMissing] = useState(false);
  const toast = useToast();
  const ask = useAsk();
  const { projects } = useStore();
  const rows = projects.find((p) => p.id === id)?.row_count ?? 0;

  const reload = useCallback(async () => {
    try {
      const [p, s, r] = await Promise.all([api<Project>(`/api/tables/${id}`), api<Site[]>(`/api/tables/${id}/sites`), api<Run[]>(`/api/tables/${id}/runs`)]);
      setProject(p);
      setSites(s);
      setRuns(r);
    } catch {
      setMissing(true);
    }
  }, [id]);
  useEffect(() => {
    setProject(null);
    setMissing(false);
    reload();
  }, [reload]);
  const running = sites.some((s) => s.last_run && ACTIVE.includes(s.last_run.status));
  const wasRunning = useRef(false);
  // Every 3 s while a scrape runs; otherwise every 10 s, so scrapes started elsewhere (the API,
  // another tab, resumed after a restart) and newly added sources show up without a reload.
  usePoll(
    () => {
      reload();
      refreshProjects();
    },
    running || wasRunning.current ? 3000 : 10000,
  );
  useEffect(() => {
    wasRunning.current = running;
  }, [running]);

  if (missing)
    return (
      <div className="card">
        <Empty icon="alert" title="Project not found" text="It may have been deleted.">
          <Link to="/app" className="btn">
            Back to overview
          </Link>
        </Empty>
      </div>
    );
  if (!project) return <p className="muted">Loading…</p>;

  const ctx: Ctx = { project, sites, runs, reload };
  const runAll = async () => {
    try {
      const { run_ids } = await api(`/api/tables/${id}/run`, { method: "POST", body: {} });
      toast(`Scraping ${plural(run_ids.length, "source")}, one after another`);
      reload();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const clearRows = async () => {
    if (!(await ask({ title: "Clear all data?", message: `Every row in ${project.name} is deleted. Fields, sources and keys stay, and the next scrape reads all pages again.`, confirm: "Clear data", danger: true }))) return;
    try {
      const { removed } = await api(`/api/tables/${id}/rows`, { method: "DELETE" });
      toast(`Cleared ${plural(removed, "row")}`);
      refreshProjects();
      reload();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const clearSites = async () => {
    if (!(await ask({ title: "Remove all sources?", message: `Every source of ${project.name} is removed. Fields and rows stay.`, confirm: "Remove sources", danger: true }))) return;
    try {
      const { removed } = await api(`/api/tables/${id}/sites`, { method: "DELETE" });
      toast(`Removed ${plural(removed, "source")}`);
      reload();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const remove = async () => {
    if (!(await ask({ title: `Delete ${project.name}?`, message: "Its fields, sources, API keys and all its rows are deleted for good. This cannot be undone.", confirm: "Delete project", danger: true }))) return;
    await api(`/api/tables/${id}`, { method: "DELETE" });
    toast(`Deleted ${project.name}`);
    await refreshProjects();
    navigate("/app");
  };

  const activeCount = sites.filter((s) => s.last_run && ACTIVE.includes(s.last_run.status)).length;
  const tab = view === "add-source" || view === "edit-source" ? "sources" : view;
  const tabs = [
    { key: "table", label: "Table", icon: "table", to: `/app/p/${id}` },
    { key: "sources", label: "Sources", icon: "globe", to: `/app/p/${id}/sources` },
    { key: "fields", label: "JSON model", icon: "code", to: `/app/p/${id}/fields` },
    { key: "settings", label: "Settings & API", icon: "key", to: `/app/p/${id}/settings` },
  ];

  return (
    <>
      <div className="page-head">
        <div style={{ minWidth: 0 }}>
          <h1>{project.name}</h1>
          <p className="sub">
            {activeCount ? (
              <span className="live">
                <span className="dot running pulse" /> Scraping {plural(activeCount, "source")}
              </span>
            ) : (
              `${plural(rows, "row")} from ${plural(sites.length, "source")}`
            )}
          </p>
        </div>
        <div className="actions" style={{ marginTop: 0 }}>
          <Link to={`/app/p/${id}/sources/new`} className="btn">
            <Icon name="plus" size={16} /> Add source
          </Link>
          <button className="btn primary" disabled={!sites.length} onClick={runAll}>
            <Icon name="play" size={15} /> Scrape all
          </button>
          <Menu
            items={[
              { label: "Clear data", icon: "refresh", note: "Delete every row; sources and fields stay", onSelect: clearRows },
              { label: "Remove all sources", icon: "globe", note: "Fields and rows stay", onSelect: clearSites },
              "-",
              { label: "Delete project", icon: "trash", danger: true, onSelect: remove },
            ]}
          />
        </div>
      </div>
      <nav className="tabs" aria-label="Project">
        {tabs.map((t) => (
          <Link key={t.key} to={t.to} className={t.key === tab ? "on" : ""} aria-current={t.key === tab ? "page" : undefined}>
            <Icon name={t.icon} size={15} /> {t.label}
          </Link>
        ))}
      </nav>
      {view === "table" && <TableView ctx={ctx} rows={rows} />}
      {view === "sources" && <SourcesView ctx={ctx} />}
      {view === "add-source" && <AddSource ctx={ctx} />}
      {view === "edit-source" && <EditSource ctx={ctx} siteId={siteId!} />}
      {view === "fields" && <FieldsView ctx={ctx} />}
      {view === "settings" && <Settings ctx={ctx} />}
    </>
  );
}

// ---------- table page ----------
function TableView({ ctx, rows }: { ctx: Ctx; rows: number }) {
  return (
    <div className="stack">
      <Progress ctx={ctx} />
      <StatCards ctx={ctx} rows={rows} />
      <DataTable project={ctx.project} live={ctx.sites.some((s) => s.last_run && ACTIVE.includes(s.last_run.status))} />
    </div>
  );
}

const feeds = new Map<string, { message: string }[]>();
function remember(run: Run) {
  const list = feeds.get(run.id) ?? [];
  const message = run.message.replace(/, part \d+ of \d+$/, "");
  if (list[0]?.message !== message) list.unshift({ message });
  feeds.set(run.id, list.slice(0, 5));
  return feeds.get(run.id)!;
}

function Progress({ ctx }: { ctx: Ctx }) {
  const toast = useToast();
  const active = ctx.sites.filter((s) => s.last_run && ACTIVE.includes(s.last_run.status));
  const running = active.find((s) => s.last_run!.status !== "queued") ?? active[0];
  if (!ctx.sites.length)
    return (
      <div className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div>
          <b>No sources yet</b> <span className="muted">· add the base sites to fill this table from</span>
        </div>
        <Link to={`/app/p/${ctx.project.id}/sources/new`} className="btn primary small">
          <Icon name="plus" size={15} /> Add sources
        </Link>
      </div>
    );
  if (!running) return null;
  const run = running.last_run!;
  const percent = run.total ? Math.min(100, Math.round((run.done / run.total) * 100)) : 0;
  const elapsed = Date.now() - new Date(run.started_at).getTime();
  const eta = run.done > 0 && run.total > run.done ? (elapsed / run.done) * (run.total - run.done) : null;
  const feed = remember(run);
  const waiting = active.filter((s) => s !== running);
  const stop = async () => {
    try {
      await api(`/api/runs/${run.id}/stop`, { method: "POST", body: {} });
      ctx.reload();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  return (
    <section className="card progress-card" aria-live="polite">
      <div className="progress-main">
        <div className="ring-wrap">
          <Ring percent={percent} />
          <div className="ring-label">
            <b>{percent}%</b>
            <span>
              {run.done} of {run.total}
            </span>
          </div>
        </div>
        <div style={{ minWidth: 0 }}>
          <div className="kicker">
            <span className="dot running pulse" /> {run.status === "stopping" ? "Stopping…" : run.status === "queued" ? "Starting…" : `Scraping ${hostOf(running.url)}`}
          </div>
          <h2 className="now" title={run.message}>
            {run.message}
          </h2>
          <div className="counters">
            <div>
              <b>{run.added.toLocaleString()}</b>
              <span>new rows</span>
            </div>
            <div>
              <b>{run.merged.toLocaleString()}</b>
              <span>merged</span>
            </div>
            <div>
              <b>{run.skipped.toLocaleString()}</b>
              <span>unchanged</span>
            </div>
            {(run.failed ?? 0) > 0 && (
              <div>
                <b>{(run.failed ?? 0).toLocaleString()}</b>
                <span>could not be read</span>
              </div>
            )}
            <div>
              <b>{duration(elapsed)}</b>
              <span>elapsed</span>
            </div>
            <div>
              <b>{eta ? `~${duration(eta)}` : "estimating"}</b>
              <span>left</span>
            </div>
          </div>
        </div>
        <button className="btn small" onClick={stop}>
          <Icon name="stop" size={14} /> Stop
        </button>
      </div>
      <div className="progress-foot">
        <ol className="feed">
          {feed.map((f, i) => (
            <li key={i} className={i === 0 ? "current" : ""}>
              {i === 0 ? <span className="dot running" /> : <Icon name="check" size={14} />}
              <span>{f.message}</span>
            </li>
          ))}
        </ol>
        {waiting.length > 0 && <span className="small muted">Next: {waiting.map((s) => hostOf(s.url)).join(", ")}</span>}
      </div>
    </section>
  );
}

function StatCards({ ctx, rows }: { ctx: Ctx; rows: number }) {
  const { project, sites, runs } = ctx;
  const last = runs[0];
  const scraping = sites.filter((s) => s.last_run && ACTIVE.includes(s.last_run.status)).length;
  const complete = sites.filter((s) => isComplete(s)).length;
  return (
    <div className="stat-cards">
      <div className="stat-card highlight">
        <span className="stat-label">
          <Icon name="table" size={14} /> Rows
        </span>
        <b className="stat-value">{rows.toLocaleString()}</b>
        <span className="stat-note">{last ? `+${last.added} new · ${last.merged} merged last run` : "No scrape yet"}</span>
      </div>
      <Link to={`/app/p/${project.id}/sources`} className={`stat-card ${scraping ? "live" : ""}`}>
        <span className="stat-label">
          <Icon name="globe" size={14} /> Sources
        </span>
        <b className="stat-value">{sites.length}</b>
        <span className="stat-note">{scraping ? `${scraping} scraping now` : complete ? `${complete} complete ${complete === 1 ? "scrape" : "scrapes"}` : sites.length ? "Ready" : "Add a base site"}</span>
      </Link>
      <Link to={`/app/p/${project.id}/fields`} className="stat-card">
        <span className="stat-label">
          <Icon name="columns" size={14} /> Fields
        </span>
        <b className="stat-value">{project.fields.length}</b>
        <span className="stat-note">{project.key_fields.length ? `Checkpoint: ${project.key_fields.join(" + ")}` : "No checkpoints"}</span>
      </Link>
      <Link to={`/app/p/${project.id}/settings`} className="stat-card">
        <span className="stat-label">
          <Icon name="cpu" size={14} /> Model
        </span>
        <b className="stat-value" style={{ fontSize: 20, lineHeight: "35px" }}>
          {project.model ?? "Default"}
        </b>
        <span className="stat-note">{last ? `Last scrape ${ACTIVE.includes(last.status) ? "running" : ago(last.finished_at)}` : "Never scraped"}</span>
      </Link>
    </div>
  );
}

// ---------- sources ----------
function SourcesView({ ctx }: { ctx: Ctx }) {
  const { project, sites } = ctx;
  const toast = useToast();
  const ask = useAsk();
  const [details, setDetails] = useState<Site | null>(null);
  const act = async (path: string) => {
    try {
      await api(path, { method: "POST", body: {} });
      ctx.reload();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const remove = async (site: Site) => {
    if (!(await ask({ title: `Remove ${hostOf(site.url)}?`, message: `${site.url} is removed from this project. Rows already scraped from it stay.`, confirm: "Remove source", danger: true }))) return;
    try {
      await api(`/api/sites/${site.id}`, { method: "DELETE" });
      ctx.reload();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  if (!sites.length)
    return (
      <div className="card">
        <Empty icon="globe" title="No sources yet" text="Add the base sites to fill this table from. A complete scrape follows every page and every branch of a site.">
          <Link to={`/app/p/${project.id}/sources/new`} className="btn primary">
            <Icon name="plus" size={16} /> Add sources
          </Link>
        </Empty>
      </div>
    );
  return (
    <div className="source-grid">
      {sites.map((site) => {
        const run = site.last_run;
        const active = !!run && ACTIVE.includes(run.status);
        const percent = run?.total ? Math.min(100, Math.round((run.done / run.total) * 100)) : 0;
        return (
          <section key={site.id} className={`card source ${active ? "active" : ""}`}>
            <div className="title-row" style={{ cursor: "pointer" }} onClick={() => setDetails(site)} title="Show settings">
              <span className="favicon lg">{hostOf(site.url).slice(0, 1).toUpperCase()}</span>
              <div style={{ flex: 1 }}>
                <h3>{hostOf(site.url)}</h3>
                <span className="small muted ellipsis" style={{ display: "block" }}>
                  {site.url}
                </span>
              </div>
            </div>
            <div className="chips">
              {sourceTags(site).map((t, k) => (
                <span key={t} className={`tag ${k === 0 ? "strong" : ""}`}>
                  {t}
                </span>
              ))}
            </div>
            {run ? (
              <div className="run-box">
                {active && (
                  <div className="bar" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
                    <span style={{ width: `${Math.max(percent, 3)}%` }} />
                  </div>
                )}
                <div className="run-stats">
                  <span className={`status ${run.status}`}>
                    {runLabel(run.status)}
                    {active && run.total ? ` · ${percent}%` : ""}
                  </span>
                  <span>
                    <b>{run.added}</b> new
                  </span>
                  <span>
                    <b>{run.merged}</b> merged
                  </span>
                  {run.skipped > 0 && (
                    <span>
                      <b>{run.skipped}</b> unchanged
                    </span>
                  )}
                  {(run.failed ?? 0) > 0 && (
                    <span>
                      <b>{run.failed}</b> failed
                    </span>
                  )}
                </div>
                <div className="small muted ellipsis" title={run.message}>
                  {run.message}
                </div>
                <div className="small muted">{active ? `Started ${ago(run.started_at)}` : `Finished ${ago(run.finished_at)}`}</div>
              </div>
            ) : (
              <p className="small muted">Not scraped yet</p>
            )}
            <div className="actions" style={{ marginTop: 0 }}>
              {active ? (
                <button className="btn small" onClick={() => act(`/api/runs/${run!.id}/stop`)}>
                  <Icon name="stop" size={13} /> Stop
                </button>
              ) : (
                <button className="btn small primary" onClick={() => act(`/api/sites/${site.id}/run`)}>
                  <Icon name="play" size={13} /> {run ? "Scrape again" : "Scrape"}
                </button>
              )}
              <Link to={`/app/p/${project.id}/sources/${site.id}/edit`} className="btn small" aria-disabled={active} title={active ? "Stop the run to change its settings" : "Change address and settings"}>
                <Icon name="edit" size={13} /> Edit
              </Link>
              <button className="btn small ghost danger" disabled={active} onClick={() => remove(site)}>
                Remove
              </button>
            </div>
          </section>
        );
      })}
      <Link to={`/app/p/${project.id}/sources/new`} className="card add-tile">
        <span className="plus">
          <Icon name="plus" size={20} />
        </span>
        <b>Add sources</b>
        <span className="small muted">One or many base sites</span>
      </Link>
      {details && (
        <SiteDetails
          url={details.url}
          settings={{ ...details, depth: details.depth, link_filter: details.link_filter ?? undefined, page_pattern: details.page_pattern ?? undefined } as any}
          onClose={() => setDetails(null)}
          onEdit={() => navigate(`/app/p/${project.id}/sources/${details.id}/edit`)}
        />
      )}
    </div>
  );
}

function AddSource({ ctx }: { ctx: Ctx }) {
  const { project } = ctx;
  const toast = useToast();
  const picker = useSourcePicker();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const run = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value !== "save";
    setError("");
    const list = picker.collect();
    if (list === null) return;
    if (!list.length) return setError("Add at least one site");
    setBusy(true);
    try {
      const result = await api(`/api/tables/${project.id}/sites`, { method: "POST", body: { sources: list.map(toSource), run } });
      toast(`${plural(result.added, "source")} added${result.skipped ? `, ${result.skipped} already there` : ""}${run && result.added ? " and queued" : ""}`);
      await ctx.reload();
      navigate(`/app/p/${project.id}/sources`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="card form-grid" style={{ maxWidth: 920 }} onSubmit={submit} noValidate onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT" && e.preventDefault()}>
      <h2 title={`New rows go to ${project.name}; rows matching on the checkpoints are merged`}>Add sources</h2>
      {picker.node}
      {error && <p className="error-box">{error}</p>}
      <div className="actions" style={{ marginTop: 0 }}>
        <button className="btn primary" value="run" disabled={busy} title="Without a GPU, the model takes a minute or more per page; scraping continues with this page closed">
          <Icon name="play" size={15} /> Add and scrape
        </button>
        <button className="btn" value="save" disabled={busy} title="Add the sources without starting a scrape">
          Save
        </button>
        <Link to={`/app/p/${project.id}/sources`} className="btn ghost">
          Cancel
        </Link>
      </div>
    </form>
  );
}

function EditSource({ ctx, siteId }: { ctx: Ctx; siteId: string }) {
  const site = ctx.sites.find((s) => s.id === siteId);
  const toast = useToast();
  const [url, setUrl] = useState(site?.url ?? "");
  const [settings, setSettings] = useState<SourceSettings>(() =>
    site
      ? { mode: site.mode, depth: site.mode === "site" ? (isComplete(site) ? "all" : site.depth) : undefined, max_pages: site.max_pages, link_filter: site.link_filter ?? undefined, page_pattern: site.page_pattern ?? undefined }
      : { mode: "site", depth: "all" },
  );
  const [error, setError] = useState("");
  if (!site)
    return (
      <div className="card">
        <Empty icon="alert" title="That source is gone">
          <Link to={`/app/p/${ctx.project.id}/sources`} className="btn">
            Back to sources
          </Link>
        </Empty>
      </div>
    );
  const active = !!site.last_run && ACTIVE.includes(site.last_run.status);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const run = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value === "run";
    setError("");
    const clean = normalUrl(url);
    if (!clean) return setError("Enter a web address, like https://example.com/");
    try {
      await api(`/api/sites/${site.id}`, { method: "PATCH", body: { url: clean, ...settings } });
      if (run) await api(`/api/sites/${site.id}/run`, { method: "POST", body: {} });
      toast(run ? "Saved, scraping now" : "Source saved");
      await ctx.reload();
      navigate(`/app/p/${ctx.project.id}/sources`);
    } catch (err) {
      setError((err as Error).message);
    }
  };
  return (
    <form className="card form-grid" style={{ maxWidth: 920 }} onSubmit={submit} noValidate onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT" && e.preventDefault()}>
      <div className="title-row">
        <span className="favicon lg">{hostOf(site.url).slice(0, 1).toUpperCase()}</span>
        <div>
          <h2>Edit {hostOf(site.url)}</h2>
          <div className="chips" style={{ marginTop: 6 }}>
            {sourceTags(site).map((t, k) => (
              <span key={t} className={`tag ${k === 0 ? "strong" : ""}`}>
                {t}
              </span>
            ))}
          </div>
        </div>
      </div>
      {active && <p className="note">This source is scraping now. Stop it to change its settings.</p>}
      <label className="field">
        Site address
        <div className="input-wrap">
          <Icon name="globe" size={16} />
          <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} autoComplete="off" spellCheck={false} />
        </div>
      </label>
      <SourceSettingsForm value={settings} onChange={setSettings} />
      {error && <p className="error-box">{error}</p>}
      <div className="actions" style={{ marginTop: 0 }}>
        <button className="btn primary" value="save" disabled={active}>
          Save changes
        </button>
        <button className="btn" value="run" disabled={active}>
          <Icon name="play" size={14} /> Save and scrape
        </button>
        <Link to={`/app/p/${ctx.project.id}/sources`} className="btn ghost">
          Cancel
        </Link>
      </div>
    </form>
  );
}

// ---------- the JSON model (schema) ----------
function FieldsView({ ctx }: { ctx: Ctx }) {
  const { project } = ctx;
  const toast = useToast();
  const [props, setProps] = useState<Prop[]>(() => propsFromSchema(project.schema as JsonSchema, project.key_fields));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    const schema = schemaFromProps(props);
    if (!Object.keys(schema.properties ?? {}).length) return setError("Add at least one property");
    setBusy(true);
    try {
      const saved = await api(`/api/tables/${project.id}`, { method: "PATCH", body: { schema, key_fields: checkpointsOf(props), renames: renamesOf(props) } });
      toast(saved.folded ? `Saved: ${plural(saved.folded, "row")} merged under the new checkpoints` : "JSON model saved");
      await ctx.reload();
      navigate(`/app/p/${project.id}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="card form-grid" style={{ maxWidth: 1100 }} onSubmit={submit} noValidate onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT" && e.preventDefault()}>
      <SchemaEditor props={props} setProps={setProps} />
      {error && <p className="error-box">{error}</p>}
      <div className="actions" style={{ marginTop: 0 }}>
        <button className="btn primary" disabled={busy}>
          Save JSON model
        </button>
        <Link to={`/app/p/${project.id}`} className="btn ghost">
          Cancel
        </Link>
      </div>
    </form>
  );
}
