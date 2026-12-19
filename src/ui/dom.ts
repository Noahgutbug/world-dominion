import { audio } from '../audio';
import { icon } from './icons';
import type { FlagDesign } from '../core/types';

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

export function esc(s: string): string {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

/** Delegierter Klick-Handler: Elemente mit data-act="name" */
export function onAct(root: HTMLElement, handlers: Record<string, (el: HTMLElement, ev: Event) => void>) {
  root.addEventListener('click', (ev) => {
    const t = (ev.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
    if (!t || !root.contains(t)) return;
    const h = handlers[t.dataset.act!];
    if (h) { audio.play('click'); h(t, ev); }
  });
}

let toastRoot: HTMLElement | null = null;
export function setToastRoot(r: HTMLElement) { toastRoot = r; }

export function toast(text: string, kind: '' | 'war' | 'good' | 'gold' = '', ico = 'info', ms = 3200) {
  if (!toastRoot) return;
  const t = el('div', `toast ${kind}`, `${icon(ico, 18)}<span>${text}</span>`);
  toastRoot.appendChild(t);
  while (toastRoot.children.length > 4) toastRoot.firstElementChild!.remove();
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, ms);
  t.addEventListener('click', () => t.remove());
}

export interface ModalOpts { title: string; body: string | HTMLElement; actions?: { label: string; cls?: string; value: string }[]; wide?: boolean; dismissable?: boolean }

let modalHost: HTMLElement = document.body;
export function setModalHost(h: HTMLElement) { modalHost = h; }

/** Modaler Dialog; liefert den Wert der gedrückten Aktion (oder '' bei Abbruch) */
export function modal(o: ModalOpts): Promise<string> & { close: () => void; root: HTMLElement } {
  const back = el('div', 'modal-back');
  const m = el('div', 'modal' + (o.wide ? ' wide' : ''));
  m.innerHTML = `<h2>${o.title}</h2>`;
  const body = el('div');
  if (typeof o.body === 'string') body.innerHTML = o.body; else body.appendChild(o.body);
  m.appendChild(body);
  let resolveFn: (v: string) => void = () => {};
  const p = new Promise<string>((res) => { resolveFn = res; }) as Promise<string> & { close: () => void; root: HTMLElement };
  const close = (v: string) => { back.remove(); resolveFn(v); };
  if (o.actions?.length) {
    const a = el('div', 'actions');
    for (const act of o.actions) {
      const b = el('button', `btn ${act.cls ?? ''}`, act.label);
      b.addEventListener('click', () => { audio.play('click'); close(act.value); });
      a.appendChild(b);
    }
    m.appendChild(a);
  }
  back.appendChild(m);
  if (o.dismissable !== false) back.addEventListener('click', (e) => { if (e.target === back) close(''); });
  modalHost.appendChild(back);
  audio.play('open');
  p.close = () => close('');
  p.root = m;
  return p;
}

export async function confirmBox(title: string, text: string, okLabel = 'Bestätigen', danger = false): Promise<boolean> {
  const v = await modal({ title, body: `<p class="muted">${text}</p>`, actions: [{ label: 'Abbrechen', value: '' }, { label: okLabel, cls: danger ? 'danger' : 'primary', value: 'ok' }] });
  return v === 'ok';
}

export async function promptBox(title: string, value: string, label = 'Name'): Promise<string | null> {
  const wrap = el('div');
  wrap.innerHTML = `<label class="field">${label}<input type="text" maxlength="40" value="${esc(value)}"></label>`;
  const p = modal({ title, body: wrap, actions: [{ label: 'Abbrechen', value: '' }, { label: 'OK', cls: 'primary', value: 'ok' }] });
  const inp = wrap.querySelector('input')!;
  setTimeout(() => inp.focus(), 50);
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') (p.root.querySelector('.btn.primary') as HTMLButtonElement).click(); });
  const v = await p;
  return v === 'ok' ? inp.value.trim() || value : null;
}

// ---------- Flaggen ----------
export const FLAG_PATTERNS = ['Waagerecht 3', 'Senkrecht 3', 'Diagonal', 'Kreuz', 'Nordisch', 'Keil', 'Waagerecht 2', 'Senkrecht 2', 'Rahmen', 'Schachbrett'];
export const FLAG_EMBLEMS = ['Kein', 'Stern', 'Kreis', 'Halbmond', 'Raute', 'Sonne', 'Krone'];

export function drawFlag(ctx: CanvasRenderingContext2D, f: FlagDesign, x: number, y: number, w: number, h: number) {
  const [a, b, c] = f.colors;
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.fillStyle = a; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = b;
  switch (f.pattern) {
    case 0: ctx.fillRect(x, y + h / 3, w, h / 3); ctx.fillStyle = c; ctx.fillRect(x, y + (2 * h) / 3, w, h / 3 + 1); break;
    case 1: ctx.fillRect(x + w / 3, y, w / 3, h); ctx.fillStyle = c; ctx.fillRect(x + (2 * w) / 3, y, w / 3 + 1, h); break;
    case 2: ctx.beginPath(); ctx.moveTo(x, y + h); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + h); ctx.fill(); ctx.strokeStyle = c; ctx.lineWidth = h * 0.18; ctx.beginPath(); ctx.moveTo(x, y + h); ctx.lineTo(x + w, y); ctx.stroke(); break;
    case 3: ctx.fillRect(x + w * 0.42, y, w * 0.16, h); ctx.fillRect(x, y + h * 0.4, w, h * 0.2); break;
    case 4: ctx.fillRect(x + w * 0.28, y, w * 0.16, h); ctx.fillRect(x, y + h * 0.4, w, h * 0.2); ctx.fillStyle = c; ctx.fillRect(x + w * 0.32, y, w * 0.08, h); ctx.fillRect(x, y + h * 0.45, w, h * 0.1); break;
    case 5: ctx.fillRect(x, y + h / 2, w, h / 2); ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w * 0.45, y + h / 2); ctx.lineTo(x, y + h); ctx.fill(); break;
    case 6: ctx.fillRect(x, y + h / 2, w, h / 2); break;
    case 7: ctx.fillRect(x + w / 2, y, w / 2, h); break;
    case 8: ctx.fillRect(x, y, w, h); ctx.fillStyle = a; ctx.fillRect(x + w * 0.12, y + h * 0.16, w * 0.76, h * 0.68); break;
    case 9: for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) if ((i + j) % 2) ctx.fillRect(x + (i * w) / 4, y + (j * h) / 3, w / 4 + 0.5, h / 3 + 0.5); break;
  }
  if (f.emblem > 0) {
    const ex = f.pattern === 5 ? x + w * 0.16 : f.pattern === 4 ? x + w * 0.36 : x + w / 2, ey = y + h / 2, r = h * 0.22;
    ctx.fillStyle = f.pattern === 8 || f.pattern === 6 || f.pattern === 7 ? c : f.pattern === 5 ? a : c === a ? b : c;
    if (f.pattern === 0 || f.pattern === 1) ctx.fillStyle = f.colors[0] === '#F8FAFC' ? '#111827' : '#F8FAFC';
    ctx.beginPath();
    switch (f.emblem) {
      case 1: for (let i = 0; i < 10; i++) { const ang = -Math.PI / 2 + (i * Math.PI) / 5; const rr = i % 2 ? r * 0.45 : r; ctx.lineTo(ex + Math.cos(ang) * rr, ey + Math.sin(ang) * rr); } break;
      case 2: ctx.arc(ex, ey, r * 0.8, 0, Math.PI * 2); break;
      case 3: ctx.arc(ex, ey, r, 0.3 * Math.PI, 1.7 * Math.PI); ctx.arc(ex + r * 0.4, ey, r * 0.8, 1.7 * Math.PI, 0.3 * Math.PI, true); break;
      case 4: ctx.moveTo(ex, ey - r); ctx.lineTo(ex + r * 0.75, ey); ctx.lineTo(ex, ey + r); ctx.lineTo(ex - r * 0.75, ey); break;
      case 5: ctx.arc(ex, ey, r * 0.5, 0, Math.PI * 2); for (let i = 0; i < 8; i++) { const ang = (i * Math.PI) / 4; ctx.moveTo(ex + Math.cos(ang) * r * 0.65, ey + Math.sin(ang) * r * 0.65); ctx.lineTo(ex + Math.cos(ang + 0.2) * r * 1.1, ey + Math.sin(ang + 0.2) * r * 1.1); ctx.lineTo(ex + Math.cos(ang - 0.2) * r * 1.1, ey + Math.sin(ang - 0.2) * r * 1.1); } break;
      case 6: ctx.moveTo(ex - r, ey + r * 0.6); ctx.lineTo(ex - r, ey - r * 0.4); ctx.lineTo(ex - r * 0.5, ey); ctx.lineTo(ex, ey - r * 0.8); ctx.lineTo(ex + r * 0.5, ey); ctx.lineTo(ex + r, ey - r * 0.4); ctx.lineTo(ex + r, ey + r * 0.6); break;
    }
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

const flagUrlCache = new Map<string, string>();
/** Flagge als Data-URL (für <img>), gecacht */
export function flagUrl(f: FlagDesign, w = 36, h = 24): string {
  const key = JSON.stringify(f) + w + 'x' + h;
  let u = flagUrlCache.get(key);
  if (u) return u;
  const c = document.createElement('canvas');
  const d = 2;
  c.width = w * d; c.height = h * d;
  drawFlag(c.getContext('2d')!, f, 0, 0, w * d, h * d);
  u = c.toDataURL();
  flagUrlCache.set(key, u);
  return u;
}
export function flagImg(f: FlagDesign, w = 30, h = 20): string {
  return `<img class="flag" src="${flagUrl(f, w, h)}" width="${w}" height="${h}" alt="">`;
}

export function stars(n: number, max = 5): string {
  return `<span class="stars">${'★'.repeat(n)}<span class="dim">${'★'.repeat(max - n)}</span></span>`;
}
