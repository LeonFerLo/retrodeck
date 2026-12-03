// Módulo intercambiable: dibuja el medio (casete, CD, VHS, DVD), anima inserción,
// expulsión y bobinado, y hace girar carretes/discos con física simple.
const PALETTE = ['#d2452b', '#2b6cd2', '#2f9a52', '#e0a020', '#8a3fc0', '#d23f87', '#1f9aa3', '#c65d1e'];
const TAPE = new Set(['cassette', 'vhs']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
let uid = 0;

export function hashStr(s) {
  let h = 2166136261;
  for (const ch of s || '') { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

const cut = (s, n) => { s = s || ''; return s.length > n ? s.slice(0, n - 1) + '…' : s; };

function fromHTML(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

function hubSVG(cls, cx, cy, r, teeth) {
  let g = `<g class="${cls}" transform="translate(${cx} ${cy})"><circle r="${r}" fill="#ececec" stroke="#888" stroke-width="1"/><circle r="${r * 0.62}" fill="#161616"/>`;
  for (let i = 0; i < teeth; i++) g += `<rect x="-1.6" y="${-r * 0.62}" width="3.2" height="${r * 0.28}" fill="#ececec" transform="rotate(${(360 / teeth) * i})"/>`;
  return g + '</g>';
}

function cassetteNode(info, color) {
  const id = `c${++uid}`;
  const node = fromHTML(`<div class="medium cassette"><svg viewBox="0 0 400 252" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3b3b40"/><stop offset="1" stop-color="#1b1b1e"/></linearGradient>
      <linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>
      <clipPath id="${id}w"><rect x="96" y="84" width="208" height="64" rx="30"/></clipPath>
    </defs>
    <rect x="2" y="2" width="396" height="248" rx="14" fill="url(#${id}b)" stroke="#000" stroke-width="2"/>
    ${[[14, 14], [386, 14], [14, 238], [386, 238], [200, 236]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4" fill="#777" stroke="#222"/><line x1="${x - 3}" y1="${y}" x2="${x + 3}" y2="${y}" stroke="#222"/>`).join('')}
    <rect x="22" y="16" width="356" height="152" rx="6" fill="#efe6cf"/>
    <rect x="22" y="16" width="356" height="28" rx="6" fill="${color}"/>
    <rect x="22" y="36" width="356" height="8" fill="${color}"/>
    <text x="36" y="37" font-family="Arial" font-weight="900" font-size="18" fill="#fff">A</text>
    <text x="364" y="35" text-anchor="end" font-family="Arial" font-weight="700" font-size="9" letter-spacing="2" fill="#fff">MAGNETO · HF 90</text>
    <line x1="40" y1="74" x2="360" y2="74" stroke="#cdbf9f"/>
    <text class="c-artist" x="200" y="69" text-anchor="middle" font-family="Segoe Print, Bradley Hand, Ink Free, Comic Sans MS, cursive" font-size="22" fill="#1d2a6b"></text>
    <rect x="96" y="84" width="208" height="64" rx="30" fill="#101012" stroke="#000" stroke-width="2"/>
    <g clip-path="url(#${id}w)">
      <circle class="pack-l" cx="146" cy="116" r="30" fill="#4b2e1b"/>
      <circle class="pack-r" cx="254" cy="116" r="16" fill="#4b2e1b"/>
      ${hubSVG('hub-l', 146, 116, 13, 6)}${hubSVG('hub-r', 254, 116, 13, 6)}
      <rect x="96" y="84" width="208" height="64" fill="url(#${id}g)"/>
    </g>
    <text class="c-title" x="200" y="162" text-anchor="middle" font-family="Courier New, monospace" font-weight="700" font-size="11" fill="#5a4630"></text>
    <path d="M70 250 L92 196 H308 L330 250 Z" fill="#2a2a2e" stroke="#000" stroke-width="2"/>
    ${[120, 160, 240, 280].map((x) => `<circle cx="${x}" cy="226" r="6" fill="#0b0b0c"/>`).join('')}
    <rect x="186" y="212" width="28" height="18" rx="2" fill="#0b0b0c"/>
  </svg></div>`);
  node.querySelector('.c-artist').textContent = cut(info.artist, 26);
  node.querySelector('.c-title').textContent = cut((info.album || info.title || '').toUpperCase(), 44);
  return {
    node,
    refs: {
      packL: node.querySelector('.pack-l'), packR: node.querySelector('.pack-r'),
      hubL: node.querySelector('.hub-l'), hubR: node.querySelector('.hub-r'),
      cxL: 146, cxR: 254, cy: 116, r0: 13, R: 38,
    },
  };
}

// Carrete VHS: brida translúcida con nervaduras, cubo grande y orificio con estrías.
// Distinto del casete compacto (cubo chico con 6 dientes).
function vhsReelSVG(cls, cx, cy, flange, hub) {
  let g = `<g class="${cls}" transform="translate(${cx} ${cy})">`;
  g += `<circle r="${flange}" fill="rgba(210,215,225,.07)" stroke="rgba(220,225,235,.28)" stroke-width="1.2"/>`;
  for (let i = 0; i < 6; i++) g += `<rect x="-1.4" y="${-flange + 3}" width="2.8" height="${flange - hub - 3}" fill="rgba(220,225,235,.16)" transform="rotate(${i * 60})"/>`;
  g += `<circle r="${hub}" fill="#e9e6df" stroke="#9c978d" stroke-width="1.5"/>`;
  g += `<circle r="${hub * 0.72}" fill="none" stroke="#c4bfb4" stroke-width="2"/>`;
  for (let i = 0; i < 6; i++) g += `<circle cx="0" cy="${-hub * 0.55}" r="2.6" fill="#b5afa3" transform="rotate(${i * 60 + 30})"/>`;
  g += `<circle r="${hub * 0.36}" fill="#141414"/>`;
  for (let i = 0; i < 3; i++) g += `<rect x="-2.2" y="${-hub * 0.36 - 1}" width="4.4" height="6" fill="#e9e6df" transform="rotate(${i * 120})"/>`;
  return g + '</g>';
}

// Medidas reales de un VHS: 187 × 103 mm (vista superior). Escala: 1 mm = 2,513 px.
// Carretes con brida de ~91 mm (casi todo el alto de la carcaza), cubo de ~26 mm,
// centros separados ~93 mm, paquete de cinta lleno ~85 mm.
const VHS = { k: 470 / 187, cxL: 118, cxR: 352, cy: 128, flange: 112, hub: 33, packMax: 106 };

function vhsNode(info, color) {
  const id = `v${++uid}`;
  const { cxL, cxR, cy, flange, hub } = VHS;
  const node = fromHTML(`<div class="medium vhs"><svg viewBox="0 0 470 259" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2b2f"/><stop offset="1" stop-color="#101012"/></linearGradient>
      <linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient>
      <clipPath id="${id}s"><rect x="4" y="4" width="462" height="251" rx="7"/></clipPath>
      <mask id="${id}m"><rect width="470" height="259" fill="#fff"/><rect x="150" y="26" width="170" height="86" rx="5" fill="#333"/></mask>
    </defs>
    <rect x="1" y="1" width="468" height="257" rx="8" fill="url(#${id}b)" stroke="#000" stroke-width="2"/>
    <g clip-path="url(#${id}s)">
      <circle cx="${cxL}" cy="${cy}" r="${flange}" fill="#0c0c0d"/><circle cx="${cxR}" cy="${cy}" r="${flange}" fill="#0c0c0d"/>
      <circle class="pack-l" cx="${cxL}" cy="${cy}" r="90" fill="#2e1d12"/>
      <circle class="pack-r" cx="${cxR}" cy="${cy}" r="50" fill="#2e1d12"/>
      ${vhsReelSVG('hub-l', cxL, cy, flange, hub)}${vhsReelSVG('hub-r', cxR, cy, flange, hub)}
      <!-- carcaza ahumada: deja ver los carretes, más clara en la ventana central -->
      <rect width="470" height="259" fill="rgba(18,18,20,.58)" mask="url(#${id}m)"/>
      <rect x="150" y="26" width="170" height="86" rx="5" fill="url(#${id}g)" stroke="rgba(0,0,0,.8)" stroke-width="2"/>
    </g>
    <!-- borde frontal (tapa) y detalles -->
    <rect x="1" y="244" width="468" height="14" rx="3" fill="#18181b" stroke="#000"/>
    <line x1="30" y1="244" x2="440" y2="244" stroke="#3a3a3f"/>
    ${[[14, 14], [456, 14], [14, 232], [456, 232]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.5" fill="#555" stroke="#111"/>`).join('')}
    <rect x="22" y="200" width="16" height="10" rx="1.5" fill="#d23b2a"/>
    <rect x="140" y="140" width="190" height="94" rx="4" fill="#f4efe4"/>
    <rect x="140" y="140" width="190" height="15" rx="4" fill="${color}"/>
    <rect x="140" y="148" width="190" height="7" fill="${color}"/>
    <text x="148" y="151" font-family="Arial" font-weight="800" font-size="8" letter-spacing="2" fill="#fff">VIDEOMAX · E-180 · HQ</text>
    <line x1="152" y1="196" x2="318" y2="196" stroke="#d8cfbd"/><line x1="152" y1="222" x2="318" y2="222" stroke="#d8cfbd"/>
    <text class="v-artist" x="235" y="190" text-anchor="middle" font-family="Segoe Print, Bradley Hand, Ink Free, Comic Sans MS, cursive" font-size="20" fill="#1b1b1b"></text>
    <text class="v-title" x="235" y="216" text-anchor="middle" font-family="Courier New, monospace" font-weight="700" font-size="10" fill="#555"></text>
    <text x="235" y="18" text-anchor="middle" font-family="Arial" font-weight="900" font-size="9" letter-spacing="4" fill="#5a5a60">VIDEO CASSETTE</text>
  </svg></div>`);
  node.querySelector('.v-artist').textContent = cut(info.artist, 17);
  node.querySelector('.v-title').textContent = cut((info.title || '').toUpperCase(), 28);
  return {
    node,
    refs: {
      packL: node.querySelector('.pack-l'), packR: node.querySelector('.pack-r'),
      hubL: node.querySelector('.hub-l'), hubR: node.querySelector('.hub-r'),
      cxL, cxR, cy, r0: hub, R: VHS.packMax,
    },
  };
}

function discNode(info, format) {
  const node = fromHTML(`<div class="medium disc ${format}">
    <div class="disc-base"></div>
    <div class="disc-spin"><div class="disc-label"><div class="ring"></div><span class="art"></span><span class="sub"></span></div></div>
    <div class="disc-hole"></div><div class="disc-gloss"></div></div>`);
  const label = node.querySelector('.disc-label');
  if (info.cover) label.style.backgroundImage = `url("${info.cover}")`;
  node.querySelector('.art').textContent = cut(info.artist, 22);
  node.querySelector('.sub').textContent = format === 'dvd' ? 'DIGITAL VIDEO' : 'COMPACT AUDIO';
  return { node, refs: { spin: node.querySelector('.disc-spin') } };
}

const INSERT = {
  cassette: { dur: 650, kf: [{ transform: 'translateY(-150%) rotate(-5deg)' }, { transform: 'translateY(5%) rotate(.6deg)', offset: 0.75 }, { transform: 'none' }] },
  vhs: { dur: 850, kf: [{ transform: 'translateX(125%)' }, { transform: 'translateX(-3%)', offset: 0.8 }, { transform: 'none' }] },
  cd: { dur: 700, kf: [{ transform: 'translateY(135%) scale(.92)' }, { transform: 'none' }] },
};
INSERT.dvd = INSERT.cd;
const EJECT = {
  cassette: { dur: 800, kf: [{ transform: 'none' }, { transform: 'translateY(-9%)', offset: 0.15 }, { transform: 'translateY(-9%)', offset: 0.45 }, { transform: 'translateY(-155%) rotate(6deg)' }] },
  vhs: { dur: 750, kf: [{ transform: 'none' }, { transform: 'translateX(4%)', offset: 0.2 }, { transform: 'translateX(-135%)' }] },
  cd: { dur: 600, kf: [{ transform: 'none' }, { transform: 'translateY(135%) scale(.92)' }] },
};
EJECT.dvd = EJECT.cd;

export class Deck {
  constructor({ slot, counter, sfx }) {
    this.slot = slot;
    this.digits = [...counter.querySelectorAll('b')];
    this.sfx = sfx;
    this.emptyEl = slot.querySelector('.bay-empty');
    this.loaded = null;
    this.motion = 'stop'; // stop | play | ff | rew | search
    this.tapePos = 0;
    this.angL = 0; this.angR = 0;
    this.spin = 0; this.spinSpeed = 0;
    this.lastCounter = -1;
  }

  get format() { return this.loaded?.format || null; }
  get isTape() { return TAPE.has(this.format); }
  setMotion(m) { this.motion = m; }

  async insert(info) {
    const fmt = info.format;
    const color = PALETTE[hashStr(info.artist) % PALETTE.length];
    const built = fmt === 'cassette' ? cassetteNode(info, color) : fmt === 'vhs' ? vhsNode(info, color) : discNode(info, fmt);
    this.emptyEl.hidden = true;
    this.slot.appendChild(built.node);
    this.loaded = { format: fmt, artist: info.artist, node: built.node, refs: built.refs };
    this.tapePos = Math.random() * 0.03;
    this.spinSpeed = 0;
    this.motion = 'stop';
    this.tick(0);
    const { dur, kf } = INSERT[fmt];
    if (fmt === 'cassette') { this.sfx.slide(); setTimeout(() => this.sfx.clack(), dur * 0.7); }
    else if (fmt === 'vhs') { this.sfx.motor(dur / 1000, { pitch: 0.5, gain: 0.08 }); setTimeout(() => this.sfx.clack(0.8), dur * 0.85); }
    else { this.sfx.tray(dur / 1000); setTimeout(() => this.sfx.clack(0.5), dur); }
    await built.node.animate(kf, { duration: dur, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'both' }).finished.catch(() => {});
  }

  async eject() {
    const L = this.loaded;
    if (!L) return;
    this.motion = 'stop';
    this.ejecting = L.format;
    if (!TAPE.has(L.format)) await sleep(380); // que el disco frene antes de salir
    this.sfx.eject(L.format);
    const { dur, kf } = EJECT[L.format];
    await L.node.animate(kf, { duration: dur, easing: 'cubic-bezier(.5,0,.8,.4)', fill: 'forwards' }).finished.catch(() => {});
    L.node.remove();
    this.ejecting = null;
    if (this.loaded === L) this.loaded = null;
    if (!this.loaded) this.emptyEl.hidden = false;
  }

  async wind(dir) {
    if (!this.loaded) return;
    const tape = this.isTape;
    const dur = tape ? 1.4 : 0.9;
    this.motion = tape ? (dir > 0 ? 'ff' : 'rew') : 'search';
    if (tape) this.sfx.wind(dur, dir); else this.sfx.seek(dur);
    await sleep(dur * 1000);
    this.motion = 'stop';
    if (tape) this.sfx.click(0.5);
  }

  tick(dt) {
    const L = this.loaded;
    if (!L) return;
    if (this.isTape) {
      const rate = { play: 1 / 2700, ff: 0.045, rew: -0.045 }[this.motion] || 0;
      this.tapePos = clamp(this.tapePos + rate * dt, 0, 1);
      const { r0, R, cxL, cxR, cy } = L.refs;
      const rl = Math.sqrt(r0 * r0 + (1 - this.tapePos) * (R * R - r0 * r0));
      const rr = Math.sqrt(r0 * r0 + this.tapePos * (R * R - r0 * r0));
      // Velocidad lineal de cinta constante → el carrete chico gira más rápido.
      const k = { play: 3600, ff: 40000, rew: -40000 }[this.motion] || 0;
      this.angL = (this.angL + (k / rl) * dt) % 360;
      this.angR = (this.angR + (k / rr) * dt) % 360;
      L.refs.packL.setAttribute('r', rl.toFixed(2));
      L.refs.packR.setAttribute('r', rr.toFixed(2));
      L.refs.hubL.setAttribute('transform', `translate(${cxL} ${cy}) rotate(${this.angL.toFixed(1)})`);
      L.refs.hubR.setAttribute('transform', `translate(${cxR} ${cy}) rotate(${this.angR.toFixed(1)})`);
    } else {
      const target = { play: 320, search: 1500 }[this.motion] || 0; // grados/s
      const k = target > this.spinSpeed ? 2.2 : 1.4; // inercia: arranca más rápido de lo que frena
      this.spinSpeed += (target - this.spinSpeed) * Math.min(1, dt * k);
      this.spin = (this.spin + this.spinSpeed * dt) % 360;
      L.refs.spin.style.transform = `rotate(${this.spin.toFixed(1)}deg)`;
    }
  }

  setCounter(time) {
    const v = this.loaded && this.isTape ? Math.floor(this.tapePos * 999) : Math.floor(time || 0) % 1000;
    if (v === this.lastCounter) return;
    this.lastCounter = v;
    const s = String(v).padStart(3, '0');
    this.digits.forEach((d, i) => { d.textContent = s[i]; });
  }
}
