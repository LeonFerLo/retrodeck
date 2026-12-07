// Arranque y cableado de la interfaz.
import { AudioEngine } from './audio.js';
import { Sfx } from './sfx.js';
import { CRT, fmt } from './crt.js';
import { Scope } from './scope.js';
import { VUMeters } from './vu.js';
import { Deck } from './deck.js';
import { Player } from './player.js';
import { QueueView } from './queue-view.js';
import { YouTubeBridge } from './yt.js';
import { VCRDisplay } from './vcr.js';
import { Knob, Fader } from './controls.js';
import { EQ_FREQS } from './audiofx.js';
import { hashStr } from './deck.js';
import { normArtist } from './player.js';

const $ = (s) => document.querySelector(s);
const store = {
  get() { try { return JSON.parse(localStorage.getItem('retrodeck') || '{}'); } catch { return {}; } },
  set(v) { try { localStorage.setItem('retrodeck', JSON.stringify({ ...store.get(), ...v })); } catch {} },
};

const hubInfo = await window.retro.hubInfo();
const audio = new AudioEngine();
const sfx = new Sfx(audio.ctx);
window.addEventListener('pointerdown', () => { if (audio.ctx.state !== 'running') audio.ctx.resume(); }, { capture: true });

const deck = new Deck({ slot: $('#slot'), counter: $('#counter'), sfx });
const crt = new CRT($('#crt'), $('#crtOsd'), sfx);
const scope = new Scope($('#scopeGrid'), $('#scopeTrace'), audio);
const saved = store.get();
const vuStyle0 = saved.vuStyle || 'linear';
$('#vuBox').classList.toggle('arc', vuStyle0 === 'arc');
const vu = new VUMeters([$('#vuL'), $('#vuR')], [$('#peakL'), $('#peakR')], audio, vuStyle0);
const yt = new YouTubeBridge(hubInfo);
const player = new Player({ audio, deck, yt, sfx, pool: $('#mediaPool') });

new QueueView({
  list: $('#queue'), empty: $('#paperEmpty'), ytLine: $('#ytLine'), ytList: $('#ytQueue'), localHead: $('#localHead'), tools: $('#paperTools'), player, sfx,
  onPick: async (kind) => player.addTracks(kind === 'folder' ? await window.retro.pickFolder() : await window.retro.pickFiles()),
});

// ---------- YouTube ----------
const linkLed = document.querySelector('[data-led=link]');
yt.addEventListener('link', (e) => linkLed.classList.toggle('on', e.detail.ext > 0));
yt.addEventListener('meta', (e) => player.onYTMeta(e.detail));
yt.addEventListener('playlist', (e) => player.onYTPlaylist(e.detail));
yt.addEventListener('stream', (e) => player.attachYTStream(e.detail));
yt.addEventListener('stream-end', () => player.detachYTStream());

// ---------- Botonera ----------
const keys = Object.fromEntries([...document.querySelectorAll('.key')].map((k) => [k.dataset.act, k]));
for (const [act, key] of Object.entries(keys)) {
  let holdT = null, holding = false;
  key.addEventListener('pointerdown', (e) => {
    key.setPointerCapture(e.pointerId);
    key.classList.add('down');
    sfx.key();
    if (act === 'ff' || act === 'rew') {
      holding = false;
      holdT = setTimeout(() => { holding = true; player.cueStart(act === 'ff' ? 1 : -1); }, 380);
    }
  });
  const release = (fire) => {
    if (!key.classList.contains('down')) return;
    key.classList.remove('down');
    clearTimeout(holdT);
    if (holding) { holding = false; player.stopCue(); return; }
    if (fire) runAction(act);
  };
  key.addEventListener('pointerup', () => release(true));
  key.addEventListener('pointercancel', () => release(false));
}

function runAction(act) {
  ({
    play: () => player.play(),
    pause: () => player.pause(),
    stop: () => player.stop(),
    ff: () => player.next(),
    rew: () => player.prev(),
    eject: () => player.eject(),
  })[act]?.();
}

window.addEventListener('keydown', (e) => {
  if (e.repeat || e.target.closest('input,textarea')) return;
  const map = { ' ': 'toggle', ArrowRight: 'ff', ArrowLeft: 'rew', e: 'eject', E: 'eject', s: 'stop', S: 'stop' };
  const act = map[e.key];
  if (!act) return;
  e.preventDefault();
  sfx.key();
  if (act === 'toggle') player.togglePlay(); else runAction(act);
});

function syncKeys() {
  keys.play.classList.toggle('latched', player.status === 'playing' || player.status === 'paused');
  keys.pause.classList.toggle('latched', player.status === 'paused');
  document.querySelector('[data-led=play]').classList.toggle('on', player.status === 'playing');
}
player.addEventListener('status', syncKeys);

// ---------- Selector de formato ----------
const fsw = $('#formatSwitch');
function setFormat(f, user) {
  fsw.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.format === f));
  store.set({ formatMode: f });
  if (user) { sfx.click(); player.setFormatMode(f); } else player.formatMode = f;
}
fsw.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) setFormat(b.dataset.format, true); });

// ---------- Control remoto: modos del CRT ----------
const remote = $('#remote'), irLed = $('#irLed');
let lastOnMode = saved.crtLastOn || 'AUTO';
function irBlink() {
  irLed.classList.remove('flash');
  void irLed.offsetWidth;
  irLed.classList.add('flash');
  clearTimeout(irBlink.t);
  irBlink.t = setTimeout(() => irLed.classList.remove('flash'), 140);
}
function setCrtMode(m, user) {
  remote.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === m));
  $('#tvPower').classList.toggle('on', m !== 'OFF');
  if (m !== 'OFF') lastOnMode = m;
  crt.setMode(m);
  store.set({ crtMode: m, crtLastOn: lastOnMode });
}
remote.addEventListener('pointerdown', (e) => { if (e.target.closest('.rbtn')) { sfx.click(0.45); irBlink(); } });
remote.addEventListener('click', (e) => {
  const b = e.target.closest('[data-mode]');
  if (!b) return;
  const m = b.dataset.mode === 'POWER' ? (crt.mode === 'OFF' ? lastOnMode : 'OFF') : b.dataset.mode;
  setCrtMode(m, true);
});

// ---------- Opciones de pantalla y vúmetros ----------
const opts = { aspect: saved.crtAspect || '4:3', fit: saved.crtFit || 'ENTERO', crop: saved.ytCrop ?? true };
const optBtn = (k) => $(`#crtOpts [data-opt=${k}]`);
function applyOpts() {
  document.querySelector('.tv-trini').classList.toggle('wide', opts.aspect === '16:9');
  crt.fill = opts.fit === 'ZOOM' ? 1 : 0;
  player.ytCrop = opts.crop;
  optBtn('aspect').textContent = opts.aspect;
  optBtn('fit').textContent = opts.fit;
  optBtn('crop').textContent = opts.crop ? 'YT: VIDEO' : 'YT: PESTAÑA';
  store.set({ crtAspect: opts.aspect, crtFit: opts.fit, ytCrop: opts.crop });
}
const optOsd = (k) => crt.showOsd(k === 'aspect' ? opts.aspect : k === 'fit' ? opts.fit : opts.crop ? 'YT VIDEO' : 'YT PESTAÑA');
$('#crtOpts').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.opt === 'aspect') opts.aspect = opts.aspect === '4:3' ? '16:9' : '4:3';
  if (b.dataset.opt === 'fit') opts.fit = opts.fit === 'ENTERO' ? 'ZOOM' : 'ENTERO';
  if (b.dataset.opt === 'crop') opts.crop = !opts.crop;
  applyOpts();
  optOsd(b.dataset.opt);
});
applyOpts();

function applyVuStyle(style) {
  $('#vuBox').classList.toggle('arc', style === 'arc');
  $('#vuStyle').textContent = style === 'arc' ? 'AGUJA: CURVA' : 'AGUJA: HORIZ';
  vu.setStyle(style);
  store.set({ vuStyle: style });
}
$('#vuStyle').addEventListener('click', () => { sfx.click(0.7); applyVuStyle(vu.style === 'arc' ? 'linear' : 'arc'); });
applyVuStyle(vuStyle0);

// ---------- Distribución según el monitor ----------
// Cada distribución tiene un tamaño de diseño; el zoom de la ventana se ajusta para que
// entre justa en cualquier resolución (800×600, 1024×768, 1600×1200, 1920×1080…)
// y los canvas siguen nítidos porque el zoom sube el devicePixelRatio.
const DESIGN = { wide: [1380, 900], std: [1180, 900] };
const LAYOUTS = ['AUTO', '16:9', '4:3'];
let layoutMode = LAYOUTS.includes(saved.layoutMode) ? saved.layoutMode : 'AUTO';
const plateBtn = (k) => $(`#shelfPlate [data-win=${k}]`);
function applyLayout() {
  const z = window.retro.getZoom();
  const W = innerWidth * z, H = innerHeight * z; // tamaño real sin zoom
  const kind = layoutMode === 'AUTO' ? (W / H < 1.45 ? 'std' : 'wide') : layoutMode === '4:3' ? 'std' : 'wide';
  document.body.classList.toggle('layout-43', kind === 'std');
  const [dw, dh] = DESIGN[kind];
  const nz = Math.round(Math.min(2.5, Math.max(0.5, Math.min(W / dw, H / dh))) * 100) / 100;
  if (Math.abs(nz - z) > 0.01) window.retro.setZoom(nz);
  plateBtn('layout').textContent = `PANTALLA: ${layoutMode}${layoutMode === 'AUTO' ? (kind === 'std' ? ' (4:3)' : ' (16:9)') : ''}`;
}
let layoutT = null;
window.addEventListener('resize', () => { clearTimeout(layoutT); layoutT = setTimeout(applyLayout, 80); });
$('#shelfPlate').addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  sfx.click(0.6);
  if (b.dataset.win === 'layout') {
    layoutMode = LAYOUTS[(LAYOUTS.indexOf(layoutMode) + 1) % LAYOUTS.length];
    store.set({ layoutMode });
    applyLayout();
  } else if (b.dataset.win === 'full') {
    window.retro.toggleFullscreen();
  } else if (b.dataset.win === 'update') {
    if (b.dataset.manual) window.retro.openRelease(b.dataset.manual);
    else window.retro.installUpdate();
  } else if (b.dataset.win === 'ext') {
    await window.retro.openExtensionFolder();
    player.flash('CARGALA EN CHROME://EXTENSIONS');
  } else if (b.dataset.win === 'display') {
    const r = await window.retro.nextDisplay();
    if (!r.moved) player.flash('HAY UN SOLO MONITOR');
  }
});
window.addEventListener('keydown', (e) => { if (e.key === 'F11') { e.preventDefault(); window.retro.toggleFullscreen(); } });
applyLayout();

// ---------- Publicidad de YouTube ----------
const adCtl = $('#adCtl'), adSkip = $('#adSkip'), adAuto = $('#adAuto');
player.autoSkip = !!saved.autoSkip;
adAuto.classList.toggle('on', player.autoSkip);
adSkip.addEventListener('click', () => { sfx.key(); player.skipAd(); });
adAuto.addEventListener('click', () => {
  sfx.click(0.6);
  player.autoSkip = !player.autoSkip;
  adAuto.classList.toggle('on', player.autoSkip);
  store.set({ autoSkip: player.autoSkip });
});
window.addEventListener('keydown', (e) => { if ((e.key === 'a' || e.key === 'A') && !e.repeat) player.skipAd(); });
function syncAd() {
  const m = player.ytMeta;
  const ad = player.source === 'yt' && !!m?.ad;
  adCtl.hidden = !ad;
  adSkip.disabled = !m?.skippable;
  adSkip.textContent = m?.skippable ? 'SALTAR ▶▶|' : 'ESPERE…';
}
player.addEventListener('yt-info', syncAd);
player.addEventListener('status', syncAd);

// ---------- Filtro CRT global y TV a pantalla completa ----------
function setCrtFilter(on) {
  crt.tube = on ? 1 : 0;
  $('#tubeBtn').classList.toggle('active', on);
  store.set({ crtTube: on });
}
setCrtFilter(!!saved.crtTube);
remote.addEventListener('click', (e) => {
  if (!e.target.closest('[data-tube]')) return;
  setCrtFilter(!crt.tube);
  crt.showOsd(crt.tube ? 'CRT ON' : 'CRT OFF');
});

let tvFull = false, wasFullscreen = false, hintT = null;
async function setTvFull(on) {
  if (on === tvFull) return;
  tvFull = on;
  document.body.classList.toggle('tv-full', on);
  const hint = $('#tvfullHint');
  clearTimeout(hintT);
  if (on) {
    wasFullscreen = await window.retro.isFullscreen?.();
    if (!wasFullscreen) window.retro.setFullscreen?.(true);
    hint.classList.add('show');
    hintT = setTimeout(() => hint.classList.remove('show'), 2500);
  } else {
    hint.classList.remove('show');
    if (!wasFullscreen) window.retro.setFullscreen?.(false);
  }
}
remote.addEventListener('click', (e) => { if (e.target.closest('[data-tvfull]')) setTvFull(!tvFull); });
$('#crt').addEventListener('dblclick', () => setTvFull(!tvFull));
window.addEventListener('keydown', (e) => {
  if (e.repeat || e.target.closest('input,textarea')) return;
  if (e.key === 'Escape' && tvFull) setTvFull(false);
  else if (e.key === 'f' || e.key === 'F') setTvFull(!tvFull);
  else if (e.key === 'c' || e.key === 'C') { setCrtFilter(!crt.tube); crt.showOsd(crt.tube ? 'CRT ON' : 'CRT OFF'); }
});

// ---------- Perillas del osciloscopio ----------
let rTime = 0, rMode = 0;
$('#knobTime').addEventListener('click', (e) => { sfx.click(0.7); scope.cycleTime(); rTime += 90; e.currentTarget.style.setProperty('--r', rTime + 'deg'); });
$('#knobMode').addEventListener('click', (e) => {
  sfx.click(0.7);
  const m = scope.toggleMode();
  rMode += 180;
  e.currentTarget.style.setProperty('--r', rMode + 'deg');
  $('#scopeModeLabel').textContent = m === 'yt' ? 'Y-T' : 'X-Y';
});

// ---------- Arrastrar y soltar ----------
const hint = $('#dropHint');
let dragDepth = 0;
window.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; hint.classList.add('show'); });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; hint.classList.remove('show'); } });
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  dragDepth = 0;
  hint.classList.remove('show');
  const paths = [...e.dataTransfer.files].map((f) => window.retro.pathFor(f)).filter(Boolean);
  if (paths.length) player.addTracks(await window.retro.resolvePaths(paths));
});

// ---------- Persistencia ----------
player.addEventListener('queue', () => store.set({ paths: player.queue.map((t) => t.path), index: player.index }));
setFormat(saved.formatMode || 'mixed', false);
setCrtMode(saved.crtMode || 'AUTO', false);
syncKeys();
if (saved.paths?.length) {
  window.retro.resolvePaths(saved.paths).then((tracks) => {
    if (tracks.length && !player.queue.length) player.restore(tracks, saved.index ?? -1);
  });
}

// ---------- Actualizaciones ----------
window.retro.appVersion?.().then((v) => { $('#appVer').textContent = 'v' + v; });
window.retro.onUpdate?.((st) => {
  const btn = $('#updateBtn');
  if (st.state === 'manual') {
    btn.hidden = false;
    btn.dataset.manual = st.version;
    btn.textContent = `⬇ DESCARGAR v${st.version}`;
    player.flash(`v${st.version} DISPONIBLE EN GITHUB`);
  } else if (st.state === 'available') player.flash(`ACTUALIZACIÓN v${st.version} DISPONIBLE`);
  else if (st.state === 'downloading' && st.percent % 25 === 0) player.flash(`DESCARGANDO ACTUALIZACIÓN ${st.percent}%`);
  else if (st.state === 'ready') {
    btn.hidden = false;
    btn.textContent = `⟳ REINICIAR (v${st.version})`;
    player.flash(`v${st.version} LISTA · SE INSTALA AL CERRAR`);
  }
});

window.__retrodeck = { player, deck, crt, audio }; // para depurar desde DevTools (Ctrl+Shift+I)

// ---------- Audio: emulación, desgaste, ecualizador y volumen (v1.1) ----------
const A = Object.assign({ emu: 'on', vhs: 'hifi', volStyle: 'knob', vol: 0.8, wearV: 0.25, wearDetent: false, eq: [0, 0, 0, 0, 0] }, saved.audio || {});
const saveA = () => store.set({ audio: A });
audio.setVolume(A.vol);

let volCtl;
function buildVol() {
  const host = $('#volCtl');
  host.replaceChildren();
  const onChange = (v) => { A.vol = v; audio.setVolume(v); saveA(); };
  volCtl = A.volStyle === 'knob' ? new Knob(host, { value: A.vol, size: 46, onChange }) : new Fader(host, { value: A.vol, def: 0.8, onChange });
}
const setVolUI = (v) => (volCtl instanceof Knob ? volCtl.set(v) : volCtl.setValue(v));
buildVol();
window.addEventListener('keydown', (e) => {
  if (e.key !== '+' && e.key !== '=' && e.key !== '-') return;
  A.vol = Math.min(1, Math.max(0, A.vol + (e.key === '-' ? -0.05 : 0.05)));
  audio.setVolume(A.vol); setVolUI(A.vol); saveA();
});

function seg(sel, key, attr) {
  const el = $(sel);
  const sync = () => el.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset[attr] === A[key]));
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    sfx.click(0.6);
    A[key] = b.dataset[attr];
    saveA(); sync();
    if (key === 'volStyle') buildVol();
  });
  sync();
}
seg('#emuSeg', 'emu', 'emu');
seg('#vhsSeg', 'vhs', 'vhs');
seg('#volStyleSeg', 'volStyle', 'vs');

const wearKnob = new Knob($('#wearKnob'), {
  value: A.wearV, detent: true, size: 58,
  onChange: (v, d) => { A.wearV = v; A.wearDetent = d; saveA(); },
  onDetent: (d) => sfx.clack(d ? 0.6 : 0.35),
});
wearKnob.set(A.wearV, A.wearDetent);

const geq = $('#geq');
EQ_FREQS.forEach((f, i) => {
  const band = document.createElement('div');
  band.className = 'geq-band';
  const lab = document.createElement('span');
  lab.textContent = f >= 1000 ? `${f / 1000}kHz` : `${f}Hz`;
  const lines = document.createElement('div');
  lines.className = 'geq-lines';
  band.append(lab, lines);
  geq.appendChild(band);
  const fd = new Fader(lines, { min: -10, max: 10, value: A.eq[i], step: 0.5, def: 0, onChange: (v) => { A.eq[i] = v; audio.fx.setEq(i, v); saveA(); } });
  audio.fx.setEq(i, A.eq[i]);
  band.fader = fd;
});
geq.appendChild(geq.querySelector('.geq-scale').cloneNode(true));
$('#geqFlat').addEventListener('click', () => {
  sfx.click(0.6);
  geq.querySelectorAll('.geq-band').forEach((b, i) => { b.fader.setValue(0); A.eq[i] = 0; audio.fx.setEq(i, 0); });
  saveA();
});

const drawer = $('#audioDrawer'), audioTab = $('#audioTab');
const toggleDrawer = (open = !drawer.classList.contains('open')) => {
  drawer.classList.toggle('open', open);
  audioTab.classList.toggle('open', open);
};
audioTab.addEventListener('click', () => { sfx.slide(); toggleDrawer(); });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') toggleDrawer(false); });

// Desgaste efectivo: perilla continua (casi nueva → gastada) o, enganchada en AZAR, uno fijo por artista.
const artistWear = (a) => 0.1 + ((hashStr(normArtist(a) || 'x') % 1000) / 1000) * 0.85;
const effectiveWear = () => (A.wearDetent ? artistWear(deck.loaded?.artist) : 0.03 + (A.wearV / 0.9) * 0.97);
const FMT_NOTE = {
  cassette: 'Casete tipo I: siseo, wow & flutter, saturación y caída de agudos según el desgaste.',
  vhs: 'VHS: Hi-Fi casi como un CD (zumbido ocasional) o pista lineal mono y opaca.',
  cd: 'CD: PCM 44,1 kHz / 16 bit, sin compresión. No tiene video ni desgaste.',
  dvd: 'DVD-Video: Dolby Digital con compresión de rango dinámico leve.',
};
let fxKey = '';
function syncFx(info) {
  const fmt = deck.format;
  const running = info.status === 'playing';
  const wear = effectiveWear();
  const key = [A.emu, fmt, deck.loaded?.artist, wear.toFixed(3), A.vhs, running].join('|');
  if (key === fxKey) return;
  fxKey = key;
  audio.fx.apply({ enabled: A.emu === 'on', format: fmt, wear, vhsAudio: A.vhs, running });
  const tape = fmt === 'cassette' || fmt === 'vhs';
  $('#wearRead').textContent = A.emu !== 'on' ? 'EMULACIÓN APAGADA'
    : tape ? `${fmt === 'vhs' ? (A.vhs === 'hifi' ? 'VHS HI-FI' : 'VHS LINEAL') : 'CASETE'} · DESGASTE ${Math.round(wear * 100)}%${A.wearDetent ? ' · AZAR' : ''}`
    : fmt === 'cd' ? 'CD · 44,1 kHz / 16 bit' : fmt === 'dvd' ? 'DVD · DOLBY DIGITAL' : 'SIN MEDIO';
  $('#ampNote').textContent = fmt ? FMT_NOTE[fmt] : '';
}

// ---------- Visor de la videocasetera ----------
const vcr = new VCRDisplay($('#vcrDisplay'));
const vcrPower = $('#vcrPower');
function vcrMode(info) {
  if (deck.ejecting === 'vhs') return 'eject';
  if (deck.format !== 'vhs') return 'clock';
  const m = deck.motion;
  if (m === 'ff' || m === 'rew') return m;
  return { playing: 'play', paused: 'still', stopped: 'stop', busy: 'busy' }[info.status] || 'stop';
}

// ---------- Bucle de render ----------
const vfdText = $('#vfdText'), vfdTime = $('#vfdTime');
const windLed = document.querySelector('[data-led=wind]');
let last = performance.now(), lastVfd = '';
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const info = player.info();
  deck.tick(dt);
  deck.setCounter(info.time);
  const m = deck.motion;
  const icon = m === 'ff' ? '▶▶' : m === 'rew' ? '◀◀' : m === 'search' ? 'SRCH' :
    ({ playing: '▶', paused: '❚❚', busy: '··', stopped: '■' })[info.status] || '';
  const text = `${icon} ${info.label}`;
  if (text !== lastVfd) { vfdText.textContent = text; lastVfd = text; }
  vfdTime.textContent = info.track ? fmt(info.time) : '--:--';
  windLed.classList.toggle('on', m === 'ff' || m === 'rew' || m === 'search');
  crt.render(now / 1000, dt, info);
  syncFx(info);
  const vm = vcrMode(info);
  vcr.update({ mode: vm }, now);
  vcrPower.classList.toggle('on', vm !== 'clock');
  scope.draw();
  vu.update(dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
