import { BUILDINGS, F_COAST, NEUTRAL, TERRAIN_SPEED, UNITS, U_NAVY, U_TRANS, WATER, buildingCost, type AttackType } from './defs';
import { allied, atWar, mod, news, relOf, unitCount } from './state';
import { endAttack, findNearestOwned, landConnected, rawAttack, retreatAttack, seaDistance, startAttack } from './combat';
import { applyDiplo, aiEvaluate, applyPeace, declareWar, evaluatePeace, type PeaceTerms } from './diplomacy';
import { computeFortField, rebuildBuildingIndex, relocateCapital } from './derived';
import { canResearch, TECHS } from './techs';
import { resolveEventChoice } from './events';
import type { GameState } from './types';
import { Rel } from './types';

export type Command =
  | { t: 'attack'; n: number; cell: number; percent: number; atype: AttackType; tx?: number; ty?: number }
  | { t: 'reinforce'; n: number; attack: number; percent: number }
  | { t: 'retreat'; n: number; attack: number }
  | { t: 'cancel'; n: number; attack: number }
  | { t: 'recruit'; n: number; unit: number; count: number }
  | { t: 'build'; n: number; btype: number; cell: number }
  | { t: 'upgrade'; n: number; building: number }
  | { t: 'research'; n: number; tech: number }
  | { t: 'tax'; n: number; value: number }
  | { t: 'diplo'; n: number; target: number; kind: string; amount?: number }
  | { t: 'peace'; n: number; target: number; terms: PeaceTerms }
  | { t: 'defend'; n: number; target: number }
  | { t: 'moveCapital'; n: number; cell: number }
  | { t: 'foundCity'; n: number; cell: number }
  | { t: 'toggle'; n: number; key: 'autoEconomy' | 'autoArmy' | 'autoDefense'; value: boolean }
  | { t: 'event'; n: number; event: number; choice: number }
  | { t: 'offer'; n: number; offer: number; accept: boolean };

export interface CmdResult { ok: boolean; msg: string }

export const AP_COST: Record<Command['t'], number> = {
  attack: 2, reinforce: 1, retreat: 0, cancel: 0, recruit: 1, build: 1, upgrade: 1, research: 1, tax: 0,
  diplo: 1, peace: 1, defend: 1, moveCapital: 1, foundCity: 1, toggle: 0, event: 0, offer: 0,
};

export const CMD_NAMES: Record<Command['t'], string> = {
  attack: 'Angriff', reinforce: 'Verstärkung', retreat: 'Rückzug', cancel: 'Abbruch', recruit: 'Rekrutierung', build: 'Bau',
  upgrade: 'Ausbau', research: 'Forschung', tax: 'Steuern', diplo: 'Diplomatie', peace: 'Friedensangebot', defend: 'Verteidigung verstärken',
  moveCapital: 'Hauptstadt verlegen', foundCity: 'Stadt gründen', toggle: 'Einstellung', event: 'Ereignis', offer: 'Angebot',
};

export function recruitCost(s: GameState, n: number, unit: number, count: number) {
  const u = UNITS[unit];
  return { money: u.cost * count, man: u.man * count };
}

export function buildCostFor(s: GameState, n: number, type: number, level: number) {
  return Math.round(buildingCost(type, level) * (1 + mod(s.nations[n], 'buildCost')));
}

export const CITY_COST = 160;
export const CAPITAL_MOVE_COST = 120;

/** Prüft einen Angriffsbefehl und liefert Zielnation, Seeweg usw. */
export function analyzeAttack(s: GameState, n: number, cell: number) {
  const target = s.owner[cell];
  if (target === WATER) return { ok: false, msg: 'Auf Wasser kann nicht angegriffen werden.' } as const;
  if (target === n) return { ok: false, msg: 'Eigenes Gebiet.' } as const;
  if (target >= 0 && allied(s, n, target)) return { ok: false, msg: 'Verbündete können nicht angegriffen werden.' } as const;
  const needsWar = target >= 0 && !atWar(s, n, target);
  const rel = target >= 0 ? relOf(s, n, target) : Rel.WAR;
  const land = landConnected(s, n, target) && hasAdjacentFront(s, n, target, cell);
  let naval = false, dist = -1;
  if (!land) {
    if (!(s.map.flags[cell] & F_COAST)) return { ok: false, msg: 'Kein Landweg und das Ziel liegt nicht an der Küste.' } as const;
    const amphib = s.nations[n].techs[TECHS.findIndex((t) => t.special === 'amphib')];
    dist = seaDistance(s, n, cell, amphib ? 220 : 140);
    if (dist < 0) return { ok: false, msg: 'Kein Seeweg in Reichweite.' } as const;
    naval = true;
  }
  return { ok: true, msg: '', target, needsWar, rel, naval, dist } as const;
}

function hasAdjacentFront(s: GameState, n: number, target: number, _cell: number): boolean {
  const nn = s.nations.length;
  return s.border[n * (nn + 1) + (target < 0 ? nn : target)] > 0;
}

export function execCommand(s: GameState, cmd: Command): CmdResult {
  const nat = s.nations[cmd.n];
  if (!nat || !nat.alive) return { ok: false, msg: 'Nation existiert nicht mehr.' };
  switch (cmd.t) {
    case 'attack': {
      const an = analyzeAttack(s, cmd.n, cmd.cell);
      if (!an.ok) return { ok: false, msg: an.msg };
      const pct = Math.max(0.01, Math.min(1, cmd.percent));
      const units = nat.units.map((v, i) => {
        if (i === U_NAVY && !an.naval) return v * pct * 0.5; // Marine unterstützt nur an Küsten
        return v * pct;
      });
      if (an.naval) {
        const total = unitCount(units);
        const capacity = 25 + nat.units[U_TRANS] * 12 + nat.units[U_NAVY] * 6 + (nat.hasPort ? 30 : 0);
        if (total > capacity) {
          const f = capacity / total;
          for (let i = 0; i < units.length; i++) units[i] *= f;
        }
      }
      if (rawAttack(units) < 0.3) return { ok: false, msg: 'Zu wenige Truppen für einen Angriff.' };
      if (an.needsWar) {
        if (an.rel === Rel.ALLIANCE) return { ok: false, msg: 'Verbündete können nicht angegriffen werden.' };
        declareWar(s, cmd.n, an.target);
      }
      for (let i = 0; i < units.length; i++) nat.units[i] -= units[i];
      const w = s.map.w;
      const tx = cmd.tx ?? cmd.cell % w, ty = cmd.ty ?? ((cmd.cell / w) | 0);
      const transit = an.naval ? Math.max(5, Math.round(an.dist * 0.8)) : 0;
      startAttack(s, cmd.n, an.target, units, cmd.atype, tx, ty, an.naval, an.naval ? cmd.cell : -1, transit);
      return { ok: true, msg: an.naval ? `Seetransport gestartet (${transit} Ticks).` : 'Angriff gestartet.' };
    }
    case 'reinforce': {
      const a = s.attacks.find((x) => x.id === cmd.attack && x.attacker === cmd.n);
      if (!a || a.retreating > 0) return { ok: false, msg: 'Angriff nicht gefunden.' };
      const pct = Math.max(0.01, Math.min(1, cmd.percent));
      for (let i = 0; i < nat.units.length; i++) { const v = nat.units[i] * pct; nat.units[i] -= v; a.units[i] += v; }
      return { ok: true, msg: 'Verstärkung entsandt.' };
    }
    case 'retreat': {
      const a = s.attacks.find((x) => x.id === cmd.attack && x.attacker === cmd.n);
      if (!a) return { ok: false, msg: 'Angriff nicht gefunden.' };
      retreatAttack(s, a);
      return { ok: true, msg: 'Geordneter Rückzug: Truppen kehren in 2–3 Tagen vollständig zurück.' };
    }
    case 'cancel': {
      const a = s.attacks.find((x) => x.id === cmd.attack && x.attacker === cmd.n);
      if (!a) return { ok: false, msg: 'Angriff nicht gefunden.' };
      endAttack(s, a, a.cellsTaken === 0 && s.tick - (a.startDay * 10) < 20 ? 1 : 0.85);
      return { ok: true, msg: 'Angriff abgebrochen.' };
    }
    case 'recruit': {
      const count = Math.max(1, Math.round(cmd.count));
      const c = recruitCost(s, cmd.n, cmd.unit, count);
      if (nat.money < c.money) return { ok: false, msg: 'Nicht genug Geld.' };
      if (nat.manpower < c.man) return { ok: false, msg: 'Nicht genug Rekrutierungskapazität.' };
      if (cmd.unit === U_NAVY && !nat.hasPort) return { ok: false, msg: 'Marine benötigt einen Hafen.' };
      nat.money -= c.money;
      nat.manpower -= c.man;
      const total = UNITS[cmd.unit].time * count;
      nat.queue.push({ unit: cmd.unit, count, progress: 0, total });
      if (nat.isPlayer) s.stats.unitsRecruited += count;
      return { ok: true, msg: `${count} × ${UNITS[cmd.unit].name} in Ausbildung.` };
    }
    case 'build': {
      const c = cmd.cell;
      if (s.owner[c] !== cmd.n) return { ok: false, msg: 'Nur auf eigenem Gebiet möglich.' };
      if (s.bAt[c]) return { ok: false, msg: 'Hier steht bereits ein Gebäude.' };
      const def = BUILDINGS[cmd.btype];
      if (def.needsCoast && !(s.map.flags[c] & F_COAST)) return { ok: false, msg: 'Häfen benötigen eine Küstenlage.' };
      const cost = buildCostFor(s, cmd.n, cmd.btype, 0);
      if (nat.money < cost) return { ok: false, msg: 'Nicht genug Geld.' };
      nat.money -= cost;
      s.buildings.push({ id: s.nextId++, type: cmd.btype, level: 1, cell: c, owner: cmd.n, build: Math.max(1, Math.round(def.time * (1 + mod(nat, 'buildCost')))) });
      rebuildBuildingIndex(s);
      if (nat.isPlayer) s.stats.buildingsBuilt++;
      return { ok: true, msg: `${def.name} wird gebaut.` };
    }
    case 'upgrade': {
      const b = s.buildings.find((x) => x.id === cmd.building);
      if (!b || b.owner !== cmd.n) return { ok: false, msg: 'Gebäude nicht gefunden.' };
      const def = BUILDINGS[b.type];
      if (b.level >= def.maxLevel) return { ok: false, msg: 'Höchste Stufe erreicht.' };
      if (b.build > 0) return { ok: false, msg: 'Wird noch gebaut.' };
      const cost = buildCostFor(s, cmd.n, b.type, b.level);
      if (nat.money < cost) return { ok: false, msg: 'Nicht genug Geld.' };
      nat.money -= cost;
      b.level++;
      b.build = Math.max(1, Math.round(def.time * 0.8 * (1 + mod(nat, 'buildCost'))));
      if (b.type === 8) computeFortField(s);
      if (nat.isPlayer) s.stats.buildingsBuilt++;
      return { ok: true, msg: `${def.name} wird auf Stufe ${b.level} ausgebaut.` };
    }
    case 'research': {
      if (!canResearch(nat.techs, cmd.tech)) return { ok: false, msg: 'Voraussetzungen fehlen.' };
      if (nat.researching === cmd.tech) return { ok: false, msg: 'Wird bereits erforscht.' };
      nat.researching = cmd.tech;
      nat.researchProgress = 0;
      nat.researchDays = 0;
      return { ok: true, msg: `Forschung gestartet: ${TECHS[cmd.tech].name}.` };
    }
    case 'tax': {
      nat.tax = Math.max(0.05, Math.min(0.5, cmd.value));
      return { ok: true, msg: `Steuersatz ${Math.round(nat.tax * 100)} %.` };
    }
    case 'diplo': {
      const tgt = s.nations[cmd.target];
      if (!tgt || !tgt.alive || cmd.target === cmd.n) return { ok: false, msg: 'Ungültiges Ziel.' };
      const k = cmd.kind;
      const amount = cmd.amount ?? 0;
      const r = relOf(s, cmd.n, cmd.target);
      if (k === 'war') { if (r === Rel.WAR) return { ok: false, msg: 'Bereits im Krieg.' }; declareWar(s, cmd.n, cmd.target); return { ok: true, msg: `Krieg gegen ${tgt.name} erklärt.` }; }
      if (k === 'sanction' || k === 'leave' || k === 'gift' || k === 'cede') {
        if (k === 'leave' && r !== Rel.ALLIANCE) return { ok: false, msg: 'Kein Bündnis vorhanden.' };
        if (k === 'gift' && nat.money < amount) return { ok: false, msg: 'Nicht genug Geld.' };
        return { ok: true, msg: applyDiplo(s, cmd.n, cmd.target, k, amount) };
      }
      if ((k === 'peace' || k === 'ceasefire' || k === 'surrender') && r !== Rel.WAR) return { ok: false, msg: 'Kein Krieg mit dieser Nation.' };
      if (k === 'alliance' && r === Rel.ALLIANCE) return { ok: false, msg: 'Bereits verbündet.' };
      if (k === 'trade' && s.trade[cmd.n * s.nations.length + cmd.target]) return { ok: false, msg: 'Handelsabkommen besteht bereits.' };
      if (k === 'buy' && nat.money < amount) return { ok: false, msg: 'Nicht genug Geld.' };
      if (tgt.isPlayer) {
        s.offers.push({ id: s.nextId++, from: cmd.n, to: cmd.target, kind: k, amount, day: s.day, text: '' });
        return { ok: true, msg: 'Angebot übermittelt.' };
      }
      const ev = aiEvaluate(s, cmd.n, cmd.target, k, amount);
      if (!ev.ok) return { ok: false, msg: `${tgt.name} lehnt ab: ${ev.why}` };
      return { ok: true, msg: `${tgt.name}: ${ev.why} ${applyDiplo(s, cmd.n, cmd.target, k, amount)}` };
    }
    case 'peace': {
      const tgt = s.nations[cmd.target];
      if (!atWar(s, cmd.n, cmd.target)) return { ok: false, msg: 'Kein Krieg mit dieser Nation.' };
      if (tgt.isPlayer) { s.offers.push({ id: s.nextId++, from: cmd.n, to: cmd.target, kind: 'peaceTerms:' + cmd.terms.kind, amount: cmd.terms.amount, day: s.day, text: '' }); return { ok: true, msg: 'Angebot übermittelt.' }; }
      const ev = evaluatePeace(s, cmd.n, cmd.target, cmd.terms);
      if (!ev.ok) return { ok: false, msg: `${tgt.name} lehnt ab: ${ev.why}` };
      return { ok: true, msg: applyPeace(s, cmd.n, cmd.target, cmd.terms) };
    }
    case 'defend': {
      const cost = Math.round(20 + nat.cells * 0.03);
      if (nat.money < cost) return { ok: false, msg: `Benötigt ${cost} Geld.` };
      nat.money -= cost;
      nat.defenseLines[cmd.target] = s.day + 30;
      return { ok: true, msg: `Verteidigungslinie gegenüber ${cmd.target >= 0 ? s.nations[cmd.target].name : 'Neutralen'} für 30 Tage verstärkt (+50 %).` };
    }
    case 'moveCapital': {
      if (s.owner[cmd.cell] !== cmd.n) return { ok: false, msg: 'Nur auf eigenem Gebiet.' };
      if (nat.capital === cmd.cell) return { ok: false, msg: 'Hier ist bereits die Hauptstadt.' };
      if (nat.money < CAPITAL_MOVE_COST) return { ok: false, msg: `Benötigt ${CAPITAL_MOVE_COST} Geld.` };
      nat.money -= CAPITAL_MOVE_COST;
      nat.stability = Math.max(0, nat.stability - 5);
      relocateCapital(s, cmd.n, cmd.cell);
      news(s, `${nat.name} verlegt die Hauptstadt nach ${nat.capitalName}.`, 'info', cmd.n);
      return { ok: true, msg: 'Hauptstadt verlegt.' };
    }
    case 'foundCity': {
      const c = cmd.cell;
      if (s.owner[c] !== cmd.n) return { ok: false, msg: 'Nur auf eigenem Gebiet.' };
      const w = s.map.w;
      const x = c % w, y = (c / w) | 0;
      for (const city of s.map.cities) {
        const cx = city.cell % w, cy = (city.cell / w) | 0;
        if ((cx - x) ** 2 + (cy - y) ** 2 < 36) return { ok: false, msg: 'Zu nah an einer anderen Stadt (mind. 6 Felder).' };
      }
      if (nat.money < CITY_COST) return { ok: false, msg: `Benötigt ${CITY_COST} Geld.` };
      nat.money -= CITY_COST;
      const names = ['Neustadt', 'Grünfeld', 'Hafenau', 'Bergheim', 'Talstadt', 'Weidenau', 'Sonnfeld', 'Eichental', 'Rosenau', 'Nordwacht', 'Südhafen', 'Ostburg', 'Westmark', 'Lindenhof'];
      const name = names[(s.map.cities.length * 7 + c) % names.length] + (s.map.cities.length > 14 ? ' ' + (s.map.cities.length % 9 + 2) : '');
      s.map.cities.push({ name, cell: c, size: 1, port: !!(s.map.flags[c] & F_COAST), capital: false, country: cmd.n });
      s.map.flags[c] |= 4;
      s.map.basePop[c] += 60; s.map.baseEcon[c] += 0.6;
      news(s, `${nat.name} gründet die Stadt ${name}.`, 'info', cmd.n);
      return { ok: true, msg: `Stadt ${name} gegründet.` };
    }
    case 'toggle': {
      (nat as any)[cmd.key] = cmd.value;
      return { ok: true, msg: '' };
    }
    case 'event': return resolveEventChoice(s, cmd.event, cmd.choice);
    case 'offer': {
      const i = s.offers.findIndex((o) => o.id === cmd.offer && o.to === cmd.n);
      if (i < 0) return { ok: false, msg: 'Angebot abgelaufen.' };
      const of = s.offers[i];
      s.offers.splice(i, 1);
      if (!cmd.accept) { return { ok: true, msg: 'Angebot abgelehnt.' }; }
      if (of.kind.startsWith('peaceTerms:')) {
        if (!atWar(s, of.from, of.to)) return { ok: false, msg: 'Kein Krieg mehr.' };
        return { ok: true, msg: applyPeace(s, of.from, of.to, { kind: of.kind.split(':')[1] as PeaceTerms['kind'], amount: of.amount }) };
      }
      return { ok: true, msg: applyDiplo(s, of.from, of.to, of.kind, of.amount) };
    }
  }
}

export const NEUTRAL_OWNER = NEUTRAL;
export const TS = TERRAIN_SPEED;
