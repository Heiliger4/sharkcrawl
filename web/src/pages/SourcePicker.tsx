import { useState } from "react";
import { SourceSettings } from "../lib/api";
import { TELEGRAM_DEFAULT_PAGES, TELEGRAM_PAGE_POSTS, telegramUrl } from "../lib/format";
import { Icon } from "../ui/icons";
import { emptySettings, SiteCards, SiteEntry, SourceSettingsForm, useUrlEntry } from "./parts";

// Address + its settings + "Add site"; added sites listed below as cards.
export function useSourcePicker(initial: SiteEntry[] = []) {
  const [entries, setEntries] = useState<SiteEntry[]>(initial);
  const [settings, setSettings] = useState<SourceSettings>(emptySettings());
  const entry = useUrlEntry();
  const [channels, setChannels] = useState("");
  const [channelPages, setChannelPages] = useState<number | undefined>(undefined);
  const [channelError, setChannelError] = useState("");

  const add = (urls: string[]) => {
    if (!urls.length) return;
    setEntries((list) => {
      const next = [...list];
      for (const url of urls) {
        const at = next.findIndex((e) => e.url === url);
        if (at >= 0) next[at] = { url, settings: { ...settings } };
        else next.push({ url, settings: { ...settings } });
      }
      return next;
    });
  };
  const addTyped = () => {
    const urls = entry.take();
    if (urls) add(urls);
    return urls !== null;
  };
  // Telegram channels, one per line or separated by spaces: @name, t.me/name or a full link.
  // Returns null when something typed is not a public channel.
  const takeChannels = (): SiteEntry[] | null => {
    setChannelError("");
    const parts = channels.split(/[\s,]+/).filter(Boolean);
    const good: string[] = [];
    const bad: string[] = [];
    parts.forEach((p) => {
      const url = telegramUrl(p);
      if (url && !good.includes(url)) good.push(url);
      else if (!url) bad.push(p);
    });
    setChannels(bad.join("\n"));
    if (bad.length) setChannelError(`Not a public Telegram channel: ${bad.join(", ")}. Use @name or https://t.me/name (invite links and private groups cannot be read).`);
    if (bad.length) return null;
    return good.map((url) => ({ url, settings: { mode: "list", ...(channelPages ? { max_pages: channelPages } : {}) } }));
  };
  const addChannels = () => {
    const list = takeChannels();
    if (!list?.length) return;
    setEntries((current) => [...current.filter((e) => !list.some((c) => c.url === e.url)), ...list]);
  };

  // On submit: what is still typed counts too. Returns null when something typed is not an address.
  const collect = (): SiteEntry[] | null => {
    const urls = entry.take();
    if (urls === null) return null;
    const typedChannels = takeChannels();
    if (typedChannels === null) return null;
    const extra = [
      ...urls.filter((u) => !entries.some((e) => e.url === u)).map((url) => ({ url, settings: { ...settings } })),
      ...typedChannels.filter((c) => !entries.some((e) => e.url === c.url) && !urls.includes(c.url)),
    ];
    if (extra.length) setEntries((list) => [...list, ...extra]);
    return [...entries, ...extra];
  };

  const edit = (i: number) => {
    const e = entries[i];
    setEntries(entries.filter((_, k) => k !== i));
    entry.setText(e.url);
    setSettings(e.settings);
    document.querySelector<HTMLInputElement>("#site-address")?.focus();
  };

  const node = (
    <div className="form-grid">
      <div className="panel">
        <label className="field" title="Paste several addresses to add them all with the same settings">
          Site address
          <div className="url-add">
            <div className="input-wrap">
              <Icon name="globe" size={16} />
              <input
                id="site-address"
                type="url"
                inputMode="url"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://www.scholars4dev.com/"
                value={entry.text}
                onChange={(e) => entry.setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addTyped();
                  }
                }}
              />
            </div>
          </div>
        </label>
        <SourceSettingsForm value={settings} onChange={setSettings} />
        {entry.error && <p className="error-box">{entry.error}</p>}
        <div>
          <button type="button" className="btn" title="Add this address with the settings above" onClick={addTyped}>
            <Icon name="plus" size={16} /> Add site
          </button>
        </div>
      </div>
      <div className="panel">
        <label className="field">
          Telegram channels
          <textarea
            rows={3}
            spellCheck={false}
            placeholder={"@scholarships365\nhttps://t.me/opcorners"}
            value={channels}
            onChange={(e) => setChannels(e.target.value)}
          />
        </label>
        <p className="small muted">
          One per line: @name, t.me/name or the channel's link. Each post is read as one item, newest posts first. Only public channels can be read, not private groups or invite
          links.
        </p>
        <label className="field">
          How far back
          <input
            type="number"
            min={1}
            max={500}
            placeholder={String(TELEGRAM_DEFAULT_PAGES)}
            value={channelPages ?? ""}
            onChange={(e) => setChannelPages(e.target.value ? Math.max(1, Number(e.target.value)) : undefined)}
          />
        </label>
        <p className="small muted">
          Pages of about {TELEGRAM_PAGE_POSTS} posts per channel: {(channelPages || TELEGRAM_DEFAULT_PAGES).toLocaleString()} pages is the newest ~
          {((channelPages || TELEGRAM_DEFAULT_PAGES) * TELEGRAM_PAGE_POSTS).toLocaleString()} posts. Later runs read only new and edited posts.
        </p>
        {channelError && <p className="error-box">{channelError}</p>}
        <div>
          <button type="button" className="btn" title="Add these channels as sources" onClick={addChannels}>
            <Icon name="plus" size={16} /> Add channels
          </button>
        </div>
      </div>
      <SiteCards entries={entries} onEdit={edit} onRemove={(i) => setEntries(entries.filter((_, k) => k !== i))} />
    </div>
  );
  return { node, entries, collect };
}

export const toSource = (e: SiteEntry) => ({ url: e.url, ...e.settings });
