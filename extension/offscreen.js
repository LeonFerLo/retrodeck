// Documento offscreen: mantiene el WebSocket con RetroDeck, captura la pestaña
// (audio + video) y la envía por WebRTC. El WS sirve de señalización y canal de metadatos.
const WS_URL = 'ws://127.0.0.1:47800/ws?role=ext';
let ws = null, pc = null, stream = null, tabId = null, lastMeta = null, lastPlaylist = null;

const toBackground = (msg) => chrome.runtime.sendMessage({ from: 'offscreen', ...msg }).catch(() => {});

function connect() {
  ws = new WebSocket(WS_URL);
  ws.onopen = () => {
    if (lastMeta) send({ type: 'meta', meta: lastMeta });
    if (lastPlaylist) send({ type: 'playlist', data: lastPlaylist });
    if (stream) startRtc();
  };
  ws.onclose = () => { ws = null; setTimeout(connect, 2000); };
  ws.onerror = () => {};
  ws.onmessage = async (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    if (m.type === 'rtc-answer' && pc) {
      try {
        await pc.setRemoteDescription({ type: 'answer', sdp: m.sdp });
        tuneSenders(pc);
      } catch (err) { console.warn('[RetroDeck] answer', err); }
    } else if (m.type === 'rtc-request') {
      if (stream) startRtc();
    } else if (m.type === 'control') {
      toBackground({ type: 'control', action: m.action, value: m.value });
    }
  };
}
connect();

function send(o) { if (ws?.readyState === 1) ws.send(JSON.stringify(o)); }

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.target !== 'offscreen') return;
  if (msg.type === 'start-capture') startCapture(msg.streamId, msg.tabId);
  else if (msg.type === 'stop-capture') stopCapture(false);
  else if (msg.type === 'meta') {
    lastMeta = { ...msg.meta, captured: msg.meta.tabId === tabId && !!stream };
    send({ type: 'meta', meta: lastMeta });
  } else if (msg.type === 'playlist') {
    lastPlaylist = { ...msg.data, captured: msg.data.tabId === tabId && !!stream };
    send({ type: 'playlist', data: lastPlaylist });
  }
});

async function startCapture(streamId, id) {
  stopCapture(false);
  try {
    const src = { chromeMediaSource: 'tab', chromeMediaSourceId: streamId };
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { mandatory: src },
      video: { mandatory: { ...src, maxWidth: 1920, maxHeight: 1080, maxFrameRate: 30 } },
    });
  } catch (err) {
    stream = null;
    toBackground({ type: 'capture-ended', error: String(err) });
    return;
  }
  tabId = id;
  for (const t of stream.getTracks()) {
    if (t.kind === 'video') t.contentHint = 'motion';
    t.addEventListener('ended', () => stopCapture(true));
  }
  startRtc();
}

function stopCapture(notify) {
  if (pc) { pc.close(); pc = null; }
  if (stream) {
    stream.getTracks().forEach((t) => t.stop());
    stream = null;
    send({ type: 'capture-ended' });
  }
  tabId = null;
  if (notify) toBackground({ type: 'capture-ended' });
}

async function startRtc() {
  if (!stream || ws?.readyState !== 1) return;
  if (pc) pc.close();
  const p = (pc = new RTCPeerConnection({ iceServers: [] }));
  for (const t of stream.getTracks()) p.addTrack(t, stream);
  await p.setLocalDescription(await p.createOffer());
  await waitIce(p);
  if (pc !== p) return;
  send({ type: 'rtc-offer', sdp: p.localDescription.sdp });
}

function tuneSenders(p) {
  for (const s of p.getSenders()) {
    if (s.track?.kind !== 'video') continue;
    const prm = s.getParameters();
    if (!prm.encodings?.length) prm.encodings = [{}];
    prm.encodings[0].maxBitrate = 10_000_000;
    s.setParameters(prm).catch(() => {});
  }
}

function waitIce(p, ms = 1500) {
  if (p.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    p.addEventListener('icegatheringstatechange', () => {
      if (p.iceGatheringState === 'complete') { clearTimeout(t); resolve(); }
    });
  });
}
