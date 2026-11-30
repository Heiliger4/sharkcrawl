import { FormEvent, useEffect, useState } from "react";
import { AdminKey, AdminProject, AdminUser, api, ApiKey } from "../lib/api";
import { ago, plural } from "../lib/format";
import { Link } from "../lib/router";
import { getMe } from "../lib/store";
import { Icon } from "../ui/icons";
import { CopyButton, Empty, Menu, Modal, useAsk, useToast } from "../ui/kit";
import { LimitsDialog } from "./Settings";
import { Seg } from "./parts";

type Tab = "projects" | "users" | "keys" | "settings";

export function Admin() {
  const [tab, setTab] = useState<Tab>("projects");
  return (
    <>
      <div className="page-head">
        <div>
          <span className="label">Admin</span>
          <h1 style={{ marginTop: 8 }}>Everything on this server</h1>
          <p className="sub">Users, every project with its API keys, and who can sign up.</p>
        </div>
        <Seg
          value={tab}
          onChange={(v) => setTab(v as Tab)}
          options={[
            { value: "projects", label: "Projects & keys", icon: "table" },
            { value: "users", label: "Users", icon: "home" },
            { value: "keys", label: "All keys", icon: "key" },
            { value: "settings", label: "Settings", icon: "shield" },
          ]}
        />
      </div>
      <div style={{ maxWidth: 1200 }}>
        {tab === "projects" && <ProjectsAndKeys />}
        {tab === "users" && <Users />}
        {tab === "keys" && <AllKeys />}
        {tab === "settings" && <SettingsTab />}
      </div>
    </>
  );
}

// ---------- every project, its owner, and the keys that belong to it ----------
function ProjectsAndKeys() {
  const toast = useToast();
  const ask = useAsk();
  const [projects, setProjects] = useState<AdminProject[] | null>(null);
  const [q, setQ] = useState("");
  const [fresh, setFresh] = useState<ApiKey | null>(null);
  const [editing, setEditing] = useState<AdminKey | null>(null);
  const load = () => api<AdminProject[]>("/api/admin/projects").then(setProjects).catch((e) => toast(e.message, "error"));
  useEffect(() => void load(), []);

  const revoke = async (k: AdminKey, project: string) => {
    if (!(await ask({ title: `Revoke ${k.name}?`, message: `Apps using this key for ${project} stop working right away. This cannot be undone.`, confirm: "Revoke key", danger: true }))) return;
    await api(`/api/keys/${k.id}/revoke`, { method: "POST", body: {} });
    toast(`Revoked ${k.name}`);
    load();
  };
  const create = async (p: AdminProject) => {
    const key = await api<ApiKey>(`/api/tables/${p.id}/keys`, { method: "POST", body: { name: "Admin key" } });
    setFresh(key);
    load();
  };

  if (!projects) return <p className="muted">Loading…</p>;
  const needle = q.trim().toLowerCase();
  const shown = projects.filter((p) => !needle || `${p.name} ${p.owner ?? ""} ${p.keys.map((k) => k.name).join(" ")}`.toLowerCase().includes(needle));
  const totalKeys = projects.reduce((n, p) => n + p.keys.filter((k) => !k.revoked_at).length, 0);

  return (
    <div className="stack">
      <div className="stat-cards">
        <Stat label="Projects" value={projects.length} />
        <Stat label="Active keys" value={totalKeys} />
        <Stat label="Owners" value={new Set(projects.map((p) => p.owner_id)).size} />
        <Stat label="Rows" value={projects.reduce((n, p) => n + p.rows, 0)} />
      </div>
      {fresh?.key && <KeyReveal apiKey={fresh} onDone={() => setFresh(null)} />}
      {editing && <LimitsDialog apiKey={editing} onClose={() => setEditing(null)} onSaved={load} />}
      <div className="search" style={{ maxWidth: 420 }}>
        <Icon name="search" size={16} />
        <input type="search" placeholder="Search projects, owners, keys…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search projects" />
      </div>
      {!shown.length && <div className="card"><Empty icon="table" title={needle ? "Nothing matches" : "No projects yet"} /></div>}
      {shown.map((p) => (
        <section key={p.id} className="card flush admin-project">
          <div className="admin-project-head">
            <span className="favicon lg">{p.name.slice(0, 1).toUpperCase()}</span>
            <div className="grow" style={{ minWidth: 0 }}>
              <Link to={`/app/p/${p.id}`} className="project-title">
                {p.name}
              </Link>
              <div className="small muted">
                Owner <b style={{ color: "var(--text)" }}>{p.owner ?? "nobody"}</b> · {plural(p.rows, "row")} · {plural(p.sources, "source")} · {p.model ?? "default model"} · created {ago(p.created_at)}
              </div>
            </div>
            <span className="chip">{plural(p.keys.filter((k) => !k.revoked_at).length, "active key")}</span>
            <button className="btn small" onClick={() => create(p)}>
              <Icon name="plus" size={14} /> Key
            </button>
          </div>
          {p.keys.length ? (
            <table className="data-table keys-table">
              <thead>
                <tr>
                  <th className="plain">Key name</th>
                  <th className="plain">Key</th>
                  <th className="plain">Requests</th>
                  <th className="plain">Credits this month</th>
                  <th className="plain">Last used</th>
                  <th className="plain">Status</th>
                  <th className="plain x" />
                </tr>
              </thead>
              <tbody>
                {p.keys.map((k) => (
                  <tr key={k.id} style={{ cursor: "default" }}>
                    <td className="first">{k.name}</td>
                    <td>
                      <code>{k.prefix}…</code>
                    </td>
                    <td className="mono">{k.request_count.toLocaleString()}</td>
                    <td>
                      <b className="mono">{(k.month?.credits ?? 0).toLocaleString()}</b>
                      <span className="muted small">{k.credit_limit != null ? ` / ${k.credit_limit.toLocaleString()}` : ""}</span>
                    </td>
                    <td>{k.last_used_at ? ago(k.last_used_at) : <span className="none">never</span>}</td>
                    <td>{k.revoked_at ? <span className="chip bad">Revoked</span> : <span className="chip ok">Active</span>}</td>
                    <td className="x" style={{ whiteSpace: "nowrap" }}>
                      {!k.revoked_at && (
                        <>
                          <button className="btn small ghost" onClick={() => setEditing(k)}>
                            Limits
                          </button>
                          <button className="btn small ghost danger" onClick={() => revoke(k, p.name)}>
                            Revoke
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="small muted" style={{ padding: "12px 20px" }}>
              No API keys for this project.
            </p>
          )}
        </section>
      ))}
    </div>
  );
}

// ---------- users ----------
function Users() {
  const toast = useToast();
  const ask = useAsk();
  const me = getMe();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"user" | "admin">("user");
  const [limitFor, setLimitFor] = useState<AdminUser | null>(null);
  const load = () => api<AdminUser[]>("/api/admin/users").then(setUsers).catch((e) => toast(e.message, "error"));
  useEffect(() => void load(), []);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api("/api/admin/users", { method: "POST", body: { username: name, password, role } });
      toast(`Added ${name}`);
      setName("");
      setPassword("");
      load();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };
  const patch = async (u: AdminUser, body: object, done: string) => {
    try {
      await api(`/api/admin/users/${u.id}`, { method: "PATCH", body });
      toast(done);
      load();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };
  const remove = async (u: AdminUser) => {
    if (!(await ask({ title: `Delete ${u.username}?`, message: `Their ${plural(u.projects, "project")}, all rows and ${plural(u.keys, "API key")} are deleted for good. This cannot be undone.`, confirm: "Delete user", danger: true }))) return;
    try {
      const r = await api(`/api/admin/users/${u.id}`, { method: "DELETE" });
      toast(`Deleted ${u.username} and ${plural(r.projects_deleted, "project")}`);
      load();
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  return (
    <div className="stack">
      <form className="card key-create" style={{ borderRadius: "var(--r)" }} onSubmit={add}>
        <label className="field grow">
          New user
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="username" minLength={3} maxLength={40} required />
        </label>
        <label className="field grow">
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="at least 10 characters" autoComplete="new-password" required />
        </label>
        <label className="field" style={{ flex: "0 0 140px" }}>
          Role
          <select value={role} onChange={(e) => setRole(e.target.value as "user" | "admin")}>
            <option value="user">Member</option>
            <option value="admin">Admin</option>
          </select>
        </label>
        <button className="btn primary">
          <Icon name="plus" size={15} /> Add user
        </button>
      </form>
      <section className="card flush">
        <table className="data-table">
          <thead>
            <tr>
              <th className="plain">User</th>
              <th className="plain">Role</th>
              <th className="plain">Projects</th>
              <th className="plain">Active keys</th>
              <th className="plain">Credits this month</th>
              <th className="plain">Last sign-in</th>
              <th className="plain">Joined</th>
              <th className="plain">Status</th>
              <th className="plain x" />
            </tr>
          </thead>
          <tbody>
            {(users ?? []).map((u) => (
              <tr key={u.id} style={{ cursor: "default" }}>
                <td className="first">
                  {u.username}
                  {u.id === me?.id && <span className="small muted"> · you</span>}
                </td>
                <td>{u.role === "admin" ? <span className="chip key">Admin</span> : <span className="chip">Member</span>}</td>
                <td className="mono">{u.projects}</td>
                <td className="mono">{u.keys}</td>
                <td>
                  <b className="mono">{u.month.credits.toLocaleString()}</b>
                  <span className="muted small">{u.credit_limit != null ? ` / ${u.credit_limit.toLocaleString()}` : " · no limit"}</span>
                </td>
                <td>{u.last_login_at ? ago(u.last_login_at) : <span className="none">never</span>}</td>
                <td>{ago(u.created_at)}</td>
                <td>{u.disabled ? <span className="chip bad">Disabled</span> : <span className="chip ok">Active</span>}</td>
                <td className="x">
                  {(
                    <Menu
                      label={`Options for ${u.username}`}
                      items={[
                        { label: "Monthly credit limit", icon: "bolt", note: u.credit_limit != null ? `Now ${u.credit_limit.toLocaleString()}` : "Now unlimited", onSelect: () => setLimitFor(u) },
                        ...(u.id === me?.id ? [] : ([
                        u.role === "admin"
                          ? { label: "Make member", icon: "home", onSelect: () => patch(u, { role: "user" }, `${u.username} is now a member`) }
                          : { label: "Make admin", icon: "shield", note: "Sees and manages everything", onSelect: () => patch(u, { role: "admin" }, `${u.username} is now an admin`) },
                        u.disabled
                          ? { label: "Enable", icon: "check", onSelect: () => patch(u, { disabled: false }, `${u.username} can sign in again`) }
                          : { label: "Disable", icon: "stop", note: "Signs them out; their API keys keep working", onSelect: () => patch(u, { disabled: true }, `${u.username} is disabled`) },
                        "-",
                        { label: "Delete user", icon: "trash", danger: true, note: "With their projects and keys", onSelect: () => remove(u) },
                      ] as const)),
                      ]}
                    />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      {limitFor && <UserLimit user={limitFor} onClose={() => setLimitFor(null)} onSaved={load} />}
    </div>
  );
}

function UserLimit({ user, onClose, onSaved }: { user: AdminUser; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [value, setValue] = useState(user.credit_limit != null ? String(user.credit_limit) : "");
  const save = async () => {
    await api(`/api/admin/users/${user.id}`, { method: "PATCH", body: { credit_limit: value.trim() === "" ? null : Number(value) } });
    toast(value.trim() ? `${user.username} can use ${Number(value).toLocaleString()} credits a month` : `${user.username} has no credit limit`);
    onSaved();
    onClose();
  };
  return (
    <Modal onClose={onClose} label={`Credit limit for ${user.username}`}>
      <span className="label">Monthly credits</span>
      <h2>{user.username}</h2>
      <p className="muted">Used {user.month.credits.toLocaleString()} credits this month, across all their keys.</p>
      <label className="field" style={{ marginTop: 8 }}>
        Credit limit per month
        <input type="number" min={0} value={value} onChange={(e) => setValue(e.target.value)} placeholder="Unlimited" autoFocus />
      </label>
      <div className="actions end">
        <button className="btn" onClick={onClose}>
          Cancel
        </button>
        <button className="btn primary" onClick={save}>
          Save
        </button>
      </div>
    </Modal>
  );
}

// ---------- every key in one list ----------
function AllKeys() {
  const toast = useToast();
  const ask = useAsk();
  const [keys, setKeys] = useState<AdminKey[] | null>(null);
  const [filter, setFilter] = useState<"all" | "active" | "revoked">("active");
  const load = () => api<AdminKey[]>("/api/admin/keys").then(setKeys).catch((e) => toast(e.message, "error"));
  useEffect(() => void load(), []);
  const shown = (keys ?? []).filter((k) => (filter === "active" ? !k.revoked_at : filter === "revoked" ? k.revoked_at : true));
  const revoke = async (k: AdminKey) => {
    if (!(await ask({ title: `Revoke ${k.name}?`, message: `Apps using this key for ${k.project} stop working right away.`, confirm: "Revoke key", danger: true }))) return;
    await api(`/api/keys/${k.id}/revoke`, { method: "POST", body: {} });
    load();
  };
  const remove = async (k: AdminKey) => {
    await api(`/api/keys/${k.id}`, { method: "DELETE" });
    load();
  };
  return (
    <section className="card flush">
      <div className="card-head pad">
        <h2>{plural(shown.length, "key")}</h2>
        <Seg
          value={filter}
          onChange={(v) => setFilter(v as "all" | "active" | "revoked")}
          options={[
            { value: "active", label: "Active" },
            { value: "revoked", label: "Revoked" },
            { value: "all", label: "All" },
          ]}
        />
      </div>
      {keys && !shown.length ? (
        <Empty icon="key" title="No keys here" />
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th className="plain">Key name</th>
              <th className="plain">Project</th>
              <th className="plain">Owner</th>
              <th className="plain">Key</th>
              <th className="plain">Requests</th>
              <th className="plain">Last used</th>
              <th className="plain">Status</th>
              <th className="plain x" />
            </tr>
          </thead>
          <tbody>
            {shown.map((k) => (
              <tr key={k.id} style={{ cursor: "default" }}>
                <td className="first">{k.name}</td>
                <td>
                  <Link to={`/app/p/${k.table_id}/settings`}>{k.project}</Link>
                </td>
                <td>{k.owner ?? "—"}</td>
                <td>
                  <code>{k.prefix}…</code>
                </td>
                <td className="mono">{k.request_count.toLocaleString()}</td>
                <td>{k.last_used_at ? ago(k.last_used_at) : <span className="none">never</span>}</td>
                <td>{k.revoked_at ? <span className="chip bad">Revoked</span> : <span className="chip ok">Active</span>}</td>
                <td className="x">
                  {k.revoked_at ? (
                    <button className="icon-btn ghost" style={{ opacity: 1 }} aria-label="Remove revoked key" title="Remove from the list" onClick={() => remove(k)}>
                      <Icon name="trash" size={15} />
                    </button>
                  ) : (
                    <button className="btn small ghost danger" onClick={() => revoke(k)}>
                      Revoke
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

// ---------- who can sign up ----------
function SettingsTab() {
  const toast = useToast();
  const [settings, setSettings] = useState<{ allow_signup: boolean; default_model: string; default_rate_limit: number } | null>(null);
  const [rate, setRate] = useState("");
  useEffect(() => {
    if (settings) setRate(String(settings.default_rate_limit));
  }, [settings?.default_rate_limit]);
  const saveRate = async () => {
    const next = await api("/api/admin/settings", { method: "PATCH", body: { default_rate_limit: Number(rate) } });
    setSettings(next);
    toast(`Keys may make ${next.default_rate_limit} requests a minute unless they have their own limit`);
  };
  useEffect(() => {
    api("/api/admin/settings").then(setSettings);
  }, []);
  const toggle = async (on: boolean) => {
    const next = await api("/api/admin/settings", { method: "PATCH", body: { allow_signup: on } });
    setSettings(next);
    toast(on ? "Anyone can create an account" : "Sign-ups closed; add users yourself");
  };
  if (!settings) return <p className="muted">Loading…</p>;
  return (
    <div className="two-col">
      <section className="card form-grid">
        <span className="label">Access</span>
        <h2>Who can create an account</h2>
        <div className="radio-list">
          <label className="radio-row">
            <input type="radio" checked={settings.allow_signup} onChange={() => toggle(true)} />
            <div className="grow">
              <b>Anyone</b>
              <div className="small muted">People sign up on the sign-in page and get their own projects and keys.</div>
            </div>
          </label>
          <label className="radio-row">
            <input type="radio" checked={!settings.allow_signup} onChange={() => toggle(false)} />
            <div className="grow">
              <b>Only people I add</b>
              <div className="small muted">Add users on the Users tab.</div>
            </div>
          </label>
        </div>
      </section>
      <section className="card form-grid">
        <span className="label">API</span>
        <h2>Default rate limit</h2>
        <p className="muted">Requests per minute for each API key, unless the key has its own limit. Above it, calls answer 429.</p>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <label className="field grow">
            Requests per minute
            <input type="number" min={1} value={rate} onChange={(e) => setRate(e.target.value)} />
          </label>
          <button className="btn primary" onClick={saveRate}>
            Save
          </button>
        </div>
      </section>
      <section className="card form-grid">
        <span className="label">Models</span>
        <h2>Default model</h2>
        <p className="muted">
          <code>{settings.default_model}</code> is used by projects that haven't picked their own. Only admins download, remove or change models.
        </p>
        <div>
          <Link to="/app/models" className="btn">
            <Icon name="cpu" size={15} /> Open models
          </Link>
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="stat-card">
      <span className="stat-label">{label}</span>
      <b className="stat-value">{value.toLocaleString()}</b>
    </div>
  );
}

function KeyReveal({ apiKey, onDone }: { apiKey: ApiKey; onDone: () => void }) {
  return (
    <div className="key-reveal" role="status">
      <b>
        <Icon name="check" size={15} /> {apiKey.name} created. Copy it now; it won't be shown again.
      </b>
      <code>{apiKey.key}</code>
      <div className="actions" style={{ marginTop: 0 }}>
        <CopyButton text={apiKey.key!} label="Copy key" />
        <button className="btn small ghost" onClick={onDone}>
          Done
        </button>
      </div>
    </div>
  );
}
