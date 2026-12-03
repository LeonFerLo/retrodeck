// Prueba rápida del hub sin Electron: Range sobre un archivo y relay WS app <-> ext.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createHub } from '../server.js';

const port = 47911;
const hub = createHub({ port, log: () => {} });
await hub.listen();

const file = path.join(os.tmpdir(), 'retrodeck-test.bin');
fs.writeFileSync(file, Buffer.from([...Array(1000).keys()].map((i) => i % 256)));
const url = hub.mediaUrl(hub.register(file));

let r = await fetch(url, { headers: { Range: 'bytes=10-19' } });
assert.equal(r.status, 206);
assert.equal(r.headers.get('content-range'), 'bytes 10-19/1000');
assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], [10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
r = await fetch(url, { headers: { Range: 'bytes=-5' } });
assert.equal(r.status, 206);
assert.equal((await r.arrayBuffer()).byteLength, 5);
r = await fetch(url);
assert.equal(r.status, 200);
assert.equal(r.headers.get('access-control-allow-origin'), '*');
r = await fetch(url.replace(hub.token, 'f'.repeat(32)));
assert.equal(r.status, 404, 'token incorrecto debe dar 404');
console.log('✔ media + Range');

const open = (u, opts) => new Promise((res, rej) => { const w = new WebSocket(u, opts); w.once('open', () => res(w)); w.once('error', rej); w.once('unexpected-response', (_q, s) => rej(new Error('HTTP ' + s.statusCode))); });
await assert.rejects(open(`ws://127.0.0.1:${port}/ws?role=app&token=nope`), 'app sin token debe rechazarse');
await assert.rejects(open(`ws://127.0.0.1:${port}/ws?role=ext`, { origin: 'https://evil.com' }), 'origen web debe rechazarse');
const app = await open(`ws://127.0.0.1:${port}/ws?role=app&token=${hub.token}`);
const ext = await open(`ws://127.0.0.1:${port}/ws?role=ext`, { origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop' });
const next = (w, type) => new Promise((res) => { const h = (d) => { const m = JSON.parse(d); if (m.type === type) { w.off('message', h); res(m); } }; w.on('message', h); });
const p1 = next(app, 'meta');
ext.send(JSON.stringify({ type: 'meta', meta: { title: 'Prueba', artist: 'Soda' } }));
assert.equal((await p1).meta.artist, 'Soda');
const p2 = next(ext, 'control');
app.send(JSON.stringify({ type: 'control', action: 'pause' }));
assert.equal((await p2).action, 'pause');
console.log('✔ relay WebSocket y control de acceso');

app.close(); ext.close();
await hub.close();
fs.unlinkSync(file);
console.log('Todo OK');
