import type { GameState, TimelapseData } from './types';

/** Speichert kompakte Änderungen der Gebietsverteilung (Zelle*512 + Besitzer+2) */
export function snapTimelapse(s: GameState, init = false) {
  const tl = s.timelapse;
  if (init) { tl.lastSnap = Int16Array.from(s.owner); return; }
  const o = s.owner, last = tl.lastSnap;
  const changed: number[] = [];
  for (let i = 0; i < o.length; i++) if (o[i] !== last[i]) { changed.push(i * 512 + (o[i] + 2)); last[i] = o[i]; }
  if (!changed.length && tl.frames.length && s.day - tl.frames[tl.frames.length - 1].day < 60) return;
  tl.frames.push({ day: s.day, data: Int32Array.from(changed) });
}

/** Wiedergabe-Hilfe: Besitzverteilung zu einem Frame-Index rekonstruieren */
export class TimelapsePlayer {
  owner: Int16Array;
  frame = -1;
  constructor(public tl: TimelapseData) { this.owner = Int16Array.from(tl.initial); }
  seek(k: number) {
    if (k < this.frame) { this.owner.set(this.tl.initial); this.frame = -1; }
    while (this.frame < k && this.frame < this.tl.frames.length - 1) {
      this.frame++;
      const d = this.tl.frames[this.frame].data;
      for (let i = 0; i < d.length; i++) { const v = d[i]; this.owner[(v / 512) | 0] = (v & 511) - 2; }
    }
  }
}
