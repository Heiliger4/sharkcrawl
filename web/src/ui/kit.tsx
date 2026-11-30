import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./icons";

// ---------- toasts ----------
type Toast = { id: number; text: string; kind: "ok" | "error" | "info"; leaving?: boolean };
const ToastCtx = createContext<(text: string, kind?: Toast["kind"]) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

// ---------- confirm ----------
type AskOptions = { title: string; message: string; confirm?: string; cancel?: string; danger?: boolean };
const AskCtx = createContext<(o: AskOptions) => Promise<boolean>>(async () => false);
export const useAsk = () => useContext(AskCtx);

export function Providers({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [asking, setAsking] = useState<(AskOptions & { resolve: (v: boolean) => void }) | null>(null);
  const counter = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t)));
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 200);
  }, []);
  const toast = useCallback(
    (text: string, kind: Toast["kind"] = "ok") => {
      const id = ++counter.current;
      setToasts((list) => [...list.slice(-2), { id, text, kind }]);
      setTimeout(() => dismiss(id), kind === "error" ? 6000 : 3500);
    },
    [dismiss],
  );
  const ask = useCallback((o: AskOptions) => new Promise<boolean>((resolve) => setAsking({ ...o, resolve })), []);
  const answer = (v: boolean) => {
    asking?.resolve(v);
    setAsking(null);
  };

  return (
    <ToastCtx.Provider value={toast}>
      <AskCtx.Provider value={ask}>
        {children}
        {createPortal(
          <div className="toasts" aria-live="polite">
            {toasts.map((t) => (
              <div key={t.id} className={`toast ${t.kind} ${t.leaving ? "out" : ""}`} role={t.kind === "error" ? "alert" : "status"}>
                <span className="toast-icon">
                  <Icon name={t.kind === "error" ? "alert" : t.kind === "info" ? "info" : "check"} size={14} stroke={2.4} />
                </span>
                <span className="toast-text">{t.text}</span>
                <button className="toast-close" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
                  <Icon name="x" size={14} />
                </button>
              </div>
            ))}
          </div>,
          document.body,
        )}
        {asking && (
          <Modal onClose={() => answer(false)} label={asking.title}>
            <div className={`confirm-icon ${asking.danger ? "danger" : ""}`}>
              <Icon name={asking.danger ? "alert" : "info"} size={20} />
            </div>
            <h2>{asking.title}</h2>
            <p className="muted">{asking.message}</p>
            <div className="actions end">
              <button className="btn" onClick={() => answer(false)}>
                {asking.cancel ?? "Cancel"}
              </button>
              <button className={`btn ${asking.danger ? "danger-solid" : "primary"}`} autoFocus onClick={() => answer(true)}>
                {asking.confirm ?? "Confirm"}
              </button>
            </div>
          </Modal>
        )}
      </AskCtx.Provider>
    </ToastCtx.Provider>
  );
}

// ---------- modal and drawer ----------
function useEscape(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    document.documentElement.classList.add("locked");
    return () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("locked");
    };
  }, [onClose]);
}

export function Modal({ children, onClose, label }: { children: ReactNode; onClose: () => void; label: string }) {
  useEscape(onClose);
  return createPortal(
    <div className="overlay center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={label}>
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function Drawer({ title, children, footer, onClose, label = "Details" }: { title: ReactNode; children: ReactNode; footer?: ReactNode; onClose: () => void; label?: string }) {
  useEscape(onClose);
  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={label}>
        <header className="drawer-head">
          <div className="drawer-title">{title}</div>
          <button className="icon-btn" aria-label="Close" title="Close (Esc)" onClick={onClose} autoFocus>
            <Icon name="x" size={16} />
          </button>
        </header>
        <div className="drawer-body">{children}</div>
        {footer && <footer className="drawer-foot">{footer}</footer>}
      </aside>
    </div>,
    document.body,
  );
}

// ---------- menu (⋯) ----------
export type MenuItem = { label: string; note?: string; icon?: string; danger?: boolean; onSelect: () => void } | "-";

export function Menu({ items, label = "More actions", className = "" }: { items: MenuItem[]; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("click", close);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("click", close);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);
  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const r = button.current!.getBoundingClientRect();
    const width = 240;
    setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8)) });
    setOpen((v) => !v);
  };
  return (
    <>
      <button ref={button} className={`icon-btn ghost ${className}`} aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open} onClick={toggle}>
        <Icon name="dots" size={18} stroke={2.6} />
      </button>
      {open &&
        createPortal(
          <div className="menu" role="menu" style={{ top: pos.top, left: pos.left }} onClick={(e) => e.stopPropagation()}>
            {items.map((item, i) =>
              item === "-" ? (
                <hr key={i} />
              ) : (
                <button
                  key={i}
                  role="menuitem"
                  className={item.danger ? "danger" : ""}
                  onClick={() => {
                    setOpen(false);
                    item.onSelect();
                  }}
                >
                  {item.icon && <Icon name={item.icon} size={16} />}
                  <span>
                    <b>{item.label}</b>
                    {item.note && <small>{item.note}</small>}
                  </span>
                </button>
              ),
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

// ---------- progress ring ----------
export function Ring({ percent, size = 120, stroke = 10 }: { percent: number; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg className="ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} className="ring-track" strokeWidth={stroke} />
      <circle cx={size / 2} cy={size / 2} r={r} className="ring-fill" strokeWidth={stroke} strokeDasharray={c} strokeDashoffset={c * (1 - percent / 100)} />
    </svg>
  );
}

export function Empty({ icon = "table", title, text, children }: { icon?: string; title: string; text?: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Icon name={icon} size={22} />
      </div>
      <h3>{title}</h3>
      {text && <p className="muted">{text}</p>}
      {children}
    </div>
  );
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn small"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          // Clipboard can be blocked; the text is still on screen to copy by hand.
        }
      }}
    >
      <Icon name={done ? "check" : "copy"} size={14} /> {done ? "Copied" : label}
    </button>
  );
}

// Polls fn every `ms` while `active` (and the tab is visible).
export function usePoll(fn: () => void, ms: number, active = true) {
  const saved = useRef(fn);
  saved.current = fn;
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => !document.hidden && saved.current(), ms);
    return () => clearInterval(t);
  }, [ms, active]);
}
