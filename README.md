# WORLD DOMINION

Ein 2D-Strategiespiel um die Weltherrschaft. Es läuft als installierbare PWA im Browser auf iPhone, Android und PC.
Es braucht keinen Server, keine Anmeldung und zeigt keine Werbung; es gibt weder Tracking noch In-App-Käufe. Alle Daten bleiben lokal auf dem Gerät (IndexedDB).
Mit Freunden spielt man online über einen Raumcode – ebenfalls ohne eigenen Server und kostenlos (siehe unten).

## Lokal starten

```powershell
npm install
npm run dev
```

Danach http://localhost:5173 öffnen. Weitere Befehle:

- `npm test` – automatisierte Tests (Kartengenerator, Simulation, Balance, Performance)
- `npm run build` – Typprüfung und Produktions-Build nach `dist/`
- `npm run preview` – Produktions-Build lokal ansehen
- `npm run icons` – App-Icons neu erzeugen

## Veröffentlichen auf GitHub Pages

1. Ein Repository anlegen und das Projekt auf den Branch `main` pushen.
2. Unter **Settings → Pages → Source** die Option **GitHub Actions** wählen.
3. Der Workflow `.github/workflows/deploy.yml` testet, baut und veröffentlicht automatisch bei jedem Push.

Dank `base: './'` funktioniert das Spiel unter jedem Unterpfad.

## Auf dem iPhone installieren

1. Die Spiel-URL in **Safari** öffnen.
2. Auf **Teilen** tippen und **„Zum Home-Bildschirm“** wählen.
3. Das Spiel startet danach im Vollbild und ist nach dem ersten Laden offline spielbar.

Unter Android (Chrome) geht das über **Menü → „App installieren“**.

## Online mit Freunden

Im Hauptmenü auf **„Online spielen“** tippen.

- **Host:** „Raum erstellen“ → Modus, Karte und Regeln wählen → „Raum öffnen“. Das Spiel zeigt einen Raumcode wie `LUCHS-6222`. Diesen an die Freunde schicken (Kopieren- und Teilen-Knopf).
- **Mitspieler:** „Raum beitreten“ → Code eingeben. In der Lobby wählt jeder sein Land oder schaut zu. Der Host startet die Partie.
- Bis zu 8 Spieler pro Raum. Nicht gewählte Länder steuert die KI.
- Online spielbar: Welteroberung, Taktischer Rundenmodus und Blitzkrieg. Missionen, Angriffswellen, Speichern und Sandbox gibt es online nicht.
- Wer die Verbindung verliert, wird von der KI vertreten und kann mit demselben Code in derselben Browser-Sitzung wieder einsteigen.
- **Der Host gibt den Takt vor.** Läuft die App beim Host im Hintergrund, wird das Spiel für alle langsamer. Verlässt der Host die Partie, endet sie für alle.

**So funktioniert es ohne Server:** Die Geräte finden sich über öffentliche, kostenlose [Nostr](https://nostr.com/)-Relays. Danach baut [Trystero](https://github.com/dmotz/trystero) eine direkte WebRTC-Verbindung auf, über die alle Spieldaten verschlüsselt laufen. Jedes Gerät rechnet die Simulation selbst (Lockstep). Der Host verteilt nur den Takt und die Befehle. Regelmäßige Prüfsummen erkennen Abweichungen; dann schickt der Host einen frischen Spielstand.

**Datenschutz:** Die Nostr-Relays und die STUN-Server (Google, Cloudflare) sehen die IP-Adresse und einen verschlüsselten Raumbezeichner, aber keine Spielinhalte. Der Spielername ist nur für Mitspieler im Raum sichtbar.

**Grenzen:** Ohne TURN-Server schlägt die Direktverbindung in sehr strengen Netzen fehl (oft Mobilfunk mit CGNAT oder Firmen-WLAN). Dann hilft meist ein normales WLAN.

## Technik

- TypeScript und Vite. Die Spiellogik liegt in `src/core`, ist DOM-frei und deterministisch (Seed-RNG). Alle Aktionen laufen als Befehle über `execCommand`; darauf baut der Online-Modus (`src/net`) auf.
- Die Karte entsteht aus Natural-Earth-Grenzen und wird zu einem Raster aus 50.000–150.000 Feldern (Typed Arrays). Die Erzeugung läuft in einem Web Worker.
- **Rendering mit Canvas2D statt PixiJS:** Die Karte ist ein vorgerendertes Bitmap mit Dirty-Rect-Updates. Dafür reicht Canvas2D, und es spart rund 450 KB Abhängigkeit. Zudem läuft es auch auf älteren iPhones zuverlässig.
- Service Worker und Manifest kommen über vite-plugin-pwa.

## Lizenzen

- Ländergrenzen: [Natural Earth](https://www.naturalearthdata.com/), gemeinfrei (Public Domain)
- Online-Verbindung: [Trystero](https://github.com/dmotz/trystero), MIT-Lizenz
- TopoJSON-Aufbereitung: [world-atlas](https://github.com/topojson/world-atlas), ISC-Lizenz (`public/data/LICENSE-world-atlas.txt`)
- Icons, Flaggen, Sounds und Musik sind selbst erstellt beziehungsweise prozedural erzeugt; es gibt keine Fremdassets.
