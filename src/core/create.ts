import { NEUTRAL, PERSONALITIES, UNIT_COUNT, WATER, type Personality } from './defs';
import { Rng, hashString } from './rng';
import { TECHS } from './techs';
import type { FlagDesign, GameConfig, GameState, Nation } from './types';
import type { MapData } from '../mapgen/types';
import { recomputeMods } from './state';
import { computeBorders, computeFortField, rebuildBuildingIndex } from './derived';
import { computeSupply } from './supply';
import { economyDay } from './economy';
import { snapTimelapse } from './timelapse';
import { genNationName } from '../mapgen/common';

export const SAVE_VERSION = 3;

function hex(c: [number, number, number]) {
  return '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

export function autoFlag(key: string, color: [number, number, number]): FlagDesign {
  const h = hashString(key);
  const light: [number, number, number] = [235, 232, 220];
  const dark: [number, number, number] = [color[0] * 0.45, color[1] * 0.45, color[2] * 0.45];
  const accents = ['#FACC15', '#EF4444', '#1E3A8A', '#F8FAFC', '#111827', '#16A34A'];
  return {
    pattern: h % 10,
    colors: [hex(color), h & 16 ? hex(light) : hex(dark), accents[(h >>> 8) % accents.length]],
    emblem: (h >>> 4) % 6,
  };
}

function hexToRgb(h: string): [number, number, number] {
  const v = parseInt(h.replace('#', ''), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function makeNation(id: number, key: string, name: string, color: [number, number, number], capital: number, capitalName: string, pers: Personality, rng: Rng): Nation {
  return {
    id, key, name, color, flag: autoFlag(key, color), isPlayer: false, alive: true, personality: pers,
    gov: rng.int(5), focus: rng.int(5), capital, capitalName, originalCapital: capital, capitalLostDay: -1,
    money: 100, oil: 50, research: 0, manpower: 0, stability: 65, weariness: 0, reputation: 60, tax: 0.25,
    units: new Array(UNIT_COUNT).fill(0), queue: [], techs: new Array(TECHS.length).fill(0), researching: -1,
    researchProgress: 0, researchDays: 0, mods: [], autoEconomy: true, autoArmy: true, autoDefense: true, defenseLines: {},
    cells: 0, population: 0, income: 0, grossIncome: 0, expenses: 0, incomeBreakdown: {}, energyProd: 0, energyUse: 0,
    industry: 0, oilProd: 0, oilUse: 0, rpPerDay: 0, manpowerCap: 0, strength: 0, power: 0,
    peakCells: 0, startCells: 0, lostUnits: 0, killedUnits: 0, citiesCaptured: 0, aiNext: rng.int(40), aiGoal: -1, aiMemory: {},
    eliminatedDay: -1, mc: {}, warStart: {}, hasPort: false, bsum: new Array(11).fill(0), oilCells: 0, econSum: 0,
    resistShare: 0, cityCount: 0, recentLosses: 0,
  };
}

function armyFrom(mil: number, gdp: number, pop: number, coastal: boolean, mult: number): number[] {
  const u = new Array(UNIT_COUNT).fill(0);
  const total = Math.max(3, mil * 0.5 * mult);
  const rich = Math.min(1, (gdp / Math.max(0.1, pop)) / 40); // BIP pro Kopf (Tsd.)
  u[0] = total * (0.62 - rich * 0.15);
  u[1] = total * (0.08 + rich * 0.08);
  u[2] = total * 0.12;
  u[3] = total * (0.03 + rich * 0.05);
  u[4] = coastal ? total * (0.02 + rich * 0.03) : 0;
  u[5] = total * 0.05;
  u[6] = total * 0.03;
  return u.map((v) => Math.round(v * 10) / 10);
}

export function landIndex(owner: Int16Array): Int32Array {
  let k = 0;
  for (let i = 0; i < owner.length; i++) if (owner[i] !== WATER) k++;
  const out = new Int32Array(k);
  k = 0;
  for (let i = 0; i < owner.length; i++) if (owner[i] !== WATER) out[k++] = i;
  return out;
}

export function createGame(cfg: GameConfig, map: MapData): GameState {
  const rng = new Rng(cfg.seed ^ 0x5bd1e995);
  const Ncell = map.w * map.h;
  const owner = new Int16Array(Ncell);
  const neutralDef = new Uint8Array(Ncell);
  const resMult = cfg.startRes === 'low' ? 0.55 : cfg.startRes === 'high' ? 1.8 : 1;
  const nations: Nation[] = [];
  const royale = cfg.mode === 'royale' || cfg.mode === 'village';
  const persPick = (): Personality => PERSONALITIES[rng.int(PERSONALITIES.length)];

  // Spieler-Land bestimmen
  let playerCountry = -1;
  if (cfg.playerCountry) playerCountry = map.countries.findIndex((c) => c.key === cfg.playerCountry);
  if (cfg.custom && cfg.custom.startCell >= 0 && !royale) {
    const o = map.initOwner[cfg.custom.startCell];
    if (o >= 0) playerCountry = o;
  }

  if (!royale) {
    // Auswahl der Nationen: Spieler + die stärksten N Länder
    const order = map.countries.map((c, i) => i).filter((i) => i !== playerCountry)
      .sort((a, b) => (map.countries[b].gdp + map.countries[b].mil * 3) - (map.countries[a].gdp + map.countries[a].mil * 3));
    const humanIdx = (cfg.online?.humans ?? []).map((k) => map.countries.findIndex((c) => c.key === k)).filter((i) => i >= 0);
    const keep = new Set(order.filter((i) => !humanIdx.includes(i)).slice(0, Math.max(1, cfg.opponents)));
    if (playerCountry >= 0) keep.add(playerCountry);
    for (const i of humanIdx) keep.add(i);
    const idxMap = new Int16Array(map.countries.length).fill(NEUTRAL);
    map.countries.forEach((co, ci) => {
      if (!keep.has(ci)) return;
      idxMap[ci] = nations.length;
      const pers: Personality = cfg.startKind === 'random' ? persPick() : persPick();
      const nat = makeNation(nations.length, co.key, co.name, co.color, co.capitalCell, co.capitalName, pers, rng);
      let mil = co.mil, gdp = co.gdp, pop = co.pop;
      if (cfg.startKind === 'random') {
        const areaF = Math.sqrt(co.cells);
        mil = areaF * (3 + rng.next() * 6);
        gdp = areaF * (20 + rng.next() * 60);
      }
      nat.units = armyFrom(mil, gdp, pop, true, resMult);
      nat.money = Math.round((gdp * 0.45 + 60) * resMult);
      nat.oil = 40 + gdp * 0.02;
      nations.push(nat);
    });
    for (let i = 0; i < Ncell; i++) {
      const o = map.initOwner[i];
      if (o === WATER) { owner[i] = WATER; continue; }
      if (o >= 0 && idxMap[o] >= 0) owner[i] = idxMap[o];
      else {
        owner[i] = NEUTRAL;
        if (o >= 0) {
          const co = map.countries[o];
          neutralDef[i] = Math.max(20, Math.min(200, 20 + (co.mil / Math.max(1, co.cells)) * 250));
        } else neutralDef[i] = 25;
      }
    }
    if (playerCountry >= 0) playerCountry = idxMap[playerCountry];
    // Online: alle weiteren menschlichen Spieler markieren
    for (const i of humanIdx) {
      const nat = nations[idxMap[i]];
      if (nat) { nat.isPlayer = true; nat.autoEconomy = false; nat.autoArmy = true; }
    }
  } else {
    // Battle Royale / Vom Dorf zum Imperium: alles neutral, kleine Startgebiete
    for (let i = 0; i < Ncell; i++) {
      owner[i] = map.initOwner[i] === WATER ? WATER : NEUTRAL;
      neutralDef[i] = cfg.mode === 'village' ? 10 : 18;
    }
    const count = Math.max(2, cfg.opponents + 1);
    const radius = cfg.mode === 'village' ? 2 : 4;
    const land: number[] = [];
    for (let i = 0; i < Ncell; i++) if (owner[i] === NEUTRAL && map.terrain[i] !== 3 && map.terrain[i] !== 7) land.push(i);
    const spawns: number[] = [];
    const w = map.w;
    const minD = Math.sqrt(land.length / count) * 0.6;
    // Spieler-Startposition
    if (cfg.custom && cfg.custom.startCell >= 0 && owner[cfg.custom.startCell] === NEUTRAL) spawns.push(cfg.custom.startCell);
    else if (playerCountry >= 0) spawns.push(map.countries[playerCountry].capitalCell);
    for (let t = 0; spawns.length < count && t < count * 400; t++) {
      const c = land[rng.int(land.length)];
      const x = c % w, y = (c / w) | 0;
      let ok = true;
      for (const s of spawns) {
        const dx = s % w - x, dy = ((s / w) | 0) - y;
        if (dx * dx + dy * dy < minD * minD * (t > count * 200 ? 0.25 : 1)) { ok = false; break; }
      }
      if (ok) spawns.push(c);
    }
    const usedNames = new Set<string>();
    spawns.forEach((c, i) => {
      const o = map.initOwner[c];
      let name = o >= 0 ? map.countries[o].name : genNationName(() => rng.next());
      if (usedNames.has(name)) name = genNationName(() => rng.next());
      usedNames.add(name);
      const key = o >= 0 ? map.countries[o].key + '_' + i : 'R' + i;
      const color = o >= 0 ? map.countries[o].color : ([rng.int(200) + 40, rng.int(200) + 40, rng.int(200) + 40] as [number, number, number]);
      const city = map.cities.find((ct) => ct.cell === c);
      const capName = city ? city.name : o >= 0 ? map.countries[o].capitalName : 'Siedlung';
      const nat = makeNation(i, key, name, color, c, capName, persPick(), rng);
      nat.units = cfg.mode === 'village' ? [6 * resMult, 0, 0, 0, 0, 0, 0] : [22 * resMult, 3 * resMult, 3 * resMult, 0, 0, 1, 1];
      nat.money = (cfg.mode === 'village' ? 120 : 220) * resMult;
      nat.oil = 20;
      nations.push(nat);
      const cx = c % w, cy = (c / w) | 0;
      for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
        if (dx * dx + dy * dy > radius * radius + 1) continue;
        const x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= w || y >= map.h) continue;
        const cc = y * w + x;
        if (owner[cc] === NEUTRAL) owner[cc] = i;
      }
      if (!city) {
        map.cities.push({ name: capName, cell: c, size: 1, port: false, capital: true, country: i });
        map.flags[c] |= 4;
      }
    });
    if (playerCountry >= 0 || cfg.custom) playerCountry = 0;
  }

  // Überlebensmodus: Plätze für Angriffswellen
  if (cfg.mode === 'survival') {
    for (let k = 0; k < 10; k++) {
      const nat = makeNation(nations.length, 'WAVE' + k, `Invasoren ${k + 1}`, [150, 40, 40 + k * 8], -1, 'Brückenkopf', 'aggressive', rng);
      nat.alive = false; nat.wave = k + 1;
      nations.push(nat);
    }
  }

  const n = nations.length;
  const player = cfg.playerCountry || cfg.custom ? playerCountry : -1;
  if (player >= 0) {
    const p = nations[player];
    p.isPlayer = true;
    p.autoEconomy = false;
    p.autoArmy = true; // Einsteigerfreundlich; im Militär-Panel abschaltbar
    if (cfg.custom) {
      p.name = cfg.custom.name || p.name;
      p.capitalName = cfg.custom.capital || p.capitalName;
      p.color = hexToRgb(cfg.custom.color);
      p.flag = cfg.custom.flag;
      p.gov = cfg.custom.gov;
      p.focus = cfg.custom.focus;
      p.key = 'CUSTOM';
    }
  }

  const st: GameState = {
    version: SAVE_VERSION, config: cfg, map, rngState: (cfg.seed * 2654435761) >>> 0, tick: 0, day: 0,
    owner, core: Int16Array.from(owner), supply: new Uint8Array(Ncell).fill(255), resist: new Uint8Array(Ncell),
    pop: Float32Array.from(map.basePop), econ: Float32Array.from(map.baseEcon), neutralDef, buildings: [], bAt: new Int32Array(Ncell),
    nations, player, attacks: [], rel: new Uint8Array(n * n), opinion: new Int8Array(n * n), relUntil: new Int32Array(n * n),
    trade: new Uint8Array(n * n), sanction: new Uint8Array(n * n), border: new Uint32Array((n + 1) * (n + 1)),
    news: [], pendingEvents: [], offers: [], missions: [], nextId: 1,
    turn: { round: 1, phase: 'plan', ap: 5, apMax: 5, resolveTicks: 0, planStart: 0, report: null },
    winner: -1, winKind: '', playerWon: false, playerLost: false, continueAfterEnd: false,
    stats: { maxCells: 0, maxPower: 0, battlesWon: 0, citiesTaken: 0, capitalsTaken: 0, alliancesMade: 0, warsDeclared: 0, techsResearched: 0,
      buildingsBuilt: 0, unitsRecruited: 0, eventsSeen: 0, missionsDone: 0, treatiesBroken: 0, navalLandings: 0, peakIncome: 0, pocketsCaptured: 0 },
    timelapse: { initial: Int16Array.from(owner), frames: [], lastSnap: Int16Array.from(owner) },
    dirty: { x0: 0, y0: 0, x1: map.w - 1, y1: map.h - 1, any: true }, ownerVersion: 0,
    survivalWave: 0, nextWaveDay: 300, econLeader: -1, playTimeSec: 0, lastEventDay: 0, pendingPocketCheck: 0,
    rules: { econ: 1, speed: 1, recruit: 1, neutralCost: 1, cellIncome: 0, cellManpower: 0 },
    fort: new Uint8Array(Ncell), borderCell: new Int32Array((n + 1) * (n + 1)).fill(-1), warGain: new Int32Array(n * n), lastIncomeRank: -1, land: landIndex(owner), ecoStreak: 0, nextMissionDay: 5, noAllyCells: 0,
  };
  if (cfg.mode === 'blitz') st.rules = { econ: 2, speed: 1.5, recruit: 2, neutralCost: 0.7, cellIncome: 0.02, cellManpower: 0.01 };
  if (cfg.mode === 'royale') st.rules = { econ: 1.4, speed: 1.3, recruit: 1.5, neutralCost: 0.8, cellIncome: 0.12, cellManpower: 0.03 };
  if (cfg.mode === 'village') st.rules = { econ: 1.5, speed: 1.2, recruit: 1.5, neutralCost: 0.6, cellIncome: 0.1, cellManpower: 0.025 };
  if (cfg.mode === 'tutorial') st.rules = { econ: 2, speed: 1.4, recruit: 2, neutralCost: 0.7, cellIncome: 0.05, cellManpower: 0.02 };

  // Beziehungen
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
    if (a === b) continue;
    st.opinion[a * n + b] = Math.round(rng.next() * 40 - 12);
  }
  for (const nat of nations) recomputeMods(st, nat);
  rebuildBuildingIndex(st);
  computeFortField(st);
  computeBorders(st);
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
    if (st.border[a * (n + 1) + b] > 0) { st.opinion[a * n + b] -= 6; st.opinion[b * n + a] -= 6; }
    const ca = nations[a].capital >= 0 ? map.continent[nations[a].capital] : 0;
    const cb = nations[b].capital >= 0 ? map.continent[nations[b].capital] : 0;
    if (ca && ca === cb) { st.opinion[a * n + b] += 8; st.opinion[b * n + a] += 8; }
  }
  computeSupply(st);
  economyDay(st, true);
  for (const nat of nations) {
    nat.manpower = nat.manpowerCap * 0.4;
    nat.startCells = nat.cells;
    nat.peakCells = nat.cells;
  }
  if (cfg.mode === 'turns') {
    st.turn.phase = 'plan';
  }
  snapTimelapse(st, true);
  return st;
}
