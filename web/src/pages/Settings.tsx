import { useEffect, useState } from "react";
import { api, ApiKey } from "../lib/api";
import { ago } from "../lib/format";
import { Link } from "../lib/router";
import { Icon } from "../ui/icons";
import { CopyButton, Empty, Modal, useAsk, useToast } from "../ui/kit";
import { CodeWindow } from "../ui/code";
import { ModelSelect } from "./parts";
import type { Ctx } from "./Project";

export function Settings({ ctx }: { ctx: Ctx }) {
  const { project } = ctx;
  const toast = useToast();
  const [model, setModel] = useState<string | null>(project.model);
  const dirty = (model ?? null) !== (project.model ?? null);
  const saveModel = async () => {
    try {
      await api(`/api/tables/${project.id}`, { method: "PATCH", body: { model } });
      toast(model ? `This project now uses ${model}` : "This project now uses the app default");
      ctx.reload();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  return (
    <div className="stack" style={{ maxWidth: 1100 }}>
      <Keys projectId={project.id} />
      <Usage projectName={project.name} />
      <Push projectId={project.id} />
      <section className="card form-grid">
        <div className="card-head" style={{ margin: 0 }}>
          <div>
            <span className="label">Model</span>
            <p className="small muted" style={{ marginTop: 4 }}>
              The Ollama model that fills this project's JSON model, for scrapes and for API calls with its keys. <Link to="/app/models">See models</Link>
            </p>
          </div>
          <button className="btn primary small" disabled={!dirty} onClick={saveModel}>
            Save model
          </button>
        </div>
        <ModelSelect value={model} onChange={setModel} />
      </section>
    </div>
  );
}

type PushStatus = { at: string; reason: string; ok: boolean; sent: number; created: number; updated: number; held: number; skipped: number; failed: number; error: string | null };
type PushInfo = {
  url: string | null;
  has_key: boolean;
  key_hint: string | null;
  status: PushStatus | null;
  pending: number;
  in_destination: { new: number; already: number; maybe: number };
  next_retry_at: string | null;
};

// Push: rows go to another app, like Finders' ingest API, while a scrape runs and whenever they
// change; failed sends are retried. The key is kept on the server and never shown again.
function Push({ projectId }: { projectId: string }) {
  const toast = useToast();
  const [info, setInfo] = useState<PushInfo | null>(null);
  const [url, setUrl] = useState("");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState<"save" | "send" | null>(null);
  const load = () =>
    api<PushInfo>(`/api/tables/${projectId}/push`)
      .then((next) => {
        setInfo(next);
        setUrl(next.url ?? "");
      })
      .catch((e) => toast((e as Error).message, "error"));
  useEffect(() => void load(), [projectId]);
  // Rows are sent during scrapes, so keep the numbers current.
  useEffect(() => {
    const timer = setInterval(() => {
      api<PushInfo>(`/api/tables/${projectId}/push`).then(setInfo).catch(() => {});
    }, 15000);
    return () => clearInterval(timer);
  }, [projectId]);

  const dirty = (url.trim() || null) !== (info?.url ?? null) || key.trim() !== "";
  const save = async (clearKey = false) => {
    setBusy("save");
    try {
      const next = await api<PushInfo>(`/api/tables/${projectId}/push`, { method: "PATCH", body: { url: url.trim() || null, ...(key.trim() ? { key: key.trim() } : {}), ...(clearKey ? { clear_key: true } : {}) } });
      setInfo(next);
      setKey("");
      toast(next.url ? "Rows will be sent as they are scraped" : "Sending is off");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  };
  const send = async () => {
    setBusy("send");
    try {
      const next = await api<PushInfo>(`/api/tables/${projectId}/push`, { method: "POST" });
      setInfo(next);
      const s = next.status;
      if (s?.ok) toast(`Sent ${s.sent} rows: ${s.created} new, ${s.updated} updated, ${s.held} for review`);
      else toast(s?.error ?? "Sending failed", "error");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  };
  const s = info?.status;
  return (
    <section className="card form-grid">
      <div className="card-head" style={{ margin: 0 }}>
        <div>
          <span className="label">Send rows to an app</span>
          <p className="small muted" style={{ marginTop: 4 }}>
            Rows are sent here as they are scraped and whenever they change; a failed send is tried again. For Finders: Scrape Studio → Import → Connect Sharkcrawl gives the address and key.
          </p>
        </div>
      </div>
      <div className="push-grid">
        <label className="field">
          Address
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://finders.example.com/api/ingest/scholarships" spellCheck={false} />
        </label>
        <label className="field">
          Key
          <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={info?.has_key ? `${info.key_hint} saved; type to replace` : "fik_…"} autoComplete="off" spellCheck={false} />
        </label>
      </div>
      <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
        <button className="btn primary small" disabled={!dirty || busy !== null} onClick={() => save()}>
          {busy === "save" ? "Saving…" : "Save"}
        </button>
        <button className="btn small" disabled={!info?.url || dirty || busy !== null} onClick={send} title={dirty ? "Save first" : undefined}>
          <Icon name="upload" size={14} /> {busy === "send" ? "Sending…" : "Send all rows now"}
        </button>
        {info?.has_key && (
          <button className="btn small ghost danger" disabled={busy !== null} onClick={() => save(true)}>
            Remove key
          </button>
        )}
      </div>
      {info?.url && (
        <p className="small muted">
          <b>{info.pending}</b> {info.pending === 1 ? "row" : "rows"} waiting to be sent
          {info.next_retry_at ? ` · next try ${new Date(info.next_retry_at).toLocaleTimeString()}` : ""}
          {info.in_destination.new + info.in_destination.already + info.in_destination.maybe > 0 && (
            <>
              {" "}
              · when sent, <b>{info.in_destination.new}</b> were new to it, <b>{info.in_destination.already}</b> it already had (sent as updates)
              {info.in_destination.maybe ? <>, <b>{info.in_destination.maybe}</b> close matches for review</> : null}
            </>
          )}
        </p>
      )}
      {s && (
        <p className={`small ${s.ok ? "muted" : "error-text"}`}>
          {s.ok ? (
            <>
              Last sent {ago(s.at)} ({s.reason}): <b>{s.sent}</b> rows · {s.created} new · {s.updated} updated · {s.held} for review{s.skipped + s.failed ? ` · ${s.skipped + s.failed} not saved` : ""}
            </>
          ) : (
            <>
              Last send failed {ago(s.at)}: {s.error}
            </>
          )}
        </p>
      )}
    </section>
  );
}

function Keys({ projectId }: { projectId: string }) {
  const toast = useToast();
  const ask = useAsk();
  const [keys, setKeys] = useState<ApiKey[] | null>(null);
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<ApiKey | null>(null);
  const [editing, setEditing] = useState<ApiKey | null>(null);
  const load = () => api<ApiKey[]>(`/api/tables/${projectId}/keys`).then(setKeys);
  useEffect(() => void load(), [projectId]);

  const create = async () => {
    try {
      const key = await api<ApiKey>(`/api/tables/${projectId}/keys`, { method: "POST", body: { name: name.trim() || "API key" } });
      setFresh(key);
      setName("");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const revoke = async (k: ApiKey) => {
    if (!(await ask({ title: `Revoke ${k.name}?`, message: "Apps using this key stop working right away. This cannot be undone.", confirm: "Revoke key", danger: true }))) return;
    await api(`/api/keys/${k.id}/revoke`, { method: "POST", body: {} });
    toast(`Revoked ${k.name}`);
    load();
  };

  return (
    <section className="card flush">
      <div className="card-head pad">
        <div>
          <span className="label">API keys</span>
          <p className="small muted" style={{ marginTop: 4 }}>
            Give an app a key and this server's address, and use it with the Sharkcrawl SDK or plain HTTP. The key uses this project's model and JSON model.
          </p>
        </div>
      </div>
      <div className="key-create">
        <label className="field grow">
          New key name
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Finders website" maxLength={60} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), create())} />
        </label>
        <button className="btn primary" onClick={create}>
          <Icon name="key" size={15} /> Create key
        </button>
      </div>
      {fresh?.key && (
        <div style={{ padding: "16px 20px 0" }}>
          <div className="key-reveal" role="status">
            <b>
              <Icon name="check" size={15} /> {fresh.name} created. Copy it now; it won't be shown again.
            </b>
            <code>{fresh.key}</code>
            <div className="actions" style={{ marginTop: 0 }}>
              <CopyButton text={fresh.key} label="Copy key" />
              <button className="btn small ghost" onClick={() => setFresh(null)}>
                Done
              </button>
            </div>
          </div>
        </div>
      )}
      {keys && !keys.length ? (
        <Empty icon="key" title="No keys yet" text="Create one for each app that should use this project." />
      ) : (
        <div className="table-scroll" style={{ maxHeight: "none", marginTop: 12 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th className="plain">Key</th>
                <th className="plain">Credits this month</th>
                <th className="plain">Tokens</th>
                <th className="plain">Limits</th>
                <th className="plain">Last used</th>
                <th className="plain">Status</th>
                <th className="plain x" />
              </tr>
            </thead>
            <tbody>
              {(keys ?? []).map((k) => (
                <tr key={k.id} style={{ cursor: "default" }}>
                  <td className="first">
                    {k.name}
                    <div>
                      <code>{k.prefix}…</code>
                    </div>
                  </td>
                  <td>
                    <b className="mono">{(k.month?.credits ?? 0).toLocaleString()}</b>
                    {k.credit_limit != null && <span className="muted"> / {k.credit_limit.toLocaleString()}</span>}
                    {k.credit_limit != null && (
                      <div className="bar" style={{ marginTop: 6 }}>
                        <span style={{ width: `${Math.min(100, ((k.month?.credits ?? 0) / Math.max(1, k.credit_limit)) * 100)}%` }} />
                      </div>
                    )}
                  </td>
                  <td className="mono">{(k.month?.tokens ?? 0).toLocaleString()}</td>
                  <td className="small">
                    {k.credit_limit != null ? `${k.credit_limit.toLocaleString()} credits/mo` : "No credit limit"}
                    <div className="muted">{k.rate_limit != null ? `${k.rate_limit} requests/min` : "Default rate"}</div>
                  </td>
                  <td>{k.last_used_at ? ago(k.last_used_at) : <span className="none">never</span>}</td>
                  <td>{k.revoked_at ? <span className="chip bad">Revoked</span> : <span className="chip ok">Active</span>}</td>
                  <td className="x" style={{ whiteSpace: "nowrap" }}>
                    {!k.revoked_at && (
                      <>
                        <button className="btn small ghost" onClick={() => setEditing(k)}>
                          Limits
                        </button>
                        <button className="btn small ghost danger" onClick={() => revoke(k)}>
                          Revoke
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <LimitsDialog apiKey={editing} onClose={() => setEditing(null)} onSaved={load} />}
    </section>
  );
}

export function LimitsDialog({ apiKey, onClose, onSaved }: { apiKey: ApiKey; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [credits, setCredits] = useState(apiKey.credit_limit != null ? String(apiKey.credit_limit) : "");
  const [rate, setRate] = useState(apiKey.rate_limit != null ? String(apiKey.rate_limit) : "");
  const save = async () => {
    try {
      await api(`/api/keys/${apiKey.id}`, { method: "PATCH", body: { credit_limit: credits.trim() === "" ? null : Number(credits), rate_limit: rate.trim() === "" ? null : Number(rate) } });
      toast(`Limits saved for ${apiKey.name}`);
      onSaved();
      onClose();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  return (
    <Modal onClose={onClose} label={`Limits for ${apiKey.name}`}>
      <span className="label">Limits</span>
      <h2>{apiKey.name}</h2>
      <label className="field" style={{ marginTop: 10 }}>
        Monthly credits
        <input type="number" min={0} value={credits} onChange={(e) => setCredits(e.target.value)} placeholder="Unlimited" />
      </label>
      <label className="field">
        Requests per minute
        <input type="number" min={1} value={rate} onChange={(e) => setRate(e.target.value)} placeholder="Server default" />
      </label>
      <p className="small muted">Leave empty for no limit. Over the credit limit, calls get 402; over the rate, 429.</p>
      <div className="actions end">
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
        <button className="btn primary" onClick={save}>
          Save limits
        </button>
      </div>
    </Modal>
  );
}

function Usage({ projectName }: { projectName: string }) {
  const base = location.origin;
  const js = `import Sharkcrawl from "./sharkcrawl.mjs"; // ${base}/sdk/sharkcrawl.mjs

const shark = new Sharkcrawl({
  apiKey: process.env.SHARKCRAWL_API_KEY, // sc-…
  baseUrl: "${base}",
});

// One page, filled with this project's JSON model
const doc = await shark.scrape("https://example.org/item", {
  formats: ["markdown", "json"],
});
console.log(doc.json);

// A whole site (waits until done)
const site = await shark.crawl("https://example.org", { limit: 50 });

// Or the project's own table
const { rows } = await shark.project.rows({ limit: 20 });`;
  const py = `from sharkcrawl import Sharkcrawl  # ${base}/sdk/sharkcrawl.py

shark = Sharkcrawl(api_key="sc-…", base_url="${base}")

doc = shark.scrape("https://example.org/item", formats=["markdown", "json"])
print(doc["json"])

rows = shark.project.rows(limit=20)["rows"]`;
  const get = `# Download the SDKs from this server
curl -O ${base}/sdk/sharkcrawl.mjs
curl -O ${base}/sdk/sharkcrawl.d.ts
curl -O ${base}/sdk/sharkcrawl.py`;
  const curl = `curl -X POST ${base}/v2/scrape \\
  -H "Authorization: Bearer sc-…" \\
  -H "Content-Type: application/json" \\
  -d '{ "url": "https://example.org/item", "formats": ["markdown", { "type": "json" }] }'`;
  return (
    <section className="card form-grid">
      <div>
        <span className="label">Use it from your app</span>
        <p className="small muted" style={{ marginTop: 4 }}>
          Download the SDK from this server, or call it with plain HTTP. Without a schema, JSON uses {projectName}'s JSON model. <Link to="/app/docs">API reference</Link>
        </p>
      </div>
      <CodeWindow
        files={[
          { name: "scrape.ts", lang: "ts", code: js },
          { name: "scrape.py", lang: "py", code: py },
          { name: "install.sh", lang: "sh", code: get },
          { name: "terminal", lang: "sh", code: curl },
        ]}
      />
    </section>
  );
}
