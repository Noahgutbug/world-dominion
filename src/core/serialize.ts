import { createGame, landIndex, SAVE_VERSION } from './create';
import { clearHeaps } from './combat';
import { computeBorders, computeFortField, rebuildBuildingIndex } from './derived';
import { computeSupply } from './supply';
import { economyDay } from './economy';
import { recomputeMods } from './state';
import type { GameState } from './types';
import type { MapData } from '../mapgen/types';

// ---------- Kodierung ----------
export function toB64(u8: Uint8Array): string {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < u8.length; i += CH) s += String.fromCharCode.apply(null, u8.subarray(i, i + CH) as unknown as number[]);
  return btoa(s);
}
export function fromB64(b: string): Uint8Array {
  const s = atob(b);
  const u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return u;
}
/** Lauflängenkodierung: [Wert, Anzahl, Wert, Anzahl, ...] */
export function rle(arr: ArrayLike<number>): string {
  const out: number[] = [];
  let i = 0;
  while (i < arr.length) {
    const v = arr[i];
    let j = i + 1;
    while (j < arr.length && arr[j] === v) j++;
    out.push(v, j - i);
    i = j;
  }
  return toB64(new Uint8Array(Int32Array.from(out).buffer));
}
export function unrle<T extends Int16Array | Uint8Array>(b: string, target: T): T {
  const u = fromB64(b);
  const d = new Int32Array(u.buffer, u.byteOffset, u.byteLength >> 2);
  let k = 0;
  for (let i = 0; i < d.length; i += 2) { target.fill(d[i] as never, k, k + d[i + 1]); k += d[i + 1]; }
  return target;
}
function ratioQ(cur: Float32Array, base: Float32Array): Uint8Array {
  const q = new Uint8Array(cur.length);
  for (let i = 0; i < cur.length; i++) q[i] = base[i] > 0 ? Math.max(0, Math.min(255, Math.round((cur[i] / base[i]) * 100))) : 100;
  return q;
}
function sparseDiff(a: ArrayLike<number>, b: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) out.push(i, a[i]);
  return out;
}

export interface SaveFile {
  format: 'world-dominion-save';
  version: number;
  savedAt: number;
  config: GameState['config'];
  meta: { nation: string; day: number; round: number; mode: string; map: string; cells: number };
  data: any;
}

/** Spielstand in ein JSON-fähiges Objekt umwandeln */
export function serialize(s: GameState, pristine: MapData): SaveFile {
  const p = s.player >= 0 ? s.nations[s.player] : null;
  const data = {
    rngState: s.rngState, tick: s.tick, day: s.day, player: s.player,
    owner: rle(s.owner), resist: rle(s.resist), neutralDef: rle(s.neutralDef),
    pop: rle(ratioQ(s.pop, s.map.basePop)), econ: rle(ratioQ(s.econ, s.map.baseEcon)),
    flagsDiff: sparseDiff(s.map.flags, pristine.flags),
    basePopDiff: sparseDiff(s.map.basePop, pristine.basePop),
    baseEconDiff: sparseDiff(s.map.baseEcon, pristine.baseEcon),
    cities: s.map.cities,
    buildings: s.buildings, nations: s.nations, attacks: s.attacks,
    rel: toB64(s.rel), opinion: toB64(new Uint8Array(s.opinion.buffer)), relUntil: toB64(new Uint8Array(s.relUntil.buffer)),
    trade: toB64(s.trade), sanction: toB64(s.sanction), warGain: toB64(new Uint8Array(s.warGain.buffer)),
    news: s.news, pendingEvents: s.pendingEvents, offers: s.offers, missions: s.missions, nextId: s.nextId, turn: s.turn,
    winner: s.winner, winKind: s.winKind, playerWon: s.playerWon, playerLost: s.playerLost, continueAfterEnd: s.continueAfterEnd,
    stats: s.stats, survivalWave: s.survivalWave, nextWaveDay: s.nextWaveDay, econLeader: s.econLeader, playTimeSec: s.playTimeSec,
    lastEventDay: s.lastEventDay, ecoStreak: s.ecoStreak, nextMissionDay: s.nextMissionDay, noAllyCells: s.noAllyCells,
    timelapse: { initial: rle(s.timelapse.initial), frames: s.timelapse.frames.map((f) => ({ day: f.day, d: toB64(new Uint8Array(f.data.buffer, f.data.byteOffset, f.data.byteLength)) })) },
  };
  return {
    format: 'world-dominion-save', version: SAVE_VERSION, savedAt: Date.now(), config: s.config,
    meta: { nation: p?.name ?? 'Beobachter', day: s.day, round: s.turn.round, mode: s.config.mode, map: s.map.name, cells: p?.cells ?? 0 },
    data,
  };
}

/** Migration älterer Versionen */
export function migrate(f: SaveFile): SaveFile {
  if (f.version < 3) {
    // v1/v2 hatten noch keine Missionszähler
    f.data.ecoStreak ??= 0; f.data.nextMissionDay ??= f.data.day + 5; f.data.noAllyCells ??= 0;
    f.version = 3;
  }
  return f;
}

/** Spielstand wiederherstellen. Die Karte wird deterministisch neu erzeugt und übergeben. */
export function deserialize(f0: SaveFile, map: MapData): GameState {
  const f = migrate(f0);
  const pristine = { flags: Uint8Array.from(map.flags), basePop: Float32Array.from(map.basePop), baseEcon: Float32Array.from(map.baseEcon) };
  const d = f.data;
  for (let i = 0; i < d.flagsDiff.length; i += 2) map.flags[d.flagsDiff[i]] = d.flagsDiff[i + 1];
  for (let i = 0; i < d.basePopDiff.length; i += 2) map.basePop[d.basePopDiff[i]] = d.basePopDiff[i + 1];
  for (let i = 0; i < d.baseEconDiff.length; i += 2) map.baseEcon[d.baseEconDiff[i]] = d.baseEconDiff[i + 1];
  void pristine;
  const s = createGame(f.config, map);
  map.cities = d.cities;
  s.rngState = d.rngState; s.tick = d.tick; s.day = d.day; s.player = d.player;
  unrle(d.owner, s.owner); unrle(d.resist, s.resist); unrle(d.neutralDef, s.neutralDef);
  const pq = unrle(d.pop, new Uint8Array(s.owner.length)), eq = unrle(d.econ, new Uint8Array(s.owner.length));
  for (let i = 0; i < s.owner.length; i++) { s.pop[i] = map.basePop[i] * pq[i] / 100; s.econ[i] = map.baseEcon[i] * eq[i] / 100; }
  s.buildings = d.buildings; s.nations = d.nations; s.attacks = d.attacks;
  s.rel = fromB64(d.rel);
  s.opinion = new Int8Array(fromB64(d.opinion).buffer);
  s.relUntil = new Int32Array(fromB64(d.relUntil).buffer);
  s.trade = fromB64(d.trade); s.sanction = fromB64(d.sanction);
  s.warGain = new Int32Array(fromB64(d.warGain).buffer);
  s.news = d.news; s.pendingEvents = d.pendingEvents; s.offers = d.offers; s.missions = d.missions; s.nextId = d.nextId; s.turn = d.turn;
  s.winner = d.winner; s.winKind = d.winKind; s.playerWon = d.playerWon; s.playerLost = d.playerLost; s.continueAfterEnd = d.continueAfterEnd;
  s.stats = d.stats; s.survivalWave = d.survivalWave; s.nextWaveDay = d.nextWaveDay; s.econLeader = d.econLeader; s.playTimeSec = d.playTimeSec;
  s.lastEventDay = d.lastEventDay; s.ecoStreak = d.ecoStreak; s.nextMissionDay = d.nextMissionDay; s.noAllyCells = d.noAllyCells;
  s.timelapse = {
    initial: unrle(d.timelapse.initial, new Int16Array(s.owner.length)),
    frames: d.timelapse.frames.map((fr: any) => { const u = fromB64(fr.d); return { day: fr.day, data: new Int32Array(u.buffer, u.byteOffset, u.byteLength >> 2) }; }),
    lastSnap: Int16Array.from(s.owner),
  };
  clearHeaps(s);
  s.land = landIndex(s.owner);
  for (const nat of s.nations) recomputeMods(s, nat);
  rebuildBuildingIndex(s);
  computeFortField(s);
  computeBorders(s);
  computeSupply(s);
  economyDay(s, true, true);
  s.dirty = { x0: 0, y0: 0, x1: map.w - 1, y1: map.h - 1, any: true };
  return s;
}
