# Projektstatus (19.12.2026)

## Umgesetzt und geprüft

- Alle sieben Spielmodi und zehn Kartentypen samt Generator; Geländeraster mit 75.000–134.000 Landfeldern
- Angriffe mit fünf Angriffsarten, Seelandungen, Rückzug, Verstärkung, Verteidigungslinien, Versorgung, Kessel und Hauptstadtverlust
- Wirtschaft mit 11 Gebäudetypen, 7 Einheitentypen, 42 Technologien, Diplomatie mit Friedensmenü, KI mit 8 Persönlichkeiten, Ereignisse, Missionen, Nebel des Krieges
- Profil mit XP und 48 Erfolgen, tägliche und feste Herausforderungen, Speichern über IndexedDB, Export/Import, Tutorial mit 9 Schritten
- PWA mit Icons und Deploy-Workflow
- Online-Modus mit Raumcode (Trystero/WebRTC, Lockstep mit Host-Takt, Prüfsummen, Abbild bei Abweichung, Wiederbeitritt, KI-Vertretung)
- Geprüft: `tsc` fehlerfrei, `vite build` erfolgreich, 18 Vitest-Tests bestanden (davon 5 Online-Tests)
- Browser-Test auf Desktop (1024×768) und iPhone-Größe (375×812): Menü, Neues Spiel, Angriff, Ereignis, Diplomatie, Forschung, Bauen, Tutorial
- Im Browser durchgespielt: Rundenmodus (5 AP, Angriff für 2 AP, Rundenauswertung mit Zusammenfassung), Battle Royale (Startposition per Tippen), Überleben (Welle landet und greift an), Blitzkrieg, Dorf→Imperium, Sandbox, Zeitraffer, alle 9 Tutorial-Schritte bis zum Abschluss
- Online im Browser mit zwei Tabs über echte Nostr-Relays geprüft:
  - Lobby, Landwahl und Start
  - Echtzeit bei 5×: Angriff des Gasts kommt an; nach 802 Ticks hatten beide dieselbe Prüfsumme, ohne Abweichung
  - Rundenmodus: „Warte auf …“, gemeinsame Auswertung, Bericht und gleiche Prüfsumme in Runde 2
  - Gast lädt neu und tritt wieder bei; die KI vertrat ihn zwischenzeitlich, danach hat er die Kontrolle zurück
  - Host verlässt die Partie: Der Gast bekommt eine Meldung
- Offline geprüft: Produktions-Build mit Service Worker geladen, Server gestoppt, Seite neu geladen – Menü und neue Weltkarten-Partie starten ohne Netz

## In dieser Sitzung behoben

- Grenzen über die Datumsgrenze (Russland, Fidschi)
- Länderbeschriftung auf dem größten zusammenhängenden Gebiet
- Angriffs-„Schlangen“, die quer durchs Land bis zur Hauptstadt liefen
- Kessel, die ständig den Besitzer wechselten
- Massenkriegserklärungen der KI gegen geschwächte Länder
- `autoDefense` war nur ein Schalter ohne Funktion; jetzt umgesetzt
- Armee-Automatik rekrutierte im Krieg nicht
- Mobil: HUD-Layout, Panelhöhe, Startzoom, Toasts, Schwung beim Ziehen und Lage des Tutorial-Kastens
- Überleben: Wellen landeten bis zu 20 Felder entfernt hinter fremden Ländern und griffen nie an. Jetzt landen sie direkt an der Grenze, bei Inselstaaten an der eigenen Küste (Regressionstest für Frankreich und Großbritannien)
- Front-Warteschlangen der Angriffe lagen in einer modulweiten Tabelle außerhalb des Spielstands; jetzt gehören sie zum Spielstand (nötig für deterministische Online-Abbilder)
- Escape schließt jetzt das oberste Dialogfenster, statt ein zweites Pausenmenü zu öffnen
- Panels zeichnen nicht neu, solange ein Finger oder die Maus darauf gedrückt ist (sonst konnten Klicks bei laufender Partie verloren gehen)
- Tutorial-Schritt „Eroberung“: Ziel 30 statt 40 Felder, mit dem Hinweis, nach einem erschöpften Angriff einen neuen zu starten

## Offen / nicht verifiziert

- Online nur zwischen zwei Tabs auf demselben Rechner getestet, nicht zwischen zwei Geräten oder über Mobilfunk. Ohne TURN-Server kann die Verbindung in strengen Netzen scheitern
- Online-Partien mit mehr als zwei Menschen und lange Online-Partien auf großen Karten sind nicht gemessen (das Abbild, das jeder Gast beim Start und beim Neuabgleich bekommt, ist für Europa in niedriger Qualität rund 0,9 MB komprimiert, auf größeren Karten mehr)
- Kein Test auf echten Geräten mit Touch-Pinch
- Langzeitbalance ganzer Partien und Spiellänge sind nicht ausgewertet
- Offline-Betrieb ist nur im Desktop-Browser geprüft, nicht nach „Zum Home-Bildschirm“ auf einem echten iPhone
- Sondermodi wurden kurz angespielt, nicht bis zum Sieg; die KI im Dorfmodus expandiert eher langsam
