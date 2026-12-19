export interface MapStyle {
  key: string; name: string; ocean: [number, number, number]; ocean2: [number, number, number];
  landTint: [number, number, number]; tintAmount: number; river: [number, number, number]; unlock: number;
}

export const MAP_STYLES: MapStyle[] = [
  { key: 'classic', name: 'Klassisch', ocean: [11, 25, 43], ocean2: [16, 36, 60], landTint: [0, 0, 0], tintAmount: 0, river: [40, 80, 120], unlock: 1 },
  { key: 'night', name: 'Nacht', ocean: [6, 10, 20], ocean2: [10, 18, 34], landTint: [20, 30, 50], tintAmount: 0.55, river: [30, 70, 130], unlock: 5 },
  { key: 'parchment', name: 'Pergament', ocean: [58, 74, 82], ocean2: [74, 92, 98], landTint: [190, 165, 120], tintAmount: 0.55, river: [70, 96, 110], unlock: 12 },
  { key: 'pastel', name: 'Pastell', ocean: [24, 44, 66], ocean2: [34, 60, 86], landTint: [200, 210, 200], tintAmount: 0.35, river: [60, 110, 150], unlock: 20 },
  { key: 'mono', name: 'Monochrom', ocean: [12, 14, 18], ocean2: [20, 22, 28], landTint: [90, 94, 100], tintAmount: 0.8, river: [40, 44, 52], unlock: 30 },
];

export const BORDER_STYLES = [
  { key: 'standard', name: 'Standard', alpha: 0.95, dark: 0.45, unlock: 1 },
  { key: 'glow', name: 'Leuchtend', alpha: 1, dark: -0.35, unlock: 8 },
  { key: 'fine', name: 'Fein', alpha: 0.6, dark: 0.3, unlock: 15 },
  { key: 'bold', name: 'Kräftig', alpha: 1, dark: 0.7, unlock: 25 },
];

export const CAPITAL_ICONS = [
  { key: 'star', name: 'Stern', unlock: 1 },
  { key: 'crown', name: 'Krone', unlock: 10 },
  { key: 'castle', name: 'Burg', unlock: 18 },
  { key: 'diamond', name: 'Raute', unlock: 28 },
];

export const PLAYER_COLORS = [
  { hex: '#38BDF8', name: 'Himmelblau', unlock: 1 }, { hex: '#F59E0B', name: 'Bernstein', unlock: 1 }, { hex: '#A78BFA', name: 'Violett', unlock: 3 },
  { hex: '#F472B6', name: 'Rosé', unlock: 6 }, { hex: '#34D399', name: 'Smaragd', unlock: 9 }, { hex: '#FB7185', name: 'Koralle', unlock: 14 },
  { hex: '#E2E8F0', name: 'Platin', unlock: 22 }, { hex: '#FACC15', name: 'Gold', unlock: 35 }, { hex: '#22D3EE', name: 'Türkis', unlock: 45 },
];

export function rgbStr(c: [number, number, number], a = 1) {
  return a >= 1 ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${a})`;
}
