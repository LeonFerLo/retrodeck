// Hub local: servidor HTTP (archivos de medios con soporte Range) + WebSocket
// que hace de puente entre la app (role=app) y la extensión (role=ext).
// Node puro, sin Electron, así se puede testear por separado.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';

const MIME = {
  '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.oga': 'audio/ogg',
  '.opus': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mkv': 'video/x-matroska',
  '.webm': 'video/webm', '.mov': 'video/quicktime',
};

const EXT_ORIGIN = /^(chrome-extension|extension):\/\/[a-z0-9]+$/i;

export function createHub({ port = 47800, host = '127.0.0.1', log = console.log } = {}) {
  const token = crypto.randomBytes(16).toString('hex');
  const files = new Map(); // id -> ruta absoluta
  const byPath = new Map(); // ruta -> id
  const clients = { app: new Set(), ext: new Set() };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://${host}`);
    const m = /^\/media\/([a-f0-9]+)\/([a-f0-9]+)$/.exec(url.pathname);
    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders());
      return res.end();
    }
    if (!m || m[1] !== token || !files.has(m[2])) {
      res.writeHead(404);
      return res.end();
    }
    serveFile(req, res, files.get(m[2]));
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, `http://${host}`);
    const role = url.searchParams.get('role');
    const origin = req.headers.origin || '';
    const ok = url.pathname === '/ws' && (
      (role === 'app' && url.searchParams.get('token') === token) ||
      (role === 'ext' && EXT_ORIGIN.test(origin))
    );
    if (!ok) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.role = role;
      ws.alive = true;
      clients[role].add(ws);
      log(`[hub] conectado ${role} (${origin || 'app'})`);
      broadcastPresence();
      ws.on('pong', () => { ws.alive = true; });
      ws.on('message', (data) => {
        let msg;
        try { msg = JSON.parse(data.toString()); } catch { return; }
        if (!msg || typeof msg.type !== 'string') return;
        // Relay transparente al otro lado.
        const target = role === 'app' ? clients.ext : clients.app;
        const out = JSON.stringify(msg);
        for (const c of target) if (c.readyState === 1) c.send(out);
      });
      ws.on('close', () => {
        clients[role].delete(ws);
        log(`[hub] desconectado ${role}`);
        broadcastPresence();
      });
      ws.on('error', () => {});
    });
  });

  const heartbeat = setInterval(() => {
    for (const set of Object.values(clients)) {
      for (const ws of set) {
        if (!ws.alive) { ws.terminate(); continue; }
        ws.alive = false;
        try { ws.ping(); } catch {}
      }
    }
  }, 15000);

  function broadcastPresence() {
    const msg = JSON.stringify({ type: 'hub', app: clients.app.size, ext: clients.ext.size });
    for (const set of Object.values(clients)) for (const c of set) if (c.readyState === 1) c.send(msg);
  }

  function register(filePath) {
    const abs = path.resolve(filePath);
    if (byPath.has(abs)) return byPath.get(abs);
    const id = crypto.createHash('sha1').update(abs).digest('hex').slice(0, 20);
    files.set(id, abs);
    byPath.set(abs, id);
    return id;
  }

  const mediaUrl = (id) => `http://${host}:${port}/media/${token}/${id}`;

  function listen() {
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        log(`[hub] escuchando en http://${host}:${port}`);
        resolve();
      });
    });
  }

  function close() {
    clearInterval(heartbeat);
    for (const set of Object.values(clients)) for (const c of set) c.terminate();
    return new Promise((r) => server.close(() => r()));
  }

  return { token, port, host, register, mediaUrl, listen, close };
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Range',
    'Access-Control-Expose-Headers': 'Content-Range, Accept-Ranges, Content-Length',
  };
}

function serveFile(req, res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404);
      return res.end();
    }
    const headers = {
      ...corsHeaders(),
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
    };
    const range = req.headers.range;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (!m || (m[1] === '' && m[2] === '')) {
        res.writeHead(416, { ...headers, 'Content-Range': `bytes */${st.size}` });
        return res.end();
      }
      let start, end;
      if (m[1] === '') { // sufijo: últimos N bytes
        start = Math.max(0, st.size - Number(m[2]));
        end = st.size - 1;
      } else {
        start = Number(m[1]);
        end = m[2] === '' ? st.size - 1 : Math.min(Number(m[2]), st.size - 1);
      }
      if (start >= st.size || start > end) {
        res.writeHead(416, { ...headers, 'Content-Range': `bytes */${st.size}` });
        return res.end();
      }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
    } else {
      res.writeHead(200, { ...headers, 'Content-Length': st.size });
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
    }
  });
}
