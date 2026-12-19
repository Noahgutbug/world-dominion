export interface Settings {
  music: number; // 0..1
  sfx: number;
  vibration: boolean;
  quality: 'low' | 'medium' | 'high';
  animations: boolean;
  powerSave: boolean;
  mapStyle: string;
  borderStyle: string;
  capitalIcon: string;
  colorblind: boolean;
  fontScale: number; // 0.9 .. 1.3
  notifications: boolean;
  lefthanded: boolean;
  labels: boolean;
  autoQuality: boolean;
  showFps: boolean;
  tutorialDone: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  music: 0.35, sfx: 0.7, vibration: true, quality: 'high', animations: true, powerSave: false,
  mapStyle: 'classic', borderStyle: 'standard', capitalIcon: 'star', colorblind: false, fontScale: 1,
  notifications: true, lefthanded: false, labels: true, autoQuality: true, showFps: false, tutorialDone: false,
};

const KEY = 'wd-settings';

export function loadSettings(): Settings {
  try {
    const v = localStorage.getItem(KEY);
    if (v) return { ...DEFAULT_SETTINGS, ...JSON.parse(v) };
  } catch { /* defekt */ }
  // Schwache Geräte: niedrigere Startqualität
  const s = { ...DEFAULT_SETTINGS };
  const mem = (navigator as any).deviceMemory as number | undefined;
  if ((mem && mem <= 3) || (navigator.hardwareConcurrency ?? 8) <= 4) s.quality = 'medium';
  return s;
}

export function saveSettings(s: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* voll */ }
}
