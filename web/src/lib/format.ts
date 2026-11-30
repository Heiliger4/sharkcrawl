import { ALL_DEPTH, Run, Site, SourceSettings } from "./api";

export const plural = (n: number, word: string, many = `${word}s`) => `${n.toLocaleString()} ${n === 1 ? word : many}`;

// A public Telegram channel typed any way (@name, t.me/name, https://t.me/s/name/12) as
// https://t.me/name; null when it is not one. Invite links (t.me/+abc) are not channels.
export function telegramUrl(text: string) {
  const value = String(text).trim();
  const m = value.match(/^@([A-Za-z][A-Za-z0-9_]{3,31})$/) || value.match(/^(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.me\/(?:s\/)?([A-Za-z][A-Za-z0-9_]{3,31})(?:\/\d+)?\/?(?:[?#].*)?$/i);
  return m && !/^joinchat$/i.test(m[1]) ? `https://t.me/${m[1]}` : null;
}

export const isTelegramUrl = (url: string) => /^https?:\/\/(www\.)?(t|telegram)\.me\//i.test(url);

export function hostOf(url: string) {
  const channel = telegramUrl(url);
  if (channel) return `@${channel.slice("https://t.me/".length)}`;
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function ago(iso?: string | null) {
  if (!iso) return "";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export function duration(ms: number) {
  const m = Math.round(ms / 60000);
  if (m < 1) return "< 1 min";
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

export function bytes(n: number) {
  if (!n) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toFixed(i >= 3 ? 1 : 0)} ${units[i]}`;
}

export const runLabel = (status: Run["status"]) =>
  ({ queued: "Waiting", running: "Scraping", stopping: "Stopping", done: "Done", stopped: "Stopped", error: "Failed" })[status] ?? status;

export function normalUrl(text: string) {
  if (/^@/.test(String(text).trim())) return telegramUrl(text);
  let value = String(text).trim();
  if (value && !/^[a-z]+:\/\//i.test(value)) value = `https://${value}`;
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) && url.hostname.includes(".") ? url.toString() : null;
  } catch {
    return null;
  }
}

export const SCOPES = [
  { value: "complete", title: "Complete scrape", text: "Every page and every branch of the site: all lists and their next pages, every section and sub-page. Stays on the site." },
  { value: "depth", title: "Part of the site", text: "Explore a set number of links away from the start address." },
  { value: "list", title: "This list only", text: "This page and its next pages. Items are read straight off the list. Fastest." },
  { value: "links", title: "Item pages", text: "Open each item's own page from this list and its next pages. Most detail per item. If items have no page of their own, the list is read instead." },
] as const;
export type Scope = (typeof SCOPES)[number]["value"];

export function isComplete(src: Partial<SourceSettings> | Site) {
  return src.mode === "site" && (src.depth === "all" || src.depth === undefined || Number(src.depth) >= ALL_DEPTH);
}

export function scopeOf(src: Partial<SourceSettings> | Site): Scope {
  return src.mode === "site" ? (isComplete(src) ? "complete" : "depth") : (src.mode as Scope);
}

export const defaultLimit = (scope: Scope) => (scope === "complete" ? 5000 : scope === "depth" ? 300 : 100);

// Pages of a Telegram channel hold about 20 posts each; 10 pages when none is set.
export const TELEGRAM_PAGE_POSTS = 20;
export const TELEGRAM_DEFAULT_PAGES = 10;

export function sourceTags(src: (Partial<SourceSettings> & { url?: string }) | Site) {
  if (src.url && isTelegramUrl(src.url)) {
    const pages = Number(src.max_pages) || TELEGRAM_DEFAULT_PAGES;
    return ["Telegram", `newest ~${(pages * TELEGRAM_PAGE_POSTS).toLocaleString()} posts`];
  }
  const scope = scopeOf(src);
  const pages = Number(src.max_pages) || defaultLimit(scope);
  const tags = [scope === "complete" ? "Complete" : scope === "depth" ? `Depth ${src.depth}` : scope === "list" ? "This list" : "Item pages", `${pages.toLocaleString()} pages`];
  if (src.link_filter) tags.push(`only ${src.link_filter}`);
  if (src.page_pattern) tags.push("page pattern");
  return tags;
}
