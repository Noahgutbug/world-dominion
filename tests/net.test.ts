import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { generateMap } from '../src/mapgen';
import { LoopbackHub } from '../src/net/transport';
import { NetSession } from '../src/net/session';
import { stateHash, snapshotRaw, snapshotRestore, mapHash, gzip, gunzip } from '../src/net/codec';
import type { GameConfig } from '../src/core/types';
import type { MapData } from '../src/mapgen/types';

const topo = JSON.parse(readFileSync('node_modules/world-atlas/countries-50m.json', 'utf8'));
const cfgOf = (over: Partial<GameConfig> = {}): GameConfig => ({
  mode: 'conquest', map: { type: 'europe', seed: 1, quality: 'low' }, playerCountry: '276', difficulty: 2, opponents: 20, speed: 1,
  victory: ['domination'], scoreRounds: 100, events: true, fog: true, startRes: 'normal', startKind: 'realistic', seed: 7,
  turnTimer: 0, timeLimitMin: 0, ...over,
});

const mapCache = new Map<string, MapData>();
const getMap = (cfg: GameConfig) => {
  const k = JSON.stringify(cfg.map);
  if (!mapCache.has(k)) mapCache.set(k, generateMap(cfg.map, topo));
  return mapCache.get(k)!;
};

/** Host + Gäste über den Speicher-Hub verbinden und starten */
async function setup(cfg: GameConfig, guests: { country: string | null; ownMap?: boolean }[]) {
  const hub = new LoopbackHub();
  const map = getMap(cfg);
  const host = new NetSession('host', hub.join(), 'TEST-1', 'id-host', 'Host');
  host.setConfig(cfg, map);
  host.pick(cfg.playerCountry);
  const cl: NetSession[] = [];
  for (let i = 0; i < guests.length; i++) {
    const g = new NetSession('client', hub.join(), 'TEST-1', 'id-g' + i, 'Gast' + i);
    // ownMap=false simuliert ein Gerät, dessen Karte abweicht → Karte wird mitgesendet
    g.hooks.loadMap = async (spec) => guests[i].ownMap === false ? generateMap({ ...spec, seed: spec.seed + 1 }, topo) : generateMap(spec, topo);
    cl.push(g);
  }
  await hub.flush();
  for (let i = 0; i < guests.length; i++) { cl[i].pick(guests[i].country); await hub.flush(); }
  host.hostStart();
  await waitFor(hub, () => cl.every((c) => c.s && !c.loading) && !host.waitingReady);
  return { hub, host, cl };
}

async function waitFor(hub: LoopbackHub, cond: () => boolean, tries = 400) {
  for (let i = 0; i < tries; i++) { await hub.flush(); if (cond()) return; await new Promise((r) => setTimeout(r, 5)); }
  throw new Error('Zeitüberschreitung');
}

/** Host läuft n Ticks, Gäste holen auf */
async function run(hub: LoopbackHub, host: NetSession, cl: NetSession[], ticks: number) {
  const target = host.s!.tick + ticks;
  while (host.s!.tick < target) { host.hostUpdate(100 * 5); await hub.flush(); for (const c of cl) c.pump(1000); }
  host.sync();
  await hub.flush();
  for (let i = 0; i < 5; i++) { for (const c of cl) c.pump(100000); await hub.flush(); }
}

describe('Online (Lockstep)', () => {
  it('Abbild ist bitgenau (Pack/Unpack, gzip)', async () => {
    const { createGame } = await import('../src/core/create');
    const { simTick } = await import('../src/core/tick');
    const cfg = cfgOf();
    const s = createGame(cfg, structuredClone(getMap(cfg)));
    for (let i = 0; i < 120; i++) simTick(s);
    const raw = snapshotRaw(s, false);
    const back = snapshotRestore(await gunzip(await gzip(raw)), getMap(cfg));
    expect(stateHash(back)).toBe(stateHash(s));
    for (let i = 0; i < 200; i++) { simTick(s); simTick(back); }
    expect(stateHash(back)).toBe(stateHash(s));
    expect(mapHash(getMap(cfg))).toBe(mapHash(generateMap(cfg.map, topo)));
    console.log('Abbild Europa (niedrig):', Math.round(raw.length / 1024), 'KiB roh,', Math.round((await gzip(raw)).length / 1024), 'KiB gzip');
  }, 60000);

  it('Echtzeit: drei Spieler bleiben synchron, Befehle aller Seiten wirken', async () => {
    const { hub, host, cl } = await setup(cfgOf(), [{ country: '250' }, { country: '616' }]);
    const hs = host.s!;
    const fr = hs.nations.findIndex((n) => n.key === '250');
    const pl = hs.nations.findIndex((n) => n.key === '616');
    expect(hs.nations[fr].isPlayer && hs.nations[pl].isPlayer && hs.nations[hs.player].isPlayer).toBe(true);
    expect(cl[0].s!.player).toBe(fr);
    expect(cl[1].s!.player).toBe(pl);
    await run(hub, host, cl, 60);
    // Befehle: Gast 0 baut und forscht, Gast 1 senkt Steuern, Host greift neutral/feindlich an
    const g0 = cl[0].s!;
    const cap = g0.nations[fr].capital;
    cl[0].sendCmd({ t: 'research', n: fr, tech: 0 });
    cl[0].sendCmd({ t: 'build', n: fr, btype: 0, cell: cap });
    cl[1].sendCmd({ t: 'tax', n: pl, value: 0.15 });
    // Fremde Nation steuern ist verboten
    cl[1].sendCmd({ t: 'tax', n: fr, value: 0.5 });
    await run(hub, host, cl, 400);
    for (const c of cl) { expect(c.s!.tick).toBe(hs.tick); expect(stateHash(c.s!)).toBe(stateHash(hs)); }
    expect(hs.nations[fr].researching === 0 || hs.nations[fr].techs[0]).toBeTruthy();
    expect(hs.buildings.some((b) => b.owner === fr)).toBe(true);
    expect(hs.nations[pl].tax).toBeCloseTo(0.15);
    expect(hs.nations[fr].tax).not.toBeCloseTo(0.5);
    expect(cl.every((c) => c.desyncs === 0)).toBe(true);
  }, 120000);

  it('Abweichung wird erkannt und per Abbild repariert; fremde Karte wird mitgesendet', async () => {
    const { hub, host, cl } = await setup(cfgOf({ seed: 11 }), [{ country: '250', ownMap: false }]);
    await run(hub, host, cl, 30);
    // Gast-Zustand absichtlich verfälschen
    const g = cl[0].s!;
    g.nations[g.player].money += 1234;
    await run(hub, host, cl, 120);
    expect(cl[0].desyncs).toBeGreaterThanOrEqual(1);
    await waitFor(hub, () => !cl[0].needSnap && !cl[0].loading);
    await run(hub, host, cl, 60);
    expect(cl[0].s!.tick).toBe(host.s!.tick);
    expect(stateHash(cl[0].s!)).toBe(stateHash(host.s!));
  }, 120000);

  it('Rundenmodus: Auswertung erst, wenn alle fertig sind; synchron', async () => {
    const { hub, host, cl } = await setup(cfgOf({ mode: 'turns' }), [{ country: '250' }]);
    const hs = host.s!;
    const fr = hs.nations.findIndex((n) => n.key === '250');
    host.endRound([]);
    for (let i = 0; i < 5; i++) host.hostUpdate(100);
    await hub.flush();
    expect(hs.turn.phase).toBe('plan'); // Gast fehlt noch
    expect(host.waitingFor().map((x) => x.nation)).toEqual([fr]);
    cl[0].endRound([{ t: 'tax', n: fr, value: 0.12 }]);
    await hub.flush();
    expect(hs.turn.phase).toBe('resolve');
    for (let i = 0; i < 200 && hs.turn.phase === 'resolve'; i++) { host.hostUpdate(100); await hub.flush(); cl[0].pump(1000); }
    await run(hub, host, cl, 0);
    expect(hs.turn.round).toBe(2);
    expect(cl[0].s!.turn.round).toBe(2);
    expect(hs.nations[fr].tax).toBeCloseTo(0.12);
    expect(stateHash(cl[0].s!)).toBe(stateHash(hs));
  }, 120000);

  it('Verlassen: KI übernimmt; Wiederverbinden gibt die Kontrolle zurück', async () => {
    const { hub, host, cl } = await setup(cfgOf(), [{ country: '250' }]);
    const fr = host.s!.nations.findIndex((n) => n.key === '250');
    await cl[0].t.close();
    await hub.flush();
    expect(host.s!.nations[fr].isPlayer).toBe(false);
    await run(hub, host, [], 50);
    const g = new NetSession('client', hub.join(), 'TEST-1', 'id-g0', 'Gast0');
    g.hooks.loadMap = async (spec) => generateMap(spec, topo);
    await waitFor(hub, () => !!g.s && !g.loading && host.s!.nations[fr].isPlayer);
    await run(hub, host, [g], 50);
    expect(g.s!.player).toBe(fr);
    expect(stateHash(g.s!)).toBe(stateHash(host.s!));
  }, 120000);
});
