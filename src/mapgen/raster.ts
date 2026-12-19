/** Scanline-Füllung von Polygonen (Even-Odd-Regel). Ringe in Rasterkoordinaten [x0,y0,x1,y1,...]. */
export function fillRings(rings: Float64Array[], w: number, h: number, span: (y: number, x0: number, x1: number) => void) {
  let ymin = Infinity, ymax = -Infinity;
  for (const r of rings) {
    for (let i = 1; i < r.length; i += 2) {
      if (r[i] < ymin) ymin = r[i];
      if (r[i] > ymax) ymax = r[i];
    }
  }
  if (ymin === Infinity) return;
  const r0 = Math.max(0, Math.ceil(ymin - 0.5));
  const r1 = Math.min(h - 1, Math.floor(ymax - 0.5));
  if (r1 < r0) return;
  const rows: number[][] = new Array(r1 - r0 + 1);
  for (let i = 0; i < rows.length; i++) rows[i] = [];
  for (const r of rings) {
    const n = r.length >> 1;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      let x1 = r[i * 2], y1 = r[i * 2 + 1], x2 = r[j * 2], y2 = r[j * 2 + 1];
      if (y1 === y2) continue;
      if (y1 > y2) { let t = x1; x1 = x2; x2 = t; t = y1; y1 = y2; y2 = t; }
      // Zeilen deren Mittelpunkt in [y1, y2) liegt
      let rs = Math.ceil(y1 - 0.5), re = Math.ceil(y2 - 0.5) - 1;
      if (rs < r0) rs = r0;
      if (re > r1) re = r1;
      const k = (x2 - x1) / (y2 - y1);
      for (let row = rs; row <= re; row++) {
        rows[row - r0].push(x1 + (row + 0.5 - y1) * k);
      }
    }
  }
  for (let i = 0; i < rows.length; i++) {
    const xs = rows[i];
    if (xs.length < 2) continue;
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      let a = Math.ceil(xs[k] - 0.5), b = Math.ceil(xs[k + 1] - 0.5) - 1;
      if (a < 0) a = 0;
      if (b > w - 1) b = w - 1;
      if (b >= a) span(i + r0, a, b);
    }
  }
}

/** Linie im Raster (Bresenham) */
export function drawLine(x0: number, y0: number, x1: number, y1: number, plot: (x: number, y: number) => void) {
  x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (let guard = 0; guard < 100000; guard++) {
    plot(x0, y0);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

/** Abstand Punkt-Segment */
export function distSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax, vy = by - ay;
  const l2 = vx * vx + vy * vy;
  let t = l2 > 0 ? ((px - ax) * vx + (py - ay) * vy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = px - (ax + t * vx), dy = py - (ay + t * vy);
  return Math.sqrt(dx * dx + dy * dy);
}
