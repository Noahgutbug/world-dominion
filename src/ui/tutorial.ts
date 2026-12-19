import type { GameView } from './game';
import { el, onAct, toast } from './dom';
import { icon } from './icons';
import { audio } from '../audio';

interface Step { title: string; text: string; done: (t: Tutorial) => boolean; action?: string }

/** Geführtes Tutorial (9 Schritte, ca. 3–5 Minuten) auf der kleinen Übungskarte */
export class Tutorial {
  v: GameView;
  i = 0;
  box: HTMLElement;
  flags: Record<string, boolean> = {};
  startCells = 0;
  startCam = { x: 0, y: 0, z: 0 };
  finished = false;
  steps: Step[];

  constructor(v: GameView) {
    this.v = v;
    const p = v.pl!;
    this.startCells = p.cells;
    this.steps = [
      { title: 'Willkommen, Kommandant!', text: 'Das ist deine Nation. Ziehe die Karte mit einem Finger, zoome mit zwei Fingern (oder Mausrad). Doppeltippen zoomt hinein.', done: (t) => t.camMoved() },
      { title: 'Dein Gebiet', text: 'Tippe auf dein eigenes Land. Unten erscheint eine Infokarte mit Truppen, Gelände und Versorgung.', done: (t) => !!t.flags.selectOwn },
      { title: 'Erster Angriff', text: 'Tippe jetzt auf ein graues, neutrales Gebiet neben deinem Land. Wähle im Angriffsmenü den Truppenanteil und starte den Angriff.', done: (t) => !!t.flags.attack },
      { title: 'Eroberung', text: 'Deine Truppen rücken Feld für Feld vor und werden dabei verbraucht. Ist ein Angriff erschöpft, starte einfach einen neuen. Ziel: 30 neue Felder. Tipp: Mit 2× oder 5× oben rechts geht es schneller.', done: (t) => t.v.pl!.cells >= t.startCells + 30 },
      { title: 'Wirtschaft', text: 'Öffne unten „Wirtschaft“ → „Gebäude“, wähle z. B. eine Fabrik oder ein Wohngebiet und tippe auf dein Gebiet, um es zu bauen.', done: (t) => !!t.flags.build },
      { title: 'Truppen ausbilden', text: 'Öffne „Militär“ und rekrutiere Infanterie. Einheiten kosten Geld und Rekrutierungskapazität – sie entstehen nicht aus dem Nichts.', done: (t) => t.v.pl!.queue.length > 0 || t.v.s.stats.unitsRecruited > 0 },
      { title: 'Forschung', text: 'Öffne „Forschung“ und starte eine Technologie. Technologien verbessern Wirtschaft, Militär und Diplomatie dauerhaft.', done: (t) => t.v.pl!.researching >= 0 || t.v.pl!.techs.some((x) => x) },
      { title: 'Diplomatie', text: 'Öffne „Diplomatie“. Dort kannst du Bündnisse schließen, Frieden verhandeln oder Krieg erklären. Ein Krieg an zwei Fronten ist gefährlich!', done: (t) => t.v.openedPanels.has('diplomacy') },
      { title: 'Bereit für die Welt', text: 'Gedrückt halten öffnet ein Kontextmenü, Ziehen von deinem Land zieht einen Angriffspfeil. Abgeschnittene Gebiete verlieren Versorgung. Erobere nun die Übungskarte – oder beende das Tutorial.', done: () => false, action: 'Tutorial abschließen' },
    ];
    this.box = el('div', 'tut');
    v.el.appendChild(this.box);
    this.startCam = { x: v.r.tcx, y: v.r.tcy, z: v.r.tzoom };
    this.render();
  }

  camMoved() {
    const r = this.v.r;
    return Math.abs(r.tcx - this.startCam.x) > 6 || Math.abs(r.tcy - this.startCam.y) > 6 || Math.abs(r.tzoom / this.startCam.z - 1) > 0.25;
  }

  event(kind: string, arg: any) {
    if (kind === 'select' && this.v.s.owner[arg] === this.v.s.player) this.flags.selectOwn = true;
    if (kind === 'attack') this.flags.attack = true;
    if (kind === 'build') this.flags.build = true;
  }

  render() {
    const st = this.steps[this.i];
    const navH = this.v.nav.getBoundingClientRect().height || 64;
    this.box.style.top = '';
    this.box.style.bottom = `${navH + 12}px`;
    if (this.i === 2 || this.i === 1) {
      const hudH = (this.v.el.querySelector('.hud-top') as HTMLElement | null)?.getBoundingClientRect().height ?? 56;
      this.box.style.bottom = ''; this.box.style.top = `${hudH + 8}px`;
    }
    this.box.innerHTML = `<div class="row"><span class="step">Schritt ${this.i + 1} von ${this.steps.length}</span><span class="grow"></span><button class="btn sm ghost" data-act="skip">Überspringen</button></div>
      <h3 style="margin:6px 0">${st.title}</h3><div class="small muted">${st.text}</div>
      <div class="row mt">${this.i > 0 ? `<button class="btn sm" data-act="prev">${icon('back', 16)}</button>` : ''}<span class="grow"></span>
      ${st.action ? `<button class="btn sm primary" data-act="finish">${st.action}</button>` : `<button class="btn sm" data-act="next">Weiter${icon('next', 16)}</button>`}</div>`;
    onAct(this.box, {
      skip: () => this.finish(true),
      prev: () => { this.i = Math.max(0, this.i - 1); this.render(); },
      next: () => this.advance(),
      finish: () => this.finish(false),
    });
  }

  advance() {
    if (this.i < this.steps.length - 1) { this.i++; audio.play('success'); this.render(); }
  }

  update() {
    if (this.finished) return;
    const st = this.steps[this.i];
    if (st.done(this)) this.advance();
  }

  finish(skipped = false) {
    if (this.finished) return;
    this.finished = true;
    this.box.remove();
    this.v.app.settings.tutorialDone = true;
    this.v.app.applySettings();
    toast(skipped ? 'Tutorial übersprungen. Viel Erfolg!' : 'Tutorial abgeschlossen – bereit für die Weltherrschaft!', 'good', 'check');
    setTimeout(() => this.v.app.showMenu('new'), skipped ? 300 : 1200);
  }
}
