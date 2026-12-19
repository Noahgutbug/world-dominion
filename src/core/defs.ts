// Statische Spieldefinitionen: Gelände, Einheiten, Gebäude, Regierungsformen, Persönlichkeiten.

export const WATER = -2;
export const NEUTRAL = -1;

export const enum T {
  PLAINS = 0,
  FOREST = 1,
  HILLS = 2,
  MOUNTAIN = 3,
  DESERT = 4,
  TUNDRA = 5,
  JUNGLE = 6,
  ICE = 7,
}

export const TERRAIN_NAMES = ['Ebene', 'Wald', 'Hügel', 'Gebirge', 'Wüste', 'Tundra', 'Dschungel', 'Eis'];
/** Verteidigungs-/Kostenfaktor pro Gelände */
export const TERRAIN_DEF = [1.0, 1.3, 1.3, 2.0, 1.1, 1.2, 1.5, 1.6];
/** Bewegungs-/Eroberungsgeschwindigkeit */
export const TERRAIN_SPEED = [1.0, 0.75, 0.75, 0.45, 0.85, 0.8, 0.6, 0.55];
/** Relative Bevölkerungsdichte */
export const TERRAIN_POP = [1.0, 0.6, 0.65, 0.25, 0.12, 0.15, 0.45, 0.02];
/** Panzer-Effektivität je Gelände */
export const TERRAIN_TANK = [1.0, 0.6, 0.75, 0.35, 0.95, 0.8, 0.45, 0.5];
export const TERRAIN_COLORS: [number, number, number][] = [
  [92, 122, 78], [52, 92, 60], [118, 118, 82], [128, 116, 104], [176, 152, 104], [128, 136, 120], [38, 96, 62], [210, 220, 228],
];

export const F_RIVER = 1, F_COAST = 2, F_CITY = 4, F_OIL = 8, F_ORE = 16, F_FERTILE = 32, F_LAKE = 64;

export type UnitKey = 'inf' | 'tank' | 'art' | 'air' | 'navy' | 'aa' | 'trans';
export interface UnitDef {
  key: UnitKey; name: string; short: string; cost: number; upkeep: number; time: number;
  atk: number; def: number; speed: number; oil: number; man: number; pros: string; cons: string;
}
export const UNITS: UnitDef[] = [
  { key: 'inf', name: 'Infanterie', short: 'Inf', cost: 6, upkeep: 0.025, time: 2, atk: 1.0, def: 1.3, speed: 1.0, oil: 0, man: 1,
    pros: 'Günstig, stark in Wald, Gebirge und Städten', cons: 'Langsam, schwach im offenen Gelände' },
  { key: 'tank', name: 'Panzer', short: 'Pz', cost: 24, upkeep: 0.1, time: 5, atk: 3.2, def: 2.0, speed: 1.7, oil: 0.04, man: 1,
    pros: 'Hohe Durchschlagskraft und Tempo in Ebenen und Wüsten', cons: 'Benötigt Öl, schwach in Wald, Dschungel und Gebirge' },
  { key: 'art', name: 'Artillerie', short: 'Art', cost: 18, upkeep: 0.07, time: 4, atk: 2.3, def: 1.8, speed: 0.8, oil: 0.01, man: 1,
    pros: '+50 % gegen Befestigungen, Städte und Gebirge', cons: 'Langsam, verwundbar ohne Infanterie' },
  { key: 'air', name: 'Luftstreitkräfte', short: 'Luft', cost: 50, upkeep: 0.22, time: 8, atk: 3.0, def: 1.2, speed: 2.4, oil: 0.08, man: 0.5,
    pros: 'Wirkt in jedem Gelände, beschleunigt Angriffe', cons: 'Teuer, wird von Luftabwehr ausgebremst' },
  { key: 'navy', name: 'Marine', short: 'Mar', cost: 60, upkeep: 0.25, time: 10, atk: 1.6, def: 2.4, speed: 1.5, oil: 0.08, man: 1,
    pros: 'Sichert Seetransporte, stark an Küsten', cons: 'Im Landesinneren fast wirkungslos' },
  { key: 'aa', name: 'Luftabwehr', short: 'FlA', cost: 14, upkeep: 0.05, time: 3, atk: 0.3, def: 1.4, speed: 0.9, oil: 0, man: 0.5,
    pros: 'Neutralisiert gegnerische Luftstreitkräfte', cons: 'Kaum Angriffskraft' },
  { key: 'trans', name: 'Transport', short: 'Trp', cost: 10, upkeep: 0.03, time: 2, atk: 0, def: 0.3, speed: 1.6, oil: 0.02, man: 0.5,
    pros: 'Erhöht Tempo, Versorgung und Seetransport-Kapazität', cons: 'Keine Kampfkraft' },
];
export const UNIT_COUNT = UNITS.length;
export const U_INF = 0, U_TANK = 1, U_ART = 2, U_AIR = 3, U_NAVY = 4, U_AA = 5, U_TRANS = 6;

export type BuildingKey = 'housing' | 'factory' | 'power' | 'refinery' | 'barracks' | 'lab' | 'port' | 'airport' | 'fort' | 'depot' | 'trade';
export interface BuildingDef {
  key: BuildingKey; name: string; cost: number; upkeep: number; time: number; maxLevel: number; desc: string; needsCoast?: boolean;
}
export const BUILDINGS: BuildingDef[] = [
  { key: 'housing', name: 'Wohngebiet', cost: 40, upkeep: 0.1, time: 6, maxLevel: 5, desc: '+Bevölkerungswachstum, +Steuern, +Rekrutierung' },
  { key: 'factory', name: 'Fabrik', cost: 70, upkeep: 0.25, time: 10, maxLevel: 5, desc: '+Industrie (Produktion und Einnahmen), braucht Energie' },
  { key: 'power', name: 'Kraftwerk', cost: 60, upkeep: 0.2, time: 8, maxLevel: 5, desc: '+Energie für Fabriken und Labore' },
  { key: 'refinery', name: 'Ölraffinerie', cost: 80, upkeep: 0.25, time: 10, maxLevel: 5, desc: '+Öl, stärker auf Ölvorkommen' },
  { key: 'barracks', name: 'Kaserne', cost: 50, upkeep: 0.15, time: 6, maxLevel: 5, desc: '+Rekrutierungskapazität, schnellere Ausbildung' },
  { key: 'lab', name: 'Forschungslabor', cost: 90, upkeep: 0.3, time: 12, maxLevel: 5, desc: '+Forschungspunkte, braucht Energie' },
  { key: 'port', name: 'Hafen', cost: 60, upkeep: 0.15, time: 8, maxLevel: 5, desc: 'Versorgungszentrum, Seetransporte, +Handel', needsCoast: true },
  { key: 'airport', name: 'Flughafen', cost: 80, upkeep: 0.25, time: 10, maxLevel: 5, desc: '+Wirkung der Luftstreitkräfte, +Aufklärung' },
  { key: 'fort', name: 'Verteidigungsanlage', cost: 45, upkeep: 0.12, time: 6, maxLevel: 5, desc: 'Starke lokale Verteidigung im Umkreis' },
  { key: 'depot', name: 'Versorgungslager', cost: 35, upkeep: 0.1, time: 5, maxLevel: 5, desc: 'Versorgungszentrum für Fronttruppen' },
  { key: 'trade', name: 'Handelszentrum', cost: 75, upkeep: 0.2, time: 10, maxLevel: 5, desc: '+Handelseinnahmen, +Ansehen' },
];
export const B_HOUSING = 0, B_FACTORY = 1, B_POWER = 2, B_REFINERY = 3, B_BARRACKS = 4, B_LAB = 5, B_PORT = 6, B_AIRPORT = 7, B_FORT = 8, B_DEPOT = 9, B_TRADE = 10;
export function buildingCost(type: number, level: number): number {
  return Math.round(BUILDINGS[type].cost * Math.pow(1.6, level));
}

export interface GovDef { key: string; name: string; desc: string; mods: Partial<Record<ModKey, number>> }
export type ModKey =
  | 'income' | 'industry' | 'research' | 'manpower' | 'attack' | 'defense' | 'stability' | 'growth'
  | 'trade' | 'weariness' | 'oil' | 'energy' | 'relations' | 'speed' | 'upkeep' | 'buildCost' | 'supply';

export const GOVERNMENTS: GovDef[] = [
  { key: 'demo', name: 'Demokratie', desc: '+Stabilität und Handel, schnellere Kriegsmüdigkeit', mods: { stability: 8, trade: 0.15, weariness: 0.3, research: 0.05 } },
  { key: 'rep', name: 'Republik', desc: '+Forschung, ausgewogen', mods: { research: 0.12, stability: 3 } },
  { key: 'mon', name: 'Monarchie', desc: '+Stabilität, geringere Kriegsmüdigkeit', mods: { stability: 10, weariness: -0.15, research: -0.05 } },
  { key: 'dict', name: 'Autokratie', desc: '+Rekrutierung und Angriff, −Handel und Forschung', mods: { manpower: 0.25, attack: 0.05, trade: -0.2, research: -0.1, relations: -0.2 } },
  { key: 'tech', name: 'Technokratie', desc: '+Industrie und Forschung, −Rekrutierung', mods: { industry: 0.12, research: 0.1, manpower: -0.15 } },
];

export const FOCUSES: GovDef[] = [
  { key: 'econ', name: 'Wirtschaftsmacht', desc: '+15 % Einnahmen, +10 % Industrie, −8 % Angriff', mods: { income: 0.15, industry: 0.1, attack: -0.08 } },
  { key: 'mil', name: 'Militärmacht', desc: '+12 % Angriff, +15 % Rekrutierung, −12 % Einnahmen', mods: { attack: 0.12, manpower: 0.15, income: -0.12 } },
  { key: 'sci', name: 'Forschungsnation', desc: '+30 % Forschung, −10 % Rekrutierung, −5 % Angriff', mods: { research: 0.3, manpower: -0.1, attack: -0.05 } },
  { key: 'trade', name: 'Handelsnation', desc: '+30 % Handel, +5 % Einnahmen, −8 % Verteidigung', mods: { trade: 0.3, income: 0.05, defense: -0.08 } },
  { key: 'dipl', name: 'Diplomatische Nation', desc: 'Bessere Beziehungen, +5 Stabilität, −8 % Angriff', mods: { relations: 0.5, stability: 5, attack: -0.08 } },
];

export type Personality = 'aggressive' | 'defensive' | 'diplomatic' | 'economic' | 'opportunist' | 'expansionist' | 'loyal' | 'unpredictable';
export const PERSONALITIES: Personality[] = ['aggressive', 'defensive', 'diplomatic', 'economic', 'opportunist', 'expansionist', 'loyal', 'unpredictable'];
export const PERSONALITY_NAMES: Record<Personality, string> = {
  aggressive: 'Aggressiv', defensive: 'Defensiv', diplomatic: 'Diplomatisch', economic: 'Wirtschaftlich',
  opportunist: 'Opportunistisch', expansionist: 'Expansionistisch', loyal: 'Loyal', unpredictable: 'Unberechenbar',
};
export interface PersonalityTraits { war: number; peace: number; ally: number; econ: number; army: number; expand: number; loyalty: number; chaos: number }
export const TRAITS: Record<Personality, PersonalityTraits> = {
  aggressive:   { war: 1.6, peace: 0.6, ally: 0.7, econ: 0.8, army: 1.4, expand: 1.2, loyalty: 0.5, chaos: 0.1 },
  defensive:    { war: 0.5, peace: 1.3, ally: 1.1, econ: 1.0, army: 1.2, expand: 0.7, loyalty: 0.8, chaos: 0.05 },
  diplomatic:   { war: 0.6, peace: 1.6, ally: 1.6, econ: 1.0, army: 0.9, expand: 0.8, loyalty: 0.8, chaos: 0.05 },
  economic:     { war: 0.6, peace: 1.3, ally: 1.0, econ: 1.5, army: 0.8, expand: 0.9, loyalty: 0.7, chaos: 0.05 },
  opportunist:  { war: 1.2, peace: 1.0, ally: 1.0, econ: 1.0, army: 1.0, expand: 1.1, loyalty: 0.3, chaos: 0.15 },
  expansionist: { war: 1.3, peace: 0.8, ally: 0.9, econ: 1.0, army: 1.2, expand: 1.6, loyalty: 0.6, chaos: 0.1 },
  loyal:        { war: 0.8, peace: 1.1, ally: 1.3, econ: 1.0, army: 1.0, expand: 0.9, loyalty: 1.0, chaos: 0.02 },
  unpredictable:{ war: 1.1, peace: 1.0, ally: 1.0, econ: 1.0, army: 1.1, expand: 1.1, loyalty: 0.3, chaos: 0.5 },
};

export const DIFFICULTIES = ['Anfänger', 'Einfach', 'Normal', 'Schwer', 'Extrem'];

export type AttackType = 'focused' | 'broad' | 'blitz' | 'careful' | 'auto';
export const ATTACK_TYPES: { key: AttackType; name: string; desc: string; dir: number; speed: number; loss: number }[] = [
  { key: 'focused', name: 'Gezielter Vorstoß', desc: 'Schmaler Keil in Pfeilrichtung', dir: 0.8, speed: 1.0, loss: 1.0 },
  { key: 'broad', name: 'Breiter Frontangriff', desc: 'Gleichmäßig entlang der ganzen Front', dir: 0.0, speed: 0.95, loss: 0.95 },
  { key: 'blitz', name: 'Schneller Durchbruch', desc: 'Sehr schnell, aber höhere Verluste', dir: 0.7, speed: 1.6, loss: 1.3 },
  { key: 'careful', name: 'Vorsichtiger Angriff', desc: 'Langsam, deutlich geringere Verluste', dir: 0.4, speed: 0.6, loss: 0.75 },
  { key: 'auto', name: 'Automatische Expansion', desc: 'Breitet sich in schwach verteidigte Gebiete aus', dir: 0.15, speed: 1.0, loss: 1.0 },
];

export const MAP_MODES = [
  { key: 'political', name: 'Politisch' },
  { key: 'military', name: 'Militär' },
  { key: 'economy', name: 'Wirtschaft' },
  { key: 'alliances', name: 'Bündnisse' },
  { key: 'terrain', name: 'Gelände' },
  { key: 'supply', name: 'Versorgung' },
] as const;
export type MapMode = (typeof MAP_MODES)[number]['key'];

/** Ticks pro Spieltag. Ein Tick = 100 ms bei 1x. */
export const TICKS_PER_DAY = 10;
