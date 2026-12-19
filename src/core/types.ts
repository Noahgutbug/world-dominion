import type { AttackType, ModKey, Personality } from './defs';
import type { MapData, MapSpec } from '../mapgen/types';

export type GameMode = 'conquest' | 'turns' | 'blitz' | 'royale' | 'village' | 'survival' | 'sandbox' | 'tutorial';
export type VictoryKind = 'domination' | 'total' | 'capitals' | 'economic' | 'science' | 'alliance' | 'score' | 'last' | 'endless' | 'waves';

export interface FlagDesign {
  pattern: number; // 0..9
  colors: [string, string, string];
  emblem: number; // 0 keins
}

export interface CustomNation {
  name: string;
  capital: string;
  color: string;
  flag: FlagDesign;
  gov: number;
  focus: number;
  startCell: number; // Zelle auf der Karte; -1 = anstelle des gewählten Landes
}

export interface GameConfig {
  mode: GameMode;
  map: MapSpec;
  playerCountry: string | null; // Länderschlüssel; null = Beobachter
  custom?: CustomNation;
  difficulty: number; // 0..4
  opponents: number; // maximale Anzahl KI-Nationen
  speed: number;
  victory: VictoryKind[];
  scoreRounds: number;
  events: boolean;
  fog: boolean;
  startRes: 'low' | 'normal' | 'high';
  startKind: 'realistic' | 'random';
  seed: number;
  turnTimer: number; // 0 = unbegrenzt
  timeLimitMin: number; // 0 = keins
  dailyId?: string;
  scenarioName?: string;
  challengeId?: string;
  turnSurvival?: boolean;
  /** Online-Partie: Länderschlüssel aller menschlichen Spieler (Host zuerst) */
  online?: { humans: string[] };
}

export interface Mod { key: ModKey; value: number; until: number; src: string }

export interface ProdItem { unit: number; count: number; progress: number; total: number }

export interface Nation {
  id: number;
  key: string;
  name: string;
  color: [number, number, number];
  flag: FlagDesign;
  isPlayer: boolean;
  alive: boolean;
  personality: Personality;
  gov: number;
  focus: number;
  capital: number; // Zelle, -1 = keine
  capitalName: string;
  originalCapital: number;
  capitalLostDay: number;
  money: number;
  oil: number;
  research: number; // angesammelte Punkte (nicht ausgegeben)
  manpower: number; // Rekrutierungskapazität (Einheiten)
  stability: number; // 0..100
  weariness: number; // 0..100
  reputation: number; // 0..100
  tax: number; // 0.05 .. 0.5
  units: number[]; // Reserve
  queue: ProdItem[];
  techs: number[]; // 0/1 je Technologie
  researching: number; // Tech-Index oder -1
  researchProgress: number;
  researchDays: number;
  mods: Mod[];
  autoEconomy: boolean;
  autoArmy: boolean;
  autoDefense: boolean;
  defenseLines: Record<number, number>; // Gegner-ID -> Tag bis
  // Gecachte Werte (pro Wirtschaftstag neu)
  cells: number;
  population: number;
  income: number; // netto pro Tag
  grossIncome: number;
  expenses: number;
  incomeBreakdown: Record<string, number>;
  energyProd: number;
  energyUse: number;
  industry: number;
  oilProd: number;
  oilUse: number;
  rpPerDay: number;
  manpowerCap: number;
  strength: number;
  power: number;
  // Statistik
  peakCells: number;
  startCells: number;
  lostUnits: number;
  killedUnits: number;
  citiesCaptured: number;
  aiNext: number;
  aiGoal: number; // Zielnation
  aiMemory: Record<number, number>; // Groll gegenüber Nationen
  eliminatedDay: number;
  killedBy?: number;
  wave?: number;
  mc: Record<string, number>;
  warStart: Record<number, number>;
  hasPort: boolean;
  bsum: number[];
  oilCells: number;
  econSum: number;
  resistShare: number;
  cityCount: number;
  recentLosses: number;
}

export interface Attack {
  id: number;
  attacker: number;
  target: number; // Nation oder -1 neutral
  units: number[];
  type: AttackType;
  tx: number; // Zielpunkt (Rasterkoordinate) oder -1
  ty: number;
  sx: number; // Startpunkt
  sy: number;
  progress: number;
  cellsTaken: number;
  startDay: number;
  initialStrength: number;
  naval: boolean;
  transit: number; // verbleibende Ticks Seetransport
  landCell: number;
  retreating: number; // >0: Ticks bis Rückkehr
  fx: number; // aktuelle Frontmitte
  fy: number;
  lastTakeTick: number;
}

export interface Building { id: number; type: number; level: number; cell: number; owner: number; build: number }

export const enum Rel { PEACE = 0, WAR = 1, ALLIANCE = 2, NAP = 3, CEASEFIRE = 4 }

export interface Treaty { a: number; b: number; trade: boolean; sanction: boolean }

export interface NewsItem { day: number; text: string; kind: 'war' | 'peace' | 'ally' | 'capital' | 'event' | 'econ' | 'elim' | 'info' | 'mission'; nation?: number }

export interface EventChoice { label: string; desc: string }
export interface PendingEvent { id: number; def: number; nation: number; day: number; title: string; text: string; choices: EventChoice[] }

export interface Mission {
  id: number; kind: string; title: string; desc: string; target: number; base: number; progress: number;
  reward: { money?: number; research?: number; stability?: number; manpower?: number }; until: number; done: boolean; failed: boolean;
}

export interface DiploOffer { id: number; from: number; to: number; kind: string; amount: number; day: number; text: string }

export interface RoundReport {
  round: number; gained: number; lost: number; myLosses: number; enemyLosses: number; income: number;
  alliances: string[]; events: string[]; wars: string[];
}

export interface GameStats {
  maxCells: number; maxPower: number; battlesWon: number; citiesTaken: number; capitalsTaken: number;
  alliancesMade: number; warsDeclared: number; techsResearched: number; buildingsBuilt: number; unitsRecruited: number;
  eventsSeen: number; missionsDone: number; treatiesBroken: number; navalLandings: number; peakIncome: number; pocketsCaptured: number;
  recorded?: number;
}

export interface TimelapseData { initial: Int16Array; frames: { day: number; data: Int32Array }[]; lastSnap: Int16Array }

export interface GameState {
  version: number;
  config: GameConfig;
  map: MapData;
  rngState: number;
  tick: number;
  day: number;
  owner: Int16Array;
  core: Int16Array; // ursprünglicher Besitzer
  supply: Uint8Array;
  resist: Uint8Array;
  pop: Float32Array;
  econ: Float32Array;
  neutralDef: Uint8Array;
  buildings: Building[];
  bAt: Int32Array; // Zelle -> Gebäudeindex+1 (0 = keins)
  nations: Nation[];
  player: number; // -1 = Beobachter
  attacks: Attack[];
  rel: Uint8Array; // n*n Beziehungstyp
  opinion: Int8Array; // n*n -100..100
  relUntil: Int32Array; // n*n Tag bis (für Waffenstillstand / NAP)
  trade: Uint8Array; // n*n Handelsabkommen
  sanction: Uint8Array; // n*n Sanktion von a gegen b
  border: Uint32Array; // n*n gemeinsame Grenzlänge
  news: NewsItem[];
  pendingEvents: PendingEvent[];
  offers: DiploOffer[];
  missions: Mission[];
  nextId: number;
  turn: { round: number; phase: 'plan' | 'resolve'; ap: number; apMax: number; resolveTicks: number; planStart: number; report: RoundReport | null };
  winner: number; // -1 offen
  winKind: string;
  playerWon: boolean;
  playerLost: boolean;
  continueAfterEnd: boolean;
  stats: GameStats;
  timelapse: TimelapseData;
  dirty: { x0: number; y0: number; x1: number; y1: number; any: boolean };
  ownerVersion: number;
  survivalWave: number;
  nextWaveDay: number;
  econLeader: number;
  playTimeSec: number;
  lastEventDay: number;
  pendingPocketCheck: number;
  rules: { econ: number; speed: number; recruit: number; neutralCost: number; cellIncome: number; cellManpower: number };
  fort: Uint8Array;
  borderCell: Int32Array;
  warGain: Int32Array;
  lastIncomeRank: number;
  ecoStreak: number;
  land: Int32Array;
  nextMissionDay: number;
  noAllyCells: number;
}
