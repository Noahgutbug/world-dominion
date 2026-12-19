import { F_COAST, TICKS_PER_DAY, UNIT_COUNT, WATER } from './defs';
import { addOpinion, allied, atWar, news, rand, randInt, relOf, setRel, unitCount } from './state';
import { processAttacks, rawAttack, startAttack } from './combat';
import { computeBorders, relocateCapital, setOwner } from './derived';
import { computeSupply, checkPockets } from './supply';
import { economyDay } from './economy';
import { aiInterval, aiThink, autoBuild, autoRecruit, autoDefend } from './ai';
import { coalitionCheck, declareWar } from './diplomacy';
import { rollEvents, uprising } from './events';
import { generateMission, updateMissions } from './missions';
import { checkVictory, score } from './victory';
import { snapTimelapse } from './timelapse';
import { execCommand, AP_COST, type Command } from './commands';
import { TECHS } from './techs';
import type { GameState, RoundReport } from './types';
import { Rel } from './types';

const exec = (s: GameState) => (c: Command) => execCommand(s, c);

/** Ein Simulationstick (100 ms Spielzeit bei 1x) */
export function simTick(s: GameState, playSec = 0) {
  s.tick++;
  processAttacks(s);
  const realtime = s.config.mode !== 'turns';
  if (realtime) {
    let thinks = 0;
    for (const nat of s.nations) {
      if (thinks >= 3) break;
      if (!nat.alive || nat.isPlayer || nat.aiNext > s.tick) continue;
      aiThink(s, nat, exec(s));
      nat.aiNext = s.tick + aiInterval(s) + randInt(s, 12);
      thinks++;
    }
    // Automatiken aller menschlichen Spieler (online mehrere). Forschung bleibt bewusst manuell.
    if (s.tick % 25 === 0) for (const p of s.nations) if (p.isPlayer && p.alive) humanAutomation(s, p);
  }
  const phase = s.tick % TICKS_PER_DAY;
  if (phase === 0) dayStep(s, playSec);
  else if (phase === 4) computeBorders(s);
  else if (phase === 7 && s.day % 2 === 0) computeSupply(s);
}

function humanAutomation(s: GameState, p: GameState['nations'][number]) {
  if (p.autoEconomy) autoBuild(s, p, exec(s), 1);
  if (p.autoArmy) autoRecruit(s, p, exec(s), 2);
  if (p.autoDefense) autoDefend(s, p, exec(s));
}

function dayStep(s: GameState, playSec: number) {
  s.day++;
  economyDay(s);
  if (s.day % 5 === 0) checkPockets(s);
  const n = s.nations.length;
  for (const nat of s.nations) {
    if (!nat.alive) continue;
    if (nat.capital < 0 && s.day - nat.capitalLostDay >= 7) {
      if (relocateCapital(s, nat.id)) news(s, `${nat.name} hat eine neue Hauptstadt: ${nat.capitalName}.`, 'capital', nat.id);
    }
    // Aufstände bei sehr niedriger Stabilität
    if (nat.stability < 22 && nat.resistShare > 0.05 && s.day % 10 === nat.id % 10 && rand(s) < 0.35) uprising(s, nat, 10 + randInt(s, 15));
  }
  // Verträge auslaufen lassen
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
    const u = s.relUntil[a * n + b];
    if (u > 0 && s.day >= u) {
      const r = relOf(s, a, b);
      if (r === Rel.NAP || r === Rel.CEASEFIRE) {
        setRel(s, a, b, Rel.PEACE);
        if (a === s.player || b === s.player) news(s, `${r === Rel.NAP ? 'Nichtangriffspakt' : 'Waffenstillstand'} mit ${s.nations[a === s.player ? b : a].name} ist ausgelaufen.`, 'info');
      }
    }
  }
  if (s.day % 10 === 0) driftOpinions(s);
  rollEvents(s);
  if (s.player >= 0) {
    // Missionen nur offline: sie hängen vom lokalen Spieler ab und würden online auseinanderlaufen
    if (!s.config.online) {
      if (s.day >= s.nextMissionDay) { generateMission(s); s.nextMissionDay = s.day + 18 + randInt(s, 15); }
      updateMissions(s);
    }
    const p = s.nations[s.player];
    let allies = 0;
    for (let k = 0; k < n; k++) if (allied(s, s.player, k)) allies++;
    if (allies === 0 && p.alive) s.noAllyCells = Math.max(s.noAllyCells, s.noAllyCells + Math.max(0, p.cells - (p as any)._lastCells || 0));
    (p as any)._lastCells = p.cells;
    if (p.cells > s.stats.maxCells) s.stats.maxCells = p.cells;
    if (p.power > s.stats.maxPower) s.stats.maxPower = p.power;
  }
  if (s.day % 20 === 0) coalitionCheck(s);
  if (s.day % 30 === 0) econNews(s);
  if (s.config.mode === 'survival' && s.config.mode !== ('turns' as any) && s.day >= s.nextWaveDay) { spawnWave(s); s.nextWaveDay = s.day + 300; }
  if (s.config.mode !== 'turns' && s.day % 10 === 0) snapTimelapse(s);
  // Angebote verfallen
  s.offers = s.offers.filter((o) => s.day - o.day < 30);
  checkVictory(s, playSec);
}

function driftOpinions(s: GameState) {
  const n = s.nations.length;
  for (let a = 0; a < n; a++) {
    if (!s.nations[a].alive) continue;
    for (let b = 0; b < n; b++) {
      if (a === b) continue;
      const r = relOf(s, a, b);
      const target = r === Rel.ALLIANCE ? 50 : r === Rel.WAR ? -50 : s.trade[a * n + b] ? 15 : r === Rel.NAP ? 10 : 0;
      const i = a * n + b;
      s.opinion[i] = Math.round(s.opinion[i] + (target - s.opinion[i]) * 0.04);
    }
  }
}

function econNews(s: GameState) {
  let best = -1, bv = -1;
  for (const nat of s.nations) if (nat.alive && nat.econSum > bv) { bv = nat.econSum; best = nat.id; }
  if (best >= 0 && best !== s.econLeader) {
    if (s.econLeader >= 0) news(s, `${s.nations[best].name} ist zur stärksten Wirtschaftsmacht aufgestiegen.`, 'econ', best);
    s.econLeader = best;
  }
}

/** Überlebensmodus: neue Angriffswelle */
export function spawnWave(s: GameState) {
  // Wellen richten sich nach dem lokalen Spieler – online nicht möglich (wäre nicht deterministisch)
  if (s.config.online) return;
  const p = s.player >= 0 ? s.nations[s.player] : null;
  if (!p || !p.alive) return;
  const k = s.survivalWave;
  const nat = s.nations.find((x) => x.wave === k + 1);
  if (!nat) return;
  const { w, h } = s.map;
  // Brückenkopf direkt an der Grenze des Spielers (fremdes oder neutrales Land neben eigenem Gebiet)
  let center = -1;
  for (let t = 0; t < 6000 && center < 0; t++) {
    const c = randInt(s, s.owner.length);
    if (s.owner[c] !== p.id || c === p.capital) continue;
    const x0 = c % w, y0 = (c / w) | 0;
    const nb = [x0 > 0 ? c - 1 : -1, x0 < w - 1 ? c + 1 : -1, y0 > 0 ? c - w : -1, y0 < h - 1 ? c + w : -1];
    for (const m of nb) {
      if (m < 0) continue;
      const o = s.owner[m];
      if (o === WATER || o === p.id || (o >= 0 && s.nations[o].wave)) continue;
      center = m; break;
    }
  }
  // Rückfall für Inselstaaten ohne Landgrenze: Landung an der eigenen Küste
  let coastLanding = false;
  if (center < 0) {
    for (let t = 0; t < 6000 && center < 0; t++) {
      const c = randInt(s, s.owner.length);
      if (s.owner[c] === p.id && c !== p.capital && (s.map.flags[c] & F_COAST)) { center = c; coastLanding = true; }
    }
  }
  if (center < 0) return;
  nat.alive = true;
  nat.cells = 0;
  const cx = center % w, cy = (center / w) | 0;
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
    if (dx * dx + dy * dy > 10) continue;
    const x = cx + dx, y = cy + dy;
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    const c = y * w + x;
    const o = s.owner[c];
    if (o === WATER || (o === p.id && !(coastLanding && dx * dx + dy * dy <= 2 && c !== p.capital))) continue;
    setOwner(s, c, nat.id);
  }
  if (nat.cells === 0) { nat.alive = false; return; }
  nat.capital = center; nat.originalCapital = center;
  const str = Math.max(30, p.strength * (0.35 + 0.15 * k));
  nat.units = new Array(UNIT_COUNT).fill(0);
  nat.units[0] = str * 0.45; nat.units[1] = str * 0.12; nat.units[2] = str * 0.1; nat.units[3] = str * 0.03;
  nat.money = 200 + k * 80;
  nat.manpowerCap = 50; nat.manpower = 10;
  s.survivalWave++;
  declareWar(s, nat.id, p.id, true);
  for (let j = 0; j < s.nations.length; j++) if (j !== nat.id && j !== p.id && s.nations[j].alive) setRel(s, nat.id, j, Rel.NAP, s.day + 9999);
  const units = nat.units.map((v) => v * 0.8);
  for (let i = 0; i < units.length; i++) nat.units[i] -= units[i];
  startAttack(s, nat.id, p.id, units, 'focused', p.capital >= 0 ? p.capital % w : cx, p.capital >= 0 ? (p.capital / w) | 0 : cy);
  news(s, `Angriffswelle ${s.survivalWave}: ${nat.name} landen nahe ${p.name}!`, 'war', nat.id);
}

// ---------- Rundenmodus ----------

export interface RoundSnapshot { cells: number; units: number; money: number; news: number; alliances: number }

export function roundSnapshot(s: GameState): RoundSnapshot {
  const p = s.player >= 0 ? s.nations[s.player] : null;
  let al = 0;
  if (p) for (let k = 0; k < s.nations.length; k++) if (allied(s, p.id, k)) al++;
  return { cells: p?.cells ?? 0, units: p ? unitCount(p.units) + s.attacks.filter((a) => a.attacker === p.id).reduce((t, a) => t + unitCount(a.units), 0) : 0, money: p?.money ?? 0, news: s.news.length, alliances: al };
}

export function apMax(s: GameState): number {
  const p = s.player >= 0 ? s.nations[s.player] : null;
  const apTech = TECHS.findIndex((t) => t.special === 'ap');
  return 5 + (p && p.techs[apTech] ? 1 : 0) + Math.min(2, Math.floor(s.turn.round / 15));
}

/** Startet die Auswertung: alle Aktionen werden gleichzeitig angewendet */
export function beginResolve(s: GameState, playerCmds: Command[] | Command[][]): string[] {
  const humanLists: Command[][] = playerCmds.length && Array.isArray(playerCmds[0]) ? (playerCmds as Command[][]) : [playerCmds as Command[]];
  const msgs: string[] = [];
  // KI plant mit eigenen Aktionspunkten
  const aiCmds: Command[] = [];
  for (const nat of s.nations) {
    if (!nat.alive || nat.isPlayer) continue;
    let ap = 5;
    aiThink(s, nat, (c) => {
      const cost = AP_COST[c.t];
      if (cost > ap) return { ok: false, msg: 'AP' };
      // Kosten werden bei der Prüfung nur gebucht, die Ausführung erfolgt unten gemeinsam
      ap -= cost;
      aiCmds.push(c);
      return { ok: true, msg: '' };
    }, 5);
    if (nat.alive && nat.autoEconomy) { /* bereits in aiThink */ }
  }
  // Abwechselnd ausführen, damit niemand bevorzugt wird
  const lists = [...humanLists.map((l) => l.slice()), aiCmds];
  const maxLen = Math.max(...lists.map((l) => l.length));
  for (let i = 0; i < maxLen; i++) for (const l of lists) {
    const c = l[i];
    if (!c) continue;
    const r = execCommand(s, c);
    if (c.n === s.player) msgs.push((r.ok ? '✓ ' : '✗ ') + r.msg);
  }
  for (const p of s.nations) if (p.isPlayer && p.alive) humanAutomation(s, p);
  s.turn.phase = 'resolve';
  s.turn.resolveTicks = TICKS_PER_DAY * 10;
  return msgs;
}

export function finishRound(s: GameState, before: RoundSnapshot, enemyLossBefore: number): RoundReport {
  const after = roundSnapshot(s);
  const p = s.player >= 0 ? s.nations[s.player] : null;
  const newNews = s.news.slice(before.news);
  const rep: RoundReport = {
    round: s.turn.round,
    gained: Math.max(0, after.cells - before.cells),
    lost: Math.max(0, before.cells - after.cells),
    myLosses: Math.max(0, before.units - after.units),
    enemyLosses: p ? Math.max(0, p.killedUnits - enemyLossBefore) : 0,
    income: p ? after.money - before.money : 0,
    alliances: newNews.filter((x) => x.kind === 'ally').map((x) => x.text),
    events: newNews.filter((x) => x.kind === 'event' || x.kind === 'econ' || x.kind === 'capital' || x.kind === 'elim').map((x) => x.text),
    wars: newNews.filter((x) => x.kind === 'war' || x.kind === 'peace').map((x) => x.text),
  };
  s.turn.round++;
  s.turn.phase = 'plan';
  s.turn.apMax = apMax(s);
  s.turn.ap = s.turn.apMax;
  s.turn.report = rep;
  snapTimelapse(s);
  if (s.config.mode === 'turns' && s.config.victory.includes('waves')) {
    // Überleben im Rundenmodus: alle 5 Runden eine Welle
  }
  if (s.config.mode === 'survival') { /* Echtzeit */ }
  if (s.config.turnSurvival && s.turn.round % 5 === 0) spawnWave(s);
  return rep;
}

export function survivalTurnCheck(s: GameState) {
  if (s.turn.round % 5 === 0) spawnWave(s);
}

export { score, rawAttack, atWar, addOpinion };

/**
 * Ein Simulationsschritt, identisch für Einzelspieler, Host und Online-Gäste.
 * Im Rundenmodus nur während der Auswertung aufrufen. Liefert true, wenn die Auswertung
 * damit endet – dann muss der Aufrufer sofort finishRound ausführen.
 */
export function stepTick(s: GameState, playSec: number): boolean {
  simTick(s, playSec);
  if (s.config.mode !== 'turns') return false;
  s.turn.resolveTicks--;
  return s.turn.resolveTicks <= 0;
}

/** Spielzeit für Zeitlimits: online aus den Ticks abgeleitet (auf allen Geräten gleich) */
export function playSecOf(s: GameState): number {
  return s.config.online ? s.tick / (10 * Math.max(1, s.config.speed || 1)) : s.playTimeSec;
}
