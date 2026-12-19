// Profil: XP-Level, Titel, Erfolge, Statistiken, kosmetische Freischaltungen, Herausforderungen.
import type { GameState } from '../core/types';
import { techCount } from '../core/economy';
import { hashString } from '../core/rng';

export interface Profile {
  xp: number;
  games: number; wins: number; losses: number;
  playSec: number;
  cellsConquered: number;
  nationsEliminated: number;
  capitalsTaken: number;
  battlesWon: number;
  techs: number;
  buildings: number;
  units: number;
  alliances: number;
  wars: number;
  maxCells: number;
  bestBlitz: number;
  bestWave: number;
  winsByMode: Record<string, number>;
  achievements: Record<string, number>; // id -> Zeitpunkt
  challenges: Record<string, number>; // id -> Zeitpunkt
  dailies: Record<string, number>; // Datum -> Punkte
  history: { at: number; mode: string; map: string; nation: string; result: 'win' | 'loss' | 'quit'; days: number; cells: number; xp: number }[];
  name: string;
}

const KEY = 'wd-profile';

export function emptyProfile(): Profile {
  return {
    xp: 0, games: 0, wins: 0, losses: 0, playSec: 0, cellsConquered: 0, nationsEliminated: 0, capitalsTaken: 0, battlesWon: 0,
    techs: 0, buildings: 0, units: 0, alliances: 0, wars: 0, maxCells: 0, bestBlitz: 0, bestWave: 0, winsByMode: {},
    achievements: {}, challenges: {}, dailies: {}, history: [], name: 'Kommandant',
  };
}

export function loadProfile(): Profile {
  try { const v = localStorage.getItem(KEY); if (v) return { ...emptyProfile(), ...JSON.parse(v) }; } catch { /* defekt */ }
  return emptyProfile();
}
export function saveProfile(p: Profile) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* voll */ } }

// ---------- Level ----------
export const MAX_LEVEL = 100;
/** Gesamt-XP, die für ein Level benötigt werden */
export function xpForLevel(l: number): number { return Math.round(60 * Math.pow(l - 1, 1.55)); }
export function levelOf(xp: number): number {
  let l = 1;
  while (l < MAX_LEVEL && xp >= xpForLevel(l + 1)) l++;
  return l;
}
export function levelProgress(xp: number): { level: number; cur: number; need: number } {
  const l = levelOf(xp);
  if (l >= MAX_LEVEL) return { level: l, cur: 1, need: 1 };
  return { level: l, cur: xp - xpForLevel(l), need: xpForLevel(l + 1) - xpForLevel(l) };
}
const TITLES: [number, string][] = [
  [1, 'Rekrut'], [5, 'Gefreiter'], [10, 'Unteroffizier'], [15, 'Leutnant'], [20, 'Hauptmann'], [28, 'Major'], [36, 'Oberst'],
  [45, 'Brigadegeneral'], [55, 'General'], [65, 'Feldmarschall'], [75, 'Stratege'], [85, 'Eroberer'], [95, 'Weltenherrscher'], [100, 'Legende'],
];
export function titleOf(level: number): string {
  let t = TITLES[0][1];
  for (const [l, n] of TITLES) if (level >= l) t = n;
  return t;
}

// ---------- Erfolge ----------
export interface Ctx { s: GameState; p: Profile; ended: boolean; won: boolean }
export interface Achievement { id: string; name: string; desc: string; xp: number; check: (c: Ctx) => boolean }

const pl = (c: Ctx) => (c.s.player >= 0 ? c.s.nations[c.s.player] : null);
const share = (c: Ctx) => { const n = pl(c); return n ? n.cells / Math.max(1, c.s.map.landCells) : 0; };

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first_blood', name: 'Erster Vorstoß', desc: 'Erobere dein erstes Gebiet.', xp: 20, check: (c) => (pl(c)?.cells ?? 0) > (pl(c)?.startCells ?? 0) },
  { id: 'first_win', name: 'Erster Sieg', desc: 'Gewinne eine Partie.', xp: 100, check: (c) => c.ended && c.won },
  { id: 'wins5', name: 'Seriensieger', desc: 'Gewinne 5 Partien.', xp: 150, check: (c) => c.p.wins >= 5 },
  { id: 'wins25', name: 'Unaufhaltsam', desc: 'Gewinne 25 Partien.', xp: 400, check: (c) => c.p.wins >= 25 },
  { id: 'double', name: 'Verdoppelt', desc: 'Verdopple dein Startgebiet.', xp: 40, check: (c) => { const n = pl(c); return !!n && n.cells >= n.startCells * 2; } },
  { id: 'tenfold', name: 'Zehnfach', desc: 'Verzehnfache dein Startgebiet.', xp: 120, check: (c) => { const n = pl(c); return !!n && n.cells >= n.startCells * 10; } },
  { id: 'quarter', name: 'Großmacht', desc: 'Kontrolliere 25 % der Landfläche.', xp: 100, check: (c) => share(c) >= 0.25 },
  { id: 'half', name: 'Supermacht', desc: 'Kontrolliere 50 % der Landfläche.', xp: 200, check: (c) => share(c) >= 0.5 },
  { id: 'domination', name: 'Weltherrscher', desc: 'Gewinne durch Weltherrschaft.', xp: 300, check: (c) => c.won && c.s.winKind.startsWith('Weltherrschaft') },
  { id: 'capital1', name: 'Hauptstadtjäger', desc: 'Erobere eine feindliche Hauptstadt.', xp: 40, check: (c) => c.s.stats.capitalsTaken >= 1 },
  { id: 'capital5', name: 'Königsmacher', desc: 'Erobere 5 Hauptstädte in einer Partie.', xp: 120, check: (c) => c.s.stats.capitalsTaken >= 5 },
  { id: 'cities10', name: 'Städtesammler', desc: 'Erobere 10 Städte in einer Partie.', xp: 60, check: (c) => c.s.stats.citiesTaken >= 10 },
  { id: 'cities50', name: 'Metropolenherr', desc: 'Erobere 50 Städte in einer Partie.', xp: 160, check: (c) => c.s.stats.citiesTaken >= 50 },
  { id: 'elim1', name: 'Auslöschung', desc: 'Besiege eine Nation vollständig.', xp: 50, check: (c) => c.s.player >= 0 && c.s.nations.some((n) => !n.alive && n.killedBy === c.s.player) },
  { id: 'pocket', name: 'Kesselschlacht', desc: 'Bringe einen Kessel zur Kapitulation.', xp: 60, check: (c) => c.s.stats.pocketsCaptured >= 1 },
  { id: 'naval', name: 'Landung geglückt', desc: 'Führe eine erfolgreiche Seelandung durch.', xp: 50, check: (c) => c.s.stats.navalLandings >= 1 },
  { id: 'naval5', name: 'Herr der Meere', desc: '5 Seelandungen in einer Partie.', xp: 120, check: (c) => c.s.stats.navalLandings >= 5 },
  { id: 'ally1', name: 'Verbündet', desc: 'Schließe ein Bündnis.', xp: 30, check: (c) => c.s.stats.alliancesMade >= 1 },
  { id: 'ally3', name: 'Netzwerker', desc: 'Habe 3 Bündnisse in einer Partie geschlossen.', xp: 80, check: (c) => c.s.stats.alliancesMade >= 3 },
  { id: 'pacifist', name: 'Friedensstifter', desc: 'Erreiche Tag 200, ohne selbst Krieg zu erklären.', xp: 100, check: (c) => c.s.day >= 200 && c.s.stats.warsDeclared === 0 && !!pl(c)?.alive },
  { id: 'tech5', name: 'Forscher', desc: 'Erforsche 5 Technologien in einer Partie.', xp: 40, check: (c) => !!pl(c) && techCount(pl(c)!) >= 5 },
  { id: 'tech20', name: 'Visionär', desc: 'Erforsche 20 Technologien in einer Partie.', xp: 120, check: (c) => !!pl(c) && techCount(pl(c)!) >= 20 },
  { id: 'tech42', name: 'Universalgelehrter', desc: 'Erforsche alle Technologien.', xp: 300, check: (c) => !!pl(c) && techCount(pl(c)!) >= 42 },
  { id: 'build10', name: 'Baumeister', desc: 'Errichte oder verbessere 10 Gebäude in einer Partie.', xp: 40, check: (c) => c.s.stats.buildingsBuilt >= 10 },
  { id: 'build50', name: 'Stadtplaner', desc: '50 Bauaufträge in einer Partie.', xp: 120, check: (c) => c.s.stats.buildingsBuilt >= 50 },
  { id: 'rich', name: 'Schatzkammer', desc: 'Besitze 10.000 Geld.', xp: 60, check: (c) => (pl(c)?.money ?? 0) >= 10000 },
  { id: 'income', name: 'Wirtschaftswunder', desc: 'Erreiche +500 Einnahmen pro Tag.', xp: 100, check: (c) => (pl(c)?.income ?? 0) >= 500 },
  { id: 'army', name: 'Große Armee', desc: 'Rekrutiere 200 Einheiten in einer Partie.', xp: 60, check: (c) => c.s.stats.unitsRecruited >= 200 },
  { id: 'event10', name: 'Krisenmanager', desc: 'Entscheide 10 Ereignisse in einer Partie.', xp: 40, check: (c) => c.s.stats.eventsSeen >= 10 },
  { id: 'mission5', name: 'Pflichtbewusst', desc: 'Erfülle 5 Missionen in einer Partie.', xp: 60, check: (c) => c.s.stats.missionsDone >= 5 },
  { id: 'small', name: 'David gegen Goliath', desc: 'Gewinne mit einer Nation, die mit weniger als 60 Feldern startete.', xp: 250, check: (c) => c.won && (pl(c)?.startCells ?? 999) < 60 },
  { id: 'hard', name: 'Harter Brocken', desc: 'Gewinne auf Schwierigkeit „Schwer“ oder höher.', xp: 200, check: (c) => c.won && c.s.config.difficulty >= 3 },
  { id: 'extreme', name: 'Extremist', desc: 'Gewinne auf „Extrem“.', xp: 350, check: (c) => c.won && c.s.config.difficulty >= 4 },
  { id: 'turns', name: 'Taktiker', desc: 'Gewinne im Rundenmodus.', xp: 120, check: (c) => c.won && c.s.config.mode === 'turns' },
  { id: 'blitz', name: 'Blitzkrieger', desc: 'Gewinne eine Blitzkrieg-Partie.', xp: 100, check: (c) => c.won && c.s.config.mode === 'blitz' },
  { id: 'royale', name: 'Letzter Überlebender', desc: 'Gewinne Battle Royale.', xp: 150, check: (c) => c.won && c.s.config.mode === 'royale' },
  { id: 'village', name: 'Vom Dorf zum Imperium', desc: 'Gründe 5 Städte in einer Partie.', xp: 100, check: (c) => c.s.config.mode === 'village' && (pl(c)?.cityCount ?? 0) >= 5 },
  { id: 'survive5', name: 'Standhaft', desc: 'Überstehe 5 Angriffswellen.', xp: 100, check: (c) => c.s.config.mode === 'survival' && c.s.survivalWave >= 5 && !!pl(c)?.alive },
  { id: 'survive10', name: 'Festung', desc: 'Überstehe alle 10 Angriffswellen.', xp: 250, check: (c) => c.s.config.mode === 'survival' && c.won },
  { id: 'world', name: 'Globalstratege', desc: 'Gewinne auf der Weltkarte.', xp: 200, check: (c) => c.won && c.s.map.spec.type === 'world' },
  { id: 'fantasy', name: 'Fantast', desc: 'Gewinne auf einer Fantasie- oder Inselwelt.', xp: 100, check: (c) => c.won && (c.s.map.spec.type === 'fantasy' || c.s.map.spec.type === 'islands' || c.s.map.spec.type === 'custom') },
  { id: 'custom', name: 'Gründervater', desc: 'Spiele mit einer eigenen Nation.', xp: 30, check: (c) => !!c.s.config.custom && c.s.day >= 10 },
  { id: 'comeback', name: 'Comeback', desc: 'Verliere deine Hauptstadt und gewinne trotzdem.', xp: 200, check: (c) => c.won && (pl(c)?.capitalLostDay ?? -1) >= 0 },
  { id: 'daily', name: 'Tagesform', desc: 'Schließe eine tägliche Herausforderung ab.', xp: 50, check: (c) => Object.keys(c.p.dailies).length >= 1 },
  { id: 'daily7', name: 'Stammgast', desc: 'Schließe 7 tägliche Herausforderungen ab.', xp: 150, check: (c) => Object.keys(c.p.dailies).length >= 7 },
  { id: 'veteran', name: 'Veteran', desc: 'Spiele 20 Partien.', xp: 100, check: (c) => c.p.games >= 20 },
  { id: 'level25', name: 'Aufsteiger', desc: 'Erreiche Level 25.', xp: 0, check: (c) => levelOf(c.p.xp) >= 25 },
  { id: 'level50', name: 'Elite', desc: 'Erreiche Level 50.', xp: 0, check: (c) => levelOf(c.p.xp) >= 50 },
];

/** Prüft Erfolge und schaltet neue frei. Gibt die neu erhaltenen zurück. */
export function checkAchievements(c: Ctx): Achievement[] {
  const out: Achievement[] = [];
  for (const a of ACHIEVEMENTS) {
    if (c.p.achievements[a.id]) continue;
    let ok = false;
    try { ok = a.check(c); } catch { ok = false; }
    if (ok) { c.p.achievements[a.id] = Date.now(); c.p.xp += a.xp; out.push(a); }
  }
  return out;
}

/** XP am Ende einer Partie (aus echten Spielwerten berechnet) */
export function gameXp(s: GameState, won: boolean): { total: number; parts: [string, number][] } {
  const n = s.player >= 0 ? s.nations[s.player] : null;
  const parts: [string, number][] = [];
  if (!n) return { total: 0, parts };
  parts.push(['Teilnahme', 20]);
  const gained = Math.max(0, n.peakCells - n.startCells);
  parts.push(['Eroberte Felder', Math.min(250, Math.round(Math.sqrt(gained) * 3))]);
  parts.push(['Städte', Math.min(150, s.stats.citiesTaken * 3)]);
  parts.push(['Hauptstädte', s.stats.capitalsTaken * 15]);
  parts.push(['Forschung', techCount(n) * 2]);
  parts.push(['Spieltage', Math.min(80, Math.round(s.day / 8))]);
  if (won) parts.push(['Sieg', 150 + s.config.difficulty * 60]);
  const total = parts.reduce((a, b) => a + b[1], 0);
  return { total, parts: parts.filter((p) => p[1] > 0) };
}

// ---------- Tägliche Herausforderung ----------
export function todayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export interface DailySpec { id: string; seed: number; map: 'europe' | 'africa' | 'asia' | 'namerica' | 'samerica' | 'med' | 'fantasy' | 'islands'; mode: 'conquest' | 'blitz' | 'turns'; difficulty: number; desc: string; startKind: 'realistic' | 'random' }

export function dailySpec(key = todayKey()): DailySpec {
  const h = hashString('daily-' + key);
  const maps: DailySpec['map'][] = ['europe', 'africa', 'asia', 'namerica', 'samerica', 'med', 'fantasy', 'islands'];
  const modes: DailySpec['mode'][] = ['blitz', 'conquest', 'blitz', 'turns'];
  const map = maps[h % maps.length];
  const mode = modes[(h >>> 4) % modes.length];
  const difficulty = 2 + ((h >>> 8) % 2);
  const startKind = (h >>> 12) % 3 === 0 ? 'random' : 'realistic';
  const desc = mode === 'blitz' ? 'Erreiche in 8 Minuten die höchste Punktzahl.' : mode === 'turns' ? 'Höchste Punktzahl nach 30 Runden.' : 'Höchste Punktzahl nach 300 Spieltagen.';
  return { id: key, seed: h, map, mode, difficulty, desc, startKind };
}

// ---------- Feste Herausforderungen ----------
export interface Challenge { id: string; name: string; desc: string; map: string; country: string | null; mode: string; difficulty: number; xp: number; victory: string[] }

export const CHALLENGES: Challenge[] = [
  { id: 'lux', name: 'Großherzogtum', desc: 'Gewinne als Luxemburg auf der Europakarte (Bündnis- oder Herrschaftssieg).', map: 'europe', country: '442', mode: 'conquest', difficulty: 2, xp: 400, victory: ['domination', 'alliance'] },
  { id: 'poland', name: 'Zwischen den Fronten', desc: 'Gewinne als Polen auf der Europakarte.', map: 'europe', country: '616', mode: 'conquest', difficulty: 2, xp: 250, victory: ['domination'] },
  { id: 'japan', name: 'Inselreich', desc: 'Gewinne als Japan auf der Asienkarte.', map: 'asia', country: '392', mode: 'conquest', difficulty: 2, xp: 300, victory: ['domination'] },
  { id: 'uruguay', name: 'Kleiner Riese', desc: 'Gewinne als Uruguay in Südamerika.', map: 'samerica', country: '858', mode: 'conquest', difficulty: 2, xp: 300, victory: ['domination'] },
  { id: 'egypt', name: 'Am Nil', desc: 'Gewinne als Ägypten im Mittelmeerraum.', map: 'med', country: '818', mode: 'conquest', difficulty: 2, xp: 250, victory: ['domination'] },
  { id: 'canada', name: 'Der Norden', desc: 'Gewinne als Kanada in Nordamerika.', map: 'namerica', country: '124', mode: 'conquest', difficulty: 3, xp: 300, victory: ['domination'] },
  { id: 'nigeria', name: 'Afrikanische Einheit', desc: 'Gewinne als Nigeria auf der Afrikakarte.', map: 'africa', country: '566', mode: 'conquest', difficulty: 2, xp: 250, victory: ['domination'] },
  { id: 'blitz_ger', name: 'Blitzkrieg Europa', desc: 'Erreiche als Deutschland den Blitzkrieg-Sieg.', map: 'europe', country: '276', mode: 'blitz', difficulty: 3, xp: 200, victory: ['score'] },
  { id: 'swiss', name: 'Neutralität vorbei', desc: 'Gewinne als Schweiz auf der Weltkarte.', map: 'world', country: '756', mode: 'conquest', difficulty: 2, xp: 500, victory: ['domination'] },
  { id: 'survival_world', name: 'Letzte Bastion', desc: 'Überlebe als Island 10 Wellen auf der Europakarte.', map: 'europe', country: '352', mode: 'survival', difficulty: 2, xp: 350, victory: ['waves'] },
];
