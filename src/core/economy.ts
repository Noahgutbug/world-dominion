import {
  BUILDINGS, B_AIRPORT, B_BARRACKS, B_FACTORY, B_HOUSING, B_LAB, B_PORT, B_POWER, B_REFINERY, B_TRADE, F_OIL, F_ORE, GOVERNMENTS, UNITS, WATER,
} from './defs';
import { atWar, mod, news, recomputeMods, relOf, totalUnits } from './state';
import { TECHS } from './techs';
import { computeFortField } from './derived';
import type { GameState, Nation } from './types';
import { Rel } from './types';

/** Ein Wirtschaftstag: Einnahmen, Ausgaben, Produktion, Forschung, Stabilität */
export function economyDay(s: GameState, init = false, refresh = false) {
  const n = s.nations.length;
  const cells = new Int32Array(n), pop = new Float64Array(n), econ = new Float64Array(n), oilC = new Int32Array(n), oreC = new Int32Array(n);
  const resist = new Float64Array(n);
  const o = s.owner;
  const Nc = o.length;
  const growth = new Float32Array(n), integ = new Float32Array(n);
  const integrateId = TECHS.findIndex((t) => t.special === 'integrate');
  for (const nat of s.nations) {
    growth[nat.id] = 1 + mod(nat, 'growth') * 0.5 + nat.bsum[B_HOUSING] * 0.015;
    integ[nat.id] = nat.techs[integrateId] ? 4 : 2;
  }
  const { basePop, baseEcon, flags } = s.map;
  const grow = !init && s.day % 3 === 0;
  const land = s.land;
  for (let li = 0; li < land.length; li++) {
    const c = land[li];
    const ow = o[c];
    if (ow < 0) {
      // Neutrales Land erholt sich langsam
      if (grow) {
        s.pop[c] += (basePop[c] - s.pop[c]) * 0.006;
        s.econ[c] += (baseEcon[c] - s.econ[c]) * 0.006;
      }
      continue;
    }
    if (grow) {
      const g = growth[ow];
      s.pop[c] += (basePop[c] * g - s.pop[c]) * 0.009;
      s.econ[c] += (baseEcon[c] * g - s.econ[c]) * 0.012;
    }
    if (!init && s.resist[c] > 0) s.resist[c] = Math.max(0, s.resist[c] - integ[ow]);
    cells[ow]++;
    pop[ow] += s.pop[c];
    const r = s.resist[c] / 255;
    econ[ow] += s.econ[c] * (1 - r * 0.7);
    resist[ow] += r;
    if (flags[c] & F_OIL) oilC[ow]++;
    if (flags[c] & F_ORE) oreC[ow]++;
  }
  // Gebäude
  for (const nat of s.nations) nat.bsum.fill(0);
  let anyFortDone = false;
  const bUpArr = new Float64Array(n);
  for (const b of s.buildings) {
    if (b.owner < 0 || o[b.cell] !== b.owner) { if (b.owner >= 0 && o[b.cell] >= 0) b.owner = o[b.cell]; else if (o[b.cell] < 0) b.owner = -1; }
    if (b.owner < 0) continue;
    if (b.build > 0) {
      if (!init) {
        b.build--;
        if (b.build === 0) {
          if (b.type === 8) anyFortDone = true;
          if (b.owner === s.player) news(s, `${BUILDINGS[b.type].name} (Stufe ${b.level}) fertiggestellt.`, 'info', b.owner);
        }
      }
      continue;
    }
    s.nations[b.owner].bsum[b.type] += b.level;
    bUpArr[b.owner] += BUILDINGS[b.type].upkeep * b.level;
  }
  if (anyFortDone) computeFortField(s);

  const cityCount = new Int32Array(n);
  const citySize = new Float64Array(n);
  for (const city of s.map.cities) {
    const ow = o[city.cell];
    if (ow >= 0) { cityCount[ow]++; citySize[ow] += city.size; }
  }

  for (const nat of s.nations) {
    const i = nat.id;
    if (!nat.alive) continue;
    recomputeMods(s, nat);
    nat.mods = nat.mods.filter((m) => m.until > s.day);
    nat.cells = cells[i];
    nat.population = pop[i];
    nat.econSum = econ[i];
    nat.oilCells = oilC[i];
    nat.cityCount = cityCount[i];
    nat.resistShare = cells[i] ? resist[i] / cells[i] : 0;
    const B = nat.bsum;
    // Energie
    nat.energyProd = (cells[i] * 0.03 + 5 + B[B_POWER] * 28) * (1 + mod(nat, 'energy'));
    nat.energyUse = 2 + B[B_FACTORY] * 10 + B[B_LAB] * 8 + B[B_REFINERY] * 4 + citySize[i] * 1.5 + econ[i] * 0.0008;
    const eRatio = Math.min(1, nat.energyProd / Math.max(1, nat.energyUse));
    // Industrie
    nat.industry = (B[B_FACTORY] * 12 + econ[i] * 0.003 + oreC[i] * 0.4 + citySize[i]) * (0.4 + 0.6 * eRatio) * (1 + mod(nat, 'industry'));
    // Öl
    nat.oilProd = (oilC[i] * 0.45 + B[B_REFINERY] * 4 * (1 + Math.min(2, oilC[i] * 0.03))) * (1 + mod(nat, 'oil'));
    const all = totalUnits(s, i);
    let oilUse = 0, upkeep = 0;
    for (let u = 0; u < UNITS.length; u++) { oilUse += all[u] * UNITS[u].oil; upkeep += all[u] * UNITS[u].upkeep; }
    nat.oilUse = oilUse;
    nat.oil = Math.max(0, Math.min(5000, nat.oil + nat.oilProd - oilUse));
    // Handel
    let tradePartners = 0;
    for (let k = 0; k < n; k++) if (k !== i && s.trade[i * n + k] && s.nations[k].alive) tradePartners++;
    let sanctioned = 0;
    for (let k = 0; k < n; k++) if (k !== i && s.sanction[k * n + i] && s.nations[k].alive) sanctioned++;
    const stabF = 0.55 + nat.stability / 220;
    const taxes = econ[i] * nat.tax * 0.02 * stabF;
    const industryInc = nat.industry * 0.22;
    const trade = (econ[i] * 0.0018 * tradePartners + B[B_TRADE] * 3 + B[B_PORT] * 1.2) * (1 + mod(nat, 'trade')) * Math.max(0.3, 1 - sanctioned * 0.08);
    const cityInc = citySize[i] * 0.4 + cells[i] * s.rules.cellIncome;
    const resInc = oilC[i] * 0.12 + oreC[i] * 0.06;
    const gross = (taxes + industryInc + trade + cityInc + resInc) * (1 + mod(nat, 'income')) * s.rules.econ;
    upkeep *= 1 + mod(nat, 'upkeep');
    const bUp = bUpArr[i];
    const occupation = resist[i] * 0.02;
    const expenses = upkeep + bUp + occupation;
    nat.grossIncome = gross;
    nat.expenses = expenses;
    nat.income = gross - expenses;
    nat.incomeBreakdown = { Steuern: taxes, Industrie: industryInc, Handel: trade, Städte: cityInc, Rohstoffe: resInc, Militär: -upkeep, Gebäude: -bUp, Besatzung: -occupation };
    if (!init) {
      nat.money += nat.income;
      if (nat.isPlayer && nat.income > s.stats.peakIncome) s.stats.peakIncome = nat.income;
    }
    // Forschung
    nat.rpPerDay = (1 + econ[i] * 0.00055 + B[B_LAB] * 4 * eRatio + pop[i] * 0.000004 + cityCount[i] * 0.3) * (1 + mod(nat, 'research'));
    if (!init) {
      nat.research += nat.rpPerDay;
      if (nat.researching >= 0) {
        const t = TECHS[nat.researching];
        nat.researchDays++;
        const need = t.cost - nat.researchProgress;
        const use = Math.min(need, nat.research);
        nat.researchProgress += use;
        nat.research -= use;
        if (nat.researchProgress >= t.cost && nat.researchDays >= t.days) {
          nat.techs[t.id] = 1;
          nat.researching = -1;
          nat.researchProgress = 0;
          nat.researchDays = 0;
          recomputeMods(s, nat);
          if (nat.isPlayer) { s.stats.techsResearched++; news(s, `Forschung abgeschlossen: ${t.name}.`, 'info', i); }
        }
      }
    }
    // Rekrutierung
    nat.manpowerCap = Math.max(3, (pop[i] * 0.004 + cells[i] * s.rules.cellManpower * 12) * (1 + B[B_BARRACKS] * 0.08) * (1 + mod(nat, 'manpower')));
    if (!init) {
      const regen = Math.max(0.05, (pop[i] * 0.000035 + cells[i] * s.rules.cellManpower) * (1 + mod(nat, 'manpower')) * (1 + B[B_BARRACKS] * 0.12) * (0.5 + nat.stability / 200)) * s.rules.recruit;
      nat.manpower = Math.min(nat.manpowerCap, nat.manpower + regen);
      // Produktion
      let cap = (1.5 + nat.industry * 0.08) * (1 + B[B_BARRACKS] * 0.06) * s.rules.recruit;
      while (cap > 0 && nat.queue.length) {
        const q = nat.queue[0];
        const take = Math.min(cap, q.total - q.progress);
        q.progress += take;
        cap -= take;
        if (q.progress >= q.total - 1e-6) {
          nat.units[q.unit] += q.count;
          nat.queue.shift();
        }
      }
    }
    // Stabilität & Kriegsmüdigkeit
    let wars = 0;
    for (let k = 0; k < n; k++) if (k !== i && relOf(s, i, k) === Rel.WAR && s.nations[k].alive) wars++;
    if (!init) {
      if (wars > 0) nat.weariness = Math.min(100, nat.weariness + (0.06 + nat.recentLosses / Math.max(20, totalUnitsCount(all)) * 6) * (1 + mod(nat, 'weariness')));
      else nat.weariness = Math.max(0, nat.weariness - 0.3);
      nat.recentLosses *= 0.85;
      const target = 62 + (mod(nat, 'stability')) - (nat.tax - 0.2) * 120 - nat.weariness * 0.35 - nat.resistShare * 45
        - (nat.capital < 0 ? 15 : 0) - (nat.money < 0 ? 15 : 0) - Math.max(0, wars - 2) * 3 + (eRatio < 0.6 ? -5 : 0);
      nat.stability += (Math.max(0, Math.min(100, target)) - nat.stability) * 0.04;
      nat.reputation += (60 - nat.reputation) * 0.004;
      if (nat.money < 0) {
        // Schulden: Desertion
        for (let u = 0; u < nat.units.length; u++) nat.units[u] *= 0.995;
      }
    } else {
      if (!refresh) nat.stability = Math.max(20, Math.min(90, 62 + mod(nat, 'stability')));
    }
    nat.strength = 0;
    for (let u = 0; u < UNITS.length; u++) nat.strength += all[u] * (UNITS[u].atk + UNITS[u].def) / 2;
    const techCount = nat.techs.reduce((a, b) => a + b, 0);
    nat.power = nat.cells * 0.4 + econ[i] * 0.03 + nat.strength * 1.5 + techCount * 15 + nat.population * 0.00002;
    void atWar; void GOVERNMENTS; void B_AIRPORT;
  }
}

function totalUnitsCount(u: number[]) { let c = 0; for (const v of u) c += v; return c; }

export function techCount(nat: Nation) { return nat.techs.reduce((a, b) => a + b, 0); }
