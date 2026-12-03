// Visor fluorescente (VFD) de videocasetera, basado en una LG de los 90:
// texto de 14 segmentos a la izquierda, reloj a la derecha, e indicadores arriba
// (cuadraditos naranjas de cinta corriendo, VCR, LP, HiFi).
const NS = 'http://www.w3.org/2000/svg';

// Segmentos dentro de una celda de 20 × 32.
const SEG = {
  a: [3, 2, 17, 2], b: [18, 3.5, 18, 14.5], c: [18, 17.5, 18, 28.5], d: [3, 30, 17, 30],
  e: [2, 17.5, 2, 28.5], f: [2, 3.5, 2, 14.5], g1: [3.5, 16, 9, 16], g2: [11, 16, 16.5, 16],
  h: [4, 4.5, 8.8, 13.5], i: [10, 4, 10, 14], j: [16, 4.5, 11.2, 13.5],
  k: [8.8, 18.5, 4, 27.5], l: [10, 18, 10, 28], m: [11.2, 18.5, 16, 27.5],
};
const CH = {
  0: 'abcdef', 1: 'bc', 2: 'abg1g2ed', 3: 'abcdg2', 4: 'fg1g2bc', 5: 'afg1g2cd', 6: 'afedcg1g2', 7: 'abc', 8: 'abcdefg1g2', 9: 'abcdfg1g2',
  A: 'abcefg1g2', B: 'abcdilg2', C: 'adef', D: 'abcdil', E: 'adefg1g2', F: 'aefg1g2', G: 'acdefg2', H: 'bcefg1g2', I: 'adil', J: 'bcde',
  K: 'efg1jm', L: 'def', M: 'bcefhj', N: 'bcefhm', O: 'abcdef', P: 'abefg1g2', Q: 'abcdefm', R: 'abefg1g2m', S: 'afg1g2cd', T: 'ail',
  U: 'bcdef', V: 'efkj', W: 'bcefkm', X: 'hjkm', Y: 'hjl', Z: 'ajkd', '-': 'g1g2', ' ': '',
};
const segList = (s) => (s.match(/g1|g2|[a-m]/g) || []);
const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

function el(tag, attrs, parent) {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  parent?.appendChild(n);
  return n;
}

export class VCRDisplay {
  constructor(host) {
    const svg = el('svg', { viewBox: '-4 -2 300 52', class: 'vcr-svg' }, host);
    // Indicadores superiores
    const top = el('g', { transform: 'translate(0 0)' }, svg);
    this.chase = [0, 1, 2, 3].map((i) => el('rect', { x: i * 9, y: 2, width: 6, height: 4, rx: 1, class: 'vi or' }, top));
    this.ind = {
      vcr: this.boxed(top, 42, 'VCR'),
      lp: el('text', { x: 72, y: 7.5, class: 'vi cy lbl' }, top),
      hifi: this.boxed(top, 88, 'HiFi'),
    };
    this.ind.lp.textContent = 'LP';
    // Texto principal (5 celdas) y reloj (4 dígitos + dos puntos)
    const main = el('g', { transform: 'translate(0 14) skewX(-7)' }, svg);
    this.text = [0, 1, 2, 3, 4].map((i) => this.cell(main, i * 23));
    this.clock = [150, 174, 206, 230].map((x) => this.cell(main, x));
    this.colon = [el('circle', { cx: 200, cy: 10, r: 1.8, class: 'vs' }, main), el('circle', { cx: 199, cy: 22, r: 1.8, class: 'vs' }, main)];
    this.ampm = el('text', { x: 254, y: 31, class: 'vs lbl small' }, main);
    this.last = {};
  }

  boxed(parent, x, label) {
    const g = el('g', { class: 'vi cy' }, parent);
    el('rect', { x, y: 0.5, width: label.length * 4.6 + 4, height: 8, rx: 1, class: 'box' }, g);
    const t = el('text', { x: x + 2, y: 7, class: 'lbl inv' }, g);
    t.textContent = label;
    return g;
  }

  cell(parent, x) {
    const g = el('g', { transform: `translate(${x} 0)` }, parent);
    const segs = {};
    for (const [k, [x1, y1, x2, y2]] of Object.entries(SEG)) segs[k] = el('line', { x1, y1, x2, y2, class: 'vs' }, g);
    return segs;
  }

  write(cells, str) {
    cells.forEach((c, i) => {
      const on = new Set(segList(CH[(str[i] || ' ').toUpperCase()] ?? ''));
      for (const k in c) c[k].classList.toggle('on', on.has(k));
    });
  }

  // st: { mode: 'clock'|'play'|'still'|'ff'|'rew'|'stop'|'busy'|'eject' }
  update(st, now = performance.now()) {
    const d = new Date();
    const mode = st.mode;
    const texts = { clock: DAYS[d.getDay()], play: 'PLAY', still: 'STILL', ff: 'FF', rew: 'REW', stop: 'STOP', busy: '', eject: 'EJECT' };
    const txt = texts[mode] ?? '';
    if (txt !== this.last.txt) { this.write(this.text, txt.padEnd(5)); this.last.txt = txt; }

    const showClock = mode !== 'busy';
    const h12 = d.getHours() % 12 || 12;
    const clk = showClock ? `${h12 < 10 ? ' ' : ''}${h12}${String(d.getMinutes()).padStart(2, '0')}` : '    ';
    if (clk !== this.last.clk) { this.write(this.clock, clk); this.last.clk = clk; }
    const colonOn = showClock && (mode !== 'clock' || Math.floor(now / 500) % 2 === 0);
    this.colon.forEach((c) => c.classList.toggle('on', colonOn));
    const ap = showClock ? (d.getHours() < 12 ? 'AM' : 'PM') : '';
    if (ap !== this.last.ap) { this.ampm.textContent = ap; this.last.ap = ap; }
    this.ampm.classList.toggle('on', !!ap);

    const loaded = mode !== 'clock';
    this.ind.vcr.classList.toggle('on', loaded);
    this.ind.lp.classList.toggle('on', loaded);
    this.ind.hifi.classList.toggle('on', mode === 'play');

    // Cuadraditos naranjas: corren despacio en PLAY, rápido en FF y al revés en REW.
    let lit;
    if (mode === 'play') lit = [Math.floor(now / 260) % 4];
    else if (mode === 'ff') lit = [Math.floor(now / 70) % 4];
    else if (mode === 'rew') lit = [3 - (Math.floor(now / 70) % 4)];
    else if (mode === 'still') lit = Math.floor(now / 600) % 2 ? [0, 1, 2, 3] : [];
    else if (loaded) lit = [0, 2];
    else lit = [];
    this.chase.forEach((r, i) => r.classList.toggle('on', lit.includes(i)));
  }
}
