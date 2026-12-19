/**
 * Online-Partie ohne Server (Lockstep, Host gibt den Takt vor).
 *
 * Jedes Gerät rechnet dieselbe deterministische Simulation. Über das Netz gehen nur:
 * - Takt-Einträge des Hosts: [Folgenummer, Tick, Operation?]. Gäste rechnen bis zu diesem Tick
 *   und wenden die Operation genau dort an (Befehle, Rundenauswertung, KI-Übernahme, Prüfsumme).
 * - Befehle der Gäste an den Host. Der Host prüft, ob der Absender die Nation steuern darf.
 * - Zu Beginn und bei Abweichungen ein bitgenaues Abbild des Spielstands.
 * Alle 50 Ticks vergleichen die Gäste eine Prüfsumme; bei Abweichung holen sie ein neues Abbild.
 */
import type { GameConfig, GameState } from '../core/types';
import type { MapData, MapSpec } from '../mapgen/types';
import { createGame } from '../core/create';
import { execCommand, AP_COST, type Command, type CmdResult } from '../core/commands';
import { beginResolve, finishRound, playSecOf, roundSnapshot, stepTick, apMax } from '../core/tick';
import { gunzip, gzip, mapHash, snapshotRaw, snapshotRestore, stateHash } from './codec';
import type { Json, Transport } from './transport';

export type Op = { c: Command } | { r: Command[][] } | { h: number } | { ai: number; on: boolean };
/** Folgenummer, Tick, optionale Operation */
export type Entry = [number, number, Op?];

export interface Seat { id: string; name: string; country: string | null; peer: string | null; host: boolean; nation: number; ready: boolean; surrendered?: boolean }
export interface LobbyCountry { key: string; name: string; cells: number; color?: [number, number, number] }
export interface LobbyState { cfg: GameConfig | null; seats: Seat[]; started: boolean; countries: LobbyCountry[] }

export interface SessionHooks {
  lobby?(): void;
  /** Gast: Karte lokal erzeugen (Vorlage), um sie mit der des Hosts zu vergleichen */
  loadMap?(spec: MapSpec): Promise<MapData>;
  /** Gast: erstes Abbild geladen – Partie öffnen */
  started?(s: GameState, pristine: MapData): void;
  /** Spielstand wurde nach einer Abweichung ersetzt */
  resynced?(s: GameState): void;
  cmdResult?(c: Command, r: CmdResult): void;
  beforeResolve?(): void;
  resolved?(msgs: string[]): void;
  /** Rundenmodus: Auswertung endet – muss finishRound ausführen */
  roundEnd?(): void;
  control?(): void;
  status?(): void;
  progress?(p: number): void;
  closed?(reason: string): void;
  error?(msg: string): void;
}

const HASH_EVERY = 50;
const RESOLVE_MS_PER_TICK = 30;
const SNAP_CACHE = 2;

export class NetSession {
  lobby: LobbyState = { cfg: null, seats: [], started: false, countries: [] };
  hooks: SessionHooks = {};
  s: GameState | null = null;
  pristine: MapData | null = null;
  hostPeer: string | null = null;
  closedReason = '';
  // Host
  speed = 1;
  paused = false;
  waitingReady = false;
  turnDone = new Map<number, Command[]>();
  planLeft = 0;
  private seq = 0;
  private out: Entry[] = [];
  private lastFlush = 0;
  private acc = 0;
  private snapCache: { seq: number; withMap: boolean; data: Promise<Uint8Array> }[] = [];
  private readyTimer: ReturnType<typeof setTimeout> | undefined;
  // Gast
  queue: Entry[] = [];
  lastSeq = -1;
  loading = false;
  needSnap = false;
  turnStat: number[] = [];
  desyncs = 0;

  constructor(readonly role: 'host' | 'client', readonly t: Transport, readonly code: string, readonly clientId: string, public name: string) {
    t.onError((m) => this.hooks.error?.(m));
    if (role === 'host') this.initHost(); else this.initClient();
  }

  get isHost() { return this.role === 'host'; }
  get mySeat(): Seat | undefined { return this.lobby.seats.find((x) => x.id === this.clientId); }
  get curSpeed() { return this.speed; }
  get curPaused() { return this.paused; }

  // ================= Lobby =================

  /** Host: Einstellungen der Partie festlegen (aus dem Assistenten) */
  setConfig(cfg: GameConfig, map: MapData) {
    this.lobby.cfg = cfg;
    this.pristine = map;
    this.lobby.countries = map.countries.map((c) => ({ key: c.key, name: c.name, cells: c.cells, color: [c.color[0], c.color[1], c.color[2]] as [number, number, number] }));
    const me = this.mySeat;
    if (me) me.country = cfg.playerCountry;
    for (const st of this.lobby.seats) if (!st.host && st.country && !this.lobby.countries.some((c) => c.key === st.country)) st.country = null;
    this.broadcastLobby();
  }

  /** Eigenes Land wählen (null = zuschauen) */
  pick(country: string | null) {
    if (this.isHost) { this.hostPick(this.clientId, country); return; }
    this.t.send('pick', { country });
  }

  private hostPick(seatId: string, country: string | null) {
    const st = this.lobby.seats.find((x) => x.id === seatId);
    if (!st || this.lobby.started) return;
    if (country && (!this.lobby.countries.some((c) => c.key === country) || this.lobby.seats.some((x) => x !== st && x.country === country))) return;
    st.country = country;
    if (st.host && this.lobby.cfg) this.lobby.cfg = { ...this.lobby.cfg, playerCountry: country };
    this.broadcastLobby();
  }

  private broadcastLobby(to?: string) {
    const l = this.lobby;
    this.t.send('lobby', { cfg: l.cfg as unknown as Json, seats: l.seats as unknown as Json, started: l.started, countries: l.countries as unknown as Json }, to);
    this.hooks.lobby?.();
  }

  private initHost() {
    this.lobby.seats.push({ id: this.clientId, name: this.name, country: null, peer: this.t.selfId, host: true, nation: -1, ready: true });
    const t = this.t;
    t.on('hello', (d: { id: string; name: string }, from) => {
      if (typeof d?.id !== 'string') return;
      const name = String(d.name ?? 'Spieler').slice(0, 24) || 'Spieler';
      let st = this.lobby.seats.find((x) => x.id === d.id);
      if (st && st.host) return;
      if (!st) {
        if (this.lobby.started) { t.send('bye', { reason: 'Die Partie läuft bereits.' }, from); return; }
        if (this.lobby.seats.length >= 8) { t.send('bye', { reason: 'Der Raum ist voll (8 Spieler).' }, from); return; }
        st = { id: d.id, name, country: null, peer: from, host: false, nation: -1, ready: false };
        this.lobby.seats.push(st);
      } else { st.peer = from; st.name = name; st.ready = false; }
      this.broadcastLobby();
      // Wiederverbindung während einer laufenden Partie
      if (this.lobby.started && this.s) this.t.send('start', { mapHash: mapHash(this.pristine!), spec: this.s.config.map as unknown as Json }, from);
    });
    t.on('pick', (d: { country: string | null }, from) => {
      const st = this.seatByPeer(from);
      if (st) this.hostPick(st.id, typeof d?.country === 'string' ? d.country : null);
    });
    t.on('need', (d: { map: boolean }, from) => { void this.sendSnapshot(from, !!d?.map); });
    t.on('ready', (_d, from) => {
      const st = this.seatByPeer(from);
      if (!st) return;
      st.ready = true;
      // Kontrolle zurückgeben, falls die KI übernommen hatte
      if (this.s && st.nation >= 0 && !st.surrendered && this.s.nations[st.nation].alive && !this.s.nations[st.nation].isPlayer) this.hostOp({ ai: st.nation, on: false });
      this.checkAllReady();
      this.broadcastLobby();
    });
    t.on('cmd', (d: { c: Command }, from) => {
      const st = this.seatByPeer(from);
      if (!st || !this.s || !d?.c || d.c.n !== st.nation || st.nation < 0 || !this.s.nations[st.nation].isPlayer) return;
      this.hostOp({ c: d.c });
    });
    t.on('end', (d: { cmds: Command[] }, from) => {
      const st = this.seatByPeer(from);
      if (!st || st.nation < 0) return;
      this.hostEndRound(st.nation, Array.isArray(d?.cmds) ? d.cmds : []);
    });
    t.on('ctl', (d: { speed?: number; pause?: boolean; surrender?: boolean }, from) => {
      const st = this.seatByPeer(from);
      if (!st) return;
      this.applyCtl(d, st);
    });
    t.onLeave((peer) => {
      const st = this.seatByPeer(peer);
      if (!st) return;
      if (!this.lobby.started) this.lobby.seats.splice(this.lobby.seats.indexOf(st), 1);
      else {
        st.peer = null; st.ready = false;
        // Verlassene Nation übernimmt die KI, damit niemand blockiert
        if (this.s && st.nation >= 0 && this.s.nations[st.nation].alive && this.s.nations[st.nation].isPlayer) this.hostOp({ ai: st.nation, on: true });
        this.turnDone.delete(st.nation);
        this.checkAllReady();
        this.tryResolve();
      }
      this.broadcastLobby();
    });
  }

  private seatByPeer(peer: string) { return this.lobby.seats.find((x) => x.peer === peer && !x.host); }

  private initClient() {
    const t = this.t;
    t.onJoin((peer) => t.send('hello', { id: this.clientId, name: this.name }, peer));
    t.on('lobby', (d: LobbyState, from) => {
      if (this.hostPeer && from !== this.hostPeer) return;
      this.hostPeer = from;
      this.lobby = { cfg: d.cfg, seats: d.seats ?? [], started: !!d.started, countries: d.countries ?? [] };
      this.hooks.lobby?.();
    });
    t.on('bye', (d: { reason: string }, from) => {
      if (this.hostPeer && from !== this.hostPeer) return;
      this.close(d?.reason || 'Verbindung beendet.');
    });
    t.on('start', async (d: { mapHash: number; spec: MapSpec }, from) => {
      if (from !== this.hostPeer || this.loading) return;
      this.loading = true;
      this.hooks.status?.();
      try {
        let need = true;
        if (this.hooks.loadMap) {
          const m = await this.hooks.loadMap(d.spec);
          this.pristine = m;
          need = mapHash(m) !== d.mapHash;
        }
        this.t.send('need', { map: need }, from);
      } catch (e) {
        console.warn(e);
        this.t.send('need', { map: true }, from);
      }
    });
    t.on('snap', async (data: Uint8Array, from, meta: { seq: number; withMap: boolean }) => {
      if (from !== this.hostPeer) return;
      try {
        const raw = await gunzip(data);
        const first = !this.s;
        const prev = this.s;
        const s = snapshotRestore(raw, this.pristine);
        // Mit Karte gesendet: die lokal erzeugte Karte weicht ab, ab jetzt die des Hosts verwenden
        if (meta.withMap || !this.pristine) this.pristine = s.map;
        const seat = this.mySeat;
        s.player = seat ? seat.nation : -1;
        if (prev) { s.stats = prev.stats; s.playerWon = prev.playerWon; s.playerLost = prev.playerLost; }
        else { s.playerWon = false; s.playerLost = false; }
        if (s.config.mode === 'turns') { s.turn.apMax = apMax(s); }
        this.s = s;
        this.lastSeq = meta.seq;
        this.queue = this.queue.filter((e) => e[0] > meta.seq);
        this.loading = false;
        this.needSnap = false;
        if (first) { this.hooks.started?.(s, this.pristine!); this.t.send('ready', null, from); }
        else this.hooks.resynced?.(s);
      } catch (e) {
        console.error(e);
        this.loading = false;
        this.close('Spielstand konnte nicht geladen werden.');
      }
    });
    t.on('frame', (d: { e: Entry[]; sp: number; pz: boolean; w: boolean }, from) => {
      if (from !== this.hostPeer) return;
      if (Array.isArray(d.e)) for (const e of d.e) if (e[0] > this.lastSeq) this.queue.push(e);
      const changed = d.sp !== this.speed || d.pz !== this.paused || d.w !== this.waitingReady;
      this.speed = d.sp; this.paused = d.pz; this.waitingReady = d.w;
      if (changed) this.hooks.control?.();
    });
    t.on('tstat', (d: { done: number[]; left: number }, from) => {
      if (from !== this.hostPeer) return;
      this.turnStat = d.done ?? [];
      this.planLeft = d.left ?? 0;
      this.hooks.status?.();
    });
    t.onLeave((peer) => { if (peer === this.hostPeer) this.close('Der Host hat die Partie verlassen.'); });
  }

  // ================= Start =================

  /** Host: Partie erstellen und an alle verteilen */
  hostStart(): GameState {
    const cfg0 = this.lobby.cfg!;
    const seats = this.lobby.seats.filter((x) => x.country && (x.host || x.peer));
    const hostSeat = this.mySeat!;
    const cfg: GameConfig = { ...cfg0, playerCountry: hostSeat.country, online: { humans: seats.map((x) => x.country!) } };
    const map = this.pristine!;
    const clone: MapData = { ...map, flags: Uint8Array.from(map.flags), basePop: Float32Array.from(map.basePop), baseEcon: Float32Array.from(map.baseEcon), cities: map.cities.map((c) => ({ ...c })) };
    const s = createGame(cfg, clone);
    for (const st of this.lobby.seats) {
      st.nation = st.country ? s.nations.findIndex((n) => n.key === st.country) : -1;
      st.ready = st.host;
    }
    s.player = hostSeat.nation;
    this.s = s;
    this.speed = cfg.speed || 1;
    this.planLeft = cfg.turnTimer;
    this.lobby.started = true;
    this.waitingReady = this.lobby.seats.some((x) => !x.host && x.peer);
    this.broadcastLobby();
    this.t.send('start', { mapHash: mapHash(map), spec: cfg.map as unknown as Json });
    // Spätestens nach 60 s geht es auch ohne langsame Mitspieler los
    clearTimeout(this.readyTimer);
    this.readyTimer = setTimeout(() => { this.waitingReady = false; this.flush(true); this.hooks.control?.(); }, 60000);
    return s;
  }

  private checkAllReady() {
    if (!this.waitingReady) return;
    if (this.lobby.seats.every((x) => x.host || !x.peer || x.ready)) {
      this.waitingReady = false;
      clearTimeout(this.readyTimer);
      this.flush(true);
      this.hooks.control?.();
    }
  }

  private async sendSnapshot(peer: string, withMap: boolean) {
    if (!this.s) return;
    // Synchron einfrieren: Stand und Folgenummer passen exakt zusammen
    const seq = this.seq - 1;
    let hit = this.snapCache.find((c) => c.seq === seq && c.withMap === withMap);
    if (!hit) {
      hit = { seq, withMap, data: gzip(snapshotRaw(this.s, withMap)) };
      this.snapCache.push(hit);
      if (this.snapCache.length > SNAP_CACHE) this.snapCache.shift();
    }
    // Ausstehende Takt-Einträge zuerst senden, damit nichts verloren geht
    this.flush(true);
    const data = await hit.data;
    await this.t.sendBin('snap', data, { seq, withMap }, peer);
  }

  // ================= Takt (Host) =================

  /** Host: Echtzeit dt (ms) voranschreiten lassen */
  hostUpdate(dt: number) {
    const s = this.s;
    if (!s || this.waitingReady) { this.flush(false); return; }
    const over = s.winner >= 0 && !s.continueAfterEnd;
    if (!over) {
      if (s.config.mode === 'turns') this.hostTurnUpdate(dt);
      else if (!this.paused) {
        this.acc += dt * this.speed;
        let n = Math.floor(this.acc / 100);
        if (n > 20) { n = 20; this.acc = 0; } else this.acc -= n * 100;
        for (let i = 0; i < n; i++) this.hostStep();
      }
    }
    this.flush(false);
  }

  private hostTurnUpdate(dt: number) {
    const s = this.s!;
    if (s.turn.phase === 'plan') {
      if (s.config.turnTimer > 0) {
        this.planLeft -= dt / 1000;
        if (this.planLeft <= 0) this.tryResolve(true);
      }
      return;
    }
    this.acc += dt;
    while (this.acc >= RESOLVE_MS_PER_TICK && s.turn.phase === 'resolve') {
      this.acc -= RESOLVE_MS_PER_TICK;
      this.hostStep();
    }
  }

  private hostStep() {
    const s = this.s!;
    const ended = stepTick(s, playSecOf(s));
    if (ended) this.roundEnd();
    const last = this.out[this.out.length - 1];
    if (last && !last[2]) last[1] = s.tick; else this.out.push([this.seq++, s.tick]);
    if (s.tick % HASH_EVERY === 0) this.out.push([this.seq++, s.tick, { h: stateHash(s) }]);
  }

  private roundEnd() {
    if (this.hooks.roundEnd) this.hooks.roundEnd();
    else finishRound(this.s!, roundSnapshot(this.s!), 0);
    this.acc = 0;
    if (this.isHost) { this.planLeft = this.s!.config.turnTimer; this.sendTurnStat(); }
  }

  /** Host: Operation sofort anwenden und an alle senden */
  private hostOp(op: Op) {
    if (!this.s) return;
    this.applyOp(op);
    this.out.push([this.seq++, this.s.tick, op]);
    this.flush(true);
  }

  /** Alles Ausstehende sofort senden */
  sync() { this.flush(true); }

  private flush(force: boolean) {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (!force && now - this.lastFlush < 50 && !this.out.some((e) => e[2])) return;
    if (!force && !this.out.length && now - this.lastFlush < 1000) return;
    this.lastFlush = now;
    const e = this.out.splice(0);
    this.t.send('frame', { e: e as unknown as Json, sp: this.speed, pz: this.paused, w: this.waitingReady });
  }

  // ================= Anwenden (alle) =================

  private applyOp(op: Op) {
    const s = this.s!;
    if ('c' in op) {
      const r = execCommand(s, op.c);
      if (op.c.n === s.player) this.hooks.cmdResult?.(op.c, r);
    } else if ('r' in op) {
      this.hooks.beforeResolve?.();
      const msgs = beginResolve(s, op.r);
      this.hooks.resolved?.(msgs);
      if (this.isHost) this.turnDone.clear();
      this.turnStat = [];
      this.acc = 0;
    } else if ('h' in op) {
      if (!this.isHost && stateHash(s) !== op.h) this.desync();
    } else if ('ai' in op) {
      const n = s.nations[op.ai];
      if (n) { n.isPlayer = !op.on; n.aiNext = s.tick; }
      this.hooks.control?.();
    }
  }

  // ================= Gast =================

  /** Gast: empfangene Takt-Einträge abarbeiten (höchstens maxTicks Simulationsschritte) */
  pump(maxTicks = 80) {
    const s = this.s;
    if (!s || this.loading || this.needSnap) return;
    let budget = maxTicks;
    while (this.queue.length) {
      const e = this.queue[0];
      if (e[0] <= this.lastSeq) { this.queue.shift(); continue; }
      if (s.tick < e[1]) {
        if (budget-- <= 0) return;
        const ended = stepTick(s, playSecOf(s));
        if (ended) this.roundEnd();
        continue;
      }
      if (s.tick > e[1]) { this.desync(); return; }
      if (e[2]) this.applyOp(e[2]);
      this.lastSeq = e[0];
      this.queue.shift();
      if (this.needSnap) return;
    }
  }

  /** Anzahl noch nicht gerechneter Ticks (Rückstand) */
  get backlog() {
    if (!this.s || !this.queue.length) return 0;
    return Math.max(0, this.queue[this.queue.length - 1][1] - this.s.tick);
  }

  private desync() {
    if (this.needSnap) return;
    this.needSnap = true;
    this.desyncs++;
    console.warn('Online: Abweichung erkannt, lade Spielstand neu');
    if (this.hostPeer) this.t.send('need', { map: false }, this.hostPeer);
  }

  // ================= Aktionen des lokalen Spielers =================

  sendCmd(c: Command) {
    if (this.isHost) { if (this.s && this.s.nations[c.n]?.isPlayer) this.hostOp({ c }); }
    else if (this.hostPeer) this.t.send('cmd', { c: c as unknown as Json }, this.hostPeer);
  }

  /** Rundenmodus: eigene geplante Befehle abgeben */
  endRound(cmds: Command[]) {
    const me = this.mySeat;
    if (!me || me.nation < 0) return;
    if (this.isHost) this.hostEndRound(me.nation, cmds);
    else if (this.hostPeer) this.t.send('end', { cmds: cmds as unknown as Json }, this.hostPeer);
  }

  private hostEndRound(nation: number, cmds: Command[]) {
    const s = this.s;
    if (!s || s.config.mode !== 'turns' || s.turn.phase !== 'plan') return;
    // Nur eigene Befehle, AP-Grenze grob prüfen
    let ap = 0;
    const ok = cmds.filter((c) => c && c.n === nation && (ap += AP_COST[c.t] ?? 99) <= 8);
    this.turnDone.set(nation, ok);
    this.sendTurnStat();
    this.tryResolve();
  }

  private sendTurnStat() {
    const done = [...this.turnDone.keys()];
    this.turnStat = done;
    this.t.send('tstat', { done, left: Math.max(0, Math.round(this.planLeft)) });
    this.hooks.status?.();
  }

  /** Wartende menschliche Spieler im Rundenmodus */
  waitingFor(): Seat[] {
    const s = this.s;
    if (!s) return [];
    const done = this.isHost ? [...this.turnDone.keys()] : this.turnStat;
    return this.lobby.seats.filter((x) => x.nation >= 0 && (x.host || x.peer) && s.nations[x.nation]?.alive && s.nations[x.nation].isPlayer && !done.includes(x.nation));
  }

  private tryResolve(force = false) {
    const s = this.s;
    if (!this.isHost || !s || s.config.mode !== 'turns' || s.turn.phase !== 'plan' || this.waitingReady) return;
    if (!force && this.waitingFor().length) return;
    const lists = this.lobby.seats.filter((x) => x.nation >= 0).map((x) => this.turnDone.get(x.nation) ?? []);
    this.hostOp({ r: lists });
  }

  /** Geschwindigkeit/Pause/Aufgeben (jeder Spieler darf pausieren) */
  control(d: { speed?: number; pause?: boolean; surrender?: boolean }) {
    if (this.isHost) this.applyCtl(d, this.mySeat!);
    else if (this.hostPeer) this.t.send('ctl', d as Json, this.hostPeer);
  }

  private applyCtl(d: { speed?: number; pause?: boolean; surrender?: boolean }, st: Seat) {
    if (typeof d.speed === 'number' && [1, 2, 5].includes(d.speed)) { this.speed = d.speed; this.paused = false; }
    if (typeof d.pause === 'boolean') this.paused = d.pause;
    if (d.surrender && this.s && st.nation >= 0 && this.s.nations[st.nation].isPlayer) { st.surrendered = true; this.hostOp({ ai: st.nation, on: true }); this.tryResolve(); }
    this.flush(true);
    this.hooks.control?.();
  }

  // ================= Ende =================

  /** Sitzung beendet (aus welchem Grund auch immer) */
  ended = false;

  close(reason: string) {
    if (this.ended) return;
    this.ended = true;
    this.closedReason = reason;
    clearTimeout(this.readyTimer);
    void this.t.close().catch(() => undefined);
    this.hooks.closed?.(reason);
  }

  /** Raum verlassen (Host: beendet die Partie für alle) */
  leave() {
    if (this.ended) return;
    if (this.isHost) this.t.send('bye', { reason: 'Der Host hat die Partie beendet.' });
    this.close('');
  }
}
