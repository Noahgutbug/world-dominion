import {
  ATTACK_TYPES, F_COAST, F_RIVER, NEUTRAL, TERRAIN_DEF, TERRAIN_SPEED, TERRAIN_TANK, UNITS, U_AA, U_AIR, U_ART, U_INF, U_NAVY, U_TANK, U_TRANS, WATER, type AttackType,
} from './defs';
import { allied, atWar, mod, news, rand, unitCount } from './state';
import { setOwner } from './derived';
import { TECHS } from './techs';
import type { Attack, GameState } from './types';

/** Binärer Heap für Frontzellen (Priorität klein = früher) */
export class CellHeap {
  c: number[] = []; p: number[] = []; g: number[] = [];
  get size() { return this.c.length; }
  push(c: number, p: number, g: number) {
    const C = this.c, P = this.p, G = this.g;
    C.push(c); P.push(p); G.push(g);
    let i = C.length - 1;
    while (i > 0) {
      const pa = (i - 1) >> 1;
      if (P[pa] <= P[i]) break;
      [C[pa], C[i]] = [C[i], C[pa]]; [P[pa], P[i]] = [P[i], P[pa]]; [G[pa], G[i]] = [G[i], G[pa]];
      i = pa;
    }
  }
  /** Entfernt die Spitze, liefert [Zelle, g] */
  pop(): [number, number] {
    const C = this.c, P = this.p, G = this.g;
    const rc = C[0], rg = G[0];
    const lc = C.pop()!, lp = P.pop()!, lg = G.pop()!;
    if (C.length) {
      C[0] = lc; P[0] = lp; G[0] = lg;
      let i = 0;
      const n = C.length;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < n && P[l] < P[m]) m = l;
        if (r < n && P[r] < P[m]) m = r;
        if (m === i) break;
        [C[m], C[i]] = [C[i], C[m]]; [P[m], P[i]] = [P[i], P[m]]; [G[m], G[i]] = [G[i], G[m]];
        i = m;
      }
    }
    return [rc, rg];
  }
}

/**
 * Front-Warteschlangen je Angriff. Gehören zum jeweiligen Spielstand (nicht modulweit),
 * damit mehrere Stände im selben Prozess sich nicht stören und Online-Abbilder sie mitnehmen können.
 */
const heapStore = new WeakMap<GameState, Map<number, CellHeap>>();
function heapsOf(s: GameState) {
  let m = heapStore.get(s);
  if (!m) { m = new Map(); heapStore.set(s, m); }
  return m;
}
export function clearHeaps(s?: GameState) { if (s) heapStore.delete(s); }
/** Für Online-Abbilder: Warteschlangen exakt exportieren/importieren */
export function exportHeaps(s: GameState): [number, number[], number[], number[]][] {
  return [...heapsOf(s)].map(([id, h]) => [id, h.c.slice(), h.p.slice(), h.g.slice()]);
}
export function importHeaps(s: GameState, data: [number, number[], number[], number[]][]) {
  const m = heapsOf(s);
  m.clear();
  for (const [id, c, p, g] of data) { const h = new CellHeap(); h.c = c; h.p = p; h.g = g; m.set(id, h); }
}

export function rawAttack(units: number[]): number {
  let s = 0;
  for (let i = 0; i < UNITS.length; i++) s += units[i] * UNITS[i].atk;
  return s;
}

const amphibId = () => TECHS.findIndex((t) => t.special === 'amphib');

/** Verteidigungsstärke (Reserve) einer Nation */
export function garrisonStrength(s: GameState, n: number): number {
  const nat = s.nations[n];
  let d = 0;
  for (let i = 0; i < UNITS.length; i++) d += nat.units[i] * UNITS[i].def;
  return d * (1 + mod(nat, 'defense')) * (0.7 + nat.stability / 330);
}

function defenseDensity(s: GameState, n: number, garrison: number): number {
  const nat = s.nations[n];
  // Mehrere Fronten verteilen die Verteidiger
  let fronts = 0;
  for (const a of s.attacks) if (a.target === n) fronts++;
  return garrison / Math.max(25, nat.cells) / (1 + Math.max(0, fronts - 1) * 0.15);
}

/** Kosten (in Angriffsstärke) für die Eroberung einer Zelle */
export function cellCost(s: GameState, a: { attacker: number; target: number; units: number[]; type: AttackType }, c: number, density: number, attSupply: number): number {
  const t = s.map.terrain[c];
  const fl = s.map.flags[c];
  let base: number;
  if (a.target < 0) base = (0.3 + (s.neutralDef[c] / 255) * 2.4) * s.rules.neutralCost;
  else base = 0.3 + 2.2 * Math.pow(density, 0.9);
  let m = TERRAIN_DEF[t];
  if (fl & F_RIVER) m *= 1.2;
  const fortified = s.fort[c] > 0 || (fl & 4) !== 0 || t === 3;
  if (s.fort[c]) m *= 1 + s.fort[c] * 0.3;
  if (fl & 4) m *= a.target >= 0 && s.nations[a.target].capital === c ? 4.0 : 1.8;
  if (a.target >= 0) {
    const def = s.nations[a.target];
    m *= 1 + mod(def, 'defense') * 0.5;
    if ((def.defenseLines[a.attacker] ?? 0) > s.day) m *= 1.5;
    m *= 0.45 + 0.55 * (s.supply[c] / 255);
    m *= 1 - (s.resist[c] / 255) * 0.35;
  }
  // Angreifer: Einheiten-Mix je Gelände
  const u = a.units;
  const raw = rawAttack(u);
  if (raw <= 0) return Infinity;
  const coast = (fl & F_COAST) !== 0;
  const eff =
    (u[U_INF] * UNITS[U_INF].atk * (t === 1 || t === 3 || t === 6 ? 1.15 : 1) +
      u[U_TANK] * UNITS[U_TANK].atk * TERRAIN_TANK[t] +
      u[U_ART] * UNITS[U_ART].atk * (fortified ? 1.5 : 1) +
      u[U_AIR] * UNITS[U_AIR].atk * airEff(s, a.attacker, a.target, u) +
      u[U_NAVY] * UNITS[U_NAVY].atk * (coast ? 1 : 0.1) +
      u[U_AA] * UNITS[U_AA].atk) / raw;
  const att = s.nations[a.attacker];
  const atkMul = (1 + mod(att, 'attack')) * (0.75 + att.stability / 200) * (1 - att.weariness / 260) *
    (att.oil <= 0 ? 0.8 : 1) * (0.55 + 0.45 * (attSupply / 255));
  const type = ATTACK_TYPES.find((x) => x.key === a.type)!;
  return (base * m * type.loss) / Math.max(0.05, eff * atkMul);
}

function airEff(s: GameState, att: number, def: number, u: number[]): number {
  if (def < 0) return 1;
  const d = s.nations[def];
  return u[U_AIR] / (u[U_AIR] + d.units[U_AA] * 1.3 + d.units[U_AIR] * 0.7 + 0.5);
}

/** Bewegungsgeschwindigkeit (Zellen pro Tick) */
function attackSpeed(s: GameState, a: Attack, raw: number, activeCount: number): number {
  const att = s.nations[a.attacker];
  const u = a.units;
  const total = Math.max(1, unitCount(u));
  const tankShare = (u[U_TANK] * UNITS[U_TANK].atk) / Math.max(1, raw);
  const airShare = (u[U_AIR] * UNITS[U_AIR].atk) / Math.max(1, raw);
  const trans = Math.min(1, (u[U_TRANS] / total) * 6);
  const type = ATTACK_TYPES.find((x) => x.key === a.type)!;
  let v = 0.2 * Math.sqrt(raw) * type.speed * (1 + tankShare * 0.6 + airShare * 0.3 + trans * 0.35);
  v *= (1 + mod(att, 'speed')) * s.rules.speed;
  v /= 1 + Math.max(0, activeCount - 1) * 0.12;
  const scale = Math.max(1, s.map.w / 450);
  v *= Math.sqrt(scale);
  return Math.min(30, Math.max(0.15, v));
}

function hasNeighborOwned(s: GameState, c: number, n: number): number {
  const { w, h } = s.map;
  const x = c % w, y = (c / w) | 0;
  let best = -1;
  const o = s.owner;
  if (x > 0 && o[c - 1] === n) best = Math.max(best, s.supply[c - 1]);
  if (x < w - 1 && o[c + 1] === n) best = Math.max(best, s.supply[c + 1]);
  if (y > 0 && o[c - w] === n) best = Math.max(best, s.supply[c - w]);
  if (y < h - 1 && o[c + w] === n) best = Math.max(best, s.supply[c + w]);
  return best;
}

function priority(s: GameState, a: Attack, c: number, g: number): number {
  const type = ATTACK_TYPES.find((x) => x.key === a.type)!;
  const w = s.map.w, h = s.map.h, o = s.owner;
  const x = c % w, y = (c / w) | 0;
  // Einbuchtungen zuerst füllen: verhindert dünne „Schlangen“-Vorstöße
  let own = 0;
  if (x > 0 && o[c - 1] === a.attacker) own++;
  if (x < w - 1 && o[c + 1] === a.attacker) own++;
  if (y > 0 && o[c - w] === a.attacker) own++;
  if (y < h - 1 && o[c + w] === a.attacker) own++;
  const fill = -0.9 * Math.max(0, own - 1);
  if (a.tx < 0 || type.dir === 0) return g + fill;
  const dx = x - a.tx, dy = y - a.ty;
  return g + fill + type.dir * Math.sqrt(dx * dx + dy * dy);
}

function stepCost(s: GameState, c: number): number {
  const x = c % s.map.w, y = (c / s.map.w) | 0;
  const j = ((Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0) / 4294967296;
  return TERRAIN_DEF[s.map.terrain[c]] * (0.6 + j * 0.8) + ((s.map.flags[c] & F_RIVER) ? 0.6 : 0);
}

function seedHeap(s: GameState, a: Attack): CellHeap {
  const hp = new CellHeap();
  const { w, h } = s.map;
  const o = s.owner;
  const N = w * h;
  for (let c = 0; c < N; c++) {
    if (o[c] !== a.target) continue;
    const x = c % w;
    if ((x > 0 && o[c - 1] === a.attacker) || (x < w - 1 && o[c + 1] === a.attacker) || (c >= w && o[c - w] === a.attacker) || (c < N - w && o[c + w] === a.attacker)) {
      hp.push(c, priority(s, a, c, stepCost(s, c)), stepCost(s, c));
    }
  }
  heapsOf(s).set(a.id, hp);
  return hp;
}

export function startAttack(s: GameState, attacker: number, target: number, units: number[], type: AttackType, tx: number, ty: number, naval = false, landCell = -1, transit = 0): Attack {
  const w = s.map.w;
  // Startpunkt: nächste eigene Zelle zum Ziel (für Pfeil)
  let sx = tx, sy = ty;
  if (!naval) {
    const bc = findNearestOwned(s, attacker, tx, ty);
    if (bc >= 0) { sx = bc % w; sy = (bc / w) | 0; }
  } else {
    const nat = s.nations[attacker];
    const src = nat.capital >= 0 ? nat.capital : landCell;
    const bc = findNearestOwned(s, attacker, tx, ty, true);
    const c = bc >= 0 ? bc : src;
    sx = c % w; sy = (c / w) | 0;
  }
  const a: Attack = {
    id: s.nextId++, attacker, target, units: units.slice(), type, tx, ty, sx, sy, progress: 0, cellsTaken: 0, startDay: s.day,
    initialStrength: rawAttack(units), naval, transit, landCell, retreating: 0, fx: tx, fy: ty, lastTakeTick: s.tick,
  };
  s.attacks.push(a);
  if (!naval) seedHeap(s, a);
  return a;
}

export function findNearestOwned(s: GameState, n: number, tx: number, ty: number, coastOnly = false): number {
  const { w, h } = s.map;
  let best = -1, bd = Infinity;
  for (let r = 1; r < Math.max(w, h); r = r * 2) {
    const x0 = Math.max(0, tx - r), x1 = Math.min(w - 1, tx + r), y0 = Math.max(0, ty - r), y1 = Math.min(h - 1, ty + r);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const c = y * w + x;
      if (s.owner[c] !== n) continue;
      if (coastOnly && !(s.map.flags[c] & F_COAST)) continue;
      const d = (x - tx) ** 2 + (y - ty) ** 2;
      if (d < bd) { bd = d; best = c; }
    }
    if (best >= 0) return best;
  }
  return best;
}

/** Truppen zurück in die Reserve */
export function endAttack(s: GameState, a: Attack, returnFrac: number) {
  const nat = s.nations[a.attacker];
  if (nat.alive) for (let i = 0; i < a.units.length; i++) {
    nat.units[i] += a.units[i] * returnFrac;
    nat.lostUnits += a.units[i] * (1 - returnFrac);
  }
  a.units.fill(0);
  heapsOf(s).delete(a.id);
  const i = s.attacks.indexOf(a);
  if (i >= 0) s.attacks.splice(i, 1);
}

export function retreatAttack(s: GameState, a: Attack) {
  if (a.retreating > 0) return;
  a.retreating = 25;
  heapsOf(s).delete(a.id);
}

/** Verteilt Verluste anteilig auf die Einheiten */
function applyLoss(units: number[], raw: number, loss: number): number {
  if (raw <= 0) return 0;
  const f = Math.min(1, loss / raw);
  let lost = 0;
  for (let i = 0; i < units.length; i++) {
    const l = units[i] * f;
    units[i] -= l;
    lost += l;
  }
  return lost;
}

function applyDefLoss(s: GameState, n: number, lossDef: number) {
  const nat = s.nations[n];
  let d = 0;
  for (let i = 0; i < UNITS.length; i++) d += nat.units[i] * UNITS[i].def;
  if (d <= 0) return 0;
  const f = Math.min(0.5, lossDef / d);
  let lost = 0;
  for (let i = 0; i < nat.units.length; i++) {
    const l = nat.units[i] * f;
    nat.units[i] -= l;
    lost += l;
  }
  nat.lostUnits += lost;
  nat.recentLosses += lost;
  return lost;
}

/** Ein Simulationstick für alle Angriffe */
export function processAttacks(s: GameState) {
  if (!s.attacks.length) return;
  const n = s.nations.length;
  const garrison = new Float32Array(n);
  const density = new Float32Array(n);
  const active = new Int16Array(n);
  for (const a of s.attacks) if (a.retreating <= 0 && a.transit <= 0) active[a.attacker]++;
  for (let k = 0; k < n; k++) {
    if (!s.nations[k].alive) continue;
    garrison[k] = garrisonStrength(s, k);
    density[k] = defenseDensity(s, k, garrison[k]);
  }
  const { w, h } = s.map;
  const start = s.tick % Math.max(1, s.attacks.length);
  const list = s.attacks.slice(start).concat(s.attacks.slice(0, start));
  for (const a of list) {
    if (!s.attacks.includes(a)) continue;
    const att = s.nations[a.attacker];
    if (!att.alive) { endAttack(s, a, 0); continue; }
    if (a.retreating > 0) {
      a.retreating--;
      if (a.retreating === 0) endAttack(s, a, 1);
      continue;
    }
    if (a.target >= 0 && (!s.nations[a.target].alive || !atWar(s, a.attacker, a.target))) { endAttack(s, a, 1); continue; }
    if (a.target >= 0 && allied(s, a.attacker, a.target)) { endAttack(s, a, 1); continue; }
    let raw = rawAttack(a.units);
    if (raw < 0.4) { endAttack(s, a, 1); continue; }
    if (a.transit > 0) {
      a.transit--;
      if (a.transit > 0) continue;
      // Landung
      const lc = a.landCell;
      if (s.owner[lc] === a.attacker) { seedHeap(s, a); }
      else if (s.owner[lc] === a.target) {
        const amphib = att.techs[amphibId()] ? 0.65 : 1;
        const navyRatio = a.target >= 0 ? (a.units[U_NAVY] + 1) / (s.nations[a.target].units[U_NAVY] + 1) : 2;
        const landing = cellCost(s, a, lc, density[a.target < 0 ? 0 : a.target] ?? 0, 200) * 2.5 * amphib * (navyRatio >= 1 ? 0.8 : 1.3);
        if (raw < landing) { news(s, `Seelandung von ${att.name} ist gescheitert.`, 'war', a.attacker); att.lostUnits += unitCount(a.units); a.units.fill(0); endAttack(s, a, 0); continue; }
        const lost = applyLoss(a.units, raw, landing);
        att.lostUnits += lost;
        setOwner(s, lc, a.attacker);
        if (a.attacker === s.player) s.stats.navalLandings++;
        a.cellsTaken++;
        seedHeap(s, a);
        raw = rawAttack(a.units);
      } else { endAttack(s, a, 0.9); continue; }
    }
    let hp = heapsOf(s).get(a.id);
    if (!hp) hp = seedHeap(s, a);
    const spd = attackSpeed(s, a, raw, active[a.attacker]);
    a.progress += spd;
    const dens = a.target >= 0 ? density[a.target] : 0;
    let taken = 0, guard = 0;
    while (a.progress >= 1 && guard++ < 80) {
      if (!hp.size) break;
      const [c, g] = hp.pop();
      if (s.owner[c] !== a.target) continue;
      const sup = hasNeighborOwned(s, c, a.attacker);
      if (sup < 0) continue;
      const cost = cellCost(s, a, c, dens, sup);
      if (raw < cost) { raw = 0; break; }
      const lost = applyLoss(a.units, raw, cost);
      att.lostUnits += lost;
      if (a.target >= 0) {
        const dl = applyDefLoss(s, a.target, cost * 0.42);
        att.killedUnits += dl;
      }
      raw = rawAttack(a.units);
      setOwner(s, c, a.attacker);
      taken++;
      a.cellsTaken++;
      a.progress -= 1 / TERRAIN_SPEED[s.map.terrain[c]];
      const x = c % w, y = (c / w) | 0;
      a.fx = a.fx < 0 ? x : a.fx * 0.9 + x * 0.1;
      a.fy = a.fy < 0 ? y : a.fy * 0.9 + y * 0.1;
      // Nachbarn
      const nb = [x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1, y > 0 ? c - w : -1, y < h - 1 ? c + w : -1];
      for (const m of nb) {
        if (m < 0 || s.owner[m] !== a.target) continue;
        const ng = g + stepCost(s, m);
        hp.push(m, priority(s, a, m, ng) + (a.type === 'auto' ? cellCost(s, a, m, dens, 200) * 2 : 0), ng);
      }
      if (!att.alive) break;
    }
    if (taken) a.lastTakeTick = s.tick;
    if (a.progress > 3) a.progress = 3;
    if (raw < 0.4) {
      endAttack(s, a, 1);
      continue;
    }
    if (!hp.size) {
      // Keine Front mehr: nachsuchen (Ziel könnte nur an anderer Stelle angrenzen)
      const hp2 = seedHeap(s, a);
      if (!hp2.size) { if (a.cellsTaken > 0 && a.attacker === s.player) s.stats.battlesWon++; endAttack(s, a, 1); }
    }
  }
}

/** Grobe Vorab-Schätzung für das Angriffsmenü */
export function estimateAttack(s: GameState, attacker: number, target: number, units: number[], type: AttackType, cell: number) {
  const raw = rawAttack(units);
  if (raw <= 0) return { cells: 0, rating: 0, lossPct: 0, enemyLoss: 0 };
  const dens = target >= 0 ? defenseDensity(s, target, garrisonStrength(s, target)) : 0;
  let cost = 0, n = 0;
  const { w, h } = s.map;
  const cx = cell % w, cy = (cell / w) | 0;
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    const x = cx + dx, y = cy + dy;
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    const c = y * w + x;
    if (s.owner[c] !== target) continue;
    cost += cellCost(s, { attacker, target, units, type }, c, dens, 200);
    n++;
  }
  const avg = n ? cost / n : 1;
  const cells = Math.floor(raw / avg);
  const tc = target >= 0 ? s.nations[target].cells : 200;
  const ratio = cells / Math.max(8, Math.min(tc, 60));
  const rating = ratio > 2 ? 4 : ratio > 1 ? 3 : ratio > 0.45 ? 2 : ratio > 0.15 ? 1 : 0;
  return { cells, rating, lossPct: 100, enemyLoss: target >= 0 ? Math.round(cells * avg * 0.42 / 1.3) : 0 };
}

/** Seeweg: Breitensuche über Wasser vom Zielküstenfeld zu einer eigenen Küstenzelle */
export function seaDistance(s: GameState, attacker: number, targetCell: number, maxSteps: number): number {
  const { w, h } = s.map;
  const o = s.owner;
  const seen = new Map<number, number>();
  let frontier: number[] = [];
  const x0 = targetCell % w, y0 = (targetCell / w) | 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const x = x0 + dx, y = y0 + dy;
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    const c = y * w + x;
    if (o[c] === WATER && !seen.has(c)) { seen.set(c, 1); frontier.push(c); }
  }
  for (let step = 1; step <= maxSteps && frontier.length; step++) {
    const next: number[] = [];
    for (const c of frontier) {
      const x = c % w, y = (c / w) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        let xx = x + dx;
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        if (xx < 0) xx = w - 1; else if (xx >= w) xx = 0;
        const m = yy * w + xx;
        if (o[m] === attacker) return step;
        if (o[m] === WATER && !seen.has(m)) { seen.set(m, step); next.push(m); }
      }
    }
    frontier = next;
    if (seen.size > 60000) break;
  }
  return -1;
}

export function landConnected(s: GameState, attacker: number, target: number): boolean {
  if (target < 0) {
    const n = s.nations.length;
    return s.border[attacker * (n + 1) + n] > 0;
  }
  const n = s.nations.length;
  return s.border[attacker * (n + 1) + target] > 0;
}

export const RAND = rand;
export const NEUTRAL_ID = NEUTRAL;
