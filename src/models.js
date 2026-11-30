// Ollama models: which are downloaded, downloading new ones (with progress), removing them,
// and the app's default model.
import { getSetting, setSetting } from "./db.js";

export const OLLAMA = (process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").replace(/\/$/, "");
const ENV_MODEL = process.env.OLLAMA_MODEL || "qwen2.5:7b";

// "qwen2.5" and "qwen2.5:latest" are the same model.
export const sameModel = (a, b) => withTag(a) === withTag(b);
const withTag = (name) => (String(name).includes(":") ? String(name) : `${name}:latest`);

export function defaultModel() {
  return getSetting("default_model") || ENV_MODEL;
}

export function setDefaultModel(name) {
  setSetting("default_model", name || null);
  return defaultModel();
}

export function validModelName(name) {
  return typeof name === "string" && /^[a-z0-9][a-z0-9._\-/]*(:[a-z0-9._\-]+)?$/i.test(name.trim()) && name.length <= 120;
}

export async function listModels() {
  const res = await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw Object.assign(new Error(`Ollama answered ${res.status}`), { status: 502 });
  const { models = [] } = await res.json();
  return models
    .map((m) => ({
      name: m.name,
      size: m.size,
      modified_at: m.modified_at,
      family: m.details?.family ?? null,
      parameters: m.details?.parameter_size ?? null,
      quantization: m.details?.quantization_level ?? null,
      // Embedding models turn text into numbers; they cannot fill fields.
      embedding: /embed|bert/i.test(`${m.name} ${m.details?.family ?? ""} ${(m.details?.families ?? []).join(" ")}`),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// Downloads run in the background; their progress is kept here, by model name.
const pulls = new Map();

export function pullStatus() {
  return [...pulls.values()].map(({ controller, ...job }) => job);
}

// Stops a download. Ollama stops pulling when the request is closed; the part already
// downloaded stays in Ollama's cache, so downloading the same model later resumes it.
export function cancelPull(name) {
  const job = pulls.get(name);
  if (!job || job.status !== "downloading") return false;
  job.status = "cancelled";
  job.message = "Cancelled";
  job.finished_at = new Date().toISOString();
  job.controller?.abort();
  return true;
}

// Removes a finished, failed or cancelled download from the list.
export function dismissPull(name) {
  const job = pulls.get(name);
  if (job && job.status !== "downloading") pulls.delete(name);
}

export function startPull(name) {
  const current = pulls.get(name);
  if (current && current.status === "downloading") return current;
  const job = { name, status: "downloading", message: "Starting", completed: 0, total: 0, percent: 0, started_at: new Date().toISOString(), controller: new AbortController() };
  pulls.set(name, job);
  void runPull(job);
  return job;
}

async function runPull(job) {
  try {
    const res = await fetch(`${OLLAMA}/api/pull`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: job.name, stream: true }),
      signal: job.controller.signal,
    });
    if (!res.ok || !res.body) throw new Error(`Ollama answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
    // Ollama streams one JSON object per line.
    const decoder = new TextDecoder();
    let buffer = "";
    for await (const chunk of res.body) {
      buffer += decoder.decode(chunk, { stream: true });
      let nl;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;
        const msg = JSON.parse(line);
        if (msg.error) throw new Error(msg.error);
        if (job.status === "cancelled") return;
        job.message = msg.status ?? job.message;
        if (msg.total) {
          job.total = msg.total;
          job.completed = msg.completed ?? 0;
          job.percent = Math.min(100, Math.round((job.completed / job.total) * 100));
        }
        if (msg.status === "success") {
          job.status = "done";
          job.percent = 100;
          job.message = "Downloaded";
        }
      }
    }
    if (job.status !== "done") {
      job.status = "done";
      job.percent = 100;
      job.message = "Downloaded";
    }
  } catch (err) {
    if (job.status === "cancelled") return;
    job.status = "error";
    job.message = err instanceof Error ? err.message : String(err);
  }
  job.finished_at = new Date().toISOString();
}

export async function deleteModel(name) {
  const res = await fetch(`${OLLAMA}/api/delete`, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: name }),
  });
  if (!res.ok) throw Object.assign(new Error(res.status === 404 ? "That model is not downloaded" : `Ollama answered ${res.status}`), { status: res.status === 404 ? 404 : 502 });
  pulls.delete(name);
}
