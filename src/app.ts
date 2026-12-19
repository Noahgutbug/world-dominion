import type { MapData, MapSpec } from './mapgen/types';
import type { NetSession } from './net/session';
import type { GameConfig } from './core/types';
import { createGame } from './core/create';
import { deserialize, migrate, serialize, type SaveFile } from './core/serialize';
import { loadSettings, saveSettings, type Settings } from './storage/settings';
import { loadProfile, saveProfile, type Profile } from './storage/profile';
import { putSave, requestPersist, type SaveSlot } from './storage/db';
import { audio } from './audio';
import { GameView } from './ui/game';
import { MainMenu } from './ui/menu';
import { el, setModalHost, setToastRoot, toast } from './ui/dom';
import MapWorker from './mapgen/worker?worker';

export function specKey(s: MapSpec) { return JSON.stringify([s.type, s.seed, s.quality, s.gen ?? null]); }

/** Tiefe Kopie aller veränderlichen Kartenteile (createGame/Spiel verändert Städte, Flags, Bevölkerung) */
export function cloneMap(m: MapData): MapData {
  return {
    ...m,
    flags: Uint8Array.from(m.flags),
    basePop: Float32Array.from(m.basePop),
    baseEcon: Float32Array.from(m.baseEcon),
    cities: m.cities.map((c) => ({ ...c })),
  };
}

class MapService {
  worker: Worker | null = null;
  nextId = 1;
  pending = new Map<number, { res: (m: MapData) => void; rej: (e: Error) => void }>();
  cache: { key: string; map: MapData }[] = [];

  private ensure() {
    if (this.worker) return this.worker;
    this.worker = new MapWorker();
    this.worker.onmessage = (e: MessageEvent<{ id: number; map?: MapData; error?: string }>) => {
      const p = this.pending.get(e.data.id);
      if (!p) return;
      this.pending.delete(e.data.id);
      if (e.data.map) p.res(e.data.map); else p.rej(new Error(e.data.error ?? 'Kartenfehler'));
    };
    this.worker.onerror = (e) => {
      for (const p of this.pending.values()) p.rej(new Error(e.message || 'Worker-Fehler'));
      this.pending.clear();
      this.worker = null;
    };
    return this.worker;
  }

  /** Erzeugt eine Karte (deterministisch). Die zurückgegebene Karte ist die unveränderte Vorlage (pristine). */
  generate(spec: MapSpec): Promise<MapData> {
    const key = specKey(spec);
    const hit = this.cache.find((c) => c.key === key);
    if (hit) return Promise.resolve(hit.map);
    const id = this.nextId++;
    const topoUrl = new URL('data/countries-50m.json', document.baseURI).href;
    return new Promise<MapData>((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ensure().postMessage({ id, spec, topoUrl });
    }).then((map) => {
      this.cache.push({ key, map });
      if (this.cache.length > 3) this.cache.shift();
      return map;
    });
  }
}

export class App {
  root: HTMLElement;
  settings: Settings;
  profile: Profile;
  maps = new MapService();
  game: GameView | null = null;
  /** Laufende Online-Sitzung (Lobby oder Partie) */
  net: NetSession | null = null;
  menu: MainMenu | null = null;
  toastRoot: HTMLElement;
  modalRoot: HTMLElement;

  constructor(root: HTMLElement) {
    this.root = root;
    this.settings = loadSettings();
    this.profile = loadProfile();
    this.toastRoot = el('div', 'toasts');
    this.toastRoot.style.top = 'calc(60px + var(--sat))';
    this.modalRoot = el('div');
    setToastRoot(this.toastRoot);
    setModalHost(this.root);
    this.applySettings();
    requestPersist();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { this.game?.onHidden(); audio.suspend(); } else { audio.resume(); this.game?.onVisible(); }
    });
    window.addEventListener('pagehide', () => this.game?.autosave());
    const unlock = () => { audio.ensure(); if (this.settings.music > 0) audio.startMusic(); window.removeEventListener('pointerdown', unlock); };
    window.addEventListener('pointerdown', unlock);
  }

  applySettings() {
    const s = this.settings;
    document.documentElement.style.setProperty('--fs', String(s.fontScale));
    document.body.classList.toggle('cb', s.colorblind);
    document.body.classList.toggle('lefty', s.lefthanded);
    audio.setVolumes(s.sfx, s.music);
    audio.vibration = s.vibration;
    saveSettings(s);
    this.game?.applySettings();
  }

  saveProfile() { saveProfile(this.profile); }

  private mountOverlays() {
    this.root.appendChild(this.toastRoot);
  }

  showMenu(page?: string) {
    if (this.net) { this.net.leave(); this.net = null; }
    this.game?.destroy();
    this.game = null;
    this.menu?.destroy();
    this.root.innerHTML = '';
    this.menu = new MainMenu(this);
    this.root.appendChild(this.menu.el);
    this.mountOverlays();
    this.menu.start(page);
  }

  async startGame(cfg: GameConfig, pristine?: MapData) {
    const map = pristine ?? await this.maps.generate(cfg.map);
    const s = createGame(cfg, cloneMap(map));
    this.openGame(s, map, true);
  }

  openGame(s: ReturnType<typeof createGame>, pristine: MapData, fresh: boolean, net: NetSession | null = null) {
    this.menu?.destroy();
    this.menu = null;
    this.game?.destroy();
    this.root.innerHTML = '';
    this.game = new GameView(this, s, pristine, net);
    this.root.appendChild(this.game.el);
    this.mountOverlays();
    this.game.start(fresh);
  }

  async loadFile(file: SaveFile) {
    const f = migrate(structuredClone(file));
    const pristine = await this.maps.generate(f.config.map);
    const s = deserialize(f, cloneMap(pristine));
    this.openGame(s, pristine, false);
  }

  async loadSlot(slot: SaveSlot) {
    try { await this.loadFile(slot.file); }
    catch (e) { console.error(e); toast('Spielstand konnte nicht geladen werden.', 'war', 'warn'); this.showMenu(); }
  }

  async writeSave(id: string, name: string, kind: SaveSlot['kind'], s: NonNullable<App['game']>['s'], pristine: MapData) {
    const file = serialize(s, pristine);
    await putSave({ id, name, kind, savedAt: file.savedAt, meta: file.meta, file });
    try { localStorage.setItem('wd-last', id); } catch { /* voll */ }
  }
}
