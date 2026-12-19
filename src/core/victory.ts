import { allied, news } from './state';
import { techCount } from './economy';
import { TECHS } from './techs';
import type { GameState, Nation, VictoryKind } from './types';

export const VICTORY_NAMES: Record<VictoryKind, string> = {
  domination: 'Weltherrschaft (80 % der Landfläche)', total: 'Vollständige Eroberung', capitals: 'Kontrolle aller Hauptstädte',
  economic: 'Wirtschaftlicher Sieg', science: 'Wissenschaftlicher Sieg', alliance: 'Bündnissieg', score: 'Höchste Punktzahl',
  last: 'Letzte verbleibende Nation', endless: 'Endlosmodus', waves: 'Überlebe 10 Angriffswellen',
};

export function score(s: GameState, n: Nation): number {
  return Math.round(n.cells * 1 + n.econSum * 0.04 + n.strength * 0.8 + techCount(n) * 30 + n.citiesCaptured * 15 + n.population * 0.00001);
}

function liveNations(s: GameState) { return s.nations.filter((n) => n.alive); }

/** Prüft Sieg- und Niederlagebedingungen. Gibt true zurück, wenn sich etwas geändert hat. */
export function checkVictory(s: GameState, playSec: number): boolean {
  if (s.winner >= 0 && !s.continueAfterEnd) return false;
  if (s.winner >= 0) return false;
  const land = Math.max(1, s.map.landCells);
  const p = s.player >= 0 ? s.nations[s.player] : null;
  const live = liveNations(s);
  const vk = s.config.victory;
  const win = (n: number, kind: string) => {
    s.winner = n; s.winKind = kind;
    if (n === s.player) s.playerWon = true; else if (s.player >= 0) s.playerLost = true;
    news(s, `${s.nations[n].name} hat gewonnen: ${kind}.`, 'info', n);
    return true;
  };
  // Niederlage durch Auslöschung
  // (nur lokale Kennzeichnung – darf den weiteren Ablauf nicht beeinflussen, sonst laufen Online-Partien auseinander)
  if (p && !p.alive) s.playerLost = true;
  for (const n of live) {
    if (vk.includes('domination') && n.cells >= land * 0.8) return win(n.id, VICTORY_NAMES.domination);
    if (vk.includes('last') && live.length === 1) return win(n.id, VICTORY_NAMES.last);
  }
  if (live.length === 1 && (vk.includes('total') || vk.includes('last'))) return win(live[0].id, VICTORY_NAMES.total);
  // Spielerbezogene Siegbedingungen für alle menschlichen Spieler (online mehrere)
  let ecoTotal = 0, ecoHolder = false;
  for (const n of live) ecoTotal += n.econSum;
  for (const p of live) {
    if (!p.isPlayer) continue;
    if (vk.includes('total') && live.length === 1) return win(p.id, VICTORY_NAMES.total);
    if (vk.includes('capitals')) {
      const caps = s.nations.filter((n) => n.originalCapital >= 0 && n.id !== p.id && !n.wave);
      if (caps.length && caps.every((n) => s.owner[n.originalCapital] === p.id)) return win(p.id, VICTORY_NAMES.capitals);
    }
    if (vk.includes('economic') && p.econSum >= ecoTotal * 0.45) {
      ecoHolder = true;
      if (++s.ecoStreak >= 30) return win(p.id, VICTORY_NAMES.economic);
    }
    if (vk.includes('science') && techCount(p) >= TECHS.length) return win(p.id, VICTORY_NAMES.science);
    if (vk.includes('alliance')) {
      let cells = p.cells;
      for (const n of live) if (allied(s, p.id, n.id)) cells += n.cells;
      if (cells >= land * 0.8) return win(p.id, VICTORY_NAMES.alliance);
    }
    if (vk.includes('waves') && s.survivalWave >= 10 && !s.nations.some((n) => n.wave && n.alive)) return win(p.id, VICTORY_NAMES.waves);
  }
  if (!ecoHolder) s.ecoStreak = 0;
  // Punktwertung
  const rounds = s.config.mode === 'turns' ? s.turn.round - 1 : Math.floor(s.day / 10);
  const timeUp = s.config.timeLimitMin > 0 && playSec >= s.config.timeLimitMin * 60;
  if ((vk.includes('score') && rounds >= s.config.scoreRounds) || timeUp) {
    let best = live[0];
    for (const n of live) if (score(s, n) > score(s, best)) best = n;
    return win(best.id, timeUp ? 'Höchste Punktzahl bei Zeitablauf' : VICTORY_NAMES.score);
  }
  return false;
}
