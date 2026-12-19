import { FOCUSES, GOVERNMENTS, UNITS, type ModKey } from './defs';
import { Rng } from './rng';
import { TECHS } from './techs';
import { Rel, type GameState, type Nation, type NewsItem } from './types';

export const N = (s: GameState) => s.nations.length;

export function relOf(s: GameState, a: number, b: number): Rel {
  if (a < 0 || b < 0 || a === b) return Rel.PEACE;
  return s.rel[a * s.nations.length + b] as Rel;
}
export function setRel(s: GameState, a: number, b: number, r: Rel, until = 0) {
  const n = s.nations.length;
  s.rel[a * n + b] = r; s.rel[b * n + a] = r;
  s.relUntil[a * n + b] = until; s.relUntil[b * n + a] = until;
}
export function atWar(s: GameState, a: number, b: number): boolean {
  if (a < 0 || b < 0) return a !== b; // neutral ist immer angreifbar
  return relOf(s, a, b) === Rel.WAR;
}
export function allied(s: GameState, a: number, b: number): boolean {
  return a >= 0 && b >= 0 && a !== b && relOf(s, a, b) === Rel.ALLIANCE;
}
export function opinion(s: GameState, a: number, b: number): number {
  return s.opinion[a * s.nations.length + b];
}
export function addOpinion(s: GameState, a: number, b: number, d: number) {
  const i = a * s.nations.length + b;
  s.opinion[i] = Math.max(-100, Math.min(100, Math.round(s.opinion[i] + d)));
}
export function addOpinionBoth(s: GameState, a: number, b: number, d: number) {
  addOpinion(s, a, b, d); addOpinion(s, b, a, d);
}
export function borderLen(s: GameState, a: number, b: number): number {
  // b = -1 => neutral (Spalte n)
  const n = s.nations.length;
  return s.border[a * (n + 1) + (b < 0 ? n : b)];
}
export function borderCellOf(s: GameState, a: number, b: number): number {
  const n = s.nations.length;
  return s.borderCell[a * (n + 1) + (b < 0 ? n : b)];
}

export function rng(s: GameState): Rng {
  const r = new Rng(s.rngState);
  return r;
}
/** Zufallszahl mit fortgeschriebenem Zustand im Spielstand */
export function rand(s: GameState): number {
  let t = (s.rngState = (s.rngState + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export function randInt(s: GameState, n: number) { return Math.floor(rand(s) * n); }

export function recomputeMods(s: GameState, nat: Nation) {
  const mc: Record<string, number> = {};
  const add = (m: Partial<Record<ModKey, number>>) => { for (const k in m) mc[k] = (mc[k] ?? 0) + (m as any)[k]; };
  add(GOVERNMENTS[nat.gov]?.mods ?? {});
  add(FOCUSES[nat.focus]?.mods ?? {});
  for (let i = 0; i < TECHS.length; i++) if (nat.techs[i]) add(TECHS[i].mods);
  for (const m of nat.mods) if (m.until > s.day) mc[m.key] = (mc[m.key] ?? 0) + m.value;
  nat.mc = mc;
}
export const mod = (nat: Nation, k: ModKey) => nat.mc[k] ?? 0;

export function addMod(s: GameState, nat: Nation, key: ModKey, value: number, days: number, src: string) {
  nat.mods.push({ key, value, until: s.day + days, src });
  recomputeMods(s, nat);
}

export function news(s: GameState, text: string, kind: NewsItem['kind'], nation?: number) {
  s.news.push({ day: s.day, text, kind, nation });
  if (s.news.length > 150) s.news.splice(0, s.news.length - 150);
}

export function unitStrength(units: number[], kind: 'atk' | 'def' | 'avg' = 'avg'): number {
  let s = 0;
  for (let i = 0; i < UNITS.length; i++) {
    const u = UNITS[i];
    s += units[i] * (kind === 'atk' ? u.atk : kind === 'def' ? u.def : (u.atk + u.def) / 2);
  }
  return s;
}
export function unitCount(units: number[]): number {
  let c = 0;
  for (const v of units) c += v;
  return c;
}

/** Gesamte Einheiten einer Nation (Reserve + Angriffe) */
export function totalUnits(s: GameState, n: number): number[] {
  const t = s.nations[n].units.slice();
  for (const a of s.attacks) if (a.attacker === n) for (let i = 0; i < t.length; i++) t[i] += a.units[i];
  return t;
}

export function dayToDate(day: number): string {
  const d = new Date(Date.UTC(2027, 0, 1));
  d.setUTCDate(d.getUTCDate() + day);
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function cellXY(s: GameState, c: number): [number, number] {
  return [c % s.map.w, (c / s.map.w) | 0];
}

export function isVisible(s: GameState, viewer: number, target: number): boolean {
  if (!s.config.fog || viewer < 0 || target < 0 || viewer === target) return true;
  const v = s.nations[viewer];
  if (v.techs[TECHS.findIndex((t) => t.special === 'recon')]) return true;
  if (allied(s, viewer, target)) return true;
  if (borderLen(s, viewer, target) > 0) return true;
  if (v.bsum && v.bsum[7] > 0 && borderLen(s, viewer, target) === 0) {
    // Flughäfen ermöglichen Aufklärung in benachbarten Ländern der Verbündeten
    for (let k = 0; k < s.nations.length; k++) if (allied(s, viewer, k) && borderLen(s, k, target) > 0) return true;
  }
  return false;
}

export function cityAt(s: GameState, cell: number) {
  return s.map.cities.find((c) => c.cell === cell);
}

export function fmt(v: number, digits = 0): string {
  return v.toLocaleString('de-DE', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}
export function fmtBig(v: number): string {
  const a = Math.abs(v);
  if (a >= 1e6) return (v / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' Mio.';
  if (a >= 1e4) return (v / 1e3).toLocaleString('de-DE', { maximumFractionDigits: 0 }) + ' Tsd.';
  if (a >= 100) return Math.round(v).toLocaleString('de-DE');
  return v.toLocaleString('de-DE', { maximumFractionDigits: 1 });
}
