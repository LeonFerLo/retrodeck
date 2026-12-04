// Enlace con la extensión: WebSocket local para metadatos/control y señalización,
// WebRTC para recibir el audio+video capturado de la pestaña de YouTube.
export class YouTubeBridge extends EventTarget {
  constructor({ port, token }) {
    super();
    this.url = `ws://127.0.0.1:${port}/ws?role=app&token=${token}`;
    this.ws = null;
    this.pc = null;
    this.ext = 0;
    this.connect();
  }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  connect() {
    const ws = (this.ws = new WebSocket(this.url));
    ws.onopen = () => { this.emit('link', { ext: this.ext }); this.send({ type: 'rtc-request' }); };
    ws.onclose = () => { this.ext = 0; this.emit('link', { ext: 0 }); setTimeout(() => this.connect(), 2000); };
    ws.onerror = () => {};
    ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      this.handle(m).catch((err) => console.warn('[yt]', err));
    };
  }

  send(o) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(o)); }
  control(action, value) { this.send({ type: 'control', action, value }); }

  async handle(m) {
    switch (m.type) {
      case 'hub':
        this.ext = m.ext;
        this.emit('link', { ext: m.ext });
        if (!m.ext) this.closePc();
        break;
      case 'meta':
        if (m.meta) this.emit('meta', m.meta);
        break;
      case 'playlist':
        if (m.data) this.emit('playlist', m.data);
        break;
      case 'rtc-offer':
        await this.answer(m.sdp);
        break;
      case 'capture-ended':
        this.closePc();
        break;
    }
  }

  async answer(sdp) {
    this.closePc();
    const pc = (this.pc = new RTCPeerConnection({ iceServers: [] }));
    let stream = null;
    pc.ontrack = (e) => {
      if (e.streams[0]) stream = e.streams[0];
      else { stream = stream || new MediaStream(); stream.addTrack(e.track); }
      clearTimeout(this.trackT);
      this.trackT = setTimeout(() => { if (this.pc === pc) this.emit('stream', stream); }, 80);
    };
    pc.onconnectionstatechange = () => {
      if (this.pc === pc && (pc.connectionState === 'failed' || pc.connectionState === 'closed')) this.closePc();
    };
    await pc.setRemoteDescription({ type: 'offer', sdp });
    const ans = await pc.createAnswer();
    await pc.setLocalDescription({ type: 'answer', sdp: opusStereo(ans.sdp) });
    await waitIce(pc);
    if (this.pc === pc) this.send({ type: 'rtc-answer', sdp: pc.localDescription.sdp });
  }

  closePc() {
    if (!this.pc) return;
    try { this.pc.close(); } catch {}
    this.pc = null;
    this.emit('stream-end');
  }
}

function waitIce(pc, ms = 1500) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') { clearTimeout(t); resolve(); }
    });
  });
}

// Chrome negocia Opus en mono salvo que el SDP pida estéreo: lo forzamos (y 510 kbps).
function opusStereo(sdp) {
  const m = /a=rtpmap:(\d+) opus\/48000\/2/i.exec(sdp);
  if (!m) return sdp;
  const pt = m[1];
  return sdp.replace(new RegExp(`a=fmtp:${pt} ([^\\r\\n]*)`), (_l, params) => {
    const keep = params.split(';').map((s) => s.trim()).filter((s) => s && !/^(stereo|sprop-stereo|maxaveragebitrate|cbr)=/.test(s));
    keep.push('stereo=1', 'sprop-stereo=1', 'maxaveragebitrate=510000');
    return `a=fmtp:${pt} ${keep.join(';')}`;
  });
}
