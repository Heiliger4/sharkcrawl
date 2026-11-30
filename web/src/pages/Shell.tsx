import { ReactNode, useEffect, useState } from "react";
import { api, Project, User } from "../lib/api";
import { Link, navigate } from "../lib/router";
import { refreshHealth, refreshProjects, useStore } from "../lib/store";
import { useTheme } from "../lib/theme";
import { Icon } from "../ui/icons";
import { Menu, useAsk, usePoll, useToast } from "../ui/kit";

export function ThemeSwitch({ bare = false }: { bare?: boolean }) {
  const [theme, setTheme] = useTheme();
  const options = [
    { value: "light", icon: "sun", label: "Light" },
    { value: "system", icon: "monitor", label: "System" },
    { value: "dark", icon: "moon", label: "Dark" },
  ] as const;
  const buttons = options.map((o) => (
    <button key={o.value} role="radio" aria-checked={theme === o.value} className={theme === o.value ? "on" : ""} title={o.label} aria-label={o.label} onClick={() => setTheme(o.value)}>
      <Icon name={o.icon} size={14} />
    </button>
  ));
  if (bare) return <>{buttons}</>;
  return (
    <div className="theme-switch" role="radiogroup" aria-label="Theme">
      {buttons}
    </div>
  );
}

export function Shell({ path, children, user }: { path: string; children: ReactNode; user: User | null }) {
  const { projects, health } = useStore();
  const [navOpen, setNavOpen] = useState(false);
  // An admin's list includes everyone's projects; the sidebar shows your own (Admin shows all).
  const mine = projects.filter((p) => !p.owner_id || p.owner_id === user?.id);
  useEffect(() => {
    refreshProjects();
    refreshHealth();
  }, []);
  useEffect(() => setNavOpen(false), [path]);
  usePoll(refreshHealth, 30000);
  usePoll(refreshProjects, 8000);

  const nav = (to: string, icon: string, label: string, exact = false) => {
    const on = exact ? path === to : path.startsWith(to);
    return (
      <Link to={to} className={`nav-item ${on ? "on" : ""}`} aria-current={on ? "page" : undefined}>
        <Icon name={icon} size={16} />
        <span className="label">{label}</span>
      </Link>
    );
  };

  return (
    <div className={`shell ${navOpen ? "nav-open" : ""}`} onClick={(e) => navOpen && e.target === e.currentTarget && setNavOpen(false)}>
      <aside className="sidebar" aria-label="Navigation">
        <Link to="/" className="brand">
          <span className="logo">
            <Icon name="logo" size={14} stroke={2.6} />
          </span>
          Sharkcrawl
        </Link>
        <div className="side-section">
          <Link to="/app/new" className="btn primary block" style={{ marginBottom: 10 }}>
            <Icon name="plus" size={14} /> New project
          </Link>
          {nav("/app", "home", "Overview", true)}
          {nav("/app/usage", "bolt", "Usage")}
          {nav("/app/models", "cpu", "Models")}
          {user?.role === "admin" && nav("/app/admin", "shield", "Admin")}
          {nav("/app/guide", "book", "Guide")}
          {nav("/app/docs", "code", "API reference")}
        </div>
        <div className="side-section" style={{ borderBottom: 0 }}>
          <div className="side-label">
            <span>Projects</span>
            <Link to="/app/new" title="New project" aria-label="New project">
              <Icon name="plus" size={14} />
            </Link>
          </div>
          {mine.map((p) => (
            <SideProject key={p.id} project={p} on={path.startsWith(`/app/p/${p.id}`)} />
          ))}
          {!mine.length && (
            <p className="small muted" style={{ padding: "2px 10px" }}>
              No projects yet.
            </p>
          )}
        </div>

        <div className="side-foot">
          <div className="health" aria-label="Services">
            <div title={health?.crawl4ai.ok ? "Crawl4AI is running" : "Crawl4AI is not reachable"}>
              <span className={`dot ${health?.crawl4ai.ok ? "ok" : "bad"}`} /> Crawl4AI
            </div>
            <div title={health?.ollama.detail || "Ollama is running"}>
              <span className={`dot ${health?.ollama.ok ? "ok" : "bad"}`} /> Ollama · {health?.model ?? "…"}
            </div>
          </div>
          <div className="side-user">
            <Link to="/app/account" className="side-account" title="Your account">
              <span className="favicon">{(user?.username ?? "?").slice(0, 1).toUpperCase()}</span>
              <span className="grow ellipsis">
                {user?.username}
                <span className="role">{user?.role === "admin" ? "Admin" : "Member"}</span>
              </span>
            </Link>
            <ThemeSwitch />
          </div>
        </div>
      </aside>

      <div style={{ minWidth: 0 }}>
        <div className="topbar">
          <button className="icon-btn" aria-label="Open menu" onClick={() => setNavOpen(true)}>
            <Icon name="menu" size={18} />
          </button>
          <Link to="/" className="brand">
            <span className="logo">
              <Icon name="logo" size={14} stroke={2.6} />
            </span>
            Sharkcrawl
          </Link>
        </div>
        <main className="main">{children}</main>
      </div>
    </div>
  );
}

function SideProject({ project, on }: { project: Project; on: boolean }) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(project.name);
  const toast = useToast();
  const ask = useAsk();

  const saveName = async () => {
    setRenaming(false);
    const next = name.trim();
    if (!next || next === project.name) return setName(project.name);
    try {
      await api(`/api/tables/${project.id}`, { method: "PATCH", body: { name: next } });
      toast(`Renamed to ${next}`);
      refreshProjects();
    } catch (err) {
      toast((err as Error).message, "error");
      setName(project.name);
    }
  };
  const duplicate = async () => {
    try {
      const def = await api(`/api/tables/${project.id}/definition`);
      const copy = await api("/api/tables", { method: "POST", body: { ...def, name: `${def.name} (copy)`.slice(0, 80), run: false } });
      toast(`Made ${copy.name}`);
      await refreshProjects();
      navigate(`/app/p/${copy.id}`);
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };
  const remove = async () => {
    if (!(await ask({ title: `Delete ${project.name}?`, message: "Its fields, sources, API keys and all its rows are deleted for good. This cannot be undone.", confirm: "Delete project", danger: true }))) return;
    try {
      await api(`/api/tables/${project.id}`, { method: "DELETE" });
      toast(`Deleted ${project.name}`);
      await refreshProjects();
      if (on) navigate("/app");
    } catch (err) {
      toast((err as Error).message, "error");
    }
  };

  if (renaming) {
    return (
      <input
        autoFocus
        value={name}
        maxLength={80}
        aria-label="Project name"
        onChange={(e) => setName(e.target.value)}
        onBlur={saveName}
        onKeyDown={(e) => {
          if (e.key === "Enter") saveName();
          if (e.key === "Escape") {
            setName(project.name);
            setRenaming(false);
          }
        }}
        onFocus={(e) => e.target.select()}
      />
    );
  }
  return (
    <div className="side-project">
      <Link to={`/app/p/${project.id}`} className={`nav-item ${on ? "on" : ""}`}>
        <Icon name="table" size={15} />
        <span className="label">{project.name}</span>
        <span className="n" title="Rows">
          {(project.row_count ?? 0).toLocaleString()}
        </span>
      </Link>
      <Menu
        label={`Options for ${project.name}`}
        items={[
          { label: "Rename", icon: "edit", onSelect: () => setRenaming(true) },
          { label: "Duplicate", icon: "copy", note: "Same fields and sources, no data", onSelect: duplicate },
          { label: "Settings & API keys", icon: "key", onSelect: () => navigate(`/app/p/${project.id}/settings`) },
          "-",
          { label: "Delete project", icon: "trash", danger: true, onSelect: remove },
        ]}
      />
    </div>
  );
}
