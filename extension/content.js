// Content script en YouTube: lee título, canal (artista), estado, tiempo, la posición
// del video dentro de la pestaña (para recortarlo en la app) y la lista de reproducción.
// Ejecuta los comandos que llegan desde RetroDeck (play, pausa, seek, siguiente, ir a ítem).
(() => {
  // Evita doble inyección (manifest + executeScript). Una copia huérfana de una
  // versión anterior de la extensión ya no tiene runtime.id, así que no bloquea.
  if (window.__rdLink?.alive()) return;
  window.__rdLink = { alive: () => !!chrome.runtime?.id };

  const q = (s, r = document) => r.querySelector(s);
  const qa = (s, r = document) => [...r.querySelectorAll(s)];
  const isMusic = location.hostname === 'music.youtube.com';
  const send = (msg) => { try { chrome.runtime.sendMessage({ from: 'content', ...msg }).catch(() => {}); } catch {} };
  let video = null;
  let lastKey = '';
  let lastPl = '';
  let plNodes = [];

  const getVideo = () => q('video.html5-main-video') || q('video');
  const visible = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';

  function videoId() {
    const u = new URL(location.href);
    if (u.searchParams.get('v')) return u.searchParams.get('v');
    const m = /^\/(shorts|live)\/([\w-]{6,})/.exec(u.pathname);
    return m ? m[2] : null;
  }

  // Rectángulo de la imagen real (sin las barras negras del elemento) relativo al viewport.
  function videoRect(v) {
    if (!v || !v.videoWidth) return null;
    const r = v.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return null;
    const pa = v.videoWidth / v.videoHeight, ea = r.width / r.height;
    let x = r.left, y = r.top, w = r.width, h = r.height;
    if (pa > ea) { h = r.width / pa; y = r.top + (r.height - h) / 2; }
    else { w = r.height * pa; x = r.left + (r.width - w) / 2; }
    const vw = window.innerWidth, vh = window.innerHeight;
    const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(vw, x + w), y1 = Math.min(vh, y + h);
    if (x1 - x0 < 2 || y1 - y0 < 2) return null;
    const f = (n) => Math.round(n * 10000) / 10000;
    return { x: f(x0 / vw), y: f(y0 / vh), w: f((x1 - x0) / vw), h: f((y1 - y0) / vh), vw, vh };
  }

  const SKIP_SEL = '.ytp-skip-ad-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button, button[id^="skip-button"]';
  const skipButton = () => qa(SKIP_SEL).find((b) => b.offsetParent !== null && getComputedStyle(b).visibility !== 'hidden' && getComputedStyle(b).opacity !== '0');

  function meta() {
    const v = getVideo();
    const ms = navigator.mediaSession?.metadata;
    const title = ms?.title || q('ytd-watch-metadata h1 yt-formatted-string')?.textContent?.trim()
      || document.title.replace(/\s*-\s*YouTube( Music)?$/, '');
    const artist = ms?.artist || q('ytd-watch-metadata ytd-channel-name a')?.textContent?.trim()
      || q('#owner #channel-name a')?.textContent?.trim() || '';
    return {
      videoId: videoId(),
      title,
      artist,
      state: !v ? 'idle' : v.ended ? 'ended' : v.paused ? 'paused' : 'playing',
      currentTime: v?.currentTime || 0,
      duration: isFinite(v?.duration) ? v.duration : 0,
      ad: !!q('.html5-video-player.ad-showing'),
      skippable: !!skipButton(),
      rect: videoRect(v),
      url: location.href,
    };
  }

  function push(force) {
    if (!chrome.runtime?.id) return; // extensión recargada: este script quedó huérfano
    const m = meta();
    if (!m.videoId) return;
    const key = `${m.videoId}|${m.state}|${m.title}|${m.artist}|${m.ad}|${m.skippable}|${JSON.stringify(m.rect)}`;
    // Cambios al instante; mientras reproduce, el tiempo se refresca una vez por segundo.
    if (!force && key === lastKey && m.state !== 'playing') return;
    lastKey = key;
    send({ meta: m });
  }

  // ---------- Lista de reproducción ----------
  function readPlaylist() {
    const listId = new URL(location.href).searchParams.get('list');
    let nodes = [], title = '', items = [];
    if (isMusic) {
      nodes = qa('ytmusic-player-queue ytmusic-player-queue-item');
      title = 'Cola de YouTube Music';
      items = nodes.map((n, i) => ({
        i,
        videoId: null,
        title: q('.song-title', n)?.textContent?.trim() || '',
        artist: (q('.byline', n)?.textContent || '').split('•')[0].trim(),
        duration: q('.duration', n)?.textContent?.trim() || '',
        current: n.hasAttribute('selected') || ['playing', 'paused'].includes(n.getAttribute('play-button-state')),
      }));
    } else {
      const panel = qa('ytd-playlist-panel-renderer#playlist').find(visible);
      if (panel) {
        nodes = qa('ytd-playlist-panel-video-renderer', panel);
        title = q('#header-description h3 a, #header-description .title', panel)?.textContent?.trim()
          || q('.title', panel)?.textContent?.trim() || 'Lista';
        items = nodes.map((n, i) => {
          let vid = null;
          try { vid = new URL(q('a#wc-endpoint', n)?.href || '', location.href).searchParams.get('v'); } catch {}
          return {
            i,
            videoId: vid,
            title: q('#video-title', n)?.textContent?.trim() || '',
            artist: q('#byline', n)?.textContent?.trim() || '',
            duration: q('ytd-thumbnail-overlay-time-status-renderer #text, badge-shape .badge-shape-wiz__text', n)?.textContent?.trim() || '',
            current: n.hasAttribute('selected'),
          };
        });
      }
    }
    plNodes = nodes;
    items = items.filter((it) => it.title).slice(0, 300);
    return items.length ? { id: listId, title, items } : null;
  }

  function pushPlaylist(force) {
    if (!chrome.runtime?.id) return;
    const pl = readPlaylist();
    const sig = pl
      ? `${pl.id}|${pl.items.length}|${pl.items.findIndex((i) => i.current)}|${pl.items[0].title}|${pl.items.at(-1).title}`
      : 'none';
    if (!force && sig === lastPl) return;
    lastPl = sig;
    send({ kind: 'playlist', playlist: pl });
  }

  function gotoItem({ index, videoId: vid } = {}) {
    let node = plNodes[index];
    if (vid) node = plNodes.find((n) => q('a#wc-endpoint', n)?.href?.includes(`v=${vid}`)) || node;
    if (!node) return;
    if (isMusic) (q('ytmusic-play-button-renderer', node) || node).click();
    else (q('a#wc-endpoint', node) || node).click();
  }

  // ---------- Eventos ----------
  function bind() {
    const v = getVideo();
    if (!v || v === video) return;
    video = v;
    for (const ev of ['play', 'pause', 'ended', 'seeked', 'loadedmetadata', 'ratechange', 'resize']) v.addEventListener(ev, () => push(true));
  }

  let layoutT = null;
  const onLayout = () => { clearTimeout(layoutT); layoutT = setTimeout(() => push(true), 120); };
  window.addEventListener('resize', onLayout);
  window.addEventListener('scroll', onLayout, { passive: true });
  document.addEventListener('fullscreenchange', onLayout);
  document.addEventListener('yt-navigate-finish', () => { bind(); setTimeout(() => { push(true); pushPlaylist(true); }, 700); });
  setInterval(() => { bind(); push(false); }, 1000);
  setInterval(() => { if (q('.html5-video-player.ad-showing')) push(false); }, 500);
  setInterval(() => pushPlaylist(false), 2000);
  bind();

  chrome.runtime.onMessage.addListener((msg) => {
    const v = getVideo();
    if (msg.type === 'request-meta') { push(true); pushPlaylist(true); return; }
    if (msg.type !== 'control') return;
    if (msg.action === 'goto') { gotoItem(msg.value); return; }
    if (msg.action === 'skipAd') { skipButton()?.click(); setTimeout(() => push(true), 300); return; }
    if (!v) return;
    switch (msg.action) {
      case 'play': v.play().catch(() => {}); break;
      case 'pause': v.pause(); break;
      case 'seek': v.currentTime = Math.max(0, v.currentTime + (Number(msg.value) || 0)); break;
      case 'next': (q('.ytp-next-button') || q('.next-button'))?.click(); break;
      case 'prev':
        if (v.currentTime > 3) { v.currentTime = 0; break; }
        {
          const btn = q('.ytp-prev-button') || q('.previous-button');
          if (btn && btn.offsetParent !== null) btn.click(); else history.back();
        }
        break;
    }
    setTimeout(() => push(true), 150);
  });
})();
