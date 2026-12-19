// Schlanker IndexedDB-Wrapper für Spielstände. Fällt auf localStorage zurück, falls IndexedDB fehlt.
import type { SaveFile } from '../core/serialize';

export interface SaveSlot {
  id: string; // 'auto' | 'slot-<n>' | 'scenario-<n>'
  name: string;
  kind: 'auto' | 'manual' | 'scenario';
  savedAt: number;
  meta: SaveFile['meta'];
  file: SaveFile;
}

const DB_NAME = 'world-dominion';
const STORE = 'saves';
let dbp: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' }); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbp;
}

function tx<T>(mode: IDBTransactionMode, fn: (st: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then((db) => new Promise<T>((resolve, reject) => {
    if (!db) return reject(new Error('Kein IndexedDB'));
    const t = db.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }));
}

const LS_PREFIX = 'wd-save:';

export async function putSave(slot: SaveSlot): Promise<void> {
  try { await tx('readwrite', (st) => st.put(slot)); }
  catch { localStorage.setItem(LS_PREFIX + slot.id, JSON.stringify(slot)); }
}

export async function getSave(id: string): Promise<SaveSlot | null> {
  try { return (await tx<SaveSlot | undefined>('readonly', (st) => st.get(id))) ?? null; }
  catch { const v = localStorage.getItem(LS_PREFIX + id); return v ? JSON.parse(v) : null; }
}

export async function deleteSave(id: string): Promise<void> {
  try { await tx('readwrite', (st) => st.delete(id)); }
  catch { localStorage.removeItem(LS_PREFIX + id); }
}

/** Alle Spielstände ohne die (großen) Daten auflisten, neueste zuerst */
export async function listSaves(): Promise<SaveSlot[]> {
  let all: SaveSlot[];
  try { all = await tx<SaveSlot[]>('readonly', (st) => st.getAll()); }
  catch {
    all = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      if (k.startsWith(LS_PREFIX)) try { all.push(JSON.parse(localStorage.getItem(k)!)); } catch { /* defekt */ }
    }
  }
  return all.sort((a, b) => b.savedAt - a.savedAt);
}

export async function renameSave(id: string, name: string): Promise<void> {
  const s = await getSave(id);
  if (!s) return;
  s.name = name;
  await putSave(s);
}

/** Persistenten Speicher anfordern (verhindert automatisches Löschen durch den Browser) */
export function requestPersist() {
  try { navigator.storage?.persist?.(); } catch { /* egal */ }
}
