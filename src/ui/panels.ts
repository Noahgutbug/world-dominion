import type { GameView } from './game';
import type { Nation } from '../core/types';
import { Rel } from '../core/types';
import { UNITS, BUILDINGS, GOVERNMENTS, FOCUSES, PERSONALITY_NAMES, buildingCost } from '../core/defs';
import { relOf, opinion, isVisible, unitCount, unitStrength, fmt, fmtBig, dayToDate, setRel, borderLen, mod } from '../core/state';
import { garrisonStrength } from '../core/combat';
import { DIPLO_ACTIONS, warScore, evaluatePeace, aiEvaluate, declareWar, makePeace, type PeaceTerms } from '../core/diplomacy';
import { TECHS, BRANCHES, canResearch } from '../core/techs';
import { techCount } from '../core/economy';
import { score, VICTORY_NAMES } from '../core/victory';
import { CMD_NAMES, AP_COST, recruitCost, buildCostFor } from '../core/commands';
import { computeBorders, computeFortField } from '../core/derived';
import { computeSupply } from '../core/supply';
import { icon } from './icons';
import { el, esc, onAct, flagImg, toast } from './dom';
import { fmtTroops } from '../render/renderer';
import { saveSlotModal } from './menu';
import { audio } from '../audio';

export type PanelKey = 'military' | 'economy' | 'diplomacy' | 'research' | 'overview' | 'sandbox';

export const PANEL_DEFS: { key: PanelKey; name: string; icon: string; tabs: string[] }[] = [
  { key: 'military', name: 'Militär', icon: 'military', tabs: ['Armee', 'Angriffe', 'Verteidigung'] },
  { key: 'economy', name: 'Wirtschaft', icon: 'economy', tabs: ['Haushalt', 'Gebäude'] },
  { key: 'diplomacy', name: 'Diplomatie', icon: 'diplomacy', tabs: ['Nationen', 'Angebote', 'Beziehungen'] },
  { key: 'research', name: 'Forschung', icon: 'tech', tabs: BRANCHES },
  { key: 'overview', name: 'Übersicht', icon: 'overview', tabs: ['Rangliste', 'Missionen', 'Nachrichten', 'Sieg', 'Statistik'] },
  { key: 'sandbox', name: 'Sandbox', icon: 'sandbox', tabs: ['Grenzen', 'Ressourcen', 'Beziehungen', 'Steuerung'] },
];

const relChip = (v: GameView, o: number) => {
  const s = v.s, pl = s.player;
  if (pl < 0 || o === pl) return o === pl ? '<span class="chip acc">Du</span>' : '';
  const r = relOf(s, pl, o);
  return r === Rel.WAR ? '<span class="chip war">Krieg</span>' : r === Rel.ALLIANCE ? '<span class="chip ally">Bündnis</span>' : r === Rel.NAP ? '<span class="chip nap">NAP</span>' : r === Rel.CEASEFIRE ? '<span class="chip nap">Waffenruhe</span>' : '<span class="chip">Frieden</span>';
};
const sign = (v: number, d = 0) => (v >= 0 ? '+' : '') + fmt(v, d);
const apTag = (v: GameView, t: keyof typeof AP_COST) => (v.s.config.mode === 'turns' && AP_COST[t] > 0 ? ` <span class="chip">${AP_COST[t]} AP</span>` : '');

export function renderPanel(v: GameView, host: HTMLElement, key: PanelKey) {
  const def = PANEL_DEFS.find((d) => d.key === key)!;
  if (v.panelTab >= def.tabs.length) v.panelTab = 0;
  const root = el('div');
  root.style.display = 'contents';
  root.innerHTML = `<div class="panel-grip"></div>
    <div class="panel-head">${icon(def.icon, 20, 'acc')}<h3>${def.name}</h3><button class="btn icon-btn ghost" data-act="pclose">${icon('close', 18)}</button></div>
    <div class="tabs">${def.tabs.map((t, i) => `<button class="tab ${i === v.panelTab ? 'on' : ''}" data-act="ptab" data-i="${i}">${t}${key === 'diplomacy' && i === 1 && v.s.offers.some((o) => o.to === v.s.player) ? ` (${v.s.offers.filter((o) => o.to === v.s.player).length})` : ''}</button>`).join('')}</div>`;
  const body = el('div', 'panel-body');
  root.appendChild(body);
  const handlers: Record<string, (e: HTMLElement, ev: Event) => void> = {
    pclose: () => v.closePanel(),
    ptab: (e) => { v.panelTab = +e.dataset.i!; if (key === 'diplomacy') v.panelArg = null; v.refreshPanel(true, true); },
  };
  const p = v.pl;
  if (!p && key !== 'overview' && key !== 'sandbox') {
    body.innerHTML = `<div class="muted center mt">${icon('eye', 28)}<p>Beobachtermodus – du steuerst keine Nation.</p></div>`;
  } else {
    switch (key) {
      case 'military': military(v, body, handlers); break;
      case 'economy': economy(v, body, handlers); break;
      case 'diplomacy': diplomacy(v, body, handlers); break;
      case 'research': research(v, body, handlers); break;
      case 'overview': overview(v, body, handlers); break;
      case 'sandbox': sandbox(v, body, handlers); break;
    }
  }
  onAct(root, handlers);
  host.innerHTML = '';
  host.appendChild(root);
  // Grip: nach unten wischen schließt das Panel
  const grip = root.querySelector('.panel-grip') as HTMLElement;
  const head = root.querySelector('.panel-head') as HTMLElement;
  for (const g of [grip, head]) {
    let y0 = -1;
    g.addEventListener('pointerdown', (e) => { y0 = e.clientY; });
    g.addEventListener('pointerup', (e) => { if (y0 >= 0 && e.clientY - y0 > 50) v.closePanel(); y0 = -1; });
  }
}

type H = Record<string, (e: HTMLElement, ev: Event) => void>;

// ---------------- Militär ----------------
function military(v: GameView, body: HTMLElement, h: H) {
  const s = v.s, p = v.pl!, pl = s.player;
  if (v.panelTab === 0) {
    const inAtt = s.attacks.filter((a) => a.attacker === pl);
    const attUnits = inAtt.reduce((t, a) => t + unitCount(a.units), 0);
    body.innerHTML = `
      <div class="grid3">
        <div class="card center"><div class="tiny muted">Reserve</div><div class="bold">${fmtTroops(unitCount(p.units))}</div></div>
        <div class="card center"><div class="tiny muted">Im Einsatz</div><div class="bold">${fmtTroops(attUnits)}</div></div>
        <div class="card center"><div class="tiny muted">Kampfkraft</div><div class="bold">${fmt(p.strength)}</div></div>
      </div>
      <div class="row small muted mt" style="flex-wrap:wrap;gap:12px"><span>${icon('money', 14, 'gold')} ${fmt(p.money)}</span><span>${icon('manpower', 14)} Rekrutierung ${fmt(p.manpower)} / ${fmt(p.manpowerCap)}</span><span>${icon('oil', 14)} Öl ${fmt(p.oil)} (${sign(p.oilProd - p.oilUse, 1)}/T)</span></div>
      <h4>Einheiten & Rekrutierung${apTag(v, 'recruit')}</h4>
      <div class="list">${UNITS.map((u, i) => {
        const c1 = recruitCost(s, pl, i, 1);
        const q = p.queue.filter((x) => x.unit === i).reduce((t, x) => t + x.count, 0);
        const navyBlocked = i === 4 && !p.hasPort;
        return `<div class="card"><div class="row"><div class="grow"><div class="bold">${u.name} <span class="muted small num">${fmt(p.units[i], 1)}</span>${q ? ` <span class="chip">+${q} in Ausbildung</span>` : ''}</div>
          <div class="tiny muted">Angriff ${u.atk} · Verteidigung ${u.def} · Tempo ${u.speed}${u.oil ? ' · Öl' : ''} · ${fmt(c1.money)} Geld, ${c1.man} Personal, ${u.time} Tage</div>
          <div class="tiny"><span class="pos">+ ${u.pros}</span><br><span class="neg">− ${u.cons}</span></div></div></div>
          <div class="row mt">${[1, 5, 10, 25].map((n) => `<button class="btn sm grow ${navyBlocked || p.money < c1.money * n || p.manpower < c1.man * n ? 'disabled' : ''}" data-act="rec" data-u="${i}" data-n="${n}">+${n}</button>`).join('')}</div>
          ${navyBlocked ? '<div class="tiny neg mt">Benötigt einen Hafen.</div>' : ''}</div>`;
      }).join('')}</div>
      ${p.queue.length ? `<h4>Ausbildung</h4><div class="list">${p.queue.slice(0, 8).map((q) => `<div class="queue-item"><span class="grow">${q.count} × ${UNITS[q.unit].name}</span><div class="bar" style="width:90px"><i style="width:${Math.round((q.progress / Math.max(1, q.total)) * 100)}%"></i></div></div>`).join('')}</div>` : ''}
      <h4>Automatik</h4>
      <label class="toggle"><span>Armee-Automatik<br><span class="small muted">Rekrutiert automatisch passende Einheiten</span></span><input type="checkbox" data-tog="autoArmy" ${p.autoArmy ? 'checked' : ''}><span class="sw"></span></label>
      <label class="toggle"><span>Automatische Grenzverteidigung<br><span class="small muted">Reserve verteidigt bedrohte Grenzen</span></span><input type="checkbox" data-tog="autoDefense" ${p.autoDefense ? 'checked' : ''}><span class="sw"></span></label>`;
    h.rec = (e) => v.exec({ t: 'recruit', n: pl, unit: +e.dataset.u!, count: +e.dataset.n! });
    bindToggles(v, body);
  } else if (v.panelTab === 1) {
    const mine = s.attacks.filter((a) => a.attacker === pl);
    const against = s.attacks.filter((a) => a.target === pl);
    const nm = (n: number) => (n >= 0 ? esc(s.nations[n].name) : 'Neutrales Gebiet');
    body.innerHTML = `
      <h4>Eigene Angriffe (${mine.length})</h4>
      ${mine.length ? `<div class="list">${mine.map((a) => `<div class="card">
        <div class="row"><div class="grow"><div class="bold">${nm(a.target)} ${a.naval && a.transit > 0 ? '<span class="chip">Seetransport</span>' : ''}${a.retreating > 0 ? '<span class="chip">Rückzug</span>' : ''}</div>
        <div class="small muted">${fmtTroops(unitCount(a.units))} · ${fmt(a.cellsTaken)} Felder erobert · seit ${dayToDate(a.startDay)}</div>
        <div class="bar mt"><i style="width:${Math.max(3, Math.min(100, (unitStrength(a.units, 'atk') * unitCount(a.units)) / Math.max(1, a.initialStrength) * 100))}%"></i></div></div>
        <button class="btn sm ghost" data-act="goto" data-x="${a.fx >= 0 ? a.fx : a.sx}" data-y="${a.fy >= 0 ? a.fy : a.sy}">${icon('center', 16)}</button></div>
        ${a.retreating > 0 ? '' : `<div class="row mt"><button class="btn sm grow" data-act="reinf" data-id="${a.id}">${icon('plus', 14)}Verstärken 25 %${apTag(v, 'reinforce')}</button><button class="btn sm grow" data-act="retreat" data-id="${a.id}">${icon('retreat', 14)}Rückzug</button><button class="btn sm danger" data-act="cancel" data-id="${a.id}">${icon('close', 14)}</button></div>`}
      </div>`).join('')}</div>` : '<div class="muted small">Keine laufenden Angriffe. Tippe dein Gebiet und dann ein Ziel an, oder ziehe einen Pfeil.</div>'}
      <h4>Angriffe gegen dich (${against.length})</h4>
      ${against.length ? `<div class="list">${against.map((a) => `<div class="card row"><div class="grow"><div class="bold neg">${nm(a.attacker)}</div><div class="small muted">${isVisible(s, pl, a.attacker) ? fmtTroops(unitCount(a.units)) : '?'} · ${fmt(a.cellsTaken)} Felder verloren</div></div><button class="btn sm" data-act="goto" data-x="${a.fx >= 0 ? a.fx : a.tx}" data-y="${a.fy >= 0 ? a.fy : a.ty}">${icon('center', 16)}</button><button class="btn sm" data-act="defend" data-n="${a.attacker}">${icon('shield', 16)}Verteidigen</button></div>`).join('')}</div>` : '<div class="muted small">Derzeit wirst du nicht angegriffen.</div>'}`;
    h.reinf = (e) => v.exec({ t: 'reinforce', n: pl, attack: +e.dataset.id!, percent: 0.25 });
    h.retreat = (e) => v.exec({ t: 'retreat', n: pl, attack: +e.dataset.id! });
    h.cancel = (e) => v.exec({ t: 'cancel', n: pl, attack: +e.dataset.id! });
    h.goto = (e) => v.r.centerOn(+e.dataset.x! + 0.5, +e.dataset.y! + 0.5, Math.max(v.r.tzoom, v.r.minZoom * 3));
    h.defend = (e) => v.exec({ t: 'defend', n: pl, target: +e.dataset.n! });
  } else {
    const n1 = s.nations.length + 1;
    const fronts = s.nations.filter((n) => n.alive && n.id !== pl && s.border[pl * n1 + n.id] > 0);
    const neutralBorder = s.border[pl * n1 + s.nations.length];
    const cost = Math.round(20 + p.cells * 0.03);
    body.innerHTML = `
      <div class="small muted">Eine verstärkte Verteidigungslinie erhöht die Verteidigung entlang der Grenze für 30 Tage um 50 %. Kosten: ${fmt(cost)} Geld.${apTag(v, 'defend')}</div>
      <div class="list mt">${fronts.sort((a, b) => Number(relOf(s, pl, b.id) === Rel.WAR) - Number(relOf(s, pl, a.id) === Rel.WAR) || s.border[pl * n1 + b.id] - s.border[pl * n1 + a.id]).map((n) => {
        const until = p.defenseLines[n.id] ?? 0;
        const vis = isVisible(s, pl, n.id);
        return `<div class="card"><div class="row">${flagImg(n.flag, 27, 18)}<div class="grow"><div class="bold">${esc(n.name)} ${relChip(v, n.id)}</div><div class="small muted">Grenze ${fmt(s.border[pl * n1 + n.id])} · Stärke ${vis ? fmt(garrisonStrength(s, n.id)) : '?'} vs. deine ${fmt(garrisonStrength(s, pl))}</div>${until > s.day ? `<div class="tiny pos">Verstärkt bis ${dayToDate(until)}</div>` : ''}</div>
        <button class="btn sm ${until > s.day ? 'disabled' : ''}" data-act="defend" data-n="${n.id}">${icon('shield', 16)}</button></div></div>`;
      }).join('') || '<div class="muted small">Keine Nachbarn.</div>'}
      ${neutralBorder ? `<div class="card small muted">Grenze zu neutralem Gebiet: ${fmt(neutralBorder)} Felder</div>` : ''}</div>`;
    h.defend = (e) => v.exec({ t: 'defend', n: pl, target: +e.dataset.n! });
  }
}

function bindToggles(v: GameView, body: HTMLElement) {
  body.querySelectorAll<HTMLInputElement>('[data-tog]').forEach((inp) => inp.addEventListener('change', () => {
    audio.play('click');
    v.exec({ t: 'toggle', n: v.s.player, key: inp.dataset.tog as 'autoEconomy' | 'autoArmy' | 'autoDefense', value: inp.checked }, true);
  }));
}

// ---------------- Wirtschaft ----------------
const BREAKDOWN_NAMES: Record<string, string> = {
  tax: 'Steuern', taxes: 'Steuern', cities: 'Städte', city: 'Städte', industry: 'Industrie', trade: 'Handel', land: 'Gebiete', oil: 'Ölexport',
  army: 'Armeeunterhalt', units: 'Armeeunterhalt', buildings: 'Gebäudeunterhalt', upkeep: 'Unterhalt', war: 'Kriegskosten', sanction: 'Sanktionen', events: 'Ereignisse', occupation: 'Besatzung',
};

function economy(v: GameView, body: HTMLElement, h: H) {
  const s = v.s, p = v.pl!, pl = s.player;
  if (v.panelTab === 0) {
    const bd = Object.entries(p.incomeBreakdown).filter(([, x]) => Math.abs(x) >= 0.05).sort((a, b) => b[1] - a[1]);
    body.innerHTML = `
      <div class="grid3">
        <div class="card center"><div class="tiny muted">Einnahmen</div><div class="bold pos">+${fmt(p.grossIncome, 1)}</div></div>
        <div class="card center"><div class="tiny muted">Ausgaben</div><div class="bold neg">−${fmt(p.expenses, 1)}</div></div>
        <div class="card center"><div class="tiny muted">Netto / Tag</div><div class="bold ${p.income >= 0 ? 'pos' : 'neg'}">${sign(p.income, 1)}</div></div>
      </div>
      ${bd.length ? `<h4>Aufschlüsselung pro Tag</h4><div class="card kv">${bd.map(([k, x]) => `<span>${BREAKDOWN_NAMES[k] ?? k}</span><span class="${x >= 0 ? 'pos' : 'neg'}">${sign(x, 1)}</span>`).join('')}</div>` : ''}
      <h4>Steuern: <span id="taxv">${Math.round(p.tax * 100)} %</span></h4>
      <input type="range" min="5" max="50" value="${Math.round(p.tax * 100)}" id="tax">
      <div class="tiny muted">Höhere Steuern bringen mehr Geld, senken aber Stabilität und Bevölkerungswachstum. Unter 20 % steigt die Zufriedenheit.</div>
      <h4>Kennzahlen</h4>
      <div class="card kv">
        <span>Bevölkerung</span><span>${fmtBig(p.population * 1000)}</span>
        <span>Gebiete</span><span>${fmt(p.cells)} Felder · ${fmt(p.cityCount)} Städte</span>
        <span>Industrie</span><span>${fmt(p.industry, 1)}</span>
        <span>Energie</span><span class="${p.energyProd >= p.energyUse ? 'pos' : 'neg'}">${fmt(p.energyProd, 1)} / ${fmt(p.energyUse, 1)} Bedarf</span>
        <span>Öl</span><span>${fmt(p.oil)} (${sign(p.oilProd - p.oilUse, 1)}/T)</span>
        <span>Forschung</span><span>${fmt(p.rpPerDay, 1)} / Tag</span>
        <span>Rekrutierung</span><span>${fmt(p.manpower)} / ${fmt(p.manpowerCap)}</span>
        <span>Stabilität</span><span class="${p.stability < 35 ? 'neg' : p.stability > 65 ? 'pos' : ''}">${fmt(p.stability)} %</span>
        <span>Kriegsmüdigkeit</span><span class="${p.weariness > 50 ? 'neg' : ''}">${fmt(p.weariness)} %</span>
        <span>Ansehen</span><span>${fmt(p.reputation)}</span>
        <span>Regierung</span><span>${GOVERNMENTS[p.gov].name} · ${FOCUSES[p.focus].name}</span>
      </div>
      ${p.mods.length ? `<h4>Aktive Effekte</h4><div class="list">${p.mods.filter((m) => m.until > s.day || m.until === 0).slice(0, 10).map((m) => `<div class="queue-item"><span class="grow">${esc(m.src)}</span><span class="${m.value >= 0 ? 'pos' : 'neg'} small">${m.key} ${m.value > 0 ? '+' : ''}${Math.abs(m.value) < 2 ? Math.round(m.value * 100) + ' %' : m.value}</span><span class="tiny muted">${m.until ? 'bis ' + dayToDate(m.until) : ''}</span></div>`).join('')}</div>` : ''}
      <h4>Automatik</h4>
      <label class="toggle"><span>Wirtschafts-Automatik<br><span class="small muted">Baut und verbessert Gebäude selbstständig</span></span><input type="checkbox" data-tog="autoEconomy" ${p.autoEconomy ? 'checked' : ''}><span class="sw"></span></label>`;
    const tax = body.querySelector<HTMLInputElement>('#tax')!;
    tax.addEventListener('input', () => { body.querySelector('#taxv')!.textContent = tax.value + ' %'; });
    tax.addEventListener('change', () => { v.exec({ t: 'tax', n: pl, value: +tax.value / 100 }, true); tax.blur(); });
    bindToggles(v, body);
  } else {
    const own = s.buildings.filter((b) => b.owner === pl);
    const hl = v.panelArg?.highlight;
    body.innerHTML = `
      <div class="small muted">Wähle einen Gebäudetyp und tippe anschließend auf dein Gebiet.${apTag(v, 'build')}</div>
      <div class="list mt">${BUILDINGS.map((b, i) => {
        const cost = buildCostFor(s, pl, i, 0);
        const count = own.filter((x) => x.type === i).length;
        return `<div class="card click" data-act="place" data-i="${i}"><div class="row">${icon(b.key, 22, 'acc')}<div class="grow"><div class="bold">${b.name} ${count ? `<span class="chip">${count}×</span>` : ''}</div><div class="tiny muted">${b.desc} · ${b.time} Tage · Unterhalt ${b.upkeep}/T</div></div><span class="gold num ${p.money < cost ? 'neg' : ''}">${fmt(cost)}</span></div></div>`;
      }).join('')}</div>
      <h4>Deine Gebäude (${own.length})</h4>
      ${own.length ? `<div class="list">${own.sort((a, b) => (b.id === hl ? 1 : 0) - (a.id === hl ? 1 : 0) || a.type - b.type || b.level - a.level).slice(0, 60).map((b) => {
        const d = BUILDINGS[b.type];
        const up = b.level < d.maxLevel ? buildCostFor(s, pl, b.type, b.level) : 0;
        return `<div class="card ${b.id === hl ? 'sel' : ''}"><div class="row">${icon(d.key, 20, b.build > 0 ? 'dim' : 'acc')}<div class="grow"><div class="bold small">${d.name} · Stufe ${b.level}</div><div class="tiny muted">${b.build > 0 ? `Im Bau: noch ${b.build} Tage` : 'In Betrieb'}</div></div>
          <button class="btn sm ghost" data-act="goto" data-c="${b.cell}">${icon('center', 16)}</button>
          ${up ? `<button class="btn sm ${b.build > 0 || p.money < up ? 'disabled' : ''}" data-act="upg" data-id="${b.id}">${icon('plus', 14)}${fmt(up)}</button>` : '<span class="chip">Max.</span>'}</div></div>`;
      }).join('')}</div>` : '<div class="muted small">Noch keine Gebäude.</div>'}`;
    h.place = (e) => { const i = +e.dataset.i!; v.startPlacing({ kind: 'build', btype: i }, `${BUILDINGS[i].name}: tippe auf dein Gebiet`); };
    h.upg = (e) => v.exec({ t: 'upgrade', n: pl, building: +e.dataset.id! });
    h.goto = (e) => { const c = +e.dataset.c!; v.r.centerOn(c % s.map.w + 0.5, ((c / s.map.w) | 0) + 0.5, Math.max(v.r.tzoom, v.r.minZoom * 6)); v.select(c); };
  }
}

// ---------------- Diplomatie ----------------
function diplomacy(v: GameView, body: HTMLElement, h: H) {
  const s = v.s, p = v.pl!, pl = s.player;
  if (v.panelTab === 0) {
    const sel = v.panelArg?.nation;
    if (sel !== undefined && sel !== null && sel >= 0 && s.nations[sel]?.alive && sel !== pl) { nationDetail(v, body, h, s.nations[sel]); return; }
    const n1 = s.nations.length + 1;
    const list = s.nations.filter((n) => n.alive && n.id !== pl && n.wave === undefined || n.alive && n.wave && n.id !== pl)
      .sort((a, b) => (s.border[pl * n1 + b.id] > 0 ? 1 : 0) - (s.border[pl * n1 + a.id] > 0 ? 1 : 0) || b.power - a.power);
    body.innerHTML = `<input type="text" id="dsearch" placeholder="Nation suchen …"><div class="list mt" id="dlist"></div>`;
    const fill = (q: string) => {
      body.querySelector('#dlist')!.innerHTML = list.filter((n) => !q || n.name.toLowerCase().includes(q.toLowerCase())).slice(0, 80).map((n) => {
        const op = opinion(s, n.id, pl);
        const nb = s.border[pl * n1 + n.id] > 0;
        return `<div class="card click" data-act="nat" data-n="${n.id}"><div class="row">${flagImg(n.flag, 30, 20)}<div class="grow"><div class="bold small">${esc(n.name)} ${relChip(v, n.id)}${nb ? ' <span class="chip">Nachbar</span>' : ''}</div><div class="tiny muted">Meinung <span class="${op >= 0 ? 'pos' : 'neg'}">${sign(op)}</span> · ${fmt(n.cells)} Felder · Macht ${isVisible(s, pl, n.id) ? fmt(n.power) : '?'}</div></div>${icon('next', 16, 'dim')}</div></div>`;
      }).join('') || '<div class="muted small">Keine Nationen gefunden.</div>';
    };
    fill('');
    const inp = body.querySelector<HTMLInputElement>('#dsearch')!;
    inp.addEventListener('input', () => fill(inp.value));
    h.nat = (e) => { v.panelArg = { nation: +e.dataset.n! }; v.refreshPanel(true, true); };
  } else if (v.panelTab === 1) {
    const offers = s.offers.filter((o) => o.to === pl);
    body.innerHTML = offers.length ? `<div class="list">${offers.map((o) => `<div class="card"><div class="row">${flagImg(s.nations[o.from].flag, 30, 20)}<div class="grow small">${v.offerText(o)}<div class="tiny muted">${dayToDate(o.day)} · läuft nach 30 Tagen ab</div></div></div>
      <div class="row mt"><button class="btn sm danger grow" data-act="dec" data-id="${o.id}">Ablehnen</button><button class="btn sm good grow" data-act="acc" data-id="${o.id}">Annehmen</button></div></div>`).join('')}</div>` : '<div class="muted small">Keine offenen Angebote. KI-Nationen schicken dir hier Bündnis-, Friedens- und Handelsangebote.</div>';
    h.acc = (e) => v.exec({ t: 'offer', n: pl, offer: +e.dataset.id!, accept: true });
    h.dec = (e) => v.exec({ t: 'offer', n: pl, offer: +e.dataset.id!, accept: false });
  } else {
    const allies = s.nations.filter((n) => n.alive && n.id !== pl && relOf(s, pl, n.id) === Rel.ALLIANCE);
    const wars = s.nations.filter((n) => n.alive && n.id !== pl && relOf(s, pl, n.id) === Rel.WAR);
    const naps = s.nations.filter((n) => n.alive && n.id !== pl && (relOf(s, pl, n.id) === Rel.NAP || relOf(s, pl, n.id) === Rel.CEASEFIRE));
    const nn = s.nations.length;
    const trades = s.nations.filter((n) => n.alive && n.id !== pl && s.trade[pl * nn + n.id]);
    const row = (n: Nation, extra = '') => `<div class="queue-item" data-act="nat" data-n="${n.id}" style="cursor:pointer">${flagImg(n.flag, 24, 16)}<span class="grow">${esc(n.name)}</span>${extra}</div>`;
    body.innerHTML = `
      <div class="card kv"><span>Ansehen</span><span class="${p.reputation < 40 ? 'neg' : 'pos'}">${fmt(p.reputation)} / 100</span><span>Gebrochene Verträge</span><span>${s.stats.treatiesBroken}</span></div>
      <div class="tiny muted mt">Vertragsbrüche und Kriegserklärungen senken dein Ansehen. Mit niedrigem Ansehen lehnen andere Nationen Angebote eher ab und bilden Koalitionen gegen dich.</div>
      <h4>Bündnisse (${allies.length})</h4>${allies.map((n) => row(n)).join('') || '<div class="muted small">Keine</div>'}
      <h4>Kriege (${wars.length})</h4>${wars.map((n) => { const ws = warScore(s, pl, n.id); return row(n, `<span class="small ${ws >= 0 ? 'pos' : 'neg'}">Kriegsstand ${sign(Math.round(ws * 100))}</span>`); }).join('') || '<div class="muted small">Keine</div>'}
      <h4>Pakte & Waffenruhen (${naps.length})</h4>${naps.map((n) => row(n, `<span class="tiny muted">bis ${dayToDate(s.relUntil[pl * nn + n.id])}</span>`)).join('') || '<div class="muted small">Keine</div>'}
      <h4>Handelsabkommen (${trades.length})</h4>${trades.map((n) => row(n)).join('') || '<div class="muted small">Keine</div>'}`;
    h.nat = (e) => { v.panelTab = 0; v.panelArg = { nation: +e.dataset.n! }; v.refreshPanel(true, true); };
  }
}

function nationDetail(v: GameView, body: HTMLElement, h: H, n: Nation) {
  const s = v.s, p = v.pl!, pl = s.player;
  const r = relOf(s, pl, n.id);
  const vis = isVisible(s, pl, n.id);
  const op = opinion(s, n.id, pl);
  const nn = s.nations.length;
  const atWarNow = r === Rel.WAR;
  const st = (v.panelArg.state ??= { amount: Math.max(10, Math.round(p.money * 0.1)), cells: 5, third: -1, terms: 'white' as PeaceTerms['kind'], tamount: 50 });
  const showPeace = v.panelArg.peace || false;
  const available = (k: string) => {
    if (k === 'war') return r !== Rel.WAR && r !== Rel.ALLIANCE;
    if (k === 'peace' || k === 'ceasefire' || k === 'surrender') return atWarNow;
    if (k === 'alliance') return r !== Rel.ALLIANCE && !atWarNow;
    if (k === 'nap') return r === Rel.PEACE;
    if (k === 'trade') return !atWarNow && !s.trade[pl * nn + n.id];
    if (k === 'support' || k === 'leave') return r === Rel.ALLIANCE;
    if (k === 'cede' || k === 'buy') return borderLen(s, pl, n.id) > 0 && !atWarNow;
    if (k === 'gift' || k === 'sanction') return !atWarNow;
    if (k === 'enemy') return !atWarNow;
    return true;
  };
  const preview = (k: string, amount: number) => {
    if (['war', 'gift', 'cede', 'sanction', 'leave'].includes(k)) return '';
    const ev = aiEvaluate(s, pl, n.id, k, amount);
    return ev.ok ? `<span class="tiny pos">Wird voraussichtlich angenommen</span>` : `<span class="tiny neg">Voraussichtlich abgelehnt: ${esc(ev.why)}</span>`;
  };
  const others = s.nations.filter((x) => x.alive && x.id !== pl && x.id !== n.id);
  body.innerHTML = `
    <button class="btn sm ghost" data-act="back">${icon('back', 16)}Alle Nationen</button>
    <div class="row mt">${flagImg(n.flag, 54, 36)}<div class="grow"><h3>${esc(n.name)}</h3><div class="small muted">${GOVERNMENTS[n.gov].name} · ${vis ? PERSONALITY_NAMES[n.personality] : 'Persönlichkeit unbekannt'}</div></div>${relChip(v, n.id)}</div>
    <div class="card kv mt">
      <span>Meinung über dich</span><span class="${op >= 0 ? 'pos' : 'neg'}">${sign(op)}</span>
      <span>Gebiet</span><span>${fmt(n.cells)} Felder · ${fmt(n.cityCount)} Städte</span>
      <span>Armee</span><span>${vis ? fmtTroops(unitCount(n.units)) : '?'}</span>
      <span>Macht</span><span>${vis ? fmt(n.power) : '?'} (du: ${fmt(p.power)})</span>
      <span>Wirtschaft</span><span>${vis ? sign(n.income, 1) + '/T' : '?'}</span>
      <span>Ansehen</span><span>${fmt(n.reputation)}</span>
      ${atWarNow ? `<span>Kriegsstand</span><span class="${warScore(s, pl, n.id) >= 0 ? 'pos' : 'neg'}">${sign(Math.round(warScore(s, pl, n.id) * 100))}</span><span>Kriegsmüdigkeit (Gegner)</span><span>${vis ? fmt(n.weariness) + ' %' : '?'}</span>` : ''}
      <span>Gemeinsame Grenze</span><span>${fmt(borderLen(s, pl, n.id))}</span>
    </div>
    <button class="btn sm mt" data-act="goto">${icon('center', 16)}Auf der Karte zeigen</button>
    ${atWarNow ? `
      <h4>Friedensverhandlung${apTag(v, 'peace')}</h4>
      <div class="card ${showPeace ? 'sel' : ''}">
        <div class="seg" data-seg="terms">${([['white', 'Weißer Frieden'], ['demandMoney', 'Geld fordern'], ['demandLand', 'Gebiete fordern'], ['offerMoney', 'Geld bieten'], ['offerLand', 'Gebiete bieten']] as const).map(([k, l]) => `<button class="${st.terms === k ? 'on' : ''}" data-v="${k}">${l}</button>`).join('')}</div>
        ${st.terms !== 'white' ? `<label class="field mt">${st.terms.includes('Money') ? 'Geld' : 'Gebiete'}: <b id="tav">${st.tamount}</b><input type="range" min="1" max="${st.terms.includes('Money') ? Math.max(10, Math.round(st.terms === 'offerMoney' ? p.money : n.money)) : Math.max(2, Math.round((st.terms === 'offerLand' ? p.cells : n.cells) * 0.5))}" value="${st.tamount}" id="tam"></label>` : ''}
        <div class="mt">${(() => { const ev = evaluatePeace(s, pl, n.id, { kind: st.terms, amount: st.tamount }); return ev.ok ? '<span class="small pos">Wird voraussichtlich angenommen.</span>' : `<span class="small neg">${esc(ev.why)}</span>`; })()}</div>
        <button class="btn primary block mt" data-act="peace">${icon('handshake', 18)}Friedensangebot senden</button>
      </div>` : ''}
    <h4>Diplomatische Aktionen${apTag(v, 'diplo')}</h4>
    <div class="list">${DIPLO_ACTIONS.filter((a) => a.key !== 'peace').map((a) => {
      const ok = available(a.key);
      const amt = a.key === 'gift' || a.key === 'buy' ? st.amount : a.key === 'cede' ? st.cells : a.key === 'enemy' ? st.third : 0;
      return `<div class="card ${ok ? '' : 'locked'}" style="${ok ? '' : 'opacity:.45'}"><div class="row"><div class="grow"><div class="bold small">${a.name}</div><div class="tiny muted">${a.desc}</div>${ok ? preview(a.key, amt) : ''}</div>
        <button class="btn sm ${a.key === 'war' || a.key === 'leave' || a.key === 'sanction' ? 'danger' : ''} ${ok ? '' : 'disabled'}" data-act="dip" data-k="${a.key}">${a.key === 'war' ? 'Erklären' : 'Senden'}</button></div>
        ${ok && (a.key === 'gift' || a.key === 'buy') ? `<label class="field mt">Betrag: <b class="amv">${st.amount}</b><input type="range" min="10" max="${Math.max(20, Math.round(p.money))}" value="${Math.min(st.amount, Math.max(20, Math.round(p.money)))}" data-amt="amount"></label>` : ''}
        ${ok && a.key === 'cede' ? `<label class="field mt">Gebiete: <b class="cev">${st.cells}</b><input type="range" min="1" max="${Math.max(2, Math.round(p.cells * 0.3))}" value="${st.cells}" data-amt="cells"></label>` : ''}
        ${ok && a.key === 'enemy' ? `<select class="mt" data-third>${['<option value="-1">Gemeinsamer Gegner …</option>', ...others.map((o) => `<option value="${o.id}" ${st.third === o.id ? 'selected' : ''}>${esc(o.name)}</option>`)].join('')}</select>` : ''}
      </div>`;
    }).join('')}</div>`;
  h.back = () => { v.panelArg = null; v.refreshPanel(true, true); };
  h.goto = () => { if (n.capital >= 0) v.r.centerOn(n.capital % s.map.w, (n.capital / s.map.w) | 0, Math.max(v.r.tzoom, v.r.minZoom * 2)); else v.r.fitAll(); if (window.innerWidth < 900) v.closePanel(); };
  h.dip = (e) => {
    const k = e.dataset.k!;
    const amount = k === 'gift' || k === 'buy' ? st.amount : k === 'cede' ? st.cells : k === 'enemy' ? st.third : 0;
    if (k === 'enemy' && amount < 0) { toast('Bitte einen gemeinsamen Gegner wählen.', '', 'info'); return; }
    v.exec({ t: 'diplo', n: pl, target: n.id, kind: k, amount });
  };
  h.peace = () => v.exec({ t: 'peace', n: pl, target: n.id, terms: { kind: st.terms, amount: st.terms === 'white' ? 0 : st.tamount } });
  body.querySelectorAll<HTMLElement>('[data-seg=terms]').forEach((seg) => seg.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button'); if (!b) return;
    st.terms = b.dataset.v as PeaceTerms['kind'];
    st.tamount = st.terms.includes('Money') ? Math.max(10, Math.round(p.money * 0.15)) : 3;
    audio.play('click'); v.refreshPanel(true);
  }));
  const tam = body.querySelector<HTMLInputElement>('#tam');
  tam?.addEventListener('input', () => { st.tamount = +tam.value; body.querySelector('#tav')!.textContent = tam.value; });
  tam?.addEventListener('change', () => { tam.blur(); v.refreshPanel(true); });
  body.querySelectorAll<HTMLInputElement>('[data-amt]').forEach((inp) => {
    inp.addEventListener('input', () => {
      if (inp.dataset.amt === 'amount') { st.amount = +inp.value; body.querySelectorAll('.amv').forEach((x) => (x.textContent = inp.value)); }
      else { st.cells = +inp.value; body.querySelectorAll('.cev').forEach((x) => (x.textContent = inp.value)); }
    });
    inp.addEventListener('change', () => { inp.blur(); v.refreshPanel(true); });
  });
  body.querySelector<HTMLSelectElement>('[data-third]')?.addEventListener('change', (e) => { st.third = +(e.target as HTMLSelectElement).value; (e.target as HTMLElement).blur(); v.refreshPanel(true); });
}

// ---------------- Forschung ----------------
function research(v: GameView, body: HTMLElement, h: H) {
  const s = v.s, p = v.pl!, pl = s.player;
  const cur = p.researching >= 0 ? TECHS[p.researching] : null;
  const branch = v.panelTab;
  const list = TECHS.filter((t) => t.branch === branch);
  const costMul = 1;
  body.innerHTML = `
    <div class="card">${cur ? `<div class="row"><div class="grow"><div class="tiny muted">Aktuelle Forschung</div><div class="bold">${cur.name}</div></div><span class="small muted">${fmt(p.rpPerDay, 1)} FP/Tag</span></div>
      <div class="bar mt"><i style="width:${Math.min(100, Math.round((p.researchProgress / cur.cost) * 100))}%"></i></div>
      <div class="tiny muted mt">${fmt(p.researchProgress)} / ${fmt(cur.cost)} Forschungspunkte · mindestens ${cur.days} Tage (${p.researchDays} vergangen)</div>`
      : `<div class="row">${icon('research', 20, 'acc')}<div class="grow small">Keine laufende Forschung – wähle eine Technologie. (${fmt(p.rpPerDay, 1)} FP/Tag)</div></div>`}</div>
    <div class="small muted mt">${techCount(p)} von ${TECHS.length} Technologien erforscht${apTag(v, 'research')}</div>
    <div class="list mt">${list.map((t) => {
      const done = !!p.techs[t.id];
      const active = p.researching === t.id;
      const can = canResearch(p.techs, t.id);
      const reqs = t.req.filter((r) => !p.techs[r]).map((r) => TECHS[r].name);
      return `<div class="tech ${done ? 'done' : active ? 'active' : can ? '' : 'locked'}" ${can && !active ? `data-act="res" data-t="${t.id}"` : ''}>
        <div class="row"><div class="grow"><div class="t-name">${done ? icon('check', 14, 'pos') + ' ' : ''}${t.name}</div><div class="t-desc">${t.desc}</div>
        ${!done && reqs.length ? `<div class="tiny neg">Benötigt: ${reqs.join(', ')}</div>` : ''}</div>
        <div class="tiny muted center">${done ? 'Erforscht' : active ? 'Läuft' : `${fmt(t.cost * costMul)} FP<br>${t.days} Tage`}</div></div></div>`;
    }).join('')}</div>`;
  h.res = (e) => v.exec({ t: 'research', n: pl, tech: +e.dataset.t! });
}

// ---------------- Übersicht ----------------
function overview(v: GameView, body: HTMLElement, h: H) {
  const s = v.s, p = v.pl, pl = s.player;
  if (v.panelTab === 0) {
    const ranking = s.nations.filter((n) => n.alive).map((n) => ({ n, sc: score(s, n) })).sort((a, b) => b.sc - a.sc);
    const myRank = ranking.findIndex((r) => r.n.id === pl) + 1;
    body.innerHTML = `${p ? `<div class="card row">${flagImg(p.flag, 36, 24)}<div class="grow"><div class="bold">${esc(p.name)}</div><div class="small muted">Platz ${myRank || '–'} von ${ranking.length} · ${fmt(score(s, p))} Punkte</div></div></div>` : ''}
      <table class="table mt"><tr><th>#</th><th>Nation</th><th>Felder</th><th>Macht</th><th>Punkte</th></tr>
      ${ranking.slice(0, 40).map((r, i) => `<tr class="${r.n.id === pl ? 'me' : ''}" data-act="nat" data-n="${r.n.id}" style="cursor:pointer"><td>${i + 1}</td><td>${flagImg(r.n.flag, 18, 12)} ${esc(r.n.name)}</td><td>${fmt(r.n.cells)}</td><td>${pl < 0 || isVisible(s, pl, r.n.id) ? fmt(r.n.power) : '?'}</td><td>${fmt(r.sc)}</td></tr>`).join('')}</table>`;
    h.nat = (e) => { const id = +e.dataset.n!; if (id === pl) return; v.openPanel('diplomacy', 0, id); };
  } else if (v.panelTab === 1) {
    const ms = s.missions;
    body.innerHTML = ms.length ? `<div class="list">${ms.slice().reverse().slice(0, 12).map((m) => {
      const pct = Math.max(0, Math.min(100, Math.round(((m.progress - m.base) / Math.max(1, m.target - m.base)) * 100)));
      const rw = Object.entries(m.reward).map(([k, x]) => `${{ money: 'Geld', research: 'Forschung', stability: 'Stabilität', manpower: 'Rekrutierung' }[k] ?? k} +${fmt(x as number)}`).join(', ');
      return `<div class="card ${m.done ? 'sel' : ''}" style="${m.failed ? 'opacity:.5' : ''}"><div class="row">${icon(m.done ? 'check' : m.failed ? 'close' : 'target', 20, m.done ? 'pos' : m.failed ? 'neg' : 'acc')}<div class="grow"><div class="bold small">${esc(m.title)}</div><div class="tiny muted">${esc(m.desc)}</div></div></div>
        ${!m.done && !m.failed ? `<div class="bar mt"><i style="width:${pct}%"></i></div><div class="tiny muted mt">${pct} % · bis ${dayToDate(m.until)}</div>` : `<div class="tiny mt ${m.done ? 'pos' : 'neg'}">${m.done ? 'Erfüllt' : 'Gescheitert'}</div>`}
        <div class="tiny gold">Belohnung: ${rw}</div></div>`;
    }).join('')}</div>` : '<div class="muted small">Missionen erscheinen im Laufe der Partie (höchstens drei gleichzeitig).</div>';
  } else if (v.panelTab === 2) {
    const flt = v.panelArg?.newsFilter ?? 'all';
    const items = s.news.slice().reverse().filter((n) => flt === 'all' || (flt === 'me' ? (p && (n.nation === pl || n.text.includes(p.name))) : n.kind === flt));
    body.innerHTML = `<div class="seg" data-seg="nf">${[['all', 'Alle'], ['me', 'Eigene'], ['war', 'Krieg'], ['ally', 'Bündnisse'], ['event', 'Ereignisse']].map(([k, l]) => `<button class="${flt === k ? 'on' : ''}" data-v="${k}">${l}</button>`).join('')}</div>
      <div class="list mt">${items.slice(0, 80).map((n) => `<div class="queue-item">${icon(n.kind === 'war' ? 'attack' : n.kind === 'ally' ? 'handshake' : n.kind === 'capital' ? 'crown' : n.kind === 'elim' ? 'skull' : n.kind === 'event' ? 'bell' : n.kind === 'econ' ? 'economy' : n.kind === 'mission' ? 'target' : 'news', 16, n.kind === 'war' || n.kind === 'capital' ? 'neg' : n.kind === 'ally' || n.kind === 'peace' ? 'pos' : 'muted')}<span class="grow small">${esc(n.text)}</span><span class="tiny dim">${dayToDate(n.day)}</span></div>`).join('') || '<div class="muted small">Keine Nachrichten.</div>'}</div>`;
    body.querySelector('[data-seg=nf]')!.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest('button'); if (!b) return; v.panelArg = { ...(v.panelArg ?? {}), newsFilter: b.dataset.v }; audio.play('click'); v.refreshPanel(true, true); });
  } else if (v.panelTab === 3) {
    const land = Math.max(1, s.map.landCells);
    const live = s.nations.filter((n) => n.alive);
    const rows = s.config.victory.map((k) => {
      let pct = 0, txt = '';
      if (!p) return `<div class="card"><div class="bold small">${VICTORY_NAMES[k]}</div></div>`;
      if (k === 'domination') { pct = p.cells / (land * 0.8); txt = `${fmt((p.cells / land) * 100, 1)} % von 80 % der Landfläche`; }
      if (k === 'total' || k === 'last') { const others = live.length - 1; pct = 1 - others / Math.max(1, s.nations.filter((n) => n.wave === undefined).length - 1); txt = `${others} Nationen verbleibend`; }
      if (k === 'capitals') { const caps = s.nations.filter((n) => n.originalCapital >= 0 && n.id !== pl && !n.wave); const own = caps.filter((n) => s.owner[n.originalCapital] === pl).length; pct = own / Math.max(1, caps.length); txt = `${own} / ${caps.length} Hauptstädte`; }
      if (k === 'economic') { pct = s.ecoStreak / 30; let tot = 0; for (const n of live) tot += n.econSum; txt = `Wirtschaftsanteil ${fmt((p.econSum / Math.max(1, tot)) * 100, 1)} % (nötig 45 %) · ${s.ecoStreak}/30 Tage`; }
      if (k === 'science') { pct = techCount(p) / TECHS.length; txt = `${techCount(p)} / ${TECHS.length} Technologien`; }
      if (k === 'alliance') { let c = p.cells; for (const n of live) if (relOf(s, pl, n.id) === Rel.ALLIANCE) c += n.cells; pct = c / (land * 0.8); txt = `Bündnis kontrolliert ${fmt((c / land) * 100, 1)} % (nötig 80 %)`; }
      if (k === 'score') { const rounds = s.config.mode === 'turns' ? s.turn.round - 1 : Math.floor(s.day / 10); pct = s.config.timeLimitMin ? s.playTimeSec / (s.config.timeLimitMin * 60) : rounds / s.config.scoreRounds; txt = s.config.timeLimitMin ? `${Math.floor(s.playTimeSec / 60)}:${String(Math.floor(s.playTimeSec % 60)).padStart(2, '0')} von ${s.config.timeLimitMin}:00 min` : `${rounds} / ${s.config.scoreRounds} ${s.config.mode === 'turns' ? 'Runden' : 'Wertungsabschnitte (10 Tage)'}`; }
      if (k === 'waves') { pct = s.survivalWave / 10; txt = `Welle ${s.survivalWave} / 10 · nächste Welle ${s.config.mode === 'turns' ? 'in ' + (5 - ((s.turn.round - 1) % 5)) + ' Runden' : 'am ' + dayToDate(s.nextWaveDay)}`; }
      if (k === 'endless') { pct = 0; txt = 'Kein Sieg – spiele, solange du willst.'; }
      return `<div class="card"><div class="bold small">${VICTORY_NAMES[k]}</div><div class="bar mt"><i style="width:${Math.max(0, Math.min(100, pct * 100))}%"></i></div><div class="tiny muted mt">${txt}</div></div>`;
    });
    body.innerHTML = `<div class="list">${rows.join('')}</div><div class="tiny muted mt">Der Größte gewinnt nicht automatisch: Koalitionen, Kriegsmüdigkeit, Aufstände und Versorgung bremsen übergroße Reiche.</div>`;
  } else {
    const st = s.stats;
    body.innerHTML = `<div class="card kv">
      <span>Spieltag</span><span>${fmt(s.day)} (${dayToDate(s.day)})</span>
      ${s.config.mode === 'turns' ? `<span>Runde</span><span>${s.turn.round}</span>` : ''}
      <span>Spielzeit</span><span>${Math.floor(s.playTimeSec / 60)} min</span>
      ${p ? `<span>Startgebiet → aktuell</span><span>${fmt(p.startCells)} → ${fmt(p.cells)} (max. ${fmt(p.peakCells)})</span>
      <span>Eroberte Städte</span><span>${st.citiesTaken}</span><span>Eroberte Hauptstädte</span><span>${st.capitalsTaken}</span>
      <span>Eigene Verluste</span><span>${fmtTroops(p.lostUnits)}</span><span>Feindliche Verluste</span><span>${fmtTroops(p.killedUnits)}</span>
      <span>Erklärte Kriege</span><span>${st.warsDeclared}</span><span>Bündnisse</span><span>${st.alliancesMade}</span>
      <span>Seelandungen</span><span>${st.navalLandings}</span><span>Kesselschlachten</span><span>${st.pocketsCaptured}</span>
      <span>Rekrutierte Einheiten</span><span>${fmt(st.unitsRecruited)}</span><span>Bauaufträge</span><span>${st.buildingsBuilt}</span>
      <span>Technologien</span><span>${st.techsResearched}</span><span>Ereignisse</span><span>${st.eventsSeen}</span><span>Missionen erfüllt</span><span>${st.missionsDone}</span>` : ''}
      <span>Lebende Nationen</span><span>${s.nations.filter((n) => n.alive).length}</span>
    </div><button class="btn block mt" data-act="tl">${icon('timelapse', 18)}Zeitraffer ansehen</button>`;
    h.tl = () => v.openTimelapse();
  }
}

// ---------------- Sandbox ----------------
function sandbox(v: GameView, body: HTMLElement, h: H) {
  const s = v.s;
  const st = (v.panelArg ??= {}).sb ??= { nation: s.player >= 0 ? s.player : 0, size: 3, a: 0, b: 1 };
  const opts = (sel: number, neutral = false) => (neutral ? `<option value="-1" ${sel === -1 ? 'selected' : ''}>Neutral</option>` : '') + s.nations.filter((n) => n.wave === undefined).map((n) => `<option value="${n.id}" ${sel === n.id ? 'selected' : ''}>${esc(n.name)}${n.alive ? '' : ' (ausgelöscht)'}</option>`).join('');
  if (v.panelTab === 0) {
    body.innerHTML = `
      <label class="field">Nation<select id="sbn">${opts(st.nation, true)}</select></label>
      <label class="field mt">Pinselgröße: <b id="sbsv">${st.size}</b><input type="range" min="1" max="8" value="${st.size}" id="sbs"></label>
      <button class="btn primary block mt" data-act="brush">${icon('sandbox', 18)}Grenzen malen</button>
      <div class="tiny muted mt">Ziehe mit dem Finger über die Karte, um Gebiete zuzuweisen. Tippe auf den Hinweis oben, um den Pinsel zu beenden.</div>`;
    body.querySelector<HTMLSelectElement>('#sbn')!.addEventListener('change', (e) => { st.nation = +(e.target as HTMLSelectElement).value; });
    const sz = body.querySelector<HTMLInputElement>('#sbs')!;
    sz.addEventListener('input', () => { st.size = +sz.value; body.querySelector('#sbsv')!.textContent = sz.value; });
    h.brush = () => v.startPlacing({ kind: 'brush', nation: st.nation, size: st.size }, `Pinsel: ${st.nation >= 0 ? s.nations[st.nation].name : 'Neutral'} – über die Karte ziehen`);
  } else if (v.panelTab === 1) {
    const n = s.nations[Math.max(0, st.nation)];
    body.innerHTML = `
      <label class="field">Nation<select id="sbn">${opts(Math.max(0, st.nation))}</select></label>
      <div class="card kv mt"><span>Geld</span><span>${fmt(n.money)}</span><span>Armee</span><span>${fmtTroops(unitCount(n.units))}</span><span>Rekrutierung</span><span>${fmt(n.manpower)}</span><span>Stabilität</span><span>${fmt(n.stability)}</span></div>
      <div class="grid2 mt">
        <button class="btn" data-act="res" data-k="m1">+500 Geld</button><button class="btn" data-act="res" data-k="m2">+5.000 Geld</button>
        <button class="btn" data-act="res" data-k="inf">+20 Infanterie</button><button class="btn" data-act="res" data-k="tank">+10 Panzer</button>
        <button class="btn" data-act="res" data-k="air">+5 Luftstreitkräfte</button><button class="btn" data-act="res" data-k="man">+100 Rekrutierung</button>
        <button class="btn" data-act="res" data-k="stab">Stabilität 100</button><button class="btn" data-act="res" data-k="tech">Forschung abschließen</button>
        <button class="btn" data-act="res" data-k="fort">Festungen an Grenzen</button><button class="btn danger" data-act="res" data-k="zero">Armee auflösen</button>
      </div>`;
    body.querySelector<HTMLSelectElement>('#sbn')!.addEventListener('change', (e) => { st.nation = +(e.target as HTMLSelectElement).value; v.refreshPanel(true); });
    h.res = (e) => {
      const k = e.dataset.k!;
      if (k === 'm1') n.money += 500; if (k === 'm2') n.money += 5000;
      if (k === 'inf') n.units[0] += 20; if (k === 'tank') n.units[1] += 10; if (k === 'air') n.units[3] += 5;
      if (k === 'man') n.manpower += 100; if (k === 'stab') n.stability = 100;
      if (k === 'zero') n.units.fill(0);
      if (k === 'tech' && n.researching >= 0) { n.researchProgress = TECHS[n.researching].cost; n.researchDays = 999; }
      if (k === 'fort') {
        const w = s.map.w;
        let placed = 0;
        for (const c of s.land) {
          if (placed >= 6 || s.owner[c] !== n.id || s.bAt[c]) continue;
          const x = c % w;
          const nb = [c - 1, c + 1, c - w, c + w].some((q) => q >= 0 && q < s.owner.length && s.owner[q] >= -1 && s.owner[q] !== n.id && (x > 0 || q !== c - 1));
          if (nb && (c * 2654435761 >>> 26) % 7 === 0) { s.buildings.push({ id: s.nextId++, type: 8, level: 3, cell: c, owner: n.id, build: 0 }); placed++; }
        }
        const idx = s.bAt; idx.fill(0); s.buildings.forEach((b, i) => { idx[b.cell] = i + 1; });
        computeFortField(s);
        toast(`${placed} Festungen errichtet.`, 'good', 'fort');
      }
      audio.play('coin'); v.refreshPanel(true); v.updateHud();
    };
  } else if (v.panelTab === 2) {
    body.innerHTML = `
      <label class="field">Nation A<select id="sba">${opts(st.a)}</select></label>
      <label class="field mt">Nation B<select id="sbb">${opts(st.b)}</select></label>
      <div class="small muted mt">Aktuell: ${['Frieden', 'Krieg', 'Bündnis', 'Nichtangriffspakt', 'Waffenstillstand'][relOf(s, st.a, st.b)]}</div>
      <div class="grid2 mt">
        <button class="btn danger" data-act="rel" data-k="war">Krieg</button><button class="btn" data-act="rel" data-k="peace">Frieden</button>
        <button class="btn good" data-act="rel" data-k="ally">Bündnis</button><button class="btn" data-act="rel" data-k="nap">Nichtangriffspakt</button>
      </div>
      <button class="btn block mt" data-act="allpeace">Weltfrieden (alle Kriege beenden)</button>`;
    body.querySelector<HTMLSelectElement>('#sba')!.addEventListener('change', (e) => { st.a = +(e.target as HTMLSelectElement).value; v.refreshPanel(true); });
    body.querySelector<HTMLSelectElement>('#sbb')!.addEventListener('change', (e) => { st.b = +(e.target as HTMLSelectElement).value; v.refreshPanel(true); });
    h.rel = (e) => {
      if (st.a === st.b) { toast('Bitte zwei verschiedene Nationen wählen.', '', 'info'); return; }
      const k = e.dataset.k!;
      if (k === 'war') declareWar(s, st.a, st.b, true);
      if (k === 'peace') makePeace(s, st.a, st.b);
      if (k === 'ally') { if (relOf(s, st.a, st.b) === Rel.WAR) makePeace(s, st.a, st.b); setRel(s, st.a, st.b, Rel.ALLIANCE); }
      if (k === 'nap') { if (relOf(s, st.a, st.b) === Rel.WAR) makePeace(s, st.a, st.b); setRel(s, st.a, st.b, Rel.NAP, s.day + 60); }
      audio.play('success'); v.refreshPanel(true);
    };
    h.allpeace = () => { for (let a = 0; a < s.nations.length; a++) for (let b = a + 1; b < s.nations.length; b++) if (relOf(s, a, b) === Rel.WAR) makePeace(s, a, b); toast('Alle Kriege beendet.', 'good', 'handshake'); v.refreshPanel(true); };
  } else {
    const p = v.pl;
    body.innerHTML = `
      ${p ? `<label class="toggle"><span>KI steuert ${esc(p.name)}<br><span class="small muted">KI gegen KI – du schaust zu</span></span><input type="checkbox" id="aictl" ${!p.isPlayer ? 'checked' : ''}><span class="sw"></span></label>` : '<div class="small muted">Beobachtermodus: Alle Nationen werden von der KI gesteuert.</div>'}
      <button class="btn block mt" data-act="recalc">Grenzen & Versorgung neu berechnen</button>
      <button class="btn primary block mt" data-act="scen">${icon('save', 18)}Als Szenario speichern</button>
      <div class="tiny muted mt">Szenarien erscheinen unter „Gespeicherte Spiele“ und können exportiert und geteilt werden.</div>`;
    body.querySelector<HTMLInputElement>('#aictl')?.addEventListener('change', (e) => { if (p) { p.isPlayer = !(e.target as HTMLInputElement).checked; p.aiNext = s.tick; toast(p.isPlayer ? 'Du steuerst wieder selbst.' : 'Die KI übernimmt.', '', 'info'); } });
    h.recalc = () => { computeBorders(s); computeSupply(s); v.r.overlayDirtyAll = true; toast('Neu berechnet.', 'good', 'check'); };
    h.scen = () => saveSlotModal(v.app, () => ({ s: v.s, pristine: v.pristine }), 'scenario');
  }
}

void CMD_NAMES; void buildingCost;
