import { F_COAST, WATER } from '../core/defs';
import type { MapData } from './types';

export function hsl(h: number, s: number, l: number): [number, number, number] {
  s /= 100; l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

export function nationColor(seedHash: number): [number, number, number] {
  const hue = (seedHash % 3600) / 10;
  const sat = 42 + ((seedHash >>> 12) % 26);
  const lig = 44 + ((seedHash >>> 20) % 14);
  return hsl(hue, sat, lig);
}

/** Küstenflags, Landmassen und Kontinente berechnen */
export function finalizeMap(m: MapData) {
  const { w, h, initOwner, flags } = m;
  const N = w * h;
  let land = 0;
  for (let i = 0; i < N; i++) {
    if (initOwner[i] === WATER) { flags[i] &= ~F_COAST; continue; }
    land++;
    const x = i % w, y = (i / w) | 0;
    let coast = false;
    if (x > 0 && initOwner[i - 1] === WATER) coast = true;
    else if (x < w - 1 && initOwner[i + 1] === WATER) coast = true;
    else if (y > 0 && initOwner[i - w] === WATER) coast = true;
    else if (y < h - 1 && initOwner[i + w] === WATER) coast = true;
    if (coast) flags[i] |= F_COAST; else flags[i] &= ~F_COAST;
  }
  m.landCells = land;
  // Landmassen per Flutfüllung
  const lm = m.landmass;
  lm.fill(-1);
  const sizes: number[] = [];
  const q = new Int32Array(N);
  for (let s = 0; s < N; s++) {
    if (initOwner[s] === WATER || lm[s] >= 0) continue;
    const id = sizes.length;
    let qh = 0, qt = 0;
    q[qt++] = s; lm[s] = id;
    let cnt = 0;
    while (qh < qt) {
      const c = q[qh++]; cnt++;
      const x = c % w, y = (c / w) | 0;
      if (x > 0) { const n = c - 1; if (lm[n] < 0 && initOwner[n] !== WATER) { lm[n] = id; q[qt++] = n; } }
      if (x < w - 1) { const n = c + 1; if (lm[n] < 0 && initOwner[n] !== WATER) { lm[n] = id; q[qt++] = n; } }
      if (y > 0) { const n = c - w; if (lm[n] < 0 && initOwner[n] !== WATER) { lm[n] = id; q[qt++] = n; } }
      if (y < h - 1) { const n = c + w; if (lm[n] < 0 && initOwner[n] !== WATER) { lm[n] = id; q[qt++] = n; } }
    }
    sizes.push(cnt);
  }
  m.landmassSizes = sizes;
  for (const city of m.cities) {
    const c = city.cell;
    const x = c % w, y = (c / w) | 0;
    let port = false;
    for (let dy = -1; dy <= 1 && !port; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      if (initOwner[yy * w + xx] === WATER) { port = true; break; }
    }
    city.port = port;
  }
}

/** Erzeugt eine leere MapData-Struktur */
export function emptyMap(spec: MapData['spec'], name: string, w: number, h: number, hiScale: number): MapData {
  const N = w * h;
  return {
    spec, name, w, h,
    terrain: new Uint8Array(N), flags: new Uint8Array(N),
    basePop: new Float32Array(N), baseEcon: new Float32Array(N),
    initOwner: new Int16Array(N).fill(WATER), landmass: new Int32Array(N), landmassSizes: [],
    continent: new Uint8Array(N), continentNames: [''], countries: [], cities: [], landCells: 0,
    hiScale, hiMask: new Uint8Array(w * hiScale * h * hiScale), rivers: [],
  };
}

const SYL_A = ['Al', 'Bar', 'Cor', 'Dra', 'El', 'Fal', 'Gor', 'Hel', 'Is', 'Kar', 'Lor', 'Mar', 'Nor', 'Os', 'Pra', 'Ros', 'Sal', 'Tor', 'Ul', 'Val', 'Wes', 'Zan', 'Ber', 'Ka', 'Mi', 'Te', 'Ar', 'Bel', 'Cas', 'Dun', 'Ost', 'Rav', 'Sil', 'Tar', 'Vel', 'Ys'];
const SYL_B = ['a', 'e', 'i', 'o', 'en', 'ar', 'or', 'is', 'um', 'an', 'el', 'in', '', '', ''];
const SYL_C = ['burg', 'heim', 'stadt', 'dorf', 'tal', 'hafen', 'berg', 'au', 'feld', 'mark', 'ia', 'on', 'ar', 'wick', 'grad', 'ford'];
const NAT_SUF = ['ien', 'land', 'ia', 'ar', 'istan', 'or', 'ica', 'onien', 'ania', 'ea'];

export function genCityName(r: () => number): string {
  const p = (a: string[]) => a[Math.floor(r() * a.length)];
  return p(SYL_A) + p(SYL_B) + p(SYL_C);
}
export function genNationName(r: () => number): string {
  const p = (a: string[]) => a[Math.floor(r() * a.length)];
  const base = p(SYL_A) + p(SYL_B);
  return base + p(NAT_SUF);
}
