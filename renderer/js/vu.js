// Vúmetros analógicos con aguja física (resorte amortiguado, balística tipo VU ~300 ms).
// 0 VU = -18 dBFS. Escala con la ley de tensión de un VU real.
// Dos estilos: 'linear' (aguja vertical que corre en horizontal, tipo dial) y 'arc' (VU clásico curvo).
const VU_MIN = -20, VU_MAX = 3;
const lin = (v) => Math.pow(10, v / 20);
const posOf = (vu) => (lin(vu) - lin(VU_MIN)) / (lin(VU_MAX) - lin(VU_MIN));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const TICKS = [-20, -10, -7, -5, -3, -2, -1, 0, 1, 2, 3];
const MAJOR = new Set([-20, -10, -5, 0, 3]);
const INK = '#2a1d10', RED = '#c4231a';

export class VUMeters {
  constructor(canvases, leds, audio, style = 'linear') {
    this.c = canvases;
    this.leds = leds;
    this.audio = audio;
    this.style = style;
    this.st = canvases.map(() => ({ pos: -0.03, vel: 0, peakT: 0 }));
    this.faces = [];
    const ro = new ResizeObserver(() => this.resize());
    canvases.forEach((c) => ro.observe(c));
    this.resize();
  }

  setStyle(style) { this.style = style; this.resize(); }

  resize() {
    this.dpr = Math.min(devicePixelRatio || 1, 2);
    this.c.forEach((cv, i) => {
      const w = cv.clientWidth, h = cv.clientHeight;
      if (!w || !h) return;
      cv.width = Math.round(w * this.dpr);
      cv.height = Math.round(h * this.dpr);
      this.faces[i] = this.buildFace(w, h);
    });
  }

  // ---- Geometría ----
  arcGeo(w, h) {
    const R = Math.min(h * 0.82, w * 0.5);
    const py = h * 0.36 + R; // pivote apenas debajo del borde inferior
    const span = Math.min(0.85, Math.asin(Math.min(0.98, (w * 0.44) / R)));
    return { cx: w / 2, py, R, span };
  }
  arcAngle(pos, g) { return -g.span + pos * 2 * g.span; }
  linGeo(w, h) { return { x0: w * 0.07, x1: w * 0.93, y: h * 0.62 }; }
  linX(pos, g) { return g.x0 + pos * (g.x1 - g.x0); }

  buildFace(w, h) {
    const off = document.createElement('canvas');
    off.width = Math.round(w * this.dpr);
    off.height = Math.round(h * this.dpr);
    const x = off.getContext('2d');
    x.scale(this.dpr, this.dpr);
    const bg = x.createRadialGradient(w / 2, h, 10, w / 2, h * 0.5, Math.max(w, h) * 0.7);
    bg.addColorStop(0, '#fff4d4'); bg.addColorStop(0.55, '#f1d9a0'); bg.addColorStop(1, '#b38c55');
    x.fillStyle = bg;
    x.fillRect(0, 0, w, h);
    const fs = clamp(h * 0.13, 8, 12);
    x.font = `700 ${fs}px Arial`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    if (this.style === 'arc') this.faceArc(x, w, h, fs);
    else this.faceLinear(x, w, h, fs);
    return off;
  }

  faceArc(x, w, h, fs) {
    const g = this.arcGeo(w, h);
    const arc = (r, a0, a1) => { x.beginPath(); x.arc(g.cx, g.py, r, -Math.PI / 2 + a0, -Math.PI / 2 + a1); x.stroke(); };
    x.strokeStyle = INK; x.lineWidth = 1.4;
    arc(g.R, -g.span, g.span);
    x.strokeStyle = RED; x.lineWidth = 5;
    arc(g.R + 3, this.arcAngle(posOf(0), g), g.span);
    for (const v of TICKS) {
      const a = this.arcAngle(posOf(v), g), s = Math.sin(a), c = Math.cos(a), len = MAJOR.has(v) ? 9 : 6;
      x.strokeStyle = v >= 0 ? RED : INK; x.lineWidth = MAJOR.has(v) ? 2 : 1.3;
      x.beginPath();
      x.moveTo(g.cx + s * (g.R - 4), g.py - c * (g.R - 4));
      x.lineTo(g.cx + s * (g.R + len), g.py - c * (g.R + len));
      x.stroke();
      const lr = g.R + 9 + fs;
      x.fillStyle = v > 0 ? RED : INK;
      x.fillText((v > 0 ? '+' : '') + v, g.cx + s * lr, g.py - c * lr);
    }
    x.fillStyle = INK;
    x.font = `800 ${fs * 1.5}px Arial`;
    x.fillText('VU', g.cx, h * 0.7);
  }

  faceLinear(x, w, h, fs) {
    const g = this.linGeo(w, h);
    x.strokeStyle = INK; x.lineWidth = 1.4;
    x.beginPath(); x.moveTo(g.x0, g.y); x.lineTo(g.x1, g.y); x.stroke();
    x.strokeStyle = RED; x.lineWidth = 5;
    x.beginPath(); x.moveTo(this.linX(posOf(0), g), g.y + 4); x.lineTo(g.x1, g.y + 4); x.stroke();
    // Divisiones finas cada 2 % entre las marcas principales.
    x.strokeStyle = 'rgba(42,29,16,.45)'; x.lineWidth = 1;
    for (let p = 0; p <= 1.0001; p += 0.02) {
      const px = this.linX(p, g);
      x.beginPath(); x.moveTo(px, g.y); x.lineTo(px, g.y - 3); x.stroke();
    }
    for (const v of TICKS) {
      const px = this.linX(posOf(v), g), len = MAJOR.has(v) ? 10 : 7;
      x.strokeStyle = v >= 0 ? RED : INK; x.lineWidth = MAJOR.has(v) ? 2 : 1.3;
      x.beginPath(); x.moveTo(px, g.y + 1); x.lineTo(px, g.y - len); x.stroke();
      x.fillStyle = v > 0 ? RED : INK;
      x.fillText((v > 0 ? '+' : '') + v, px, g.y - len - fs * 0.8);
    }
    x.fillStyle = INK;
    x.font = `800 ${fs * 1.1}px Arial`;
    x.textAlign = 'left';
    x.fillText('VU', g.x0, h * 0.86);
  }

  // ---- Física ----
  update(dt) {
    dt = Math.min(dt, 0.05);
    const lv = this.audio.levels();
    [lv.l, lv.r].forEach((ch, i) => {
      const st = this.st[i];
      const target = clamp(posOf(clamp(ch.db + 18, VU_MIN - 3, VU_MAX + 1)), -0.03, 1.05);
      const k = 140, damp = 2 * Math.sqrt(k) * 0.72; // apenas sub-amortiguado: pequeño overshoot como un VU real
      st.vel += (k * (target - st.pos) - damp * st.vel) * dt;
      st.pos += st.vel * dt;
      if (st.pos < -0.03) { st.pos = -0.03; st.vel *= -0.3; } // tope mecánico
      if (st.pos > 1.07) { st.pos = 1.07; st.vel *= -0.3; }
      if (ch.peak > -0.8) st.peakT = 0.35;
      st.peakT -= dt;
      this.leds[i].classList.toggle('on', st.peakT > 0);
      this.draw(i);
    });
  }

  draw(i) {
    const cv = this.c[i], face = this.faces[i];
    if (!face) return;
    const x = cv.getContext('2d'), d = this.dpr, w = cv.width / d, h = cv.height / d;
    x.setTransform(d, 0, 0, d, 0, 0);
    x.drawImage(face, 0, 0, w, h);
    const pos = this.st[i].pos;
    x.save();
    x.beginPath(); x.rect(0, 0, w, h); x.clip();
    if (this.style === 'arc') {
      const g = this.arcGeo(w, h);
      const a = this.arcAngle(pos, g), len = g.R + 12;
      const tx = g.cx + Math.sin(a) * len, ty = g.py - Math.cos(a) * len;
      x.strokeStyle = 'rgba(60,30,0,.25)'; x.lineWidth = 2.5;
      x.beginPath(); x.moveTo(g.cx + 4, g.py + 2); x.lineTo(tx + 4, ty + 5); x.stroke();
      x.strokeStyle = '#141414'; x.lineWidth = 1.7;
      x.beginPath(); x.moveTo(g.cx, g.py); x.lineTo(tx, ty); x.stroke();
      // Tapa del pivote.
      const pg = x.createLinearGradient(0, h - h * 0.2, 0, h);
      pg.addColorStop(0, '#3a2f25'); pg.addColorStop(1, '#120d09');
      x.fillStyle = pg;
      x.beginPath(); x.arc(g.cx, h + 2, h * 0.2, Math.PI, 2 * Math.PI); x.fill();
    } else {
      const g = this.linGeo(w, h);
      const px = this.linX(pos, g);
      x.strokeStyle = 'rgba(60,30,0,.28)'; x.lineWidth = 3;
      x.beginPath(); x.moveTo(px + 3, h * 0.12 + 3); x.lineTo(px + 3, h * 0.94 + 3); x.stroke();
      x.strokeStyle = '#e8661a'; x.lineWidth = 2.2;
      x.beginPath(); x.moveTo(px, h * 0.1); x.lineTo(px, h * 0.94); x.stroke();
      x.fillStyle = '#e8661a';
      x.beginPath(); x.moveTo(px - 4, h); x.lineTo(px + 4, h); x.lineTo(px, h - 7); x.closePath(); x.fill();
    }
    x.restore();
    const gl = x.createLinearGradient(0, 0, w * 0.6, h);
    gl.addColorStop(0, 'rgba(255,255,255,.28)'); gl.addColorStop(0.45, 'rgba(255,255,255,0)');
    x.fillStyle = gl; x.fillRect(0, 0, w, h);
    const sh = x.createLinearGradient(0, 0, 0, h);
    sh.addColorStop(0, 'rgba(0,0,0,.35)'); sh.addColorStop(0.15, 'rgba(0,0,0,0)'); sh.addColorStop(0.85, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,.3)');
    x.fillStyle = sh; x.fillRect(0, 0, w, h);
  }
}
