import { TRAITS } from './defs';
import { addOpinion, addOpinionBoth, allied, atWar, borderLen, mod, news, opinion, rand, relOf, setRel } from './state';
import { endAttack } from './combat';
import { transferBorderCells } from './derived';
import { TECHS } from './techs';
import type { GameState } from './types';
import { Rel } from './types';

export const DIPLO_ACTIONS: { key: string; name: string; desc: string; needs?: 'war' | 'peace' | 'ally' | 'amount' | 'third' }[] = [
  { key: 'alliance', name: 'Bündnis anbieten', desc: 'Gegenseitiger Beistand im Krieg' },
  { key: 'nap', name: 'Nichtangriffspakt', desc: '60 Tage kein Angriff' },
  { key: 'trade', name: 'Handelsabkommen', desc: 'Beide erhalten Handelseinnahmen' },
  { key: 'war', name: 'Krieg erklären', desc: 'Ermöglicht Angriffe' },
  { key: 'peace', name: 'Frieden anbieten', desc: 'Öffnet die Friedensverhandlung', needs: 'war' },
  { key: 'ceasefire', name: 'Waffenstillstand', desc: '20 Tage Kampfpause', needs: 'war' },
  { key: 'gift', name: 'Geld verschenken', desc: 'Verbessert die Beziehungen', needs: 'amount' },
  { key: 'cede', name: 'Gebiete abtreten', desc: 'Grenzgebiete übergeben', needs: 'amount' },
  { key: 'buy', name: 'Gebiete kaufen', desc: 'Grenzgebiete gegen Geld', needs: 'amount' },
  { key: 'support', name: 'Unterstützung anfordern', desc: 'Verbündete um Hilfe bitten', needs: 'ally' },
  { key: 'enemy', name: 'Gemeinsamer Gegner', desc: 'Gemeinsam gegen eine dritte Nation', needs: 'third' },
  { key: 'sanction', name: 'Wirtschaftssanktionen', desc: 'Schwächt den Handel des Ziels' },
  { key: 'surrender', name: 'Kapitulation anbieten', desc: 'Großen Teil des Landes abgeben', needs: 'war' },
  { key: 'leave', name: 'Bündnis verlassen', desc: 'Beendet das Bündnis', needs: 'ally' },
];

/** Kriegsstand aus Sicht von a gegen b (-1 .. +1) */
export function warScore(s: GameState, a: number, b: number): number {
  const n = s.nations.length;
  const ga = s.warGain[a * n + b], gb = s.warGain[b * n + a];
  const na = s.nations[a], nb = s.nations[b];
  const terr = (ga - gb) / Math.max(20, Math.min(na.cells, nb.cells));
  const str = (na.strength - nb.strength) / Math.max(1, na.strength + nb.strength);
  return Math.max(-1, Math.min(1, terr * 1.5 + str * 0.5));
}

export function powerShare(s: GameState, n: number): number {
  let tot = 0;
  for (const nat of s.nations) if (nat.alive) tot += nat.power;
  return s.nations[n].power / Math.max(1, tot);
}

export function declareWar(s: GameState, a: number, b: number, silent = false) {
  if (a === b || a < 0 || b < 0 || atWar(s, a, b)) return;
  const A = s.nations[a];
  const prev = relOf(s, a, b);
  if (prev === Rel.ALLIANCE || prev === Rel.NAP || prev === Rel.CEASEFIRE) {
    A.reputation = Math.max(0, A.reputation - (prev === Rel.ALLIANCE ? 30 : 20));
    for (let k = 0; k < s.nations.length; k++) if (k !== a) addOpinion(s, k, a, -8);
    if (a === s.player) s.stats.treatiesBroken++;
  } else A.reputation = Math.max(0, A.reputation - 4);
  setRel(s, a, b, Rel.WAR);
  const n = s.nations.length;
  s.warGain[a * n + b] = 0; s.warGain[b * n + a] = 0;
  A.warStart[b] = s.day; s.nations[b].warStart[a] = s.day;
  s.trade[a * n + b] = 0; s.trade[b * n + a] = 0;
  addOpinionBoth(s, a, b, -40);
  if (a === s.player) s.stats.warsDeclared++;
  if (!silent) news(s, `${A.name} erklärt ${s.nations[b].name} den Krieg.`, 'war', a);
  // Bündnispartner des Verteidigers treten bei
  for (let k = 0; k < n; k++) {
    if (k === a || k === b || !s.nations[k].alive) continue;
    if (allied(s, k, b) && !allied(s, k, a)) {
      const loyal = TRAITS[s.nations[k].personality].loyalty;
      if (s.nations[k].isPlayer) continue; // Spieler entscheidet selbst
      if (rand(s) < 0.45 + loyal * 0.5) declareWar(s, k, a, true), news(s, `${s.nations[k].name} steht ${s.nations[b].name} bei und tritt in den Krieg ein.`, 'war', k);
    }
  }
}

export function makePeace(s: GameState, a: number, b: number, ceasefire = false) {
  setRel(s, a, b, ceasefire ? Rel.CEASEFIRE : Rel.PEACE, ceasefire ? s.day + 20 : 0);
  for (const at of s.attacks.slice()) {
    if ((at.attacker === a && at.target === b) || (at.attacker === b && at.target === a)) endAttack(s, at, 1);
  }
  addOpinionBoth(s, a, b, 15);
  s.nations[a].reputation = Math.min(100, s.nations[a].reputation + 2);
  news(s, ceasefire ? `${s.nations[a].name} und ${s.nations[b].name} vereinbaren einen Waffenstillstand.` : `${s.nations[a].name} und ${s.nations[b].name} schließen Frieden.`, 'peace', a);
}

/** Bewertung eines Vorschlags durch eine KI-Nation. Liefert Annahme und Begründung. */
export function aiEvaluate(s: GameState, from: number, to: number, kind: string, amount = 0): { ok: boolean; why: string } {
  const T = s.nations[to], F = s.nations[from];
  const tr = TRAITS[T.personality];
  const op = opinion(s, to, from) + mod(F, 'relations') * 20 + (F.reputation - 50) * 0.4;
  const myPow = T.power, theirPow = F.power;
  const commonEnemies = countCommonEnemies(s, from, to);
  switch (kind) {
    case 'alliance': {
      const score = op * 0.8 + commonEnemies * 30 + (tr.ally - 1) * 40 + (powerShare(s, from) > 0.35 ? -40 : 0);
      if (atWar(s, from, to)) return { ok: false, why: 'Wir befinden uns im Krieg.' };
      return score > 35 ? { ok: true, why: 'Gemeinsam sind wir stärker.' } : { ok: false, why: op < 20 ? 'Unser Vertrauen reicht nicht aus.' : 'Ein Bündnis bringt uns derzeit keinen Vorteil.' };
    }
    case 'nap': {
      const score = op + (theirPow > myPow ? 25 : 0) + (tr.peace - 1) * 30 - (tr.war - 1) * 30;
      return score > 5 ? { ok: true, why: 'Frieden an unserer Grenze ist uns recht.' } : { ok: false, why: 'Wir wollen uns nicht binden.' };
    }
    case 'trade': {
      const score = op + 20 + (tr.econ - 1) * 40 - (s.sanction[to * s.nations.length + from] ? 50 : 0);
      return score > 10 ? { ok: true, why: 'Handel nützt beiden Seiten.' } : { ok: false, why: 'Kein Interesse an Handel mit euch.' };
    }
    case 'peace': case 'ceasefire': {
      const ws = warScore(s, to, from);
      const weary = T.weariness / 100;
      const score = -ws * 60 + weary * 50 + (tr.peace - 1) * 30 + (kind === 'ceasefire' ? 10 : 0) + (s.day - (T.warStart[from] ?? 0) > 60 ? 10 : 0);
      return score > 8 ? { ok: true, why: 'Der Krieg kostet uns zu viel.' } : { ok: false, why: ws > 0.2 ? 'Wir gewinnen diesen Krieg.' : 'Noch ist nichts entschieden.' };
    }
    case 'gift': return { ok: true, why: 'Danke für das Geschenk.' };
    case 'cede': return { ok: true, why: 'Wir nehmen die Gebiete gerne an.' };
    case 'buy': {
      const price = amount; // Geld für Gebiete
      const cells = Math.max(1, Math.floor(price / 12));
      const ok = op > 10 && cells < T.cells * 0.15 && T.money < price * 4;
      return ok ? { ok: true, why: 'Wir verkaufen die Grenzgebiete.' } : { ok: false, why: 'Unser Land ist nicht zu verkaufen.' };
    }
    case 'support': {
      if (!allied(s, from, to)) return { ok: false, why: 'Wir sind nicht verbündet.' };
      return op > 20 || tr.loyalty > 0.8 ? { ok: true, why: 'Wir unterstützen unsere Verbündeten.' } : { ok: false, why: 'Wir können derzeit nicht helfen.' };
    }
    case 'enemy': {
      const third = amount;
      if (third < 0 || third === to) return { ok: false, why: 'Ungültiges Ziel.' };
      const opT = opinion(s, to, third);
      const ok = op > 20 && opT < 10 && s.nations[third].power < (myPow + theirPow) * 0.9;
      return ok ? { ok: true, why: `Gemeinsam gegen ${s.nations[third].name}!` } : { ok: false, why: 'Darauf lassen wir uns nicht ein.' };
    }
    case 'surrender': return { ok: true, why: 'Eure Kapitulation wird angenommen.' };
    default: return { ok: false, why: '' };
  }
}

function countCommonEnemies(s: GameState, a: number, b: number) {
  let c = 0;
  for (let k = 0; k < s.nations.length; k++) if (k !== a && k !== b && atWar(s, a, k) && atWar(s, b, k)) c++;
  return c;
}

/** Führt eine angenommene Vereinbarung aus */
export function applyDiplo(s: GameState, from: number, to: number, kind: string, amount = 0): string {
  const F = s.nations[from], T = s.nations[to];
  const n = s.nations.length;
  switch (kind) {
    case 'alliance':
      setRel(s, from, to, Rel.ALLIANCE);
      addOpinionBoth(s, from, to, 20);
      if (from === s.player || to === s.player) s.stats.alliancesMade++;
      news(s, `${F.name} und ${T.name} haben ein Bündnis geschlossen.`, 'ally', from);
      return 'Bündnis geschlossen.';
    case 'nap':
      setRel(s, from, to, Rel.NAP, s.day + 60);
      addOpinionBoth(s, from, to, 10);
      news(s, `${F.name} und ${T.name} unterzeichnen einen Nichtangriffspakt.`, 'peace', from);
      return 'Nichtangriffspakt unterzeichnet.';
    case 'trade':
      s.trade[from * n + to] = 1; s.trade[to * n + from] = 1;
      addOpinionBoth(s, from, to, 8);
      return 'Handelsabkommen abgeschlossen.';
    case 'war': declareWar(s, from, to); return 'Krieg erklärt.';
    case 'peace': makePeace(s, from, to); return 'Frieden geschlossen.';
    case 'ceasefire': makePeace(s, from, to, true); return 'Waffenstillstand vereinbart.';
    case 'gift': {
      const a = Math.min(Math.max(0, amount), Math.max(0, F.money));
      F.money -= a; T.money += a;
      addOpinion(s, to, from, Math.min(40, a / Math.max(5, T.income * 2 + 5) * 10));
      return `${Math.round(a)} Geld übergeben.`;
    }
    case 'cede': {
      const moved = transferBorderCells(s, from, to, Math.max(1, Math.round(amount)));
      addOpinion(s, to, from, Math.min(30, moved / 2));
      return `${moved} Gebiete abgetreten.`;
    }
    case 'buy': {
      const price = Math.min(amount, Math.max(0, F.money));
      const cells = Math.max(1, Math.floor(price / 12));
      const moved = transferBorderCells(s, to, from, cells);
      const paid = moved * 12;
      F.money -= paid; T.money += paid;
      return `${moved} Gebiete für ${paid} gekauft.`;
    }
    case 'support': {
      let joined = 0;
      for (let k = 0; k < n; k++) if (atWar(s, from, k) && !atWar(s, to, k) && relOf(s, to, k) !== Rel.ALLIANCE) { declareWar(s, to, k); joined++; }
      if (!joined) { const g = Math.min(T.money * 0.15, 200); T.money -= g; F.money += g; return `${T.name} schickt ${Math.round(g)} Geld als Unterstützung.`; }
      return `${T.name} tritt in ${joined} Krieg(e) ein.`;
    }
    case 'enemy': {
      const third = amount;
      addOpinion(s, to, third, -30); addOpinion(s, from, third, -20);
      addOpinionBoth(s, from, to, 10);
      if (!atWar(s, to, third)) declareWar(s, to, third);
      if (!atWar(s, from, third) && !s.nations[from].isPlayer) declareWar(s, from, third);
      return `${T.name} wendet sich gegen ${s.nations[third].name}.`;
    }
    case 'sanction':
      s.sanction[from * n + to] = s.sanction[from * n + to] ? 0 : 1;
      addOpinion(s, to, from, -25);
      return s.sanction[from * n + to] ? 'Sanktionen verhängt.' : 'Sanktionen aufgehoben.';
    case 'surrender': {
      // from kapituliert vor to: 50 % der Gebiete und Frieden
      const moved = transferBorderCells(s, from, to, Math.ceil(F.cells * 0.5));
      makePeace(s, from, to);
      F.money *= 0.5;
      return `Kapitulation: ${moved} Gebiete an ${T.name}.`;
    }
    case 'leave':
      setRel(s, from, to, Rel.PEACE);
      addOpinionBoth(s, from, to, -25);
      F.reputation = Math.max(0, F.reputation - 8);
      news(s, `${F.name} verlässt das Bündnis mit ${T.name}.`, 'info', from);
      return 'Bündnis verlassen.';
  }
  return '';
}

export interface PeaceTerms { kind: 'white' | 'demandMoney' | 'demandLand' | 'offerMoney' | 'offerLand'; amount: number }

/** Friedensverhandlung: KI bewertet Bedingungen */
export function evaluatePeace(s: GameState, from: number, to: number, t: PeaceTerms): { ok: boolean; why: string } {
  const ws = warScore(s, from, to); // >0: from gewinnt
  const T = s.nations[to];
  const weary = T.weariness / 100;
  const tr = TRAITS[T.personality];
  let score = ws * 70 + weary * 40 + (tr.peace - 1) * 25 + (s.day - (T.warStart[from] ?? 0) > 80 ? 10 : 0);
  if (t.kind === 'white') score += 0;
  if (t.kind === 'demandMoney') score -= (t.amount / Math.max(20, T.money + 20)) * 60;
  if (t.kind === 'demandLand') score -= (t.amount / Math.max(10, T.cells)) * 160;
  if (t.kind === 'offerMoney') score += (t.amount / Math.max(20, T.income * 10 + 20)) * 40;
  if (t.kind === 'offerLand') score += (t.amount / Math.max(10, T.cells)) * 140 + 10;
  return score > 6 ? { ok: true, why: 'Wir akzeptieren diese Bedingungen.' } : { ok: false, why: ws < -0.2 ? 'Ihr seid nicht in der Position, Forderungen zu stellen.' : 'Diese Bedingungen sind inakzeptabel.' };
}

export function applyPeace(s: GameState, from: number, to: number, t: PeaceTerms): string {
  const F = s.nations[from], T = s.nations[to];
  let extra = '';
  if (t.kind === 'demandMoney') { const a = Math.min(t.amount, Math.max(0, T.money)); T.money -= a; F.money += a; extra = ` ${Math.round(a)} Geld erhalten.`; }
  if (t.kind === 'offerMoney') { const a = Math.min(t.amount, Math.max(0, F.money)); F.money -= a; T.money += a; extra = ` ${Math.round(a)} Geld gezahlt.`; }
  if (t.kind === 'demandLand') { const m = transferBorderCells(s, to, from, Math.round(t.amount)); extra = ` ${m} Gebiete erhalten.`; }
  if (t.kind === 'offerLand') { const m = transferBorderCells(s, from, to, Math.round(t.amount)); extra = ` ${m} Gebiete abgetreten.`; }
  makePeace(s, from, to);
  return 'Frieden geschlossen.' + extra;
}

/** Koalitionen gegen übermächtige, aggressive Nationen */
export function coalitionCheck(s: GameState) {
  const hegemonyId = TECHS.findIndex((t) => t.special === 'hegemony');
  for (const big of s.nations) {
    if (!big.alive) continue;
    const share = powerShare(s, big.id);
    const thr = big.techs[hegemonyId] ? 0.42 : 0.32;
    if (share < thr) continue;
    let wars = 0;
    for (let k = 0; k < s.nations.length; k++) if (atWar(s, big.id, k)) wars++;
    if (wars === 0 && big.reputation > 55) continue;
    const members: number[] = [];
    for (const o of s.nations) {
      if (!o.alive || o.id === big.id || o.isPlayer || allied(s, o.id, big.id)) continue;
      if (opinion(s, o.id, big.id) < 15 && (borderLen(s, o.id, big.id) > 0 || o.power > big.power * 0.05)) members.push(o.id);
    }
    if (members.length < 2) continue;
    let joined = 0;
    for (const m of members) {
      if (rand(s) > 0.35) continue;
      addOpinion(s, m, big.id, -20);
      for (const m2 of members) if (m2 !== m && !allied(s, m, m2) && !atWar(s, m, m2) && rand(s) < 0.5) { setRel(s, m, m2, Rel.ALLIANCE); }
      if (!atWar(s, m, big.id) && relOf(s, m, big.id) !== Rel.NAP) { declareWar(s, m, big.id, true); joined++; }
    }
    if (joined >= 2) news(s, `Eine Koalition aus ${joined} Nationen stellt sich gegen ${big.name}.`, 'war', big.id);
  }
}
