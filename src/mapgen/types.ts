export type MapType = 'world' | 'europe' | 'namerica' | 'samerica' | 'africa' | 'asia' | 'med' | 'fantasy' | 'islands' | 'custom' | 'tutorial';

export interface GenParams {
  size: 'S' | 'M' | 'L';
  continents: number;
  water: number; // 0.2 .. 0.85
  nations: number;
  mountains: number; // 0 .. 0.35
  resources: 'low' | 'normal' | 'high';
}

export interface MapSpec {
  type: MapType;
  seed: number;
  quality: 'low' | 'medium' | 'high';
  gen?: GenParams;
}

export interface CountryInfo {
  key: string;
  name: string;
  color: [number, number, number];
  pop: number; // Mio.
  gdp: number; // Mrd.
  mil: number; // Tsd. Soldaten
  capitalCell: number;
  capitalName: string;
  continent: number;
  cells: number;
}

export interface CityInfo {
  name: string;
  cell: number;
  size: number;
  port: boolean;
  capital: boolean;
  country: number;
}

export interface MapData {
  spec: MapSpec;
  name: string;
  w: number;
  h: number;
  terrain: Uint8Array;
  flags: Uint8Array;
  basePop: Float32Array; // Tausend Einwohner
  baseEcon: Float32Array; // Wirtschaftsleistung
  initOwner: Int16Array; // Länderindex, -1 neutral, -2 Wasser
  landmass: Int32Array;
  landmassSizes: number[];
  continent: Uint8Array; // 0 = keiner
  continentNames: string[];
  countries: CountryInfo[];
  cities: CityInfo[];
  landCells: number;
  hiScale: number;
  hiMask: Uint8Array; // hochaufgelöste Landmaske (0..255)
  rivers: Float32Array[]; // Linienzüge in Rasterkoordinaten (x,y,x,y...)
}

export const MAP_NAMES: Record<MapType, string> = {
  world: 'Gesamte Welt', europe: 'Europa', namerica: 'Nordamerika', samerica: 'Südamerika', africa: 'Afrika',
  asia: 'Asien', med: 'Mittelmeerraum', fantasy: 'Fantasiewelt', islands: 'Inselwelt', custom: 'Eigene Karte', tutorial: 'Übungskarte',
};
