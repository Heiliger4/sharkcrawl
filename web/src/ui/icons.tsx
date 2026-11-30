// Line icons (24px grid, 1.8 stroke), drawn inline so there is nothing to download.
const paths: Record<string, string> = {
  logo: "M3.5 18.5c3.6-1.2 6-4.2 7.4-8.2C12.3 6.4 14.6 4 18.5 3.5c-1.4 2.7-1.8 5.9-.9 9 .5 2 1.6 3.9 3 5.5M2.5 21.5c1.6 0 2.4-1 3.9-1s2.3 1 3.9 1 2.4-1 3.9-1 2.3 1 3.9 1 2.4-1 3.4-1",
  fin: "M3.5 18.5c3.6-1.2 6-4.2 7.4-8.2C12.3 6.4 14.6 4 18.5 3.5c-1.4 2.7-1.8 5.9-.9 9 .5 2 1.6 3.9 3 5.5M2.5 21.5c1.6 0 2.4-1 3.9-1s2.3 1 3.9 1 2.4-1 3.9-1 2.3 1 3.9 1 2.4-1 3.4-1",
  wave: "M2 12c2.5 0 3.5-2 6-2s3.5 2 6 2 3.5-2 6-2M2 17c2.5 0 3.5-2 6-2s3.5 2 6 2 3.5-2 6-2",
  radar: "M12 12 19 5M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5M12 12h.01",
  terminal: "M4 5h16v14H4zM8 10l2.5 2L8 14M12.5 14H16",
  package: "M12 3 3.5 7.5v9L12 21l8.5-4.5v-9zM3.5 7.5 12 12l8.5-4.5M12 12v9",
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  table: "M3 5h18v14H3zM3 10h18M3 15h18M9 5v14",
  globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z",
  columns: "M4 4h16v16H4zM9.5 4v16M14.5 4v16",
  key: "M15 7a4 4 0 1 1-3.9 4.9L4 19v-3h2v-2h2l1.1-1.1A4 4 0 0 1 15 7zM16 9.5h.01",
  cpu: "M7 7h10v10H7zM10 10h4v4h-4zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4",
  book: "M4 4.5A1.5 1.5 0 0 1 5.5 3H20v15H5.5A1.5 1.5 0 0 0 4 19.5zM4 19.5A1.5 1.5 0 0 0 5.5 21H20M8 7h8",
  plus: "M12 5v14M5 12h14",
  play: "M7 4.5v15l12-7.5z",
  stop: "M6 6h12v12H6z",
  dots: "M5 12h.01M12 12h.01M19 12h.01",
  x: "M6 6l12 12M18 6 6 18",
  check: "M5 12.5l4.5 4.5L19 7",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  download: "M12 4v11M7 10l5 5 5-5M5 20h14",
  upload: "M12 20V9M7 14l5-5 5 5M5 4h14",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6",
  edit: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  moon: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z",
  monitor: "M3 4h18v12H3zM8 20h8M12 16v4",
  arrow: "M5 12h14M13 6l6 6-6 6",
  external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  layers: "M12 3 3 8l9 5 9-5zM3 13l9 5 9-5",
  sparkle: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z",
  merge: "M6 4v5a6 6 0 0 0 6 6h6M15 12l3 3-3 3M6 20v-3",
  shield: "M12 3l8 3v6c0 4.5-3.3 8.3-8 9-4.7-.7-8-4.5-8-9V6z",
  code: "M8 8l-4 4 4 4M16 8l4 4-4 4M14 5l-4 14",
  bolt: "M13 3 5 14h6l-1 7 8-11h-6z",
  refresh: "M20 11a8 8 0 0 0-14.6-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.6 4.5L20 16M20 20v-4h-4",
  info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8h.01",
  alert: "M12 4 2.5 20h19zM12 10v4M12 17h.01",
  menu: "M4 7h16M4 12h16M4 17h16",
};

export function Icon({ name, size = 18, className = "", stroke = 1.8 }: { name: keyof typeof paths | string; size?: number; className?: string; stroke?: number }) {
  return (
    <svg className={`icon ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={paths[name] ?? paths.info} />
    </svg>
  );
}
