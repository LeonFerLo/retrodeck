// Monitor CRT en WebGL: curvatura de tubo, encendido/apagado, y modos VHS / TV / DVD.
// La fuente es el <video> activo; si no hay imagen (audio solo) se dibuja una
// pantalla OSD estilo videocasetera con la tapa del disco.
const VERT = `attribute vec2 aPos; varying vec2 vUv;
void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `precision highp float;
varying vec2 vUv;
uniform sampler2D uTex;
uniform vec2 uRes, uTexSize;
uniform float uTime, uPower, uSignal, uFill, uTube;
uniform vec4 uCrop; // región de la textura a mostrar (x, y, w, h en UV)
uniform int uMode; // 1 VHS, 2 TV, 3 DVD

float rand(vec2 c){ return fract(sin(dot(c, vec2(12.9898, 78.233))) * 43758.5453); }
vec2 curve(vec2 uv){ uv = uv * 2.0 - 1.0; vec2 o = abs(uv.yx) / mix(vec2(5.5, 4.2), vec2(3.4, 2.7), uTube); uv += uv * o * o; return uv * 0.5 + 0.5; }
vec3 src(vec2 uv){
  float sa = uRes.x / uRes.y, ta = uTexSize.x / max(uTexSize.y, 1.0);
  // uFill = 0: entero (con bandas); uFill = 1: zoom para llenar la pantalla.
  vec2 s = mix(ta > sa ? vec2(1.0, sa / ta) : vec2(ta / sa, 1.0),
               ta > sa ? vec2(ta / sa, 1.0) : vec2(1.0, sa / ta), uFill);
  vec2 t = (uv - 0.5) / s + 0.5;
  if (t.x < 0.0 || t.x > 1.0 || t.y < 0.0 || t.y > 1.0) return vec3(0.0);
  return texture2D(uTex, uCrop.xy + t * uCrop.zw).rgb;
}
float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }

void main(){
  vec2 uv = curve(vUv);
  bool inside = uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0;
  float pw = uPower;
  // Apagado clásico: primero colapsa en línea horizontal, después en un punto.
  float sy = clamp((pw - 0.5) * 2.0, 0.004, 1.0);
  float sx = clamp(pw * 2.0, 0.004, 1.0);
  vec2 q = (uv - 0.5) / vec2(sx, sy) + 0.5;
  vec3 col = vec3(0.0);
  float t = uTime;

  if (inside && pw > 0.002 && q.x >= 0.0 && q.x <= 1.0 && q.y >= 0.0 && q.y <= 1.0) {
    if (uSignal < 0.5) {
      col = vec3(rand(floor(q * uRes * 0.5) + floor(t * 50.0) * 7.0) * 0.75);
    } else if (uMode == 1) {
      vec2 p = q;
      float band = 1.0 - fract(t * 0.09);
      float bm = exp(-pow((p.y - band) * 28.0, 2.0));
      float line = floor(p.y * 240.0);
      p.x += (rand(vec2(line, floor(t * 24.0))) - 0.5) * 0.0025;
      p.x += bm * (rand(vec2(line, t)) - 0.5) * 0.045;
      p.x += sin(p.y * 7.0 + t * 1.3) * 0.0012;
      float hs = smoothstep(0.05, 0.0, p.y);
      p.x += hs * 0.035 * sin(p.y * 140.0 + t * 37.0);
      float ca = 0.0035 + bm * 0.006;
      vec3 c = vec3(src(p + vec2(ca, 0.0)).r, src(p).g, src(p - vec2(ca, 0.0)).b);
      vec3 bl = (src(p + vec2(0.006, 0.0)) + src(p - vec2(0.006, 0.0)) + src(p + vec2(0.013, 0.0))) / 3.0;
      c = vec3(luma(c)) + (bl - luma(bl)) * 0.85;      // croma corrida (color bleed)
      c = c * vec3(1.05, 0.98, 0.9) * 0.9 + 0.045;     // cálido, negros levantados
      c += (rand(p * uRes + fract(t) * 91.0) - 0.5) * 0.11;
      c += bm * step(0.62, rand(vec2(floor(p.x * 380.0), line + floor(t * 60.0)))) * 0.38;
      c += hs * rand(vec2(p.x * 300.0, t)) * 0.4;
      c *= 0.93 + 0.07 * sin(p.y * uRes.y * 1.6);
      col = c;
    } else if (uMode == 2) {
      vec3 c = src(q);
      vec3 b = (src(q + vec2(0.002, 0.0)) + src(q - vec2(0.002, 0.0)) + src(q + vec2(0.0, 0.003)) + src(q - vec2(0.0, 0.003))) * 0.25;
      c += b * 0.28;
      float s = sin(q.y * 240.0 * 3.14159);
      c *= mix(0.5, 1.12, s * s);
      float m = mod(gl_FragCoord.x, 3.0);
      vec3 mask = m < 1.0 ? vec3(1.0, 0.72, 0.72) : (m < 2.0 ? vec3(0.72, 1.0, 0.72) : vec3(0.72, 0.72, 1.0));
      col = c * mask * 1.12 * vec3(1.02, 0.99, 0.94);
    } else {
      vec3 c = src(q);
      vec3 b = (src(q + vec2(0.004, 0.0)) + src(q - vec2(0.004, 0.0)) + src(q + vec2(0.0, 0.005)) + src(q - vec2(0.0, 0.005))) * 0.25;
      float s = sin(q.y * 480.0 * 3.14159);
      col = (c * 1.03 + b * 0.16) * (0.96 + 0.04 * s * s) * vec3(1.02, 1.0, 0.97);
    }
    // Filtro de tubo: más curvatura (arriba), convergencia RGB desalineada hacia los bordes,
    // líneas de barrido, máscara de fósforo, halo (bloom), parpadeo y barra que rueda.
    if (uTube > 0.5) {
      if (uSignal > 0.5) {
        vec2 d = (q - 0.5) * 0.006;
        col = vec3(src(q + d).r, col.g, src(q - d).b) * 0.5 + col * 0.5;
        vec3 b = (src(q + vec2(0.004, 0.0)) + src(q - vec2(0.004, 0.0)) + src(q + vec2(0.0, 0.005)) + src(q - vec2(0.0, 0.005))) * 0.25;
        col += b * b * 0.45;
      }
      float sl = sin(q.y * 288.0 * 3.14159);
      col *= mix(0.55, 1.15, sl * sl);
      float m = mod(gl_FragCoord.x, 3.0);
      col *= (m < 1.0 ? vec3(1.0, 0.68, 0.68) : (m < 2.0 ? vec3(0.68, 1.0, 0.68) : vec3(0.68, 0.68, 1.0))) * 1.2;
      col *= 0.975 + 0.025 * rand(vec2(floor(t * 60.0), 3.0));
      col *= 1.0 - 0.07 * exp(-pow((q.y - fract(t * 0.11)) * 7.0, 2.0));
    }
    col *= 1.0 + (1.0 - pw) * 3.0;
  }
  // Vidrio: fósforo apagado (nunca negro puro) + reflejo de la habitación.
  vec3 glass = vec3(0.05, 0.055, 0.052);
  col = max(col, glass);
  col += smoothstep(0.5, 0.0, length((vUv - vec2(0.28, 0.78)) * vec2(1.0, 1.7))) * 0.09;
  col += vec3(0.03, 0.025, 0.02) * smoothstep(0.75, 1.0, vUv.y);
  float vig = 16.0 * uv.x * uv.y * (1.0 - uv.x) * (1.0 - uv.y);
  col *= mix(0.5, 1.0, pow(clamp(vig, 0.0, 1.0), 0.3));
  if (!inside) col = vec3(0.0);
  gl_FragColor = vec4(col, 1.0);
}`;

const MODE_ID = { VHS: 1, TV: 2, DVD: 3 };

export class CRT {
  constructor(canvas, osdEl, sfx) {
    this.canvas = canvas;
    this.osdEl = osdEl;
    this.sfx = sfx;
    this.mode = 'AUTO';
    this.lastOnMode = 'TV';
    this.power = 0;
    this.target = 1;
    this.fill = 0;
    this.tube = 0;
    this.crop = [0, 0, 1, 1];
    this.osd = document.createElement('canvas');
    this.osd.width = 640; this.osd.height = 480;
    this.octx = this.osd.getContext('2d');
    this.osdKey = '';
    this.covers = new Map();
    const gl = (this.gl = canvas.getContext('webgl', { antialias: false, premultipliedAlpha: false }));
    if (!gl) throw new Error('WebGL no disponible');
    this.prog = this.program(VERT, FRAG);
    gl.useProgram(this.prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(this.prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    this.u = {};
    for (const n of ['uTex', 'uRes', 'uTexSize', 'uTime', 'uPower', 'uSignal', 'uMode', 'uFill', 'uCrop', 'uTube']) this.u[n] = gl.getUniformLocation(this.prog, n);
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  program(vs, fs) {
    const gl = this.gl;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }

  resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(2, Math.round(this.canvas.clientWidth * dpr));
    this.canvas.height = Math.max(2, Math.round(this.canvas.clientHeight * dpr));
    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  setMode(m) {
    const wasOff = this.mode === 'OFF';
    this.mode = m;
    this.target = m === 'OFF' ? 0 : 1;
    if (wasOff && m !== 'OFF') this.sfx.degauss();
    else if (!wasOff && m === 'OFF') this.sfx.tvOff();
    if (m !== 'OFF') this.showOsd(m);
    else this.osdEl.classList.remove('show');
  }

  showOsd(text) {
    if (this.mode === 'OFF') return;
    this.osdEl.textContent = text;
    this.osdEl.classList.add('show');
    clearTimeout(this.osdT);
    this.osdT = setTimeout(() => this.osdEl.classList.remove('show'), 2000);
  }

  effectiveMode(format) {
    if (this.mode === 'OFF') return this.lastOnMode;
    const m = this.mode !== 'AUTO' ? this.mode : format === 'vhs' ? 'VHS' : format === 'dvd' ? 'DVD' : 'TV';
    this.lastOnMode = m;
    return m;
  }

  render(t, dt, info) {
    const gl = this.gl;
    const speed = this.target > this.power ? 1.6 : 2.6;
    this.power += Math.sign(this.target - this.power) * Math.min(Math.abs(this.target - this.power), speed * dt);

    let source = null, w = 1, h = 1;
    let crop = [0, 0, 1, 1];
    const el = info.el;
    if (el && el.readyState >= 2 && el.videoWidth > 0) {
      source = el; w = el.videoWidth; h = el.videoHeight;
      if (info.crop) crop = cropFor(w, h, info.crop);
    } else if (info.track) {
      this.drawOsd(info);
      source = this.osd; w = 640; h = 480;
    }
    let signal = 0;
    if (source && this.power > 0.001) {
      try {
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        signal = 1;
      } catch { signal = 0; }
    }
    // Transición suave del recorte (p. ej. al pasar a modo cine o pantalla completa en YouTube).
    const k = Math.min(1, dt * 10);
    this.crop = this.crop.map((v, i) => v + (crop[i] - v) * k);
    gl.uniform4f(this.u.uCrop, ...this.crop);
    gl.uniform1f(this.u.uFill, this.fill);
    gl.uniform1f(this.u.uTube, this.tube);
    w *= this.crop[2]; h *= this.crop[3];
    gl.uniform1i(this.u.uTex, 0);
    gl.uniform2f(this.u.uRes, this.canvas.width, this.canvas.height);
    gl.uniform2f(this.u.uTexSize, w, h);
    gl.uniform1f(this.u.uTime, t);
    gl.uniform1f(this.u.uPower, this.power);
    gl.uniform1f(this.u.uSignal, signal);
    gl.uniform1i(this.u.uMode, MODE_ID[this.effectiveMode(info.format)] || 2);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  cover(track) {
    if (!track?.cover) return null;
    let img = this.covers.get(track.id);
    if (!img) {
      img = new Image();
      img.src = track.cover;
      this.covers.set(track.id, img);
      if (this.covers.size > 40) this.covers.delete(this.covers.keys().next().value);
    }
    return img.complete && img.naturalWidth ? img : null;
  }

  drawOsd(info) {
    const tr = info.track;
    const img = this.cover(tr);
    const key = `${tr.id}|${info.status}|${Math.floor(info.time)}|${!!img}|${info.source}`;
    if (key === this.osdKey) return;
    this.osdKey = key;
    const c = this.octx, W = 640, H = 480;
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#1a3bbd'); g.addColorStop(1, '#0b1d75');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.shadowColor = '#000'; c.shadowOffsetX = 3; c.shadowOffsetY = 3; c.shadowBlur = 0;
    c.fillStyle = '#fff';
    c.font = 'bold 30px "Courier New", monospace';
    c.textAlign = 'left';
    const st = info.source === 'yt' && info.status !== 'playing' ? 'SINTONIZANDO' :
      ({ playing: '▶ PLAY', paused: '❚❚ PAUSA', busy: 'CARGANDO', stopped: '■ STOP' })[info.status] || '';
    c.fillText(st, 34, 54);
    c.textAlign = 'right';
    c.fillText(info.source === 'yt' ? 'YT' : 'AUDIO', W - 34, 54);
    if (img) {
      c.drawImage(img, (W - 220) / 2, 92, 220, 220);
    } else {
      c.textAlign = 'center';
      c.font = 'bold 150px serif';
      c.fillText('♪', W / 2, 270);
    }
    c.textAlign = 'center';
    c.font = 'bold 30px "Courier New", monospace';
    c.fillText(this.fit((tr.artist || '').toUpperCase(), W - 60), W / 2, 370);
    c.font = 'bold 22px "Courier New", monospace';
    c.fillText(this.fit(tr.title || '', W - 60), W / 2, 408);
    c.textAlign = 'right';
    c.fillText(fmt(info.time) + (info.duration ? ' / ' + fmt(info.duration) : ''), W - 34, 452);
    c.shadowOffsetX = c.shadowOffsetY = 0;
  }

  fit(s, max) {
    const c = this.octx;
    if (c.measureText(s).width <= max) return s;
    while (s.length > 1 && c.measureText(s + '…').width > max) s = s.slice(0, -1);
    return s + '…';
  }
}

// Convierte el rectángulo del video (relativo al viewport de la pestaña) a UV del frame
// capturado, compensando las bandas que agrega Chrome si el frame no tiene el aspecto de la pestaña.
function cropFor(W, H, r) {
  const fa = W / H, va = r.vw / r.vh;
  let ox = 0, oy = 0, sx = 1, sy = 1;
  if (fa > va * 1.01) { sx = va / fa; ox = (1 - sx) / 2; }
  else if (fa < va * 0.99) { sy = fa / va; oy = (1 - sy) / 2; }
  const x = ox + r.x * sx, y = oy + r.y * sy, w = r.w * sx, h = r.h * sy;
  return [x, 1 - (y + h), w, h]; // la textura está invertida en Y (UNPACK_FLIP_Y)
}

export function fmt(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
