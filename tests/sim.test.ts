import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { generateMap } from '../src/mapgen';
import { createGame } from '../src/core/create';
import { simTick, beginResolve, finishRound, roundSnapshot } from '../src/core/tick';
import { execCommand } from '../src/core/commands';
import { serialize, deserialize } from '../src/core/serialize';
import { checkVictory } from '../src/core/victory';
import { unitCount } from '../src/core/state';
import type { GameConfig } from '../src/core/types';

const topo = JSON.parse(readFileSync('node_modules/world-atlas/countries-50m.json', 'utf8'));
const base = (over: Partial<GameConfig> = {}): GameConfig => ({
  mode: 'conquest', map: { type: 'europe', seed: 1, quality: 'low' }, playerCountry: '276', difficulty: 2, opponents: 30, speed: 1,
  victory: ['domination'], scoreRounds: 100, events: true, fog: true, startRes: 'normal', startKind: 'realistic', seed: 99,
  turnTimer: 0, timeLimitMin: 0, ...over,
});

describe('Simulation', () => {
  it('Echtzeit: läuft stabil, Truppen nie negativ, Felder konsistent', () => {
    const map = generateMap(base().map, topo);
    const s = createGame(base(), map);
    const p = s.nations[s.player];
    expect(p.name).toBe('Deutschland');
    const startMoney = p.money;
    const t0 = Date.now();
    for (let i = 0; i < 3000; i++) simTick(s);
    const dt = Date.now() - t0;
    let sum = 0;
    for (const n of s.nations) {
      for (const u of n.units) expect(u).toBeGreaterThanOrEqual(-1e-6);
      let c = 0; for (let i = 0; i < s.owner.length; i++) if (s.owner[i] === n.id) c++;
      expect(c).toBe(n.cells);
      sum += c;
    }
    const wars = s.news.filter((x) => x.kind === 'war').length;
    console.log('3000 ticks ms', dt, 'day', s.day, 'wars/news', wars, s.news.length, 'attacks', s.attacks.length, 'alive', s.nations.filter(n=>n.alive).length, 'player money', Math.round(startMoney), '->', Math.round(p.money), 'income', p.income.toFixed(1));
    console.log(s.news.slice(-12).map(n=>n.text).join('\n'));
    expect(s.day).toBe(300);
  }, 60000);

  it('Angriff erobert Gebiet und verbraucht Truppen', () => {
    const map = generateMap(base().map, topo);
    const s = createGame(base({ events: false }), map);
    const p = s.nations[s.player];
    const pl = s.nations.find((n) => n.name === 'Polen')!;
    const before = unitCount(p.units);
    const startCells = p.cells;
    // Zelle in Polen nahe der Grenze finden
    const cell = s.borderCell[p.id * (s.nations.length + 1) + pl.id];
    expect(cell).toBeGreaterThanOrEqual(0);
    const r = execCommand(s, { t: 'attack', n: p.id, cell, percent: 0.5, atype: 'broad' });
    expect(r.ok).toBe(true);
    const after = unitCount(p.units);
    expect(after).toBeGreaterThan(before * 0.45);
    expect(after).toBeLessThan(before * 0.6);
    const att = s.attacks.find((a) => a.attacker === p.id)!;
    for (let i = 0; i < 60; i++) simTick(s);
    expect(att.cellsTaken).toBeGreaterThan(30);
    console.log('cells', startCells, '->', p.cells, 'units', before.toFixed(1), '->', (unitCount(p.units) + s.attacks.filter(a=>a.attacker===p.id).reduce((t,a)=>t+unitCount(a.units),0)).toFixed(1), 'PL cells', pl.cells);
    expect(s.stats.battlesWon + 1).toBeGreaterThan(0);
  });

  it('Rundenmodus wertet gleichzeitig aus', () => {
    const cfg = base({ mode: 'turns' });
    const map = generateMap(cfg.map, topo);
    const s = createGame(cfg, map);
    const p = s.nations[s.player];
    const snap = roundSnapshot(s);
    const msgs = beginResolve(s, [{ t: 'recruit', n: p.id, unit: 0, count: 5 }]);
    expect(msgs.length).toBe(1);
    expect(s.turn.phase).toBe('resolve');
    while (s.turn.resolveTicks > 0) { simTick(s); s.turn.resolveTicks--; }
    const rep = finishRound(s, snap, 0);
    expect(rep.round).toBe(1);
    expect(s.turn.round).toBe(2);
    expect(s.day).toBe(10);
  });

  it('Speichern und Laden ergibt denselben Zustand', () => {
    const cfg = base();
    const map = generateMap(cfg.map, topo);
    const pristine = generateMap(cfg.map, topo);
    const s = createGame(cfg, map);
    for (let i = 0; i < 500; i++) simTick(s);
    const file = JSON.parse(JSON.stringify(serialize(s, pristine)));
    const map2 = generateMap(cfg.map, topo);
    const s2 = deserialize(file, map2);
    expect(s2.day).toBe(s.day);
    expect(Array.from(s2.owner)).toEqual(Array.from(s.owner));
    expect(s2.nations[s2.player].money).toBeCloseTo(s.nations[s.player].money, 3);
    expect(s2.nations.map((n) => n.cells)).toEqual(s.nations.map((n) => n.cells));
    // Weiterlaufen ohne Fehler
    for (let i = 0; i < 100; i++) simTick(s2);
    console.log('save size KB', Math.round(JSON.stringify(file).length / 1024));
  });

  it('Siegbedingung Weltherrschaft', () => {
    const cfg = base();
    const map = generateMap(cfg.map, topo);
    const s = createGame(cfg, map);
    let need = Math.ceil(s.map.landCells * 0.8);
    for (let i = 0; i < s.owner.length && need > 0; i++) if (s.owner[i] !== -2) { s.owner[i] = s.player; need--; }
    for (const n of s.nations) n.cells = 0;
    for (let i = 0; i < s.owner.length; i++) if (s.owner[i] >= 0) s.nations[s.owner[i]].cells++;
    checkVictory(s, 0);
    expect(s.playerWon).toBe(true);
  });

  it('Battle Royale und Dorf-Modus starten mit kleinen Gebieten', () => {
    for (const mode of ['royale', 'village'] as const) {
      const cfg = base({ mode, map: { type: 'fantasy', seed: 5, quality: 'low' }, playerCountry: 'F0', opponents: 8 });
      const map = generateMap(cfg.map, topo);
      const s = createGame(cfg, map);
      expect(s.nations.length).toBe(9);
      for (const n of s.nations) expect(n.cells).toBeLessThan(80);
      for (let i = 0; i < 600; i++) simTick(s);
      const p = s.nations[s.player];
      console.log(mode, 'player cells after 60 days', p.cells, 'neutral share', (s.owner.filter(o=>o===-1).length / s.map.landCells).toFixed(2));
    }
  });

  it('Balance: Spieler-Krieg führt nicht zum Zusammenbruch durch Dogpiling', () => {
    const cfg = base({ events: false, map: { type: 'europe', seed: 1, quality: 'medium' } });
    const s = createGame(cfg, generateMap(cfg.map, topo));
    const p = s.nations[s.player];
    const pl = s.nations.find((n) => n.name === 'Polen')!;
    const cell = s.borderCell[p.id * (s.nations.length + 1) + pl.id];
    expect(execCommand(s, { t: 'attack', n: p.id, cell, percent: 0.5, atype: 'focused' }).ok).toBe(true);
    const start = p.cells;
    for (let i = 0; i < 1200; i++) simTick(s);
    let enemies = 0;
    for (const n of s.nations) if (n.id !== p.id && n.alive && s.rel[p.id * s.nations.length + n.id] === 1) enemies++;
    console.log('Krieg DE-PL nach 120 Tagen: Felder', start, '->', p.cells, 'Feinde', enemies, 'Reserve', unitCount(p.units).toFixed(1));
    expect(p.alive).toBe(true);
    expect(p.cells).toBeGreaterThan(start * 0.8);
    expect(enemies).toBeLessThanOrEqual(3);
  }, 120000);

  it('Überleben: Wellen greifen Spieler mit Landgrenze und Inselstaaten an', () => {
    for (const country of ['250', '826']) {
      const cfg = base({ mode: 'survival', victory: ['waves'], events: false, playerCountry: country, map: { type: 'europe', seed: 1, quality: 'low' } });
      const s = createGame(cfg, generateMap(cfg.map, topo));
      const p = s.nations[s.player];
      s.nextWaveDay = s.day + 1;
      const start = p.cells;
      for (let i = 0; i < 30; i++) simTick(s);
      expect(s.survivalWave).toBe(1);
      const inv = s.nations.find((n) => n.wave === 1)!;
      expect(inv.alive).toBe(true);
      const attacking = s.attacks.some((a) => a.attacker === inv.id && a.target === p.id);
      expect(attacking || p.cells < start).toBe(true);
    }
  }, 120000);
});
