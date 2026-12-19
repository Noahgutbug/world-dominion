import { F_OIL, TRAITS } from './defs';
import { addMod, addOpinion, atWar, news, rand, randInt } from './state';
import { setOwner } from './derived';
import type { GameState, Nation } from './types';

interface Choice { label: string; desc: string; apply: (s: GameState, n: Nation) => void }
interface EventDef { title: string; text: (s: GameState, n: Nation) => string; cond?: (s: GameState, n: Nation) => boolean; choices: Choice[]; global?: string }

const money = (n: Nation, f: number) => Math.round(Math.max(30, Math.abs(n.income) * f + 20));
const atWarAny = (s: GameState, n: Nation) => s.nations.some((o) => o.id !== n.id && o.alive && atWar(s, n.id, o.id));
const randomOwnCells = (s: GameState, n: Nation, k: number) => {
  const out: number[] = [];
  for (let t = 0; t < 4000 && out.length < k; t++) { const c = randInt(s, s.owner.length); if (s.owner[c] === n.id) out.push(c); }
  return out;
};
const neighborNation = (s: GameState, n: Nation): Nation | null => {
  const nn = s.nations.length;
  const cand = s.nations.filter((o) => o.alive && o.id !== n.id && s.border[n.id * (nn + 1) + o.id] > 0);
  return cand.length ? cand[randInt(s, cand.length)] : null;
};

export const EVENTS: EventDef[] = [
  { title: 'Wirtschaftskrise', text: (s, n) => `Eine Bankenpleite erschüttert die Wirtschaft von ${n.name}.`, global: 'Eine Wirtschaftskrise erschüttert {n}.',
    choices: [
      { label: 'Sparprogramm', desc: '−10 % Einnahmen (30 Tage), −4 Stabilität', apply: (s, n) => { addMod(s, n, 'income', -0.1, 30, 'Sparprogramm'); n.stability -= 4; } },
      { label: 'Konjunkturpaket', desc: 'Kostet Geld, +3 Stabilität', apply: (s, n) => { n.money -= money(n, 8); n.stability += 3; } },
      { label: 'Abwarten', desc: '−20 % Einnahmen (30 Tage)', apply: (s, n) => addMod(s, n, 'income', -0.2, 30, 'Krise') },
    ] },
  { title: 'Rohstoffboom', text: (s, n) => `Die Rohstoffpreise steigen – ${n.name} profitiert.`,
    choices: [
      { label: 'Gewinne einstreichen', desc: '+Geld und +Öl', apply: (s, n) => { n.money += money(n, 10); n.oil += 60; } },
      { label: 'In Industrie investieren', desc: '+12 % Industrie (60 Tage)', apply: (s, n) => addMod(s, n, 'industry', 0.12, 60, 'Rohstoffboom') },
    ] },
  { title: 'Wissenschaftlicher Durchbruch', text: (s, n) => `Forscher in ${n.name} melden einen Durchbruch.`,
    choices: [
      { label: 'Zivile Forschung', desc: '+Forschungspunkte', apply: (s, n) => { n.research += Math.max(40, n.rpPerDay * 15); } },
      { label: 'Militärische Nutzung', desc: '+6 % Angriff (60 Tage)', apply: (s, n) => addMod(s, n, 'attack', 0.06, 60, 'Durchbruch') },
    ] },
  { title: 'Naturkatastrophe', text: (s, n) => `Ein schweres Erdbeben trifft ${n.name}.`, global: 'Eine Naturkatastrophe trifft {n}.',
    choices: [
      { label: 'Hilfe leisten', desc: 'Kostet Geld, +4 Stabilität', apply: (s, n) => { n.money -= money(n, 6); n.stability += 4; for (const c of randomOwnCells(s, n, 12)) s.pop[c] *= 0.85; } },
      { label: 'Nur das Nötigste', desc: '−8 Stabilität, Bevölkerungsverluste', apply: (s, n) => { n.stability -= 8; for (const c of randomOwnCells(s, n, 30)) s.pop[c] *= 0.7; } },
    ] },
  { title: 'Energieknappheit', text: (s, n) => `Kraftwerksausfälle führen in ${n.name} zu Engpässen.`,
    choices: [
      { label: 'Notimporte', desc: 'Kostet Geld', apply: (s, n) => { n.money -= money(n, 5); } },
      { label: 'Rationierung', desc: '−30 % Energie (30 Tage)', apply: (s, n) => addMod(s, n, 'energy', -0.3, 30, 'Rationierung') },
    ] },
  { title: 'Generalstreik', text: (s, n) => `Gewerkschaften legen in ${n.name} die Fabriken lahm.`,
    choices: [
      { label: 'Löhne erhöhen', desc: 'Kostet Geld, +3 Stabilität', apply: (s, n) => { n.money -= money(n, 5); n.stability += 3; } },
      { label: 'Hart durchgreifen', desc: '−6 Stabilität, −5 Ansehen', apply: (s, n) => { n.stability -= 6; n.reputation -= 5; } },
      { label: 'Aussitzen', desc: '−25 % Industrie (20 Tage)', apply: (s, n) => addMod(s, n, 'industry', -0.25, 20, 'Streik') },
    ] },
  { title: 'Regierungswechsel', text: (s, n) => `Nach Wahlen bildet ${n.name} eine neue Regierung. Welcher Kurs?`, global: 'Regierungswechsel in {n}.',
    choices: [
      { label: 'Reformkurs', desc: '+12 % Forschung (90 Tage)', apply: (s, n) => addMod(s, n, 'research', 0.12, 90, 'Reformkurs') },
      { label: 'Sicherheitskurs', desc: '+10 % Verteidigung (90 Tage)', apply: (s, n) => addMod(s, n, 'defense', 0.1, 90, 'Sicherheitskurs') },
      { label: 'Wirtschaftskurs', desc: '+8 % Einnahmen (90 Tage)', apply: (s, n) => addMod(s, n, 'income', 0.08, 90, 'Wirtschaftskurs') },
    ] },
  { title: 'Aufstand', text: (s, n) => `In den besetzten Gebieten von ${n.name} regt sich Widerstand.`, cond: (s, n) => n.resistShare > 0.08,
    choices: [
      { label: 'Truppen entsenden', desc: '−5 % Truppen, Widerstand sinkt', apply: (s, n) => { for (let i = 0; i < n.units.length; i++) n.units[i] *= 0.95; for (let c = 0; c < s.owner.length; c++) if (s.owner[c] === n.id && s.resist[c] > 0) s.resist[c] = Math.max(0, s.resist[c] - 80); } },
      { label: 'Zugeständnisse', desc: 'Kostet Geld, +5 Stabilität', apply: (s, n) => { n.money -= money(n, 6); n.stability += 5; } },
      { label: 'Ignorieren', desc: 'Aufständische übernehmen einige Gebiete', apply: (s, n) => uprising(s, n, 18) },
    ] },
  { title: 'Bevölkerungsexplosion', text: (s, n) => `Die Geburtenrate in ${n.name} steigt stark an.`,
    choices: [
      { label: 'Wohnungsbau fördern', desc: 'Kostet Geld, +40 % Wachstum (90 Tage)', apply: (s, n) => { n.money -= money(n, 3); addMod(s, n, 'growth', 0.4, 90, 'Babyboom'); } },
      { label: 'Laufen lassen', desc: '+20 % Wachstum, −2 Stabilität', apply: (s, n) => { addMod(s, n, 'growth', 0.2, 90, 'Babyboom'); n.stability -= 2; } },
    ] },
  { title: 'Handelskonflikt', text: (s, n) => `Ein Handelspartner erhebt Strafzölle gegen ${n.name}.`,
    choices: [
      { label: 'Gegenzölle', desc: '+5 % Einnahmen (30 Tage), Beziehungen leiden', apply: (s, n) => { addMod(s, n, 'income', 0.05, 30, 'Zölle'); const o = neighborNation(s, n); if (o) addOpinion(s, o.id, n.id, -20); } },
      { label: 'Nachgeben', desc: '−6 % Einnahmen (30 Tage), bessere Beziehungen', apply: (s, n) => { addMod(s, n, 'income', -0.06, 30, 'Zölle'); const o = neighborNation(s, n); if (o) addOpinion(s, o.id, n.id, 15); } },
    ] },
  { title: 'Neues Rohstoffvorkommen', text: (s, n) => `Geologen entdecken in ${n.name} neue Ölfelder.`,
    choices: [{ label: 'Erschließen', desc: 'Neue Ölfelder auf eigenem Gebiet', apply: (s, n) => { for (const c of randomOwnCells(s, n, 6)) s.map.flags[c] |= F_OIL; } }] },
  { title: 'Internationale Konferenz', text: (s, n) => `${n.name} wird zu einer Weltkonferenz eingeladen.`,
    choices: [
      { label: 'Teilnehmen', desc: 'Kostet Geld, alle Beziehungen +8', apply: (s, n) => { n.money -= money(n, 2); for (const o of s.nations) if (o.id !== n.id) addOpinion(s, o.id, n.id, 8); } },
      { label: 'Absagen', desc: '−3 Ansehen', apply: (s, n) => { n.reputation -= 3; } },
    ] },
  { title: 'Spionageskandal', text: (s, n) => `Agenten von ${n.name} wurden enttarnt.`,
    choices: [
      { label: 'Abstreiten', desc: '−10 Ansehen', apply: (s, n) => { n.reputation -= 10; } },
      { label: 'Entschädigung zahlen', desc: 'Kostet Geld', apply: (s, n) => { n.money -= money(n, 4); } },
    ] },
  { title: 'Freiwilligenwelle', text: (s, n) => `Tausende melden sich freiwillig zum Dienst in ${n.name}.`,
    choices: [{ label: 'Willkommen', desc: '+Rekrutierungskapazität', apply: (s, n) => { n.manpower = Math.min(n.manpowerCap * 1.2, n.manpower + n.manpowerCap * 0.25); } }] },
  { title: 'Rekordernte', text: (s, n) => `Eine Rekordernte füllt die Speicher von ${n.name}.`,
    choices: [{ label: 'Hervorragend', desc: '+Geld, +3 Stabilität', apply: (s, n) => { n.money += money(n, 4); n.stability += 3; } }] },
  { title: 'Dürre', text: (s, n) => `Eine Dürre trifft die Landwirtschaft von ${n.name}.`,
    choices: [
      { label: 'Hilfsprogramm', desc: 'Kostet Geld', apply: (s, n) => { n.money -= money(n, 4); } },
      { label: 'Durchhalten', desc: '−10 % Einnahmen (40 Tage), −3 Stabilität', apply: (s, n) => { addMod(s, n, 'income', -0.1, 40, 'Dürre'); n.stability -= 3; } },
    ] },
  { title: 'Technologietransfer', text: (s, n) => `Ein ausländischer Konzern bietet ${n.name} Technologie an.`,
    choices: [
      { label: 'Kaufen', desc: 'Kostet Geld, +Forschung', apply: (s, n) => { n.money -= money(n, 5); n.research += Math.max(50, n.rpPerDay * 20); } },
      { label: 'Ablehnen', desc: 'Nichts passiert', apply: () => {} },
    ] },
  { title: 'Putschgerüchte', text: (s, n) => `Offiziere in ${n.name} sollen einen Umsturz planen.`, cond: (s, n) => n.stability < 45,
    choices: [
      { label: 'Säuberung', desc: '−10 % Angriff (30 Tage), +10 Stabilität', apply: (s, n) => { addMod(s, n, 'attack', -0.1, 30, 'Säuberung'); n.stability += 10; } },
      { label: 'Ignorieren', desc: '−10 Stabilität', apply: (s, n) => { n.stability -= 10; } },
    ] },
  { title: 'Börsenhausse', text: (s, n) => `Die Börse in ${n.name} erreicht Rekordstände.`,
    choices: [{ label: 'Steuern abschöpfen', desc: '+Geld', apply: (s, n) => { n.money += money(n, 6); } }] },
  { title: 'Pandemie', text: (s, n) => `Eine Krankheit breitet sich in ${n.name} aus.`, global: 'Eine Pandemie breitet sich in {n} aus.',
    choices: [
      { label: 'Lockdown', desc: '−15 % Einnahmen (30 Tage)', apply: (s, n) => addMod(s, n, 'income', -0.15, 30, 'Lockdown') },
      { label: 'Offen bleiben', desc: '−8 Stabilität, −20 % Rekrutierung (60 Tage)', apply: (s, n) => { n.stability -= 8; addMod(s, n, 'manpower', -0.2, 60, 'Pandemie'); } },
    ] },
  { title: 'Flüchtlingswelle', text: (s, n) => `Flüchtlinge aus Kriegsgebieten erreichen ${n.name}.`,
    choices: [
      { label: 'Aufnehmen', desc: '+Rekrutierung, −3 Stabilität, +5 Ansehen', apply: (s, n) => { n.manpower += n.manpowerCap * 0.1; n.stability -= 3; n.reputation += 5; } },
      { label: 'Grenzen schließen', desc: '−5 Ansehen', apply: (s, n) => { n.reputation -= 5; } },
    ] },
  { title: 'Infrastrukturprogramm', text: (s, n) => `Ingenieure schlagen ein großes Bauprogramm für ${n.name} vor.`,
    choices: [
      { label: 'Straßen und Bahn', desc: 'Kostet Geld, +10 % Tempo (120 Tage)', apply: (s, n) => { n.money -= money(n, 5); addMod(s, n, 'speed', 0.1, 120, 'Infrastruktur'); } },
      { label: 'Versorgungsnetz', desc: 'Kostet Geld, +25 % Versorgung (120 Tage)', apply: (s, n) => { n.money -= money(n, 5); addMod(s, n, 'supply', 0.25, 120, 'Infrastruktur'); } },
      { label: 'Verschieben', desc: 'Nichts passiert', apply: () => {} },
    ] },
  { title: 'Korruptionsskandal', text: (s, n) => `Minister in ${n.name} sollen Gelder veruntreut haben.`,
    choices: [
      { label: 'Aufklären', desc: '−6 Stabilität, +4 Ansehen', apply: (s, n) => { n.stability -= 6; n.reputation += 4; } },
      { label: 'Vertuschen', desc: 'Kostet Geld, −4 Ansehen', apply: (s, n) => { n.money -= money(n, 3); n.reputation -= 4; } },
    ] },
  { title: 'Nationalfeiertag', text: (s, n) => `${n.name} feiert ein großes Jubiläum.`,
    choices: [{ label: 'Feiern', desc: '+5 Stabilität', apply: (s, n) => { n.stability += 5; } }] },
  { title: 'Ölpreisschock', text: (s, n) => `Der Ölpreis explodiert.`, global: 'Ein Ölpreisschock trifft {n}.',
    choices: [
      { label: 'Reserven freigeben', desc: '−50 % Ölvorrat, +Geld', apply: (s, n) => { n.money += n.oil * 0.4; n.oil *= 0.5; } },
      { label: 'Reserven halten', desc: '−8 % Einnahmen (30 Tage)', apply: (s, n) => addMod(s, n, 'income', -0.08, 30, 'Ölschock') },
    ] },
  { title: 'Genialer Erfinder', text: (s, n) => `Eine Erfinderin aus ${n.name} beschleunigt die laufende Forschung.`, cond: (s, n) => n.researching >= 0,
    choices: [{ label: 'Fördern', desc: 'Laufende Forschung macht einen Sprung', apply: (s, n) => { n.research += Math.max(30, n.rpPerDay * 12); } }] },
  { title: 'Waffenexport-Anfrage', text: (s, n) => `Ein ausländischer Käufer möchte Waffen aus ${n.name} kaufen.`,
    choices: [
      { label: 'Verkaufen', desc: '−8 % Truppen, +Geld', apply: (s, n) => { let v = 0; for (let i = 0; i < n.units.length; i++) { v += n.units[i] * 0.08; n.units[i] *= 0.92; } n.money += v * 9; } },
      { label: 'Ablehnen', desc: 'Nichts passiert', apply: () => {} },
    ] },
  { title: 'Grenzzwischenfall', text: (s, n) => `Schüsse an der Grenze von ${n.name} sorgen für Spannungen.`, cond: (s, n) => !!neighborNation(s, n),
    choices: [
      { label: 'Entschuldigung fordern', desc: 'Beziehungen zum Nachbarn −20', apply: (s, n) => { const o = neighborNation(s, n); if (o) { addOpinion(s, n.id, o.id, -20); addOpinion(s, o.id, n.id, -20); } } },
      { label: 'Deeskalieren', desc: '−2 Stabilität', apply: (s, n) => { n.stability -= 2; } },
    ] },
  { title: 'Reformbewegung', text: (s, n) => `Demonstranten fordern in ${n.name} niedrigere Steuern.`, cond: (s, n) => n.tax > 0.3,
    choices: [
      { label: 'Steuern senken', desc: 'Steuersatz −5 %, +6 Stabilität', apply: (s, n) => { n.tax = Math.max(0.05, n.tax - 0.05); n.stability += 6; } },
      { label: 'Standhaft bleiben', desc: '−7 Stabilität', apply: (s, n) => { n.stability -= 7; } },
    ] },
  { title: 'Hafenerweiterung', text: (s, n) => `Reeder wollen die Häfen von ${n.name} ausbauen.`, cond: (s, n) => n.hasPort,
    choices: [{ label: 'Zustimmen', desc: 'Kostet Geld, +15 % Handel (90 Tage)', apply: (s, n) => { n.money -= money(n, 3); addMod(s, n, 'trade', 0.15, 90, 'Hafenerweiterung'); } }] },
  { title: 'Kriegsanleihen', text: (s, n) => `Der Krieg muss finanziert werden.`, cond: (s, n) => atWarAny(s, n),
    choices: [
      { label: 'Anleihen ausgeben', desc: '+Geld, +5 Kriegsmüdigkeit', apply: (s, n) => { n.money += money(n, 8); n.weariness += 5; } },
      { label: 'Steuern erhöhen', desc: 'Steuersatz +5 %', apply: (s, n) => { n.tax = Math.min(0.5, n.tax + 0.05); } },
    ] },
  { title: 'Friedensbewegung', text: (s, n) => `Massenproteste in ${n.name} fordern ein Ende des Krieges.`, cond: (s, n) => atWarAny(s, n) && n.weariness > 30,
    choices: [
      { label: 'Zugeständnisse', desc: '−10 Kriegsmüdigkeit, −5 % Angriff (30 Tage)', apply: (s, n) => { n.weariness = Math.max(0, n.weariness - 10); addMod(s, n, 'attack', -0.05, 30, 'Proteste'); } },
      { label: 'Propaganda', desc: 'Kostet Geld, −6 Kriegsmüdigkeit', apply: (s, n) => { n.money -= money(n, 3); n.weariness = Math.max(0, n.weariness - 6); } },
    ] },
  { title: 'Goldfund', text: (s, n) => `In den Bergen von ${n.name} wurde Gold gefunden.`,
    choices: [{ label: 'Abbauen', desc: '+Geld', apply: (s, n) => { n.money += money(n, 7); } }] },
  { title: 'Cyberangriff', text: (s, n) => `Hacker greifen die Netze von ${n.name} an.`,
    choices: [
      { label: 'Abwehr verstärken', desc: 'Kostet Geld', apply: (s, n) => { n.money -= money(n, 3); } },
      { label: 'Schaden hinnehmen', desc: '−Forschungspunkte', apply: (s, n) => { n.research = Math.max(0, n.research - n.rpPerDay * 10); } },
    ] },
  { title: 'Olympische Spiele', text: (s, n) => `${n.name} darf die Olympischen Spiele ausrichten.`,
    choices: [
      { label: 'Ausrichten', desc: 'Kostet Geld, +8 Ansehen, +4 Stabilität', apply: (s, n) => { n.money -= money(n, 6); n.reputation += 8; n.stability += 4; } },
      { label: 'Verzichten', desc: 'Nichts passiert', apply: () => {} },
    ] },
];

function uprising(s: GameState, n: Nation, size: number) {
  const { w, h } = s.map;
  let start = -1;
  for (let t = 0; t < 3000; t++) { const c = randInt(s, s.owner.length); if (s.owner[c] === n.id && s.resist[c] > 60 && c !== n.capital) { start = c; break; } }
  if (start < 0) return;
  const core = s.core[start];
  const to = core >= 0 && core !== n.id && s.nations[core]?.alive ? core : -1;
  const q = [start];
  let k = 0;
  for (let i = 0; i < q.length && k < size; i++) {
    const c = q[i];
    if (s.owner[c] !== n.id || c === n.capital) continue;
    setOwner(s, c, to);
    if (to < 0) s.neutralDef[c] = 90;
    k++;
    const x = c % w, y = (c / w) | 0;
    if (x > 0) q.push(c - 1); if (x < w - 1) q.push(c + 1); if (y > 0) q.push(c - w); if (y < h - 1) q.push(c + w);
  }
  news(s, `Aufstand in ${n.name}: ${k} Gebiete fallen ${to >= 0 ? 'an ' + s.nations[to].name : 'an Aufständische'}.`, 'war', n.id);
}

export { uprising };

/** Täglicher Ereigniswürfel */
export function rollEvents(s: GameState) {
  if (!s.config.events) return;
  for (const n of s.nations) {
    if (!n.alive) continue;
    const p = n.isPlayer ? 1 / 40 : 1 / 110;
    if (n.isPlayer && s.pendingEvents.some((e) => e.nation === n.id)) continue;
    if (n.isPlayer && s.day - s.lastEventDay < 18) continue;
    if (rand(s) >= p) continue;
    const pool = EVENTS.map((e, i) => i).filter((i) => !EVENTS[i].cond || EVENTS[i].cond!(s, n));
    if (!pool.length) continue;
    const def = pool[randInt(s, pool.length)];
    const ev = EVENTS[def];
    if (n.isPlayer) {
      s.lastEventDay = s.day;
      s.stats.eventsSeen++;
      s.pendingEvents.push({ id: s.nextId++, def, nation: n.id, day: s.day, title: ev.title, text: ev.text(s, n), choices: ev.choices.map((c) => ({ label: c.label, desc: c.desc })) });
    } else {
      // KI wählt: Persönlichkeit beeinflusst die Wahl
      const tr = TRAITS[n.personality];
      const idx = ev.choices.length === 1 ? 0 : Math.min(ev.choices.length - 1, Math.floor(rand(s) * ev.choices.length * (tr.chaos > 0.3 ? 1 : 0.8)));
      ev.choices[idx].apply(s, n);
      clampNation(n);
      if (ev.global && n.power > 200 && rand(s) < 0.5) news(s, ev.global.replace('{n}', n.name), 'event', n.id);
    }
  }
}

export function resolveEventChoice(s: GameState, id: number, choice: number) {
  const i = s.pendingEvents.findIndex((e) => e.id === id);
  if (i < 0) return { ok: false, msg: 'Ereignis nicht gefunden.' };
  const pe = s.pendingEvents[i];
  s.pendingEvents.splice(i, 1);
  const ev = EVENTS[pe.def];
  const c = ev.choices[Math.max(0, Math.min(ev.choices.length - 1, choice))];
  const n = s.nations[pe.nation];
  c.apply(s, n);
  clampNation(n);
  return { ok: true, msg: `${pe.title}: ${c.label}` };
}

export function clampNation(n: Nation) {
  n.stability = Math.max(0, Math.min(100, n.stability));
  n.reputation = Math.max(0, Math.min(100, n.reputation));
  n.weariness = Math.max(0, Math.min(100, n.weariness));
}
