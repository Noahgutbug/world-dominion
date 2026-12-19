import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { generateMap } from '../src/mapgen';
import { WATER } from '../src/core/defs';

const topo = JSON.parse(readFileSync('node_modules/world-atlas/countries-50m.json', 'utf8'));

describe('Kartengenerierung', () => {
  it('Weltkarte hat realistische Rasterzahl und alle Länder', () => {
    const t0 = Date.now();
    const m = generateMap({ type: 'world', seed: 1, quality: 'high' }, topo);
    const dt = Date.now() - t0;
    console.log('world', m.w, m.h, 'land', m.landCells, 'countries', m.countries.length, 'cities', m.cities.length, 'ms', dt);
    expect(m.landCells).toBeGreaterThan(50000);
    expect(m.landCells).toBeLessThan(160000);
    const names = m.countries.map((c) => c.name);
    expect(names).toContain('Deutschland');
    expect(names).toContain('Malta');
    for (const c of m.countries) {
      expect(c.cells).toBeGreaterThanOrEqual(3);
      expect(m.initOwner[c.capitalCell]).toBe(m.countries.indexOf(c));
    }
    const de = m.countries.find((c) => c.name === 'Deutschland')!;
    const ru = m.countries.find((c) => c.name === 'Russland')!;
    console.log('DE cells', de.cells, 'RU cells', ru.cells, 'small:', m.countries.filter(c=>c.cells<6).map(c=>c.name).join(','));
  });
  it('Europa-Ausschnitt', () => {
    const m = generateMap({ type: 'europe', seed: 1, quality: 'medium' }, topo);
    console.log('europe', m.w, m.h, m.landCells, m.countries.length);
    expect(m.countries.length).toBeGreaterThan(30);
  });
  it('Fantasiewelt ist deterministisch', () => {
    const a = generateMap({ type: 'fantasy', seed: 42, quality: 'medium' }, null);
    const b = generateMap({ type: 'fantasy', seed: 42, quality: 'medium' }, null);
    console.log('fantasy', a.w, a.h, a.landCells, a.countries.length, a.cities.length);
    expect(a.landCells).toBe(b.landCells);
    expect(a.countries.map((c) => c.name)).toEqual(b.countries.map((c) => c.name));
    let water = 0; for (let i = 0; i < a.initOwner.length; i++) if (a.initOwner[i] === WATER) water++;
    expect(water / a.initOwner.length).toBeGreaterThan(0.4);
  });
  it('Inselwelt', () => {
    const m = generateMap({ type: 'islands', seed: 7, quality: 'low' }, null);
    console.log('islands', m.landCells, m.landmassSizes.length, m.countries.length);
    expect(m.landmassSizes.length).toBeGreaterThan(5);
  });
});
