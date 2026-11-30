import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "../lib/router";
import { Icon } from "../ui/icons";
import { CodeWindow } from "../ui/code";
import { CountUp, Cta, SectionHead, useReveal } from "./Site";

const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

// Runs `fn` every animation frame while `ref` is on screen.
function useFrames(ref: React.RefObject<HTMLElement | SVGElement | null>, fn: (t: number) => void) {
  const cb = useRef(fn);
  cb.current = fn;
  useEffect(() => {
    const el = ref.current;
    if (!el || reduceMotion()) return;
    let raf = 0;
    let visible = false;
    const loop = (t: number) => {
      cb.current(t);
      if (visible) raf = requestAnimationFrame(loop);
    };
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      cancelAnimationFrame(raf);
      if (visible) raf = requestAnimationFrame(loop);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [ref]);
}

// True once the element has been on screen.
function useSeen<T extends Element>() {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && (setSeen(true), io.disconnect()), { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [ref, seen] as const;
}

// ---------- the ocean under the hero: a fin swims through pages and leaves rows behind ----------
const FIN = "M2 46 C16 42 26 30 31 15 C34 6 42 1.5 56 1 C50 10 48.5 21 51 31 C52.8 38 57 43 63 46 Z";
const BITS = Array.from({ length: 22 }, (_, i) => ({ x: 4 + i * 4.35 + (i % 3) * 0.8, y: i % 2 ? 6 : 0, page: i % 4 !== 1 }));

function wavePath(width: number, amp: number, len: number, y: number) {
  let d = `M0 ${y}`;
  for (let x = 0; x < width; x += len) d += ` q${len / 4} ${-amp} ${len / 2} 0 t${len / 2} 0`;
  return d + ` V80 H0 Z`;
}

function Ocean() {
  const ref = useRef<HTMLDivElement>(null);
  const fin = useRef<HTMLDivElement>(null);
  const [caught, setCaught] = useState(0);
  useFrames(ref, (t) => {
    const el = ref.current;
    if (!el || !fin.current) return;
    const period = 15000;
    const p = (t % period) / period;
    const x = -10 + p * 120; // percent across
    fin.current.style.transform = `translate(${(x / 100) * el.clientWidth}px, ${Math.sin(t / 380) * 3}px) rotate(${Math.sin(t / 380 + 1) * 2.5}deg)`;
    let eaten = 0;
    el.querySelectorAll<HTMLElement>(".bit").forEach((b) => {
      const gone = Number(b.dataset.x) < x + 2.5;
      b.classList.toggle("eaten", gone);
      if (gone) eaten += 1;
    });
    setCaught(eaten);
  });
  const waves = useMemo(() => [wavePath(2400, 7, 120, 34), wavePath(2400, 5, 90, 44)], []);
  return (
    <div className="ocean" ref={ref} aria-hidden="true">
      <div className="bits">
        {BITS.map((b, i) => (
          <span key={i} className={`bit ${b.page ? "page" : "row"}`} data-x={b.x} style={{ left: `${b.x}%`, bottom: 42 + b.y }}>
            {b.page ? <i /> : "{ }"}
          </span>
        ))}
      </div>
      <div className="fin" ref={fin}>
        <svg viewBox="0 0 64 47" width="64" height="47">
          <path d={FIN} />
        </svg>
      </div>
      <svg className="wave w1" viewBox="0 0 2400 80" preserveAspectRatio="none">
        <path d={waves[0]} />
      </svg>
      <svg className="wave w2" viewBox="0 0 2400 80" preserveAspectRatio="none">
        <path d={waves[1]} />
      </svg>
      <span className="ocean-count mono">
        <span className="dot pulse" /> {caught.toString().padStart(2, "0")} pages caught
      </span>
    </div>
  );
}

// ---------- hero demo: address → page → model → JSON ----------
const EXAMPLES = [
  {
    url: "scholars4dev.com/chevening",
    page: ["# Chevening Scholarships 2027", "Fully funded master's in the UK", "Deadline: 4 November", "Open to 160 countries", "Covers tuition, travel, living costs"],
    json: [
      ["title", '"Chevening Scholarships"'],
      ["country", '"United Kingdom"'],
      ["deadline", '"4 November"'],
      ["fully_funded", "true"],
    ],
  },
  {
    url: "jobs.example.org/frontend-dev",
    page: ["# Senior Frontend Developer", "Remote · Addis Ababa or Nairobi", "React, TypeScript, design systems", "Salary: $3,500 – $4,500 / month", "Apply by 30 June"],
    json: [
      ["title", '"Senior Frontend Developer"'],
      ["location", '"Remote"'],
      ["skills", '["React", "TypeScript"]'],
      ["salary_max", "4500"],
    ],
  },
  {
    url: "shop.example.com/espresso",
    page: ["# Yirgacheffe Espresso Beans", "Single origin · light roast · 500 g", "ETB 1,250 — in stock", "Notes: jasmine, bergamot, honey", "Free delivery over ETB 2,000"],
    json: [
      ["name", '"Yirgacheffe Espresso Beans"'],
      ["price", "1250"],
      ["currency", '"ETB"'],
      ["in_stock", "true"],
    ],
  },
];

function useTyping(text: string, speed = 45, on = true) {
  const [shown, setShown] = useState("");
  useEffect(() => {
    if (!on) return setShown("");
    if (reduceMotion()) return setShown(text);
    setShown("");
    let i = 0;
    const t = setInterval(() => {
      i += 1;
      setShown(text.slice(0, i));
      if (i >= text.length) clearInterval(t);
    }, speed);
    return () => clearInterval(t);
  }, [text, speed, on]);
  return shown;
}

function HeroDemo() {
  const [i, setI] = useState(0);
  const [stage, setStage] = useState(0); // 0 typing, 1 reading, 2 model, 3 json
  const ex = EXAMPLES[i];
  const typed = useTyping(`https://${ex.url}`);
  useEffect(() => {
    setStage(0);
    const timers = [setTimeout(() => setStage(1), 1700), setTimeout(() => setStage(2), 2900), setTimeout(() => setStage(3), 4100), setTimeout(() => setI((x) => (x + 1) % EXAMPLES.length), 8200)];
    return () => timers.forEach(clearTimeout);
  }, [i]);
  return (
    <div className="demo">
      <div className="url-bar">
        <Icon name="globe" size={16} />
        <span className="typed">
          {typed}
          <span className="caret" />
        </span>
        <span className={`run-chip ${stage >= 1 ? "on" : ""}`}>{stage >= 3 ? "Done · 5 credits" : stage >= 1 ? "Hunting…" : "shark.scrape()"}</span>
      </div>
      <div className="pipeline">
        <div className={`pane ${stage >= 1 ? "lit" : ""}`}>
          <span className="pane-label">01 · Page</span>
          <div className="md-lines">
            {ex.page.map((l, k) => (
              <span key={k} className={stage >= 1 ? "show" : ""} style={{ transitionDelay: `${k * 90}ms` }}>
                {l}
              </span>
            ))}
          </div>
        </div>
        <div className={`flow ${stage >= 1 ? "on" : ""}`} aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <div className={`pane model ${stage >= 2 ? "lit" : ""}`}>
          <span className="pane-label">02 · Model</span>
          <div className="model-core">
            <span className={`orbit ${stage === 2 ? "spin" : ""}`} />
            <b>qwen2.5:7b</b>
            <span className="small muted">{stage >= 3 ? "filled 4 fields" : stage === 2 ? "reading…" : "waiting"}</span>
          </div>
        </div>
        <div className={`flow ${stage >= 2 ? "on" : ""}`} aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <div className={`pane json ${stage >= 3 ? "lit" : ""}`}>
          <span className="pane-label">03 · JSON</span>
          <pre className="json-out">
            <span className="c-bracket">{"{"}</span>
            {ex.json.map(([k, v], n) => (
              <span key={k} className={`jl ${stage >= 3 ? "show" : ""}`} style={{ transitionDelay: `${n * 140}ms` }}>
                {"  "}
                <span className="c-prop">"{k}"</span>: <span className={/^["[]/.test(v) ? "c-string" : "c-keyword"}>{v}</span>
                {n < ex.json.length - 1 ? "," : ""}
              </span>
            ))}
            <span className="c-bracket">{"}"}</span>
          </pre>
        </div>
      </div>
      <div className="demo-dots">
        {EXAMPLES.map((_, k) => (
          <button key={k} className={k === i ? "on" : ""} aria-label={`Example ${k + 1}`} onClick={() => setI(k)} />
        ))}
      </div>
    </div>
  );
}

// ---------- playground: pick the fields, watch the code and the answer change ----------
type PField = { name: string; type: "string" | "number" | "boolean" | "array"; value: unknown; hint: string };
const PLAY: { id: string; label: string; icon: string; url: string; fields: PField[] }[] = [
  {
    id: "scholarships",
    label: "Scholarships",
    icon: "book",
    url: "https://scholars4dev.com/daad-epos",
    fields: [
      { name: "title", type: "string", value: "DAAD EPOS Scholarships", hint: "Name of the scholarship" },
      { name: "country", type: "string", value: "Germany", hint: "Where you study" },
      { name: "deadline", type: "string", value: "31 August", hint: "Last day to apply" },
      { name: "level", type: "array", value: ["Master's", "PhD"], hint: "Study levels" },
      { name: "monthly_stipend", type: "number", value: 934, hint: "In euros" },
      { name: "fully_funded", type: "boolean", value: true, hint: "Covers everything" },
    ],
  },
  {
    id: "jobs",
    label: "Jobs",
    icon: "layers",
    url: "https://jobs.example.org/frontend-dev",
    fields: [
      { name: "title", type: "string", value: "Senior Frontend Developer", hint: "Job title" },
      { name: "company", type: "string", value: "Example Labs", hint: "Who is hiring" },
      { name: "remote", type: "boolean", value: true, hint: "Can work remotely" },
      { name: "skills", type: "array", value: ["React", "TypeScript", "Design systems"], hint: "Skills asked for" },
      { name: "salary_max", type: "number", value: 4500, hint: "Monthly, in dollars" },
      { name: "apply_by", type: "string", value: "30 June", hint: "Closing date" },
    ],
  },
  {
    id: "products",
    label: "Products",
    icon: "package",
    url: "https://shop.example.com/espresso",
    fields: [
      { name: "name", type: "string", value: "Yirgacheffe Espresso Beans", hint: "Product name" },
      { name: "price", type: "number", value: 1250, hint: "Price as a number" },
      { name: "currency", type: "string", value: "ETB", hint: "Currency code" },
      { name: "in_stock", type: "boolean", value: true, hint: "Can be ordered" },
      { name: "notes", type: "array", value: ["jasmine", "bergamot", "honey"], hint: "Tasting notes" },
      { name: "weight_g", type: "number", value: 500, hint: "Pack weight in grams" },
    ],
  },
];

function Playground() {
  const [tab, setTab] = useState(0);
  const ex = PLAY[tab];
  const [on, setOn] = useState<Record<string, string[]>>(() => Object.fromEntries(PLAY.map((p) => [p.id, p.fields.slice(0, 4).map((f) => f.name)])));
  const chosen = ex.fields.filter((f) => on[ex.id].includes(f.name));
  const toggle = (name: string) =>
    setOn((o) => {
      const list = o[ex.id];
      if (list.includes(name)) return list.length > 1 ? { ...o, [ex.id]: list.filter((n) => n !== name) } : o;
      return { ...o, [ex.id]: ex.fields.map((f) => f.name).filter((n) => n === name || list.includes(n)) };
    });
  const code = `import Sharkcrawl from "sharkcrawl";

const shark = new Sharkcrawl({ apiKey: "sc-…" });

const page = await shark.scrape("${ex.url}", {
  formats: ["json"],
  schema: {
    type: "object",
    properties: {
${chosen.map((f) => `      ${f.name}: { type: "${f.type}"${f.type === "array" ? `, items: { type: "string" }` : ""} },`).join("\n")}
    },
  },
});`;
  const answer = JSON.stringify({ success: true, data: { json: Object.fromEntries(chosen.map((f) => [f.name, f.value])), metadata: { sourceURL: ex.url, statusCode: 200 } } }, null, 2);
  return (
    <div className="play reveal">
      <div className="play-side">
        <div className="play-tabs" role="tablist">
          {PLAY.map((p, k) => (
            <button key={p.id} role="tab" aria-selected={k === tab} className={k === tab ? "on" : ""} onClick={() => setTab(k)}>
              <Icon name={p.icon} size={15} /> {p.label}
            </button>
          ))}
        </div>
        <span className="label">Your JSON model</span>
        <div className="play-fields">
          {ex.fields.map((f) => {
            const sel = on[ex.id].includes(f.name);
            return (
              <button key={f.name} className={`pf ${sel ? "on" : ""}`} aria-pressed={sel} onClick={() => toggle(f.name)}>
                <span className="pf-box">{sel && <Icon name="check" size={12} stroke={3} />}</span>
                <span className="pf-name mono">{f.name}</span>
                <span className="pf-type">{f.type}</span>
                <span className="pf-hint">{f.hint}</span>
              </button>
            );
          })}
        </div>
        <div className="play-cost">
          <span>
            <b>5</b> credits
          </span>
          <span>
            <b>{chosen.length}</b> fields
          </span>
          <span>
            <b>$0</b> to you
          </span>
        </div>
      </div>
      <div className="play-out">
        <CodeWindow title="hunt.ts" files={[{ name: "hunt.ts", lang: "ts", code }]} />
        <div className="play-answer" key={`${ex.id}:${chosen.length}:${chosen.map((f) => f.name).join()}`}>
          <CodeWindow title="response" files={[{ name: "response.json", lang: "json", code: answer }]} />
        </div>
      </div>
    </div>
  );
}

// ---------- sonar: a whole site, swept page by page ----------
type SNode = { x: number; y: number; a: number; r: number; parent?: number };
function sonarNodes(): SNode[] {
  const nodes: SNode[] = [{ x: 0, y: 0, a: 0, r: 0 }];
  const sections = 6;
  for (let s = 0; s < sections; s++) {
    const a = (s / sections) * 360 + 18;
    const rad = ((a - 90) * Math.PI) / 180;
    const si = nodes.push({ x: Math.cos(rad) * 86, y: Math.sin(rad) * 86, a, r: 86, parent: 0 }) - 1;
    const pages = 4 + (s % 3);
    for (let p = 0; p < pages; p++) {
      const pa = a - 24 + (48 / (pages - 1)) * p;
      const pr = 150 + ((p * 37 + s * 13) % 3) * 18;
      const prad = ((pa - 90) * Math.PI) / 180;
      nodes.push({ x: Math.cos(prad) * pr, y: Math.sin(prad) * pr, a: (pa + 360) % 360, r: pr, parent: si });
    }
  }
  return nodes;
}

function Sonar() {
  const nodes = useMemo(sonarNodes, []);
  const ref = useRef<HTMLDivElement>(null);
  const sweep = useRef<SVGGElement>(null);
  const [found, setFound] = useState(nodes.length);
  useEffect(() => {
    if (!reduceMotion()) setFound(0);
  }, []);
  useFrames(ref, (t) => {
    const angle = ((t / 7000) % 1) * 360;
    sweep.current?.setAttribute("transform", `rotate(${angle})`);
    let n = 0;
    ref.current?.querySelectorAll<SVGGElement>(".s-node").forEach((g) => {
      const lit = Number(g.dataset.a) <= angle;
      g.classList.toggle("lit", lit);
      if (lit) n += 1;
    });
    setFound(n);
  });
  const pages = Math.max(0, found - 1);
  return (
    <div className="sonar-wrap reveal" ref={ref}>
      <svg className="sonar" viewBox="-220 -220 440 440" role="img" aria-label="A site's pages found one by one as the crawl sweeps through it">
        {[70, 140, 210].map((r) => (
          <circle key={r} r={r} className="ring" />
        ))}
        <line x1="-215" y1="0" x2="215" y2="0" className="ring" />
        <line x1="0" y1="-215" x2="0" y2="215" className="ring" />
        <g ref={sweep}>
          <path d="M0 0 L0 -212 A212 212 0 0 0 -92 -191 Z" className="sweep-trail" />
          <line x1="0" y1="0" x2="0" y2="-212" className="sweep" />
        </g>
        {nodes.map((n, i) =>
          n.parent !== undefined ? <line key={`e${i}`} x1={nodes[n.parent].x} y1={nodes[n.parent].y} x2={n.x} y2={n.y} className="edge" /> : null,
        )}
        {nodes.map((n, i) => (
          <g key={i} className={`s-node ${i === 0 ? "root lit" : n.parent === 0 ? "section" : ""}`} data-a={i === 0 ? -1 : n.a} transform={`translate(${n.x} ${n.y})`}>
            <circle r={i === 0 ? 14 : n.parent === 0 ? 7 : 4.5} />
          </g>
        ))}
        <g className="root-fin" transform="translate(-8.5 -7.5) scale(.27)">
          <path d={FIN} />
        </g>
      </svg>
      <div className="sonar-read">
        <div>
          <span className="label">Pages found</span>
          <b>{pages.toString().padStart(2, "0")}</b>
        </div>
        <div>
          <span className="label">Rows</span>
          <b>{Math.round(pages * 5.6)}</b>
        </div>
        <div>
          <span className="label">Duplicates merged</span>
          <b>{Math.floor(pages / 3)}</b>
        </div>
      </div>
    </div>
  );
}

// ---------- merge: one item from three sites becomes one row ----------
const MERGE_SOURCES = [
  { tag: "A", site: "scholars4dev.com", data: { title: "DAAD EPOS", country: "Germany", deadline: "", stipend: "" } },
  { tag: "B", site: "daad.de", data: { title: "DAAD EPOS", country: "", deadline: "31 Aug", stipend: "" } },
  { tag: "C", site: "opportunitydesk.org", data: { title: "daad epos", country: "", deadline: "31 Aug", stipend: "€934 / month" } },
];
const MERGE_FIELDS = ["title", "country", "deadline", "stipend"] as const;

function Merge() {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const [stage, setStage] = useState(0); // 0 cards, 1 checkpoint match, 2..5 fields fill
  useEffect(() => {
    if (!seen) return;
    if (reduceMotion()) return setStage(6);
    const steps = [800, 2000, 2700, 3400, 4100, 4800];
    let timers: ReturnType<typeof setTimeout>[] = [];
    const run = () => {
      setStage(0);
      timers = steps.map((ms, k) => setTimeout(() => setStage(k + 1), ms));
      timers.push(setTimeout(run, 9000));
    };
    run();
    return () => timers.forEach(clearTimeout);
  }, [seen]);
  const from = (f: (typeof MERGE_FIELDS)[number]) => MERGE_SOURCES.find((s) => s.data[f]);
  return (
    <div className="merge reveal" ref={ref}>
      <div className="merge-sources">
        {MERGE_SOURCES.map((s) => (
          <div key={s.tag} className={`m-src ${stage >= 1 ? "matched" : ""}`}>
            <div className="m-src-head">
              <span className="m-tag">{s.tag}</span>
              <span className="mono small">{s.site}</span>
            </div>
            {MERGE_FIELDS.map((f) => (
              <div key={f} className={`m-kv ${f === "title" && stage >= 1 ? "key" : ""}`}>
                <span>{f}</span>
                <b>{s.data[f] || <i className="none">empty</i>}</b>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className={`merge-arrow ${stage >= 1 ? "on" : ""}`} aria-hidden="true">
        <span className="mono small">{stage >= 1 ? "title matches · same item" : "checking checkpoints"}</span>
        <Icon name="merge" size={20} />
      </div>
      <div className="merge-row">
        <div className="m-row-head">
          <span className="label">One row</span>
          <span className="chip key">3 sources</span>
        </div>
        {MERGE_FIELDS.map((f, k) => {
          const src = from(f);
          const shown = stage >= k + 2;
          return (
            <div key={f} className={`m-cell ${shown ? "in" : ""}`}>
              <span className="mono">{f}</span>
              <b>{shown ? src?.data[f] : ""}</b>
              {shown && <span className="m-tag small-tag">{src?.tag}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------- terminal: a session typed out ----------
const SESSION: { t: string; kind: "cmd" | "out" | "ok" | "dim" }[] = [
  { t: "curl -O https://scrape.you.dev/sdk/sharkcrawl.mjs", kind: "cmd" },
  { t: "  % Total    % Received  12.4k  100%", kind: "dim" },
  { t: "node hunt.mjs", kind: "cmd" },
  { t: "crawling scholars4dev.com  (limit 500)", kind: "out" },
  { t: "  ▸ 120 / 238 pages   612 credits", kind: "dim" },
  { t: "  ▸ 238 / 238 pages  1,190 credits", kind: "dim" },
  { t: "done in 41 min · 1,312 rows · 74 merged", kind: "ok" },
];

function Terminal() {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const [line, setLine] = useState(0);
  const [chars, setChars] = useState(0);
  useEffect(() => {
    if (!seen) return;
    if (reduceMotion()) return setLine(SESSION.length);
    let l = 0;
    let c = 0;
    const t = setInterval(() => {
      if (l >= SESSION.length) {
        clearInterval(t);
        return;
      }
      const cur = SESSION[l];
      if (cur.kind === "cmd" && c < cur.t.length) {
        c += 1;
        setChars(c);
        return;
      }
      l += 1;
      c = 0;
      setLine(l);
      setChars(0);
    }, 38);
    return () => clearInterval(t);
  }, [seen]);
  return (
    <div className="term reveal" ref={ref}>
      <div className="vs-titlebar">
        <span className="vs-dots">
          <i />
          <i />
          <i />
        </span>
        <span className="vs-title">zsh — sharkcrawl</span>
        <span style={{ width: 46 }} />
      </div>
      <pre className="term-body">
        {SESSION.map((s, k) => {
          if (k > line) return null;
          const typing = k === line;
          if (typing && s.kind !== "cmd") return null;
          const text = typing ? s.t.slice(0, chars) : s.t;
          return (
            <span key={k} className={`tl ${s.kind}`}>
              {s.kind === "cmd" && <span className="ps">~/app $ </span>}
              {text}
              {typing && <span className="caret" />}
              {"\n"}
            </span>
          );
        })}
        {line >= SESSION.length && (
          <span className="tl cmd">
            <span className="ps">~/app $ </span>
            <span className="caret" />
          </span>
        )}
      </pre>
    </div>
  );
}

// ---------- FAQ ----------
const FAQ = [
  ["Is it really free?", "Yes. Sharkcrawl runs on your own machine with open models, so nothing is billed per page. Credits still exist so you can see usage and set limits for people and keys."],
  ["What do I need to run it?", "Docker and a machine with about 12 GB of memory for the 7B model and the browser (8 GB with a 3B model). One command starts Sharkcrawl, Ollama and Crawl4AI. A GPU makes it many times faster."],
  ["How fast is it?", "On a CPU, a model takes about a minute per page; pages that have not changed skip the model on re-scrapes. A big site can take hours, and it keeps going with your browser closed."],
  ["Which models can I use?", "Any chat model from the Ollama library. Download from the catalog in the dashboard, then pick one per project. Qwen 2.5 is the default because it follows a JSON Schema well."],
  ["How do my apps use it?", "Create a key in a project and use the Sharkcrawl SDK for JavaScript or Python, or plain HTTP. The key carries the project's model and JSON model."],
  ["What can't it do yet?", "Screenshots, clicking \"Load more\" buttons, and searching the web. Lists that load on scroll and numbered or \"Next\" pages are followed."],
];

function Faq() {
  return (
    <div className="faq">
      {FAQ.map(([q, a], k) => (
        <details key={q} className="faq-item reveal" style={{ transitionDelay: `${k * 50}ms` }} open={k === 0}>
          <summary>
            <span>{q}</span>
            <span className="faq-plus" aria-hidden="true" />
          </summary>
          <p>{a}</p>
        </details>
      ))}
    </div>
  );
}

// ---------- page ----------
const SOURCES = ["Scholarship lists", "Job boards", "Online shops", "News sites", "Event calendars", "Real estate", "Company directories", "Government portals", "Docs and wikis", "Blogs", "Marketplaces", "University pages"];

const FEATURES = [
  { icon: "terminal", title: "Its own API and SDKs", text: "Scrape, crawl, map and extract from your apps with the Sharkcrawl SDK for JavaScript and Python, or plain HTTP.", big: true },
  { icon: "columns", title: "JSON Schema per project", text: "Describe one item once. Every scrape, crawl and API call fills that shape." },
  { icon: "cpu", title: "Your own models", text: "Pick an Ollama model per project. Nothing leaves your machine." },
  { icon: "globe", title: "Whole-site crawls", text: "Every list, next page and branch, with path filters and sitemaps." },
  { icon: "merge", title: "No duplicates", text: "Checkpoint fields merge the same item found on many sites." },
  { icon: "key", title: "Keys, credits, limits", text: "Usage per key and per person, with monthly limits and rate limits." },
];

const STEPS = ["Define the JSON model", "Pick a model", "Add sites or call the API", "Use the table and keys"];

export function Home() {
  useReveal([]);
  return (
    <>
      <section className="hero-x">
        <div className="hero-grid-bg" aria-hidden="true" />
        <span className="eyebrow reveal">
          <span className="dot pulse" /> Self-hosted · Your models · Free
        </span>
        <h1 className="reveal">
          Hunt any website.
          <em>Bring back JSON.</em>
        </h1>
        <p className="lead reveal">Sharkcrawl reads pages with a real browser, fills your JSON Schema with a local model, and hands it to your apps through its own API. No per-page bills, ever.</p>
        <div className="actions center reveal">
          <Link to="/app/new" className="btn primary large">
            Start a project <Icon name="arrow" size={15} />
          </Link>
          <Link to="/developers" className="btn large">
            <Icon name="code" size={15} /> See the API
          </Link>
        </div>
      </section>
      <Ocean />
      <div className="reveal">
        <HeroDemo />
      </div>

      <section className="marquee" aria-label="What it reads">
        <div className="marquee-track">
          {[...SOURCES, ...SOURCES].map((s, k) => (
            <span key={k} className="m-chip">
              <span className="dot" /> {s}
            </span>
          ))}
        </div>
      </section>

      <section className="numbers">
        <div className="num reveal">
          <b>
            $<CountUp to={0} />
          </b>
          <span>per page, forever</span>
        </div>
        <div className="num reveal">
          <b>
            <CountUp to={15} />
          </b>
          <span>API endpoints</span>
        </div>
        <div className="num reveal">
          <b>
            <CountUp to={33} />
          </b>
          <span>models in the catalog</span>
        </div>
        <div className="num reveal">
          <b>
            <CountUp to={100} suffix="%" />
          </b>
          <span>on your own server</span>
        </div>
      </section>

      <section className="s-block">
        <SectionHead n="01" label="Playground" title={<>Shape the catch. <span className="dim">Watch it come back.</span></>} text="Tick the fields you want. The code and the answer change with you: that's the whole idea." />
        <Playground />
      </section>

      <section className="s-block split sonar-split">
        <div className="reveal">
          <SectionHead n="02" label="Whole sites" title="It doesn't stop at one page." text="Give it a base site. Sharkcrawl sweeps every list, next page and branch, scrolls each page to the bottom, and stays on the site." />
          <ul className="checks">
            <li>
              <Icon name="check" size={15} /> Follows lists, pagination and sub-pages
            </li>
            <li>
              <Icon name="check" size={15} /> Reads sitemaps, filters paths
            </li>
            <li>
              <Icon name="check" size={15} /> Skips the model on pages that haven't changed
            </li>
          </ul>
        </div>
        <Sonar />
      </section>

      <section className="s-block">
        <SectionHead n="03" label="No duplicates" title={<>Three sites. <span className="dim">One row.</span></>} text="When the checkpoint fields match, it's the same item: empty cells are filled from the other sites, and every source is kept." center />
        <Merge />
      </section>

      <section className="s-block">
        <SectionHead n="04" label="Features" title={<>Everything a scraping API does. <span className="dim">Nothing it charges for.</span></>} />
        <div className="bento">
          {FEATURES.map((f, k) => (
            <div key={f.title} className={`bento-card reveal ${f.big ? "big" : ""}`} style={{ transitionDelay: `${k * 60}ms` }}>
              <span className="b-icon">
                <Icon name={f.icon} size={20} />
              </span>
              <h3>{f.title}</h3>
              <p>{f.text}</p>
              {f.big && (
                <code className="b-code">
                  new Sharkcrawl(<span>{"{ apiKey }"}</span>)
                </code>
              )}
            </div>
          ))}
        </div>
        <div className="center-link reveal">
          <Link to="/features" className="btn">
            All features <Icon name="arrow" size={14} />
          </Link>
        </div>
      </section>

      <section className="s-block split">
        <div className="reveal">
          <SectionHead n="05" label="Developers" title="Two lines to your first catch." text="Download the SDK from your own server, give it a project key, and call it. Crawls wait for you, report progress, and page through every result." />
          <ul className="checks">
            <li>
              <Icon name="check" size={15} /> JavaScript with types, and Python
            </li>
            <li>
              <Icon name="check" size={15} /> No dependencies, no package registry
            </li>
            <li>
              <Icon name="check" size={15} /> Clear errors: 401, 402, 429
            </li>
          </ul>
          <Link to="/developers" className="btn" style={{ marginTop: 18 }}>
            Developer docs <Icon name="arrow" size={14} />
          </Link>
        </div>
        <Terminal />
      </section>

      <section className="s-block">
        <SectionHead n="06" label="How it works" title="From a list of sites to a living table" center />
        <div className="steps-line">
          {STEPS.map((s, k) => (
            <div key={s} className="step-x reveal" style={{ transitionDelay: `${k * 120}ms` }}>
              <span className="step-n">{String(k + 1).padStart(2, "0")}</span>
              <b>{s}</b>
            </div>
          ))}
        </div>
        <div className="center-link reveal">
          <Link to="/how-it-works" className="btn">
            See every step <Icon name="arrow" size={14} />
          </Link>
        </div>
      </section>

      <section className="s-block">
        <SectionHead n="07" label="Dashboard" title="Watch the rows arrive" text="Live progress, a real table with every cell lined up, search, sort, CSV, and keys for your apps." center />
        <div className="dash-mock reveal">
          <div className="dm-side">
            <span className="dm-logo" />
            {["Overview", "Usage", "Models", "Admin"].map((x) => (
              <span key={x} className="dm-item">
                {x}
              </span>
            ))}
            <span className="dm-item on">Scholarships</span>
          </div>
          <div className="dm-main">
            <div className="dm-progress">
              <span className="dot running pulse" />
              <span className="mono small">Scraping scholars4dev.com</span>
              <div className="bar" style={{ flex: 1 }}>
                <span className="bar-anim" />
              </div>
            </div>
            <table className="mini-table grid">
              <thead>
                <tr>
                  <th>#</th>
                  <th>title</th>
                  <th>country</th>
                  <th>deadline</th>
                  <th>funding</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ["Erasmus Mundus Joint Masters", "Europe", "15 Jan", "full"],
                  ["DAAD EPOS", "Germany", "31 Aug", "€934 / mo"],
                  ["Australia Awards", "Australia", "30 Apr", "full"],
                  ["Chevening", "United Kingdom", "Nov", "full"],
                ].map((r, k) => (
                  <tr key={k} className="row-in" style={{ animationDelay: `${0.4 + k * 0.35}s` }}>
                    <td className="n">{String(k + 1).padStart(2, "0")}</td>
                    {r.map((c, j) => (
                      <td key={j}>{c}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="s-block faq-block">
        <SectionHead n="08" label="Questions" title="Before you dive in" />
        <Faq />
      </section>

      <Cta />
    </>
  );
}
