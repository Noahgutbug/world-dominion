/**
 * WebRTC-Verbindung über Trystero (MIT-Lizenz). Gefunden wird der Raum über öffentliche,
 * kostenlose Nostr-Relays; danach laufen alle Spieldaten verschlüsselt direkt zwischen den Geräten.
 * Der Raumcode dient zugleich als Passwort für den Verbindungsaufbau.
 */
import { KINDS, type Json, type Kind, type Transport } from './transport';

export const APP_ID = 'world-dominion-online-v1';

export async function connectRoom(code: string): Promise<Transport> {
  const { joinRoom } = await import('trystero');
  const room = joinRoom({
    appId: APP_ID,
    password: 'wd-' + code,
    identity: 'none',
    maxUsers: 8,
    maxReceiveBytes: 96 * 1024 * 1024,
  }, 'raum-' + code);
  const self = await room.getSelf();
  const actions = new Map<Kind, ReturnType<typeof room.makeAction>>();
  for (const k of KINDS) actions.set(k, room.makeAction(k) as never);
  const act = (k: Kind) => actions.get(k)! as unknown as {
    send: (d: unknown, o?: { target?: string | string[] | null; metadata?: Json; onProgress?: (p: number) => void }) => Promise<void>;
    onMessage: (h: (d: unknown, ctx: { peerId: string; metadata?: unknown }) => void) => void;
  };
  const t: Transport = {
    selfId: self.peerId,
    send(kind, data, to) { act(kind).send(data, { target: to ?? null }).catch((e) => console.warn('Senden fehlgeschlagen', kind, e)); },
    sendBin(kind, data, meta, to, onProgress) { return act(kind).send(data, { target: to, metadata: meta, onProgress }); },
    on(kind, fn) { act(kind).onMessage((d, ctx) => fn(d instanceof ArrayBuffer ? new Uint8Array(d) : d, ctx.peerId, ctx.metadata)); },
    onJoin(fn) { room.onPeerJoin((c) => fn(c.peerId)); },
    onLeave(fn) { room.onPeerLeave((c) => fn(c.peerId)); },
    onError(fn) {
      room.onError((e) => {
        if (e.code === 'peer-connect-failed') fn('Direkte Verbindung zu einem Mitspieler gescheitert (strenges Netzwerk, z. B. Mobilfunk oder Firmen-WLAN).');
        else if (e.code === 'relay-failed') fn('Vermittlungsserver nicht erreichbar. Internetverbindung prüfen.');
        else fn(e.message);
      });
    },
    close() { return room.leave(); },
  };
  return t;
}

const WORDS = ['ADLER', 'BIBER', 'DACHS', 'FALKE', 'FUCHS', 'HABICHT', 'IGEL', 'KRANICH', 'LUCHS', 'MARDER', 'OTTER', 'PANTHER', 'RABE', 'TIGER', 'WOLF', 'ZOBEL', 'BISON', 'ELCH', 'KOBRA', 'ORCA'];

/** Neuer Raumcode, z. B. „LUCHS-4821“ (rund 180.000 Möglichkeiten) */
export function newRoomCode(): string {
  const r = new Uint32Array(2);
  crypto.getRandomValues(r);
  return `${WORDS[r[0] % WORDS.length]}-${String(1000 + (r[1] % 9000))}`;
}

/** Eingabe vereinheitlichen: Groß, ohne Leerzeichen, Bindestrich vor den Ziffern */
export function normalizeCode(input: string): string | null {
  const m = input.toUpperCase().replace(/[^A-ZÄÖÜ0-9]/g, '').match(/^([A-ZÄÖÜ]{3,10})(\d{4})$/);
  return m ? `${m[1]}-${m[2]}` : null;
}
