import type { MapRenderer } from './renderer';

export interface InputHandlers {
  tap(x: number, y: number): void;
  doubleTap(x: number, y: number): void;
  longPress(x: number, y: number): void;
  /** Pfeil ziehen: Rückgabe false = kein Pfeil möglich (dann wird geschwenkt) */
  arrowStart(x: number, y: number): boolean;
  arrowMove(x: number, y: number): void;
  arrowEnd(x: number, y: number, cancelled: boolean): void;
  key(e: KeyboardEvent): void;
}

/** Touch-/Maus-/Tastatursteuerung der Karte */
export class MapInput {
  pts = new Map<number, { x: number; y: number; sx: number; sy: number; t: number }>();
  moved = false;
  pinchDist = 0;
  pinchMid: [number, number] = [0, 0];
  lastTap = { t: 0, x: 0, y: 0 };
  longTimer = 0;
  longFired = false;
  arrowing = false;
  arrowMode = false; // Werkzeug „Angriffspfeil“
  velocity: [number, number] = [0, 0];
  lastMove = 0;
  inertiaRaf = 0;
  tapTimer = 0;
  private offs: (() => void)[] = [];

  constructor(public canvas: HTMLCanvasElement, public r: MapRenderer, public h: InputHandlers) {
    const on = <K extends keyof HTMLElementEventMap>(t: EventTarget, ev: K | string, fn: (e: any) => void, opt?: AddEventListenerOptions) => {
      t.addEventListener(ev, fn, opt);
      this.offs.push(() => t.removeEventListener(ev, fn, opt));
    };
    on(canvas, 'pointerdown', (e: PointerEvent) => this.down(e));
    on(window, 'pointermove', (e: PointerEvent) => this.move(e));
    on(window, 'pointerup', (e: PointerEvent) => this.up(e, false));
    on(window, 'pointercancel', (e: PointerEvent) => this.up(e, true));
    on(canvas, 'wheel', (e: WheelEvent) => {
      e.preventDefault();
      const rc = canvas.getBoundingClientRect();
      const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018));
      this.r.zoomAt(f, e.clientX - rc.left, e.clientY - rc.top, false);
    }, { passive: false });
    on(canvas, 'contextmenu', (e: MouseEvent) => e.preventDefault());
    on(window, 'keydown', (e: KeyboardEvent) => this.keydown(e));
    // iOS: Gesten-Zoom des Browsers verhindern
    on(document, 'gesturestart', (e: Event) => e.preventDefault());
  }

  destroy() { this.offs.forEach((f) => f()); cancelAnimationFrame(this.inertiaRaf); clearTimeout(this.longTimer); }

  private local(e: { clientX: number; clientY: number }): [number, number] {
    const rc = this.canvas.getBoundingClientRect();
    return [e.clientX - rc.left, e.clientY - rc.top];
  }

  private down(e: PointerEvent) {
    cancelAnimationFrame(this.inertiaRaf);
    const [x, y] = this.local(e);
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* egal */ }
    this.pts.set(e.pointerId, { x, y, sx: x, sy: y, t: performance.now() });
    if (this.pts.size === 1) {
      this.moved = false;
      this.longFired = false;
      this.velocity = [0, 0];
      const rightBtn = e.button === 2;
      if ((this.arrowMode || rightBtn) && this.h.arrowStart(x, y)) { this.arrowing = true; return; }
      clearTimeout(this.longTimer);
      this.longTimer = window.setTimeout(() => {
        if (!this.moved && this.pts.size === 1) {
          this.longFired = true;
          // Gedrückt halten auf eigenem Gebiet und dann ziehen = Angriffspfeil
          if (this.h.arrowStart(x, y)) { this.arrowing = true; navigator.vibrate?.(15); }
          this.h.longPress(x, y);
        }
      }, 480);
    } else if (this.pts.size === 2) {
      clearTimeout(this.longTimer);
      if (this.arrowing) { this.h.arrowEnd(x, y, true); this.arrowing = false; }
      const [a, b] = [...this.pts.values()];
      this.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      this.pinchMid = [(a.x + b.x) / 2, (a.y + b.y) / 2];
      this.moved = true;
    }
  }

  private move(e: PointerEvent) {
    const p = this.pts.get(e.pointerId);
    if (!p) return;
    const [x, y] = this.local(e);
    const dx = x - p.x, dy = y - p.y;
    p.x = x; p.y = y;
    if (Math.hypot(x - p.sx, y - p.sy) > 8) { this.moved = true; clearTimeout(this.longTimer); }
    if (this.arrowing) { this.h.arrowMove(x, y); return; }
    if (this.pts.size === 1 && this.moved) {
      this.r.panBy(dx, dy);
      const now = performance.now();
      // Geglättete, begrenzte Geschwindigkeit (px pro Frame) für natürlichen Schwung
      const dt = Math.max(8, now - this.lastMove);
      const clamp = (v: number) => Math.max(-45, Math.min(45, v));
      const vx = clamp((dx / dt) * 16), vy = clamp((dy / dt) * 16);
      this.velocity = [this.velocity[0] * 0.5 + vx * 0.5, this.velocity[1] * 0.5 + vy * 0.5];
      this.lastMove = now;
    } else if (this.pts.size === 2) {
      const [a, b] = [...this.pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const mid: [number, number] = [(a.x + b.x) / 2, (a.y + b.y) / 2];
      if (this.pinchDist > 0) this.r.zoomAt(d / this.pinchDist, mid[0], mid[1], false);
      this.r.panBy(mid[0] - this.pinchMid[0], mid[1] - this.pinchMid[1]);
      this.pinchDist = d; this.pinchMid = mid;
    }
  }

  private up(e: PointerEvent, cancelled: boolean) {
    const p = this.pts.get(e.pointerId);
    if (!p) return;
    this.pts.delete(e.pointerId);
    clearTimeout(this.longTimer);
    const [x, y] = this.local(e);
    if (this.arrowing) {
      this.arrowing = false;
      this.h.arrowEnd(x, y, cancelled || !this.moved);
      return;
    }
    if (this.pts.size > 0) { this.pinchDist = 0; const q = [...this.pts.values()][0]; q.sx = q.x; q.sy = q.y; return; }
    if (cancelled) return;
    if (!this.moved && !this.longFired) {
      const now = performance.now();
      if (now - this.lastTap.t < 300 && Math.hypot(x - this.lastTap.x, y - this.lastTap.y) < 30) {
        clearTimeout(this.tapTimer);
        this.lastTap.t = 0;
        this.h.doubleTap(x, y);
      } else {
        this.lastTap = { t: now, x, y };
        this.h.tap(x, y);
      }
    } else if (this.moved && performance.now() - this.lastMove < 60) {
      // Schwung
      let [vx, vy] = this.velocity;
      const step = () => {
        vx *= 0.92; vy *= 0.92;
        if (Math.abs(vx) + Math.abs(vy) < 0.3) return;
        this.r.panBy(vx, vy);
        this.inertiaRaf = requestAnimationFrame(step);
      };
      if (Math.abs(vx) + Math.abs(vy) > 2) this.inertiaRaf = requestAnimationFrame(step);
    }
  }

  private keydown(e: KeyboardEvent) {
    const t = e.target as HTMLElement;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    const step = 80;
    switch (e.key) {
      case 'ArrowLeft': case 'a': this.r.panBy(step, 0); break;
      case 'ArrowRight': case 'd': this.r.panBy(-step, 0); break;
      case 'ArrowUp': case 'w': this.r.panBy(0, step); break;
      case 'ArrowDown': case 's': this.r.panBy(0, -step); break;
      case '+': case '=': this.r.zoomAt(1.25, this.r.W / 2, this.r.H / 2, true); break;
      case '-': this.r.zoomAt(0.8, this.r.W / 2, this.r.H / 2, true); break;
      default: this.h.key(e); return;
    }
    e.preventDefault();
  }
}
