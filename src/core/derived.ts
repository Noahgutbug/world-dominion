import { B_FORT, NEUTRAL, WATER } from './defs';
import { addMod, news, relOf, setRel } from './state';
import type { GameState } from './types';
import { Rel } from './types';

export function markDirty(s: GameState, x: number, y: number) {
  const d = s.dirty;
  if (!d.any) { d.x0 = d.x1 = x; d.y0 = d.y1 = y; d.any = true; return; }
  if (x < d.x0) d.x0 = x; else if (x > d.x1) d.x1 = x;
  if (y < d.y0) d.y0 = y; else if (y > d.y1) d.y1 = y;
}

export function rebuildBuildingIndex(s: GameState) {
  s.bAt.fill(0);
  s.buildings.forEach((b, i) => { s.bAt[b.cell] = i + 1; });
}

export function computeFortField(s: GameState) {
  s.fort.fill(0);
  const { w, h } = s.map;
  for (const b of s.buildings) {
    if (b.type !== B_FORT || b.build > 0) continue;
    const cx = b.cell % w, cy = (b.cell / w) | 0;
    const r = 2 + Math.ceil(b.level / 2);
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const c = y * w + x;
      if (s.owner[c] !== b.owner) continue;
      if (b.level > s.fort[c]) s.fort[c] = b.level;
    }
  }
}

/** Gemeinsame Grenzlängen aller Nationen (inkl. Neutral in Spalte n) und Beispielzellen */
export function computeBorders(s: GameState) {
  const n = s.nations.length;
  const n1 = n + 1;
  s.border.fill(0);
  const { w, h } = s.map;
  const o = s.owner;
  const bc = s.borderCell;
  const land = s.land;
  const last = w * (h - 1);
  for (let li = 0; li < land.length; li++) {
    const i = land[li];
    const a = o[i];
    if ((i + 1) % w !== 0) {
      const b = o[i + 1];
      if (b !== a && b !== WATER) pair(a, b, i, i + 1);
    }
    if (i < last) {
      const b = o[i + w];
      if (b !== a && b !== WATER) pair(a, b, i, i + w);
    }
  }
  function pair(a: number, b: number, ia: number, ib: number) {
    const ai = a < 0 ? n : a, bi = b < 0 ? n : b;
    s.border[ai * n1 + bi]++;
    s.border[bi * n1 + ai]++;
    // Beispielzellen: Zelle von b, die an a grenzt (zufällig gestreut)
    if ((ia * 2654435761 >>> 28) === 3 || bc[ai * n1 + bi] < 0) bc[ai * n1 + bi] = ib;
    if ((ib * 2654435761 >>> 28) === 5 || bc[bi * n1 + ai] < 0) bc[bi * n1 + ai] = ia;
  }
}

/** Besitzwechsel einer Zelle mit allen Folgen */
export function setOwner(s: GameState, c: number, nw: number) {
  const old = s.owner[c];
  if (old === nw) return;
  s.owner[c] = nw;
  s.ownerVersion++;
  const w = s.map.w;
  markDirty(s, c % w, (c / w) | 0);
  if (old >= 0) s.nations[old].cells--;
  if (nw >= 0) {
    const nat = s.nations[nw];
    nat.cells++;
    if (nat.cells > nat.peakCells) nat.peakCells = nat.cells;
  }
  s.resist[c] = nw >= 0 && s.core[c] !== nw ? 200 : 0;
  s.pop[c] *= 0.93;
  s.econ[c] *= 0.82;
  if (s.fort[c] && old >= 0) s.fort[c] = 0;
  if (old >= 0 && nw >= 0) {
    s.warGain[nw * s.nations.length + old]++;
  }
  const bi = s.bAt[c];
  if (bi) {
    const b = s.buildings[bi - 1];
    if (nw < 0) { b.owner = -1; }
    else { b.owner = nw; if (b.level > 1) b.level--; }
  }
  if (s.map.flags[c] & 4) onCityCaptured(s, c, old, nw);
  if (old >= 0 && s.nations[old].cells <= 0) eliminate(s, old, nw);
}

function onCityCaptured(s: GameState, c: number, old: number, nw: number) {
  const city = s.map.cities.find((x) => x.cell === c);
  if (!city || nw < 0) return;
  const att = s.nations[nw];
  att.citiesCaptured++;
  if (nw === s.player) s.stats.citiesTaken++;
  if (old >= 0) {
    const def = s.nations[old];
    if (def.capital === c) {
      def.capital = -1;
      def.capitalLostDay = s.day;
      addMod(s, def, 'stability', -15, 60, 'Hauptstadt verloren');
      addMod(s, def, 'income', -0.15, 60, 'Hauptstadt verloren');
      const loot = Math.max(0, def.money * 0.25);
      def.money -= loot;
      att.money += loot;
      if (nw === s.player) s.stats.capitalsTaken++;
      news(s, `${def.name} verliert die Hauptstadt ${city.name} an ${att.name}.`, 'capital', old);
    } else if (city.size >= 2) {
      news(s, `${att.name} erobert ${city.name}.`, 'war', nw);
    }
  }
}

export function eliminate(s: GameState, n: number, by: number) {
  const nat = s.nations[n];
  if (!nat.alive) return;
  nat.alive = false;
  nat.eliminatedDay = s.day;
  nat.killedBy = by;
  nat.capital = -1;
  nat.units.fill(0);
  nat.queue = [];
  for (const a of s.attacks) if (a.attacker === n) a.units.fill(0);
  for (let k = 0; k < s.nations.length; k++) if (k !== n && relOf(s, n, k) !== Rel.PEACE) setRel(s, n, k, Rel.PEACE);
  const byName = by >= 0 ? s.nations[by].name : 'Aufständische';
  news(s, `${nat.name} wurde von ${byName} besiegt.`, 'elim', n);
}

/** Nation wählt neue Hauptstadt (größte eigene Stadt, sonst bevölkerungsreichste Zelle) */
export function relocateCapital(s: GameState, n: number, target = -1): boolean {
  const nat = s.nations[n];
  let best = target;
  if (best < 0) {
    let bv = -1;
    for (const city of s.map.cities) {
      if (s.owner[city.cell] !== n) continue;
      const v = city.size * 1000 + s.pop[city.cell] + (s.supply[city.cell] ?? 0);
      if (v > bv) { bv = v; best = city.cell; }
    }
    if (best < 0) {
      let bp = -1;
      for (let i = 0; i < s.owner.length; i++) if (s.owner[i] === n && s.pop[i] > bp) { bp = s.pop[i]; best = i; }
    }
  }
  if (best < 0 || s.owner[best] !== n) return false;
  nat.capital = best;
  const city = s.map.cities.find((c) => c.cell === best);
  if (city) nat.capitalName = city.name;
  else {
    const base = nat.capitalName.replace(/ \(neu\)$/, '');
    const nm = base + ' (neu)';
    s.map.cities.push({ name: nm, cell: best, size: 1, port: false, capital: true, country: n });
    s.map.flags[best] |= 4;
    nat.capitalName = nm;
  }
  return true;
}

/** Überträgt bis zu count Grenzzellen von from an to (für Abtretungen/Kauf) */
export function transferBorderCells(s: GameState, from: number, to: number, count: number): number {
  const { w, h } = s.map;
  const q: number[] = [];
  const seen = new Uint8Array(s.owner.length);
  for (let i = 0; i < s.owner.length; i++) {
    if (s.owner[i] !== from) continue;
    const x = i % w, y = (i / w) | 0;
    if ((x > 0 && s.owner[i - 1] === to) || (x < w - 1 && s.owner[i + 1] === to) || (y > 0 && s.owner[i - w] === to) || (y < h - 1 && s.owner[i + w] === to)) {
      q.push(i); seen[i] = 1;
    }
  }
  let moved = 0, qh = 0;
  while (qh < q.length && moved < count) {
    const c = q[qh++];
    if (s.owner[c] !== from) continue;
    if (c === s.nations[from].capital && s.nations[from].cells > 1) continue;
    setOwner(s, c, to);
    s.resist[c] = 60;
    moved++;
    const x = c % w, y = (c / w) | 0;
    const nb = [x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1, y > 0 ? c - w : -1, y < h - 1 ? c + w : -1];
    for (const m of nb) if (m >= 0 && !seen[m] && s.owner[m] === from) { seen[m] = 1; q.push(m); }
  }
  return moved;
}

export function neighbors4(w: number, h: number, c: number, out: number[]): number[] {
  out.length = 0;
  const x = c % w, y = (c / w) | 0;
  if (x > 0) out.push(c - 1);
  if (x < w - 1) out.push(c + 1);
  if (y > 0) out.push(c - w);
  if (y < h - 1) out.push(c + w);
  return out;
}

export const isLand = (s: GameState, c: number) => s.owner[c] !== WATER;
export const isNeutral = (s: GameState, c: number) => s.owner[c] === NEUTRAL;
