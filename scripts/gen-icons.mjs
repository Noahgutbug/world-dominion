// Erzeugt die PNG-App-Icons (ohne externe Abhängigkeiten) mit einem kleinen PNG-Encoder.
// Aufruf: npm run icons
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const BG = hex('#080D16'), OCEAN = hex('#0B192B'), OCEAN2 = hex('#1E4A72'), ACC = hex('#38BDF8'), POS = hex('#22C55E'), NEG = hex('#EF4444'), GOLD = hex('#FACC15');

function inPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const STAR = (() => { const p = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5; const r = i % 2 ? 0.032 : 0.07; p.push([0.5 + Math.cos(a) * r, 0.2 + Math.sin(a) * r]); } return p; })();
const LAND = [
  { c: POS, p: [[168, 196], [208, 174], [254, 184], [276, 214], [258, 244], [274, 278], [244, 318], [204, 312], [192, 274], [160, 254]] },
  { c: NEG, p: [[300, 168], [352, 182], [378, 222], [356, 248], [312, 240], [292, 210]] },
  { c: GOLD, p: [[304, 288], [350, 282], [368, 318], [340, 356], [304, 338]] },
].map((l) => ({ c: l.c, p: l.p.map(([x, y]) => [x / 512, y / 512]) }));

/** Zeichnet das Icon (Koordinaten 0..1) mit 4×4-Supersampling */
function render(size, { maskable = false, bgFull = false } = {}) {
  const out = Buffer.alloc(size * size * 4);
  const ss = 4;
  const scale = maskable ? 0.78 : 1; // sichere Zone für maskierbare Icons
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
      let u = (px + (sx + 0.5) / ss) / size, v = (py + (sy + 0.5) / ss) / size;
      // Hintergrund (abgerundetes Quadrat)
      const rr = 0.22;
      const dx = Math.max(Math.abs(u - 0.5) - (0.5 - rr), 0), dy = Math.max(Math.abs(v - 0.5) - (0.5 - rr), 0);
      const inBg = bgFull || maskable || Math.hypot(dx, dy) <= rr;
      if (!inBg) continue;
      let col = BG;
      u = (u - 0.5) / scale + 0.5; v = (v - 0.5) / scale + 0.5;
      const d = Math.hypot(u - 0.5, v - 0.5);
      if (d <= 0.328 + 0.0137) {
        if (d > 0.328 - 0.0137) col = ACC;
        else {
          const t = Math.min(1, Math.hypot(u - 0.4, v - 0.37) / 0.45);
          col = OCEAN2.map((c, i) => c * (1 - t) + OCEAN[i] * t);
          const ex = (u - 0.5) / 0.1406, ey = (v - 0.5) / 0.328;
          const e = Math.abs(Math.hypot(ex, ey) - 1);
          const lat = [0.5, 0.34375, 0.65625].some((ly) => Math.abs(v - ly) < 0.0078);
          if (e < 0.05 || lat) col = col.map((c, i) => c * 0.45 + ACC[i] * 0.55);
          for (const l of LAND) if (inPoly(u, v, l.p)) col = col.map((c, i) => c * 0.12 + l.c[i] * 0.88);
        }
      }
      if (inPoly(u, v, STAR)) col = GOLD;
      r += col[0]; g += col[1]; b += col[2]; a += 255;
    }
    const n = ss * ss;
    const k = (py * size + px) * 4;
    const alpha = a / n;
    out[k] = alpha ? r / (a / 255) : 0; out[k + 1] = alpha ? g / (a / 255) : 0; out[k + 2] = alpha ? b / (a / 255) : 0; out[k + 3] = alpha;
  }
  return png(size, size, out);
}

mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/icon-192.png', render(192));
writeFileSync('public/icons/icon-512.png', render(512));
writeFileSync('public/icons/icon-maskable-512.png', render(512, { maskable: true }));
writeFileSync('public/icons/apple-touch-icon.png', render(180, { bgFull: true }));
console.log('Icons erzeugt: public/icons/*.png');
