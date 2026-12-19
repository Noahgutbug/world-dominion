import { B_DEPOT, B_PORT, F_COAST, WATER } from './defs';
import { atWar, mod, news } from './state';
import { setOwner } from './derived';
import type { GameState } from './types';

let distBuf: Int32Array | null = null;
let queueBuf: Int32Array | null = null;

/** Versorgung per Mehrquellen-Breitensuche. Quellen: Hauptstadt, Städte, Häfen, Versorgungslager. */
export function computeSupply(s: GameState) {
  const { w, h } = s.map;
  const Nc = w * h;
  if (!distBuf || distBuf.length !== Nc) { distBuf = new Int32Array(Nc); queueBuf = new Int32Array(Nc); }
  const dist = distBuf, q = queueBuf!;
  dist.fill(-1);
  const o = s.owner;
  let qt = 0;
  const n = s.nations.length;
  const hasPort = new Uint8Array(n);
  const srcLand = new Set<number>();
  const addSrc = (c: number) => {
    const ow = o[c];
    if (ow < 0 || dist[c] === 0) return;
    dist[c] = 0; q[qt++] = c;
    srcLand.add(ow * 1000003 + s.map.landmass[c]);
  };
  for (const nat of s.nations) if (nat.alive && nat.capital >= 0 && o[nat.capital] === nat.id) addSrc(nat.capital);
  for (const city of s.map.cities) {
    const ow = o[city.cell];
    if (ow < 0) continue;
    addSrc(city.cell);
    if (city.port) hasPort[ow] = 1;
  }
  for (const b of s.buildings) {
    if (b.build > 0 || b.owner < 0 || o[b.cell] !== b.owner) continue;
    if (b.type === B_DEPOT || b.type === B_PORT) addSrc(b.cell);
    if (b.type === B_PORT) hasPort[b.owner] = 1;
  }
  for (const nat of s.nations) nat.hasPort = !!hasPort[nat.id];
  bfs(0);
  // Seeversorgung für Landmassen ohne eigene Quelle
  const firstSea = qt;
  qt = 0;
  for (let li = 0; li < s.land.length; li++) {
    const c = s.land[li];
    const ow = o[c];
    if (ow < 0 || dist[c] >= 0 || !(s.map.flags[c] & F_COAST) || !hasPort[ow]) continue;
    if (srcLand.has(ow * 1000003 + s.map.landmass[c])) continue;
    dist[c] = 70; q[qt++] = c;
  }
  void firstSea;
  bfs(0);

  function bfs(start: number) {
    let qh = start;
    while (qh < qt) {
      const c = q[qh++];
      const ow = o[c];
      const d = dist[c] + 1;
      const x = c % w;
      if (x > 0) { const m = c - 1; if (dist[m] < 0 && o[m] === ow) { dist[m] = d; q[qt++] = m; } }
      if (x < w - 1) { const m = c + 1; if (dist[m] < 0 && o[m] === ow) { dist[m] = d; q[qt++] = m; } }
      if (c >= w) { const m = c - w; if (dist[m] < 0 && o[m] === ow) { dist[m] = d; q[qt++] = m; } }
      if (c < Nc - w) { const m = c + w; if (dist[m] < 0 && o[m] === ow) { dist[m] = d; q[qt++] = m; } }
    }
  }

  const range = new Float32Array(n);
  for (const nat of s.nations) range[nat.id] = 185 / (70 * (1 + mod(nat, 'supply')) * Math.max(1, Math.sqrt(w / 300)));
  const sup = s.supply;
  const land = s.land;
  for (let li = 0; li < land.length; li++) {
    const c = land[li];
    const ow = o[c];
    if (ow < 0) { sup[c] = 160; continue; }
    const d = dist[c];
    if (d >= 0) sup[c] = Math.max(70, Math.round(255 - d * range[ow]));
    else sup[c] = Math.max(0, sup[c] - 7);
  }
}

/** Kessel: abgeschnittene Gebiete ohne Versorgung kapitulieren gegenüber dem angrenzenden Kriegsgegner. */
export function checkPockets(s: GameState) {
  const { w, h } = s.map;
  const Nc = w * h;
  const seen = new Uint8Array(Nc);
  const o = s.owner;
  const comp: number[] = [];
  const n = s.nations.length;
  for (let c0 = 0; c0 < Nc; c0++) {
    const ow = o[c0];
    if (ow < 0 || seen[c0] || s.supply[c0] > 0) continue;
    comp.length = 0;
    const contacts = new Map<number, number>();
    comp.push(c0); seen[c0] = 1;
    for (let i = 0; i < comp.length; i++) {
      const c = comp[i];
      const x = c % w, y = (c / w) | 0;
      const nb = [x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1, y > 0 ? c - w : -1, y < h - 1 ? c + w : -1];
      for (const m of nb) {
        if (m < 0) continue;
        const mo = o[m];
        if (mo === ow) {
          if (!seen[m] && s.supply[m] === 0) { seen[m] = 1; comp.push(m); }
        } else if (mo >= 0 && s.supply[m] > 0 && atWar(s, ow, mo)) contacts.set(mo, (contacts.get(mo) ?? 0) + 1);
      }
    }
    if (!contacts.size) continue;
    let best = -1, bv = 0;
    for (const [k, v] of contacts) if (v > bv) { bv = v; best = k; }
    if (best < 0) continue;
    for (const c of comp) { setOwner(s, c, best); s.supply[c] = 120; }
    if (comp.length >= 6) news(s, `Kessel kapituliert: ${comp.length} Gebiete von ${s.nations[ow].name} ergeben sich ${s.nations[best].name}.`, 'war', best);
    if (best === s.player) s.stats.pocketsCaptured++;
    // Eingeschlossene Truppen gehen verloren (anteilig)
    const victim = s.nations[ow];
    const share = Math.min(0.3, comp.length / Math.max(1, victim.cells + comp.length));
    for (let u = 0; u < victim.units.length; u++) {
      const loss = victim.units[u] * share;
      victim.units[u] -= loss;
      victim.lostUnits += loss;
      s.nations[best].killedUnits += loss;
    }
    void n;
  }
}
