import { generateFantasyMap } from './fantasyMap';
import type { MapData, MapSpec } from './types';
import { generateWorldMap } from './worldMap';

export const REAL_MAPS = ['world', 'europe', 'namerica', 'samerica', 'africa', 'asia', 'med'];

/** Erzeugt Kartendaten synchron (für Worker und Tests). */
export function generateMap(spec: MapSpec, topo: any): MapData {
  if (REAL_MAPS.includes(spec.type)) return generateWorldMap(topo, spec);
  return generateFantasyMap(spec);
}

export function mapTransferables(m: MapData): ArrayBuffer[] {
  return [
    m.terrain.buffer, m.flags.buffer, m.basePop.buffer, m.baseEcon.buffer, m.initOwner.buffer,
    m.landmass.buffer, m.continent.buffer, m.hiMask.buffer, ...m.rivers.map((r) => r.buffer),
  ] as ArrayBuffer[];
}
