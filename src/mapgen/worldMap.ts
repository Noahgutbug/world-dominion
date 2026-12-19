import { feature } from 'topojson-client';
import { F_CITY, F_FERTILE, F_LAKE, F_OIL, F_ORE, F_RIVER, NEUTRAL, T, TERRAIN_POP, WATER } from '../core/defs';
import { fbm } from '../core/noise';
import { hash2, hashString } from '../core/rng';
import { CITIES, DESERTS, JUNGLES, LAKES, LAKE_LINES, MOUNTAINS, OIL_REGIONS, RIVERS, type Blob } from '../data/geo';
import { CONTINENT_NAMES, COUNTRY_TABLE, MERGE, type CountryRow } from '../data/countries';
import { distSeg, drawLine, fillRings } from './raster';
import { emptyMap, finalizeMap, nationColor } from './common';
import type { CountryInfo, MapData, MapSpec, MapType } from './types';
import { MAP_NAMES } from './types';

const BOUNDS: Partial<Record<MapType, [number, number, number, number]>> = {
  // lon0, lon1, lat0 (Süd), lat1 (Nord)
  world: [-180, 180, -57, 83],
  europe: [-25, 45, 34, 71.5],
  namerica: [-170, -50, 7, 75],
  samerica: [-93, -30, -57, 14],
  africa: [-20, 55, -36, 38],
  asia: [25, 150, -11, 78],
  med: [-10, 42, 29, 47.5],
};

const millerY = (lat: number) => 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * (lat * Math.PI / 180)));
const millerInv = (Y: number) => (2.5 * Math.atan(Math.exp(0.8 * Y)) - 0.625 * Math.PI) * 180 / Math.PI;

export function landTarget(spec: MapSpec): number {
  const q = spec.quality === 'high' ? 1 : spec.quality === 'medium' ? 0.72 : 0.45;
  return Math.round((spec.type === 'world' ? 135000 : 105000) * q);
}

interface Group { key: string; row: CountryRow | null; rings: number[][][] }

export function generateWorldMap(topo: any, spec: MapSpec): MapData {
  const b = BOUNDS[spec.type] ?? BOUNDS.world!;
  const [lon0, lon1, lat0, lat1] = b;
  const X0 = lon0 * Math.PI / 180, X1 = lon1 * Math.PI / 180;
  const Ytop = millerY(lat1), Ybot = millerY(lat0);
  const aspect = (X1 - X0) / (Ytop - Ybot);

  // Länder gruppieren
  const fc: any = feature(topo, topo.objects.countries);
  const groups = new Map<string, Group>();
  for (const f of fc.features) {
    let key: string = f.id ?? f.properties?.name;
    if (key === undefined) continue;
    if (!COUNTRY_TABLE.has(key) && f.properties?.name && COUNTRY_TABLE.has(f.properties.name)) key = f.properties.name;
    let k = key;
    if (MERGE[k] !== undefined) k = MERGE[k];
    if (k === '' && key === '010') continue; // Antarktis
    const row = k === '' ? null : COUNTRY_TABLE.get(k) ?? null;
    const gk = row ? row.key : '__neutral';
    let g = groups.get(gk);
    if (!g) { g = { key: gk, row, rings: [] }; groups.set(gk, g); }
    const geom = f.geometry;
    if (!geom) continue;
    const polys: number[][][][] = geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
    // world-atlas ist „gestitcht“: Ringe können die Datumsgrenze überqueren (z. B. Russland, Fidschi).
    // Längengrade stetig machen und über ±180° hinausragende Teile verschoben ein zweites Mal einfügen.
    for (const p of polys) for (const ring0 of p) {
      const ring = ring0.map((pt) => [pt[0], pt[1]]);
      let mn = ring[0][0], mx = ring[0][0];
      for (let i = 1; i < ring.length; i++) {
        let lon = ring[i][0];
        const prev = ring[i - 1][0];
        while (lon - prev > 180) lon -= 360;
        while (lon - prev < -180) lon += 360;
        ring[i][0] = lon;
        if (lon < mn) mn = lon;
        if (lon > mx) mx = lon;
      }
      g.rings.push(ring);
      if (mx > 180) g.rings.push(ring.map((pt) => [pt[0] - 360, pt[1]]));
      if (mn < -180) g.rings.push(ring.map((pt) => [pt[0] + 360, pt[1]]));
    }
  }
  const groupList = [...groups.values()];

  const project = (w: number, h: number, scale: number) => (ring: number[][]) => {
    const out = new Float64Array(ring.length * 2);
    for (let i = 0; i < ring.length; i++) {
      const lon = ring[i][0];
      const lat = Math.max(-85, Math.min(85, ring[i][1]));
      out[i * 2] = ((lon * Math.PI / 180 - X0) / (X1 - X0)) * w * scale;
      out[i * 2 + 1] = ((Ytop - millerY(lat)) / (Ytop - Ybot)) * h * scale;
    }
    return out;
  };

  // Landanteil grob schätzen
  const ew = 240, eh = Math.max(40, Math.round(ew / aspect));
  let landEst = 0;
  {
    const pr = project(ew, eh, 1);
    const mask = new Uint8Array(ew * eh);
    for (const g of groupList) fillRings(g.rings.map(pr), ew, eh, (y, a, c) => mask.fill(1, y * ew + a, y * ew + c + 1));
    for (let i = 0; i < mask.length; i++) landEst += mask[i];
  }
  const frac = Math.max(0.05, landEst / (ew * eh));
  const total = landTarget(spec) / frac;
  const w = Math.round(Math.sqrt(total * aspect));
  const h = Math.round(w / aspect);
  const hiScale = spec.quality === 'low' ? 2 : 3;
  const m = emptyMap(spec, MAP_NAMES[spec.type], w, h, hiScale);
  const N = w * h;
  const HW = w * hiScale, HH = h * hiScale;

  const toGrid = project(w, h, 1);
  const toHi = project(w, h, hiScale);
  const gx = (lon: number) => ((lon * Math.PI / 180 - X0) / (X1 - X0)) * w;
  const gy = (lat: number) => ((Ytop - millerY(Math.max(-85, Math.min(85, lat)))) / (Ytop - Ybot)) * h;
  const lonOf = (x: number) => lon0 + ((x + 0.5) / w) * (lon1 - lon0);
  const latOf = (y: number) => millerInv(Ytop - ((y + 0.5) / h) * (Ytop - Ybot));

  // Rasterisieren
  const groupIdx: number[] = [];
  const owner = m.initOwner;
  for (let gi = 0; gi < groupList.length; gi++) {
    const g = groupList[gi];
    const val = g.row ? gi : NEUTRAL;
    fillRings(g.rings.map(toGrid), w, h, (y, a, c) => owner.fill(val, y * w + a, y * w + c + 1));
    fillRings(g.rings.map(toHi), HW, HH, (y, a, c) => m.hiMask.fill(255, y * HW + a, y * HW + c + 1));
    groupIdx.push(gi);
  }

  // Seen ausschneiden
  const cutBlob = (bl: Blob) => {
    const x0 = Math.floor(gx(bl.c[0] - bl.rx)), x1 = Math.ceil(gx(bl.c[0] + bl.rx));
    const y0 = Math.floor(gy(bl.c[1] + bl.ry)), y1 = Math.ceil(gy(bl.c[1] - bl.ry));
    for (let y = Math.max(0, y0 * hiScale); y < Math.min(HH, y1 * hiScale); y++) {
      for (let x = Math.max(0, x0 * hiScale); x < Math.min(HW, x1 * hiScale); x++) {
        const lon = lon0 + ((x + 0.5) / HW) * (lon1 - lon0);
        const lat = millerInv(Ytop - ((y + 0.5) / HH) * (Ytop - Ybot));
        const dx = (lon - bl.c[0]) / bl.rx, dy = (lat - bl.c[1]) / bl.ry;
        if (dx * dx + dy * dy < 1) m.hiMask[y * HW + x] = 0;
      }
    }
    for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) {
      const dx = (lonOf(x) - bl.c[0]) / bl.rx, dy = (latOf(y) - bl.c[1]) / bl.ry;
      if (dx * dx + dy * dy < 1) { owner[y * w + x] = WATER; m.flags[y * w + x] |= F_LAKE; }
    }
  };
  for (const l of LAKES) cutBlob(l);
  for (const ll of LAKE_LINES) {
    for (let i = 0; i + 1 < ll.pts.length; i++) {
      const a = ll.pts[i], c = ll.pts[i + 1];
      const steps = 12;
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        cutBlob({ c: [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t], rx: ll.w, ry: ll.w * 0.8 });
      }
    }
  }

  // Länder zählen, kleine Länder sicherstellen
  const cnt = new Int32Array(groupList.length);
  for (let i = 0; i < N; i++) if (owner[i] >= 0) cnt[owner[i]]++;
  const minCells = spec.type === 'world' ? 3 : 4;
  for (let gi = 0; gi < groupList.length; gi++) {
    const g = groupList[gi];
    if (!g.row) continue;
    const cx = gx(g.row.lon), cy = gy(g.row.lat);
    const inside = cx >= 0 && cx < w && cy >= 0 && cy < h;
    if (!inside || cnt[gi] >= minCells) continue;
    // Spiralförmig Zellen um die Hauptstadt einsammeln
    const sx = Math.min(w - 1, Math.max(0, Math.floor(cx))), sy = Math.min(h - 1, Math.max(0, Math.floor(cy)));
    const cand: [number, number][] = [];
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = sx + dx, y = sy + dy;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      cand.push([dx * dx + dy * dy, y * w + x]);
    }
    cand.sort((a, c) => a[0] - c[0]);
    for (const [, c] of cand) {
      if (cnt[gi] >= minCells) break;
      const o = owner[c];
      if (o === gi) continue;
      if (o >= 0 && cnt[o] < 40) continue;
      if (o >= 0) cnt[o]--;
      owner[c] = gi; cnt[gi]++;
      m.flags[c] &= ~F_LAKE;
      const x = c % w, y = (c / w) | 0;
      for (let yy = y * hiScale; yy < (y + 1) * hiScale; yy++) m.hiMask.fill(255, yy * HW + x * hiScale, yy * HW + (x + 1) * hiScale);
    }
  }

  // Länderliste aufbauen (nur Länder mit Zellen; angeschnittene Kleinstteile werden neutral)
  const remap = new Int16Array(groupList.length).fill(NEUTRAL);
  const countries: CountryInfo[] = [];
  const contIds = new Map<string, number>();
  for (let gi = 0; gi < groupList.length; gi++) {
    const g = groupList[gi];
    if (!g.row || cnt[gi] === 0) continue;
    const cx = gx(g.row.lon), cy = gy(g.row.lat);
    const inside = cx >= 0 && cx < w && cy >= 0 && cy < h;
    if (!inside && cnt[gi] < 12) continue;
    let cont = contIds.get(g.row.cont);
    if (cont === undefined) { cont = contIds.size + 1; contIds.set(g.row.cont, cont); m.continentNames[cont] = CONTINENT_NAMES[g.row.cont] ?? g.row.cont; }
    remap[gi] = countries.length;
    countries.push({
      key: g.row.key, name: g.row.name, color: nationColor(hashString(g.row.key) * 2654435761 >>> 0),
      pop: g.row.pop, gdp: g.row.gdp, mil: g.row.mil, capitalCell: -1, capitalName: g.row.capital,
      continent: cont, cells: 0,
    });
  }
  for (let i = 0; i < N; i++) if (owner[i] >= 0) owner[i] = remap[owner[i]];
  m.countries = countries;

  // Hauptstädte und Städte
  const findLand = (cx: number, cy: number, want: number, r = 4): number => {
    const sx = Math.floor(cx), sy = Math.floor(cy);
    let best = -1, bd = 1e9;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const x = sx + dx, y = sy + dy;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const c = y * w + x;
      const o = owner[c];
      if (o === WATER) continue;
      const d = dx * dx + dy * dy + (want >= 0 && o !== want ? 50 : 0);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  };
  const usedCity = new Set<number>();
  countries.forEach((co, ci) => {
    const row = COUNTRY_TABLE.get(co.key)!;
    let c = findLand(gx(row.lon), gy(row.lat), ci);
    if (c < 0 || owner[c] !== ci) {
      // Fallback: irgendeine Zelle des Landes (mittig)
      let sx = 0, sy = 0, n = 0;
      for (let i = 0; i < N; i++) if (owner[i] === ci) { sx += i % w; sy += (i / w) | 0; n++; }
      c = n ? findLand(sx / n, sy / n, ci, 30) : -1;
      if (c < 0 || owner[c] !== ci) for (let i = 0; i < N; i++) if (owner[i] === ci) { c = i; break; }
    }
    co.capitalCell = c;
    if (c >= 0 && !usedCity.has(c)) {
      usedCity.add(c);
      m.cities.push({ name: co.capitalName, cell: c, size: co.pop > 30 ? 3 : co.pop > 5 ? 2 : 1, port: false, capital: true, country: ci });
    }
  });
  const keyToIdx = new Map(countries.map((c, i) => [c.key, i]));
  for (const [name, lat, lon, iso, size] of CITIES) {
    const ci = keyToIdx.get(iso);
    const x = gx(lon), y = gy(lat);
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    const c = findLand(x, y, ci ?? -1, 3);
    if (c < 0 || usedCity.has(c)) continue;
    usedCity.add(c);
    m.cities.push({ name, cell: c, size, port: false, capital: false, country: owner[c] });
  }
  for (const city of m.cities) m.flags[city.cell] |= F_CITY;

  // Gelände
  const seed = 1337;
  const segs: { ax: number; ay: number; bx: number; by: number; w: number }[] = [];
  for (const mt of MOUNTAINS) for (let i = 0; i + 1 < mt.pts.length; i++) {
    segs.push({ ax: mt.pts[i][0], ay: mt.pts[i][1], bx: mt.pts[i + 1][0], by: mt.pts[i + 1][1], w: mt.w });
  }
  const inBlob = (lon: number, lat: number, list: Blob[], jitter: number) => {
    for (const bl of list) {
      const dx = (lon - bl.c[0]) / bl.rx, dy = (lat - bl.c[1]) / bl.ry;
      if (dx * dx + dy * dy + jitter < 1) return true;
    }
    return false;
  };
  for (let y = 0; y < h; y++) {
    const lat = latOf(y);
    const alat = Math.abs(lat);
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (owner[i] === WATER) continue;
      const lon = lonOf(x);
      const n1 = fbm(lon * 0.18, lat * 0.18, seed, 4);
      const n2 = fbm(lon * 0.4 + 50, lat * 0.4 + 50, seed + 7, 3);
      let t: number = T.PLAINS;
      let md = 99;
      for (const s of segs) {
        if (lon < Math.min(s.ax, s.bx) - s.w - 1 || lon > Math.max(s.ax, s.bx) + s.w + 1) continue;
        if (lat < Math.min(s.ay, s.by) - s.w - 1 || lat > Math.max(s.ay, s.by) + s.w + 1) continue;
        const d = distSeg(lon, lat, s.ax, s.ay, s.bx, s.by) / s.w;
        if (d < md) md = d;
      }
      md *= 0.75 + n2 * 0.5;
      const greenland = lon > -75 && lon < -10 && lat > 59.5;
      if (alat > 73 || (greenland && (lat > 61.5) && n1 > 0.25 && !(m.flags[i] & 2))) t = T.ICE;
      else if (md < 0.5) t = T.MOUNTAIN;
      else if (md < 1.0) t = T.HILLS;
      else if (inBlob(lon, lat, DESERTS, (n1 - 0.5) * 0.8)) t = T.DESERT;
      else if (inBlob(lon, lat, JUNGLES, (n1 - 0.5) * 0.8)) t = T.JUNGLE;
      else if (alat > 64) t = n1 < 0.62 ? T.TUNDRA : T.FOREST;
      else if (alat > 49) t = n1 > 0.42 ? T.FOREST : T.PLAINS;
      else if (alat > 23) t = n1 > 0.6 ? T.FOREST : n2 > 0.78 ? T.HILLS : T.PLAINS;
      else t = n1 > 0.66 ? T.FOREST : T.PLAINS;
      m.terrain[i] = t;
      if (inBlob(lon, lat, OIL_REGIONS, (n2 - 0.5) * 1.2) || hash2(x, y, 99) < 0.003) m.flags[i] |= F_OIL;
      if ((t === T.HILLS || t === T.MOUNTAIN) && hash2(x, y, 101) < 0.12) m.flags[i] |= F_ORE;
    }
  }

  // Flüsse
  for (const r of RIVERS) {
    const line: number[] = [];
    for (let i = 0; i < r.length; i++) {
      const x = gx(r[i][0]), y = gy(r[i][1]);
      line.push(x, y);
      if (i > 0) {
        drawLine(gx(r[i - 1][0]) - 0.5, gy(r[i - 1][1]) - 0.5, x - 0.5, y - 0.5, (px, py) => {
          if (px < 0 || py < 0 || px >= w || py >= h) return;
          const c = py * w + px;
          if (owner[c] === WATER) return;
          m.flags[c] |= F_RIVER;
        });
      }
    }
    if (line.some((v, k) => (k % 2 === 0 ? v >= 0 && v < w : v >= 0 && v < h))) m.rivers.push(new Float32Array(line));
  }
  for (let i = 0; i < N; i++) {
    if (owner[i] === WATER) continue;
    if ((m.flags[i] & F_RIVER) && (m.terrain[i] === T.PLAINS || m.terrain[i] === T.FOREST)) m.flags[i] |= F_FERTILE;
  }

  distributePopulation(m, seed);
  finalizeMap(m);
  // Kontinente
  for (let i = 0; i < N; i++) {
    const o = owner[i];
    if (o >= 0) m.continent[i] = countries[o].continent;
  }
  for (let i = 0; i < N; i++) if (owner[i] >= 0) countries[owner[i]].cells++;
  return m;
}

/** Bevölkerung und Wirtschaft auf die Zellen verteilen (normiert auf Ländersummen) */
export function distributePopulation(m: MapData, seed: number) {
  const { w, h, initOwner: owner } = m;
  const N = w * h;
  const weight = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    if (owner[i] === WATER) continue;
    const x = i % w, y = (i / w) | 0;
    let wt = TERRAIN_POP[m.terrain[i]] * (0.55 + hash2(x, y, seed) * 0.9);
    if (m.flags[i] & F_RIVER) wt *= 1.5;
    if (m.flags[i] & 2) wt *= 1.25;
    weight[i] = wt;
  }
  for (const city of m.cities) {
    const cx = city.cell % w, cy = (city.cell / w) | 0;
    const r = city.size + 2;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const c = y * w + x;
      if (owner[c] === WATER) continue;
      weight[c] += (city.size * (city.capital ? 9 : 6)) / (1 + dx * dx + dy * dy);
    }
  }
  const nC = m.countries.length;
  const sumW = new Float64Array(nC), sumE = new Float64Array(nC);
  for (let i = 0; i < N; i++) {
    const o = owner[i];
    if (o >= 0) { sumW[o] += weight[i]; sumE[o] += Math.pow(weight[i], 1.25); }
  }
  for (let i = 0; i < N; i++) {
    const o = owner[i];
    if (o === WATER) continue;
    if (o >= 0) {
      const co = m.countries[o];
      m.basePop[i] = (weight[i] / Math.max(1e-6, sumW[o])) * co.pop * 1000;
      m.baseEcon[i] = (Math.pow(weight[i], 1.25) / Math.max(1e-6, sumE[o])) * co.gdp;
    } else {
      m.basePop[i] = weight[i] * 25;
      m.baseEcon[i] = m.basePop[i] * 0.004;
    }
  }
}
