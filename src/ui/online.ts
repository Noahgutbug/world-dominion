/**
 * Online-Menü: Raum erstellen/beitreten und Lobby.
 * Verbindung ohne eigenen Server: Raumfindung über öffentliche Nostr-Relays, Spieldaten per WebRTC direkt.
 */
import type { MainMenu } from './menu';
import type { GameConfig } from '../core/types';
import type { MapData } from '../mapgen/types';
import { MAP_NAMES } from '../mapgen/types';
import { DIFFICULTIES } from '../core/defs';
import { autoFlag } from '../core/create';
import { NetSession } from '../net/session';
import { icon } from './icons';
import { el, esc, onAct, toast, flagImg } from './dom';
import { audio } from '../audio';
import { MODES } from './menu';

const CID_KEY = 'wd-online-id';

/** Geräte-/Tab-Kennung: bleibt beim Neuladen erhalten (Wiederverbinden), ist aber je Tab verschieden */
function clientId(): string {
  try {
    let id = sessionStorage.getItem(CID_KEY);
    if (!id) {
      const r = new Uint32Array(3);
      crypto.getRandomValues(r);
      id = Array.from(r, (x) => x.toString(36)).join('');
      sessionStorage.setItem(CID_KEY, id);
    }
    return id;
  } catch {
    return Math.random().toString(36).slice(2);
  }
}

function playerName(menu: MainMenu): string {
  return (menu.app.profile.name || 'Spieler').slice(0, 20);
}

/** Startseite „Online spielen“ */
export function openOnline(menu: MainMenu, presetCode = '') {
  const { body } = menu.openPage('Online spielen');
  body.innerHTML = `
    <div class="card col">
      <label class="field">Dein Name (sehen deine Mitspieler)<input type="text" id="oname" maxlength="20" value="${esc(playerName(menu))}"></label>
    </div>
    <h4>Raum erstellen</h4>
    <div class="card col">
      <div class="small muted">Du bist Host: Du wählst Modus, Karte und Regeln und bekommst einen Raumcode, den du deinen Freunden schickst.</div>
      <button class="btn primary block" data-act="create">${icon('plus', 18)}Raum erstellen</button>
    </div>
    <h4>Raum beitreten</h4>
    <div class="card col">
      <div class="row"><input type="text" id="ocode" class="grow" placeholder="Raumcode, z. B. WOLF-4821" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(presetCode)}"><button class="btn primary" data-act="join">Beitreten</button></div>
    </div>
    <h4>Gut zu wissen</h4>
    <div class="card col small">
      <div>• Kostenlos, ohne Konto und ohne eigenen Server. Bis zu 8 Spieler pro Raum; freie Länder steuert die KI.</div>
      <div>• Online spielbar: Welteroberung, Taktischer Rundenmodus und Blitzkrieg. Missionen gibt es online nicht.</div>
      <div>• Der Host gibt den Takt vor: Bleib als Host in der App. Verlässt der Host die Partie, endet sie für alle. Mitspieler können mit demselben Code wieder beitreten.</div>
      <div>• Manche Netze (oft Mobilfunk oder Firmen-WLAN) blockieren direkte Verbindungen. Dann im WLAN zu Hause versuchen.</div>
      <div class="muted">• Datenschutz: Um sich zu finden, nutzt das Spiel öffentliche Nostr-Relays, für den Verbindungsaufbau öffentliche STUN-Server (Google, Cloudflare). Diese sehen deine IP-Adresse, aber keine Spielinhalte. Die Spieldaten laufen verschlüsselt direkt zwischen den Geräten (WebRTC). Dein Name ist nur für Mitspieler im Raum sichtbar.</div>
    </div>`;
  const nameInp = body.querySelector<HTMLInputElement>('#oname')!;
  const saveName = () => {
    const v = nameInp.value.trim().slice(0, 20);
    if (v && v !== menu.app.profile.name) { menu.app.profile.name = v; menu.app.saveProfile(); }
  };
  nameInp.addEventListener('change', saveName);
  const codeInp = body.querySelector<HTMLInputElement>('#ocode')!;
  const join = () => {
    saveName();
    const code = normalizeInput(codeInp.value);
    if (!code) { toast('Bitte einen gültigen Raumcode eingeben (Wort und 4 Ziffern, z. B. WOLF-4821).', 'war', 'warn'); return; }
    openLobby(menu, 'client', code);
  };
  codeInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
  onAct(body, {
    create: () => { saveName(); audio.play('click'); menu.openNewGame(undefined, true); },
    join,
  });
}

function normalizeInput(v: string): string | null {
  const m = v.toUpperCase().replace(/[^A-ZÄÖÜ0-9]/g, '').match(/^([A-ZÄÖÜ]{3,10})(\d{4})$/);
  return m ? `${m[1]}-${m[2]}` : null;
}

/** Lobby (Host nach dem Assistenten, Gast nach Codeeingabe) */
export function openLobby(menu: MainMenu, role: 'host' | 'client', code: string, init?: { cfg: GameConfig; map: MapData }) {
  const app = menu.app;
  let net: NetSession | null = null;
  let started = false;
  let left = false;
  let search = '';
  let joinedAt = performance.now();
  let lastProgress = 0;

  const ready = (async () => {
    const tr = await import('../net/trystero');
    if (role === 'host') code = tr.newRoomCode();
    return tr;
  })();

  const { body, foot, head, close } = menu.openPage('Online-Lobby', () => {
    left = true;
    if (!started) { net?.leave(); if (app.net === net) app.net = null; }
  });
  foot.classList.remove('hidden');

  const status = (html: string) => {
    body.innerHTML = `<div class="preview-loading" style="background:transparent;position:static;min-height:200px"><div class="col" style="align-items:center"><div class="spinner"></div><div class="muted mt center">${html}</div></div></div>`;
    foot.innerHTML = '';
    const b = el('button', 'btn', 'Abbrechen');
    b.onclick = () => { audio.play('close'); close(); };
    foot.append(b);
  };
  status('Verbinde mit dem Netzwerk …');

  const render = () => {
    if (!net || left || started) return;
    const L = net.lobby;
    head.querySelector('h2')!.textContent = `Raum ${code}`;
    if (!net.isHost && !net.hostPeer) {
      const waited = (performance.now() - joinedAt) / 1000;
      status(`Suche Raum ${esc(code)} …${waited > 20 ? '<br><br><span class="small">Noch keine Antwort. Stimmt der Code? Der Host muss den Raum geöffnet haben und in der App sein.</span>' : ''}`);
      return;
    }
    if (net.loading) { status(`Partie wird geladen …${lastProgress > 0 && lastProgress < 1 ? ` ${Math.round(lastProgress * 100)} %` : ''}`); return; }
    const cfg = L.cfg;
    const me = net.mySeat;
    const taken = new Map(L.seats.filter((x) => x.country).map((x) => [x.country!, x]));
    const cname = (k: string | null) => (k ? L.countries.find((c) => c.key === k)?.name ?? k : null);
    const mode = cfg ? MODES.find((m) => m.key === cfg.mode)?.name ?? cfg.mode : '–';
    const guests = L.seats.filter((x) => !x.host && x.peer).length;
    body.innerHTML = `
      <div class="card center">
        <div class="tiny muted">Raumcode</div>
        <div class="room-code">${esc(code)}</div>
        <div class="row mt" style="justify-content:center">
          <button class="btn sm" data-act="copy">${icon('save', 16)}Kopieren</button>
          ${'share' in navigator ? `<button class="btn sm" data-act="share">${icon('upload', 16)}Teilen</button>` : ''}
        </div>
        <div class="small muted mt">${net.isHost ? 'Schicke diesen Code deinen Freunden. Sie öffnen das Spiel, tippen auf „Online spielen“ und geben ihn unter „Raum beitreten“ ein.' : 'Verbunden. Wähle dein Land und warte, bis der Host die Partie startet.'}</div>
      </div>
      ${cfg ? `<div class="card mt small">
        <div class="kv"><span>Modus</span><span>${esc(mode)}</span></div>
        <div class="kv"><span>Karte</span><span>${esc(MAP_NAMES[cfg.map.type] ?? cfg.map.type)}</span></div>
        <div class="kv"><span>KI-Gegner</span><span>${cfg.opponents} · ${esc(DIFFICULTIES[cfg.difficulty] ?? '')}</span></div>
        ${cfg.mode === 'turns' ? `<div class="kv"><span>Rundentimer</span><span>${cfg.turnTimer ? cfg.turnTimer + ' s' : 'Unbegrenzt'}</span></div>` : ''}
        ${cfg.mode === 'blitz' ? `<div class="kv"><span>Spieldauer</span><span>${cfg.timeLimitMin} min</span></div>` : ''}
      </div>` : ''}
      <h4>Spieler (${L.seats.length}/8)</h4>
      <div class="card" style="padding:4px">${L.seats.map((x) => {
        const c = x.country ? L.countries.find((k) => k.key === x.country) : undefined;
        return `<div class="country-row" style="cursor:default">${c ? flagImg(autoFlag(c.key, c.color ?? [120, 120, 120]), 27, 18) : icon('eye', 18, 'muted')}<span class="grow"><b>${esc(x.name)}</b>${x.id === me?.id ? ' <span class="tiny muted">(du)</span>' : ''}<br><span class="tiny muted">${c ? esc(c.name) : 'Zuschauer'}</span></span>${x.host ? '<span class="chip">Host</span>' : x.peer ? '' : '<span class="chip">getrennt</span>'}</div>`;
      }).join('')}</div>
      <h4>Dein Land</h4>
      <div class="row"><input type="text" id="lsearch" class="grow" placeholder="Land suchen …" value="${esc(search)}"><button class="btn ${me && !me.country ? 'sel' : ''}" data-act="spect">${icon('eye', 18)}Zuschauen</button></div>
      <div class="country-list card mt" style="padding:4px"></div>`;
    const lst = body.querySelector('.country-list')!;
    const fill = () => {
      const q = search.toLowerCase();
      const items = [...L.countries].sort((a, b) => a.name.localeCompare(b.name, 'de')).filter((c) => !q || c.name.toLowerCase().includes(q));
      lst.innerHTML = items.map((c) => {
        const tk = taken.get(c.key);
        const mine = tk && tk.id === me?.id;
        const other = tk && !mine;
        return `<div class="country-row ${mine ? 'sel' : ''}" ${other ? 'style="opacity:.45;cursor:not-allowed"' : `data-act="pick" data-k="${esc(c.key)}"`}>${flagImg(autoFlag(c.key, c.color ?? [120, 120, 120]), 27, 18)}<span class="grow">${esc(c.name)}</span>${other ? `<span class="tiny muted">${esc(tk!.name)}</span>` : `<span class="tiny muted num">${c.cells.toLocaleString('de-DE')}</span>`}</div>`;
      }).join('') || '<div class="muted small" style="padding:8px">Kein Land gefunden.</div>';
    };
    fill();
    const si = body.querySelector<HTMLInputElement>('#lsearch')!;
    si.addEventListener('input', () => { search = si.value; fill(); });
    onAct(body, {
      copy: () => { void navigator.clipboard?.writeText(code).then(() => toast('Raumcode kopiert.', 'good', 'check'), () => toast('Kopieren nicht möglich – Code bitte abschreiben.', '', 'info')); },
      share: () => { void navigator.share?.({ title: 'WORLD DOMINION', text: `Spiel mit mir WORLD DOMINION! Raumcode: ${code}`, url: location.origin + location.pathname }).catch(() => undefined); },
      pick: (e) => { audio.play('click'); net!.pick(e.dataset.k!); },
      spect: () => { audio.play('click'); net!.pick(null); },
    });
    foot.innerHTML = '';
    const leave = el('button', 'btn', 'Verlassen');
    leave.onclick = () => { audio.play('close'); close(); };
    foot.append(leave);
    if (net.isHost) {
      const start = el('button', 'btn primary', `${icon('play', 18)}Partie starten`);
      start.onclick = () => {
        if (!guests) { toast('Noch kein Mitspieler im Raum. Schicke deinen Freunden den Code.', '', 'info'); return; }
        if (!L.seats.some((x) => x.country && (x.host || x.peer))) { toast('Mindestens ein Spieler braucht ein Land.', '', 'info'); return; }
        startHost();
      };
      foot.append(start);
    } else {
      foot.append(el('span', 'small muted grow', 'Warte auf den Host …'));
    }
  };

  const startHost = () => {
    if (!net || started) return;
    started = true;
    audio.play('click');
    net.hooks.lobby = undefined;
    const s = net.hostStart();
    app.net = net;
    app.openGame(s, net.pristine!, true, net);
  };

  (async () => {
    let tr: Awaited<typeof ready>;
    try {
      tr = await ready;
    } catch (e) {
      console.error(e);
      if (!left) status('Online-Modul konnte nicht geladen werden. Besteht eine Internetverbindung?');
      return;
    }
    head.querySelector('h2')!.textContent = `Raum ${code}`;
    let t;
    try {
      t = await tr.connectRoom(code);
    } catch (e) {
      console.error(e);
      if (!left) status(`Verbindung fehlgeschlagen: ${esc(String((e as Error)?.message ?? e))}`);
      return;
    }
    if (left) { void t.close(); return; }
    net = new NetSession(role, t, code, clientId(), playerName(menu));
    app.net = net;
    joinedAt = performance.now();
    const h = net.hooks;
    h.lobby = render;
    h.status = render;
    h.progress = (p) => { lastProgress = p; if (net?.loading) render(); };
    h.error = (m) => toast(esc(m), 'war', 'warn', 5000);
    h.loadMap = (spec) => app.maps.generate(spec);
    h.closed = (reason) => {
      if (started) return;
      if (reason) toast(esc(reason), 'war', 'warn', 5000);
      if (!left) close();
    };
    h.started = (s, pristine) => {
      if (left || started) return;
      started = true;
      net!.hooks.lobby = undefined;
      app.openGame(s, pristine, true, net);
    };
    if (role === 'host' && init) net.setConfig(init.cfg, init.map);
    render();
    // Gast: Hinweis, falls der Raum nicht gefunden wird
    const tick = setInterval(() => { if (left || started || !net || net.isHost || net.hostPeer) { clearInterval(tick); if (net && !left && !started) render(); return; } render(); }, 5000);
  })();
}
