/** Nachrichtenarten zwischen den Geräten (kurz, da sie bei jedem Paket mitgesendet werden) */
export const KINDS = ['hello', 'lobby', 'pick', 'start', 'need', 'snap', 'ready', 'frame', 'cmd', 'end', 'tstat', 'ctl', 'bye'] as const;
export type Kind = (typeof KINDS)[number];

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

/** Abstraktion der Peer-to-Peer-Verbindung (Trystero im Browser, Speicher-Hub in Tests) */
export interface Transport {
  readonly selfId: string;
  send(kind: Kind, data: Json, to?: string | string[]): void;
  sendBin(kind: Kind, data: Uint8Array, meta: Json, to: string, onProgress?: (p: number) => void): Promise<void>;
  on(kind: Kind, fn: (data: any, from: string, meta?: any) => void): void;
  onJoin(fn: (peer: string) => void): void;
  onLeave(fn: (peer: string) => void): void;
  onError(fn: (msg: string) => void): void;
  close(): Promise<void>;
}

/** Speicher-Hub: verbindet mehrere Transporte im selben Prozess (für Tests) */
export class LoopbackHub {
  peers = new Map<string, LoopbackTransport>();
  private n = 0;
  /** Verzögerung in Mikrotasks; Nachrichten bleiben in Reihenfolge */
  join(): LoopbackTransport {
    const t = new LoopbackTransport(this, 'peer' + ++this.n);
    for (const p of this.peers.values()) { p.emitJoin(t.selfId); t.emitJoin(p.selfId); }
    this.peers.set(t.selfId, t);
    return t;
  }
  deliver(from: string, kind: Kind, data: unknown, to: string | string[] | undefined, meta?: unknown) {
    const targets = to === undefined ? [...this.peers.keys()].filter((k) => k !== from) : Array.isArray(to) ? to : [to];
    // Kopie wie bei echter Übertragung (keine geteilten Objekte)
    const copy = data instanceof Uint8Array ? data.slice() : JSON.parse(JSON.stringify(data ?? null));
    for (const id of targets) this.peers.get(id)?.inbox.push({ kind, data: copy, from, meta });
  }
  leave(id: string) {
    this.peers.delete(id);
    for (const p of this.peers.values()) p.emitLeave(id);
  }
  /** Alle wartenden Nachrichten zustellen (bis Ruhe herrscht) */
  async flush() {
    for (let guard = 0; guard < 1000; guard++) {
      let any = false;
      for (const p of this.peers.values()) if (p.inbox.length) { any = true; p.drain(); }
      await new Promise((r) => setTimeout(r, 0));
      if (!any && ![...this.peers.values()].some((p) => p.inbox.length)) return;
    }
  }
}

export class LoopbackTransport implements Transport {
  inbox: { kind: Kind; data: unknown; from: string; meta?: unknown }[] = [];
  private handlers = new Map<Kind, ((d: any, from: string, meta?: any) => void)[]>();
  private joinFns: ((p: string) => void)[] = [];
  private leaveFns: ((p: string) => void)[] = [];
  constructor(private hub: LoopbackHub, readonly selfId: string) {}
  send(kind: Kind, data: Json, to?: string | string[]) { this.hub.deliver(this.selfId, kind, data, to); }
  async sendBin(kind: Kind, data: Uint8Array, meta: Json, to: string) { this.hub.deliver(this.selfId, kind, data, to, meta); }
  on(kind: Kind, fn: (d: any, from: string, meta?: any) => void) {
    const l = this.handlers.get(kind) ?? [];
    l.push(fn);
    this.handlers.set(kind, l);
  }
  onJoin(fn: (p: string) => void) { this.joinFns.push(fn); }
  onLeave(fn: (p: string) => void) { this.leaveFns.push(fn); }
  onError() { /* keine Fehler im Speicher */ }
  emitJoin(p: string) { queueMicrotask(() => this.joinFns.forEach((f) => f(p))); }
  emitLeave(p: string) { queueMicrotask(() => this.leaveFns.forEach((f) => f(p))); }
  drain() {
    const msgs = this.inbox.splice(0);
    for (const m of msgs) for (const h of this.handlers.get(m.kind) ?? []) h(m.data, m.from, m.meta);
  }
  async close() { this.hub.leave(this.selfId); }
}
