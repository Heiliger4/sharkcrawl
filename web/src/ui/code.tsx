// A code window in the style of VS Code (Dark+): file tabs, line numbers, syntax colours,
// a copy button and a status bar. The highlighter is small and covers JS/TS, Python, shell
// and JSON, which is all the docs use.
import { ReactNode, useState } from "react";
import { Icon } from "./icons";

type Lang = "ts" | "js" | "py" | "sh" | "json";
export type CodeFile = { name: string; lang: Lang; code: string };

const KEYWORDS: Record<Lang, string[]> = {
  ts: ["import", "from", "export", "const", "let", "var", "await", "async", "function", "return", "new", "if", "else", "for", "of", "in", "true", "false", "null", "undefined", "try", "catch", "throw", "class", "type", "interface"],
  js: [],
  py: ["from", "import", "def", "return", "print", "for", "in", "if", "else", "True", "False", "None", "as", "with", "await", "async"],
  sh: ["curl", "export", "npm", "pip", "docker", "cp", "echo"],
  json: ["true", "false", "null"],
};
KEYWORDS.js = KEYWORDS.ts;

type Token = { t: string; c?: string };

function tokenize(code: string, lang: Lang): Token[][] {
  const words = new Set(KEYWORDS[lang]);
  const comment = lang === "py" || lang === "sh" ? /^#.*/ : /^\/\/.*/;
  const re = new RegExp(
    [
      lang === "py" || lang === "sh" ? "#.*" : "\\/\\/.*", // comment
      "`(?:\\\\.|[^`])*`", // template string
      '"(?:\\\\.|[^"\\\\])*"', // double quotes
      "'(?:\\\\.|[^'\\\\])*'", // single quotes
      "\\b\\d+(?:\\.\\d+)?\\b", // number
      "\\$[A-Z_]+|\\b[A-Za-z_][\\w.]*\\b", // words / env vars
      "--?[a-zA-Z][\\w-]*", // shell flags
      "\\s+",
      ".",
    ].join("|"),
    "g",
  );
  return code.split("\n").map((line) => {
    const out: Token[] = [];
    for (const m of line.matchAll(re)) {
      const t = m[0];
      let c: string | undefined;
      if (comment.test(t)) c = "c-comment";
      else if (/^["'`]/.test(t)) c = lang === "json" && line.slice((m.index ?? 0) + t.length).trimStart().startsWith(":") ? "c-prop" : "c-string";
      else if (/^\d/.test(t)) c = "c-number";
      else if (/^\$[A-Z_]+$/.test(t)) c = "c-var";
      else if (/^--?[a-z]/i.test(t) && lang === "sh") c = "c-flag";
      else if (words.has(t)) c = ["import", "from", "export", "return", "await", "async", "if", "else", "for", "try", "catch", "throw", "with", "as"].includes(t) ? "c-control" : "c-keyword";
      else if (/^[A-Za-z_][\w.]*$/.test(t)) {
        const after = line.slice((m.index ?? 0) + t.length);
        if (after.startsWith("(")) c = "c-func";
        else if (/^[A-Z]/.test(t)) c = "c-type";
        else if (after.trimStart().startsWith(":") && lang !== "py") c = "c-prop";
        else c = "c-ident";
      } else if (/[{}()[\]]/.test(t)) c = "c-bracket";
      out.push({ t, c });
    }
    return out;
  });
}

export function Code({ code, lang }: { code: string; lang: Lang }) {
  const lines = tokenize(code, lang);
  return (
    <pre className="vs-code">
      <code>
        {lines.map((tokens, i) => (
          <span key={i} className="vs-line">
            <span className="vs-gutter">{i + 1}</span>
            <span>
              {tokens.length
                ? tokens.map((tok, k) =>
                    tok.c ? (
                      <span key={k} className={tok.c}>
                        {tok.t}
                      </span>
                    ) : (
                      tok.t
                    ),
                  )
                : " "}
            </span>
          </span>
        ))}
      </code>
    </pre>
  );
}

const LANG_LABEL: Record<Lang, string> = { ts: "TypeScript", js: "JavaScript", py: "Python", sh: "Shell", json: "JSON" };
const LANG_ICON: Record<Lang, ReactNode> = {
  ts: <span className="file-badge ts">TS</span>,
  js: <span className="file-badge js">JS</span>,
  py: <span className="file-badge py">PY</span>,
  sh: <span className="file-badge sh">$_</span>,
  json: <span className="file-badge json">{"{}"}</span>,
};

export function CodeWindow({ files, title }: { files: CodeFile[]; title?: string }) {
  const [active, setActive] = useState(0);
  const [copied, setCopied] = useState(false);
  const file = files[Math.min(active, files.length - 1)];
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(file.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // Clipboard can be blocked; the code is still selectable.
    }
  };
  return (
    <div className="vs-window">
      <div className="vs-titlebar">
        <span className="vs-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="vs-title">{title ?? "sharkcrawl"}</span>
        <button className="vs-copy" onClick={copy} aria-label="Copy code">
          <Icon name={copied ? "check" : "copy"} size={13} /> {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <div className="vs-tabs" role="tablist">
        {files.map((f, i) => (
          <button key={f.name} role="tab" aria-selected={i === active} className={i === active ? "on" : ""} onClick={() => setActive(i)}>
            {LANG_ICON[f.lang]} {f.name}
          </button>
        ))}
      </div>
      <Code code={file.code} lang={file.lang} />
      <div className="vs-status">
        <span>
          <Icon name="check" size={11} /> Ready
        </span>
        <span>
          {LANG_LABEL[file.lang]} · UTF-8 · LF · Ln {file.code.split("\n").length}
        </span>
      </div>
    </div>
  );
}
