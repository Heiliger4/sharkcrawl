// Calls to the Sharkcrawl server. Dashboard calls go to /api (same origin; the browser
// asks for the app password when one is set).

export type Field = { name: string; hint: string };
export type Project = {
  id: string;
  name: string;
  fields: Field[];
  key_fields: string[];
  model: string | null;
  created_at: string;
  row_count?: number;
  schema?: unknown;
  owner_id?: string | null;
  owner?: string | null;
};
export type Run = {
  id: string;
  site_id: string;
  table_id: string;
  status: "queued" | "running" | "stopping" | "done" | "stopped" | "error";
  done: number;
  total: number;
  added: number;
  merged: number;
  skipped: number;
  failed?: number;
  message: string;
  started_at: string;
  finished_at: string | null;
  url?: string;
  project?: string;
};
export type Site = {
  id: string;
  table_id: string;
  url: string;
  mode: "site" | "list" | "links";
  depth: number;
  max_pages: number;
  link_filter: string | null;
  page_pattern: string | null;
  created_at: string;
  last_run: Run | null;
};
export type SourceSettings = {
  mode: "site" | "list" | "links";
  depth?: number | "all";
  max_pages?: number;
  link_filter?: string;
  page_pattern?: string;
};
export type Row = { id: string; data: Record<string, string>; sources: string[]; created_at: string; updated_at: string };
export type Month = { credits: number; tokens: number; calls: number };
export type ApiKey = {
  id: string; table_id: string; name: string; prefix: string; created_at: string; last_used_at: string | null; revoked_at: string | null; key?: string;
  request_count?: number; credit_limit?: number | null; rate_limit?: number | null; month?: Month;
};
export type UsageReport = {
  days: number;
  month: Month & { limit: number | null; start: string; end: string };
  daily: { day: string; credits: number; tokens: number; calls: number }[];
  byEndpoint: { endpoint: string; credits: number; tokens: number; calls: number }[];
  byKey: { key_id: string | null; name: string | null; prefix: string | null; project: string | null; credits: number; tokens: number; calls: number }[];
  byUser: { user_id: string | null; username: string | null; credit_limit: number | null; credits: number; tokens: number; calls: number }[];
  costs: Record<string, number>;
  default_rate_limit: number;
};
export type Model = { name: string; size: number; modified_at: string; family: string | null; parameters: string | null; quantization: string | null; embedding?: boolean };
export type Pull = { name: string; status: "downloading" | "done" | "error" | "cancelled"; message: string; completed: number; total: number; percent: number };
export type Overview = {
  totals: { projects: number; rows: number; sources: number; keys: number; active: number; added_week: number };
  projects: { id: string; name: string; model: string | null; rows: number; sources: number; keys: number; updated_at: string | null; owner?: string | null }[];
  runs: Run[];
  default_model: string;
};
export type Health = { ok: boolean; crawl4ai: { ok: boolean }; ollama: { ok: boolean; detail?: string }; model: string };

export const ACTIVE = ["queued", "running", "stopping"];
export const ALL_DEPTH = 99;

export type User = { id: string; username: string; role: "admin" | "user"; disabled: boolean; created_at: string; last_login_at: string | null };
export type AuthStatus = { setup: boolean; signed_in: boolean; user: User | null; allow_signup: boolean; env_password: boolean };
export type AdminKey = ApiKey & { project: string; request_count: number; owner?: string | null };
export type AdminUser = User & { projects: number; keys: number; credit_limit: number | null; month: Month };
export type AdminProject = { id: string; name: string; model: string | null; created_at: string; owner: string | null; owner_id: string | null; rows: number; sources: number; keys: AdminKey[] };
export type CatalogModel = { name: string; sizes: string[]; size: string; note: string; recommended?: boolean; family?: string };
export type CatalogGroup = { family: string; by: string; models: CatalogModel[] };

export async function api<T = any>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: options.method ?? "GET",
    headers: options.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  // Signed out (or the session expired): the app shows the sign-in screen.
  if (res.status === 401 && path.startsWith("/api/") && !path.startsWith("/api/auth/")) window.dispatchEvent(new Event("fs-signed-out"));
  if (!res.ok) throw new Error(data.message || `Request failed (${res.status})`);
  return data as T;
}
