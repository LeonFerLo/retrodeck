// Motor de audio: todas las fuentes (archivo local y stream de YouTube) pasan por un
// mismo bus, del que salen los analizadores para el osciloscopio y los vúmetros.
// input → emulación + ecualizador → bus estéreo (analizadores) → volumen → salida
import { AudioFX } from './audiofx.js';

export class AudioEngine {
  constructor() {
    const ctx = (this.ctx = new AudioContext({ latencyHint: 'interactive' }));
    this.input = ctx.createGain();
    // Bus estéreo explícito: así un MP3 mono llega a L y R (upmix "speakers").
    this.master = ctx.createGain();
    this.master.channelCount = 2;
    this.master.channelCountMode = 'explicit';
    this.master.channelInterpretation = 'speakers';
    this.fx = new AudioFX(ctx);
    this.input.connect(this.fx.in);
    this.fx.out.connect(this.master);
    this.volume = ctx.createGain();
    this.master.connect(this.volume).connect(ctx.destination);

    const splitter = ctx.createChannelSplitter(2);
    this.master.connect(splitter);
    this.anL = this.makeAnalyser(2048);
    this.anR = this.makeAnalyser(2048);
    splitter.connect(this.anL, 0);
    splitter.connect(this.anR, 1);
    this.anMix = this.makeAnalyser(4096);
    this.master.connect(this.anMix);

    this.streamGain = ctx.createGain();
    this.streamGain.gain.value = 0;
    this.streamGain.connect(this.input);
    this.buf = new Float32Array(2048);
    this.elements = new WeakSet();
  }

  makeAnalyser(size) {
    const a = this.ctx.createAnalyser();
    a.fftSize = size;
    a.smoothingTimeConstant = 0;
    return a;
  }

  attachElement(el) {
    if (this.elements.has(el)) return;
    this.ctx.createMediaElementSource(el).connect(this.input);
    this.elements.add(el);
  }

  attachStream(stream) {
    this.detachStream();
    if (!stream.getAudioTracks().length) return;
    this.streamSrc = this.ctx.createMediaStreamSource(stream);
    this.streamSrc.connect(this.streamGain);
  }

  detachStream() {
    try { this.streamSrc?.disconnect(); } catch {}
    this.streamSrc = null;
  }

  setStreamActive(on) {
    this.streamGain.gain.setTargetAtTime(on ? 1 : 0, this.ctx.currentTime, 0.03);
  }

  // Volumen con curva logarítmica (como un potenciómetro de audio).
  setVolume(v) {
    this.vol = v;
    const g = v <= 0.001 ? 0 : Math.pow(10, (-50 + 50 * v) / 20) * (v < 0.05 ? v / 0.05 : 1);
    this.volume.gain.setTargetAtTime(g, this.ctx.currentTime, 0.02);
  }

  // RMS y pico por canal, en dBFS.
  levels() {
    const out = {};
    for (const [k, an] of [['l', this.anL], ['r', this.anR]]) {
      an.getFloatTimeDomainData(this.buf);
      let sum = 0, pk = 0;
      for (let i = 0; i < this.buf.length; i++) {
        const v = this.buf[i];
        sum += v * v;
        const a = v < 0 ? -v : v;
        if (a > pk) pk = a;
      }
      out[k] = { db: 20 * Math.log10(Math.sqrt(sum / this.buf.length) + 1e-9), peak: 20 * Math.log10(pk + 1e-9) };
    }
    return out;
  }
}
