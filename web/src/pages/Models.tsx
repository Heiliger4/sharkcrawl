import { useEffect, useState } from "react";
import { api, CatalogGroup, CatalogModel, Model, Pull } from "../lib/api";
import { ago, bytes } from "../lib/format";
import { isAdmin, refreshHealth } from "../lib/store";
import { Icon } from "../ui/icons";
import { Empty, useAsk, usePoll, useToast } from "../ui/kit";

type Data = { installed: Model[]; default: string; suggested: CatalogModel[]; catalog: CatalogGroup[]; pulls: Pull[]; error: string | null };

export function Models() {
  const toast = useToast();
  const ask = useAsk();
  const [data, setData] = useState<Data | null>(null);
  const [name, setName] = useState("");
  const load = () => api<Data>("/api/models").then(setData).catch((e) => toast(e.message, "error"));
  useEffect(() => void load(), []);
  const downloading = data?.pulls.some((p) => p.status === "downloading") ?? false;
  usePoll(load, 1500, downloading);
  useEffect(() => {
    if (!downloading && data) refreshHealth();
  }, [downloading]);

  const has = (n: string) => data?.installed.some((m) => m.name === n || m.name === `${n}:latest`);
  const pull = async (model: string) => {
    const clean = model.trim();
    if (!clean) return;
    try {
      await api("/api/models/pull", { method: "POST", body: { name: clean } });
      toast(`Downloading ${clean}`, "info");
      setName("");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const cancel = async (p: Pull) => {
    if (!(await ask({ title: `Cancel ${p.name}?`, message: "The download stops. What was already downloaded is kept, so downloading it again picks up where it left off.", confirm: "Cancel download", cancel: "Keep downloading", danger: true }))) return;
    try {
      await api("/api/models/pull/cancel", { method: "POST", body: { name: p.name } });
      toast(`Cancelled ${p.name}`);
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const dismiss = async (p: Pull) => {
    await api("/api/models/pull/dismiss", { method: "POST", body: { name: p.name } }).catch(() => {});
    load();
  };
  const makeDefault = async (model: string) => {
    await api("/api/settings", { method: "PATCH", body: { default_model: model } });
    toast(`${model} is now the default`);
    load();
    refreshHealth();
  };
  const remove = async (m: Model) => {
    if (!(await ask({ title: `Delete ${m.name}?`, message: `Frees ${bytes(m.size)}. Projects can't use it until it is downloaded again.`, confirm: "Delete model", danger: true }))) return;
    try {
      await api(`/api/models/${encodeURIComponent(m.name)}`, { method: "DELETE" });
      toast(`Deleted ${m.name}`);
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  if (!data) return <p className="muted">Loading…</p>;
  const admin = isAdmin();
  const pulls = data.pulls.filter((p) => p.status !== "done" || !has(p.name));

  return (
    <div className="stack" style={{ maxWidth: 1000 }}>
      <div className="page-head">
        <div>
          <h1>Models</h1>
          <p className="sub">Ollama models on this server. Each project can pick one; the rest use the default.</p>
        </div>
      </div>
      {data.error && <p className="error-box">Ollama is not reachable: {data.error}</p>}

      {!admin && <p className="note">Only an admin can download or remove models. You can pick any installed model for your projects.</p>}
      {admin && (
      <section className="card form-grid">
        <h2>Download a model</h2>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <label className="field grow" title="Any name from ollama.com/library, with a size tag">
            Model name
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="qwen2.5:7b" onKeyDown={(e) => e.key === "Enter" && pull(name)} spellCheck={false} />
          </label>
          <button className="btn primary" onClick={() => pull(name)} disabled={!name.trim()}>
            <Icon name="download" size={15} /> Download
          </button>
        </div>
        {pulls.length > 0 && (
          <div className="form-grid" style={{ gap: 10 }}>
            {pulls.map((p) => (
              <div key={p.name} className="run-box">
                <div className="pull-head">
                  <code>{p.name}</code>
                  <span className={`status ${p.status === "error" ? "error" : p.status === "done" ? "done" : p.status === "cancelled" ? "stopped" : "running"}`}>
                    {p.status === "error" ? "Failed" : p.status === "done" ? "Done" : p.status === "cancelled" ? "Cancelled" : `${p.percent}%`}
                  </span>
                  <span className="spacer" />
                  {p.status === "downloading" ? (
                    <button className="btn small ghost danger" onClick={() => cancel(p)}>
                      <Icon name="x" size={14} /> Cancel
                    </button>
                  ) : (
                    <>
                      {p.status !== "done" && (
                        <button className="btn small" onClick={() => pull(p.name)}>
                          <Icon name="download" size={14} /> {p.status === "cancelled" ? "Resume" : "Retry"}
                        </button>
                      )}
                      <button className="icon-btn ghost" aria-label={`Dismiss ${p.name}`} title="Dismiss" onClick={() => dismiss(p)}>
                        <Icon name="x" size={15} />
                      </button>
                    </>
                  )}
                </div>
                {p.status === "downloading" && (
                  <div className="bar">
                    <span style={{ width: `${Math.max(p.percent, 2)}%` }} />
                  </div>
                )}
                <span className="small muted">
                  {p.message}
                  {p.total ? ` · ${bytes(p.completed)} of ${bytes(p.total)}` : ""}
                </span>
              </div>
            ))}
          </div>
        )}
        <Catalog data={data} has={has} pull={pull} />
      </section>
      )}

      <section className="card flush">
        <div className="card-head pad">
          <h2>Installed</h2>
          <span className="small muted">{data.installed.length} models</span>
        </div>
        {data.installed.length ? (
          <div style={{ marginTop: 6 }}>
            {data.installed.map((m) => {
              const isDefault = m.name === data.default || m.name === `${data.default}:latest`;
              return (
                <div key={m.name} className="model-row">
                  <span className="model-icon">
                    <Icon name="cpu" size={18} />
                  </span>
                  <div className="grow">
                    <span className="name">{m.name}</span>
                    <span className="small muted">
                      {[m.parameters, m.quantization, m.family, bytes(m.size)].filter(Boolean).join(" · ")} · updated {ago(m.modified_at)}
                    </span>
                  </div>
                  {!admin ? (
                    isDefault ? <span className="chip key">Default</span> : null
                  ) : m.embedding ? (
                    <span className="chip" title="Turns text into numbers; it cannot fill fields">Embeddings</span>
                  ) : isDefault ? (
                    <span className="chip key">Default</span>
                  ) : (
                    <button className="btn small" onClick={() => makeDefault(m.name)}>
                      Make default
                    </button>
                  )}
                  {admin && (
                    <button className="icon-btn ghost" aria-label={`Delete ${m.name}`} title="Delete model" onClick={() => remove(m)}>
                      <Icon name="trash" size={15} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <Empty icon="cpu" title="No models yet" text="Download one above. qwen2.5:7b is a good start." />
        )}
      </section>
    </div>
  );
}

function Catalog({ data, has, pull }: { data: Data; has: (n: string) => boolean | undefined; pull: (n: string) => void }) {
  const [q, setQ] = useState("");
  const [family, setFamily] = useState("Recommended");
  const groups: CatalogGroup[] = [{ family: "Recommended", by: "Best for filling fields", models: data.suggested }, ...data.catalog];
  const needle = q.trim().toLowerCase();
  const shown = groups
    .filter((g) => (needle ? g.family !== "Recommended" : family === "All" || g.family === family))
    .map((g) => ({ ...g, models: g.models.filter((m) => !needle || `${m.name} ${m.note} ${g.family}`.toLowerCase().includes(needle)) }))
    .filter((g) => g.models.length);
  return (
    <div className="form-grid">
      <div className="catalog-tools">
        <div className="search" style={{ maxWidth: 320 }}>
          <Icon name="search" size={16} />
          <input type="search" placeholder="Search models…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search models" />
        </div>
        <div className="variant" role="tablist" aria-label="Family">
          {["Recommended", "All", ...data.catalog.map((g) => g.family)].map((f) => (
            <button key={f} className={!needle && family === f ? "on" : ""} onClick={() => (setQ(""), setFamily(f))}>
              {f}
            </button>
          ))}
        </div>
      </div>
      {shown.map((g) => (
        <div key={g.family} className="catalog-group">
          <span className="label">
            {g.family} <span style={{ color: "var(--faint)" }}>· {g.by}</span>
          </span>
          <div className="suggest-grid">
            {g.models.map((m) => (
              <CatalogCard key={m.name} model={m} has={has} pull={pull} />
            ))}
          </div>
        </div>
      ))}
      {!shown.length && <p className="muted">No match. Type the exact name from ollama.com/library above to download any other model.</p>}
      <p className="small muted">Sizes are approximate downloads. Any model from ollama.com/library works: type its name above.</p>
    </div>
  );
}

function CatalogCard({ model, has, pull }: { model: CatalogModel; has: (n: string) => boolean | undefined; pull: (n: string) => void }) {
  const [base, tag] = model.name.split(":");
  const [size, setSize] = useState(tag);
  const name = `${base}:${size}`;
  const installed = has(name);
  return (
    <div className={`suggest ${installed ? "have" : ""}`} style={{ cursor: "default" }}>
      <span style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
        <span className="name">{name}</span>
        <span className="small muted">{size === tag ? model.size : ""}</span>
      </span>
      <span className="small muted">{model.note}</span>
      {model.sizes.length > 1 && (
        <div className="variant" aria-label="Size">
          {model.sizes.map((s) => (
            <button key={s} className={s === size ? "on" : ""} onClick={() => setSize(s)}>
              {s}
            </button>
          ))}
        </div>
      )}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 4 }}>
        {model.recommended ? <span className="rec">Recommended</span> : <span />}
        {installed ? (
          <span className="chip ok">Installed</span>
        ) : (
          <button className="btn small" onClick={() => pull(name)}>
            <Icon name="download" size={14} /> Download
          </button>
        )}
      </div>
    </div>
  );
}
