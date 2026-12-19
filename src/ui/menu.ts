import type { App } from '../app';
import type { MapData, MapSpec, MapType, GenParams } from '../mapgen/types';
import { MAP_NAMES } from '../mapgen/types';
import type { GameConfig, GameMode, VictoryKind, CustomNation, FlagDesign } from '../core/types';
import { DIFFICULTIES, GOVERNMENTS, FOCUSES } from '../core/defs';
import { VICTORY_NAMES } from '../core/victory';
import { autoFlag } from '../core/create';
import { hashString } from '../core/rng';
import { icon } from './icons';
import { el, esc, onAct, modal, confirmBox, promptBox, toast, flagImg, drawFlag, stars, FLAG_PATTERNS, FLAG_EMBLEMS } from './dom';
import { listSaves, deleteSave, renameSave, getSave, putSave, type SaveSlot } from '../storage/db';
import { ACHIEVEMENTS, CHALLENGES, dailySpec, levelProgress, titleOf, todayKey, MAX_LEVEL } from '../storage/profile';
import { MAP_STYLES, BORDER_STYLES, CAPITAL_ICONS, PLAYER_COLORS } from '../render/palette';
import { audio } from '../audio';
import type { SaveFile } from '../core/serialize';
import { openOnline, openLobby } from './online';

export const MODES: { key: GameMode; name: string; desc: string; icon: string }[] = [
  { key: 'conquest', name: 'Welteroberung', desc: 'Echtzeit mit Pause und 1×/2×/5×. Erobere die Welt mit Armee, Wirtschaft und Diplomatie.', icon: 'globe' },
  { key: 'turns', name: 'Taktischer Rundenmodus', desc: '5 Aktionspunkte pro Runde, gleichzeitige Auswertung, Rundenzusammenfassung.', icon: 'clock' },
  { key: 'blitz', name: 'Blitzkrieg', desc: 'Kurze Partie (5–10 Minuten), schnelles Tempo, Punktwertung.', icon: 'bolt' },
  { key: 'royale', name: 'Battle Royale', desc: 'Alle starten klein in neutralem Land. Nur eine Nation bleibt übrig.', icon: 'skull' },
  { key: 'village', name: 'Vom Dorf zum Imperium', desc: 'Beginne mit einer Siedlung, gründe Städte und baue ein Reich auf.', icon: 'city' },
  { key: 'survival', name: 'Überleben', desc: 'Alle 5 Minuten (bzw. 5 Runden) greift eine immer stärkere Welle an.', icon: 'wave' },
  { key: 'sandbox', name: 'Sandbox', desc: 'Grenzen malen, Ressourcen und Armeen setzen, Bündnisse festlegen, KI gegen KI, Szenarien speichern.', icon: 'sandbox' },
];

/** Online spielbare Modi (die übrigen hängen vom lokalen Spieler ab) */
export const ONLINE_MODES: GameMode[] = ['conquest', 'turns', 'blitz'];

export const MAPS: { key: MapType; desc: string }[] = [
  { key: 'world', desc: 'Alle Staaten der Erde (Natural Earth)' },
  { key: 'europe', desc: 'Europa und Randgebiete' },
  { key: 'namerica', desc: 'Nord- und Mittelamerika' },
  { key: 'samerica', desc: 'Südamerika' },
  { key: 'africa', desc: 'Afrika' },
  { key: 'asia', desc: 'Asien' },
  { key: 'med', desc: 'Mittelmeerraum' },
  { key: 'fantasy', desc: 'Zufällige Kontinente und Nationen' },
  { key: 'islands', desc: 'Viele Inseln, Seetransporte entscheiden' },
  { key: 'custom', desc: 'Kartengenerator mit eigenen Parametern' },
];

const ALL_VICTORY: VictoryKind[] = ['domination', 'total', 'capitals', 'economic', 'science', 'alliance', 'score', 'last', 'endless', 'waves'];

function defaultQuality(): MapSpec['quality'] {
  const small = Math.min(screen.width, screen.height) < 600;
  const mem = (navigator as any).deviceMemory as number | undefined;
  if (mem && mem <= 2) return 'low';
  return small ? 'medium' : 'high';
}

/** Einfache politische Vorschau einer Karte (eine Zelle = ein Pixel, weich skaliert) */
export function mapPreview(map: MapData, highlight = -1, startCell = -1, owner?: Int16Array): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = map.w; c.height = map.h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(map.w, map.h);
  const d = img.data;
  const own = owner ?? map.initOwner;
  for (let i = 0; i < own.length; i++) {
    const o = own[i];
    const k = i * 4;
    if (o === -2) { d[k] = 11; d[k + 1] = 25; d[k + 2] = 43; d[k + 3] = 255; continue; }
    let r = 70, g = 78, b = 90;
    if (o >= 0 && map.countries[o]) {
      const col = map.countries[o].color;
      const f = highlight < 0 ? 0.72 : o === highlight ? 1.05 : 0.38;
      r = col[0] * f; g = col[1] * f; b = col[2] * f;
      if (o === highlight) { r = r * 0.6 + 56 * 0.4 + 40; g = g * 0.6 + 189 * 0.4 + 30; b = b * 0.6 + 248 * 0.4 + 30; }
    }
    d[k] = r; d[k + 1] = g; d[k + 2] = b; d[k + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  if (startCell >= 0) {
    ctx.fillStyle = '#FACC15';
    const x = startCell % map.w, y = (startCell / map.w) | 0;
    const r = Math.max(2, map.w / 120);
    ctx.beginPath(); ctx.arc(x + 0.5, y + 0.5, r, 0, Math.PI * 2); ctx.fill();
  }
  return c;
}

function countryDifficulty(map: MapData, idx: number): number {
  const power = (i: number) => map.countries[i].gdp + map.countries[i].mil * 3 + map.countries[i].cells * 0.5;
  const ranks = map.countries.map((_, i) => i).sort((a, b) => power(b) - power(a));
  const r = ranks.indexOf(idx) / Math.max(1, ranks.length - 1);
  return r < 0.06 ? 1 : r < 0.2 ? 2 : r < 0.45 ? 3 : r < 0.75 ? 4 : 5;
}

function fmtNum(v: number, d = 0) { return v.toLocaleString('de-DE', { maximumFractionDigits: d }); }

export class MainMenu {
  app: App;
  el: HTMLElement;
  bg: HTMLCanvasElement;
  bgMap: HTMLCanvasElement | null = null;
  raf = 0;
  t0 = performance.now();
  page: HTMLElement | null = null;
  destroyed = false;

  constructor(app: App) {
    this.app = app;
    this.el = el('div', 'screen');
    const bgWrap = el('div', 'menu-bg');
    this.bg = el('canvas');
    bgWrap.appendChild(this.bg);
    this.el.appendChild(bgWrap);
    this.el.appendChild(el('div', 'menu-shade'));
  }

  async start(page?: string) {
    this.renderMain();
    this.loopBg();
    // Hintergrund: echte Weltkarte, langsam schwenkend
    this.app.maps.generate({ type: 'world', seed: 1, quality: 'low' }).then((m) => {
      if (this.destroyed) return;
      this.bgMap = mapPreview(m);
      document.getElementById('splash')?.classList.add('hide');
    }).catch(() => document.getElementById('splash')?.classList.add('hide'));
    setTimeout(() => document.getElementById('splash')?.classList.add('hide'), 1200);
    if (page === 'new') this.openNewGame();
  }

  destroy() { this.destroyed = true; cancelAnimationFrame(this.raf); }

  private loopBg() {
    const draw = () => {
      if (this.destroyed) return;
      const c = this.bg;
      const r = c.getBoundingClientRect();
      const dpr = Math.min(1.5, devicePixelRatio || 1);
      if (c.width !== Math.round(r.width * dpr)) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#0B192B';
      ctx.fillRect(0, 0, c.width, c.height);
      if (this.bgMap && !this.page) {
        const t = (performance.now() - this.t0) / 1000;
        const scale = Math.max(c.width / this.bgMap.width, c.height / this.bgMap.height) * 1.6;
        const w = this.bgMap.width * scale, h = this.bgMap.height * scale;
        const ox = -((t * 6) % (w - c.width + 1)) * 0.6 - (w - c.width) * 0.2;
        const oy = -(h - c.height) * (0.45 + Math.sin(t / 25) * 0.15);
        ctx.imageSmoothingEnabled = true;
        ctx.globalAlpha = 0.9;
        ctx.drawImage(this.bgMap, ox, oy, w, h);
        ctx.globalAlpha = 1;
      }
      this.raf = requestAnimationFrame(draw);
    };
    draw();
  }

  renderMain() {
    const p = this.app.profile;
    const lp = levelProgress(p.xp);
    const hasLast = !!localStorage.getItem('wd-last');
    const main = el('div', 'menu-main');
    const daily = dailySpec();
    main.innerHTML = `
      <div class="logo">WORLD DOMINION<small>STRATEGIE · EROBERUNG · DIPLOMATIE</small></div>
      <div style="height:14px"></div>
      <div class="profile-badge">
        <div class="lvl">${lp.level}</div>
        <div class="grow">
          <div class="bold">${esc(titleOf(lp.level))}</div>
          <div class="xpbar mt" style="margin-top:6px"><i style="width:${lp.level >= MAX_LEVEL ? 100 : Math.round((lp.cur / lp.need) * 100)}%"></i></div>
          <div class="tiny muted" style="margin-top:4px">${lp.level >= MAX_LEVEL ? 'Höchststufe erreicht' : `${fmtNum(lp.cur)} / ${fmtNum(lp.need)} XP bis Level ${lp.level + 1}`}</div>
        </div>
      </div>
      <button class="menu-item primary" data-act="new">${icon('play')}Neues Spiel</button>
      <button class="menu-item" data-act="online">${icon('handshake')}Online spielen<span class="sub">Mit Freunden · Raumcode</span></button>
      <button class="menu-item ${hasLast ? '' : 'disabled'}" data-act="continue" ${hasLast ? '' : 'disabled style="opacity:.5"'}>${icon('next')}Fortsetzen</button>
      <button class="menu-item" data-act="saves">${icon('save')}Gespeicherte Spiele</button>
      <button class="menu-item" data-act="challenges">${icon('calendar')}Herausforderungen<span class="sub">${p.dailies[daily.id] !== undefined ? 'Heute erledigt' : 'Täglich neu'}</span></button>
      <button class="menu-item" data-act="achievements">${icon('trophy')}Erfolge<span class="sub">${Object.keys(p.achievements).length}/${ACHIEVEMENTS.length}</span></button>
      <button class="menu-item" data-act="stats">${icon('chart')}Statistiken</button>
      <button class="menu-item" data-act="tutorial">${icon('book')}Tutorial${this.app.settings.tutorialDone ? '' : '<span class="sub">Empfohlen</span>'}</button>
      <button class="menu-item" data-act="settings">${icon('settings')}Einstellungen</button>
    `;
    onAct(main, {
      new: () => this.openNewGame(),
      online: () => openOnline(this),
      continue: async () => {
        const id = localStorage.getItem('wd-last');
        const s = id ? await getSave(id) : null;
        if (!s) { toast('Kein Spielstand gefunden.', '', 'info'); return; }
        this.loading('Spielstand wird geladen …');
        this.app.loadSlot(s);
      },
      saves: () => this.openSaves(),
      challenges: () => this.openChallenges(),
      achievements: () => this.openAchievements(),
      stats: () => this.openStats(),
      tutorial: () => this.startTutorial(),
      settings: () => this.openSettings(),
    });
    this.el.appendChild(main);
    const v = el('div', 'version', 'v1.0 · offline · ohne Werbung');
    this.el.appendChild(v);
  }

  loading(text: string) {
    const l = el('div', 'page', `<div class="preview-loading" style="background:transparent"><div class="col" style="align-items:center"><div class="spinner"></div><div class="muted mt">${text}</div></div></div>`);
    this.el.appendChild(l);
    return l;
  }

  openPage(title: string, onClose?: () => void): { page: HTMLElement; body: HTMLElement; foot: HTMLElement; head: HTMLElement; close: () => void } {
    this.page?.remove();
    const page = el('div', 'page');
    const head = el('div', 'page-head', `<button class="btn icon-btn ghost" data-act="back">${icon('back')}</button><h2>${title}</h2>`);
    const body = el('div', 'page-body');
    const inner = el('div', 'page-body inner');
    inner.style.padding = '0';
    body.appendChild(inner);
    const foot = el('div', 'page-foot hidden');
    page.append(head, body, foot);
    this.el.appendChild(page);
    this.page = page;
    audio.play('open');
    const close = () => { page.remove(); if (this.page === page) this.page = null; onClose?.(); };
    head.querySelector('[data-act=back]')!.addEventListener('click', () => { audio.play('close'); close(); });
    return { page, body: inner, foot, head, close };
  }

  // ---------------- Neues Spiel ----------------
  openNewGame(preset?: Partial<GameConfig>, online = false) {
    const title = online ? 'Online-Raum' : 'Neues Spiel';
    const { body, foot, head, close } = this.openPage(title);
    const steps = el('div', 'steps');
    head.after(steps);
    foot.classList.remove('hidden');
    const st = {
      step: 0,
      mode: (preset?.mode ?? 'conquest') as GameMode,
      mapType: (preset?.map?.type ?? 'europe') as MapType,
      quality: preset?.map?.quality ?? defaultQuality(),
      gen: { size: 'M', continents: 4, water: 0.55, nations: 16, mountains: 0.15, resources: 'normal' } as GenParams,
      mapSeed: preset?.map?.seed ?? 1,
      country: preset?.playerCountry ?? null as string | null,
      observer: false,
      useCustom: false,
      custom: {
        name: 'Neue Republik', capital: 'Neustadt', color: '#38BDF8',
        flag: { pattern: 0, colors: ['#38BDF8', '#F8FAFC', '#1E3A8A'], emblem: 1 } as FlagDesign,
        gov: 1, focus: 0, startCell: -1,
      } as CustomNation,
      difficulty: preset?.difficulty ?? 2,
      opponents: preset?.opponents ?? 30,
      speed: 1,
      victory: (preset?.victory ?? ['domination']) as VictoryKind[],
      events: true, fog: true,
      startRes: 'normal' as GameConfig['startRes'],
      startKind: 'realistic' as GameConfig['startKind'],
      seed: preset?.seed ?? Math.floor(Math.random() * 1e9),
      turnTimer: 60, timeLimitMin: 8, scoreRounds: 30,
      map: null as MapData | null,
      challengeId: preset?.challengeId,
      dailyId: preset?.dailyId,
    };
    const applyModeDefaults = () => {
      const m = st.mode;
      if (m === 'blitz') { st.victory = ['score']; st.timeLimitMin = 8; }
      else if (m === 'royale') { st.victory = ['last']; st.opponents = 15; }
      else if (m === 'survival') { st.victory = ['waves']; }
      else if (m === 'sandbox') { st.victory = ['endless']; st.events = false; }
      else if (m === 'village') { st.victory = ['domination']; st.opponents = 10; }
      else st.victory = ['domination'];
    };
    if (!preset?.victory) applyModeDefaults();
    const names = ['Modus', 'Karte', 'Startland', 'Regeln'];
    const mapSpec = (): MapSpec => ({ type: st.mapType, seed: st.mapType === 'fantasy' || st.mapType === 'islands' || st.mapType === 'custom' ? st.mapSeed : 1, quality: st.quality, gen: st.mapType === 'custom' ? { ...st.gen } : undefined });
    const royaleLike = () => st.mode === 'royale' || st.mode === 'village';

    const render = () => {
      steps.innerHTML = names.map((_, i) => `<i class="${i <= st.step ? 'on' : ''}"></i>`).join('');
      head.querySelector('h2')!.textContent = `${title} · ${names[st.step]}`;
      body.innerHTML = '';
      foot.innerHTML = '';
      const back = el('button', 'btn', st.step === 0 ? 'Abbrechen' : 'Zurück');
      back.onclick = () => { audio.play('click'); if (st.step === 0) close(); else { st.step--; render(); } };
      const next = el('button', 'btn primary', st.step === 3 ? (online ? `${icon('handshake', 18)}Raum öffnen` : `${icon('play', 18)}Spiel starten`) : `Weiter${icon('next', 18)}`);
      foot.append(back, next);
      if (st.step === 0) stepMode();
      if (st.step === 1) stepMap();
      if (st.step === 2) stepCountry(next);
      if (st.step === 3) stepRules();
      next.onclick = async () => {
        audio.play('click');
        if (st.step === 1) { st.map = null; st.step = 2; render(); return; }
        if (st.step === 2) {
          if (!st.map) return;
          if (!st.country && !st.observer && !royaleLike()) { toast('Bitte ein Startland wählen (oder Beobachter).', '', 'info'); return; }
          st.step = 3; render(); return;
        }
        if (st.step === 3) { await launch(); return; }
        st.step++; render();
      };
    };

    const stepMode = () => {
      const g = el('div', 'list');
      g.innerHTML = MODES.filter((m) => !online || ONLINE_MODES.includes(m.key)).map((m) => `<div class="card click ${st.mode === m.key ? 'sel' : ''}" data-act="mode" data-k="${m.key}"><div class="row">${icon(m.icon, 22, 'acc')}<div class="grow"><div class="bold">${m.name}</div><div class="small muted">${m.desc}</div></div></div></div>`).join('');
      onAct(g, { mode: (e) => { st.mode = e.dataset.k as GameMode; applyModeDefaults(); render(); } });
      body.appendChild(g);
    };

    const stepMap = () => {
      const g = el('div', 'grid2');
      g.innerHTML = MAPS.map((m) => `<div class="card click ${st.mapType === m.key ? 'sel' : ''}" data-act="map" data-k="${m.key}"><div class="bold">${MAP_NAMES[m.key]}</div><div class="small muted">${m.desc}</div></div>`).join('');
      onAct(g, { map: (e) => { st.mapType = e.dataset.k as MapType; render(); } });
      body.appendChild(g);
      const opts = el('div');
      const procedural = st.mapType === 'fantasy' || st.mapType === 'islands' || st.mapType === 'custom';
      opts.innerHTML = `
        <h4>Detailgrad</h4>
        <div class="seg" data-seg="quality">${(['low', 'medium', 'high'] as const).map((q) => `<button class="${st.quality === q ? 'on' : ''}" data-v="${q}">${{ low: 'Niedrig', medium: 'Mittel', high: 'Hoch' }[q]}</button>`).join('')}</div>
        <div class="tiny muted" style="margin-top:6px">Mehr Felder = feinere Grenzen, aber mehr Rechenaufwand. „Mittel“ empfiehlt sich für ältere Smartphones.</div>
        ${procedural ? `<h4>Karten-Seed</h4><div class="row"><input type="number" id="mapseed" value="${st.mapSeed}"><button class="btn icon-btn" data-act="rseed">${icon('dice')}</button></div>` : ''}
        ${st.mapType === 'custom' ? `
          <h4>Generator</h4>
          <div class="col">
            <label class="field">Größe<div class="seg" data-seg="size">${(['S', 'M', 'L'] as const).map((v) => `<button class="${st.gen.size === v ? 'on' : ''}" data-v="${v}">${{ S: 'Klein', M: 'Mittel', L: 'Groß' }[v]}</button>`).join('')}</div></label>
            <label class="field">Kontinente: <b id="v-cont">${st.gen.continents}</b><input type="range" min="1" max="12" value="${st.gen.continents}" data-gen="continents"></label>
            <label class="field">Wasseranteil: <b id="v-water">${Math.round(st.gen.water * 100)} %</b><input type="range" min="20" max="85" value="${Math.round(st.gen.water * 100)}" data-gen="water"></label>
            <label class="field">Nationen: <b id="v-nat">${st.gen.nations}</b><input type="range" min="4" max="40" value="${st.gen.nations}" data-gen="nations"></label>
            <label class="field">Gebirge: <b id="v-mnt">${Math.round(st.gen.mountains * 100)} %</b><input type="range" min="0" max="35" value="${Math.round(st.gen.mountains * 100)}" data-gen="mountains"></label>
            <label class="field">Ressourcen<div class="seg" data-seg="res">${(['low', 'normal', 'high'] as const).map((v) => `<button class="${st.gen.resources === v ? 'on' : ''}" data-v="${v}">${{ low: 'Knapp', normal: 'Normal', high: 'Reich' }[v]}</button>`).join('')}</div></label>
          </div>` : ''}
      `;
      body.appendChild(opts);
      opts.querySelectorAll<HTMLElement>('[data-seg]').forEach((seg) => seg.addEventListener('click', (e) => {
        const b = (e.target as HTMLElement).closest('button'); if (!b) return;
        const v = b.dataset.v!;
        if (seg.dataset.seg === 'quality') st.quality = v as MapSpec['quality'];
        if (seg.dataset.seg === 'size') st.gen.size = v as GenParams['size'];
        if (seg.dataset.seg === 'res') st.gen.resources = v as GenParams['resources'];
        audio.play('click'); render();
      }));
      opts.querySelectorAll<HTMLInputElement>('[data-gen]').forEach((inp) => inp.addEventListener('input', () => {
        const k = inp.dataset.gen!; const v = +inp.value;
        if (k === 'continents') { st.gen.continents = v; opts.querySelector('#v-cont')!.textContent = String(v); }
        if (k === 'water') { st.gen.water = v / 100; opts.querySelector('#v-water')!.textContent = v + ' %'; }
        if (k === 'nations') { st.gen.nations = v; opts.querySelector('#v-nat')!.textContent = String(v); }
        if (k === 'mountains') { st.gen.mountains = v / 100; opts.querySelector('#v-mnt')!.textContent = v + ' %'; }
      }));
      const ms = opts.querySelector<HTMLInputElement>('#mapseed');
      ms?.addEventListener('change', () => { st.mapSeed = Math.abs(Math.floor(+ms.value || 1)); });
      onAct(opts, { rseed: () => { st.mapSeed = Math.floor(Math.random() * 1e6); render(); } });
    };

    const stepCountry = (next: HTMLButtonElement) => {
      const wrap = el('div', 'col');
      const pv = el('div', 'preview-wrap');
      pv.innerHTML = `<div class="preview-loading"><div class="col" style="align-items:center"><div class="spinner"></div><div class="small mt">Karte wird erzeugt …</div></div></div>`;
      wrap.appendChild(pv);
      const info = el('div', 'card');
      info.innerHTML = '<div class="muted small">Tippe ein Land auf der Karte oder in der Liste an.</div>';
      wrap.appendChild(info);
      const listWrap = el('div');
      wrap.appendChild(listWrap);
      body.appendChild(wrap);
      next.disabled = true;
      const draw = () => {
        if (!st.map) return;
        const idx = st.country ? st.map.countries.findIndex((c) => c.key === st.country) : -1;
        const cv = mapPreview(st.map, idx, royaleLike() || st.useCustom ? st.custom.startCell : -1);
        cv.style.cursor = 'pointer';
        pv.innerHTML = '';
        pv.style.aspectRatio = `${st.map.w} / ${st.map.h}`;
        pv.appendChild(cv);
        cv.addEventListener('click', (e) => {
          const r = cv.getBoundingClientRect();
          const x = Math.floor(((e.clientX - r.left) / r.width) * st.map!.w);
          const y = Math.floor(((e.clientY - r.top) / r.height) * st.map!.h);
          const cell = y * st.map!.w + x;
          const o = st.map!.initOwner[cell];
          if (o === -2) return;
          audio.play('click');
          if (o >= 0) { st.country = st.map!.countries[o].key; st.observer = false; }
          if (royaleLike()) { st.custom.startCell = cell; st.observer = false; }
          draw(); showInfo(); showList();
        });
      };
      const showInfo = () => {
        if (!st.map) return;
        const idx = st.country ? st.map.countries.findIndex((c) => c.key === st.country) : -1;
        if (st.observer) { info.innerHTML = `<div class="row">${icon('eye', 22, 'acc')}<div><div class="bold">Beobachter</div><div class="small muted">Die KI spielt gegen sich selbst. Du kannst jederzeit zuschauen.</div></div></div>`; return; }
        if (idx < 0) { info.innerHTML = `<div class="muted small">${royaleLike() ? 'Tippe auf die Karte, um deine Startposition zu wählen.' : 'Tippe ein Land auf der Karte oder in der Liste an.'}</div>`; return; }
        const c = st.map.countries[idx];
        const diff = countryDifficulty(st.map, idx);
        info.innerHTML = `
          <div class="row">${flagImg(autoFlag(c.key, c.color), 42, 28)}<div class="grow"><div class="bold">${esc(c.name)}</div><div class="small muted">Hauptstadt ${esc(c.capitalName)}</div></div><div class="center"><div class="tiny muted">Schwierigkeit</div>${stars(diff)}</div></div>
          <div class="grid2 mt small">
            <div class="row">${icon('pop', 16, 'muted')}<span class="muted">Bevölkerung</span><b class="num" style="margin-left:auto">${fmtNum(c.pop, 1)} Mio.</b></div>
            <div class="row">${icon('economy', 16, 'muted')}<span class="muted">Wirtschaft</span><b class="num" style="margin-left:auto">${fmtNum(c.gdp)} Mrd.</b></div>
            <div class="row">${icon('troops', 16, 'muted')}<span class="muted">Militär</span><b class="num" style="margin-left:auto">${fmtNum(c.mil)} Tsd.</b></div>
            <div class="row">${icon('map', 16, 'muted')}<span class="muted">Größe</span><b class="num" style="margin-left:auto">${fmtNum(c.cells)} Felder</b></div>
          </div>
          ${royaleLike() ? `<div class="small muted mt">Startposition: ${st.custom.startCell >= 0 ? 'gewählt (gelber Punkt)' : 'Hauptstadt dieses Landes'}</div>` : ''}`;
      };
      const showList = () => {
        if (!st.map) return;
        listWrap.innerHTML = `
          <div class="row mt"><input type="text" id="csearch" placeholder="Land suchen …"><button class="btn ${st.observer ? 'sel' : ''}" data-act="observer">${icon('eye', 18)}Beobachter</button><button class="btn icon-btn" data-act="rand" title="Zufällig">${icon('dice')}</button></div>
          <div class="country-list card mt" style="padding:4px"></div>
          ${online ? '<div class="small muted mt">Online wählt jeder Mitspieler sein Land später in der Lobby. Dein Land kannst du dort noch ändern.</div>' : ''}
          <label class="toggle mt ${online ? 'hidden' : ''}"><span><b>Eigene Nation erstellen</b><br><span class="small muted">Name, Hauptstadt, Farbe, Flagge, Regierungsform, Schwerpunkt</span></span><input type="checkbox" id="usecustom" ${st.useCustom ? 'checked' : ''}><span class="sw"></span></label>
          <div id="customed"></div>`;
        const lst = listWrap.querySelector('.country-list')!;
        const order = st.map.countries.map((c, i) => i).sort((a, b) => st.map!.countries[a].name.localeCompare(st.map!.countries[b].name, 'de'));
        const fill = (q: string) => {
          lst.innerHTML = order.filter((i) => !q || st.map!.countries[i].name.toLowerCase().includes(q.toLowerCase())).map((i) => {
            const c = st.map!.countries[i];
            return `<div class="country-row ${st.country === c.key ? 'sel' : ''}" data-act="pick" data-k="${c.key}">${flagImg(autoFlag(c.key, c.color), 27, 18)}<span class="grow">${esc(c.name)}</span><span class="tiny muted num">${fmtNum(c.cells)}</span>${stars(countryDifficulty(st.map!, i))}</div>`;
          }).join('');
        };
        fill('');
        const search = listWrap.querySelector<HTMLInputElement>('#csearch')!;
        search.addEventListener('input', () => fill(search.value));
        onAct(listWrap, {
          pick: (e) => { st.country = e.dataset.k!; st.observer = false; draw(); showInfo(); fill(search.value); },
          observer: () => { st.observer = !st.observer; if (st.observer) st.country = null; draw(); showInfo(); showList(); },
          rand: () => { const c = st.map!.countries[Math.floor(Math.random() * st.map!.countries.length)]; st.country = c.key; st.observer = false; draw(); showInfo(); showList(); },
        });
        const uc = listWrap.querySelector<HTMLInputElement>('#usecustom')!;
        uc.addEventListener('change', () => { st.useCustom = uc.checked; customEditor(); });
        customEditor();
      };
      const customEditor = () => {
        const host = listWrap.querySelector('#customed') as HTMLElement;
        if (!st.useCustom) { host.innerHTML = ''; return; }
        const level = levelProgress(this.app.profile.xp).level;
        const cu = st.custom;
        host.innerHTML = `
          <div class="card col">
            <label class="field">Name der Nation<input type="text" id="cn" maxlength="28" value="${esc(cu.name)}"></label>
            <label class="field">Hauptstadt<input type="text" id="cc" maxlength="24" value="${esc(cu.capital)}"></label>
            <div class="field">Farbe<div class="swatches">${PLAYER_COLORS.map((pc) => `<div class="swatch ${cu.color === pc.hex ? 'on' : ''} ${pc.unlock > level ? 'locked' : ''}" style="background:${pc.hex}" data-act="col" data-v="${pc.hex}" data-l="${pc.unlock}" title="${pc.name}${pc.unlock > level ? ' (ab Level ' + pc.unlock + ')' : ''}"></div>`).join('')}</div></div>
            <div class="field flag-editor">Flagge
              <div class="row"><canvas id="flagc" width="120" height="80" style="width:120px;height:80px"></canvas>
                <div class="col grow">
                  <select id="fp">${FLAG_PATTERNS.map((n, i) => `<option value="${i}" ${cu.flag.pattern === i ? 'selected' : ''}>${n}</option>`).join('')}</select>
                  <select id="fe">${FLAG_EMBLEMS.map((n, i) => `<option value="${i}" ${cu.flag.emblem === i ? 'selected' : ''}>${n}</option>`).join('')}</select>
                </div>
              </div>
              <div class="row">${[0, 1, 2].map((i) => `<input type="color" data-fc="${i}" value="${cu.flag.colors[i]}" style="width:56px;height:44px;border:0;background:none">`).join('')}</div>
            </div>
            <label class="field">Regierungsform<select id="cg">${GOVERNMENTS.map((g, i) => `<option value="${i}" ${cu.gov === i ? 'selected' : ''}>${g.name} – ${g.desc}</option>`).join('')}</select></label>
            <label class="field">Schwerpunkt<select id="cf">${FOCUSES.map((g, i) => `<option value="${i}" ${cu.focus === i ? 'selected' : ''}>${g.name} – ${g.desc}</option>`).join('')}</select></label>
            <div class="small muted">Startposition: ${royaleLike() ? 'Tippe auf die Karte.' : 'Deine Nation übernimmt das oben gewählte Land.'}</div>
          </div>`;
        const fc = host.querySelector<HTMLCanvasElement>('#flagc')!;
        const redraw = () => drawFlag(fc.getContext('2d')!, cu.flag, 0, 0, 120, 80);
        redraw();
        host.querySelector<HTMLInputElement>('#cn')!.addEventListener('input', (e) => { cu.name = (e.target as HTMLInputElement).value; });
        host.querySelector<HTMLInputElement>('#cc')!.addEventListener('input', (e) => { cu.capital = (e.target as HTMLInputElement).value; });
        host.querySelector<HTMLSelectElement>('#fp')!.addEventListener('change', (e) => { cu.flag.pattern = +(e.target as HTMLSelectElement).value; redraw(); });
        host.querySelector<HTMLSelectElement>('#fe')!.addEventListener('change', (e) => { cu.flag.emblem = +(e.target as HTMLSelectElement).value; redraw(); });
        host.querySelector<HTMLSelectElement>('#cg')!.addEventListener('change', (e) => { cu.gov = +(e.target as HTMLSelectElement).value; });
        host.querySelector<HTMLSelectElement>('#cf')!.addEventListener('change', (e) => { cu.focus = +(e.target as HTMLSelectElement).value; });
        host.querySelectorAll<HTMLInputElement>('[data-fc]').forEach((inp) => inp.addEventListener('input', () => { cu.flag.colors[+inp.dataset.fc!] = inp.value; redraw(); }));
        onAct(host, { col: (e) => { if (+e.dataset.l! > level) { toast(`Farbe ab Level ${e.dataset.l} verfügbar.`, '', 'lock'); return; } cu.color = e.dataset.v!; customEditor(); } });
      };
      this.app.maps.generate(mapSpec()).then((m) => {
        if (!pv.isConnected) return;
        st.map = m;
        if (st.country && !m.countries.some((c) => c.key === st.country)) st.country = null;
        next.disabled = false;
        draw(); showInfo(); showList();
      }).catch((e) => { pv.innerHTML = `<div class="preview-loading">Fehler beim Erzeugen der Karte: ${esc(String(e.message ?? e))}</div>`; });
    };

    const stepRules = () => {
      const maxOpp = st.map ? Math.max(1, (royaleLike() ? 40 : st.map.countries.length - 1)) : 40;
      st.opponents = Math.min(st.opponents, maxOpp);
      const r = el('div');
      r.innerHTML = `
        <h4>Schwierigkeit</h4>
        <div class="seg" data-seg="diff">${DIFFICULTIES.map((d, i) => `<button class="${st.difficulty === i ? 'on' : ''}" data-v="${i}">${d}</button>`).join('')}</div>
        <div class="tiny muted" style="margin-top:6px">Höhere Stufen bedeuten vor allem klügere Entscheidungen der KI – sie hält sich an dieselben Regeln.</div>
        <h4>Gegner</h4>
        <label class="field">Anzahl KI-Nationen: <b id="v-opp">${st.opponents}</b><input type="range" min="1" max="${maxOpp}" value="${st.opponents}" id="opp"></label>
        <div class="tiny muted">${royaleLike() ? 'Alle starten mit einer kleinen Siedlung.' : 'Nicht gewählte Länder bleiben neutral und können erobert werden.'}</div>
        ${st.mode !== 'turns' ? `<h4>Geschwindigkeit</h4><div class="seg" data-seg="speed">${[1, 2, 5].map((v) => `<button class="${st.speed === v ? 'on' : ''}" data-v="${v}">${v}×</button>`).join('')}</div>` : `
          <h4>Rundentimer</h4><div class="seg" data-seg="timer">${[30, 60, 0].map((v) => `<button class="${st.turnTimer === v ? 'on' : ''}" data-v="${v}">${v ? v + ' s' : 'Unbegrenzt'}</button>`).join('')}</div>`}
        ${st.mode === 'blitz' ? `<h4>Spieldauer</h4><div class="seg" data-seg="limit">${[5, 8, 10].map((v) => `<button class="${st.timeLimitMin === v ? 'on' : ''}" data-v="${v}">${v} min</button>`).join('')}</div>` : ''}
        <h4>Siegbedingungen</h4>
        <div class="col">${ALL_VICTORY.filter((v) => (v !== 'waves' || st.mode === 'survival') && (v !== 'last' || true)).map((v) => `<label class="toggle"><span>${VICTORY_NAMES[v]}</span><input type="checkbox" data-vic="${v}" ${st.victory.includes(v) ? 'checked' : ''}><span class="sw"></span></label>`).join('')}</div>
        <h4>Optionen</h4>
        <label class="toggle"><span>Zufällige Ereignisse</span><input type="checkbox" id="ev" ${st.events ? 'checked' : ''}><span class="sw"></span></label>
        <label class="toggle"><span>Nebel des Krieges</span><input type="checkbox" id="fog" ${st.fog ? 'checked' : ''}><span class="sw"></span></label>
        ${st.mode === 'turns' && !online ? `<label class="toggle"><span>Angriffswellen alle 5 Runden</span><input type="checkbox" id="tsurv"><span class="sw"></span></label>` : ''}
        <label class="field mt">Startressourcen<div class="seg" data-seg="res">${(['low', 'normal', 'high'] as const).map((v) => `<button class="${st.startRes === v ? 'on' : ''}" data-v="${v}">${{ low: 'Knapp', normal: 'Normal', high: 'Reichlich' }[v]}</button>`).join('')}</div></label>
        <label class="field mt">Start<div class="seg" data-seg="kind">${(['realistic', 'random'] as const).map((v) => `<button class="${st.startKind === v ? 'on' : ''}" data-v="${v}">${{ realistic: 'Realistisch', random: 'Zufällig' }[v]}</button>`).join('')}</div></label>
        <label class="field mt">Seed (reproduzierbare Partie)<div class="row"><input type="number" id="seed" value="${st.seed}"><button class="btn icon-btn" data-act="rseed">${icon('dice')}</button></div></label>
      `;
      body.appendChild(r);
      r.querySelectorAll<HTMLElement>('[data-seg]').forEach((seg) => seg.addEventListener('click', (e) => {
        const b = (e.target as HTMLElement).closest('button'); if (!b) return;
        const v = b.dataset.v!;
        const k = seg.dataset.seg;
        if (k === 'diff') st.difficulty = +v;
        if (k === 'speed') st.speed = +v;
        if (k === 'timer') st.turnTimer = +v;
        if (k === 'limit') st.timeLimitMin = +v;
        if (k === 'res') st.startRes = v as GameConfig['startRes'];
        if (k === 'kind') st.startKind = v as GameConfig['startKind'];
        audio.play('click'); seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      }));
      const opp = r.querySelector<HTMLInputElement>('#opp')!;
      opp.addEventListener('input', () => { st.opponents = +opp.value; r.querySelector('#v-opp')!.textContent = opp.value; });
      r.querySelectorAll<HTMLInputElement>('[data-vic]').forEach((inp) => inp.addEventListener('change', () => {
        const v = inp.dataset.vic as VictoryKind;
        st.victory = inp.checked ? [...new Set([...st.victory, v])] : st.victory.filter((x) => x !== v);
      }));
      r.querySelector<HTMLInputElement>('#ev')!.addEventListener('change', (e) => { st.events = (e.target as HTMLInputElement).checked; });
      r.querySelector<HTMLInputElement>('#fog')!.addEventListener('change', (e) => { st.fog = (e.target as HTMLInputElement).checked; });
      const ts = r.querySelector<HTMLInputElement>('#tsurv');
      ts?.addEventListener('change', () => { (st as any).turnSurvival = ts.checked; });
      const sd = r.querySelector<HTMLInputElement>('#seed')!;
      sd.addEventListener('change', () => { st.seed = Math.abs(Math.floor(+sd.value || 1)); });
      onAct(r, { rseed: () => { st.seed = Math.floor(Math.random() * 1e9); sd.value = String(st.seed); } });
    };

    const launch = async () => {
      if (!st.map) return;
      if (!st.victory.length) st.victory = ['endless'];
      let custom: CustomNation | undefined;
      if (!st.observer && st.useCustom && !online) custom = { ...st.custom, flag: { ...st.custom.flag, colors: [...st.custom.flag.colors] as [string, string, string] } };
      else if (!st.observer && royaleLike()) {
        // Battle Royale / Dorf: gewählte Startposition, Aussehen des angetippten Landes
        const co = st.country ? st.map.countries.find((c) => c.key === st.country) : undefined;
        const col = co?.color ?? [56, 189, 248];
        custom = {
          name: co?.name ?? 'Neue Siedlung', capital: '', startCell: st.custom.startCell, gov: st.custom.gov, focus: st.custom.focus,
          color: '#' + col.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''), flag: autoFlag(co?.key ?? 'SETTLER', col as [number, number, number]),
        };
      }
      const cfg: GameConfig = {
        mode: st.mode, map: mapSpec(), playerCountry: st.observer ? null : st.country,
        custom,
        difficulty: st.difficulty, opponents: st.opponents, speed: st.speed, victory: st.victory, scoreRounds: st.scoreRounds,
        events: st.events, fog: st.fog, startRes: st.startRes, startKind: st.startKind, seed: st.seed,
        turnTimer: st.mode === 'turns' ? st.turnTimer : 0, timeLimitMin: st.mode === 'blitz' ? st.timeLimitMin : 0,
        challengeId: st.challengeId, dailyId: st.dailyId, turnSurvival: (st as any).turnSurvival || undefined,
      };
      if (online) { close(); openLobby(this, 'host', '', { cfg, map: st.map }); return; }
      this.loading('Partie wird vorbereitet …');
      setTimeout(() => this.app.startGame(cfg, st.map!).catch((e) => { console.error(e); toast('Fehler beim Start: ' + e.message, 'war', 'warn'); this.app.showMenu(); }), 30);
    };

    render();
  }

  async startTutorial() {
    this.loading('Übungskarte wird erzeugt …');
    const spec: MapSpec = { type: 'tutorial', seed: 7, quality: 'medium' };
    const map = await this.app.maps.generate(spec);
    // Spieler: das kleinste Land, damit die Übung zügig vorangeht
    const idx = map.countries.map((c, i) => i).sort((a, b) => map.countries[a].cells - map.countries[b].cells)[Math.min(1, map.countries.length - 1)];
    const cfg: GameConfig = {
      mode: 'tutorial', map: spec, playerCountry: map.countries[idx].key, difficulty: 0, opponents: map.countries.length - 1, speed: 1,
      victory: ['domination'], scoreRounds: 0, events: false, fog: false, startRes: 'high', startKind: 'realistic', seed: 42, turnTimer: 0, timeLimitMin: 0,
    };
    await this.app.startGame(cfg, map);
  }

  // ---------------- Spielstände ----------------
  async openSaves() {
    const { body } = this.openPage('Gespeicherte Spiele');
    const refresh = async () => {
      const saves = await listSaves();
      body.innerHTML = `
        <div class="row wrap"><button class="btn" data-act="import">${icon('upload', 18)}Importieren</button><span class="small muted grow">Spielstände werden lokal in diesem Browser gespeichert (IndexedDB).</span></div>
        <div class="list mt">${saves.length ? saves.map((s) => `
          <div class="card">
            <div class="row"><div class="grow"><div class="bold">${esc(s.name)} ${s.kind === 'auto' ? '<span class="chip">Autosave</span>' : s.kind === 'scenario' ? '<span class="chip">Szenario</span>' : ''}</div>
            <div class="small muted">${esc(s.meta.nation)} · ${esc(s.meta.map)} · ${esc(MODES.find((m) => m.key === s.meta.mode)?.name ?? s.meta.mode)} · ${s.meta.mode === 'turns' ? 'Runde ' + s.meta.round : 'Tag ' + s.meta.day} · ${fmtNum(s.meta.cells)} Felder</div>
            <div class="tiny dim">${new Date(s.savedAt).toLocaleString('de-DE')}</div></div></div>
            <div class="row wrap mt">
              <button class="btn sm primary" data-act="load" data-id="${s.id}">${icon('play', 16)}Laden</button>
              <button class="btn sm" data-act="rename" data-id="${s.id}">${icon('edit', 16)}Umbenennen</button>
              <button class="btn sm" data-act="export" data-id="${s.id}">${icon('load', 16)}Exportieren</button>
              <button class="btn sm danger" data-act="del" data-id="${s.id}">${icon('trash', 16)}Löschen</button>
            </div>
          </div>`).join('') : '<div class="muted center mt">Noch keine Spielstände vorhanden.</div>'}</div>`;
    };
    onAct(body, {
      load: async (e) => { const s = await getSave(e.dataset.id!); if (!s) return; this.loading('Spielstand wird geladen …'); this.app.loadSlot(s); },
      rename: async (e) => { const s = await getSave(e.dataset.id!); if (!s) return; const n = await promptBox('Spielstand umbenennen', s.name); if (n) { await renameSave(s.id, n); refresh(); } },
      export: async (e) => { const s = await getSave(e.dataset.id!); if (s) exportSave(s.file, s.name); },
      del: async (e) => { const s = await getSave(e.dataset.id!); if (!s) return; if (await confirmBox('Spielstand löschen?', `„${esc(s.name)}“ wird endgültig gelöscht. Das kann nicht rückgängig gemacht werden.`, 'Löschen', true)) { await deleteSave(s.id); toast('Spielstand gelöscht.'); refresh(); } },
      import: () => importSave(async (file) => {
        const id = 'slot-' + Date.now();
        await putSave({ id, name: 'Import ' + new Date().toLocaleDateString('de-DE'), kind: file.config.mode === 'sandbox' ? 'scenario' : 'manual', savedAt: Date.now(), meta: file.meta, file });
        toast('Spielstand importiert.', 'good', 'check');
        refresh();
      }),
    });
    refresh();
  }

  // ---------------- Herausforderungen ----------------
  openChallenges() {
    const { body } = this.openPage('Herausforderungen');
    const p = this.app.profile;
    const d = dailySpec();
    const done = p.dailies[d.id];
    const modeName = MODES.find((m) => m.key === d.mode)!.name;
    body.innerHTML = `
      <h4>Tägliche Herausforderung · ${new Date().toLocaleDateString('de-DE')}</h4>
      <div class="card">
        <div class="row">${icon('calendar', 24, 'acc')}<div class="grow"><div class="bold">${MAP_NAMES[d.map]} · ${modeName}</div><div class="small muted">${d.desc} Schwierigkeit: ${DIFFICULTIES[d.difficulty]}. Für alle Spieler am selben Tag identisch (Seed ${d.seed % 100000}).</div></div></div>
        ${done !== undefined ? `<div class="mt pos small">${icon('check', 16)} Heute erledigt – deine Punktzahl: <b>${fmtNum(done)}</b></div>` : ''}
        <button class="btn primary block mt" data-act="daily">${done !== undefined ? 'Erneut spielen' : 'Starten'}</button>
      </div>
      <h4>Feste Herausforderungen</h4>
      <div class="list">${CHALLENGES.map((c) => `
        <div class="card ${p.challenges[c.id] ? 'sel' : ''}">
          <div class="row"><div class="grow"><div class="bold">${c.name} ${p.challenges[c.id] ? `<span class="chip ally">${icon('check', 12)} geschafft</span>` : ''}</div><div class="small muted">${c.desc}</div>
          <div class="tiny dim">${MAP_NAMES[c.map as MapType]} · ${MODES.find((m) => m.key === c.mode)!.name} · ${DIFFICULTIES[c.difficulty]} · +${c.xp} XP</div></div>
          <button class="btn sm" data-act="ch" data-id="${c.id}">Starten</button></div>
        </div>`).join('')}</div>`;
    onAct(body, {
      daily: async () => {
        const spec: MapSpec = { type: d.map, seed: d.seed % 100000, quality: defaultQuality() };
        this.loading('Karte wird erzeugt …');
        const map = await this.app.maps.generate(spec);
        const sorted = map.countries.map((c, i) => i).sort((a, b) => map.countries[b].cells - map.countries[a].cells);
        const pick = sorted[Math.floor(sorted.length * 0.3) + (d.seed % Math.max(1, Math.floor(sorted.length * 0.3)))] ?? sorted[0];
        const cfg: GameConfig = {
          mode: d.mode, map: spec, playerCountry: map.countries[pick].key, difficulty: d.difficulty, opponents: Math.min(25, map.countries.length - 1), speed: 1,
          victory: ['score'], scoreRounds: 30, events: true, fog: true, startRes: 'normal', startKind: d.startKind, seed: d.seed, turnTimer: d.mode === 'turns' ? 60 : 0,
          timeLimitMin: d.mode === 'blitz' ? 8 : 0, dailyId: d.id,
        };
        await this.app.startGame(cfg, map);
      },
      ch: async (e) => {
        const c = CHALLENGES.find((x) => x.id === e.dataset.id)!;
        const spec: MapSpec = { type: c.map as MapType, seed: 1, quality: defaultQuality() };
        this.loading('Karte wird erzeugt …');
        const map = await this.app.maps.generate(spec);
        if (!map.countries.some((x) => x.key === c.country)) { toast('Land auf dieser Karte nicht verfügbar.', 'war', 'warn'); this.app.showMenu(); return; }
        const cfg: GameConfig = {
          mode: c.mode as GameMode, map: spec, playerCountry: c.country, difficulty: c.difficulty, opponents: Math.min(30, map.countries.length - 1), speed: 1,
          victory: c.victory as VictoryKind[], scoreRounds: 30, events: true, fog: true, startRes: 'normal', startKind: 'realistic', seed: hashString(c.id),
          turnTimer: 0, timeLimitMin: c.mode === 'blitz' ? 8 : 0, challengeId: c.id,
        };
        await this.app.startGame(cfg, map);
      },
    });
  }

  // ---------------- Erfolge ----------------
  openAchievements() {
    const { body } = this.openPage('Erfolge');
    const p = this.app.profile;
    const got = ACHIEVEMENTS.filter((a) => p.achievements[a.id]).length;
    body.innerHTML = `<div class="card"><div class="row"><div class="grow"><div class="bold">${got} von ${ACHIEVEMENTS.length} freigeschaltet</div><div class="bar mt"><i style="width:${(got / ACHIEVEMENTS.length) * 100}%"></i></div></div></div></div>
      <div class="list mt">${ACHIEVEMENTS.map((a) => `<div class="ach ${p.achievements[a.id] ? 'got' : ''}"><div class="ai">${icon(p.achievements[a.id] ? 'trophy' : 'lock', 20)}</div><div class="grow"><div class="bold">${a.name}</div><div class="small muted">${a.desc}</div></div><div class="small ${p.achievements[a.id] ? 'gold' : 'dim'}">${a.xp ? '+' + a.xp + ' XP' : ''}${p.achievements[a.id] ? `<div class="tiny dim">${new Date(p.achievements[a.id]).toLocaleDateString('de-DE')}</div>` : ''}</div></div>`).join('')}</div>`;
  }

  // ---------------- Statistiken ----------------
  openStats() {
    const { body } = this.openPage('Statistiken');
    const p = this.app.profile;
    const lp = levelProgress(p.xp);
    const h = Math.floor(p.playSec / 3600), m = Math.floor((p.playSec % 3600) / 60);
    body.innerHTML = `
      <div class="card"><div class="row"><div class="lvl">${lp.level}</div><div class="grow"><div class="bold">${titleOf(lp.level)}</div><div class="small muted">${fmtNum(p.xp)} XP gesamt</div></div></div></div>
      <h4>Gesamt</h4>
      <div class="card kv">
        <span>Partien</span><span>${p.games}</span>
        <span>Siege</span><span class="pos">${p.wins}</span>
        <span>Niederlagen</span><span class="neg">${p.losses}</span>
        <span>Siegquote</span><span>${p.games ? Math.round((p.wins / p.games) * 100) : 0} %</span>
        <span>Spielzeit</span><span>${h} h ${m} min</span>
        <span>Eroberte Felder</span><span>${fmtNum(p.cellsConquered)}</span>
        <span>Größtes Reich</span><span>${fmtNum(p.maxCells)} Felder</span>
        <span>Besiegte Nationen</span><span>${p.nationsEliminated}</span>
        <span>Eroberte Hauptstädte</span><span>${p.capitalsTaken}</span>
        <span>Erforschte Technologien</span><span>${p.techs}</span>
        <span>Bauaufträge</span><span>${p.buildings}</span>
        <span>Rekrutierte Einheiten</span><span>${fmtNum(p.units)}</span>
        <span>Geschlossene Bündnisse</span><span>${p.alliances}</span>
        <span>Erklärte Kriege</span><span>${p.wars}</span>
        <span>Beste Blitzkrieg-Wertung</span><span>${fmtNum(p.bestBlitz)}</span>
        <span>Meiste überstandene Wellen</span><span>${p.bestWave}</span>
      </div>
      <h4>Siege nach Modus</h4>
      <div class="card kv">${MODES.map((mm) => `<span>${mm.name}</span><span>${p.winsByMode[mm.key] ?? 0}</span>`).join('')}</div>
      <h4>Letzte Partien</h4>
      ${p.history.length ? `<div class="card" style="overflow-x:auto"><table class="table"><tr><th>Datum</th><th>Nation</th><th>Modus</th><th>Ergebnis</th><th>Felder</th><th>XP</th></tr>
        ${p.history.slice(0, 20).map((g) => `<tr><td>${new Date(g.at).toLocaleDateString('de-DE')}</td><td>${esc(g.nation)}</td><td>${esc(MODES.find((x) => x.key === g.mode)?.name ?? g.mode)}</td><td class="${g.result === 'win' ? 'pos' : g.result === 'loss' ? 'neg' : 'muted'}">${{ win: 'Sieg', loss: 'Niederlage', quit: 'Beendet' }[g.result]}</td><td>${fmtNum(g.cells)}</td><td>+${g.xp}</td></tr>`).join('')}</table></div>` : '<div class="muted small">Noch keine abgeschlossenen Partien.</div>'}
      <div class="row mt"><input type="text" id="pname" maxlength="24" value="${esc(p.name)}" placeholder="Profilname"><button class="btn" data-act="name">Speichern</button></div>`;
    onAct(body, { name: () => { p.name = (body.querySelector('#pname') as HTMLInputElement).value.trim() || 'Kommandant'; this.app.saveProfile(); toast('Gespeichert.', 'good', 'check'); } });
  }

  openSettings() {
    const { body } = this.openPage('Einstellungen');
    body.appendChild(settingsForm(this.app));
  }
}

export function settingsForm(app: App, onChange?: () => void): HTMLElement {
  const s = app.settings;
  const level = levelProgress(app.profile.xp).level;
  const f = el('div');
  const tog = (k: keyof typeof s, label: string, hint = '') => `<label class="toggle"><span>${label}${hint ? `<br><span class="small muted">${hint}</span>` : ''}</span><input type="checkbox" data-k="${k}" ${s[k] ? 'checked' : ''}><span class="sw"></span></label>`;
  const unlockSeg = (k: 'mapStyle' | 'borderStyle' | 'capitalIcon', items: { key: string; name: string; unlock: number }[]) =>
    `<div class="seg" data-seg="${k}">${items.map((it) => `<button class="${s[k] === it.key ? 'on' : ''}" data-v="${it.key}" data-l="${it.unlock}" ${it.unlock > level ? 'style="opacity:.45"' : ''}>${it.name}${it.unlock > level ? ` · L${it.unlock}` : ''}</button>`).join('')}</div>`;
  f.innerHTML = `
    <h4>Audio</h4>
    <label class="field">Musik<input type="range" min="0" max="100" value="${Math.round(s.music * 100)}" data-r="music"></label>
    <label class="field">Soundeffekte<input type="range" min="0" max="100" value="${Math.round(s.sfx * 100)}" data-r="sfx"></label>
    ${tog('vibration', 'Vibration', 'Haptisches Feedback (wenn vom Gerät unterstützt)')}
    <h4>Grafik</h4>
    <label class="field">Grafikqualität<div class="seg" data-seg="quality">${(['low', 'medium', 'high'] as const).map((q) => `<button class="${s.quality === q ? 'on' : ''}" data-v="${q}">${{ low: 'Niedrig', medium: 'Mittel', high: 'Hoch' }[q]}</button>`).join('')}</div></label>
    ${tog('autoQuality', 'Automatische Qualitätsanpassung', 'Senkt die Qualität bei niedriger Bildrate')}
    ${tog('animations', 'Animationen')}
    ${tog('powerSave', 'Energiesparmodus', 'Max. 30 FPS und geringere Auflösung')}
    ${tog('labels', 'Ländernamen auf der Karte')}
    ${tog('showFps', 'FPS anzeigen')}
    <h4>Karte (Freischaltungen über Level)</h4>
    <label class="field">Kartenstil${unlockSeg('mapStyle', MAP_STYLES)}</label>
    <label class="field mt">Grenzen${unlockSeg('borderStyle', BORDER_STYLES)}</label>
    <label class="field mt">Hauptstadt-Symbol${unlockSeg('capitalIcon', CAPITAL_ICONS)}</label>
    <h4>Bedienung & Barrierefreiheit</h4>
    ${tog('colorblind', 'Farbenblind-Modus', 'Blau/Orange statt Grün/Rot für Freund/Feind')}
    <label class="field">Schriftgröße<div class="seg" data-seg="fontScale">${[0.9, 1, 1.15, 1.3].map((v) => `<button class="${s.fontScale === v ? 'on' : ''}" data-v="${v}">${Math.round(v * 100)} %</button>`).join('')}</div></label>
    ${tog('lefthanded', 'Linkshänder-Modus', 'Kartenwerkzeuge auf der linken Seite')}
    ${tog('notifications', 'Benachrichtigungen im Spiel', 'Hinweise zu Kriegen, Eroberungen und Angeboten')}
    <h4>Daten</h4>
    <div class="row wrap"><button class="btn danger" data-act="reset">Profil zurücksetzen</button><button class="btn" data-act="tut">Tutorial-Hinweis wieder anzeigen</button></div>
    <div class="tiny muted mt">Alle Daten bleiben auf diesem Gerät. Kein Konto, kein Tracking, keine Werbung.</div>
  `;
  const commit = () => { app.applySettings(); onChange?.(); };
  f.querySelectorAll<HTMLInputElement>('input[data-k]').forEach((inp) => inp.addEventListener('change', () => { (s as any)[inp.dataset.k!] = inp.checked; audio.play('click'); commit(); }));
  f.querySelectorAll<HTMLInputElement>('input[data-r]').forEach((inp) => inp.addEventListener('change', () => { (s as any)[inp.dataset.r!] = +inp.value / 100; commit(); audio.play('click'); if (inp.dataset.r === 'music' && s.music > 0) audio.startMusic(); }));
  f.querySelectorAll<HTMLElement>('[data-seg]').forEach((seg) => seg.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button'); if (!b) return;
    if (b.dataset.l && +b.dataset.l > level) { toast(`Ab Level ${b.dataset.l} verfügbar.`, '', 'lock'); return; }
    const k = seg.dataset.seg!;
    (s as any)[k] = k === 'fontScale' ? +b.dataset.v! : b.dataset.v!;
    seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    audio.play('click'); commit();
  }));
  onAct(f, {
    reset: async () => {
      if (await confirmBox('Profil zurücksetzen?', 'Level, Erfolge und Statistiken werden gelöscht. Spielstände bleiben erhalten.', 'Zurücksetzen', true)) {
        localStorage.removeItem('wd-profile');
        location.reload();
      }
    },
    tut: () => { s.tutorialDone = false; commit(); toast('Erledigt.', 'good', 'check'); },
  });
  return f;
}

export function exportSave(file: SaveFile, name: string) {
  const blob = new Blob([JSON.stringify(file)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${name.replace(/[^\wäöüÄÖÜß\- ]+/g, '_')}.wdsave.json`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

export function importSave(cb: (f: SaveFile) => void) {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.json,application/json';
  inp.onchange = async () => {
    const file = inp.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (data?.format !== 'world-dominion-save' || !data.config || !data.data) throw new Error('Kein gültiger Spielstand');
      cb(data);
    } catch (e) { toast('Import fehlgeschlagen: ' + (e as Error).message, 'war', 'warn'); }
  };
  inp.click();
}

export async function saveSlotModal(app: App, current: () => { s: any; pristine: MapData }, kind: SaveSlot['kind'] = 'manual') {
  const saves = (await listSaves()).filter((x) => x.kind === kind);
  const name = await promptBox(kind === 'scenario' ? 'Szenario speichern' : 'Spiel speichern', kind === 'scenario' ? `Szenario ${saves.length + 1}` : `Spielstand ${saves.length + 1}`);
  if (!name) return;
  const { s, pristine } = current();
  await app.writeSave(`${kind === 'scenario' ? 'scenario' : 'slot'}-${Date.now()}`, name, kind, s, pristine);
  toast(`„${esc(name)}“ gespeichert.`, 'good', 'save');
}

export { todayKey };
void modal;
