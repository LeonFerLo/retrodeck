// Controles analógicos: perilla giratoria (con enganche opcional al final) y palanca vertical.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// Perilla. Recorrido: -135° a +135°. Con detent=true, el tramo continuo llega a `limit`
// (por defecto 0.9) y al final hay un enganche que exige forzar el recorrido para entrar y salir.
export class Knob {
  constructor(host, { value = 0.5, detent = false, limit = 0.9, onChange, onDetent, size = 56, ticks = 11 } = {}) {
    this.v = value; this.detent = false; this.hasDetent = detent; this.limit = detent ? limit : 1;
    this.push = 0; this.onChange = onChange; this.onDetent = onDetent;
    this.el = document.createElement('div');
    this.el.className = 'knob2' + (detent ? ' has-detent' : '');
    this.el.style.setProperty('--size', size + 'px');
    let tk = '';
    for (let i = 0; i < ticks; i++) {
      const a = -135 + (i * (detent ? 243 : 270)) / (ticks - 1);
      tk += `<line x1="50" y1="4" x2="50" y2="11" transform="rotate(${a} 50 50)"/>`;
    }
    if (detent) tk += `<circle cx="50" cy="7" r="3.2" class="dt" transform="rotate(135 50 50)"/>`;
    this.el.innerHTML = `<svg viewBox="0 0 100 100" class="knob2-scale">${tk}</svg><div class="knob2-cap"><i></i></div>`;
    this.cap = this.el.querySelector('.knob2-cap');
    host.appendChild(this.el);
    let lastY = 0;
    this.el.addEventListener('pointerdown', (e) => { this.el.setPointerCapture(e.pointerId); lastY = e.clientY; this.el.classList.add('grab'); });
    this.el.addEventListener('pointermove', (e) => {
      if (!this.el.hasPointerCapture(e.pointerId)) return;
      const dy = lastY - e.clientY; lastY = e.clientY;
      this.nudge(dy / 220);
    });
    const end = () => { this.el.classList.remove('grab'); this.push = 0; this.render(); };
    this.el.addEventListener('pointerup', end);
    this.el.addEventListener('pointercancel', end);
    this.el.addEventListener('wheel', (e) => { e.preventDefault(); this.nudge(-Math.sign(e.deltaY) * 0.03); setTimeout(() => { this.push = 0; this.render(); }, 250); }, { passive: false });
    this.render();
  }

  nudge(dv) {
    const NEED = 0.14; // recorrido extra para entrar/salir del enganche
    if (this.detent) {
      this.push = Math.min(0, this.push + dv);
      if (this.push < -NEED) { this.detent = false; this.push = 0; this.v = this.limit; this.onDetent?.(false); this.emit(); }
    } else {
      const nv = this.v + dv;
      if (this.hasDetent && nv > this.limit) {
        this.v = this.limit;
        this.push = Math.max(0, this.push + (nv - this.limit));
        if (this.push > NEED) { this.detent = true; this.push = 0; this.onDetent?.(true); this.emit(); }
      } else {
        this.push = 0;
        const before = this.v;
        this.v = clamp(nv, 0, this.limit);
        if (this.v !== before) this.emit();
      }
    }
    this.render();
  }

  set(v, detent = false) { this.v = clamp(v, 0, this.limit); this.detent = this.hasDetent && detent; this.render(); }
  emit() { this.onChange?.(this.v, this.detent); }

  angle() {
    if (this.detent) return 135 + (this.push / 0.14) * 12; // al tirar se mueve un poco antes de soltarse
    const span = this.hasDetent ? 243 : 270;
    return -135 + (this.v / this.limit) * span + (this.push / 0.14) * 14; // resistencia antes del enganche
  }

  render() {
    this.cap.style.transform = `rotate(${this.angle().toFixed(1)}deg)`;
    this.el.classList.toggle('locked', this.detent);
  }
}

// Palanca vertical (fader). value en [min, max]; doble clic vuelve al valor por defecto.
export class Fader {
  constructor(host, { min = 0, max = 1, value = 0.5, step = 0, def = value, onChange, cls = '' } = {}) {
    Object.assign(this, { min, max, v: value, step, def, onChange });
    this.el = document.createElement('div');
    this.el.className = 'fader ' + cls;
    this.el.innerHTML = '<div class="fader-slot"></div><div class="fader-cap"></div>';
    this.cap = this.el.querySelector('.fader-cap');
    host.appendChild(this.el);
    const fromY = (y) => {
      const r = this.el.getBoundingClientRect();
      const capH = this.cap.offsetHeight;
      const t = 1 - clamp((y - r.top - capH / 2) / (r.height - capH), 0, 1);
      this.setValue(this.min + t * (this.max - this.min), true);
    };
    this.el.addEventListener('pointerdown', (e) => { this.el.setPointerCapture(e.pointerId); fromY(e.clientY); });
    this.el.addEventListener('pointermove', (e) => { if (this.el.hasPointerCapture(e.pointerId)) fromY(e.clientY); });
    this.el.addEventListener('dblclick', () => this.setValue(this.def, true));
    this.el.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.setValue(this.v - Math.sign(e.deltaY) * (this.step || (this.max - this.min) / 40), true);
    }, { passive: false });
    this.render();
  }

  setValue(v, user = false) {
    v = clamp(v, this.min, this.max);
    if (this.step) v = Math.round(v / this.step) * this.step;
    if (v === this.v && user) return;
    this.v = v;
    this.render();
    if (user) this.onChange?.(v);
  }

  render() {
    const t = (this.v - this.min) / (this.max - this.min);
    this.cap.style.bottom = `calc((100% - var(--cap-h)) * ${t.toFixed(4)})`;
  }
}
