import { F_CITY, F_FERTILE, F_OIL, F_ORE, F_RIVER, NEUTRAL, T, TERRAIN_DEF, WATER } from '../core/defs';
import { fbm, ridged } from '../core/noise';
import { Rng, hash2 } from '../core/rng';
import { emptyMap, finalizeMap, genCityName, genNationName, hsl } from './common';
import { distributePopulation } from './worldMap';
import type { GenParams, MapData, MapSpec } from './types';
import { MAP_NAMES } from './types';

export function defaultGen(type: MapSpec['type']): GenParams {
  if (type === 'islands') return { size: 'M', continents: 18, water: 0.72, nations: 14, mountains: 0.12, resources: 'normal' };
  if (type === 'tutorial') return { size: 'S', continents: 1, water: 0.5, nations: 3, mountains: 0.1, resources: 'normal' };
  return { size: 'M', continents: 4, water: 0.55, nations: 16, mountains: 0.15, resources: 'normal' };
}

export function generateFantasyMap(spec: MapSpec): MapData {
  const p = spec.gen ?? defaultGen(spec.type);
  const rng = new Rng(spec.seed);
  const q = spec.quality === 'high' ? 1 : spec.quality === 'medium' ? 0.72 : 0.45;
  const baseLand = spec.type === 'tutorial' ? 9000 : p.size === 'S' ? 45000 : p.size === 'M' ? 80000 : 120000;
  const land = Math.round(baseLand * (spec.type === 'tutorial' ? 1 : q));
  const water = Math.min(0.85, Math.max(0.2, p.water));
  const total = land / (1 - water);
  const aspect = spec.type === 'tutorial' ? 1.6 : 2;
  const w = Math.round(Math.sqrt(total * aspect));
  const h = Math.round(w / aspect);
  const hiScale = spec.quality === 'low' ? 2 : 3;
  const m = emptyMap(spec, MAP_NAMES[spec.type], w, h, hiScale);
  const N = w * h;
  const seed = spec.seed >>> 0;
  const islands = spec.type === 'islands';

  // Kontinentkerne
  const k = Math.max(1, Math.min(30, Math.round(p.continents)));
  const cores: { x: number; y: number; r: number }[] = [];
  for (let i = 0; i < k; i++) {
    const r = (islands ? 0.55 : 0.8) * Math.sqrt((1 - water) / k) * (0.7 + rng.next() * 0.6);
    cores.push({ x: 0.12 + rng.next() * 0.76, y: 0.15 + rng.next() * 0.7, r });
  }
  const freq = islands ? 9 : 5;
  const H = (u: number, v: number) => {
    let blob = 0;
    for (const c of cores) {
      const dx = (u - c.x) * aspect, dy = v - c.y;
      const d2 = (dx * dx + dy * dy) / (c.r * c.r);
      blob = Math.max(blob, Math.exp(-d2 * 1.6));
    }
    const n = fbm(u * freq * aspect, v * freq, seed, 5);
    const edge = Math.min(u, 1 - u, v, 1 - v);
    const fall = edge < 0.06 ? (0.06 - edge) * 6 : 0;
    return blob * 0.62 + n * 0.55 - fall;
  };
  const height = new Float32Array(N);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) height[y * w + x] = H((x + 0.5) / w, (y + 0.5) / h);
  const sorted = Float32Array.from(height).sort();
  const thr = sorted[Math.min(N - 1, Math.floor(N * water))];
  for (let i = 0; i < N; i++) m.initOwner[i] = height[i] > thr ? NEUTRAL : WATER;
  // Hochaufgelöste Maske mit weichem Übergang
  const HW = w * hiScale, HH = h * hiScale;
  const eps = 0.012;
  for (let y = 0; y < HH; y++) for (let x = 0; x < HW; x++) {
    const v = H((x + 0.5) / HW, (y + 0.5) / HH);
    const t = (v - (thr - eps)) / (2 * eps);
    m.hiMask[y * HW + x] = t <= 0 ? 0 : t >= 1 ? 255 : Math.round(t * 255);
  }
  // Konsistenz: Rasterzellen ohne Landanteil in der Maske nachziehen
  for (let i = 0; i < N; i++) {
    if (m.initOwner[i] === WATER) continue;
    const x = i % w, y = (i / w) | 0;
    const hx = x * hiScale + (hiScale >> 1), hy = y * hiScale + (hiScale >> 1);
    if (m.hiMask[hy * HW + hx] < 128) m.hiMask[hy * HW + hx] = 160;
  }

  // Gelände
  const landIdx: number[] = [];
  for (let i = 0; i < N; i++) if (m.initOwner[i] !== WATER) landIdx.push(i);
  const mscore = new Float32Array(N);
  for (const i of landIdx) {
    const x = i % w, y = (i / w) | 0;
    mscore[i] = ridged((x / w) * 7 * aspect, (y / h) * 7, seed + 21, 4) * 0.7 + (height[i] - thr) * 1.2;
  }
  const ms = landIdx.map((i) => mscore[i]).sort((a, b) => b - a);
  const mThr = ms[Math.floor(ms.length * Math.max(0, Math.min(0.4, p.mountains)))] ?? 99;
  const hThr = ms[Math.floor(ms.length * Math.min(0.7, p.mountains * 2.2))] ?? 99;
  for (const i of landIdx) {
    const x = i % w, y = (i / w) | 0;
    const u = x / w, v = y / h;
    const moist = fbm(u * 6 * aspect + 11, v * 6 + 7, seed + 3, 4);
    const temp = 1 - Math.abs(v - 0.5) * 2 + (fbm(u * 4, v * 4, seed + 9, 3) - 0.5) * 0.3;
    let t: number;
    if (p.mountains > 0 && mscore[i] >= mThr) t = T.MOUNTAIN;
    else if (p.mountains > 0 && mscore[i] >= hThr) t = T.HILLS;
    else if (temp < 0.12) t = T.ICE;
    else if (temp < 0.25) t = T.TUNDRA;
    else if (moist < 0.38 && temp > 0.55) t = T.DESERT;
    else if (moist > 0.62 && temp > 0.72) t = T.JUNGLE;
    else if (moist > 0.52) t = T.FOREST;
    else t = T.PLAINS;
    m.terrain[i] = t;
    const resMul = p.resources === 'high' ? 2 : p.resources === 'low' ? 0.45 : 1;
    if (fbm(u * 12, v * 12, seed + 77, 2) > 1 - 0.16 * resMul && hash2(x, y, seed) < 0.5) m.flags[i] |= F_OIL;
    if ((t === T.HILLS || t === T.MOUNTAIN) && hash2(x, y, seed + 5) < 0.12 * resMul) m.flags[i] |= F_ORE;
  }

  // Flüsse: von Höhen bergab
  const nRivers = Math.round(landIdx.length / 1400);
  for (let r = 0; r < nRivers; r++) {
    let c = landIdx[rng.int(landIdx.length)];
    if (m.terrain[c] !== T.MOUNTAIN && m.terrain[c] !== T.HILLS) continue;
    const line: number[] = [];
    for (let step = 0; step < 500; step++) {
      const x = c % w, y = (c / w) | 0;
      line.push(x + 0.5, y + 0.5);
      if (m.initOwner[c] === WATER) break;
      m.flags[c] |= F_RIVER;
      let best = -1, bh = height[c];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const n = yy * w + xx;
        if (height[n] < bh) { bh = height[n]; best = n; }
      }
      if (best < 0) break;
      c = best;
    }
    if (line.length > 8) m.rivers.push(new Float32Array(line));
  }
  for (const i of landIdx) if ((m.flags[i] & F_RIVER) && m.terrain[i] === T.PLAINS) m.flags[i] |= F_FERTILE;

  // Nationen: Saatpunkte und Dijkstra-Wachstum
  const nN = Math.max(2, Math.min(60, Math.round(p.nations)));
  const seeds: number[] = [];
  const minD = Math.sqrt(landIdx.length / nN) * 0.7;
  for (let tries = 0; seeds.length < nN && tries < nN * 300; tries++) {
    const c = landIdx[rng.int(landIdx.length)];
    if (m.terrain[c] === T.MOUNTAIN || m.terrain[c] === T.ICE) continue;
    const x = c % w, y = (c / w) | 0;
    let ok = true;
    for (const s of seeds) {
      const sx = s % w, sy = (s / w) | 0;
      if ((sx - x) ** 2 + (sy - y) ** 2 < minD * minD * (tries > nN * 150 ? 0.3 : 1)) { ok = false; break; }
    }
    if (ok) seeds.push(c);
  }
  const owner = m.initOwner;
  const dist = new Float32Array(N).fill(Infinity);
  // Einfache Binär-Heap-Priorität
  const heapC: number[] = [], heapD: number[] = [];
  const push = (c: number, d: number) => {
    heapC.push(c); heapD.push(d);
    let i = heapC.length - 1;
    while (i > 0) {
      const pa = (i - 1) >> 1;
      if (heapD[pa] <= heapD[i]) break;
      [heapC[pa], heapC[i]] = [heapC[i], heapC[pa]]; [heapD[pa], heapD[i]] = [heapD[i], heapD[pa]];
      i = pa;
    }
  };
  const pop = () => {
    const c = heapC[0], d = heapD[0];
    const lc = heapC.pop()!, ld = heapD.pop()!;
    if (heapC.length) {
      heapC[0] = lc; heapD[0] = ld;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let s = i;
        if (l < heapC.length && heapD[l] < heapD[s]) s = l;
        if (r < heapC.length && heapD[r] < heapD[s]) s = r;
        if (s === i) break;
        [heapC[s], heapC[i]] = [heapC[i], heapC[s]]; [heapD[s], heapD[i]] = [heapD[i], heapD[s]];
        i = s;
      }
    }
    return [c, d];
  };
  const tmpOwner = new Int16Array(N).fill(NEUTRAL);
  seeds.forEach((s, i) => { dist[s] = 0; tmpOwner[s] = i; push(s, 0); });
  // Begrenzte Reichweite in der Inselwelt (viel neutrales Land)
  const maxReach = islands ? minD * 1.1 : Infinity;
  while (heapC.length) {
    const [c, d] = pop();
    if (d > dist[c]) continue;
    const x = c % w, y = (c / w) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const n = yy * w + xx;
      if (owner[n] === WATER) continue;
      const nd = d + TERRAIN_DEF[m.terrain[n]] * (0.6 + hash2(xx, yy, seed + 13) * 0.8) + ((m.flags[n] & F_RIVER) ? 2 : 0);
      if (nd < dist[n] && nd < maxReach) { dist[n] = nd; tmpOwner[n] = tmpOwner[c]; push(n, nd); }
    }
  }
  for (let i = 0; i < N; i++) if (owner[i] !== WATER) owner[i] = tmpOwner[i];

  // Länderdaten und Städte
  const r = () => rng.next();
  const used = new Set<string>();
  const cnt = new Int32Array(seeds.length);
  for (let i = 0; i < N; i++) if (owner[i] >= 0) cnt[owner[i]]++;
  seeds.forEach((s, i) => {
    let name = genNationName(r);
    for (let t = 0; used.has(name) && t < 10; t++) name = genNationName(r);
    used.add(name);
    const area = cnt[i];
    const pop = Math.max(0.3, area * (0.12 + r() * 0.25) / 10);
    const gdp = pop * (8 + r() * 30);
    m.countries.push({
      key: 'F' + i, name, color: hsl((i * 137.508 + seed % 360) % 360, 45 + r() * 20, 45 + r() * 12),
      pop, gdp, mil: Math.round(pop * (2 + r() * 3)), capitalCell: s, capitalName: genCityName(r), continent: 0, cells: area,
    });
    m.cities.push({ name: m.countries[i].capitalName, cell: s, size: 2, port: false, capital: true, country: i });
  });
  // Weitere Städte
  const cityCells: number[] = seeds.slice();
  const extra = Math.round(landIdx.length / 450);
  for (let t = 0, made = 0; made < extra && t < extra * 30; t++) {
    const c = landIdx[rng.int(landIdx.length)];
    if (m.terrain[c] === T.MOUNTAIN || m.terrain[c] === T.ICE) continue;
    const x = c % w, y = (c / w) | 0;
    let ok = true;
    for (const s of cityCells) {
      const sx = s % w, sy = (s / w) | 0;
      if ((sx - x) ** 2 + (sy - y) ** 2 < 64) { ok = false; break; }
    }
    if (!ok) continue;
    cityCells.push(c);
    m.cities.push({ name: genCityName(r), cell: c, size: 1, port: false, capital: false, country: owner[c] });
    made++;
  }
  for (const c of m.cities) m.flags[c.cell] |= F_CITY;
  distributePopulation(m, seed);
  finalizeMap(m);
  // Kontinente = große Landmassen
  const order = m.landmassSizes.map((s, i) => [s, i]).sort((a, b) => b[0] - a[0]);
  const lmToCont = new Map<number, number>();
  const letters = 'ABCDEFGHIJKLMNOP';
  for (const [s, i] of order) {
    if (s < m.landCells * 0.04 || lmToCont.size >= 12) break;
    lmToCont.set(i, lmToCont.size + 1);
    m.continentNames.push(islands ? `Inselgruppe ${letters[lmToCont.size - 1]}` : `Kontinent ${letters[lmToCont.size - 1]}`);
  }
  for (const i of landIdx) m.continent[i] = lmToCont.get(m.landmass[i]) ?? 0;
  for (const co of m.countries) co.continent = m.continent[co.capitalCell];
  return m;
}
