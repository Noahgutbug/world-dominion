import { BUILDINGS, B_DEPOT, B_FACTORY, B_FORT, B_HOUSING, B_LAB, B_PORT, B_POWER, B_REFINERY, B_TRADE, B_BARRACKS, B_AIRPORT, F_COAST, TRAITS, UNITS, U_NAVY, type AttackType } from './defs';
import { allied, atWar, borderCellOf, borderLen, opinion, rand, randInt, relOf, unitCount } from './state';
import { rawAttack, garrisonStrength } from './combat';
import { aiEvaluate, applyDiplo, evaluatePeace, applyPeace, warScore, powerShare } from './diplomacy';
import { buildCostFor, execCommand, type CmdResult, type Command } from './commands';
import { canResearch, TECHS } from './techs';
import type { GameState, Nation } from './types';
import { Rel } from './types';

export type Exec = (c: Command) => CmdResult;

const BRANCH_W: Record<string, number[]> = {
  aggressive: [3, 1, 1.2, 0.4, 1], defensive: [2, 1, 1.5, 1, 1], diplomatic: [0.8, 1.2, 1, 3, 1.2], economic: [0.8, 3, 1.5, 0.8, 1.5],
  opportunist: [1.5, 1.5, 1, 1, 1], expansionist: [2, 1, 2, 0.6, 1], loyal: [1.2, 1.2, 1, 1.5, 1], unpredictable: [1, 1, 1, 1, 1],
};

export function aiInterval(s: GameState): number {
  return [70, 50, 34, 24, 16][s.config.difficulty] ?? 34;
}

/** Wählt die nächste Forschung */
export function aiResearch(s: GameState, nat: Nation, exec: Exec) {
  if (nat.researching >= 0) return;
  const wts = BRANCH_W[nat.personality] ?? [1, 1, 1, 1, 1];
  let best = -1, bv = -1;
  for (const t of TECHS) {
    if (!canResearch(nat.techs, t.id)) continue;
    const v = wts[t.branch] / (1 + t.tier * 0.6) * (0.6 + rand(s) * 0.8);
    if (v > bv) { bv = v; best = t.id; }
  }
  if (best >= 0) exec({ t: 'research', n: nat.id, tech: best });
}

/** Automatischer Gebäudebau (KI und Wirtschaftsautomatik des Spielers) */
export function autoBuild(s: GameState, nat: Nation, exec: Exec, maxActions = 2) {
  const tr = TRAITS[nat.personality];
  const reserve = Math.max(30, nat.income * 12);
  let actions = 0;
  for (let attempt = 0; attempt < 3 && actions < maxActions; attempt++) {
    if (nat.money < reserve + 40) return;
    // Bedarf bestimmen
    let type = -1;
    const eRatio = nat.energyProd / Math.max(1, nat.energyUse);
    const oilNeed = nat.oilUse > nat.oilProd && nat.oil < 200;
    let atWarAny = false;
    for (let k = 0; k < s.nations.length; k++) if (atWar(s, nat.id, k)) { atWarAny = true; break; }
    if (eRatio < 0.85) type = B_POWER;
    else if (oilNeed) type = B_REFINERY;
    else {
      const opts: [number, number][] = [
        [B_FACTORY, 3 * tr.econ], [B_LAB, 2 * (nat.personality === 'economic' || nat.personality === 'diplomatic' ? 1.5 : 1)], [B_HOUSING, 1.5],
        [B_TRADE, 1.2 * tr.econ], [B_BARRACKS, 1.2 * tr.army], [B_FORT, atWarAny ? 2.2 * (nat.personality === 'defensive' ? 2 : 1) : 0.3],
        [B_PORT, nat.hasPort ? 0.3 : 1.5], [B_DEPOT, nat.cells > 400 ? 1 : 0.2], [B_AIRPORT, 0.5],
      ];
      let tot = 0;
      for (const o of opts) tot += o[1];
      let r = rand(s) * tot;
      for (const o of opts) { r -= o[1]; if (r <= 0) { type = o[0]; break; } }
      if (type < 0) type = B_FACTORY;
    }
    // Vorhandenes Gebäude ausbauen?
    const own = s.buildings.filter((b) => b.owner === nat.id && b.type === type && b.build === 0 && b.level < BUILDINGS[type].maxLevel);
    if (own.length && rand(s) < 0.6) {
      const b = own[randInt(s, own.length)];
      if (nat.money - buildCostFor(s, nat.id, b.type, b.level) > reserve) {
        if (exec({ t: 'upgrade', n: nat.id, building: b.id }).ok) actions++;
        continue;
      }
    }
    const cell = pickBuildCell(s, nat, type);
    if (cell < 0) continue;
    if (nat.money - buildCostFor(s, nat.id, type, 0) < reserve) return;
    if (exec({ t: 'build', n: nat.id, btype: type, cell }).ok) actions++;
  }
}

function pickBuildCell(s: GameState, nat: Nation, type: number): number {
  const needCoast = BUILDINGS[type].needsCoast;
  const cand: number[] = [];
  for (const city of s.map.cities) {
    if (s.owner[city.cell] !== nat.id) continue;
    cand.push(city.cell);
  }
  // Umgebung der Städte
  const w = s.map.w;
  let best = -1, bv = -Infinity;
  const consider = (c: number) => {
    if (c < 0 || c >= s.owner.length || s.owner[c] !== nat.id || s.bAt[c]) return;
    if (needCoast && !(s.map.flags[c] & F_COAST)) return;
    let v = s.econ[c] + rand(s) * 0.5;
    if (type === B_FORT) {
      // nahe feindlicher Grenzen
      const x = c % w, y = (c / w) | 0;
      let enemy = 0;
      for (let dy = -4; dy <= 4; dy += 2) for (let dx = -4; dx <= 4; dx += 2) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= s.map.h) continue;
        const o = s.owner[yy * w + xx];
        if (o >= 0 && o !== nat.id && atWar(s, nat.id, o)) enemy++;
      }
      v = enemy * 10 + s.econ[c] * 0.1;
    }
    if (type === B_DEPOT) v = 255 - s.supply[c] + rand(s) * 20;
    if (v > bv) { bv = v; best = c; }
  };
  for (const c of cand) {
    consider(c);
    for (const d of [1, -1, w, -w, w + 1, w - 1, -w + 1, -w - 1, 2, -2, 2 * w, -2 * w]) consider(c + d);
  }
  if (best < 0 || type === B_FORT || type === B_DEPOT) {
    for (let t = 0; t < 250; t++) consider(randInt(s, s.owner.length));
  }
  return best;
}

/** Automatische Armeeverwaltung */
export function autoRecruit(s: GameState, nat: Nation, exec: Exec, maxActions = 2) {
  const tr = TRAITS[nat.personality];
  const upkeepShare = nat.grossIncome > 0 ? (nat.expenses / nat.grossIncome) : 1;
  let limit = 0.55 + (tr.army - 1) * 0.3 + s.config.difficulty * 0.03;
  // Im Krieg oder mit sehr kleiner Armee wird trotz hoher Unterhaltskosten nachrekrutiert
  const inWar = s.nations.some((o) => o.id !== nat.id && o.alive && atWar(s, nat.id, o.id));
  if (inWar) limit += 0.35;
  const small = unitCount(nat.units) < Math.max(8, nat.cells * 0.012);
  if (!small && upkeepShare > limit && nat.money < nat.grossIncome * 30) return;
  const reserve = Math.max(20, nat.income * 8);
  let budget = nat.money - reserve;
  if (budget < 10) return;
  if (nat.queue.length > 4) return;
  const mix = [0.5, 0.14, 0.13, 0.07, nat.hasPort ? 0.05 : 0, 0.07, 0.04];
  if (nat.personality === 'aggressive' || nat.personality === 'expansionist') { mix[1] += 0.06; mix[0] -= 0.06; }
  if (nat.personality === 'defensive') { mix[2] += 0.05; mix[5] += 0.04; mix[1] -= 0.05; }
  if (nat.oil < 30 && nat.oilProd < nat.oilUse) { mix[1] = 0.03; mix[3] = 0.02; mix[4] = 0; }
  // Defizite gegenüber Zielmix auffüllen
  const all = nat.units;
  const total = unitCount(all) + 1;
  let actions = 0;
  const order = mix.map((m, i) => [m - all[i] / total, i]).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (actions >= maxActions || budget < 10) break;
    if (mix[i] <= 0) continue;
    const u = UNITS[i];
    const byMoney = Math.floor((budget * Math.max(0.25, mix[i] * 1.5)) / u.cost);
    const byMan = Math.floor(nat.manpower / u.man);
    const count = Math.min(byMoney, byMan, Math.max(1, Math.round(nat.manpowerCap * 0.08)));
    if (count < 1) continue;
    const r = exec({ t: 'recruit', n: nat.id, unit: i, count });
    if (r.ok) { budget -= count * u.cost; actions++; }
  }
}

function aiTax(nat: Nation, atWarAny: boolean) {
  if (nat.stability < 35) return 0.16;
  if (nat.money < 0) return 0.34;
  if (atWarAny && nat.money < nat.grossIncome * 10) return 0.3;
  if (nat.stability > 75) return 0.28;
  return 0.24;
}

/** Hauptentscheidung einer KI-Nation */
export function aiThink(s: GameState, nat: Nation, exec: Exec, ap = 99) {
  if (!nat.alive) return;
  const tr = TRAITS[nat.personality];
  const diff = s.config.difficulty;
  const nn = s.nations.length;
  let used = 0;
  const spend = (c: Command, cost: number) => {
    if (used + cost > ap) return { ok: false, msg: 'AP' };
    const r = exec(c);
    if (r.ok) used += cost;
    return r;
  };
  let wars: number[] = [];
  for (let k = 0; k < nn; k++) if (k !== nat.id && s.nations[k].alive && atWar(s, nat.id, k)) wars.push(k);
  // Wirtschaft
  const tax = aiTax(nat, wars.length > 0);
  if (Math.abs(tax - nat.tax) > 0.02) exec({ t: 'tax', n: nat.id, value: tax });
  if (nat.researching < 0) aiResearch(s, nat, (c) => spend(c, 1));
  if (rand(s) < 0.5 + diff * 0.1) autoBuild(s, nat, (c) => spend(c, 1), diff >= 3 ? 2 : 1);
  autoRecruit(s, nat, (c) => spend(c, 1), diff >= 3 ? 3 : 2);

  const myAttacks = s.attacks.filter((a) => a.attacker === nat.id && a.retreating <= 0);
  const maxAttacks = 1 + diff + (tr.army > 1.1 ? 1 : 0);
  const reserve = rawAttack(nat.units);
  const pctBase = [0.22, 0.3, 0.4, 0.5, 0.58][diff] * Math.min(1.3, tr.army);

  // Verteidigung: Gegenangriff auf Angreifer
  const incoming = s.attacks.filter((a) => a.target === nat.id && a.retreating <= 0 && a.transit <= 0);
  if (incoming.length && reserve > 3 && myAttacks.length < maxAttacks + 1) {
    const att = incoming[0].attacker;
    const bc = borderCellOf(s, nat.id, att);
    const already = s.attacks.some((x) => x.attacker === nat.id && x.target === att && x.retreating <= 0);
    if (bc >= 0 && !already && reserve > rawAttack(incoming[0].units) * 0.7 && rand(s) < 0.3 + diff * 0.1) {
      spend({ t: 'attack', n: nat.id, cell: bc, percent: Math.min(0.45, pctBase), atype: 'broad' }, 2);
    } else if (diff >= 2 && nat.money > 60 && (nat.defenseLines[att] ?? 0) <= s.day) {
      spend({ t: 'defend', n: nat.id, target: att }, 1);
    }
  }

  // Offensive gegen Kriegsgegner
  wars.sort((a, b) => garrisonStrength(s, a) / Math.max(1, s.nations[a].cells) - garrisonStrength(s, b) / Math.max(1, s.nations[b].cells));
  for (const e of wars) {
    if (s.attacks.filter((a) => a.attacker === nat.id && a.retreating <= 0).length >= maxAttacks) break;
    if (rawAttack(nat.units) < 3) break;
    if (s.attacks.some((a) => a.attacker === nat.id && a.target === e && a.retreating <= 0) && rand(s) < 0.7) continue;
    let cell = borderCellOf(s, nat.id, e);
    let tx = -1, ty = -1;
    const E = s.nations[e];
    let atype: AttackType = rand(s) < 0.5 ? 'focused' : 'broad';
    if (cell >= 0) {
      if (diff >= 2 && E.capital >= 0) {
        const w = s.map.w;
        const dx = (E.capital % w) - (cell % w), dy = ((E.capital / w) | 0) - ((cell / w) | 0);
        if (dx * dx + dy * dy < (60 + diff * 30) ** 2) { tx = E.capital % w; ty = (E.capital / w) | 0; atype = 'focused'; }
      }
      const tanks = nat.units[1] / Math.max(1, unitCount(nat.units));
      if (tanks > 0.2 && diff >= 2) atype = 'blitz';
      const r = spend({ t: 'attack', n: nat.id, cell, percent: pctBase, atype, ...(tx >= 0 ? { tx, ty } : {}) }, 2);
      if (!r.ok && r.msg !== 'AP') continue;
    } else if (diff >= 1 && rand(s) < 0.25) {
      // Seelandung versuchen
      const target = findNavalTarget(s, nat, e);
      if (target >= 0) spend({ t: 'attack', n: nat.id, cell: target, percent: pctBase * 0.8, atype: 'focused' }, 2);
    }
  }

  // Expansion in neutrales Gebiet
  if (borderLen(s, nat.id, -1) > 0 && s.attacks.filter((a) => a.attacker === nat.id && a.retreating <= 0).length < maxAttacks) {
    const cell = borderCellOf(s, nat.id, -1);
    const royale = s.config.mode === 'royale' || s.config.mode === 'village';
    if (cell >= 0 && rand(s) < (royale ? 0.85 : 0.35) * tr.expand && !s.attacks.some((a) => a.attacker === nat.id && a.target < 0)) {
      spend({ t: 'attack', n: nat.id, cell, percent: royale ? 0.45 : 0.18 * tr.expand, atype: 'auto' }, 2);
    }
  } else if (!wars.length && borderLen(s, nat.id, -1) === 0 && rand(s) < 0.08 * tr.expand && s.day > 20) {
    const t = findNavalTarget(s, nat, -1);
    if (t >= 0) spend({ t: 'attack', n: nat.id, cell: t, percent: 0.25, atype: 'auto' }, 2);
  }

  // Kriegserklärungen
  const grace = [150, 70, 30, 15, 6][diff];
  if (s.day > 25 + (4 - diff) * 8 && wars.length < (tr.war > 1.2 ? 2 : 1) && rand(s) < 0.25 * tr.war) {
    const myStr = nat.strength;
    let best = -1, bv = 0;
    for (let k = 0; k < nn; k++) {
      const o = s.nations[k];
      if (k === nat.id || !o.alive || borderLen(s, nat.id, k) === 0 || allied(s, nat.id, k)) continue;
      const r = relOf(s, nat.id, k);
      if (r === Rel.WAR) continue;
      if ((r === Rel.NAP || r === Rel.CEASEFIRE) && rand(s) > tr.chaos) continue;
      if (o.isPlayer && s.day < grace) continue;
      const theirStr = diff >= 3 ? garrisonStrength(s, k) + o.strength * 0.3 : o.strength;
      let v = (myStr / Math.max(1, theirStr)) * tr.war - opinion(s, nat.id, k) / 45 + (nat.aiMemory[k] ?? 0) / 30;
      // Bündnispartner des Ziels einrechnen
      let allyStr = 0;
      for (let j = 0; j < nn; j++) if (allied(s, k, j)) allyStr += s.nations[j].strength * 0.5;
      v *= myStr / Math.max(1, myStr + allyStr * (diff >= 2 ? 1 : 0.3));
      // Kein „Dogpiling“: Wer bereits Kriege führt, ist nur für Opportunisten ein attraktives Ziel
      let targetWars = 0;
      for (let j = 0; j < nn; j++) if (j !== nat.id && atWar(s, k, j)) targetWars++;
      if (targetWars > 0) {
        if (nat.personality === 'opportunist' || nat.personality === 'unpredictable') v += 0.15 * (diff >= 2 ? 1 : 0.4);
        else { if (targetWars >= 2 && rand(s) > tr.chaos) continue; v /= 1 + 0.5 * targetWars; }
      }
      if (o.isPlayer) v *= 0.9 + diff * 0.05;
      if (v > bv) { bv = v; best = k; }
    }
    const thr = 2.05 - diff * 0.12;
    if (best >= 0 && bv > thr) spend({ t: 'diplo', n: nat.id, target: best, kind: 'war' }, 1);
  }

  // Frieden suchen
  for (const e of wars) {
    const ws = warScore(s, nat.id, e);
    if ((ws < -0.25 || nat.weariness > 55 || (s.day - (nat.warStart[e] ?? 0) > 150 && ws < 0.2)) && rand(s) < 0.2 * tr.peace) {
      const E = s.nations[e];
      if (E.isPlayer) {
        if (!s.offers.some((o) => o.from === nat.id && o.to === e)) {
          const kind = ws < -0.5 ? 'peaceTerms:offerMoney' : 'peaceTerms:white';
          s.offers.push({ id: s.nextId++, from: nat.id, to: e, kind, amount: ws < -0.5 ? Math.round(Math.max(20, nat.money * 0.2)) : 0, day: s.day, text: '' });
        }
      } else {
        const terms = ws < -0.4 ? { kind: 'offerLand' as const, amount: Math.round(nat.cells * 0.06) } : { kind: 'white' as const, amount: 0 };
        if (evaluatePeace(s, nat.id, e, terms).ok) applyPeace(s, nat.id, e, terms);
      }
    }
  }

  // Diplomatie
  if (rand(s) < 0.18 * tr.ally) {
    const k = randInt(s, nn);
    const o = s.nations[k];
    if (k !== nat.id && o.alive && !atWar(s, nat.id, k)) {
      const op = opinion(s, nat.id, k);
      let kind = '';
      if (op > 35 && !allied(s, nat.id, k) && powerShare(s, k) < 0.35) kind = 'alliance';
      else if (op > 0 && !s.trade[nat.id * nn + k]) kind = 'trade';
      else if (borderLen(s, nat.id, k) > 0 && relOf(s, nat.id, k) === Rel.PEACE && o.strength > nat.strength) kind = 'nap';
      if (kind) {
        if (o.isPlayer) {
          if (!s.offers.some((x) => x.from === nat.id && x.to === k) && rand(s) < 0.5) s.offers.push({ id: s.nextId++, from: nat.id, to: k, kind, amount: 0, day: s.day, text: '' });
        } else if (aiEvaluate(s, nat.id, k, kind).ok) applyDiplo(s, nat.id, k, kind);
      }
    }
  }
  // Groll vergessen
  for (const k in nat.aiMemory) nat.aiMemory[k] *= 0.98;
}

/**
 * Automatische Grenzverteidigung (Spieler-Schalter „autoDefense“):
 * verstärkt Verteidigungslinien gegen angreifende Feinde und startet bei klarer Überlegenheit
 * einen vorsichtigen Gegenstoß an der Front. Nutzt dieselben Befehle wie der Spieler.
 */
export function autoDefend(s: GameState, nat: Nation, exec: Exec) {
  const w = s.map.w;
  const incoming = s.attacks.filter((a) => a.target === nat.id && a.retreating <= 0 && a.transit <= 0);
  if (!incoming.length) return;
  const seen = new Set<number>();
  for (const a of incoming) {
    if (seen.has(a.attacker)) continue;
    seen.add(a.attacker);
    const cost = Math.round(20 + nat.cells * 0.03);
    if ((nat.defenseLines[a.attacker] ?? 0) <= s.day && nat.money > cost * 2) exec({ t: 'defend', n: nat.id, target: a.attacker });
    // Gegenstoß, wenn die eigene Reserve deutlich stärker ist als der angreifende Verband
    const mine = rawAttack(nat.units);
    const theirs = s.attacks.filter((x) => x.attacker === a.attacker && x.target === nat.id).reduce((t, x) => t + rawAttack(x.units), 0);
    if (mine > theirs * 1.6 && mine > 3 && !s.attacks.some((x) => x.attacker === nat.id && x.target === a.attacker)) {
      // Zielzelle: feindliche Zelle nahe der aktuellen Frontspitze
      const fx = Math.round(a.fx >= 0 ? a.fx : a.sx), fy = Math.round(a.fy >= 0 ? a.fy : a.sy);
      let cell = -1;
      for (let r = 0; r < 12 && cell < 0; r++) for (let dy = -r; dy <= r && cell < 0; dy++) for (let dx = -r; dx <= r; dx++) {
        const x = fx + dx, y = fy + dy;
        if (x < 0 || y < 0 || x >= w || y >= s.map.h) continue;
        if (s.owner[y * w + x] === a.attacker) { cell = y * w + x; break; }
      }
      if (cell < 0) cell = borderCellOf(s, nat.id, a.attacker);
      if (cell >= 0) exec({ t: 'attack', n: nat.id, cell, percent: 0.3, atype: 'careful' });
    }
  }
}

/** Sucht eine Küstenzelle eines Ziels in Seereichweite */
export function findNavalTarget(s: GameState, nat: Nation, target: number): number {
  const { w, h } = s.map;
  for (let t = 0; t < 30; t++) {
    const c = randInt(s, s.owner.length);
    if (s.owner[c] !== nat.id || !(s.map.flags[c] & F_COAST)) continue;
    const x0 = c % w, y0 = (c / w) | 0;
    for (let k = 0; k < 60; k++) {
      const x = x0 + randInt(s, 61) - 30, y = y0 + randInt(s, 41) - 20;
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const m = y * w + x;
      const o = s.owner[m];
      if (!(s.map.flags[m] & F_COAST)) continue;
      if (target >= 0 ? o === target : o === -1) return m;
    }
  }
  return -1;
}

export const _unused = [B_PORT, U_NAVY];
export { execCommand };
