// Public Telegram channels. A channel's web preview (https://t.me/s/<name>) is plain HTML with
// its latest 20 or so posts, and ?before=<post number> gives the posts before those. No
// Telegram account is needed, but only public channels have this page (private groups and
// channels do not).
//
// Each post becomes one item page for the model: its text (with links), date, link preview
// and a note of any photo, video or file. Its address is the post's own link, t.me/<name>/<n>.
import { cancelled, requestSignal } from "./cancel.js";

// t.me/name, t.me/s/name, t.me/name/123, telegram.me/name. Not invite links (t.me/+abc,
// t.me/joinchat/...), which are private.
const CHANNEL = /^https?:\/\/(?:www\.)?(?:t|telegram)\.me\/(?:s\/)?([A-Za-z][A-Za-z0-9_]{3,31})(?:\/\d+)?\/?(?:[?#].*)?$/i;
const RESERVED = new Set(["joinchat", "addstickers", "addemoji", "share", "proxy", "socks", "login", "iv", "setlanguage", "addtheme", "contact"]);

export function telegramChannel(url) {
  const match = String(url || "").trim().match(CHANNEL);
  if (!match || RESERVED.has(match[1].toLowerCase())) return null;
  return match[1];
}

export function isTelegram(url) {
  return /^https?:\/\/(?:www\.)?(?:t|telegram)\.me\//i.test(String(url || "").trim());
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };
function decode(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (all, name) => {
    if (name[0] === "#") {
      const code = name[1].toLowerCase() === "x" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : all;
    }
    return ENTITIES[name.toLowerCase()] ?? all;
  });
}

// Post HTML to markdown: line breaks kept, links as [text](address), formatting dropped.
function toText(html) {
  return decode(
    html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href, inner) => {
        const text = inner.replace(/<[^>]+>/g, "").trim();
        const url = decode(href);
        if (!text) return "";
        return /^https?:/i.test(url) && text !== url ? `[${text}](${url})` : text;
      })
      .replace(/<\/(p|div|blockquote|pre)>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// The inner HTML of the first element with this class, nested <div>s included.
function block(html, className) {
  const start = html.search(new RegExp(`<div[^>]*class="[^"]*\\b${className}\\b[^"]*"[^>]*>`));
  if (start < 0) return "";
  const open = html.indexOf(">", start) + 1;
  const tags = /<div\b|<\/div>/gi;
  tags.lastIndex = open;
  let depth = 1;
  for (let m = tags.exec(html); m; m = tags.exec(html)) {
    depth += m[0][1] === "/" ? -1 : 1;
    if (!depth) return html.slice(open, m.index);
  }
  return html.slice(open);
}

// The posts on one channel page, oldest first, plus the number to ask for older ones.
export function parseChannelPage(html) {
  const title = decode((html.match(/<meta property="og:title" content="([^"]*)"/) || [])[1] || "");
  const posts = [];
  const parts = html.split(/<div class="tgme_widget_message_wrap\b/).slice(1);
  for (const part of parts) {
    const id = part.match(/data-post="([^"/]+)\/(\d+)"/);
    if (!id) continue;
    const text = toText(block(part, "tgme_widget_message_text"));
    const date = (part.match(/<time[^>]*datetime="([^"]+)"/) || [])[1] || "";
    // The preview is an <a> around the site name, title and description.
    const preview = (part.match(/<a class="tgme_widget_message_link_preview"[^>]*>([\s\S]*?)<\/a>/) || [])[1] || "";
    const previewText = preview
      ? [block(preview, "link_preview_site_name"), block(preview, "link_preview_title"), block(preview, "link_preview_description")].map(toText).filter(Boolean).join("\n")
      : "";
    const previewUrl = decode((part.match(/<a class="tgme_widget_message_link_preview"[^>]*href="([^"]+)"/) || [])[1] || "");
    const media = [
      /tgme_widget_message_photo_wrap/.test(part) && "a photo",
      /tgme_widget_message_video_wrap|tgme_widget_message_roundvideo/.test(part) && "a video",
      /tgme_widget_message_document_wrap/.test(part) && `a file${(() => {
        const name = toText(block(part, "tgme_widget_message_document_title"));
        return name ? ` (${name})` : "";
      })()}`,
      /tgme_widget_message_poll/.test(part) && "a poll",
    ].filter(Boolean);
    const views = toText((part.match(/<span class="tgme_widget_message_views">([^<]*)<\/span>/) || [])[1] || "");
    posts.push({ channel: id[1], id: Number(id[2]), url: `https://t.me/${id[1]}/${id[2]}`, date, text, preview: previewText, previewUrl, media, views });
  }
  const before = (html.match(/data-before="(\d+)"/) || html.match(/[?&]before=(\d+)/) || [])[1];
  return { title, posts: posts.sort((a, b) => a.id - b.id), before: before ? Number(before) : null };
}

// What the model reads for one post.
export function postMarkdown(post, channelTitle = "") {
  const lines = [`# Telegram post ${post.url}`, `Channel: ${channelTitle ? `${channelTitle} (@${post.channel})` : `@${post.channel}`}`];
  if (post.date) lines.push(`Posted: ${post.date}`);
  if (post.media.length) lines.push(`Attached: ${post.media.join(", ")}`);
  lines.push("", post.text || "(no text)");
  if (post.preview) lines.push("", `Link preview${post.previewUrl ? ` [${post.previewUrl}](${post.previewUrl})` : ""}:`, post.preview);
  return lines.join("\n");
}

// One page of a channel: the newest posts, or those before post number `before`.
export async function fetchChannelPage(channel, before = null, signal) {
  const url = `https://t.me/s/${channel}${before ? `?before=${before}` : ""}`;
  // A shaky connection (a DNS lookup that fails for a moment, a dropped request, Telegram busy)
  // gets 3 more tries, 5, 15 and 45 seconds apart, before the channel counts as failed.
  const waits = [5_000, 15_000, 45_000];
  let html;
  for (let attempt = 0; ; attempt++) {
    let problem;
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36", "Accept-Language": "en" },
        redirect: "follow",
        signal: signal ?? requestSignal(60_000),
      });
      if (res.ok) html = await res.text();
      else if (res.status === 429 || res.status >= 500) problem = `Telegram answered ${res.status} for ${url}`;
      else throw new Error(`Telegram answered ${res.status} for ${url}`);
    } catch (err) {
      // Stopped by the user: no more tries.
      if (signal ? signal.aborted : cancelled()) throw err;
      if (/^Telegram answered/.test(err?.message)) throw err;
      problem = `Could not open ${url}: ${err instanceof Error ? (err.cause?.code ?? err.message) : err}`;
    }
    if (html !== undefined) break;
    if (attempt >= waits.length) throw new Error(problem);
    await new Promise((resolve) => setTimeout(resolve, waits[attempt]));
  }
  // A private channel, a person or a bot: t.me/s/ sends back the plain t.me/<name> page.
  if (!/tgme_channel_info|tgme_widget_message_wrap/.test(html)) {
    throw new Error(`@${channel} has no public posts to read. Only public Telegram channels can be scraped (not private channels, groups, people or bots)`);
  }
  return parseChannelPage(html);
}
