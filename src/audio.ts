// Dezente, vollständig synthetisierte Klänge (WebAudio) – keine Audiodateien nötig.
type Sfx = 'click' | 'open' | 'close' | 'attack' | 'capture' | 'alert' | 'success' | 'fail' | 'build' | 'research' | 'war' | 'peace' | 'victory' | 'defeat' | 'coin' | 'round';

class AudioEngine {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  sfxGain: GainNode | null = null;
  musicGain: GainNode | null = null;
  sfxVol = 0.7;
  musicVol = 0.35;
  musicOn = false;
  musicTimer = 0;
  lastPlay: Record<string, number> = {};
  vibration = true;

  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    this.sfxGain = this.ctx.createGain();
    this.sfxGain.gain.value = this.sfxVol;
    this.sfxGain.connect(this.master);
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = this.musicVol * 0.5;
    this.musicGain.connect(this.master);
    if (this.musicOn) this.startMusic();
  }

  setVolumes(sfx: number, music: number) {
    this.sfxVol = sfx; this.musicVol = music;
    if (this.sfxGain) this.sfxGain.gain.value = sfx;
    if (this.musicGain) this.musicGain.gain.value = music * 0.5;
    if (music <= 0) this.stopMusic(); else if (this.musicOn && !this.musicTimer) this.startMusic();
  }

  suspend() { this.ctx?.suspend(); }
  resume() { this.ctx?.resume(); }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, delay = 0, slide = 0, dest?: AudioNode) {
    const c = this.ctx!;
    const t0 = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(dest ?? this.sfxGain!);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }

  private noise(dur: number, vol: number, freq: number, delay = 0) {
    const c = this.ctx!;
    const len = Math.floor(c.sampleRate * dur);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource();
    src.buffer = buf;
    const f = c.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = freq;
    const g = c.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(this.sfxGain!);
    src.start(c.currentTime + delay);
  }

  play(s: Sfx) {
    if (this.sfxVol <= 0) return;
    this.ensure();
    if (!this.ctx) return;
    const now = performance.now();
    if (now - (this.lastPlay[s] ?? 0) < 70) return;
    this.lastPlay[s] = now;
    switch (s) {
      case 'click': this.tone(880, 0.05, 'sine', 0.08); break;
      case 'open': this.tone(520, 0.08, 'sine', 0.07); this.tone(780, 0.08, 'sine', 0.05, 0.04); break;
      case 'close': this.tone(700, 0.07, 'sine', 0.06); this.tone(470, 0.08, 'sine', 0.05, 0.04); break;
      case 'attack': this.noise(0.25, 0.25, 900); this.tone(140, 0.25, 'sawtooth', 0.06, 0, 0.5); break;
      case 'capture': this.tone(660, 0.12, 'triangle', 0.1); this.tone(990, 0.16, 'triangle', 0.08, 0.08); break;
      case 'alert': this.tone(440, 0.14, 'square', 0.05); this.tone(440, 0.14, 'square', 0.05, 0.2); break;
      case 'success': [523, 659, 784].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.09, i * 0.07)); break;
      case 'fail': this.tone(300, 0.2, 'triangle', 0.08, 0, 0.6); break;
      case 'build': this.noise(0.06, 0.15, 2500); this.noise(0.06, 0.15, 2500, 0.1); break;
      case 'research': [784, 988, 1175].forEach((f, i) => this.tone(f, 0.12, 'sine', 0.06, i * 0.05)); break;
      case 'war': this.tone(110, 0.6, 'sawtooth', 0.08, 0, 0.7); this.noise(0.5, 0.2, 400); break;
      case 'peace': [392, 523, 659].forEach((f, i) => this.tone(f, 0.4, 'sine', 0.07, i * 0.12)); break;
      case 'victory': [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.45, 'triangle', 0.1, i * 0.15)); break;
      case 'defeat': [392, 330, 262].forEach((f, i) => this.tone(f, 0.5, 'triangle', 0.09, i * 0.22)); break;
      case 'coin': this.tone(1320, 0.06, 'square', 0.04); this.tone(1760, 0.1, 'square', 0.04, 0.05); break;
      case 'round': this.tone(587, 0.12, 'sine', 0.08); this.tone(880, 0.2, 'sine', 0.07, 0.1); break;
    }
  }

  vibrate(ms: number | number[]) {
    if (!this.vibration) return;
    try { navigator.vibrate?.(ms); } catch { /* nicht unterstützt */ }
  }

  // Ruhige, generative Ambient-Musik (langsame Akkorde)
  startMusic() {
    this.musicOn = true;
    if (!this.ctx || this.musicVol <= 0 || this.musicTimer) return;
    const chords = [[220, 277, 330], [196, 247, 294], [175, 220, 262], [196, 247, 330]];
    let k = 0;
    const step = () => {
      if (!this.ctx || !this.musicOn) return;
      const ch = chords[k++ % chords.length];
      for (const f of ch) this.pad(f, 7.5);
      this.pad(ch[0] / 2, 7.5);
      this.musicTimer = window.setTimeout(step, 7000);
    };
    step();
  }
  private pad(freq: number, dur: number) {
    const c = this.ctx!;
    const t0 = c.currentTime;
    const o = c.createOscillator();
    const g = c.createGain();
    const f = c.createBiquadFilter();
    o.type = 'triangle'; o.frequency.value = freq;
    f.type = 'lowpass'; f.frequency.value = 900;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.05, t0 + 2.5);
    g.gain.linearRampToValueAtTime(0.0001, t0 + dur);
    o.connect(f); f.connect(g); g.connect(this.musicGain!);
    o.start(t0); o.stop(t0 + dur + 0.1);
  }
  stopMusic() {
    if (this.musicTimer) clearTimeout(this.musicTimer);
    this.musicTimer = 0;
  }
}

export const audio = new AudioEngine();
