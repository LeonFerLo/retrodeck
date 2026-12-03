// Osciloscopio de fósforo verde: modo Y-T con disparo por cruce por cero, y X-Y
// (goniómetro L/R). La persistencia se simula borrando parcialmente cada cuadro.
export class Scope {
  constructor(gridCanvas, traceCanvas, audio) {
    this.g = gridCanvas;
    this.t = traceCanvas;
    this.audio = audio;
    this.mode = 'yt';
    this.windows = [256, 512, 1024, 2048];
    this.wi = 2;
    this.buf = new Float32Array(audio.anMix.fftSize);
    this.bl = new Float32Array(audio.anL.fftSize);
    this.br = new Float32Array(audio.anR.fftSize);
    new ResizeObserver(() => this.resize()).observe(traceCanvas);
    this.resize();
  }

  resize() {
    this.dpr = Math.min(devicePixelRatio || 1, 2);
    for (const c of [this.g, this.t]) {
      c.width = Math.max(2, Math.round(c.clientWidth * this.dpr));
      c.height = Math.max(2, Math.round(c.clientHeight * this.dpr));
    }
    this.drawGrid();
  }

  drawGrid() {
    const x = this.g.getContext('2d'), W = this.g.width, H = this.g.height, d = this.dpr;
    const bg = x.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W * 0.7);
    bg.addColorStop(0, '#0c2615'); bg.addColorStop(1, '#020904');
    x.fillStyle = bg; x.fillRect(0, 0, W, H);
    x.strokeStyle = 'rgba(90,255,140,.12)'; x.lineWidth = d;
    x.beginPath();
    for (let i = 1; i < 10; i++) { const px = Math.round((W * i) / 10) + 0.5; x.moveTo(px, 0); x.lineTo(px, H); }
    for (let j = 1; j < 8; j++) { const py = Math.round((H * j) / 8) + 0.5; x.moveTo(0, py); x.lineTo(W, py); }
    x.stroke();
    x.strokeStyle = 'rgba(90,255,140,.28)';
    x.beginPath();
    x.moveTo(W / 2, 0); x.lineTo(W / 2, H); x.moveTo(0, H / 2); x.lineTo(W, H / 2);
    for (let i = 0; i <= 50; i++) { const px = (W * i) / 50; x.moveTo(px, H / 2 - 3 * d); x.lineTo(px, H / 2 + 3 * d); }
    for (let j = 0; j <= 40; j++) { const py = (H * j) / 40; x.moveTo(W / 2 - 3 * d, py); x.lineTo(W / 2 + 3 * d, py); }
    x.stroke();
  }

  draw() {
    const x = this.t.getContext('2d'), W = this.t.width, H = this.t.height, d = this.dpr;
    x.globalCompositeOperation = 'destination-out';
    x.fillStyle = 'rgba(0,0,0,.33)';
    x.fillRect(0, 0, W, H);
    x.globalCompositeOperation = 'lighter';
    x.lineWidth = 2 * d;
    x.lineJoin = 'round';
    x.strokeStyle = 'rgba(90,255,140,.9)';
    x.shadowColor = '#39ff6a';
    x.shadowBlur = 10 * d;
    x.beginPath();
    if (this.mode === 'yt') {
      this.audio.anMix.getFloatTimeDomainData(this.buf);
      const n = this.windows[this.wi], N = this.buf.length;
      let start = 0;
      for (let i = 1; i < N - n; i++) if (this.buf[i - 1] < 0 && this.buf[i] >= 0) { start = i; break; }
      for (let i = 0; i < n; i++) {
        const px = (i / (n - 1)) * W, py = H / 2 - this.buf[start + i] * H * 0.42;
        i ? x.lineTo(px, py) : x.moveTo(px, py);
      }
    } else {
      this.audio.anL.getFloatTimeDomainData(this.bl);
      this.audio.anR.getFloatTimeDomainData(this.br);
      const s = Math.min(W, H) * 0.42 * Math.SQRT1_2;
      for (let i = 0; i < this.bl.length; i++) {
        const l = this.bl[i], r = this.br[i];
        const px = W / 2 + (r - l) * s, py = H / 2 - (l + r) * s;
        i ? x.lineTo(px, py) : x.moveTo(px, py);
      }
    }
    x.stroke();
    x.shadowBlur = 0;
    x.globalCompositeOperation = 'source-over';
  }

  cycleTime() { this.wi = (this.wi + 1) % this.windows.length; return this.wi; }
  toggleMode() { this.mode = this.mode === 'yt' ? 'xy' : 'yt'; return this.mode; }
}
