import { FormEvent, useState } from "react";
import { api } from "../lib/api";
import { Link, navigate } from "../lib/router";
import { refreshProjects } from "../lib/store";
import { plural } from "../lib/format";
import { Icon } from "../ui/icons";
import { useToast } from "../ui/kit";
import { ModelSelect, Seg } from "./parts";
import { checkpointsOf, JsonSchema, Prop, propsFromSchema, SchemaEditor, schemaFromProps, starterProps } from "./SchemaEditor";
import { toSource, useSourcePicker } from "./SourcePicker";

const EXAMPLE = {
  name: "Scholarships",
  model: "qwen2.5:7b",
  checkpoints: ["title"],
  schema: {
    type: "object",
    properties: {
      title: { type: "string", description: "the scholarship's name" },
      provider: { type: "string", description: "who gives it" },
      deadline: { type: "string", description: "the last day to apply" },
      countries: { type: "array", items: { type: "string" }, description: "countries where you can study" },
      funding: { type: "object", properties: { amount: { type: "string" }, fully_funded: { type: "boolean" } } },
    },
    required: ["title"],
  },
  sources: [{ url: "https://www.scholars4dev.com/", mode: "site", depth: "all" }],
};

export function NewProject() {
  const toast = useToast();
  const [tab, setTab] = useState<"form" | "json">("form");
  const [name, setName] = useState("");
  const [props, setProps] = useState<Prop[]>(starterProps);
  const [model, setModel] = useState<string | null>(null);
  const [json, setJson] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const sources = useSourcePicker();

  const switchTab = (next: "form" | "json") => {
    setError("");
    if (next === tab) return;
    if (next === "json") {
      setJson(JSON.stringify({ name, ...(model ? { model } : {}), checkpoints: checkpointsOf(props), schema: schemaFromProps(props), sources: sources.entries.map(toSource) }, null, 2));
    } else {
      try {
        const def = JSON.parse(json || "{}");
        if (def.name) setName(def.name);
        if (def.model) setModel(def.model);
        if (def.schema) setProps(propsFromSchema(def.schema as JsonSchema, def.checkpoints ?? []));
      } catch (e) {
        return setError(`The JSON is not valid: ${(e as Error).message}`);
      }
    }
    setTab(next);
  };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const run = ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)?.value !== "save";
    setError("");
    let body: any;
    if (tab === "json") {
      try {
        const def = JSON.parse(json);
        body = { name: def.name, schema: def.schema, key_fields: def.checkpoints ?? [], fields: def.schema ? undefined : def.fields, sources: def.sources, model: def.model };
      } catch (err) {
        return setError(`The JSON is not valid: ${(err as Error).message}`);
      }
    } else {
      const list = sources.collect();
      if (list === null) return;
      const schema = schemaFromProps(props);
      if (!Object.keys(schema.properties ?? {}).length) return setError("Add at least one property to the JSON model");
      body = { name, schema, key_fields: checkpointsOf(props), sources: list.map(toSource), model };
    }
    if (!String(body.name ?? "").trim()) return setError("Name the project");
    setBusy(true);
    try {
      const created = await api("/api/tables", { method: "POST", body: { ...body, run } });
      await refreshProjects();
      toast(run && created.sources_added ? `Created ${created.name}, scraping ${plural(created.sources_added, "source")}` : `Saved ${created.name}`);
      navigate(created.sources_added ? `/app/p/${created.id}` : `/app/p/${created.id}/settings`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="stack" style={{ maxWidth: 1100 }} onSubmit={submit} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT" && e.preventDefault()} noValidate>
      <div className="page-head">
        <div>
          <span className="label">New project</span>
          <h1 style={{ marginTop: 8 }}>Define what to collect</h1>
          <p className="sub">A JSON model for one item, the model that fills it, and the sites to read. Then create API keys for your apps.</p>
        </div>
        <Seg
          value={tab}
          onChange={(v) => switchTab(v as "form" | "json")}
          options={[
            { value: "form", label: "Form", icon: "columns" },
            { value: "json", label: "JSON", icon: "code" },
          ]}
        />
      </div>

      {tab === "form" ? (
        <>
          <section className="card form-grid">
            <label className="field">
              Project name
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Scholarships" autoFocus />
            </label>
          </section>
          <section className="card">
            <SchemaEditor props={props} setProps={setProps} />
          </section>
          <section className="card form-grid">
            <div>
              <span className="label">Model</span>
              <p className="small muted" style={{ marginTop: 4 }}>
                The Ollama model that fills the JSON model for this project. API calls with this project's key use it too.
              </p>
            </div>
            <ModelSelect value={model} onChange={setModel} />
          </section>
          <section className="card form-grid">
            <div className="card-head" style={{ margin: 0 }}>
              <span className="label">Sites to scrape</span>
              <span className="small muted">Optional: add them later, or only use the API</span>
            </div>
            {sources.node}
          </section>
        </>
      ) : (
        <section className="card form-grid">
          <div className="card-head" style={{ margin: 0 }}>
            <p className="small muted">
              The whole project: <code>name</code>, <code>model</code>, <code>schema</code> (JSON Schema for one item), <code>checkpoints</code> (property names that identify an item) and <code>sources</code>.
            </p>
            <button type="button" className="btn small" onClick={() => setJson(JSON.stringify(EXAMPLE, null, 2))}>
              Example
            </button>
          </div>
          <textarea className="code" rows={24} spellCheck={false} value={json} onChange={(e) => setJson(e.target.value)} aria-label="Project as JSON" />
        </section>
      )}

      {error && <p className="error-box">{error}</p>}
      <div className="actions" style={{ marginTop: 0 }}>
        <button className="btn primary" value="run" disabled={busy}>
          <Icon name="play" size={15} /> Create and scrape
        </button>
        <button className="btn" value="save" disabled={busy} title="Create the project without starting a scrape">
          Save
        </button>
        <Link to="/app" className="btn ghost">
          Cancel
        </Link>
      </div>
    </form>
  );
}
