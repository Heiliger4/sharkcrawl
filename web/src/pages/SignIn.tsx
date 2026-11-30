import { FormEvent, useState } from "react";
import { api, AuthStatus } from "../lib/api";
import { Link } from "../lib/router";
import { Icon } from "../ui/icons";

type Mode = "setup" | "signin" | "signup";

// First run: create the admin. After that: sign in, or create an account while sign-ups are open.
export function SignIn({ status, onDone }: { status: AuthStatus; onDone: () => void }) {
  const [mode, setMode] = useState<Mode>(status.setup ? "setup" : "signin");
  const [username, setUsername] = useState(status.setup ? "admin" : "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const creating = mode !== "signin";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (creating && password.length < 10) return setError("Use at least 10 characters for the password");
    if (creating && password !== confirm) return setError("The two passwords don't match");
    setBusy(true);
    try {
      await api(`/api/auth/${mode === "setup" ? "setup" : mode === "signup" ? "signup" : "login"}`, { method: "POST", body: { username, password } });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const switchTo = (next: Mode) => {
    setMode(next);
    setError("");
    setPassword("");
    setConfirm("");
  };

  const copy = {
    setup: { label: "First run", title: "Create the admin account", text: "The admin manages users, models and every project's API keys. Keep the password somewhere safe.", button: "Create admin" },
    signin: { label: "Welcome back", title: "Sign in", text: "Sign in to your projects, tables and API keys.", button: "Sign in" },
    signup: { label: "New here", title: "Create your account", text: "Make projects, scrape sites into tables, and create API keys for your apps.", button: "Create account" },
  }[mode];

  return (
    <div className="auth-page">
      <Link to="/" className="brand">
        <span className="logo">
          <Icon name="logo" size={14} stroke={2.6} />
        </span>
        Sharkcrawl
      </Link>
      <form className="card auth-card form-grid" onSubmit={submit}>
        <div>
          <span className="label">{copy.label}</span>
          <h1 style={{ marginTop: 10 }}>{copy.title}</h1>
          <p className="muted" style={{ marginTop: 8 }}>
            {copy.text}
          </p>
        </div>
        <label className="field">
          Username
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus={mode !== "setup"} required minLength={3} maxLength={40} />
        </label>
        <label className="field">
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={creating ? "new-password" : "current-password"} autoFocus={mode === "setup"} required />
        </label>
        {creating && (
          <label className="field">
            Password again
            <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" required />
          </label>
        )}
        {error && <p className="error-box">{error}</p>}
        <button className="btn primary large" disabled={busy}>
          {copy.button} <Icon name="arrow" size={15} />
        </button>
        {mode === "signin" && status.allow_signup && (
          <p className="small muted" style={{ textAlign: "center" }}>
            New here?{" "}
            <button type="button" className="link-btn" onClick={() => switchTo("signup")}>
              Create an account
            </button>
          </p>
        )}
        {mode === "signup" && (
          <p className="small muted" style={{ textAlign: "center" }}>
            Have an account?{" "}
            <button type="button" className="link-btn" onClick={() => switchTo("signin")}>
              Sign in
            </button>
          </p>
        )}
        {mode === "setup" && status.env_password && <p className="small muted">An APP_PASSWORD is set on the server: you can also sign in as admin with it.</p>}
      </form>
    </div>
  );
}
