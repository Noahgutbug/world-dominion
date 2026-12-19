// Eigene, schlichte Linien-Symbole (24×24, Strich). Keine Emojis.
export const ICONS: Record<string, string> = {
  money: 'M12 3v18M16.5 7.5c-.8-1.4-2.5-2.2-4.5-2.2-2.6 0-4.5 1.3-4.5 3.3 0 4.6 9.5 2.5 9.5 7 0 2-2 3.4-4.8 3.4-2.2 0-4-.9-4.8-2.5',
  troops: 'M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6l7-3z',
  energy: 'M13 2L4 14h7l-1 8 9-12h-7l1-8z',
  oil: 'M12 3c3 4.5 6 7.7 6 11a6 6 0 01-12 0c0-3.3 3-6.5 6-11z',
  industry: 'M3 21V10l5 3V10l5 3V10l5 3V4h3v17H3z',
  research: 'M9 3h6M10 3v6L4.5 18.5A1.6 1.6 0 006 21h12a1.6 1.6 0 001.5-2.5L14 9V3',
  pop: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c0-3.9 3.1-7 7-7s7 3.1 7 7M17 3.5a4 4 0 010 7.5M22 21c0-3.2-2-5.8-5-6.7',
  manpower: 'M12 8a3 3 0 100-6 3 3 0 000 6zM6 22v-7l-2-1 2-5h12l2 5-2 1v7M10 22v-6h4v6',
  clock: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2',
  pause: 'M8 5v14M16 5v14',
  play: 'M7 4l13 8-13 8V4z',
  fast: 'M3 5l8 7-8 7V5zM12 5l8 7-8 7V5z',
  military: 'M14.5 4l5.5 5.5-9.5 9.5H5v-5.5L14.5 4zM4 20l3-3M13 6l5 5',
  economy: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  diplomacy: 'M7 11l3-3c1-1 2.5-1 3.5 0l5 5M2 12l4-4 5 5M22 12l-4-4M9 15l2 2M12 13l2 2M15 11l2 2M6 8l-4 4 6 6c.8.8 2 .8 2.8 0l7-7',
  tech: 'M12 2a7 7 0 00-4 12.7V18h8v-3.3A7 7 0 0012 2zM9 22h6',
  overview: 'M3 3h7v7H3zM14 3h7v4h-7zM14 11h7v10h-7zM3 14h7v7H3z',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'M6 6l12 12M18 6L6 18',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  target: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 16a4 4 0 100-8 4 4 0 000 8zM12 12h.01',
  center: 'M12 2v4M12 18v4M2 12h4M18 12h4M12 17a5 5 0 100-10 5 5 0 000 10z',
  layers: 'M12 3l9 5-9 5-9-5 9-5zM3 13l9 5 9-5M3 17l9 5 9-5',
  map: 'M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14',
  attack: 'M5 19L19 5M19 5h-7M19 5v7',
  retreat: 'M19 5L5 19M5 19h7M5 19v-7',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  shield: 'M12 3l8 3v6c0 4.4-3.4 8-8 9-4.6-1-8-4.6-8-9V6l8-3zM9 12l2 2 4-4',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  crown: 'M3 18h18M4 16L3 7l5 4 4-6 4 6 5-4-1 9H4z',
  star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9L12 3z',
  trophy: 'M8 4h8v5a4 4 0 01-8 0V4zM8 6H4v1a4 4 0 004 4M16 6h4v1a4 4 0 01-4 4M12 13v4M8 21h8M9 17h6v4H9z',
  settings: 'M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.6 1.6 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.6 1.6 0 00-2.7 1.1V21a2 2 0 11-4 0v-.1A1.6 1.6 0 009 19.4a1.6 1.6 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1A1.6 1.6 0 003.3 14H3a2 2 0 110-4h.1A1.6 1.6 0 004.6 9a1.6 1.6 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1A1.6 1.6 0 009 4.6V3a2 2 0 114 0v.1a1.6 1.6 0 002.7 1.1l.1-.1a2 2 0 112.8 2.8l-.1.1A1.6 1.6 0 0019.4 9H21a2 2 0 110 4h-.1a1.6 1.6 0 00-1.5 2z',
  save: 'M5 3h11l3 3v15H5V3zM8 3v5h7V3M8 21v-7h8v7',
  load: 'M4 20h16M12 4v11M7 10l5 5 5-5',
  upload: 'M4 20h16M12 16V5M7 10l5-5 5 5',
  trash: 'M4 7h16M10 11v6M14 11v6M5 7l1 14h12l1-14M9 7V4h6v3',
  edit: 'M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4',
  chart: 'M3 21h18M6 17V11M11 17V6M16 17v-8M21 17V3',
  book: 'M4 4h6a3 3 0 013 3v14a2 2 0 00-2-2H4V4zM20 4h-6a3 3 0 00-3 3v14a2 2 0 012-2h7V4z',
  calendar: 'M4 6h16v15H4zM4 10h16M8 3v5M16 3v5',
  bell: 'M6 16V11a6 6 0 1112 0v5l2 2H4l2-2zM10 21h4',
  news: 'M4 5h13v14a2 2 0 002 2H6a2 2 0 01-2-2V5zM17 9h3v10a2 2 0 01-2 2M7 9h7M7 13h7M7 17h4',
  check: 'M5 12l5 5L20 7',
  info: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 11v6M12 7h.01',
  warn: 'M12 3l10 18H2L12 3zM12 10v5M12 18h.01',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 018 0v4',
  city: 'M3 21V9l6-3v15M9 21V3l8 4v14M17 21v-9l4 2v7M3 21h18',
  build: 'M3 21h18M5 21V10l7-6 7 6v11M10 21v-6h4v6',
  sound: 'M4 9h4l5-4v14l-5-4H4V9zM16 9a4 4 0 010 6M19 6a8 8 0 010 12',
  mute: 'M4 9h4l5-4v14l-5-4H4V9zM17 9l5 6M22 9l-5 6',
  timelapse: 'M3 12a9 9 0 109-9 9 9 0 00-6.4 2.6L3 8M3 3v5h5M12 7v5l3 3',
  sandbox: 'M4 20l4-1 11-11-3-3L5 16l-1 4zM14 6l3 3M3 3l4 4M21 21l-4-4',
  dice: 'M4 4h16v16H4zM8.5 8.5h.01M15.5 15.5h.01M15.5 8.5h.01M8.5 15.5h.01M12 12h.01',
  globe: 'M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z',
  skull: 'M12 3a8 8 0 00-8 8c0 2.8 1.4 4.6 3 5.6V20h10v-3.4c1.6-1 3-2.8 3-5.6a8 8 0 00-8-8zM9 12h.01M15 12h.01M10 20v-2M14 20v-2',
  wave: 'M2 12c2-3 4-3 6 0s4 3 6 0 4-3 6 0M2 18c2-3 4-3 6 0s4 3 6 0 4-3 6 0M2 6c2-3 4-3 6 0s4 3 6 0 4-3 6 0',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7l1-8z',
  fist: 'M7 11V6a1.5 1.5 0 013 0v4M10 10V5a1.5 1.5 0 013 0v5M13 10V6a1.5 1.5 0 013 0v5M16 11V8a1.5 1.5 0 013 0v6a7 7 0 01-7 7h-1a6 6 0 01-6-6v-2a2 2 0 012-2h3',
  handshake: 'M2 11l5-5 4 2 3-2 3 1 5 4-4 5-3-1-3 3-3-1-3-2-4-4z',
  person: 'M12 11a4 4 0 100-8 4 4 0 000 8zM4 21c0-4.4 3.6-8 8-8s8 3.6 8 8',
  palette: 'M12 3a9 9 0 000 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.3A4.7 4.7 0 0022 9.7C22 5.9 17.5 3 12 3zM7 12h.01M9 7.5h.01M15 7.5h.01',
  swap: 'M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
  hand: 'M8 13V5a1.5 1.5 0 013 0v6M11 11V4a1.5 1.5 0 013 0v7M14 11V5a1.5 1.5 0 013 0v7M17 12V8a1.5 1.5 0 013 0v6a8 8 0 01-8 8h-1a7 7 0 01-5.6-2.8L3 16a1.6 1.6 0 012.4-2L8 16',
  // Gebäude
  housing: 'M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6',
  factory: 'M3 21V11l5 3v-3l5 3v-3l5 3V5h3v16H3zM7 17h2M12 17h2M17 17h2',
  power: 'M13 2L5 13h6l-1 9 8-12h-6l1-8z',
  refinery: 'M5 21V9h4v12M9 13h6v8M15 21V5h4v16M3 21h18M7 9V5',
  barracks: 'M4 21V9l8-5 8 5v12M4 21h16M9 21v-5h6v5M12 4v-2l3 1-3 1',
  lab: 'M9 3h6M10 3v6L4.5 18.5A1.6 1.6 0 006 21h12a1.6 1.6 0 001.5-2.5L14 9V3M7 15h10',
  port: 'M12 4a2 2 0 100 4 2 2 0 000-4zM12 8v13M5 13a7 7 0 0014 0M8 11H5M19 11h-3',
  airport: 'M21 16v-2l-8-5V3.5a1.5 1.5 0 00-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z',
  fort: 'M3 21V8h3v3h3V8h6v3h3V8h3v13H3zM10 21v-5h4v5',
  depot: 'M3 9l9-5 9 5v12H3V9zM7 21v-8h10v8M7 17h10',
  trade: 'M7 7h13l-3-3M17 17H4l3 3M20 7l-3 3M4 17l3-3',
};

export function icon(name: string, size = 20, cls = ''): string {
  const d = ICONS[name] ?? ICONS.info;
  return `<svg class="ico ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
}

/** Path2D-Objekte für Gebäudesymbole auf der Karte (lazy, nur im Browser) */
const glyphCache: Record<string, Path2D> = {};
export const BUILDING_GLYPHS: Record<string, Path2D | undefined> = new Proxy(glyphCache, {
  get(target, key: string) {
    if (!(key in target)) {
      if (typeof Path2D === 'undefined' || !ICONS[key]) return undefined;
      target[key] = new Path2D(ICONS[key]);
    }
    return target[key];
  },
});
