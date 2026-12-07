// Proceso principal de Electron: ventana, protocolo app://, hub local e IPC de archivos.
import { app, BrowserWindow, ipcMain, dialog, protocol, net, screen, shell } from 'electron';
import fsSync from 'node:fs';
import path from 'node:path';
import fs from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseFile } from 'music-metadata';
import { createHub } from './server.js';
import updaterPkg from 'electron-updater';

const { autoUpdater } = updaterPkg;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RENDERER = path.join(__dirname, 'renderer');
const AUDIO_EXT = new Set(['.mp3', '.flac', '.ogg', '.oga', '.opus', '.wav', '.m4a', '.aac']);
const VIDEO_EXT = new Set(['.mp4', '.m4v', '.mkv', '.webm', '.mov']);
const MAX_SCAN = 5000;

// Audio/WebRTC sin gesto previo y candidatos ICE con IP real (sin mDNS) para el enlace local.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

let hub;
let win;

// Una sola instancia: la segunda chocaría con el puerto 47800. Si se abre otra vez, traemos la ventana al frente.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
}

app.whenReady().then(async () => {
  protocol.handle('app', (req) => {
    const { pathname } = new URL(req.url);
    const file = path.normalize(path.join(RENDERER, decodeURIComponent(pathname)));
    if (!file.startsWith(RENDERER)) return new Response('forbidden', { status: 403 });
    return net.fetch(pathToFileURL(file).toString());
  });

  hub = createHub();
  try {
    await hub.listen();
  } catch (err) {
    dialog.showErrorBox('RetroDeck', `No pude abrir el puerto ${hub.port} (¿otra instancia abierta?).\n\n${err.message}`);
    app.quit();
    return;
  }
  createWindow();
  setupUpdater();
});

// ---------- Actualizaciones desde GitHub Releases ----------
// Descarga sola en segundo plano y avisa; se instala al cerrar o al apretar "Reiniciar".
function setupUpdater() {
  if (!app.isPackaged) return; // en desarrollo no hay releases contra qué comparar
  const send = (st) => win?.webContents.send('update:status', st);
  // macOS sólo acepta instalar actualizaciones de apps firmadas con un Developer ID de Apple.
  // Sin firma, en Mac se avisa y se abre la página del release para bajar el .dmg a mano.
  const manual = process.platform === 'darwin';
  if (manual) {
    autoUpdater.autoDownload = false;
    autoUpdater.on('update-available', (i) => send({ state: 'manual', version: i.version }));
    autoUpdater.on('error', () => {});
    const check = () => autoUpdater.checkForUpdates().catch(() => {});
    setTimeout(check, 8000);
    setInterval(check, 4 * 60 * 60 * 1000);
    return;
  }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => send({ state: 'checking' }));
  autoUpdater.on('update-available', (i) => send({ state: 'available', version: i.version }));
  autoUpdater.on('update-not-available', () => send({ state: 'none' }));
  autoUpdater.on('download-progress', (p) => send({ state: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (i) => send({ state: 'ready', version: i.version }));
  autoUpdater.on('error', (e) => send({ state: 'error', message: String(e?.message || e).slice(0, 200) }));
  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 8000);
  setInterval(check, 4 * 60 * 60 * 1000);
}

app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => hub?.close());

// ---------- Estado de la ventana (monitor, tamaño, pantalla completa) ----------
const stateFile = () => path.join(app.getPath('userData'), 'window.json');
function loadWinState() {
  try {
    const s = JSON.parse(fsSync.readFileSync(stateFile(), 'utf8'));
    const b = s.bounds;
    // Sólo lo usamos si el rectángulo guardado cae en algún monitor conectado hoy.
    const ok = b && screen.getAllDisplays().some((d) => {
      const a = d.workArea;
      return b.x < a.x + a.width && b.x + b.width > a.x && b.y < a.y + a.height && b.y + b.height > a.y;
    });
    return ok ? s : null;
  } catch { return null; }
}
function saveWinState() {
  if (!win || win.isDestroyed()) return;
  try {
    const bounds = win.isFullScreen() || win.isMaximized() ? win.getNormalBounds() : win.getBounds();
    fsSync.writeFileSync(stateFile(), JSON.stringify({ bounds, fullscreen: win.isFullScreen(), maximized: win.isMaximized() }));
  } catch {}
}

function createWindow() {
  const st = loadWinState();
  win = new BrowserWindow({
    width: st?.bounds.width || 1380,
    height: st?.bounds.height || 940,
    ...(st ? { x: st.bounds.x, y: st.bounds.y } : {}),
    minWidth: 640,
    minHeight: 480,
    backgroundColor: '#140b05',
    title: 'RetroDeck',
    autoHideMenuBar: true,
    icon: path.join(RENDERER, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  if (st?.maximized) win.maximize();
  if (st?.fullscreen) win.setFullScreen(true);
  win.on('close', saveWinState);
  win.loadURL('app://ui/index.html');
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

// ---------- IPC ----------
// Carpeta de la extensión: dentro de resources/ en la app instalada, o la del proyecto en desarrollo.
const extensionDir = () => (app.isPackaged ? path.join(process.resourcesPath, 'extension') : path.join(__dirname, 'extension'));
ipcMain.handle('ext:openFolder', async () => {
  const dir = extensionDir();
  const err = await shell.openPath(dir);
  return { dir, ok: !err };
});

ipcMain.handle('win:fullscreen', () => { win.setFullScreen(!win.isFullScreen()); return !win.isFullScreen(); });
ipcMain.handle('win:isFullscreen', () => win.isFullScreen());
ipcMain.handle('win:setFullscreen', (_e, on) => { win.setFullScreen(!!on); return !!on; });

// Mueve la ventana al siguiente monitor y la deja en pantalla completa ahí.
ipcMain.handle('win:nextDisplay', async () => {
  const displays = screen.getAllDisplays();
  if (displays.length < 2) return { moved: false, count: displays.length };
  const cur = screen.getDisplayMatching(win.getBounds());
  const next = displays[(displays.findIndex((d) => d.id === cur.id) + 1) % displays.length];
  const wasFull = win.isFullScreen();
  if (wasFull) {
    win.setFullScreen(false);
    await new Promise((r) => setTimeout(r, 400)); // esperar la animación de salida
  }
  if (win.isMaximized()) win.unmaximize();
  const a = next.workArea;
  const w = Math.min(a.width, 1380), h = Math.min(a.height, 940);
  win.setBounds({ x: a.x + Math.round((a.width - w) / 2), y: a.y + Math.round((a.height - h) / 2), width: w, height: h });
  win.setFullScreen(true);
  return { moved: true, count: displays.length, size: `${next.size.width}x${next.size.height}` };
});
ipcMain.handle('hub:info', () => ({ port: hub.port, token: hub.token }));
ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('update:install', () => autoUpdater.quitAndInstall());
ipcMain.handle('update:openRelease', (_e, version) => {
  let repo = 'https://github.com/LeonFerLo/retrodeck';
  try { repo = JSON.parse(fsSync.readFileSync(path.join(__dirname, 'package.json'), 'utf8')).repository || repo; } catch {}
  const v = String(version || '').replace(/[^\w.-]/g, '');
  shell.openExternal(`${repo}/releases/${v ? 'tag/v' + v : 'latest'}`);
});

ipcMain.handle('files:pick', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Agregar archivos',
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Audio y video', extensions: [...AUDIO_EXT, ...VIDEO_EXT].map((e) => e.slice(1)) },
      { name: 'Todos', extensions: ['*'] },
    ],
  });
  return r.canceled ? [] : resolvePaths(r.filePaths);
});

ipcMain.handle('files:pickFolder', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Agregar carpeta', properties: ['openDirectory'] });
  return r.canceled ? [] : resolvePaths(r.filePaths);
});

ipcMain.handle('files:resolve', async (_e, paths) => {
  if (!Array.isArray(paths)) return [];
  return resolvePaths(paths.filter((p) => typeof p === 'string' && p.length < 4096));
});

// ---------- Archivos y metadatos ----------
async function resolvePaths(paths) {
  const found = [];
  for (const p of paths) {
    if (found.length >= MAX_SCAN) break;
    await collect(p, found, 0);
  }
  const tracks = [];
  for (let i = 0; i < found.length; i += 8) {
    const chunk = await Promise.all(found.slice(i, i + 8).map(toTrack));
    tracks.push(...chunk.filter(Boolean));
  }
  return tracks;
}

async function collect(p, out, depth) {
  let st;
  try { st = await fs.stat(p); } catch { return; }
  if (st.isDirectory()) {
    if (depth > 8) return;
    let entries;
    try { entries = await fs.readdir(p); } catch { return; }
    entries.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
    for (const e of entries) {
      if (out.length >= MAX_SCAN) return;
      if (e.startsWith('.')) continue;
      await collect(path.join(p, e), out, depth + 1);
    }
  } else if (st.isFile()) {
    const ext = path.extname(p).toLowerCase();
    if (AUDIO_EXT.has(ext) || VIDEO_EXT.has(ext)) out.push(p);
  }
}

async function toTrack(file) {
  const ext = path.extname(file).toLowerCase();
  let kind = VIDEO_EXT.has(ext) ? 'video' : 'audio';
  const base = path.basename(file, ext);
  const guess = /^(?:\d+[\s.\-_]+)?(.+?)\s+[-–]\s+(.+)$/.exec(base);
  let artist = guess ? guess[1].trim() : '';
  let title = guess ? guess[2].trim() : base.replace(/^\d+[\s.\-_]+/, '');
  let album = '';
  let duration = 0;
  let cover = null;
  try {
    const meta = await parseFile(file, { duration: true, skipPostHeaders: true });
    const c = meta.common;
    artist = c.artist || c.albumartist || artist;
    title = c.title || title;
    album = c.album || '';
    duration = meta.format.duration || 0;
    if (kind === 'video' && meta.format.hasVideo === false) kind = 'audio';
    const pic = c.picture?.[0];
    if (pic && pic.data?.length < 1.5 * 1024 * 1024) {
      cover = `data:${pic.format || 'image/jpeg'};base64,${Buffer.from(pic.data).toString('base64')}`;
    }
  } catch {
    // Sin metadatos legibles: nos quedamos con lo deducido del nombre.
  }
  const id = hub.register(file);
  return {
    id,
    path: file,
    url: hub.mediaUrl(id),
    kind,
    artist: artist || 'Artista desconocido',
    title: title || base,
    album,
    duration,
    cover,
  };
}
