import type { ModKey } from './defs';

export interface Tech {
  id: number; branch: number; tier: number; name: string; desc: string; cost: number; days: number;
  req: number[]; mods: Partial<Record<ModKey, number>>; special?: 'recon' | 'ap' | 'amphib' | 'integrate' | 'hegemony' | 'fastbuild';
}

export const BRANCHES = ['Militär', 'Wirtschaft', 'Infrastruktur', 'Diplomatie', 'Wissenschaft'];

type Def = [string, string, Partial<Record<ModKey, number>>, Tech['special']?, string[]?];

const DEFS: Def[][] = [
  [
    ['Moderne Infanterie', '+8 % Angriff', { attack: 0.08 }],
    ['Schnellere Rekrutierung', '+20 % Rekrutierungskapazität', { manpower: 0.2 }],
    ['Bessere Verteidigung', '+12 % Verteidigung', { defense: 0.12 }],
    ['Mechanisierte Kriegsführung', '+10 % Eroberungstempo', { speed: 0.1 }],
    ['Verbesserte Artillerie', '+7 % Angriff', { attack: 0.07 }],
    ['Luftüberlegenheit', '+6 % Angriff, +5 % Tempo', { attack: 0.06, speed: 0.05 }],
    ['Amphibische Operationen', 'Seelandungen 35 % günstiger, größere Reichweite', {}, 'amphib'],
    ['Kombinierte Waffen', '+10 % Angriff, +6 % Verteidigung', { attack: 0.1, defense: 0.06 }, undefined, ['Computertechnik']],
    ['Elite-Streitkräfte', '+8 % Angriff, −12 % Unterhalt', { attack: 0.08, upkeep: -0.12 }],
  ],
  [
    ['Steuerreform', '+8 % Einnahmen', { income: 0.08 }],
    ['Verbesserte Produktion', '+12 % Industrie', { industry: 0.12 }],
    ['Rohstofferschließung', '+25 % Ölförderung', { oil: 0.25 }],
    ['Höhere Steuereinnahmen', '+8 % Einnahmen, −2 Stabilität', { income: 0.08, stability: -2 }],
    ['Freihandel', '+20 % Handelsgewinne', { trade: 0.2 }],
    ['Automatisierung', '+15 % Industrie', { industry: 0.15 }, undefined, ['Computertechnik']],
    ['Größere Handelsgewinne', '+25 % Handel', { trade: 0.25 }],
    ['Wirtschaftswunder', '+12 % Einnahmen, +20 % Wachstum', { income: 0.12, growth: 0.2 }],
  ],
  [
    ['Straßennetz', '+8 % Tempo, +10 % Versorgung', { speed: 0.08, supply: 0.1 }],
    ['Effizientere Energieversorgung', '+20 % Energie', { energy: 0.2 }],
    ['Verbesserte Logistik', '+25 % Versorgungsreichweite', { supply: 0.25 }],
    ['Schnellbau', '−20 % Baukosten', { buildCost: -0.2 }, 'fastbuild'],
    ['Eisenbahnnetz', '+10 % Tempo, +10 % Industrie', { speed: 0.1, industry: 0.1 }],
    ['Kernkraft', '+35 % Energie', { energy: 0.35 }],
    ['Satellitenaufklärung', 'Hebt den Nebel des Krieges auf', {}, 'recon', ['Raumfahrt']],
    ['Intelligente Netze', '+15 % Energie, +5 % Industrie', { energy: 0.15, industry: 0.05 }],
  ],
  [
    ['Diplomatischer Dienst', 'Bessere Beziehungen', { relations: 0.3 }],
    ['Propaganda', '−25 % Kriegsmüdigkeit', { weariness: -0.25 }],
    ['Erhöhte politische Stabilität', '+6 Stabilität', { stability: 6 }],
    ['Kulturaustausch', 'Bessere Beziehungen, +5 % Handel', { relations: 0.3, trade: 0.05 }],
    ['Integration', 'Widerstand in eroberten Gebieten sinkt doppelt so schnell', {}, 'integrate'],
    ['Internationale Organisationen', '+10 % Handel, bessere Beziehungen', { trade: 0.1, relations: 0.3 }],
    ['Krisenmanagement', '+5 Stabilität, −15 % Kriegsmüdigkeit', { stability: 5, weariness: -0.15 }],
    ['Hegemonie', '+4 Stabilität, Koalitionen bilden sich später', { stability: 4 }, 'hegemony'],
  ],
  [
    ['Universitäten', '+15 % Forschung', { research: 0.15 }],
    ['Gesundheitswesen', '+30 % Bevölkerungswachstum', { growth: 0.3 }],
    ['Computertechnik', '+15 % Forschung', { research: 0.15 }],
    ['Schnellere Forschung', '+20 % Forschung', { research: 0.2 }],
    ['Strategische Planung', '+1 Aktionspunkt im Rundenmodus, +5 % Tempo', { speed: 0.05 }, 'ap'],
    ['Raumfahrt', '+10 % Forschung', { research: 0.1 }],
    ['Künstliche Intelligenz', '+20 % Forschung, +5 % Industrie', { research: 0.2, industry: 0.05 }],
    ['Quantencomputer', '+25 % Forschung', { research: 0.25 }],
    ['Fusionsenergie', '+50 % Energie', { energy: 0.5 }],
  ],
];

export const TECHS: Tech[] = [];
for (let b = 0; b < DEFS.length; b++) {
  DEFS[b].forEach((d, tier) => {
    const id = TECHS.length;
    TECHS.push({
      id, branch: b, tier, name: d[0], desc: d[1], mods: d[2], special: d[3],
      cost: Math.round(60 * Math.pow(1.42, tier)), days: 4 + tier * 2,
      req: tier > 0 ? [id - 1] : [],
    });
  });
}
// Querverweise auflösen
for (let b = 0; b < DEFS.length; b++) DEFS[b].forEach((d, tier) => {
  if (!d[4]) return;
  const t = TECHS.find((x) => x.branch === b && x.tier === tier)!;
  for (const n of d[4]) { const r = TECHS.find((x) => x.name === n); if (r) t.req.push(r.id); }
});

export const TECH_BY_SPECIAL = (sp: Tech['special']) => TECHS.find((t) => t.special === sp)!.id;

export function canResearch(techs: number[], id: number): boolean {
  if (techs[id]) return false;
  return TECHS[id].req.every((r) => techs[r]);
}
