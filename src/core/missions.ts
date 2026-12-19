import { allied, news, randInt } from './state';
import { TECHS } from './techs';
import type { GameState, Mission } from './types';

type Kind = 'cities' | 'island' | 'alliances' | 'economy' | 'survive' | 'noally' | 'continent' | 'cells' | 'research' | 'army';

function measure(s: GameState, kind: Kind): number {
  const p = s.nations[s.player];
  switch (kind) {
    case 'cities': return p.citiesCaptured;
    case 'alliances': { let c = 0; for (let k = 0; k < s.nations.length; k++) if (allied(s, s.player, k)) c++; return c; }
    case 'economy': return Math.round(p.income);
    case 'survive': return s.config.mode === 'turns' ? s.turn.round : Math.floor(s.day / 10);
    case 'cells': return p.cells;
    case 'research': return p.techs.reduce((a, b) => a + b, 0);
    case 'army': return Math.round(p.strength);
    case 'noally': return s.noAllyCells;
    case 'island': return ownsIsland(s) ? 1 : 0;
    case 'continent': return Math.round(bestContinentShare(s) * 100);
  }
}

export function ownsIsland(s: GameState): boolean {
  const lm = s.map.landmass, sizes = s.map.landmassSizes;
  const own = new Map<number, number>();
  for (let c = 0; c < s.owner.length; c++) if (s.owner[c] === s.player) own.set(lm[c], (own.get(lm[c]) ?? 0) + 1);
  for (const [id, cnt] of own) if (sizes[id] >= 3 && cnt === sizes[id] && sizes[id] < s.map.landCells * 0.2) return true;
  return false;
}

export function bestContinentShare(s: GameState): number {
  const names = s.map.continentNames.length;
  const tot = new Int32Array(names), own = new Int32Array(names);
  for (let c = 0; c < s.owner.length; c++) {
    const k = s.map.continent[c];
    if (!k) continue;
    tot[k]++;
    if (s.owner[c] === s.player) own[k]++;
  }
  let best = 0;
  for (let k = 1; k < names; k++) if (tot[k] > 0) best = Math.max(best, own[k] / tot[k]);
  return best;
}

export function generateMission(s: GameState) {
  if (s.player < 0) return;
  const p = s.nations[s.player];
  if (!p.alive) return;
  const active = s.missions.filter((m) => !m.done && !m.failed);
  if (active.length >= 3) return;
  const kinds: Kind[] = ['cities', 'island', 'alliances', 'economy', 'survive', 'noally', 'continent', 'cells', 'research', 'army'];
  const used = new Set(active.map((m) => m.kind));
  const avail = kinds.filter((k) => !used.has(k));
  const kind = avail[randInt(s, avail.length)];
  const cur = measure(s, kind);
  const turns = s.config.mode === 'turns';
  let target = 0, title = '', desc = '', days = 60;
  const reward: Mission['reward'] = {};
  const inc = Math.max(10, Math.abs(p.income));
  switch (kind) {
    case 'cities': target = cur + 3; title = 'Erobere drei Städte'; desc = 'Nimm drei Städte ein.'; reward.money = Math.round(inc * 8); days = 80; break;
    case 'island': target = 1; title = 'Kontrolliere eine Insel'; desc = 'Besitze eine Landmasse vollständig.'; reward.research = 80; days = 120; break;
    case 'alliances': target = cur + 2; title = 'Schließe zwei Bündnisse'; desc = 'Gewinne zwei neue Verbündete.'; reward.stability = 8; reward.money = Math.round(inc * 4); days = 90; break;
    case 'economy': target = Math.round(Math.max(cur, 5) * 1.3 + 5); title = 'Wirtschaftsleistung'; desc = `Erreiche ein Nettoeinkommen von ${target} pro Tag.`; reward.research = 60; days = 90; break;
    case 'survive': target = cur + 10; title = turns ? 'Überlebe zehn Runden' : 'Überlebe 100 Tage'; desc = 'Halte deine Nation am Leben.'; reward.manpower = Math.round(p.manpowerCap * 0.2); days = 105; break;
    case 'noally': target = s.noAllyCells + Math.max(25, Math.round(p.cells * 0.1)); title = 'Ohne Bündnisse'; desc = 'Erobere Gebiete, während du keine Verbündeten hast.'; reward.money = Math.round(inc * 6); days = 100; break;
    case 'continent': target = 100; title = 'Kontrolliere einen Kontinent'; desc = 'Beherrsche einen ganzen Kontinent.'; reward.money = Math.round(inc * 20); reward.stability = 10; days = 400; break;
    case 'cells': target = cur + Math.max(20, Math.round(cur * 0.2)); title = 'Expansion'; desc = `Vergrößere dein Gebiet auf ${target} Felder.`; reward.money = Math.round(inc * 5); days = 70; break;
    case 'research': target = Math.min(TECHS.length, cur + 2); title = 'Forschungsoffensive'; desc = 'Schließe zwei Technologien ab.'; reward.money = Math.round(inc * 4); days = 80; break;
    case 'army': target = Math.round(Math.max(cur, 10) * 1.25); title = 'Aufrüstung'; desc = `Erreiche eine Militärstärke von ${target}.`; reward.research = 50; days = 70; break;
  }
  if (target <= cur && kind !== 'survive') return;
  s.missions.push({ id: s.nextId++, kind, title, desc, target, base: cur, progress: cur, reward, until: s.day + days, done: false, failed: false });
}

export function updateMissions(s: GameState) {
  if (s.player < 0) return;
  const p = s.nations[s.player];
  for (const m of s.missions) {
    if (m.done || m.failed) continue;
    m.progress = measure(s, m.kind as Kind);
    if (m.progress >= m.target) {
      m.done = true;
      if (m.reward.money) p.money += m.reward.money;
      if (m.reward.research) p.research += m.reward.research;
      if (m.reward.stability) p.stability = Math.min(100, p.stability + m.reward.stability);
      if (m.reward.manpower) p.manpower += m.reward.manpower;
      s.stats.missionsDone++;
      news(s, `Mission erfüllt: ${m.title}.`, 'mission', s.player);
    } else if (s.day > m.until) {
      m.failed = true;
      news(s, `Mission abgelaufen: ${m.title}.`, 'mission', s.player);
    }
  }
  if (s.missions.length > 30) s.missions = s.missions.filter((m) => !m.done && !m.failed).concat(s.missions.filter((m) => m.done || m.failed).slice(-10));
}
