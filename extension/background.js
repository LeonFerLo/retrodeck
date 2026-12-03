// Service worker: marca la pestaña capturada (clic en el ícono), crea el documento
// offscreen que mantiene el WebSocket y el WebRTC, y rutea metadatos y comandos.
const OFFSCREEN_URL = 'offscreen.html';
let creating = null;

async function ensureOffscreen() {
  const ctxs = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'] });
  if (ctxs.length) return;
  if (!creating) {
    creating = chrome.offscreen.createDocument({
      url: OFFSCREEN_URL,
      reasons: ['USER_MEDIA', 'WEB_RTC'],
      justification: 'Capturar la pestaña de YouTube y enviarla a RetroDeck por WebRTC local.',
    }).finally(() => { creating = null; });
  }
  await creating;
}

const getCaptured = async () => (await chrome.storage.session.get('capturedTabId')).capturedTabId ?? null;
const setCaptured = (id) => chrome.storage.session.set({ capturedTabId: id });
const toOffscreen = (msg) => chrome.runtime.sendMessage({ target: 'offscreen', ...msg }).catch(() => {});

function badge(text, color = '#f07c22') {
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color });
}

chrome.action.onClicked.addListener(async (tab) => {
  await ensureOffscreen();
  const captured = await getCaptured();
  if (captured === tab.id) {
    await toOffscreen({ type: 'stop-capture' });
    await setCaptured(null);
    badge('');
    return;
  }
  if (!tab.url || !/^https:\/\/(www|music)\.youtube\.com\//.test(tab.url)) {
    badge('YT?', '#a33');
    setTimeout(() => getCaptured().then((c) => badge(c ? 'ON' : '')), 1800);
    return;
  }
  if (captured) await toOffscreen({ type: 'stop-capture' });
  try {
    const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
    await setCaptured(tab.id);
    await toOffscreen({ type: 'start-capture', streamId, tabId: tab.id });
    badge('ON');
    // Las pestañas abiertas antes de instalar/recargar la extensión no tienen el
    // content script: lo inyectamos acá para que lleguen título, canal y estado.
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] }).catch((e) => console.warn('[RetroDeck] inyección', e));
    chrome.tabs.sendMessage(tab.id, { type: 'request-meta' }).catch(() => {});
  } catch (err) {
    console.warn('[RetroDeck] no se pudo capturar', err);
    badge('ERR', '#a33');
  }
});

chrome.runtime.onMessage.addListener((msg, sender) => {
  (async () => {
    if (msg.from === 'content' && sender.tab) {
      const captured = await getCaptured();
      // Mandamos la pestaña capturada siempre; las otras sólo si están activas (para avisar "detectado").
      if (sender.tab.id !== captured && !sender.tab.active) return;
      await ensureOffscreen();
      const tabId = sender.tab.id, isCap = tabId === captured;
      if (msg.kind === 'playlist') toOffscreen({ type: 'playlist', data: { playlist: msg.playlist, tabId, captured: isCap } });
      else toOffscreen({ type: 'meta', meta: { ...msg.meta, tabId, captured: isCap } });
    } else if (msg.from === 'offscreen' && msg.type === 'control') {
      const captured = await getCaptured();
      if (captured) chrome.tabs.sendMessage(captured, { type: 'control', action: msg.action, value: msg.value }).catch(() => {});
    } else if (msg.from === 'offscreen' && msg.type === 'capture-ended') {
      await setCaptured(null);
      badge(msg.error ? 'ERR' : '', '#a33');
    }
  })();
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  if ((await getCaptured()) === tabId) {
    await toOffscreen({ type: 'stop-capture' });
    await setCaptured(null);
    badge('');
  }
});

// Al iniciar el navegador no hay captura viva.
chrome.runtime.onStartup.addListener(() => { setCaptured(null); badge(''); });
