/// <reference lib="webworker" />
import { generateMap, mapTransferables, REAL_MAPS } from './index';
import type { MapSpec } from './types';

let topoCache: any = null;

self.onmessage = async (e: MessageEvent<{ id: number; spec: MapSpec; topoUrl: string }>) => {
  const { id, spec, topoUrl } = e.data;
  try {
    if (REAL_MAPS.includes(spec.type) && !topoCache) {
      const res = await fetch(topoUrl);
      topoCache = await res.json();
    }
    const map = generateMap(spec, topoCache);
    (self as unknown as Worker).postMessage({ id, map }, mapTransferables(map));
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String((err as Error)?.stack ?? err) });
  }
};
