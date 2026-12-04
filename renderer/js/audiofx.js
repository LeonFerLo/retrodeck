// Emulación de soportes: desgaste de cinta magnética (casete y VHS lineal / Hi-Fi)
// y la "firma" de los formatos digitales (CD transparente, DVD con Dolby Digital).
// Cadena: in → wow&flutter (delay modulado) → saturación → mono/estéreo → pasa-bajos
//         → dropouts → compresor (DVD) → ecualizador gráfico 5 bandas → out
// El siseo y el zumbido se suman antes del pasa-bajos para que se "opaquen" con la cinta.
const EQ_FREQS = [100, 330, 1000, 3300, 10000];
const db = (d) => Math.pow(10, d / 20);
const lerp = (a, b, t) => a + (b - a) * t;

export class AudioFX {
  constructor(ctx) {
    this.ctx = ctx;
    const c = ctx;
    this.in = c.createGain();
    this.delay = c.createDelay(0.05);
    this.delay.delayTime.value = 0.012;
    this.shaper = c.createWaveShaper();
    this.shaper.oversample = '2x';
    this.mono = c.createGain();
    this.mono.channelCountMode = 'explicit';
    this.mono.channelInterpretation = 'speakers';
    this.mono.channelCount = 2;
    this.lp = c.createBiquadFilter();
    this.lp.type = 'lowpass';
    this.lp.frequency.value = 22000;
    this.lp.Q.value = 0.6;
    this.drop = c.createGain();
    this.comp = c.createDynamicsCompressor();
    this.eq = EQ_FREQS.map((f) => {
      const b = c.createBiquadFilter();
      b.type = 'peaking';
      b.frequency.value = f;
      b.Q.value = 1.1;
      b.gain.value = 0;
      return b;
    });
    this.out = c.createGain();

    this.in.connect(this.delay).connect(this.shaper).connect(this.mono).connect(this.lp).connect(this.drop).connect(this.comp);
    let n = this.comp;
    for (const b of this.eq) { n.connect(b); n = b; }
    n.connect(this.out);

    // Wow (lento) y flutter (rápido): modulan el tiempo de retardo → variación de velocidad.
    this.wowDepth = c.createGain(); this.wowDepth.gain.value = 0;
    this.flutDepth = c.createGain(); this.flutDepth.gain.value = 0;
    const wow = c.createOscillator(); wow.frequency.value = 0.55;
    const flut = c.createOscillator(); flut.frequency.value = 6.3;
    wow.connect(this.wowDepth).connect(this.delay.delayTime);
    flut.connect(this.flutDepth).connect(this.delay.delayTime);
    wow.start(); flut.start();

    // Siseo de cinta: ruido con énfasis en agudos.
    const len = c.sampleRate * 3;
    const buf = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1; }
    const noise = c.createBufferSource(); noise.buffer = buf; noise.loop = true;
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500; hp.Q.value = 0.5;
    this.hiss = c.createGain(); this.hiss.gain.value = 0;
    noise.connect(hp).connect(this.hiss).connect(this.lp);
    noise.start();

    // Zumbido (VHS: cambio de cabezas / mal tracking en Hi-Fi).
    const hum = c.createOscillator(); hum.type = 'sawtooth'; hum.frequency.value = 50;
    const humLp = c.createBiquadFilter(); humLp.type = 'lowpass'; humLp.frequency.value = 500;
    this.hum = c.createGain(); this.hum.gain.value = 0;
    hum.connect(humLp).connect(this.hum).connect(this.lp);
    hum.start();

    this.curves = new Map();
    this.p = null;
    this.running = false;
    setInterval(() => this.tickDropouts(), 100);
  }

  curve(drive) {
    const k = Math.round(drive * 10) / 10;
    if (k <= 1.01) return null;
    if (!this.curves.has(k)) {
      const n = 2048, cv = new Float32Array(n), t = Math.tanh(k);
      for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; cv[i] = Math.tanh(k * x) / t; }
      this.curves.set(k, cv);
    }
    return this.curves.get(k);
  }

  setEq(i, gainDb) { this.eq[i].gain.setTargetAtTime(gainDb, this.ctx.currentTime, 0.02); }

  // format: cassette | vhs | cd | dvd | null; wear 0..1; vhsAudio: 'hifi' | 'linear'
  apply({ enabled, format, wear, vhsAudio, running }) {
    const w = Math.max(0, Math.min(1, wear));
    let p = { lp: 22000, hiss: -200, wow: 0, flut: 0, drive: 1, mono: false, hum: -200, drop: 0, comp: false };
    if (enabled) {
      if (format === 'cassette') {
        p = { ...p, lp: lerp(15000, 5500, w), hiss: lerp(-60, -37, w), wow: lerp(0.00025, 0.0021, w), flut: lerp(0.00004, 0.0003, w), drive: lerp(1.2, 4, w), drop: 0.02 + 0.7 * w * w };
      } else if (format === 'vhs' && vhsAudio === 'linear') {
        p = { ...p, lp: lerp(10000, 4800, w), hiss: lerp(-54, -35, w), wow: lerp(0.00015, 0.0012, w), flut: lerp(0.00003, 0.0002, w), drive: lerp(1.1, 3, w), mono: true, hum: lerp(-78, -55, w), drop: 0.01 + 0.45 * w * w };
      } else if (format === 'vhs') {
        p = { ...p, lp: lerp(20000, 15000, w), hiss: lerp(-84, -62, w), hum: -200, drop: 0.004 + 0.3 * w * w, hifi: true };
      } else if (format === 'dvd') {
        p = { ...p, lp: 18500, comp: true };
      } // cd y sin medio: transparente
    }
    this.p = p;
    this.running = running;
    const t = this.ctx.currentTime, k = 0.08;
    this.lp.frequency.setTargetAtTime(p.lp, t, k);
    this.wowDepth.gain.setTargetAtTime(p.wow, t, k);
    this.flutDepth.gain.setTargetAtTime(p.flut, t, k);
    this.hiss.gain.setTargetAtTime(running ? db(p.hiss) : 0, t, 0.05);
    this.hum.gain.setTargetAtTime(running ? db(p.hum) : 0, t, 0.05);
    this.shaper.curve = this.curve(p.drive);
    this.mono.channelCount = p.mono ? 1 : 2;
    if (p.comp) { this.comp.threshold.value = -22; this.comp.ratio.value = 2.5; this.comp.knee.value = 10; this.comp.attack.value = 0.01; this.comp.release.value = 0.25; }
    else { this.comp.threshold.value = 0; this.comp.ratio.value = 1; this.comp.knee.value = 0; }
  }

  // Caídas de señal breves (partículas faltantes en la cinta) o "buzz" de tracking en Hi-Fi.
  tickDropouts() {
    const p = this.p;
    if (!p || !this.running || !p.drop || Math.random() > p.drop * 0.1) return;
    const t = this.ctx.currentTime;
    const dur = 0.02 + Math.random() * 0.1;
    const depth = 0.3 + Math.random() * 0.5;
    this.drop.gain.setTargetAtTime(1 - depth, t, 0.005);
    this.drop.gain.setTargetAtTime(1, t + dur, 0.02);
    if (p.hifi) {
      this.hum.gain.setTargetAtTime(db(-38), t, 0.005);
      this.hum.gain.setTargetAtTime(0, t + dur * 2, 0.03);
    }
  }
}

export { EQ_FREQS };
