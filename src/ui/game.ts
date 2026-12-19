import type { App } from '../app';
import type { MapData } from '../mapgen/types';
import type { GameState, Nation, PendingEvent, DiploOffer } from '../core/types';
import { Rel } from '../core/types';
import { MAP_MODES, TERRAIN_NAMES, BUILDINGS, UNITS, ATTACK_TYPES, TICKS_PER_DAY, type AttackType, type MapMode } from '../core/defs';
import { simTick, beginResolve, finishRound, roundSnapshot, apMax, playSecOf, type RoundSnapshot } from '../core/tick';
import { execCommand, analyzeAttack, AP_COST, CMD_NAMES, type Command, type CmdResult } from '../core/commands';
import { estimateAttack, garrisonStrength, rawAttack } from '../core/combat';
import { relOf, isVisible, unitCount, dayToDate, fmt, fmtBig, cityAt, opinion } from '../core/state';
import { computeBorders, setOwner } from '../core/derived';
import { computeSupply } from '../core/supply';
import { score } from '../core/victory';
import { TimelapsePlayer } from '../core/timelapse';
import { DIPLO_ACTIONS } from '../core/diplomacy';
import { MapRenderer, fmtTroops } from '../render/renderer';
import { MapInput } from '../render/input';
import { icon } from './icons';
import { el, esc, onAct, modal, toast, confirmBox, flagImg } from './dom';
import { audio } from '../audio';
import { checkAchievements, gameXp, levelOf, levelProgress, titleOf, CHALLENGES } from '../storage/profile';
import { settingsForm, saveSlotModal, MODES } from './menu';
import { renderPanel, PANEL_DEFS, type PanelKey } from './panels';
import { Tutorial } from './tutorial';
import { listSaves } from '../storage/db';
import type { NetSession } from '../net/session';

export type Placing = { kind: 'build'; btype: number } | { kind: 'capital' } | { kind: 'city' } | { kind: 'brush'; nation: number; size: number } | null;

export class GameView {
  app: App;
  s: GameState;
  pristine: MapData;
  el: HTMLElement;
  canvas: HTMLCanvasElement;
  r: MapRenderer;
  input: MapInput;
  hud: HTMLElement;
  nav: HTMLElement;
  panelEl: HTMLElement;
  private panelPress = false;
  private panelDirty = false;
  private onPanelRelease: () => void = () => {};
  selCard: HTMLElement;
  tools: HTMLElement;
  minimap: HTMLCanvasElement;
  minimapWrap: HTMLElement;
  turnBar: HTMLElement;
  hintEl: HTMLElement;
  fpsEl: HTMLElement;
  overlay: HTMLElement;
  speed = 1;
  paused = false;
  modalOpen = 0;
  raf = 0;
  last = 0;
  simAcc = 0;
  hudTime = 0;
  miniTime = 0;
  achTime = 0;
  autosaveTime = 0;
  panelTime = 0;
  lowFpsTime = 0;
  selCell = -1;
  selFrom = -1;
  placing: Placing = null;
  panel: PanelKey | null = null;
  panelTab = 0;
  panelArg: any = null;
  queued: Command[] = [];
  planLeft = 0;
  resolveSnap: RoundSnapshot | null = null;
  resolveEnemyLoss = 0;
  shownEvents = new Set<number>();
  shownOffers = new Set<number>();
  newsSeen = 0;
  lastCities = 0;
  lastCapitals = 0;
  endShown = false;
  defeatShown = false;
  timelapse: { player: TimelapsePlayer; frame: number; playing: boolean; bar: HTMLElement; acc: number } | null = null;
  tutorial: Tutorial | null = null;
  ctxEl: HTMLElement | null = null;
  arrowFrom = -1;
  destroyed = false;
  showMinimap = true;
  openedPanels = new Set<string>();

  /** Online-Sitzung (null = Einzelspieler) */
  net: NetSession | null;
  netEl: HTMLElement;
  private netQuiet = new Map<string, boolean>();
  private roundSent = false;
  private bgTimer: ReturnType<typeof setInterval> | undefined;
  private bgLast = 0;

  constructor(app: App, s: GameState, pristine: MapData, net: NetSession | null = null) {
    this.app = app; this.s = s; this.pristine = pristine; this.net = net;
    this.netEl = el('div', 'mode-pill net-pill hidden');
    this.el = el('div', 'game');
    this.canvas = el('canvas', 'map');
    this.el.appendChild(this.canvas);
    const st = app.settings;
    this.r = new MapRenderer(this.canvas, { quality: st.quality, mapStyle: st.mapStyle, borderStyle: st.borderStyle, capitalIcon: st.capitalIcon, colorblind: st.colorblind, animations: st.animations, labels: st.labels, powerSave: st.powerSave });
    this.hud = el('div', 'hud-top');
    this.nav = el('div', 'bottom-nav');
    this.panelEl = el('div', 'panel');
    // Während ein Finger/die Maus im Panel gedrückt ist, nicht neu rendern – sonst geht der Klick verloren
    this.panelEl.addEventListener('pointerdown', () => { this.panelPress = true; });
    const release = this.onPanelRelease = () => {
      if (!this.panelPress) return;
      this.panelPress = false;
      if (this.panelDirty) { this.panelDirty = false; setTimeout(() => this.refreshPanel(), 60); }
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    this.selCard = el('div', 'sel-card hidden');
    this.tools = el('div', 'map-tools');
    this.minimapWrap = el('div', 'minimap');
    this.minimap = el('canvas');
    this.minimapWrap.appendChild(this.minimap);
    this.turnBar = el('div', 'turn-bar hidden');
    this.hintEl = el('div', 'mode-pill hidden');
    this.fpsEl = el('div', 'fps hidden');
    this.overlay = el('div');
    this.el.append(this.hud, this.tools, this.minimapWrap, this.hintEl, this.netEl, this.fpsEl, this.turnBar, this.selCard, this.panelEl, this.nav, this.overlay);
    this.input = new MapInput(this.canvas, this.r, {
      tap: (x, y) => this.onTap(x, y),
      doubleTap: (x, y) => { this.r.zoomAt(2, x, y, true); },
      longPress: (x, y) => this.onLongPress(x, y),
      arrowStart: (x, y) => this.arrowStart(x, y),
      arrowMove: (x, y) => this.arrowMove(x, y),
      arrowEnd: (x, y, c) => this.arrowEnd(x, y, c),
      key: (e) => this.onKey(e),
    });
    this.speed = s.config.speed || 1;
    this.newsSeen = s.news.length;
    this.lastCities = s.stats.citiesTaken;
    this.lastCapitals = s.stats.capitalsTaken;
    this.buildHud();
    this.buildNav();
    this.buildTools();
    window.addEventListener('resize', this.onResize);
    if (net) this.bindNet(net);
  }

  get pl(): Nation | null { return this.s.player >= 0 ? this.s.nations[this.s.player] : null; }
  get realtime() { return this.s.config.mode !== 'turns'; }

  /** Kamera auf das eigene Land richten (Zoom abhängig von Landesgröße) */
  initCamera() {
    const p = this.pl;
    if (p && p.capital >= 0) {
      const w = this.s.map.w;
      const z = Math.max(this.r.minZoom * 2.2, Math.min(this.r.maxZoom * 0.4, this.r.minZoom * Math.sqrt(this.s.map.landCells / Math.max(30, p.cells)) * 0.45));
      this.r.centerOn(p.capital % w, (p.capital / w) | 0, z, true);
    } else this.r.fitAll();
  }

  start(fresh: boolean) {
    document.getElementById('splash')?.classList.add('hide');
    this.layout();
    this.r.resize();
    this.r.setGame(this.s);
    this.initCamera();
    // Falls das Canvas beim ersten Aufruf noch nicht vermessen war: im nächsten Frame erneut
    requestAnimationFrame(() => { this.r.resize(); this.initCamera(); });
    if (this.s.config.mode === 'turns') {
      this.s.turn.apMax = apMax(this.s);
      if (this.s.turn.phase === 'resolve' && !this.net) this.s.turn.phase = 'plan';
      this.planLeft = this.s.config.turnTimer;
    }
    if (this.s.config.mode === 'tutorial') this.tutorial = new Tutorial(this);
    this.autosaveTime = performance.now();
    this.last = performance.now();
    this.loop(this.last);
    const p = this.pl;
    if (fresh) {
      const modeName = MODES.find((m) => m.key === this.s.config.mode)?.name ?? '';
      toast(p ? `${esc(p.name)} · ${modeName}` : `Beobachtermodus · ${modeName}`, '', 'flag', 2600);
      if (this.s.config.mode === 'sandbox') toast('Sandbox: Werkzeuge unter „Sandbox“ in der unteren Leiste.', '', 'sandbox', 4500);
      if (!this.app.settings.tutorialDone && this.s.config.mode !== 'tutorial') toast('Tipp: Das Tutorial im Hauptmenü erklärt alles in 3 Minuten.', '', 'book', 4500);
    }
    this.applySettings();
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.input.destroy();
    window.removeEventListener('resize', this.onResize);
    clearInterval(this.bgTimer);
    window.removeEventListener('pointerup', this.onPanelRelease);
    window.removeEventListener('pointercancel', this.onPanelRelease);
  }

  applySettings() {
    const st = this.app.settings;
    Object.assign(this.r.opts, { quality: st.quality, mapStyle: st.mapStyle, borderStyle: st.borderStyle, capitalIcon: st.capitalIcon, colorblind: st.colorblind, animations: st.animations, labels: st.labels, powerSave: st.powerSave });
    this.r.resize();
    if (this.r.map) { this.r.buildBase(); this.r.overlayDirtyAll = true; }
    this.fpsEl.classList.toggle('hidden', !st.showFps);
    this.layout();
  }

  onResize = () => { this.r.resize(); this.layout(); };

  layout() {
    const hudH = this.hud.getBoundingClientRect().height || 50;
    const navH = this.nav.getBoundingClientRect().height || 64;
    this.tools.style.top = `${hudH + 10}px`;
    this.hintEl.style.top = `${hudH + 10}px`;
    this.netEl.style.top = `${hudH + 48}px`;
    this.fpsEl.style.top = `${hudH + 4}px`;
    this.turnBar.style.bottom = `${navH + 10}px`;
    this.selCard.style.bottom = `${navH + 10 + (this.s.config.mode === 'turns' ? 54 : 0)}px`;
    const mw = Math.min(180, Math.max(120, this.r.W * 0.22));
    this.minimap.width = Math.round(mw * 2); this.minimap.height = Math.round((mw * this.s.map.h / this.s.map.w) * 2);
    this.minimap.style.width = `${mw}px`; this.minimap.style.height = `${(mw * this.s.map.h) / this.s.map.w}px`;
    this.minimapWrap.style.bottom = `${navH + 10}px`;
    // Panel endet über der unteren Navigation (Desktop: per CSS seitlich)
    this.panelEl.style.bottom = window.innerWidth < 900 ? `${navH}px` : '';
    this.minimapWrap.classList.toggle('hidden', !this.showMinimap || this.r.W < 520 && this.selCell >= 0);
    this.app.toastRoot.style.top = `${hudH + 8}px`;
  }

  // ---------------- Spielschleife ----------------
  loop = (now: number) => {
    if (this.destroyed) return;
    this.raf = requestAnimationFrame(this.loop);
    let dt = now - this.last;
    if (this.app.settings.powerSave && dt < 31) return;
    this.last = now;
    if (dt > (this.net ? 1000 : 250)) dt = this.net ? 1000 : 250;
    const s = this.s;
    const running = this.net ? true : !this.paused && this.modalOpen === 0 && !this.timelapse && !(s.winner >= 0 && !s.continueAfterEnd);
    if (this.net) this.netStep(dt);
    else if (running) {
      if (this.realtime) {
        this.simAcc += dt * this.speed;
        let n = Math.floor(this.simAcc / 100);
        if (n > 0) {
          const cap = 10;
          if (n > cap) { n = cap; this.simAcc = 0; } else this.simAcc -= n * 100;
          for (let i = 0; i < n; i++) simTick(s, s.playTimeSec);
        }
        s.playTimeSec += dt / 1000;
      } else this.turnStep(dt);
      this.afterTicks();
    }
    if (this.timelapse) this.timelapseStep(dt);
    this.r.frame(now, dt);
    if (now - this.hudTime > 250) { this.hudTime = now; this.updateHud(); this.updateSelCard(); this.updateTurnBar(); }
    if (now - this.miniTime > 800 && this.showMinimap) { this.miniTime = now; this.r.drawMinimap(this.minimap); }
    if (this.panel && now - this.panelTime > 1000) { this.panelTime = now; this.refreshPanel(); }
    if (now - this.achTime > 4000) { this.achTime = now; this.checkAch(false); }
    if (now - this.autosaveTime > 30000) { this.autosaveTime = now; if (running || this.realtime) this.autosave(); }
    this.tutorial?.update();
    // Automatische Qualitätsanpassung
    if (this.app.settings.autoQuality && this.r.fps < 26 && this.r.fpsFrames === 0) {
      this.lowFpsTime += 1;
      if (this.lowFpsTime >= 5 && this.app.settings.quality !== 'low') {
        this.lowFpsTime = 0;
        this.app.settings.quality = this.app.settings.quality === 'high' ? 'medium' : 'low';
        this.app.applySettings();
        toast('Grafikqualität automatisch reduziert, um die Bildrate zu verbessern.', '', 'settings');
      }
    } else if (this.r.fpsFrames === 0) this.lowFpsTime = 0;
    if (this.app.settings.showFps) this.fpsEl.textContent = `${Math.round(this.r.fps)} FPS · ${this.s.map.landCells.toLocaleString('de-DE')} Felder`;
  };

  private turnStep(dt: number) {
    const s = this.s;
    if (s.turn.phase === 'plan') {
      if (s.config.turnTimer > 0 && this.pl?.alive) {
        this.planLeft -= dt / 1000;
        if (this.planLeft <= 0) this.endRound();
      } else if (!this.pl || !this.pl.alive) {
        // Beobachter: Runden laufen automatisch
        this.planLeft -= dt / 1000;
        if (this.planLeft <= -1.5) this.endRound();
      }
      return;
    }
    // Auswertung: 100 Ticks in ca. 3 Sekunden
    this.simAcc += dt;
    while (this.simAcc >= 30 && s.turn.resolveTicks > 0) {
      this.simAcc -= 30;
      simTick(s, s.playTimeSec);
      s.turn.resolveTicks--;
    }
    s.playTimeSec += dt / 1000;
    if (s.turn.resolveTicks <= 0) {
      this.simAcc = 0;
      const rep = finishRound(s, this.resolveSnap ?? roundSnapshot(s), this.resolveEnemyLoss);
      this.planLeft = s.config.turnTimer;
      this.autosave();
      audio.play('round');
      if (this.pl?.alive && s.winner < 0) this.showRoundReport(rep);
    }
  }

  endRound() {
    const s = this.s;
    if (s.config.mode !== 'turns' || s.turn.phase !== 'plan') return;
    if (this.net) {
      if (this.roundSent || !this.pl?.alive || !this.pl.isPlayer) return;
      this.roundSent = true;
      this.net.endRound(this.queued);
      this.queued = [];
      audio.play('click');
      this.updateTurnBar();
      return;
    }
    this.resolveSnap = roundSnapshot(s);
    this.resolveEnemyLoss = this.pl?.killedUnits ?? 0;
    const msgs = beginResolve(s, this.queued);
    this.queued = [];
    for (const m of msgs.slice(0, 4)) toast(esc(m), m.startsWith('✓') ? 'good' : 'war', m.startsWith('✓') ? 'check' : 'warn', 2400);
    this.simAcc = 0;
    audio.play('attack');
    this.updateTurnBar();
    this.refreshPanel();
  }

  private afterTicks() {
    const s = this.s, p = this.pl;
    // Ereignisse für den Spieler
    if (p && p.alive && this.modalOpen === 0) {
      const ev = s.pendingEvents.find((e) => e.nation === s.player && !this.shownEvents.has(e.id));
      if (ev) this.showEvent(ev);
      const of = s.offers.find((o) => o.to === s.player && !this.shownOffers.has(o.id));
      if (of && this.modalOpen === 0) this.notifyOffer(of);
    }
    // Nachrichten
    if (s.news.length < this.newsSeen) this.newsSeen = s.news.length;
    if (s.news.length > this.newsSeen) {
      const fresh = s.news.slice(this.newsSeen);
      this.newsSeen = s.news.length;
      if (this.app.settings.notifications && p) {
        let shown = 0;
        for (const n of fresh) {
          const involves = n.nation === s.player || n.text.includes(p.name);
          if (!involves && n.kind !== 'elim') continue;
          if (shown++ >= 2) break;
          const kind = n.kind === 'war' || n.kind === 'capital' ? 'war' : n.kind === 'ally' || n.kind === 'peace' ? 'good' : n.kind === 'mission' ? 'gold' : '';
          const ico = n.kind === 'war' ? 'attack' : n.kind === 'capital' ? 'crown' : n.kind === 'ally' ? 'handshake' : n.kind === 'elim' ? 'skull' : n.kind === 'mission' ? 'target' : 'news';
          toast(esc(n.text), kind as any, ico);
          if (n.kind === 'war' && involves) { audio.play('war'); audio.vibrate([30, 40, 30]); }
          if (n.kind === 'peace' && involves) audio.play('peace');
          if (n.kind === 'mission') audio.play('success');
        }
      }
    }
    if (s.stats.citiesTaken > this.lastCities) { audio.play('capture'); audio.vibrate(12); this.lastCities = s.stats.citiesTaken; }
    if (s.stats.capitalsTaken > this.lastCapitals) { audio.play('success'); this.lastCapitals = s.stats.capitalsTaken; }
    // Spielende
    if (s.winner >= 0 && !this.endShown && !s.continueAfterEnd) { this.endShown = true; this.showEnd(); }
    else if (p && !p.alive && !this.defeatShown && s.winner < 0) { this.defeatShown = true; this.showEnd(true); }
  }

  onHidden() {
    // Online läuft die Partie weiter (der Host gibt den Takt vor); rAF ruht im Hintergrund, daher Intervall
    if (this.net) { this.bgLast = performance.now(); clearInterval(this.bgTimer); this.bgTimer = setInterval(() => { const now = performance.now(); this.netStep(Math.min(2000, now - this.bgLast)); this.bgLast = now; }, 250); return; }
    this.autosave(); this.wasPaused = this.paused; this.paused = true;
  }
  wasPaused = false;
  onVisible() {
    if (this.net) { clearInterval(this.bgTimer); this.bgTimer = undefined; this.last = performance.now(); return; }
    this.paused = this.wasPaused; this.last = performance.now();
  }

  async autosave() {
    if (this.s.config.mode === 'tutorial' || this.net) return;
    try { await this.app.writeSave('auto', 'Autosave', 'auto', this.s, this.pristine); } catch (e) { console.warn('Autosave fehlgeschlagen', e); }
  }

  // ---------------- Befehle ----------------
  /** Führt einen Befehl aus (Echtzeit) bzw. plant ihn ein (Rundenmodus) */
  exec(cmd: Command, quiet = false): CmdResult {
    const s = this.s;
    let r: CmdResult;
    if (s.config.mode === 'turns' && AP_COST[cmd.t] > 0) {
      if (s.turn.phase !== 'plan') r = { ok: false, msg: 'Warte auf das Ende der Auswertung.' };
      else if (this.net && this.roundSent) r = { ok: false, msg: 'Du hast die Runde schon beendet. Warte auf die anderen Spieler.' };
      else if (this.apUsed() + AP_COST[cmd.t] > s.turn.apMax) r = { ok: false, msg: `Nicht genug Aktionspunkte (${CMD_NAMES[cmd.t]} kostet ${AP_COST[cmd.t]} AP).` };
      else {
        if (cmd.t === 'attack') {
          const an = analyzeAttack(s, cmd.n, cmd.cell);
          if (!an.ok) return this.feedback({ ok: false, msg: an.msg }, quiet);
        }
        this.queued.push(cmd);
        r = { ok: true, msg: `${CMD_NAMES[cmd.t]} eingeplant (${AP_COST[cmd.t]} AP).` };
        this.updateTurnBar();
      }
    } else if (this.net) {
      // Online: Befehl an den Host; das Ergebnis kommt zurück, sobald er im gemeinsamen Takt angewendet wurde
      this.netQuiet.set(JSON.stringify(cmd), quiet);
      this.net.sendCmd(cmd);
      return { ok: true, msg: '' };
    } else r = execCommand(s, cmd);
    return this.feedback(r, quiet, cmd);
  }

  private feedback(r: CmdResult, quiet: boolean, cmd?: Command): CmdResult {
    if (r.ok) {
      if (cmd?.t === 'attack') { audio.play('attack'); audio.vibrate(20); }
      else if (cmd?.t === 'build' || cmd?.t === 'upgrade') audio.play('build');
      else if (cmd?.t === 'research') audio.play('research');
      else if (cmd?.t === 'recruit') audio.play('coin');
      else if (cmd?.t === 'diplo' || cmd?.t === 'peace') audio.play('success');
    } else audio.play('fail');
    if (!quiet && r.msg) toast(esc(r.msg), r.ok ? 'good' : 'war', r.ok ? 'check' : 'warn');
    this.updateHud();
    this.refreshPanel(true);
    return r;
  }

  apUsed() { return this.queued.reduce((a, c) => a + AP_COST[c.t], 0); }


  // ---------------- Online ----------------
  private bindNet(net: NetSession) {
    const h = net.hooks;
    h.cmdResult = (c, r) => {
      const key = JSON.stringify(c);
      const quiet = this.netQuiet.get(key) ?? false;
      this.netQuiet.delete(key);
      this.feedback(r, quiet, c);
    };
    h.beforeResolve = () => {
      this.resolveSnap = roundSnapshot(this.s);
      this.resolveEnemyLoss = this.pl?.killedUnits ?? 0;
    };
    h.resolved = (msgs) => {
      this.roundSent = false;
      this.queued = [];
      for (const m of msgs.slice(0, 4)) toast(esc(m), m.startsWith('✓') ? 'good' : 'war', m.startsWith('✓') ? 'check' : 'warn', 2400);
      audio.play('attack');
      this.updateTurnBar();
    };
    h.roundEnd = () => {
      const s = this.s;
      const rep = finishRound(s, this.resolveSnap ?? roundSnapshot(s), this.resolveEnemyLoss);
      this.resolveSnap = null;
      audio.play('round');
      if (this.pl?.alive && this.pl.isPlayer && s.winner < 0) this.showRoundReport(rep);
      this.updateTurnBar();
    };
    h.resynced = (s) => {
      this.s = s;
      this.r.setGame(s);
      this.r.overlayDirtyAll = true;
      this.closePanel();
      this.select(-1);
      toast('Spielstand mit dem Host abgeglichen.', '', 'info', 2000);
    };
    h.control = () => { this.speed = net.speed; this.paused = net.paused; this.buildSpeed(); this.updateNetPill(); };
    h.status = () => this.updateTurnBar();
    h.error = (m) => toast(esc(m), 'war', 'warn');
    h.closed = (reason) => {
      if (this.destroyed || !reason) return;
      this.modalOpen++;
      modal({ title: 'Verbindung beendet', body: `<p>${esc(reason)}</p>`, actions: [{ label: 'Hauptmenü', cls: 'primary', value: 'menu' }], dismissable: false })
        .then(() => { this.modalOpen--; this.app.showMenu(); });
    };
    this.speed = net.speed; this.paused = net.paused;
  }

  /** Online: Takt vom Host übernehmen (Host rechnet und verteilt, Gäste rechnen nach) */
  private netStep(dt: number) {
    const net = this.net!;
    if (net.ended) return;
    if (net.isHost) net.hostUpdate(dt);
    else {
      // Rückstand zeitbegrenzt aufholen: im Vordergrund ~10 ms pro Bild, im Hintergrund (seltene Aufrufe) mehr
      const t0 = performance.now();
      const limit = document.hidden ? 120 : 10;
      do net.pump(8); while (net.backlog > 0 && !net.needSnap && !net.loading && performance.now() - t0 < limit);
      if (this.s.config.mode === 'turns' && this.s.turn.phase === 'plan' && net.planLeft > 0) net.planLeft = Math.max(0, net.planLeft - dt / 1000);
    }
    const s = this.s;
    s.playTimeSec = playSecOf(s);
    if (s.config.mode === 'turns') this.planLeft = net.planLeft;
    this.afterTicks();
    this.updateNetPill();
  }

  private updateNetPill() {
    const net = this.net;
    if (!net) return;
    let txt = '';
    if (net.ended) txt = 'Verbindung beendet';
    else if (net.waitingReady) txt = 'Warte auf Mitspieler …';
    else if (!net.isHost && (net.needSnap || net.loading)) txt = 'Synchronisiere mit dem Host …';
    else if (!net.isHost && net.backlog > 40) txt = 'Hole auf …';
    else if (net.paused && this.realtime) txt = 'Pausiert';
    this.netEl.classList.toggle('hidden', !txt);
    if (this.netEl.textContent !== txt) this.netEl.textContent = txt;
  }

  // ---------------- HUD ----------------
  private buildHud() {
    const p = this.pl;
    this.hud.innerHTML = `
      <div class="hud-flag" data-act="overview">${p ? flagImg(p.flag, 30, 20) : icon('eye', 22)}</div>
      <div class="hud-res">
        <div class="res money" data-act="economy">${icon('money', 16)}<span id="h-money">0</span><span class="d" id="h-inc"></span></div>
        <div class="res troops" data-act="military">${icon('troops', 16)}<span id="h-troops">0</span></div>
        <div class="res energy" data-act="economy">${icon('energy', 16)}<span id="h-energy">0</span></div>
        <div class="res" data-act="research" title="Forschung">${icon('research', 16)}<span id="h-rp">0</span></div>
        <div class="res" data-act="military" title="Rekrutierung">${icon('manpower', 16)}<span id="h-man">0</span></div>
        <div class="res time">${icon('clock', 16)}<span id="h-time"></span></div>
      </div>
      <div class="hud-ctrl" id="h-ctrl"></div>
      <button class="speed-btn" data-act="menu" aria-label="Menü">${icon('menu', 18)}</button>`;
    onAct(this.hud, {
      overview: () => this.openPanel('overview'),
      economy: () => this.openPanel('economy'),
      military: () => this.openPanel('military'),
      research: () => this.openPanel('research'),
      menu: () => this.openGameMenu(),
      speed: (e) => this.setSpeed(+e.dataset.v!),
    });
    this.buildSpeed();
  }

  buildSpeed() {
    const c = this.hud.querySelector('#h-ctrl')!;
    if (!this.realtime) { c.innerHTML = ''; return; }
    const sp = this.paused ? 0 : this.speed;
    c.innerHTML = `<button class="speed-btn ${sp === 0 ? 'on' : ''}" data-act="speed" data-v="0" aria-label="Pause">${icon('pause', 16)}</button>` +
      [1, 2, 5].map((v) => `<button class="speed-btn ${sp === v ? 'on' : ''}" data-act="speed" data-v="${v}">${v}×</button>`).join('');
  }

  setSpeed(v: number) {
    if (this.net) { this.net.control(v === 0 ? { pause: !this.net.paused } : { speed: v }); return; }
    if (v === 0) this.paused = !this.paused;
    else { this.paused = false; this.speed = v; }
    this.buildSpeed();
  }

  updateHud() {
    const s = this.s, p = this.pl;
    const q = (id: string) => this.hud.querySelector('#' + id) as HTMLElement;
    q('h-time').textContent = s.config.mode === 'turns' ? `Runde ${s.turn.round}` : dayToDate(s.day);
    if (!p) { q('h-money').textContent = '–'; q('h-troops').textContent = '–'; q('h-energy').textContent = '–'; q('h-rp').textContent = '–'; q('h-man').textContent = '–'; return; }
    q('h-money').textContent = fmtBig(p.money);
    const inc = q('h-inc');
    inc.textContent = (p.income >= 0 ? '+' : '') + fmtBig(p.income);
    inc.className = 'd ' + (p.income >= 0 ? 'pos' : 'neg');
    const inAtt = s.attacks.filter((a) => a.attacker === p.id).reduce((t, a) => t + unitCount(a.units), 0);
    q('h-troops').textContent = fmtTroops(unitCount(p.units) + inAtt);
    const en = p.energyProd - p.energyUse;
    const e = q('h-energy');
    e.textContent = (en >= 0 ? '+' : '') + fmt(en);
    e.className = en >= 0 ? '' : 'neg';
    q('h-rp').textContent = `${fmt(p.rpPerDay, 1)}/T`;
    q('h-man').textContent = fmt(p.manpower);
    const ctrlSp = this.paused ? 0 : this.speed;
    const btns = this.hud.querySelectorAll<HTMLElement>('#h-ctrl .speed-btn');
    btns.forEach((b) => b.classList.toggle('on', +b.dataset.v! === ctrlSp));
    // Abzeichen in der Navigation
    const offers = s.offers.filter((o) => o.to === s.player).length;
    const db = this.nav.querySelector('[data-p=diplomacy] .badge') as HTMLElement | null;
    if (db) { db.textContent = String(offers); db.classList.toggle('hidden', offers === 0); }
    const mb = this.nav.querySelector('[data-p=overview] .badge') as HTMLElement | null;
    const ms = s.missions.filter((m) => !m.done && !m.failed).length;
    if (mb) { mb.textContent = String(ms); mb.classList.toggle('hidden', ms === 0); }
  }

  private buildNav() {
    const keys = PANEL_DEFS.filter((d) => d.key !== 'sandbox' || this.s.config.mode === 'sandbox');
    this.nav.innerHTML = keys.map((d) => `<button class="nav-btn" data-act="nav" data-p="${d.key}">${icon(d.icon, 22)}<span>${d.name}</span><i class="badge hidden">0</i></button>`).join('');
    onAct(this.nav, { nav: (e) => { const k = e.dataset.p as PanelKey; if (this.panel === k) this.closePanel(); else this.openPanel(k); } });
  }

  private buildTools() {
    this.tools.innerHTML = `
      <button class="tool-btn" data-act="center" title="Zur Hauptstadt">${icon('center', 20)}</button>
      <button class="tool-btn" data-act="modes" title="Kartenansicht">${icon('layers', 20)}</button>
      <button class="tool-btn" data-act="arrow" title="Angriffspfeil ziehen">${icon('attack', 20)}</button>
      <button class="tool-btn" data-act="zin" title="Hineinzoomen">${icon('plus', 20)}</button>
      <button class="tool-btn" data-act="zout" title="Herauszoomen">${icon('minus', 20)}</button>
      <button class="tool-btn" data-act="mini" title="Minimap">${icon('map', 20)}</button>`;
    onAct(this.tools, {
      center: () => this.centerHome(),
      modes: (e) => this.openModeMenu(e),
      arrow: (e) => { this.input.arrowMode = !this.input.arrowMode; e.classList.toggle('on', this.input.arrowMode); this.hint(this.input.arrowMode ? 'Ziehe von deinem Gebiet zum Ziel' : ''); },
      zin: () => this.r.zoomAt(1.6, this.r.W / 2, this.r.H / 2, true),
      zout: () => this.r.zoomAt(1 / 1.6, this.r.W / 2, this.r.H / 2, true),
      mini: () => { this.showMinimap = !this.showMinimap; this.layout(); },
    });
    this.minimapWrap.addEventListener('pointerdown', (e) => {
      const rc = this.minimap.getBoundingClientRect();
      const go = (ev: PointerEvent) => this.r.centerOn(((ev.clientX - rc.left) / rc.width) * this.s.map.w, ((ev.clientY - rc.top) / rc.height) * this.s.map.h);
      go(e);
      const mv = (ev: PointerEvent) => go(ev);
      const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
    });
  }

  centerHome() {
    const p = this.pl;
    const w = this.s.map.w;
    let c = p?.capital ?? -1;
    if (c < 0 && p && p.alive) { for (const l of this.s.land) if (this.s.owner[l] === p.id) { c = l; break; } }
    if (c >= 0) this.r.centerOn(c % w, (c / w) | 0, Math.max(this.r.tzoom, this.r.minZoom * 2.5));
    else this.r.fitAll();
  }

  hint(text: string) {
    this.hintEl.textContent = text;
    this.hintEl.classList.toggle('hidden', !text);
  }

  private openModeMenu(btn: HTMLElement) {
    this.closeCtx();
    const rc = btn.getBoundingClientRect();
    const m = el('div', 'ctx');
    m.innerHTML = `<div class="ctx-title">Kartenansicht</div>` + MAP_MODES.map((md) => `<button data-act="m" data-k="${md.key}">${this.r.mode === md.key ? icon('check', 18, 'acc') : icon('layers', 18, 'dim')}${md.name}</button>`).join('');
    m.style.top = `${rc.top}px`;
    if (this.app.settings.lefthanded) m.style.left = `${rc.right + 8}px`; else m.style.right = `${window.innerWidth - rc.left + 8}px`;
    onAct(m, { m: (e) => { this.r.setMode(e.dataset.k as MapMode); this.closeCtx(); this.hint(MAP_MODES.find((x) => x.key === e.dataset.k)!.name); setTimeout(() => { if (this.hintEl.textContent === MAP_MODES.find((x) => x.key === e.dataset.k)!.name) this.hint(''); }, 1600); } });
    this.el.appendChild(m);
    this.ctxEl = m;
    setTimeout(() => window.addEventListener('pointerdown', this.ctxAway, { once: true }), 0);
  }

  ctxAway = (e: PointerEvent) => { if (this.ctxEl && !this.ctxEl.contains(e.target as Node)) this.closeCtx(); else if (this.ctxEl) window.addEventListener('pointerdown', this.ctxAway, { once: true }); };
  closeCtx() { this.ctxEl?.remove(); this.ctxEl = null; }

  // ---------------- Karteninteraktion ----------------
  onTap(x: number, y: number) {
    this.closeCtx();
    const c = this.r.screenToCell(x, y);
    const s = this.s;
    if (c < 0 || s.owner[c] === -2) { this.select(-1); return; }
    const o = s.owner[c];
    const pl = s.player;
    if (this.placing) { this.place(c); return; }
    if (this.selFrom >= 0 && pl >= 0 && o !== pl && this.pl?.alive) {
      // Zweiter Schritt: Ziel angetippt
      const from = this.selFrom;
      this.selFrom = -1;
      this.select(c);
      this.openAttack(c, from);
      return;
    }
    this.select(c);
    if (pl >= 0 && o === pl && this.pl?.alive) { this.selFrom = c; this.hint('Tippe ein Ziel an, um anzugreifen'); }
    else { this.selFrom = -1; this.hint(''); }
    this.tutorial?.event('select', c);
  }

  select(c: number) {
    this.selCell = c;
    this.r.setSelection(c >= 0 ? this.s.owner[c] : -1, c);
    if (c < 0) { this.selFrom = -1; this.hint(this.input.arrowMode ? 'Ziehe von deinem Gebiet zum Ziel' : ''); }
    this.updateSelCard(true);
    this.layout();
  }

  updateSelCard(force = false) {
    const c = this.selCell;
    if (c < 0 || this.panel && window.innerWidth < 900) { this.selCard.classList.add('hidden'); return; }
    if (!force && this.selCard.contains(document.activeElement)) return;
    const s = this.s, pl = s.player;
    const o = s.owner[c];
    const w = s.map.w;
    const nat = o >= 0 ? s.nations[o] : null;
    const city = cityAt(s, c);
    const b = s.bAt[c] ? s.buildings[s.bAt[c] - 1] : null;
    const vis = !nat || pl < 0 || isVisible(s, pl, o);
    let relChip = '';
    if (nat && pl >= 0 && o !== pl) {
      const r = relOf(s, pl, o);
      relChip = r === Rel.WAR ? '<span class="chip war">Krieg</span>' : r === Rel.ALLIANCE ? '<span class="chip ally">Bündnis</span>' : r === Rel.NAP ? '<span class="chip nap">Nichtangriffspakt</span>' : r === Rel.CEASEFIRE ? '<span class="chip nap">Waffenstillstand</span>' : '<span class="chip">Frieden</span>';
    } else if (o === pl && pl >= 0) relChip = '<span class="chip acc">Dein Land</span>';
    const troops = nat ? (vis ? fmtTroops(unitCount(nat.units)) : '?') : '';
    const mine = o === pl && pl >= 0 && !!this.pl?.alive;
    const canAct = pl >= 0 && !!this.pl?.alive;
    const html = `
      <div class="head">${nat ? flagImg(nat.flag, 36, 24) : icon('flag', 24, 'dim')}
        <div class="grow"><div class="bold">${nat ? esc(nat.name) : 'Neutrales Gebiet'} ${relChip}</div>
        <div class="small muted">${city ? esc(city.name) + (nat && nat.capital === c ? ' (Hauptstadt) · ' : ' · ') : ''}${TERRAIN_NAMES[s.map.terrain[c]]}${b ? ' · ' + BUILDINGS[b.type].name + ' ' + b.level : ''}</div></div>
        <button class="btn icon-btn ghost" data-act="close">${icon('close', 18)}</button></div>
      <div class="stats">
        ${nat ? `<span>${icon('troops', 14)} <b>${troops}</b></span><span>${icon('map', 14)} <b>${fmt(nat.cells)}</b> Felder</span><span>${icon('chart', 14)} Macht <b>${vis ? fmt(nat.power) : '?'}</b></span>` : `<span>Widerstand <b>${s.neutralDef[c]}</b></span>`}
        <span>${icon('pop', 14)} <b>${fmtBig(s.pop[c] * 1000)}</b></span>
        ${o >= 0 ? `<span>Versorgung <b class="${s.supply[c] < 120 ? 'neg' : ''}">${Math.round((s.supply[c] / 255) * 100)} %</b></span>` : ''}
        ${s.resist[c] > 0 ? `<span>Widerstand <b class="neg">${Math.round(s.resist[c] / 2.55)} %</b></span>` : ''}
      </div>
      <div class="acts">
        ${mine ? `<button class="btn sm" data-act="buildhere">${icon('build', 16)}Bauen</button><button class="btn sm" data-act="ctx">${icon('menu', 16)}Mehr</button>` : ''}
        ${!mine && canAct ? `<button class="btn sm primary" data-act="attack">${icon('attack', 16)}Angreifen</button>` : ''}
        ${nat && o !== pl && canAct ? `<button class="btn sm" data-act="diplo">${icon('diplomacy', 16)}Diplomatie</button>` : ''}
        ${s.config.mode === 'sandbox' ? `<button class="btn sm" data-act="sandbox">${icon('sandbox', 16)}Sandbox</button>` : ''}
      </div>`;
    if (this.selCard.dataset.html === html) { this.selCard.classList.remove('hidden'); return; }
    this.selCard.dataset.html = html;
    this.selCard.innerHTML = html;
    this.selCard.classList.remove('hidden');
    if (!this.selCard.dataset.bound) {
      this.selCard.dataset.bound = '1';
      onAct(this.selCard, {
        close: () => this.select(-1),
        attack: () => this.openAttack(this.selCell, -1),
        diplo: () => { const o2 = this.s.owner[this.selCell]; if (o2 >= 0) this.openPanel('diplomacy', 0, o2); },
        buildhere: () => this.openBuildChooser(this.selCell),
        ctx: () => { const [sx, sy] = this.r.mapToScreen((this.selCell % w) + 0.5, ((this.selCell / w) | 0) + 0.5); this.onLongPress(sx, sy); },
        sandbox: () => this.openPanel('sandbox'),
      });
    }
  }

  onLongPress(x: number, y: number) {
    const c = this.r.screenToCell(x, y);
    const s = this.s;
    if (c < 0 || s.owner[c] === -2) return;
    if (this.placing?.kind === 'brush') return;
    this.select(c);
    this.closeCtx();
    audio.vibrate(10);
    const o = s.owner[c], pl = s.player;
    const mine = o === pl && pl >= 0 && !!this.pl?.alive;
    const nat = o >= 0 ? s.nations[o] : null;
    const m = el('div', 'ctx');
    const items: [string, string, string][] = [];
    if (mine) {
      items.push(['build', 'build', 'Hier bauen']);
      items.push(['capital', 'crown', 'Hauptstadt hierher verlegen']);
      items.push(['city', 'city', 'Stadt gründen']);
      items.push(['defendall', 'shield', 'Grenzen verstärken']);
    } else if (pl >= 0 && this.pl?.alive) {
      items.push(['attack', 'attack', 'Angreifen']);
      if (nat) items.push(['diplo', 'diplomacy', 'Diplomatie']);
      if (nat && relOf(s, pl, o) === Rel.WAR) items.push(['peace', 'handshake', 'Frieden verhandeln']);
    }
    items.push(['centerhere', 'center', 'Hier zentrieren']);
    m.innerHTML = `<div class="ctx-title">${nat ? esc(nat.name) : 'Neutrales Gebiet'} · ${TERRAIN_NAMES[s.map.terrain[c]]}</div>` + items.map(([k, ic, label]) => `<button data-act="${k}">${icon(ic, 18)}${label}</button>`).join('');
    const W = window.innerWidth, H = window.innerHeight;
    m.style.left = `${Math.min(W - 230, Math.max(8, x))}px`;
    m.style.top = `${Math.min(H - 60 - items.length * 46, Math.max(60, y))}px`;
    onAct(m, {
      build: () => { this.closeCtx(); this.openBuildChooser(c); },
      capital: async () => { this.closeCtx(); if (await confirmBox('Hauptstadt verlegen?', `Kosten: 120 Geld, −5 Stabilität. Neue Hauptstadt: ${cityAt(s, c)?.name ?? 'dieses Gebiet'}.`, 'Verlegen')) this.exec({ t: 'moveCapital', n: pl, cell: c }); },
      city: () => { this.closeCtx(); this.exec({ t: 'foundCity', n: pl, cell: c }); },
      defendall: () => {
        this.closeCtx();
        const enemies = s.nations.filter((n2) => n2.alive && n2.id !== pl && relOf(s, pl, n2.id) === Rel.WAR && s.border[pl * (s.nations.length + 1) + n2.id] > 0);
        if (!enemies.length) { toast('Keine Front mit Kriegsgegnern.', '', 'info'); return; }
        for (const en of enemies) this.exec({ t: 'defend', n: pl, target: en.id }, enemies.length > 1);
        if (enemies.length > 1) toast(`Verteidigung gegenüber ${enemies.length} Gegnern verstärkt.`, 'good', 'shield');
      },
      attack: () => { this.closeCtx(); this.openAttack(c, -1); },
      diplo: () => { this.closeCtx(); this.openPanel('diplomacy', 0, o); },
      peace: () => { this.closeCtx(); this.openPanel('diplomacy', 0, o); this.panelArg = { nation: o, peace: true }; this.refreshPanel(true); },
      centerhere: () => { this.closeCtx(); this.r.centerOn(c % s.map.w + 0.5, ((c / s.map.w) | 0) + 0.5); },
    });
    this.el.appendChild(m);
    this.ctxEl = m;
    setTimeout(() => window.addEventListener('pointerdown', this.ctxAway, { once: true }), 0);
  }

  arrowStart(x: number, y: number): boolean {
    const c = this.r.screenToCell(x, y);
    const s = this.s;
    if (this.placing?.kind === 'brush') { this.paint(c); return true; }
    if (c < 0 || s.player < 0 || !this.pl?.alive || s.owner[c] !== s.player) return false;
    this.arrowFrom = c;
    const [mx, my] = this.r.screenToMap(x, y);
    this.r.arrowPreview = { x0: x, y0: y, x1: x, y1: y };
    void mx; void my;
    return true;
  }
  arrowMove(x: number, y: number) {
    if (this.placing?.kind === 'brush') { this.paint(this.r.screenToCell(x, y)); return; }
    this.closeCtx();
    if (this.r.arrowPreview) { this.r.arrowPreview.x1 = x; this.r.arrowPreview.y1 = y; this.r.needsDraw = true; }
  }
  arrowEnd(x: number, y: number, cancelled: boolean) {
    if (this.placing?.kind === 'brush') { computeBorders(this.s); computeSupply(this.s); return; }
    this.r.arrowPreview = null;
    this.r.needsDraw = true;
    const from = this.arrowFrom;
    this.arrowFrom = -1;
    if (cancelled || from < 0) return;
    const c = this.r.screenToCell(x, y);
    if (c < 0 || this.s.owner[c] === -2 || this.s.owner[c] === this.s.player) return;
    this.closeCtx();
    this.select(c);
    this.openAttack(c, from);
  }

  /** Schließt per Escape das oberste Dialogfenster/Blatt (sofern schließbar); true, wenn eines offen ist */
  private closeTopOverlay(): boolean {
    const tops = document.querySelectorAll<HTMLElement>('.modal-back, .sheet-backdrop');
    if (!tops.length) return false;
    const top = tops[tops.length - 1];
    top.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    return true;
  }

  private onKey(e: KeyboardEvent) {
    if (e.key === ' ') { e.preventDefault(); if (this.realtime) this.setSpeed(0); else this.endRound(); }
    else if (e.key === '1' && this.realtime) this.setSpeed(1);
    else if (e.key === '2' && this.realtime) this.setSpeed(2);
    else if (e.key === '3' && this.realtime) this.setSpeed(5);
    else if (e.key === 'Escape' && this.closeTopOverlay()) { /* oberstes Dialogfenster geschlossen */ }
    else if (e.key === 'Escape') { if (this.placing) this.cancelPlacing(); else if (this.ctxEl) this.closeCtx(); else if (this.panel) this.closePanel(); else if (this.selCell >= 0) this.select(-1); else this.openGameMenu(); }
    else if (e.key === 'c') this.centerHome();
    else if (e.key === 'm') this.openPanel('military');
    else if (e.key === 'e') this.openPanel('economy');
    else if (e.key === 'r') this.openPanel('research');
  }

  // ---------------- Platzieren (Bauen / Hauptstadt / Pinsel) ----------------
  startPlacing(p: Placing, text: string) {
    this.placing = p;
    this.closePanel();
    this.hint(text + ' · Esc/Tippen außerhalb = Abbruch');
    if (!this.hintEl.dataset.bound) {
      this.hintEl.dataset.bound = '1';
      this.hintEl.style.pointerEvents = 'auto';
      this.hintEl.addEventListener('click', () => this.cancelPlacing());
    }
  }
  cancelPlacing() { this.placing = null; this.hint(''); }

  private place(c: number) {
    const p = this.placing!;
    const s = this.s;
    if (p.kind === 'brush') { this.paint(c); computeBorders(s); computeSupply(s); return; }
    if (s.owner[c] !== s.player) { this.cancelPlacing(); this.select(c); return; }
    if (p.kind === 'build') { const r = this.exec({ t: 'build', n: s.player, btype: p.btype, cell: c }); if (r.ok) { this.cancelPlacing(); this.tutorial?.event('build', c); } }
    else if (p.kind === 'capital') { const r = this.exec({ t: 'moveCapital', n: s.player, cell: c }); if (r.ok) this.cancelPlacing(); }
    else if (p.kind === 'city') { const r = this.exec({ t: 'foundCity', n: s.player, cell: c }); if (r.ok) this.cancelPlacing(); }
  }

  paint(c: number) {
    const p = this.placing;
    if (!p || p.kind !== 'brush' || c < 0) return;
    const s = this.s, w = s.map.w, h = s.map.h;
    const cx = c % w, cy = (c / w) | 0;
    const r = p.size - 1;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r + 0.5) continue;
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const cc = y * w + x;
      if (s.owner[cc] === -2) continue;
      if (p.nation >= 0 && !s.nations[p.nation].alive) { s.nations[p.nation].alive = true; s.nations[p.nation].eliminatedDay = -1; }
      setOwner(s, cc, p.nation);
      if (p.nation < 0) s.neutralDef[cc] = Math.max(s.neutralDef[cc], 30);
    }
  }

  openBuildChooser(cell: number) {
    const s = this.s, p = this.pl;
    if (!p) return;
    if (s.bAt[cell]) {
      const b = s.buildings[s.bAt[cell] - 1];
      this.openPanel('economy', 1);
      this.panelArg = { highlight: b.id };
      this.refreshPanel(true);
      return;
    }
    const body = el('div', 'list');
    body.innerHTML = BUILDINGS.map((b, i) => {
      const cost = Math.round(b.cost * (1 + ((p.mc as any).buildCost ?? 0)));
      const coastOk = !b.needsCoast || (s.map.flags[cell] & 2);
      return `<button class="choice" data-act="b" data-i="${i}" ${!coastOk ? 'disabled style="opacity:.45"' : ''}><div class="row">${icon(b.key, 22, 'acc')}<div class="grow"><b>${b.name}</b><span>${b.desc}${!coastOk ? ' – nur an der Küste' : ''}</span></div><span class="gold num">${fmt(cost)}</span></div></button>`;
    }).join('');
    const m = modal({ title: `Bauen · ${TERRAIN_NAMES[s.map.terrain[cell]]}`, body, actions: [{ label: 'Abbrechen', value: '' }] });
    this.modalOpen++;
    onAct(body, { b: (e) => { const r = this.exec({ t: 'build', n: s.player, btype: +e.dataset.i!, cell }); if (r.ok) { m.close(); this.tutorial?.event('build', cell); } } });
    m.then(() => { this.modalOpen--; });
  }

  // ---------------- Angriff ----------------
  openAttack(cell: number, from: number) {
    const s = this.s, pl = s.player, p = this.pl;
    if (!p || !p.alive) return;
    this.hint('');
    const an = analyzeAttack(s, pl, cell);
    if (!an.ok) { toast(esc(an.msg), 'war', 'warn'); audio.play('fail'); return; }
    const target = an.target;
    const tn = target >= 0 ? s.nations[target] : null;
    const w = s.map.w;
    let pct = 0.5;
    let atype: AttackType = 'focused';
    const back = el('div', 'sheet-backdrop');
    const sh = el('div', 'sheet');
    back.appendChild(sh);
    const close = () => { back.remove(); this.modalOpen--; };
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    this.modalOpen++;
    const render = () => {
      const units = p.units.map((v) => v * pct);
      const est = estimateAttack(s, pl, target, units, atype, cell);
      const ratings = ['Aussichtslos', 'Schwierig', 'Ausgeglichen', 'Gut', 'Sehr gut'];
      const rCol = ['neg', 'neg', 'gold', 'pos', 'pos'][est.rating];
      const vis = !tn || isVisible(s, pl, target);
      const defStr = tn ? (vis ? fmt(garrisonStrength(s, target)) : '?') : `Widerstand ${s.neutralDef[cell]}`;
      const ap = s.config.mode === 'turns' ? `<span class="chip">${AP_COST.attack} AP</span>` : '';
      sh.innerHTML = `
        <div class="row">${tn ? flagImg(tn.flag, 36, 24) : icon('flag', 24, 'dim')}<div class="grow"><h3>${tn ? 'Angriff auf ' + esc(tn.name) : 'Neutrales Gebiet erobern'}</h3>
          <div class="small muted">${an.naval ? `Seetransport (${an.dist} Felder über See)` : 'Landangriff'} · Verteidigung ${defStr} ${ap}</div></div>
          <button class="btn icon-btn ghost" data-act="x">${icon('close', 18)}</button></div>
        ${an.needsWar ? `<div class="card mt" style="border-color:rgba(239,68,68,.5)"><div class="row small">${icon('warn', 18, 'neg')}<span>Dies ist eine <b>Kriegserklärung</b> an ${esc(tn!.name)}${an.rel === Rel.NAP ? ' und bricht den Nichtangriffspakt (Ansehensverlust)' : ''}. Verbündete könnten beitreten.</span></div></div>` : ''}
        <h4>Truppenanteil · ${fmtTroops(unitCount(units))} von ${fmtTroops(unitCount(p.units))}</h4>
        <div class="pct-row">${[0.1, 0.25, 0.5, 0.75, 1].map((v) => `<button class="btn sm ${Math.abs(pct - v) < 0.001 ? 'sel' : ''}" data-act="pct" data-v="${v}">${Math.round(v * 100)} %</button>`).join('')}</div>
        <input type="range" min="1" max="100" value="${Math.round(pct * 100)}" id="pctr">
        <h4>Angriffsart</h4>
        <div class="atype">${ATTACK_TYPES.map((t) => `<div class="card click ${atype === t.key ? 'sel' : ''}" data-act="type" data-k="${t.key}"><div class="bold small">${t.name}</div><div class="tiny muted">${t.desc}</div></div>`).join('')}</div>
        <h4>Erfolgseinschätzung</h4>
        <div class="odds"><span class="bold ${rCol}" style="min-width:110px">${ratings[est.rating]}</span><div class="meter"><i style="left:calc(${(est.rating / 4) * 100}% - 2px)"></i></div></div>
        <div class="kv mt small"><span>Erwartete Eroberung</span><span>ca. ${fmt(est.cells)} Felder</span>${tn ? `<span>Geschätzte Verluste des Gegners</span><span>${vis ? fmtTroops(est.enemyLoss) : '?'}</span>` : ''}<span>Kampfkraft</span><span>${fmt(rawAttack(units), 1)}</span></div>
        <div class="tiny muted mt">Truppen werden beim Vorrücken verbraucht – sie entstehen nicht aus dem Nichts. Gelände, Versorgung, Moral und parallele Fronten beeinflussen das Tempo.</div>
        <div class="row mt sheet-actions"><button class="btn grow" data-act="x">Abbrechen</button><button class="btn primary grow" data-act="go">${icon('attack', 18)}${an.needsWar ? 'Krieg erklären & angreifen' : 'Angriff starten'}</button></div>`;
      const rr = sh.querySelector<HTMLInputElement>('#pctr')!;
      rr.addEventListener('input', () => { pct = +rr.value / 100; render(); });
    };
    onAct(sh, {
      x: close,
      pct: (e) => { pct = +e.dataset.v!; render(); },
      type: (e) => { atype = e.dataset.k as AttackType; render(); },
      go: () => {
        const r = this.exec({ t: 'attack', n: pl, cell, percent: pct, atype, tx: cell % w, ty: (cell / w) | 0 });
        if (r.ok) { close(); this.tutorial?.event('attack', cell); this.selFrom = -1; }
      },
    });
    render();
    this.el.appendChild(back);
    audio.play('open');
    void from;
  }

  // ---------------- Panels ----------------
  openPanel(k: PanelKey, tab = 0, arg: any = null) {
    this.closeCtx();
    if (this.panel !== k) { this.panelTab = tab; }
    else if (tab) this.panelTab = tab;
    this.panel = k;
    this.panelArg = arg !== null ? { nation: arg } : (this.panel === k ? this.panelArg : null);
    if (arg !== null) this.panelArg = { nation: arg };
    this.openedPanels.add(k);
    this.nav.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.p === k));
    this.panelEl.classList.add('open');
    this.refreshPanel(true, true);
    audio.play('open');
    this.updateSelCard();
    this.tutorial?.event('panel', k);
  }
  closePanel() {
    if (!this.panel) return;
    this.panel = null;
    this.panelArg = null;
    this.panelEl.classList.remove('open');
    this.nav.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('on'));
    audio.play('close');
    this.updateSelCard(true);
  }
  refreshPanel(force = false, scrollTop = false) {
    if (!this.panel) return;
    const active = document.activeElement as HTMLElement | null;
    if (!force && active && this.panelEl.contains(active) && (active.tagName === 'INPUT' || active.tagName === 'SELECT')) return;
    if (!force && (this.panelPress || this.panelEl.matches(':active'))) { this.panelDirty = true; return; }
    const body = this.panelEl.querySelector('.panel-body') as HTMLElement | null;
    const st = scrollTop ? 0 : body?.scrollTop ?? 0;
    // In einen losgelösten Knoten rendern und nur bei geändertem Inhalt austauschen:
    // stabile Knöpfe, kein Flackern, Scrollposition bleibt erhalten
    const tmp = document.createElement('div');
    renderPanel(this, tmp, this.panel);
    if (!force && tmp.innerHTML === this.panelEl.innerHTML) return;
    this.panelEl.replaceChildren(...Array.from(tmp.childNodes));
    const nb = this.panelEl.querySelector('.panel-body') as HTMLElement | null;
    if (nb) nb.scrollTop = st;
  }

  // ---------------- Rundenmodus-Leiste ----------------
  updateTurnBar() {
    const s = this.s;
    if (s.config.mode !== 'turns') { this.turnBar.classList.add('hidden'); return; }
    this.turnBar.classList.remove('hidden');
    const used = this.apUsed();
    const max = s.turn.apMax;
    const resolving = s.turn.phase === 'resolve';
    const waiting = this.net && !resolving && this.roundSent ? this.net.waitingFor().filter((x) => x.nation !== s.player).map((x) => esc(x.name)) : null;
    const html = resolving
      ? `<div class="row"><div class="spinner" style="width:18px;height:18px;border-width:2px"></div><span class="bold">Auswertung Runde ${s.turn.round} …</span></div>`
      : waiting
      ? `<div class="row"><div class="spinner" style="width:18px;height:18px;border-width:2px"></div><span class="small">${waiting.length ? `Warte auf ${waiting.join(', ')}` : 'Auswertung startet …'}</span>${s.config.turnTimer > 0 ? `<span class="small muted num">${Math.max(0, Math.ceil(this.planLeft))} s</span>` : ''}</div>`
      : `<div class="ap">${Array.from({ length: max }, (_, i) => `<i class="${i < used ? 'used' : ''}"></i>`).join('')}</div>
         <span class="small muted">${max - used} AP</span>
         ${s.config.turnTimer > 0 ? `<span class="small ${this.planLeft < 10 ? 'neg' : 'muted'} num">${Math.max(0, Math.ceil(this.planLeft))} s</span>` : ''}
         ${this.queued.length ? `<button class="btn sm" data-act="queue">${this.queued.length} geplant</button>` : ''}
         <button class="btn sm primary" data-act="end">Runde beenden${icon('next', 16)}</button>`;
    if (this.turnBar.dataset.html === html) return;
    this.turnBar.dataset.html = html;
    this.turnBar.innerHTML = html;
    if (!this.turnBar.dataset.bound) {
      this.turnBar.dataset.bound = '1';
      onAct(this.turnBar, { end: () => this.endRound(), queue: () => this.showQueue() });
    }
  }

  private showQueue() {
    const body = el('div', 'list');
    const render = () => {
      body.innerHTML = this.queued.length ? this.queued.map((c, i) => `<div class="queue-item"><span class="grow">${CMD_NAMES[c.t]}${this.cmdDetail(c)}</span><span class="chip">${AP_COST[c.t]} AP</span><button class="btn sm ghost" data-act="rm" data-i="${i}">${icon('close', 16)}</button></div>`).join('') : '<div class="muted">Keine Aktionen geplant.</div>';
    };
    render();
    onAct(body, { rm: (e) => { this.queued.splice(+e.dataset.i!, 1); render(); this.updateTurnBar(); } });
    this.modalOpen++;
    modal({ title: 'Geplante Aktionen', body, actions: [{ label: 'Schließen', value: '' }] }).then(() => this.modalOpen--);
  }

  cmdDetail(c: Command): string {
    const s = this.s;
    const nm = (n: number) => (n >= 0 ? esc(s.nations[n].name) : 'Neutral');
    switch (c.t) {
      case 'attack': return ` → ${nm(s.owner[c.cell])} (${Math.round(c.percent * 100)} %)`;
      case 'recruit': return `: ${c.count} × ${UNITS[c.unit].name}`;
      case 'build': return `: ${BUILDINGS[c.btype].name}`;
      case 'upgrade': { const b = s.buildings.find((x) => x.id === c.building); return b ? `: ${BUILDINGS[b.type].name} → ${b.level + 1}` : ''; }
      case 'diplo': return ` → ${nm(c.target)}: ${DIPLO_ACTIONS.find((d) => d.key === c.kind)?.name ?? c.kind}`;
      case 'peace': return ` → ${nm(c.target)}`;
      case 'defend': return ` gegen ${nm(c.target)}`;
      default: return '';
    }
  }

  showRoundReport(rep: NonNullable<GameState['turn']['report']>) {
    const body = `
      <div class="grid2">
        <div class="card center"><div class="tiny muted">Gewonnene Felder</div><div class="bold pos" style="font-size:1.4em">+${fmt(rep.gained)}</div></div>
        <div class="card center"><div class="tiny muted">Verlorene Felder</div><div class="bold neg" style="font-size:1.4em">−${fmt(rep.lost)}</div></div>
        <div class="card center"><div class="tiny muted">Eigene Verluste</div><div class="bold">${fmtTroops(rep.myLosses)}</div></div>
        <div class="card center"><div class="tiny muted">Feindliche Verluste</div><div class="bold">${fmtTroops(rep.enemyLosses)}</div></div>
      </div>
      <div class="kv mt"><span>Geldveränderung</span><span class="${rep.income >= 0 ? 'pos' : 'neg'}">${rep.income >= 0 ? '+' : ''}${fmt(rep.income)}</span></div>
      ${rep.wars.length ? `<h4>Kriege & Frieden</h4>${rep.wars.slice(-5).map((t) => `<div class="small">• ${esc(t)}</div>`).join('')}` : ''}
      ${rep.alliances.length ? `<h4>Bündnisse</h4>${rep.alliances.slice(-4).map((t) => `<div class="small">• ${esc(t)}</div>`).join('')}` : ''}
      ${rep.events.length ? `<h4>Ereignisse</h4>${rep.events.slice(-5).map((t) => `<div class="small">• ${esc(t)}</div>`).join('')}` : ''}`;
    this.modalOpen++;
    modal({ title: `Runde ${rep.round} – Zusammenfassung`, body, actions: [{ label: 'Weiter', cls: 'primary', value: 'ok' }] }).then(() => { this.modalOpen--; this.planLeft = this.s.config.turnTimer; });
  }

  // ---------------- Ereignisse & Angebote ----------------
  private showEvent(ev: PendingEvent) {
    this.shownEvents.add(ev.id);
    const body = el('div');
    body.innerHTML = `<p class="muted">${esc(ev.text)}</p>` + ev.choices.map((c, i) => `<button class="choice" data-act="c" data-i="${i}"><b>${esc(c.label)}</b><span>${esc(c.desc)}</span></button>`).join('');
    this.modalOpen++;
    audio.play('alert');
    const m = modal({ title: esc(ev.title), body, dismissable: false });
    onAct(body, { c: (e) => {
      const cmd: Command = { t: 'event', n: this.s.player, event: ev.id, choice: +e.dataset.i! };
      if (this.net) this.exec(cmd);
      else { const r = execCommand(this.s, cmd); if (r.msg) toast(esc(r.msg), r.ok ? 'good' : '', 'info'); }
      m.close();
    } });
    m.then(() => { this.modalOpen--; });
  }

  offerText(of: DiploOffer): string {
    const s = this.s;
    const from = s.nations[of.from]?.name ?? '?';
    if (of.kind.startsWith('peaceTerms:')) {
      const k = of.kind.split(':')[1];
      const t: Record<string, string> = { white: 'einen Frieden ohne Bedingungen', demandMoney: `Frieden gegen ${of.amount} Geld von dir`, demandLand: `Frieden gegen ${of.amount} deiner Grenzgebiete`, offerMoney: `Frieden und zahlt dir ${of.amount} Geld`, offerLand: `Frieden und tritt dir ${of.amount} Gebiete ab` };
      return `${esc(from)} bietet ${t[k] ?? 'Frieden'} an.`;
    }
    const names: Record<string, string> = {
      alliance: 'ein Bündnis', nap: 'einen Nichtangriffspakt', trade: 'ein Handelsabkommen', peace: 'Frieden', ceasefire: 'einen Waffenstillstand',
      support: 'Unterstützung im Krieg', enemy: 'ein Bündnis gegen einen gemeinsamen Gegner', gift: `ein Geschenk (${of.amount} Geld)`, buy: `den Kauf von Gebieten (${of.amount} Geld)`, cede: `${of.amount} Gebiete`, surrender: 'seine Kapitulation',
    };
    const verb = of.kind === 'support' ? 'bittet um' : 'bietet dir';
    return `${esc(from)} ${verb} ${names[of.kind] ?? of.kind}${of.kind === 'support' ? '' : ' an'}.`;
  }

  private notifyOffer(of: DiploOffer) {
    this.shownOffers.add(of.id);
    if (!this.app.settings.notifications) return;
    toast(`${this.offerText(of)} <u>Diplomatie öffnen</u>`, 'gold', 'handshake', 5000);
    const t = this.app.toastRoot.lastElementChild as HTMLElement | null;
    t?.addEventListener('click', () => this.openPanel('diplomacy', 1));
    audio.play('alert');
  }

  // ---------------- Spielende ----------------
  recordResult(result: 'win' | 'loss' | 'quit') {
    const s = this.s, p = this.pl, prof = this.app.profile;
    if (s.stats.recorded) return { xp: 0, parts: [] as [string, number][], levelBefore: levelOf(prof.xp), newAch: [] as ReturnType<typeof checkAchievements> };
    s.stats.recorded = 1;
    const levelBefore = levelOf(prof.xp);
    prof.playSec += Math.round(s.playTimeSec);
    if (!p || s.config.mode === 'tutorial') {
      if (s.config.mode === 'tutorial' && result === 'win') { this.app.settings.tutorialDone = true; this.app.applySettings(); }
      this.app.saveProfile();
      return { xp: 0, parts: [], levelBefore, newAch: [] };
    }
    const won = result === 'win';
    prof.games++;
    if (won) { prof.wins++; prof.winsByMode[s.config.mode] = (prof.winsByMode[s.config.mode] ?? 0) + 1; }
    if (result === 'loss') prof.losses++;
    prof.cellsConquered += Math.max(0, p.peakCells - p.startCells);
    prof.maxCells = Math.max(prof.maxCells, p.peakCells);
    prof.capitalsTaken += s.stats.capitalsTaken;
    prof.techs += s.stats.techsResearched;
    prof.buildings += s.stats.buildingsBuilt;
    prof.units += s.stats.unitsRecruited;
    prof.alliances += s.stats.alliancesMade;
    prof.wars += s.stats.warsDeclared;
    prof.nationsEliminated += s.nations.filter((n) => !n.alive && n.killedBy === s.player).length;
    if (s.config.mode === 'blitz') prof.bestBlitz = Math.max(prof.bestBlitz, score(s, p));
    if (s.config.mode === 'survival') prof.bestWave = Math.max(prof.bestWave, s.survivalWave - (p.alive ? 0 : 1));
    if (s.config.dailyId) prof.dailies[s.config.dailyId] = Math.max(prof.dailies[s.config.dailyId] ?? 0, score(s, p));
    if (won && s.config.challengeId && !prof.challenges[s.config.challengeId]) {
      prof.challenges[s.config.challengeId] = Date.now();
      prof.xp += CHALLENGES.find((c) => c.id === s.config.challengeId)?.xp ?? 0;
    }
    const xp = result === 'quit' ? { total: 0, parts: [] as [string, number][] } : gameXp(s, won);
    prof.xp += xp.total;
    prof.history.unshift({ at: Date.now(), mode: s.config.mode, map: s.map.name, nation: p.name, result, days: s.day, cells: p.peakCells, xp: xp.total });
    prof.history = prof.history.slice(0, 50);
    const newAch = checkAchievements({ s, p: prof, ended: true, won });
    this.app.saveProfile();
    return { xp: xp.total, parts: xp.parts, levelBefore, newAch };
  }

  checkAch(ended: boolean) {
    if (!this.pl || this.s.config.mode === 'tutorial') return;
    const got = checkAchievements({ s: this.s, p: this.app.profile, ended, won: this.s.playerWon });
    for (const a of got) { toast(`Erfolg freigeschaltet: <b>${esc(a.name)}</b>${a.xp ? ` (+${a.xp} XP)` : ''}`, 'gold', 'trophy', 4500); audio.play('success'); }
    if (got.length) this.app.saveProfile();
  }

  showEnd(defeat = false) {
    const s = this.s, p = this.pl;
    const won = !defeat && s.playerWon;
    const lost = defeat || s.playerLost;
    const res = this.recordResult(won ? 'win' : lost ? 'loss' : 'quit');
    if (s.config.mode === 'tutorial') { this.tutorial?.finish(); return; }
    audio.play(won ? 'victory' : lost ? 'defeat' : 'round');
    audio.vibrate(won ? [40, 60, 40, 60, 80] : [100]);
    const prof = this.app.profile;
    const lp = levelProgress(prof.xp);
    const ranking = s.nations.filter((n) => n.wave === undefined && (n.alive || n.peakCells > 0)).map((n) => ({ n, sc: score(s, n) })).sort((a, b) => b.sc - a.sc).slice(0, 8);
    const winner = s.winner >= 0 ? s.nations[s.winner] : null;
    const body = el('div');
    body.innerHTML = `
      <div class="end-hero"><div class="big ${won ? 'win' : 'loss'}">${won ? 'SIEG' : defeat ? 'BESIEGT' : 'NIEDERLAGE'}</div>
        <div class="muted mt">${won ? esc(s.winKind) : defeat ? `${esc(p?.name ?? '')} wurde ausgelöscht.` : winner ? `${esc(winner.name)} gewinnt: ${esc(s.winKind)}` : ''}</div></div>
      <div class="grid3 mt">
        <div class="card center"><div class="tiny muted">Spieltage</div><div class="bold">${fmt(s.day)}</div></div>
        <div class="card center"><div class="tiny muted">Größtes Reich</div><div class="bold">${fmt(p?.peakCells ?? 0)}</div></div>
        <div class="card center"><div class="tiny muted">Punkte</div><div class="bold">${p ? fmt(score(s, p)) : '–'}</div></div>
        <div class="card center"><div class="tiny muted">Städte erobert</div><div class="bold">${fmt(s.stats.citiesTaken)}</div></div>
        <div class="card center"><div class="tiny muted">Hauptstädte</div><div class="bold">${fmt(s.stats.capitalsTaken)}</div></div>
        <div class="card center"><div class="tiny muted">Technologien</div><div class="bold">${fmt(s.stats.techsResearched)}</div></div>
      </div>
      ${res.xp ? `<h4>Erfahrung +${res.xp} XP</h4><div class="small muted">${res.parts.map(([k, v]) => `${k} +${v}`).join(' · ')}</div>
        <div class="row mt"><div class="lvl">${lp.level}</div><div class="grow"><div class="bold">${titleOf(lp.level)}${lp.level > res.levelBefore ? ' <span class="chip ally">Aufgestiegen!</span>' : ''}</div><div class="xpbar mt"><i style="width:${Math.round((lp.cur / lp.need) * 100)}%"></i></div></div></div>` : ''}
      ${res.newAch.length ? `<h4>Neue Erfolge</h4>${res.newAch.map((a) => `<div class="row small">${icon('trophy', 16, 'gold')}<b>${esc(a.name)}</b><span class="muted">+${a.xp} XP</span></div>`).join('')}` : ''}
      <h4>Rangliste</h4>
      <table class="table"><tr><th>#</th><th>Nation</th><th>Felder</th><th>Punkte</th></tr>${ranking.map((r, i) => `<tr class="${r.n.id === s.player ? 'me' : ''}"><td>${i + 1}</td><td>${esc(r.n.name)}${r.n.alive ? '' : ' †'}</td><td>${fmt(r.n.cells)}</td><td>${fmt(r.sc)}</td></tr>`).join('')}</table>`;
    const actions = [
      { label: 'Hauptmenü', value: 'menu' },
      { label: 'Zeitraffer', value: 'tl' },
      ...(won || !defeat ? [{ label: won ? 'Weiterspielen' : 'Weiter beobachten', value: 'cont' }] : [{ label: 'Beobachten', value: 'watch' }]),
      ...(this.net ? [] : [{ label: 'Nochmal spielen', cls: 'primary', value: 'again' }]),
    ];
    this.modalOpen++;
    modal({ title: won ? 'Glückwunsch!' : 'Partie beendet', body, actions, wide: true, dismissable: false }).then((v) => {
      this.modalOpen--;
      if (v === 'menu') { this.autosave(); this.net?.leave(); this.app.showMenu(); }
      else if (v === 'tl') { s.continueAfterEnd = true; this.openTimelapse(); }
      else if (v === 'cont' || v === 'watch') { s.continueAfterEnd = true; s.winner = s.winner >= 0 ? s.winner : -1; if (v === 'cont') toast('Endlosmodus: Spiele so lange weiter, wie du möchtest.', '', 'play'); }
      else if (v === 'again') this.playAgain();
    });
  }

  async playAgain() {
    const cfg = { ...this.s.config, seed: this.s.config.dailyId ? this.s.config.seed : Math.floor(Math.random() * 1e9) };
    toast('Neue Partie wird vorbereitet …', '', 'play');
    setTimeout(() => this.app.startGame(cfg, this.pristine), 50);
  }

  // ---------------- Zeitraffer ----------------
  openTimelapse() {
    this.closePanel();
    this.select(-1);
    const tl = this.s.timelapse;
    const player = new TimelapsePlayer(tl);
    const bar = el('div', 'tl-bar');
    const navH = this.nav.getBoundingClientRect().height;
    bar.style.bottom = `${navH + 10}px`;
    this.el.appendChild(bar);
    this.timelapse = { player, frame: -1, playing: true, bar, acc: 0 };
    this.r.ownerOverride = player.owner;
    this.r.overlayDirtyAll = true;
    this.r.labelTime = 0;
    const render = () => {
      const t = this.timelapse!;
      const max = Math.max(0, tl.frames.length - 1);
      const day = t.frame >= 0 && tl.frames[t.frame] ? tl.frames[t.frame].day : 0;
      bar.innerHTML = `<button class="btn icon-btn" data-act="pp">${icon(t.playing ? 'pause' : 'play', 18)}</button>
        <input type="range" min="-1" max="${max}" value="${t.frame}" class="grow" id="tlr">
        <span class="small muted num" style="min-width:96px">${dayToDate(day)}</span>
        <button class="btn icon-btn" data-act="x">${icon('close', 18)}</button>`;
      const rr = bar.querySelector<HTMLInputElement>('#tlr')!;
      rr.addEventListener('input', () => { t.playing = false; this.seekTimelapse(+rr.value); render(); });
    };
    onAct(bar, { pp: () => { const t = this.timelapse!; t.playing = !t.playing; if (t.playing && t.frame >= tl.frames.length - 1) this.seekTimelapse(-1); render(); }, x: () => this.closeTimelapse() });
    (this.timelapse as any).render = render;
    render();
  }
  seekTimelapse(k: number) {
    const t = this.timelapse!;
    t.player.seek(k);
    if (k < 0) { t.player.owner.set(this.s.timelapse.initial); t.player.frame = -1; }
    t.frame = k;
    this.r.overlayDirtyAll = true;
    this.r.labelTime = 0;
  }
  private timelapseStep(dt: number) {
    const t = this.timelapse!;
    if (!t.playing) return;
    t.acc += dt;
    if (t.acc < 120) return;
    t.acc = 0;
    if (t.frame >= this.s.timelapse.frames.length - 1) { t.playing = false; (t as any).render(); return; }
    this.seekTimelapse(t.frame + 1);
    (t as any).render();
  }
  closeTimelapse() {
    this.timelapse?.bar.remove();
    this.timelapse = null;
    this.r.ownerOverride = null;
    this.r.overlayDirtyAll = true;
    this.r.labelTime = 0;
  }

  // ---------------- Spielmenü ----------------
  openGameMenu() {
    const body = el('div', 'col');
    const sandbox = this.s.config.mode === 'sandbox';
    body.innerHTML = `
      <button class="menu-item" data-act="resume">${icon('play')}Fortsetzen</button>
      ${this.net ? '' : `<button class="menu-item" data-act="save">${icon('save')}Speichern</button>`}
      ${sandbox ? `<button class="menu-item" data-act="scenario">${icon('sandbox')}Als Szenario speichern</button>` : ''}
      ${this.net ? '' : `<button class="menu-item" data-act="load">${icon('load')}Laden</button>`}
      <button class="menu-item" data-act="tl">${icon('timelapse')}Zeitraffer</button>
      <button class="menu-item" data-act="settings">${icon('settings')}Einstellungen</button>
      ${this.pl?.alive && this.pl.isPlayer && this.s.winner < 0 ? `<button class="menu-item" data-act="surrender">${icon('flag')}Partie aufgeben</button>` : ''}
      <button class="menu-item" data-act="menu">${icon('back')}${this.net ? 'Partie verlassen' : 'Hauptmenü'}</button>
      ${this.net ? `<div class="tiny muted center">Online-Raum ${esc(this.net.code)}</div>` : ''}
      <div class="tiny muted center">Seed ${this.s.config.seed} · ${esc(this.s.map.name)} · ${fmt(this.s.map.landCells)} Landfelder</div>`;
    this.modalOpen++;
    const m = modal({ title: 'Pause', body });
    onAct(body, {
      resume: () => m.close(),
      save: async () => { m.close(); await saveSlotModal(this.app, () => ({ s: this.s, pristine: this.pristine })); },
      scenario: async () => { m.close(); await saveSlotModal(this.app, () => ({ s: this.s, pristine: this.pristine }), 'scenario'); },
      load: async () => { m.close(); await this.openLoad(); },
      tl: () => { m.close(); this.openTimelapse(); },
      settings: () => { m.close(); this.modalOpen++; modal({ title: 'Einstellungen', body: settingsForm(this.app), actions: [{ label: 'Schließen', value: '' }], wide: true }).then(() => this.modalOpen--); },
      surrender: async () => {
        m.close();
        if (await confirmBox('Partie aufgeben?', 'Die Partie wird als Niederlage gewertet.', 'Aufgeben', true)) {
          const p = this.pl!;
          this.recordResult('loss');
          this.defeatShown = true;
          toast('Du hast aufgegeben. Die KI übernimmt deine Nation.', '', 'flag');
          if (this.net) { this.net.control({ surrender: true }); return; }
          p.isPlayer = false;
          this.app.showMenu();
        }
      },
      menu: async () => {
        m.close();
        if (this.net) {
          const txt = this.net.isHost ? 'Du bist Host: Die Partie endet damit für alle Mitspieler.' : 'Deine Nation übernimmt die KI. Mit demselben Raumcode kannst du später wieder beitreten.';
          if (!(await confirmBox('Partie verlassen?', txt, 'Verlassen', true))) return;
          this.net.leave();
          this.app.showMenu();
          return;
        }
        await this.autosave();
        if (this.s.winner < 0 && this.pl?.alive && this.s.day > 5) { this.app.profile.playSec += Math.round(this.s.playTimeSec); this.app.saveProfile(); }
        this.app.showMenu();
      },
    });
    m.then(() => { this.modalOpen--; });
  }

  async openLoad() {
    const saves = await listSaves();
    const body = el('div', 'list');
    body.innerHTML = saves.length ? saves.map((sv) => `<button class="choice" data-act="l" data-id="${sv.id}"><b>${esc(sv.name)}</b><span>${esc(sv.meta.nation)} · ${esc(sv.meta.map)} · Tag ${sv.meta.day} · ${new Date(sv.savedAt).toLocaleString('de-DE')}</span></button>`).join('') : '<div class="muted">Keine Spielstände vorhanden.</div>';
    this.modalOpen++;
    const m = modal({ title: 'Spielstand laden', body, actions: [{ label: 'Abbrechen', value: '' }] });
    onAct(body, { l: (e) => { const sv = saves.find((x) => x.id === e.dataset.id); m.close(); if (sv) this.app.loadSlot(sv); } });
    m.then(() => { this.modalOpen--; });
  }
}

void TICKS_PER_DAY; void opinion;
