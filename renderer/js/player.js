// Cerebro del reproductor: cola, fuente activa (local / YouTube), elección de formato
// y la lógica de cambio de medio (mismo artista → bobinado; otro artista → eject + nuevo).
import { hashStr } from './deck.js';

const STOPWORDS = /\b(the|los|las|el|la|les)\b/g;
export function normArtist(s) {
  const n = (s || '')
    .replace(/\s*-\s*topic$/i, '').replace(/vevo$/i, '').replace(/\s*\(official\)$/i, '')
    .toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(STOPWORDS, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
  // Nombres sin letras latinas (japonés, cirílico…): comparamos el texto tal cual.
  return n || (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
}
export const sameArtist = (a, b) => { const x = normArtist(a); return !!x && x === normArtist(b); };
const cleanYTArtist = (s) => (s || '').replace(/\s*-\s*topic$/i, '').replace(/VEVO$/, '').trim();

export class Player extends EventTarget {
  constructor({ audio, deck, yt, sfx, pool }) {
    super();
    Object.assign(this, { audio, deck, yt, sfx });
    this.queue = [];
    this.index = -1;
    this.source = 'local';
    this.formatMode = 'mixed';
    this.status = 'stopped'; // playing | paused | stopped | busy
    this.op = 0;
    this.flashMsg = ''; this.flashUntil = 0;

    this.el = document.createElement('video');
    this.el.crossOrigin = 'anonymous';
    this.el.preload = 'auto';
    this.el.playsInline = true;
    pool.appendChild(this.el);
    audio.attachElement(this.el);
    this.el.addEventListener('ended', () => this.next(true));
    this.el.addEventListener('error', () => {
      if (!this.el.getAttribute('src')) return;
      this.flash('ERROR DE LECTURA');
      setTimeout(() => this.next(true), 1200);
    });

    this.ytEl = document.createElement('video');
    this.ytEl.muted = true; // el audio va por WebAudio
    this.ytEl.playsInline = true;
    pool.appendChild(this.ytEl);
    this.ytMeta = null;
    this.ytStream = null;
    this.ytTrack = null;
    this.ytHold = null;
    this.ytSwitching = false;
    this.ytClock = { t: 0, at: 0, rate: 0 };
    this.ytPlaylist = null;
    this.ytCrop = true; // recortar sólo el video dentro de la pestaña capturada
    this.autoSkip = false;
  }

  emit(type) { this.dispatchEvent(new Event(type)); }
  flash(msg) { this.flashMsg = msg; this.flashUntil = performance.now() + 2200; }
  get current() { return this.source === 'yt' ? this.ytTrack : this.queue[this.index] || null; }
  get videoEl() { return this.source === 'yt' ? this.ytEl : this.el; }

  setStatus(s) {
    this.status = s;
    if (!this.cue) this.deck.setMotion(s === 'playing' ? 'play' : 'stop');
    this.emit('status');
  }

  pickFormat(track) {
    if (this.formatMode !== 'mixed') return this.formatMode;
    // "Aleatorio" pero estable por artista: el mismo artista siempre cae en el mismo medio.
    const h = hashStr(normArtist(track.artist) || track.title || 'x');
    return track.kind === 'video' ? (h & 1 ? 'vhs' : 'dvd') : (h & 1 ? 'cassette' : 'cd');
  }

  // ---------- Cola ----------
  addTracks(tracks) {
    if (!tracks?.length) return;
    const start = this.queue.length;
    this.queue.push(...tracks);
    this.emit('queue');
    if (this.index < 0 && this.source === 'local' && this.status === 'stopped') this.playIndex(start);
  }

  restore(tracks, index) {
    this.queue = tracks;
    this.index = Math.min(index ?? -1, tracks.length - 1);
    this.emit('queue');
  }

  removeAt(i) {
    if (i < 0 || i >= this.queue.length) return;
    const wasCurrent = i === this.index && this.source === 'local';
    this.queue.splice(i, 1);
    if (i < this.index) this.index--;
    if (wasCurrent) {
      this.el.pause();
      this.el.removeAttribute('src'); this.el.load();
      this.setStatus('stopped');
      if (this.index >= this.queue.length) this.index = this.queue.length - 1;
    }
    this.emit('queue');
  }

  clear() {
    if (this.source === 'local') this.eject();
    this.queue = [];
    this.index = -1;
    this.emit('queue');
  }

  shuffle() {
    const head = this.queue.slice(0, this.index + 1), tail = this.queue.slice(this.index + 1);
    for (let i = tail.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [tail[i], tail[j]] = [tail[j], tail[i]]; }
    this.queue = head.concat(tail);
    this.emit('queue');
  }

  // ---------- Cambio de medio ----------
  async loadMedium(track, dir = 1) {
    const token = ++this.op;
    this.stopCue();
    this.setStatus('busy');
    const fmt = this.pickFormat(track);
    const L = this.deck.loaded;
    if (L && L.format === fmt && sameArtist(L.artist, track.artist)) {
      await this.deck.wind(dir); // mismo artista: bobinado rápido sin sacar el medio
    } else {
      if (L) await this.deck.eject();
      if (token !== this.op) return false;
      await this.deck.insert({ ...track, format: fmt });
    }
    return token === this.op;
  }

  async playIndex(i, dir = 1) {
    if (i < 0 || i >= this.queue.length) return;
    if (this.source === 'yt') this.leaveYT(true);
    this.el.pause();
    this.index = i;
    this.emit('queue');
    const track = this.queue[i];
    if (!(await this.loadMedium(track, dir))) return;
    await this.startLocal(track, 0);
  }

  async startLocal(track, from = 0) {
    const el = this.el;
    if (el.dataset.id !== track.id) {
      el.src = track.url;
      el.dataset.id = track.id;
    }
    try {
      if (from != null) el.currentTime = from;
      await el.play();
      this.setStatus('playing');
    } catch (e) {
      if (e.name !== 'AbortError') {
        console.warn(e);
        this.flash('NO SE PUEDE REPRODUCIR');
        this.setStatus('stopped');
      }
    }
  }

  async setFormatMode(mode) {
    this.formatMode = mode;
    const tr = this.current;
    if (!tr || !this.deck.loaded || this.pickFormat(tr) === this.deck.format) return;
    // Cambio en caliente: saco el medio y meto el nuevo formato, retomando donde estaba.
    const wasPlaying = this.status === 'playing';
    const t = this.el.currentTime;
    if (this.source === 'local') this.el.pause();
    if (!(await this.loadMedium(tr, 1))) return;
    if (this.source === 'local') {
      if (wasPlaying) await this.startLocal(tr, t);
      else this.setStatus('stopped');
    } else this.setStatus(this.ytMeta?.state === 'playing' ? 'playing' : 'paused');
  }

  // ---------- Transporte ----------
  async play() {
    if (this.source === 'yt') return this.yt.control('play');
    if (this.status === 'busy') return;
    if (this.status === 'paused' || (this.status === 'stopped' && this.deck.loaded && this.el.dataset.id === this.current?.id)) {
      await this.el.play().catch(() => {});
      this.setStatus('playing');
      return;
    }
    if (this.index < 0 && this.queue.length) return this.playIndex(0);
    if (this.current) return this.playIndex(this.index);
  }

  pause() {
    if (this.source === 'yt') return this.yt.control(this.status === 'paused' ? 'play' : 'pause');
    if (this.status === 'playing') { this.el.pause(); this.setStatus('paused'); }
    else if (this.status === 'paused') this.play();
  }

  togglePlay() { return this.status === 'playing' ? this.pause() : this.play(); }

  stop() {
    if (this.source === 'yt') return this.yt.control('pause');
    if (this.status === 'busy') return;
    this.el.pause();
    this.setStatus('stopped');
  }

  next(auto = false) {
    if (this.source === 'yt') return this.yt.control('next');
    if (this.index + 1 < this.queue.length) return this.playIndex(this.index + 1, 1);
    if (auto) { this.setStatus('stopped'); this.flash('FIN DE LA COLA'); }
  }

  prev() {
    if (this.source === 'yt') return this.yt.control('prev');
    if (this.el.currentTime > 3 || this.index <= 0) {
      this.el.currentTime = 0;
      if (this.deck.loaded) this.deck.wind(-1).then(() => this.deck.setMotion(this.status === 'playing' ? 'play' : 'stop'));
      return;
    }
    return this.playIndex(this.index - 1, -1);
  }

  async eject() {
    this.op++;
    this.stopCue();
    if (this.source === 'yt') this.leaveYT(true);
    this.el.pause();
    this.el.removeAttribute('src'); this.el.load(); delete this.el.dataset.id;
    this.setStatus('stopped');
    await this.deck.eject();
  }

  // Mantener FF/REW: búsqueda con el motor sonando.
  cueStart(dir) {
    if (!this.current || this.status === 'busy') return;
    this.stopCue();
    this.cue = { dir, motor: this.sfx.wind(null, dir) };
    this.deck.setMotion(this.deck.isTape ? (dir > 0 ? 'ff' : 'rew') : 'search');
    if (this.source === 'yt') {
      this.cue.timer = setInterval(() => this.yt.control('seek', dir * 5), 300);
    } else {
      this.el.muted = true;
      this.cue.timer = setInterval(() => {
        const d = this.el.duration || 0;
        this.el.currentTime = Math.min(Math.max(0, this.el.currentTime + dir * 1.5), Math.max(0, d - 0.5));
      }, 120);
    }
  }

  stopCue() {
    if (!this.cue) return;
    clearInterval(this.cue.timer);
    this.cue.motor.stop();
    this.cue = null;
    this.el.muted = false;
    this.deck.setMotion(this.status === 'playing' ? 'play' : 'stop');
    this.sfx.click(0.5);
  }

  // ---------- YouTube ----------
  attachYTStream(stream) {
    this.ytStream = stream;
    this.ytEl.srcObject = stream;
    this.ytEl.play().catch(() => {});
    this.audio.attachStream(stream);
    if (this.ytMeta) this.onYTMeta(this.ytMeta);
  }

  onYTPlaylist(d) {
    if (!d.captured) return;
    this.ytPlaylist = d.playlist;
    this.emit('yt-info');
  }

  skipAd() {
    if (this.source === 'yt' && this.ytMeta?.ad) this.yt.control('skipAd');
  }

  ytGoto(i) {
    const it = this.ytPlaylist?.items[i];
    if (it) this.yt.control('goto', { index: it.i, videoId: it.videoId });
  }

  detachYTStream() {
    this.ytPlaylist = null;
    this.emit('yt-info');
    this.ytStream = null;
    this.ytEl.srcObject = null;
    this.audio.detachStream();
    if (this.source === 'yt') {
      this.leaveYT(false);
      this.deck.eject();
    }
  }

  onYTMeta(m) {
    this.ytMeta = m;
    this.ytClock = { t: m.currentTime || 0, at: performance.now(), rate: m.state === 'playing' ? 1 : 0 };
    this.emit('yt-info');
    if (!m.captured || !this.ytStream) return;
    if (this.ytHold) {
      // Después de expulsar YouTube no lo volvemos a tomar hasta que el usuario lo reanude o cambie de video.
      if (m.videoId !== this.ytHold.id || (this.ytHold.sawPause && m.state === 'playing')) this.ytHold = null;
      else { if (m.state !== 'playing') this.ytHold.sawPause = true; return; }
    }
    if (this.ytSwitching) return;
    if (this.source !== 'yt') {
      if (m.state === 'playing' && !m.ad) this.enterYT(m);
      return;
    }
    if (m.videoId && !m.ad && this.ytTrack?.id !== 'yt:' + m.videoId) { this.enterYT(m); return; }
    if (this.ytTrack && !m.ad) {
      // YouTube a veces actualiza el canal un segundo después de cambiar de video:
      // si el artista corregido no coincide con el medio cargado, se cambia el medio.
      const art = cleanYTArtist(m.artist);
      if (art && !sameArtist(art, this.ytTrack.artist)) { this.enterYT(m); return; }
      if (m.title) this.ytTrack.title = m.title;
    }
    if (m.ad && m.skippable && this.autoSkip && performance.now() - (this.lastSkip || 0) > 1500) {
      this.lastSkip = performance.now();
      this.skipAd();
    }
    this.setStatus(m.state === 'playing' ? 'playing' : m.state === 'paused' ? 'paused' : 'stopped');
  }

  async enterYT(m) {
    this.ytSwitching = true;
    try {
      if (this.source === 'local') this.el.pause();
      this.source = 'yt';
      this.audio.setStreamActive(true);
      this.ytTrack = {
        id: 'yt:' + m.videoId, kind: 'video', source: 'yt',
        artist: cleanYTArtist(m.artist) || 'YouTube', title: m.title || 'YouTube', duration: m.duration || 0,
      };
      this.emit('queue');
      if (!(await this.loadMedium(this.ytTrack, 1))) return;
      const st = this.ytMeta?.state;
      this.setStatus(st === 'playing' ? 'playing' : st === 'paused' ? 'paused' : 'stopped');
    } finally {
      this.ytSwitching = false;
    }
    if (this.source === 'yt' && this.ytMeta && 'yt:' + this.ytMeta.videoId !== this.ytTrack?.id) this.onYTMeta(this.ytMeta);
  }

  leaveYT(pauseTab = true) {
    if (this.source !== 'yt') return;
    if (pauseTab) this.yt.control('pause');
    this.ytHold = { id: this.ytMeta?.videoId, sawPause: false };
    this.source = 'local';
    this.audio.setStreamActive(false);
    this.ytTrack = null;
    this.setStatus('stopped');
    this.emit('queue');
  }

  // ---------- Estado para la UI ----------
  info() {
    const tr = this.current;
    let time = 0, duration = 0;
    if (this.source === 'yt' && this.ytMeta) {
      const c = this.ytClock;
      time = c.t + (c.rate ? (performance.now() - c.at) / 1000 : 0);
      duration = this.ytMeta.duration || 0;
    } else if (tr) {
      time = this.el.currentTime || 0;
      duration = isFinite(this.el.duration) ? this.el.duration : tr.duration || 0;
    }
    let label;
    if (performance.now() < this.flashUntil) label = this.flashMsg;
    else if (this.source === 'yt' && this.ytMeta?.ad) label = 'PUBLICIDAD';
    else label = tr ? `${tr.artist} — ${tr.title}` : 'INSERTE UN MEDIO';
    const crop = this.source === 'yt' && this.ytCrop ? this.ytMeta?.rect || null : null;
    // Un CD o un casete no tienen imagen: el CRT muestra la tapa aunque el archivo sea un video.
    const audioOnly = this.deck.format === 'cd' || this.deck.format === 'cassette';
    return { track: tr, status: this.status, time, duration, source: this.source, label, el: audioOnly ? null : this.videoEl, format: this.deck.format, crop };
  }
}
