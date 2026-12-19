/**
 * Bitgenaue Übertragung des Spielstands zwischen Geräten.
 * Typisierte Arrays werden als Rohbytes angehängt, der Rest als JSON; das Ganze wird gzip-komprimiert.
 */
import type { GameState } from '../core/types';
import type { MapData } from '../mapgen/types';
import { exportHeaps, importHeaps } from '../core/combat';

const TA = {
  Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array,
} as const;
type TAName = keyof typeof TA;

/** Kartenteile, die sich während einer Partie ändern können (wie cloneMap) */
const MAP_MUTABLE = ['flags', 'basePop', 'baseEcon', 'cities'] as const;

/** Objekt mit typisierten Arrays exakt in Bytes packen (synchron, damit der Stand eingefroren ist) */
export function packRaw(obj: unknown): Uint8Array {
  const bufs: Uint8Array[] = [];
  const json = JSON.stringify(obj, (_k, v) => {
    if (ArrayBuffer.isView(v) && !(v instanceof DataView)) {
      const ta = v as unknown as { buffer: ArrayBuffer; byteOffset: number; byteLength: number; constructor: { name: string } };
      bufs.push(new Uint8Array(ta.buffer, ta.byteOffset, ta.byteLength).slice());
      return { $ta: bufs.length - 1, t: ta.constructor.name };
    }
    if (typeof v === 'number' && !Number.isFinite(v)) return { $num: String(v) };
    return v;
  });
  const jb = new TextEncoder().encode(json);
  let size = 8 + jb.length;
  for (const b of bufs) size = align8(size) + 8 + b.length;
  const out = new Uint8Array(align8(size));
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x57443101); // "WD1"
  dv.setUint32(4, jb.length);
  out.set(jb, 8);
  let off = 8 + jb.length;
  for (const b of bufs) {
    off = align8(off);
    dv.setUint32(off, b.length);
    off += 8;
    out.set(b, off);
    off += b.length;
  }
  return out;
}

export function unpackRaw<T = unknown>(data: Uint8Array): T {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (dv.getUint32(0) !== 0x57443101) throw new Error('Ungültige Spieldaten');
  const jl = dv.getUint32(4);
  const json = new TextDecoder().decode(data.subarray(8, 8 + jl));
  const bufs: Uint8Array[] = [];
  let off = 8 + jl;
  while (off < data.length) {
    off = align8(off);
    if (off + 8 > data.length) break;
    const len = dv.getUint32(off);
    off += 8;
    bufs.push(data.slice(off, off + len));
    off += len;
  }
  return JSON.parse(json, (_k, v) => {
    if (v && typeof v === 'object') {
      if (typeof v.$ta === 'number' && typeof v.t === 'string') {
        const C = TA[v.t as TAName];
        if (!C) throw new Error('Unbekannter Datentyp ' + v.t);
        const b = bufs[v.$ta];
        return new C(b.buffer as ArrayBuffer, b.byteOffset, b.byteLength / C.BYTES_PER_ELEMENT);
      }
      if (typeof v.$num === 'string' && Object.keys(v).length === 1) return Number(v.$num);
    }
    return v;
  }) as T;
}

function align8(n: number) { return (n + 7) & ~7; }

export async function gzip(data: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') return withFlag(data, 0);
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'));
  return withFlag(new Uint8Array(await new Response(stream).arrayBuffer()), 1);
}

export async function gunzip(data: Uint8Array): Promise<Uint8Array> {
  const body = data.subarray(1);
  if (data[0] === 0) return body.slice();
  const stream = new Blob([body as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function withFlag(d: Uint8Array, flag: number) {
  const out = new Uint8Array(d.length + 1);
  out[0] = flag;
  out.set(d, 1);
  return out;
}

/** Spielstand einfrieren (synchron). withMap: auch die unveränderlichen Kartendaten mitsenden. */
export function snapshotRaw(s: GameState, withMap: boolean): Uint8Array {
  const { map, ...rest } = s;
  const mapMut: Record<string, unknown> = {};
  for (const k of MAP_MUTABLE) mapMut[k] = map[k];
  let mapStatic: Record<string, unknown> | null = null;
  if (withMap) {
    mapStatic = { ...map };
    for (const k of MAP_MUTABLE) delete mapStatic[k];
  }
  return packRaw({ state: rest, mapMut, mapStatic, heaps: exportHeaps(s) });
}

/** Spielstand aus einem Abbild wiederherstellen. pristine: lokal erzeugte Karte (wenn ohne Karte gesendet). */
export function snapshotRestore(raw: Uint8Array, pristine: MapData | null): GameState {
  const d = unpackRaw<{ state: Omit<GameState, 'map'>; mapMut: Partial<MapData>; mapStatic: MapData | null; heaps: [number, number[], number[], number[]][] }>(raw);
  const base = d.mapStatic ?? pristine;
  if (!base) throw new Error('Kartendaten fehlen');
  const map = { ...base, ...d.mapMut } as MapData;
  const s = { ...d.state, map } as GameState;
  s.dirty = { x0: 0, y0: 0, x1: map.w - 1, y1: map.h - 1, any: true };
  importHeaps(s, d.heaps ?? []);
  return s;
}

/** Prüfsumme der unveränderlichen Kartendaten (gleiche Karte auf beiden Geräten?) */
export function mapHash(m: MapData): number {
  let h = 0x811c9dc5 ^ m.w ^ (m.h << 16);
  const mix = (v: number) => { h = Math.imul(h ^ v, 16777619); };
  for (const arr of [m.terrain, m.initOwner, m.continent]) for (let i = 0; i < arr.length; i++) mix(arr[i]);
  const f32 = new Uint32Array(Float32Array.from(m.basePop).buffer);
  for (let i = 0; i < f32.length; i++) mix(f32[i]);
  const e32 = new Uint32Array(Float32Array.from(m.baseEcon).buffer);
  for (let i = 0; i < e32.length; i++) mix(e32[i]);
  for (let i = 0; i < m.flags.length; i++) mix(m.flags[i]);
  mix(m.cities.length);
  for (const c of m.cities) mix(c.cell);
  return h >>> 0;
}

/** Prüfsumme des Spielzustands zur Erkennung von Abweichungen zwischen Geräten */
export function stateHash(s: GameState): number {
  let h = 0x811c9dc5 ^ s.tick;
  const mix = (v: number) => { h = Math.imul(h ^ (v | 0), 16777619); };
  mix(s.rngState);
  mix(s.day);
  const o = s.owner;
  for (let i = 0; i < o.length; i++) mix(o[i]);
  for (const n of s.nations) {
    mix(n.alive ? 1 : 0);
    mix(n.cells);
    mix(Math.round(n.money * 1000));
    let u = 0;
    for (const v of n.units) u += v;
    mix(Math.round(u * 1000));
    mix(n.researching);
  }
  mix(s.attacks.length);
  for (const a of s.attacks) { mix(a.attacker); mix(a.target); mix(a.cellsTaken); }
  mix(s.buildings.length);
  return h >>> 0;
}
