import { TERRAIN_COLORS, WATER, NEUTRAL, F_RIVER, BUILDINGS, type MapMode } from '../core/defs';
import { allied, atWar, isVisible, relOf, unitCount } from '../core/state';
import { garrisonStrength, rawAttack } from '../core/combat';
import type { GameState } from '../core/types';
import { Rel } from '../core/types';
import type { MapData } from '../mapgen/types';
import { MAP_STYLES, BORDER_STYLES, rgbStr, type MapStyle } from './palette';
import { BUILDING_GLYPHS } from '../ui/icons';

export interface RenderOptions {
  quality: 'low' | 'medium' | 'high';
  mapStyle: string;
  borderStyle: string;
  capitalIcon: string;
  colorblind: boolean;
  animations: boolean;
  labels: boolean;
  powerSave: boolean;
}

interface Label { n: number; x: number; y: number; cells: number; w: number; h: number }

const OVERLAY_SCALE = 2;

export class MapRenderer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  s: GameState | null = null;
  map: MapData | null = null;
  opts: RenderOptions;
  mode: MapMode = 'political';
  // Kamera: Mittelpunkt in Rasterkoordinaten, Zoom = CSS-Pixel pro Zelle
  cx = 0; cy = 0; zoom = 1;
  tcx = 0; tcy = 0; tzoom = 1;
  minZoom = 0.5; maxZoom = 48;
  dpr = 1; W = 0; H = 0;
  base: HTMLCanvasElement | null = null;
  overlay: HTMLCanvasElement | null = null;
  overlayCtx: CanvasRenderingContext2D | null = null;
  overlayImg: ImageData | null = null;
  ownerOverride: Int16Array | null = null;
  selNation = -1; selCell = -1;
  hoverCell = -1;
  arrowPreview: { x0: number; y0: number; x1: number; y1: number } | null = null;
  highlightCells: number[] = [];
  labels: Label[] = [];
  labelTime = 0;
  lastOwnerVersion = -1;
  needsDraw = true;
  overlayDirtyAll = true;
  modeRefreshTime = 0;
  frameCount = 0;
  fps = 60;
  fpsAcc = 0; fpsFrames = 0;
  timeAnim = 0;
  onCamera: (() => void) | null = null;
  safeTop = 60; safeBottom = 80;

  constructor(canvas: HTMLCanvasElement, opts: RenderOptions) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.opts = opts;
    this.resize();
  }

  get style(): MapStyle { return MAP_STYLES.find((m) => m.key === this.opts.mapStyle) ?? MAP_STYLES[0]; }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    const maxDpr = this.opts.quality === 'low' || this.opts.powerSave ? 1 : this.opts.quality === 'medium' ? 1.5 : 2;
    this.dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    this.W = Math.max(1, r.width); this.H = Math.max(1, r.height);
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    if (this.map) this.computeMinZoom();
    this.needsDraw = true;
  }

  computeMinZoom() {
    const m = this.map!;
    this.minZoom = Math.min(this.W / m.w, (this.H - 40) / m.h) * 0.9;
    this.maxZoom = Math.max(this.minZoom * 4, 1400 / Math.max(m.w, m.h) * 30);
    this.clampCam();
  }

  setGame(s: GameState) {
    this.s = s;
    this.map = s.map;
    this.buildBase();
    this.buildOverlay();
    this.computeMinZoom();
    this.labels = [];
    this.labelTime = 0;
    this.needsDraw = true;
  }

  setMapOnly(map: MapData) {
    this.s = null;
    this.map = map;
    this.buildBase();
    this.overlay = null;
    this.computeMinZoom();
    this.needsDraw = true;
  }

  // ---------- Basiskarte (Gelände, Küsten, Flüsse) ----------
  buildBase() {
    const m = this.map!;
    const sc = this.opts.quality === 'low' ? Math.min(2, m.hiScale) : m.hiScale;
    const step = m.hiScale / sc;
    const W = m.w * sc, H = m.h * sc;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(W, H);
    const d = img.data;
    const st = this.style;
    const HW = m.w * m.hiScale;
    for (let y = 0; y < H; y++) {
      const gy = Math.min(m.h - 1, (y / sc) | 0);
      const hy = Math.min(m.h * m.hiScale - 1, Math.floor(y * step));
      for (let x = 0; x < W; x++) {
        const gx = Math.min(m.w - 1, (x / sc) | 0);
        const hx = Math.min(HW - 1, Math.floor(x * step));
        const a = m.hiMask[hy * HW + hx] / 255;
        const cell = gy * m.w + gx;
        const n = ((x * 7919 + y * 104729) % 97) / 97;
        // Ozean mit leichter Tiefenvariation
        let r = st.ocean[0] + (st.ocean2[0] - st.ocean[0]) * n * 0.4;
        let g = st.ocean[1] + (st.ocean2[1] - st.ocean[1]) * n * 0.4;
        let b = st.ocean[2] + (st.ocean2[2] - st.ocean[2]) * n * 0.4;
        if (a > 0) {
          let t = m.terrain[cell];
          if (m.initOwner[cell] === WATER) {
            // Landpixel einer Wasserzelle: Gelände der Nachbarschaft
            t = 0;
          }
          const tc = TERRAIN_COLORS[t];
          let lr = tc[0], lg = tc[1], lb = tc[2];
          const shade = 0.85 + n * 0.3;
          lr *= shade; lg *= shade; lb *= shade;
          if (st.tintAmount > 0) {
            lr = lr * (1 - st.tintAmount) + st.landTint[0] * st.tintAmount;
            lg = lg * (1 - st.tintAmount) + st.landTint[1] * st.tintAmount;
            lb = lb * (1 - st.tintAmount) + st.landTint[2] * st.tintAmount;
          }
          lr *= 0.62; lg *= 0.62; lb *= 0.62; // dunkles Erscheinungsbild
          r = r * (1 - a) + lr * a; g = g * (1 - a) + lg * a; b = b * (1 - a) + lb * a;
        }
        const k = (y * W + x) * 4;
        d[k] = r; d[k + 1] = g; d[k + 2] = b; d[k + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    // Küstenlinie leicht aufhellen
    // Flüsse
    ctx.strokeStyle = rgbStr(st.river, 0.85);
    ctx.lineWidth = Math.max(0.6, sc * 0.35);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const r of m.rivers) {
      ctx.beginPath();
      for (let i = 0; i < r.length; i += 2) {
        const x = r[i] * sc, y = r[i + 1] * sc;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // Gebirgsschraffur
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    for (let i = 0; i < m.terrain.length; i++) {
      if (m.terrain[i] !== 3) continue;
      const x = (i % m.w) * sc, y = ((i / m.w) | 0) * sc;
      if (((i * 31) % 3) === 0) { ctx.beginPath(); ctx.moveTo(x, y + sc); ctx.lineTo(x + sc / 2, y); ctx.lineTo(x + sc, y + sc); ctx.fill(); }
    }
    this.base = c;
  }

  // ---------- Gebietsüberlagerung ----------
  buildOverlay() {
    const m = this.map!;
    const c = document.createElement('canvas');
    c.width = m.w * OVERLAY_SCALE; c.height = m.h * OVERLAY_SCALE;
    this.overlay = c;
    this.overlayCtx = c.getContext('2d')!;
    this.overlayImg = this.overlayCtx.createImageData(c.width, c.height);
    this.overlayDirtyAll = true;
  }

  private colorTable(): Uint8ClampedArray {
    const s = this.s!;
    const n = s.nations.length;
    const t = new Uint8ClampedArray((n + 1) * 4);
    const pl = s.player;
    const pos: [number, number, number] = this.opts.colorblind ? [56, 140, 255] : [34, 197, 94];
    const neg: [number, number, number] = this.opts.colorblind ? [255, 140, 20] : [239, 68, 68];
    for (let i = 0; i < n; i++) {
      const nat = s.nations[i];
      let col: [number, number, number] = nat.color;
      if (this.mode === 'alliances') {
        const ref = pl >= 0 ? pl : this.selNation;
        if (i === ref) col = [56, 189, 248];
        else if (ref >= 0 && allied(s, ref, i)) col = pos;
        else if (ref >= 0 && atWar(s, ref, i)) col = neg;
        else if (ref >= 0 && (relOf(s, ref, i) === Rel.NAP || relOf(s, ref, i) === Rel.CEASEFIRE)) col = [180, 160, 90];
        else col = [110, 120, 135];
      }
      t[i * 4] = col[0]; t[i * 4 + 1] = col[1]; t[i * 4 + 2] = col[2]; t[i * 4 + 3] = 255;
    }
    t[n * 4] = 140; t[n * 4 + 1] = 150; t[n * 4 + 2] = 160; t[n * 4 + 3] = 255;
    return t;
  }

  /** Rendert einen Rechteckbereich (Rasterkoordinaten) in die Überlagerung */
  renderOverlayRect(x0: number, y0: number, x1: number, y1: number) {
    const s = this.s!, m = this.map!;
    const w = m.w, h = m.h;
    x0 = Math.max(0, x0 - 2); y0 = Math.max(0, y0 - 2); x1 = Math.min(w - 1, x1 + 2); y1 = Math.min(h - 1, y1 + 2);
    const own = this.ownerOverride ?? s.owner;
    const img = this.overlayImg!;
    const d = img.data;
    const OW = w * OVERLAY_SCALE;
    const n = s.nations.length;
    const tbl = this.colorTable();
    const bs = BORDER_STYLES.find((b) => b.key === this.opts.borderStyle) ?? BORDER_STYLES[0];
    const mode = this.mode;
    const sel = this.selNation;
    const pl = s.player;
    // Pro-Zellen-Werte für Sonderansichten
    const dens = mode === 'military' ? new Float32Array(n) : null;
    if (dens) for (let i = 0; i < n; i++) if (s.nations[i].alive) dens[i] = garrisonStrength(s, i) / Math.max(10, s.nations[i].cells);
    let maxDens = 0;
    if (dens) for (let i = 0; i < n; i++) if (dens[i] > maxDens) maxDens = dens[i];
    const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? WATER : own[y * w + x]);
    // Scale2x-Glättung der Besitzerfelder
    const sub = new Int16Array(4);
    const X0 = x0 * 2, Y0 = y0 * 2, X1 = x1 * 2 + 1, Y1 = y1 * 2 + 1;
    const subOwner = (X: number, Y: number): number => {
      const x = X >> 1, y = Y >> 1;
      const P = at(x, y), A = at(x, y - 1), B = at(x + 1, y), C = at(x - 1, y), D = at(x, y + 1);
      const q = ((Y & 1) << 1) | (X & 1);
      if (q === 0) return C === A && C !== D && A !== B ? A : P;
      if (q === 1) return A === B && A !== C && B !== D ? B : P;
      if (q === 2) return D === C && D !== B && C !== A ? C : P;
      return B === D && B !== A && D !== C ? D : P;
    };
    // Zeilenpuffer für drei Zeilen der Subpixel
    const RW = X1 - X0 + 3;
    let prev = new Int16Array(RW), cur = new Int16Array(RW), next = new Int16Array(RW);
    const fillRow = (buf: Int16Array, Y: number) => { for (let i = 0; i < RW; i++) { const X = X0 - 1 + i; buf[i] = X < 0 || Y < 0 || X >= w * 2 || Y >= h * 2 ? WATER : subOwner(X, Y); } };
    fillRow(prev, Y0 - 1); fillRow(cur, Y0);
    void sub;
    for (let Y = Y0; Y <= Y1; Y++) {
      fillRow(next, Y + 1);
      const cy = Y >> 1;
      for (let X = X0; X <= X1; X++) {
        const i = X - X0 + 1;
        const o = cur[i];
        const k = (Y * OW + X) * 4;
        if (o === WATER) { d[k + 3] = 0; continue; }
        const cell = cy * w + (X >> 1);
        const ti = (o < 0 ? n : o) * 4;
        let r = tbl[ti], g = tbl[ti + 1], b = tbl[ti + 2];
        let a = o < 0 ? 0.16 : 0.58;
        // Grenze?
        const l = cur[i - 1], rr = cur[i + 1], u = prev[i], dd = next[i];
        const border = (l !== o && l !== WATER) || (rr !== o && rr !== WATER) || (u !== o && u !== WATER) || (dd !== o && dd !== WATER);
        const coast = l === WATER || rr === WATER || u === WATER || dd === WATER;
        if (mode === 'terrain') a = o < 0 ? 0 : 0.12;
        else if (mode === 'economy') {
          const v = Math.min(1, Math.log10(1 + s.econ[cell] * 40) / 2.2);
          r = 20 + v * 30; g = 60 + v * 190; b = 70 + v * 60; a = 0.15 + v * 0.65;
        } else if (mode === 'supply' && o >= 0) {
          const v = s.supply[cell] / 255;
          r = 255 * (1 - v) + 40 * v; g = 60 + 160 * v; b = 50; a = 0.6;
        } else if (mode === 'military' && o >= 0 && dens) {
          const visible = pl < 0 || isVisible(s, pl, o);
          if (!visible) { r = 90; g = 95; b = 110; a = 0.45; }
          else {
            const v = Math.min(1, dens[o] / Math.max(0.0001, maxDens));
            r = 60 + v * 195; g = 80 + (1 - v) * 80; b = 200 * (1 - v) + 40; a = 0.6;
          }
        }
        if (sel >= 0 && o === sel && mode === 'political') a = Math.min(0.85, a + 0.18);
        if (border && o >= 0) {
          const dk = bs.dark;
          if (dk >= 0) { r *= 1 - dk; g *= 1 - dk; b *= 1 - dk; }
          else { r = r + (255 - r) * -dk; g = g + (255 - g) * -dk; b = b + (255 - b) * -dk; }
          if (o === pl) { r = r * 0.4 + 230 * 0.6; g = g * 0.4 + 240 * 0.6; b = b * 0.4 + 250 * 0.6; }
          a = bs.alpha;
        } else if (border && o < 0) { a = 0.35; r = g = b = 90; }
        else if (coast && o >= 0 && mode === 'political') a = Math.min(0.9, a + 0.08);
        d[k] = r; d[k + 1] = g; d[k + 2] = b; d[k + 3] = a * 255;
      }
      const t = prev; prev = cur; cur = next; next = t;
    }
    this.overlayCtx!.putImageData(img, 0, 0, X0, Y0, X1 - X0 + 1, Y1 - Y0 + 1);
    void F_RIVER; void NEUTRAL;
  }

  refreshOverlay(full = false) {
    if (!this.s || !this.overlay) return;
    const d = this.s.dirty;
    if (full || this.overlayDirtyAll) {
      this.renderOverlayRect(0, 0, this.map!.w - 1, this.map!.h - 1);
      this.overlayDirtyAll = false;
      d.any = false;
      this.needsDraw = true;
    } else if (d.any) {
      this.renderOverlayRect(d.x0, d.y0, d.x1, d.y1);
      d.any = false;
      this.needsDraw = true;
    }
  }

  setMode(m: MapMode) { this.mode = m; this.overlayDirtyAll = true; this.needsDraw = true; }
  setSelection(nation: number, cell: number) {
    const changed = nation !== this.selNation;
    this.selNation = nation; this.selCell = cell;
    if (changed) this.overlayDirtyAll = true;
    this.needsDraw = true;
  }

  // ---------- Kamera ----------
  clampCam() {
    if (!this.map) return;
    const m = this.map;
    this.tzoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.tzoom));
    const hw = this.W / 2 / this.tzoom, hh = this.H / 2 / this.tzoom;
    const padX = m.w * 0.05, padY = m.h * 0.08;
    this.tcx = hw * 2 > m.w + padX * 2 ? m.w / 2 : Math.max(hw - padX, Math.min(m.w - hw + padX, this.tcx));
    this.tcy = hh * 2 > m.h + padY * 2 ? m.h / 2 : Math.max(hh - padY, Math.min(m.h - hh + padY, this.tcy));
  }
  panBy(dx: number, dy: number) {
    this.tcx -= dx / this.tzoom; this.tcy -= dy / this.tzoom;
    this.clampCam();
    this.cx = this.tcx; this.cy = this.tcy;
    this.needsDraw = true;
    this.onCamera?.();
  }
  zoomAt(f: number, sx: number, sy: number, smooth = false) {
    const before = this.screenToMap(sx, sy, true);
    this.tzoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.tzoom * f));
    // Punkt unter dem Finger fixieren
    this.tcx = before[0] - (sx - this.W / 2) / this.tzoom;
    this.tcy = before[1] - (sy - this.H / 2) / this.tzoom;
    this.clampCam();
    if (!smooth) { this.zoom = this.tzoom; this.cx = this.tcx; this.cy = this.tcy; }
    this.needsDraw = true;
    this.onCamera?.();
  }
  centerOn(x: number, y: number, zoom?: number, instant = false) {
    this.tcx = x; this.tcy = y;
    if (zoom !== undefined) this.tzoom = zoom;
    this.clampCam();
    if (instant) { this.cx = this.tcx; this.cy = this.tcy; this.zoom = this.tzoom; }
    this.needsDraw = true;
  }
  fitAll() { if (this.map) this.centerOn(this.map.w / 2, this.map.h / 2, this.minZoom * 1.05, true); }
  screenToMap(sx: number, sy: number, target = false): [number, number] {
    const z = target ? this.tzoom : this.zoom, cx = target ? this.tcx : this.cx, cy = target ? this.tcy : this.cy;
    return [cx + (sx - this.W / 2) / z, cy + (sy - this.H / 2) / z];
  }
  mapToScreen(x: number, y: number): [number, number] {
    return [(x - this.cx) * this.zoom + this.W / 2, (y - this.cy) * this.zoom + this.H / 2];
  }
  screenToCell(sx: number, sy: number): number {
    if (!this.map) return -1;
    const [x, y] = this.screenToMap(sx, sy);
    const gx = Math.floor(x), gy = Math.floor(y);
    if (gx < 0 || gy < 0 || gx >= this.map.w || gy >= this.map.h) return -1;
    return gy * this.map.w + gx;
  }

  // ---------- Beschriftungen ----------
  computeLabels() {
    const s = this.s!;
    const n = s.nations.length;
    const own = this.ownerOverride ?? s.owner;
    const w = this.map!.w, h = this.map!.h;
    // Grobes Blockraster: Label sitzt auf dem größten zusammenhängenden Teilgebiet (z. B. Dänemark ohne Grönland)
    const B = 4;
    const bw = Math.ceil(w / B), bh = Math.ceil(h / B);
    const bOwner = new Int32Array(bw * bh).fill(-1), bCnt = new Int32Array(bw * bh);
    const bx = new Float64Array(bw * bh), by = new Float64Array(bw * bh);
    {
      // dominanter Besitzer je Block
      const tmpCnt = new Map<number, number>();
      for (let yb = 0; yb < bh; yb++) for (let xb = 0; xb < bw; xb++) {
        tmpCnt.clear();
        let best = -1, bestC = 0, sxx = 0, syy = 0;
        for (let y = yb * B; y < Math.min(h, yb * B + B); y++) for (let x = xb * B; x < Math.min(w, xb * B + B); x++) {
          const o = own[y * w + x];
          if (o < 0) continue;
          const c = (tmpCnt.get(o) ?? 0) + 1;
          tmpCnt.set(o, c);
          if (c > bestC) { bestC = c; best = o; }
        }
        if (best < 0) continue;
        for (let y = yb * B; y < Math.min(h, yb * B + B); y++) for (let x = xb * B; x < Math.min(w, xb * B + B); x++) if (own[y * w + x] === best) { sxx += x; syy += y; }
        const bi = yb * bw + xb;
        bOwner[bi] = best; bCnt[bi] = bestC; bx[bi] = sxx; by[bi] = syy;
      }
    }
    const total = new Int32Array(n);
    for (const c of s.land) { const o = own[c]; if (o >= 0) total[o]++; }
    const best = new Array<{ cnt: number; sx: number; sy: number; minX: number; maxX: number; minY: number; maxY: number } | null>(n).fill(null);
    const seen = new Uint8Array(bw * bh);
    const stack: number[] = [];
    for (let bi = 0; bi < bw * bh; bi++) {
      const o = bOwner[bi];
      if (o < 0 || seen[bi]) continue;
      let cnt = 0, sxx = 0, syy = 0, mnx = 1e9, mxx = -1, mny = 1e9, mxy = -1;
      stack.push(bi); seen[bi] = 1;
      while (stack.length) {
        const q = stack.pop()!;
        cnt += bCnt[q]; sxx += bx[q]; syy += by[q];
        const qx = q % bw, qy = (q / bw) | 0;
        if (qx < mnx) mnx = qx; if (qx > mxx) mxx = qx; if (qy < mny) mny = qy; if (qy > mxy) mxy = qy;
        if (qx > 0 && !seen[q - 1] && bOwner[q - 1] === o) { seen[q - 1] = 1; stack.push(q - 1); }
        if (qx < bw - 1 && !seen[q + 1] && bOwner[q + 1] === o) { seen[q + 1] = 1; stack.push(q + 1); }
        if (qy > 0 && !seen[q - bw] && bOwner[q - bw] === o) { seen[q - bw] = 1; stack.push(q - bw); }
        if (qy < bh - 1 && !seen[q + bw] && bOwner[q + bw] === o) { seen[q + bw] = 1; stack.push(q + bw); }
      }
      const cur = best[o];
      if (!cur || cnt > cur.cnt) best[o] = { cnt, sx: sxx, sy: syy, minX: mnx * B, maxX: mxx * B + B - 1, minY: mny * B, maxY: mxy * B + B - 1 };
    }
    const out: Label[] = [];
    for (let i = 0; i < n; i++) {
      if (!total[i]) continue;
      const b = best[i];
      let x: number, y: number, bw2: number, bh2: number, cells: number;
      if (b && b.cnt > 0) { x = b.sx / b.cnt + 0.5; y = b.sy / b.cnt + 0.5; bw2 = b.maxX - b.minX + 1; bh2 = b.maxY - b.minY + 1; cells = b.cnt; }
      else {
        // Winzige Staaten ohne dominanten Block: erstes eigenes Feld
        const c = s.land.find((c) => own[c] === i)!;
        x = (c % w) + 0.5; y = ((c / w) | 0) + 0.5; bw2 = bh2 = 1; cells = total[i];
      }
      // Auf eigenes Gebiet schnappen
      const gx = Math.floor(x), gy = Math.floor(y);
      if (own[gy * w + gx] !== i) {
        let found = false;
        for (let r = 1; r < 40 && !found; r++) {
          for (let k = -r; k <= r && !found; k++) for (const [dx, dy] of [[k, -r], [k, r], [-r, k], [r, k]]) {
            const xx = gx + dx, yy = gy + dy;
            if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
            if (own[yy * w + xx] === i) { x = xx + 0.5; y = yy + 0.5; found = true; break; }
          }
        }
      }
      out.push({ n: i, x, y, cells, w: bw2, h: bh2 });
    }
    out.sort((a, b) => b.cells - a.cells);
    this.labels = out;
  }

  // ---------- Zeichnen ----------
  frame(now: number, dt: number) {
    this.timeAnim = now;
    this.fpsAcc += dt; this.fpsFrames++;
    if (this.fpsAcc > 1000) { this.fps = this.fpsFrames * 1000 / this.fpsAcc; this.fpsAcc = 0; this.fpsFrames = 0; }
    // Weiche Kamera
    const k = Math.min(1, dt / 90);
    if (Math.abs(this.cx - this.tcx) > 0.01 || Math.abs(this.cy - this.tcy) > 0.01 || Math.abs(this.zoom - this.tzoom) > 0.0005 * this.zoom) {
      this.cx += (this.tcx - this.cx) * k; this.cy += (this.tcy - this.cy) * k;
      this.zoom += (this.tzoom - this.zoom) * k;
      this.needsDraw = true;
      this.onCamera?.();
    }
    if (this.s) {
      if (this.s.ownerVersion !== this.lastOwnerVersion || this.s.dirty.any) { this.refreshOverlay(); this.lastOwnerVersion = this.s.ownerVersion; }
      if (this.overlayDirtyAll) this.refreshOverlay(true);
      if ((this.mode === 'military' || this.mode === 'economy' || this.mode === 'supply') && now - this.modeRefreshTime > 2000) {
        this.modeRefreshTime = now; this.overlayDirtyAll = true;
      }
      if (now - this.labelTime > 1200) { this.computeLabels(); this.labelTime = now; this.needsDraw = true; }
      if (this.s.attacks.length && this.opts.animations) this.needsDraw = true;
    }
    if (!this.needsDraw) return;
    this.needsDraw = false;
    this.draw();
  }

  draw() {
    const ctx = this.ctx;
    const st = this.style;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = rgbStr(st.ocean);
    ctx.fillRect(0, 0, this.W, this.H);
    if (!this.map || !this.base) return;
    const m = this.map;
    const z = this.zoom;
    const ox = this.W / 2 - this.cx * z, oy = this.H / 2 - this.cy * z;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = this.opts.quality === 'high' ? 'high' : 'low';
    ctx.drawImage(this.base, ox, oy, m.w * z, m.h * z);
    if (this.overlay && this.s) ctx.drawImage(this.overlay, ox, oy, m.w * z, m.h * z);
    if (!this.s) return;
    this.drawCities(ox, oy, z);
    this.drawBuildings(ox, oy, z);
    this.drawAttacks(ox, oy, z);
    if (this.opts.labels) this.drawLabels(ox, oy, z);
    this.drawSelection(ox, oy, z);
    if (this.arrowPreview) this.drawArrow(this.arrowPreview.x0, this.arrowPreview.y0, this.arrowPreview.x1, this.arrowPreview.y1, [56, 189, 248], 1, true);
  }

  private drawSelection(ox: number, oy: number, z: number) {
    const ctx = this.ctx;
    const w = this.map!.w;
    for (const c of this.highlightCells) {
      const x = (c % w) * z + ox, y = ((c / w) | 0) * z + oy;
      ctx.strokeStyle = 'rgba(56,189,248,0.9)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, z, z);
    }
    if (this.selCell >= 0) {
      const x = (this.selCell % w + 0.5) * z + ox, y = (((this.selCell / w) | 0) + 0.5) * z + oy;
      const r = Math.max(6, z * 0.9);
      const pulse = this.opts.animations ? (Math.sin(this.timeAnim / 300) + 1) * 0.5 : 0.5;
      ctx.strokeStyle = `rgba(56,189,248,${0.6 + pulse * 0.4})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, r + pulse * 3, 0, Math.PI * 2); ctx.stroke();
      if (this.opts.animations) this.needsDraw = true;
    }
  }

  private drawCities(ox: number, oy: number, z: number) {
    const s = this.s!, ctx = this.ctx, w = this.map!.w;
    const own = this.ownerOverride ?? s.owner;
    const capCells = new Set<number>();
    for (const n of s.nations) if (n.alive && n.capital >= 0) capCells.add(n.capital);
    ctx.textAlign = 'center';
    for (const city of this.map!.cities) {
      const cap = capCells.has(city.cell);
      const show = cap ? z >= this.minZoom * 1.6 : city.size >= 3 ? z >= this.minZoom * 2.2 : city.size === 2 ? z >= this.minZoom * 3.5 : z >= this.minZoom * 6;
      if (!show) continue;
      const x = (city.cell % w + 0.5) * z + ox, y = (((city.cell / w) | 0) + 0.5) * z + oy;
      if (x < -20 || y < -20 || x > this.W + 20 || y > this.H + 20) continue;
      const o = own[city.cell];
      const r = cap ? 5.5 : 2.2 + city.size;
      if (cap) this.drawCapital(x, y, r, o);
      else {
        ctx.fillStyle = 'rgba(8,13,22,0.85)';
        ctx.beginPath(); ctx.arc(x, y, r + 1.5, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = o >= 0 ? '#E2E8F0' : '#94A3B8';
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        if (city.port && z > this.minZoom * 5) { ctx.fillStyle = '#38BDF8'; ctx.beginPath(); ctx.arc(x + r + 2, y - r - 1, 2, 0, Math.PI * 2); ctx.fill(); }
      }
      const nameZoom = cap ? this.minZoom * 3 : city.size >= 3 ? this.minZoom * 4.5 : this.minZoom * 7;
      if (z >= nameZoom) {
        ctx.font = `${cap ? 600 : 500} ${cap ? 11 : 10}px system-ui, -apple-system, Segoe UI, sans-serif`;
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(8,13,22,0.85)';
        ctx.strokeText(city.name, x, y - r - 4);
        ctx.fillStyle = '#E2E8F0';
        ctx.fillText(city.name, x, y - r - 4);
      }
    }
  }

  private drawCapital(x: number, y: number, r: number, owner: number) {
    const ctx = this.ctx;
    ctx.fillStyle = 'rgba(8,13,22,0.9)';
    ctx.beginPath(); ctx.arc(x, y, r + 2.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#FACC15';
    const icon = this.opts.capitalIcon;
    const isPlayer = this.s && owner === this.s.player;
    const iconKey = isPlayer ? icon : 'star';
    ctx.beginPath();
    if (iconKey === 'crown') {
      ctx.moveTo(x - r, y + r * 0.6); ctx.lineTo(x - r, y - r * 0.4); ctx.lineTo(x - r * 0.5, y); ctx.lineTo(x, y - r * 0.8);
      ctx.lineTo(x + r * 0.5, y); ctx.lineTo(x + r, y - r * 0.4); ctx.lineTo(x + r, y + r * 0.6); ctx.closePath();
    } else if (iconKey === 'castle') {
      ctx.rect(x - r * 0.8, y - r * 0.3, r * 1.6, r * 0.9);
      ctx.rect(x - r * 0.8, y - r * 0.8, r * 0.45, r * 0.5); ctx.rect(x + r * 0.35, y - r * 0.8, r * 0.45, r * 0.5); ctx.rect(x - r * 0.22, y - r * 0.8, r * 0.44, r * 0.5);
    } else if (iconKey === 'diamond') {
      ctx.moveTo(x, y - r); ctx.lineTo(x + r * 0.8, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r * 0.8, y); ctx.closePath();
    } else {
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5;
        const rr = i % 2 === 0 ? r : r * 0.45;
        if (i === 0) ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      }
      ctx.closePath();
    }
    ctx.fill();
  }

  private drawBuildings(ox: number, oy: number, z: number) {
    if (z < this.minZoom * 5) return;
    const s = this.s!, ctx = this.ctx, w = this.map!.w;
    for (const b of s.buildings) {
      if (b.owner < 0) continue;
      const x = (b.cell % w + 0.5) * z + ox, y = (((b.cell / w) | 0) + 0.5) * z + oy;
      if (x < -20 || y < -20 || x > this.W + 20 || y > this.H + 20) continue;
      const r = Math.min(11, Math.max(7, z * 0.45));
      ctx.fillStyle = b.build > 0 ? 'rgba(17,28,46,0.75)' : 'rgba(17,28,46,0.95)';
      ctx.strokeStyle = b.owner === s.player ? '#38BDF8' : 'rgba(148,163,184,0.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.roundRect(x - r, y - r, r * 2, r * 2, 4); ctx.fill(); ctx.stroke();
      const glyph = BUILDING_GLYPHS[BUILDINGS[b.type].key];
      if (glyph) {
        ctx.save();
        ctx.translate(x - r * 0.7, y - r * 0.7);
        ctx.scale((r * 1.4) / 24, (r * 1.4) / 24);
        ctx.strokeStyle = b.build > 0 ? '#64748B' : '#E2E8F0';
        ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.stroke(glyph);
        ctx.restore();
      }
      if (z > this.minZoom * 8) {
        ctx.font = '600 9px system-ui, sans-serif';
        ctx.fillStyle = '#FACC15'; ctx.textAlign = 'center';
        ctx.fillText(String(b.level), x + r, y - r + 2);
      }
    }
  }

  private drawAttacks(ox: number, oy: number, z: number) {
    const s = this.s!;
    const pl = s.player;
    for (const a of s.attacks) {
      const nat = s.nations[a.attacker];
      const mine = a.attacker === pl || a.target === pl;
      if (!mine && z < this.minZoom * 1.8 && rawAttack(a.units) < 30) continue;
      const tx = a.cellsTaken > 2 && a.fx >= 0 ? a.fx : a.tx, ty = a.cellsTaken > 2 && a.fy >= 0 ? a.fy : a.ty;
      const x0 = a.sx + 0.5, y0 = a.sy + 0.5;
      // Pfeil etwas über die Front hinaus in Zielrichtung verlängern
      let x1 = tx + 0.5, y1 = ty + 0.5;
      if (a.tx >= 0 && a.cellsTaken > 2) { const dx = a.tx - x1, dy = a.ty - y1; const L = Math.hypot(dx, dy); if (L > 1) { const e = Math.min(L, 6); x1 += dx / L * e; y1 += dy / L * e; } }
      const sx0 = x0 * z + ox, sy0 = y0 * z + oy, sx1 = x1 * z + ox, sy1 = y1 * z + oy;
      const len = Math.hypot(sx1 - sx0, sy1 - sy0);
      if (len < 8) continue;
      const col: [number, number, number] = a.target === pl && pl >= 0 ? [239, 68, 68] : a.attacker === pl ? [56, 189, 248] : nat.color;
      this.drawArrow(sx0, sy0, sx1, sy1, col, a.retreating > 0 ? 0.35 : a.naval && a.transit > 0 ? 0.7 : 0.95, a.naval && a.transit > 0);
      if (z > this.minZoom * 2.5 && (mine || z > this.minZoom * 4)) {
        const ctx = this.ctx;
        const mx = (sx0 + sx1) / 2, my = (sy0 + sy1) / 2 - 10;
        const visible = pl < 0 || a.attacker === pl || isVisible(s, pl, a.attacker);
        const txt = visible ? fmtTroops(unitCount(a.units)) : '?';
        ctx.font = '700 10px system-ui, sans-serif';
        const tw = ctx.measureText(txt).width + 10;
        ctx.fillStyle = 'rgba(8,13,22,0.85)';
        ctx.beginPath(); ctx.roundRect(mx - tw / 2, my - 8, tw, 15, 7); ctx.fill();
        ctx.fillStyle = rgbStr(col); ctx.textAlign = 'center';
        ctx.fillText(txt, mx, my + 3);
      }
    }
  }

  drawArrow(x0: number, y0: number, x1: number, y1: number, col: [number, number, number], alpha: number, dashed: boolean) {
    const ctx = this.ctx;
    const dx = x1 - x0, dy = y1 - y0;
    const L = Math.hypot(dx, dy);
    if (L < 4) return;
    const nx = -dy / L, ny = dx / L;
    const bend = Math.min(40, L * 0.18);
    const qx = (x0 + x1) / 2 + nx * bend, qy = (y0 + y1) / 2 + ny * bend;
    const width = Math.max(3, Math.min(8, L / 30));
    ctx.save();
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(8,13,22,0.7)';
    ctx.lineWidth = width + 3;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(qx, qy, x1, y1); ctx.stroke();
    ctx.strokeStyle = rgbStr(col, alpha);
    ctx.lineWidth = width;
    if (dashed || this.opts.animations) {
      ctx.setLineDash(dashed ? [6, 6] : [14, 8]);
      ctx.lineDashOffset = this.opts.animations ? -(this.timeAnim / 40) % 22 : 0;
    }
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(qx, qy, x1, y1); ctx.stroke();
    ctx.setLineDash([]);
    // Pfeilspitze in Tangentenrichtung
    const tx = x1 - qx, ty = y1 - qy;
    const tl = Math.hypot(tx, ty) || 1;
    const ux = tx / tl, uy = ty / tl;
    const hs = width * 2.6;
    ctx.fillStyle = rgbStr(col, Math.min(1, alpha + 0.05));
    ctx.beginPath();
    ctx.moveTo(x1 + ux * hs * 0.6, y1 + uy * hs * 0.6);
    ctx.lineTo(x1 - ux * hs + -uy * hs * 0.7, y1 - uy * hs + ux * hs * 0.7);
    ctx.lineTo(x1 - ux * hs - -uy * hs * 0.7, y1 - uy * hs - ux * hs * 0.7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawLabels(ox: number, oy: number, z: number) {
    const s = this.s!, ctx = this.ctx;
    const boxes: number[][] = [];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const pl = s.player;
    // Eigenes Land zuerst, damit es nie von Nachbarbeschriftungen verdrängt wird
    const order = pl >= 0 ? [...this.labels.filter((l) => l.n === pl), ...this.labels.filter((l) => l.n !== pl)] : this.labels;
    for (const L of order) {
      const nat = s.nations[L.n];
      const pxW = L.w * z, pxH = L.h * z;
      let size = Math.sqrt(L.cells) * z * 0.38;
      size = Math.min(30, size);
      if (L.n === pl) size = Math.max(size, 11);
      if ((size < 8.5 || pxW < 26) && L.n !== pl) continue;
      const x = L.x * z + ox, y = L.y * z + oy;
      if (x < -100 || y < -40 || x > this.W + 100 || y > this.H + 40) continue;
      const name = nat.name.toUpperCase();
      ctx.font = `700 ${size.toFixed(1)}px system-ui, -apple-system, Segoe UI, sans-serif`;
      let tw = ctx.measureText(name).width;
      if (tw > pxW * 1.25) {
        size *= (pxW * 1.25) / tw;
        if (size < 8.5) continue;
        ctx.font = `700 ${size.toFixed(1)}px system-ui, -apple-system, Segoe UI, sans-serif`;
        tw = ctx.measureText(name).width;
      }
      const showTroops = z > this.minZoom * 1.4 && size > 9.5;
      const bh = size + (showTroops ? 14 : 0);
      const box = [x - tw / 2 - 2, y - size / 2 - 2, x + tw / 2 + 2, y - size / 2 + bh + 2];
      if (boxes.some((b) => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]))) continue;
      boxes.push(box);
      void pxH;
      ctx.lineWidth = Math.max(2, size / 5);
      ctx.strokeStyle = 'rgba(8,13,22,0.75)';
      ctx.strokeText(name, x, y);
      ctx.fillStyle = L.n === pl ? '#F0F9FF' : 'rgba(241,245,249,0.92)';
      ctx.fillText(name, x, y);
      if (showTroops) {
        const visible = pl < 0 || L.n === pl || isVisible(s, pl, L.n);
        const inAtt = s.attacks.reduce((t2, a) => (a.attacker === L.n ? t2 + unitCount(a.units) : t2), 0);
        const troops = visible ? fmtTroops(unitCount(nat.units) + inAtt) : '?';
        ctx.font = '600 10px system-ui, sans-serif';
        const t = '⛨ ' + troops;
        const w2 = ctx.measureText(t).width + 10;
        ctx.fillStyle = 'rgba(8,13,22,0.7)';
        ctx.beginPath(); ctx.roundRect(x - w2 / 2, y + size / 2 + 1, w2, 13, 6); ctx.fill();
        ctx.fillStyle = L.n === pl ? '#38BDF8' : '#CBD5E1';
        ctx.fillText(t, x, y + size / 2 + 8);
      }
    }
    ctx.textBaseline = 'alphabetic';
  }

  /** Minimap in ein separates Canvas zeichnen */
  drawMinimap(mini: HTMLCanvasElement) {
    if (!this.map || !this.base) return;
    const ctx = mini.getContext('2d')!;
    const W = mini.width, H = mini.height;
    ctx.fillStyle = rgbStr(this.style.ocean);
    ctx.fillRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.base, 0, 0, W, H);
    if (this.overlay) ctx.drawImage(this.overlay, 0, 0, W, H);
    const sx = W / this.map.w, sy = H / this.map.h;
    const hw = this.W / 2 / this.zoom, hh = this.H / 2 / this.zoom;
    ctx.strokeStyle = '#38BDF8'; ctx.lineWidth = 1.5;
    ctx.strokeRect((this.cx - hw) * sx, (this.cy - hh) * sy, hw * 2 * sx, hh * 2 * sy);
  }
}

export function fmtTroops(units: number): string {
  const men = units * 1000;
  if (men >= 1e6) return (men / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' Mio.';
  if (men >= 1e3) return Math.round(men / 1e3).toLocaleString('de-DE') + ' Tsd.';
  return Math.round(men).toLocaleString('de-DE');
}
