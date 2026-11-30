// The public website: shared navigation, footer and small animation helpers.
import { ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "../lib/router";
import { Icon } from "../ui/icons";
import { ThemeSwitch } from "../pages/Shell";

export const PAGES = [
  { to: "/", label: "Home" },
  { to: "/features", label: "Features" },
  { to: "/how-it-works", label: "How it works" },
  { to: "/developers", label: "Developers" },
  { to: "/models", label: "Models" },
  { to: "/pricing", label: "Pricing" },
];

export function SiteLayout({ path, children }: { path: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  useEffect(() => setOpen(false), [path]);
  return (
    <div className="site">
      <header className={`site-header ${scrolled ? "scrolled" : ""}`}>
        <nav className="site-bar" aria-label="Main">
          <Link to="/" className="brand">
            <span className="logo">
              <Icon name="logo" size={14} stroke={2.6} />
            </span>
            Sharkcrawl
          </Link>
          <div className={`site-links ${open ? "open" : ""}`}>
            {PAGES.slice(1).map((p) => (
              <Link key={p.to} to={p.to} className={path === p.to ? "on" : ""} aria-current={path === p.to ? "page" : undefined}>
                {p.label}
              </Link>
            ))}
          </div>
          <div className="site-actions">
            <span className="hide-sm">
              <ThemeSwitch />
            </span>
            <Link to="/app" className="btn small hide-sm">
              Sign in
            </Link>
            <Link to="/app/new" className="btn primary small">
              Start free <Icon name="arrow" size={14} />
            </Link>
            <button className="icon-btn menu-toggle" aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}>
              <Icon name={open ? "x" : "menu"} size={17} />
            </button>
          </div>
        </nav>
      </header>
      <main className="site-main">{children}</main>
      <footer className="site-footer">
        <div className="foot-grid">
          <div className="foot-brand">
            <Link to="/" className="brand">
              <span className="logo">
                <Icon name="logo" size={14} stroke={2.6} />
              </span>
              Sharkcrawl
            </Link>
            <p className="muted">Turn websites into clean, structured data with your own models. Self-hosted, with its own API and SDKs, and free.</p>
          </div>
          <div>
            <span className="label">Product</span>
            <Link to="/features">Features</Link>
            <Link to="/how-it-works">How it works</Link>
            <Link to="/models">Models</Link>
            <Link to="/pricing">Pricing</Link>
          </div>
          <div>
            <span className="label">Developers</span>
            <Link to="/developers">API & SDKs</Link>
            <Link to="/app/docs">API reference</Link>
            <Link to="/app/guide">Guide</Link>
          </div>
          <div>
            <span className="label">Account</span>
            <Link to="/app">Sign in</Link>
            <Link to="/app/new">New project</Link>
            <Link to="/app/usage">Usage</Link>
          </div>
        </div>
        <div className="foot-mark" aria-hidden="true">
          <span>Sharkcrawl</span>
          <svg viewBox="0 0 64 47">
            <path d="M2 46 C16 42 26 30 31 15 C34 6 42 1.5 56 1 C50 10 48.5 21 51 31 C52.8 38 57 43 63 46 Z" />
          </svg>
        </div>
        <div className="foot-bottom">
          <span>Sharkcrawl · runs on your server</span>
          <span>Crawl4AI + Ollama inside</span>
        </div>
      </footer>
    </div>
  );
}

// Adds .in to elements with .reveal when they scroll into view.
export function useReveal(deps: unknown[] = []) {
  useEffect(() => {
    const els = document.querySelectorAll(".reveal:not(.in)");
    if (!("IntersectionObserver" in window)) return els.forEach((e) => e.classList.add("in"));
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("in");
            io.unobserve(e.target);
          }
        }),
      { threshold: 0.12, rootMargin: "0px 0px -40px 0px" },
    );
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, deps);
}

// Counts up to `to` once it is visible.
export function CountUp({ to, suffix = "", duration = 1400 }: { to: number; suffix?: string; duration?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return setN(to);
    let raf = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      const start = performance.now();
      const tick = (t: number) => {
        const p = Math.min(1, (t - start) / duration);
        setN(Math.round(to * (1 - Math.pow(1 - p, 3))));
        if (p < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [to, duration]);
  return (
    <span ref={ref}>
      {n.toLocaleString()}
      {suffix}
    </span>
  );
}

export function SectionHead({ n, label, title, text, center = false }: { n: string; label: string; title: ReactNode; text?: ReactNode; center?: boolean }) {
  return (
    <div className={`s-head reveal ${center ? "center" : ""}`}>
      <span className="label">
        <span className="n">{n}</span>
        {label}
      </span>
      <h2>{title}</h2>
      {text && <p>{text}</p>}
    </div>
  );
}

export function PageHero({ label, title, text, children }: { label: string; title: ReactNode; text: ReactNode; children?: ReactNode }) {
  return (
    <section className="page-hero">
      <span className="eyebrow">
        <span className="dot" /> {label}
      </span>
      <h1>{title}</h1>
      <p className="lead">{text}</p>
      {children}
    </section>
  );
}

export function Cta() {
  return (
    <section className="cta reveal">
      <div>
        <h2>Your first table is one site away.</h2>
        <p>Create a project, describe the JSON you want, and let it run.</p>
      </div>
      <div className="actions" style={{ marginTop: 0 }}>
        <Link to="/app/new" className="btn large">
          Start free <Icon name="arrow" size={15} />
        </Link>
        <Link to="/developers" className="btn large ghost-dark">
          Read the API
        </Link>
      </div>
    </section>
  );
}
