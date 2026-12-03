// Sonidos mecánicos sintetizados en vivo (sin samples): clics de teclas, clack de
// inserción, eject con resorte, motor de bobinado, bandeja de disco, degauss del CRT.
// Van directo a la salida, sin pasar por los analizadores.
export class Sfx {
  constructor(ctx) {
    this.ctx = ctx;
    this.out = ctx.createGain();
    this.out.gain.value = 0.55;
    this.out.connect(ctx.destination);
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  get now() { return this.ctx.currentTime; }

  env(g, t, a, peak, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dur);
  }

  burst({ t = 0, dur = 0.02, freq = 2500, q = 1.5, gain = 0.5, type = 'bandpass' } = {}) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise;
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const st = this.now + t;
    this.env(g, st, 0.002, gain, dur);
    s.connect(f).connect(g).connect(this.out);
    s.start(st, Math.random() * 1.5);
    s.stop(st + dur + 0.05);
  }

  tone({ t = 0, f0 = 120, f1 = 60, dur = 0.08, gain = 0.4, type = 'sine' } = {}) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    const st = this.now + t;
    o.type = type;
    o.frequency.setValueAtTime(f0, st);
    o.frequency.exponentialRampToValueAtTime(f1, st + dur);
    this.env(g, st, 0.003, gain, dur);
    o.connect(g).connect(this.out);
    o.start(st);
    o.stop(st + dur + 0.05);
  }

  key() {
    this.burst({ dur: 0.012, freq: 3400, gain: 0.45 });
    this.tone({ f0: 180, f1: 90, dur: 0.05, gain: 0.25 });
    this.burst({ t: 0.05, dur: 0.01, freq: 1600, gain: 0.2 });
  }

  click(v = 1) {
    this.burst({ dur: 0.01, freq: 2800, gain: 0.35 * v });
    this.tone({ f0: 150, f1: 80, dur: 0.04, gain: 0.18 * v });
  }

  clack(v = 1) {
    this.burst({ dur: 0.03, freq: 1300, q: 1, gain: 0.6 * v });
    this.tone({ f0: 110, f1: 55, dur: 0.09, gain: 0.4 * v });
    this.burst({ t: 0.06, dur: 0.015, freq: 2600, gain: 0.25 * v });
  }

  slide() { this.burst({ dur: 0.25, freq: 900, q: 0.7, gain: 0.08 }); }

  eject(format) {
    if (format === 'cd' || format === 'dvd') { this.tray(0.6); return; }
    this.burst({ dur: 0.02, freq: 2200, gain: 0.5 });
    this.tone({ f0: 90, f1: 50, dur: 0.1, gain: 0.45 });
    this.tone({ t: 0.03, f0: 700, f1: 380, dur: 0.14, gain: 0.05, type: 'triangle' }); // resorte
    this.burst({ t: 0.12, dur: 0.04, freq: 1100, gain: 0.3 });
  }

  // Motor: si dur es null queda sonando hasta llamar a stop() del handle devuelto.
  motor(dur, { pitch = 1, gain = 0.12 } = {}) {
    const c = this.ctx, st = this.now;
    const o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(120 * pitch, st);
    o.frequency.linearRampToValueAtTime(380 * pitch, st + 0.35);
    f.type = 'lowpass'; f.frequency.value = 900 * pitch; f.Q.value = 3;
    g.gain.setValueAtTime(0, st);
    g.gain.linearRampToValueAtTime(gain, st + 0.08);
    o.connect(f).connect(g).connect(this.out);

    const s = c.createBufferSource(), nf = c.createBiquadFilter(), ng = c.createGain();
    s.buffer = this.noise; s.loop = true;
    nf.type = 'bandpass'; nf.frequency.value = 500 * pitch; nf.Q.value = 0.8;
    ng.gain.setValueAtTime(0, st);
    ng.gain.linearRampToValueAtTime(gain * 0.5, st + 0.08);
    s.connect(nf).connect(ng).connect(this.out);
    o.start(st); s.start(st);

    let stopped = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      const t = this.now;
      for (const gg of [g, ng]) { gg.gain.cancelScheduledValues(t); gg.gain.setValueAtTime(gg.gain.value, t); gg.gain.linearRampToValueAtTime(0, t + 0.15); }
      o.frequency.cancelScheduledValues(t);
      o.frequency.setValueAtTime(o.frequency.value, t);
      o.frequency.linearRampToValueAtTime(90 * pitch, t + 0.15);
      o.stop(t + 0.2); s.stop(t + 0.2);
    };
    if (dur != null) setTimeout(stop, Math.max(0, dur * 1000 - 150));
    return { stop };
  }

  wind(dur, dir) { return this.motor(dur, { pitch: dir > 0 ? 1.25 : 1.1, gain: 0.13 }); }
  tray(dur) { return this.motor(dur, { pitch: 0.45, gain: 0.1 }); }

  seek(dur) {
    for (let t = 0; t < dur; t += 0.07 + Math.random() * 0.05) this.burst({ t, dur: 0.006, freq: 4200, gain: 0.12 });
    this.motor(dur, { pitch: 2.4, gain: 0.03 });
  }

  degauss() {
    const c = this.ctx, st = this.now;
    for (const [f, a] of [[50, 0.22], [100, 0.12]]) {
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, st);
      g.gain.exponentialRampToValueAtTime(a, st + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 1.1);
      o.connect(g).connect(this.out);
      o.start(st); o.stop(st + 1.2);
    }
    this.tone({ f0: 70, f1: 40, dur: 0.12, gain: 0.4 });
    this.burst({ t: 0.05, dur: 0.35, freq: 6000, type: 'highpass', q: 0.5, gain: 0.08 });
  }

  tvOff() {
    this.tone({ f0: 1500, f1: 60, dur: 0.25, gain: 0.05 });
    this.burst({ dur: 0.08, freq: 5000, type: 'highpass', gain: 0.1 });
  }
}
