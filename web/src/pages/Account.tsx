import { FormEvent, useState } from "react";
import { api } from "../lib/api";
import { ago } from "../lib/format";
import { getMe } from "../lib/store";
import { useToast } from "../ui/kit";

export function Account() {
  const me = getMe();
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState("");

  const change = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (next.length < 10) return setError("Use at least 10 characters");
    if (next !== again) return setError("The two new passwords don't match");
    try {
      await api("/api/auth/password", { method: "POST", body: { current, password: next } });
      toast("Password changed. Your other browsers are signed out.");
      setCurrent("");
      setNext("");
      setAgain("");
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const signOut = async () => {
    await api("/api/auth/logout", { method: "POST", body: {} });
    location.href = "/";
  };

  return (
    <>
      <div className="page-head">
        <div>
          <span className="label">Account</span>
          <h1 style={{ marginTop: 8 }}>{me?.username}</h1>
          <p className="sub">
            {me?.role === "admin" ? "Admin" : "Member"} · joined {ago(me?.created_at)}
          </p>
        </div>
        <button className="btn" onClick={signOut}>
          Sign out
        </button>
      </div>
      <form className="card form-grid" style={{ maxWidth: 640 }} onSubmit={change}>
        <div>
          <span className="label">Security</span>
          <h2 style={{ marginTop: 6 }}>Change password</h2>
        </div>
        <label className="field">
          Current password
          <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
        </label>
        <div className="row">
          <label className="field grow">
            New password
            <input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
          </label>
          <label className="field grow">
            New password again
            <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" />
          </label>
        </div>
        {error && <p className="error-box">{error}</p>}
        <div>
          <button className="btn primary">Change password</button>
        </div>
      </form>
    </>
  );
}
