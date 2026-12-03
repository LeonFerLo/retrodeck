// Cola impresa en papel continuo (formulario con bandas verdes y agujeros de arrastre).
import { fmt } from './crt.js';

export class QueueView {
  constructor({ list, empty, ytLine, ytList, localHead, tools, player, sfx, onPick }) {
    Object.assign(this, { list, empty, ytLine, ytList, localHead, player, sfx });
    this.seen = new Set();
    player.addEventListener('queue', () => this.render());
    player.addEventListener('yt-info', () => this.renderYT());
    tools.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      sfx.key();
      const act = b.dataset.q;
      if (act === 'files' || act === 'folder') onPick(act);
      else if (act === 'shuffle') player.shuffle();
      else if (act === 'clear') player.clear();
    });
    list.addEventListener('click', (e) => {
      const li = e.target.closest('li');
      if (!li) return;
      const i = Number(li.dataset.i);
      if (e.target.closest('.rm')) player.removeAt(i);
      else player.playIndex(i, i >= player.index ? 1 : -1);
    });
    ytList.addEventListener('click', (e) => {
      const li = e.target.closest('li');
      if (li) { sfx.click(0.6); player.ytGoto(Number(li.dataset.i)); }
    });
    this.render();
  }

  render() {
    const { queue, index, source } = this.player;
    const rows = queue.map((t, i) => {
      const li = document.createElement('li');
      li.dataset.i = i;
      const cur = i === index && source === 'local';
      li.className = cur ? 'cur' : i < index ? 'done' : '';
      if (!this.seen.has(t.id)) { li.classList.add('new'); this.seen.add(t.id); }
      const n = document.createElement('span'); n.className = 'n'; n.textContent = cur ? '>>' : String(i + 1).padStart(2, '0');
      const tx = document.createElement('span'); tx.className = 'tx'; tx.textContent = `${(t.artist || '').toUpperCase()} — ${t.title}`;
      tx.title = t.path || '';
      const k = document.createElement('span'); k.className = 'k'; k.textContent = t.kind === 'video' ? 'VID' : 'AUD';
      const d = document.createElement('span'); d.className = 'd'; d.textContent = t.duration ? fmt(t.duration) : '--:--';
      const rm = document.createElement('button'); rm.className = 'rm'; rm.textContent = '✕'; rm.title = 'Quitar';
      li.append(n, tx, k, d, rm);
      return li;
    });
    this.list.replaceChildren(...rows);
    this.empty.hidden = queue.length > 0;
    this.list.querySelector('.cur')?.scrollIntoView({ block: 'nearest' });
    this.renderYT();
  }

  renderYT() {
    const m = this.player.ytMeta;
    const pl = this.player.ytPlaylist;
    if (!m || !m.videoId) this.ytLine.hidden = true;
    else {
      this.ytLine.hidden = false;
      const name = `${m.artist ? m.artist + ' — ' : ''}${m.title || ''}`;
      if (this.player.source === 'yt') this.ytLine.textContent = `[YT] EN EL AIRE: ${name}`;
      else if (m.captured) this.ytLine.textContent = `[YT] CAPTURADO (en espera): ${name}`;
      else this.ytLine.textContent = `[YT] DETECTADO: ${name} — tocá el ícono RetroDeck Link para capturar`;
    }
    const show = !!pl?.items?.length;
    this.ytList.hidden = !show;
    this.localHead.hidden = !show || !this.player.queue.length;
    if (!show) { this.ytList.replaceChildren(); return; }
    const cur = pl.items.findIndex((it) => it.current);
    const head = document.createElement('li');
    head.className = 'yt-head';
    head.textContent = `▶ LISTA YT: ${pl.title.toUpperCase()} (${cur + 1}/${pl.items.length})`;
    const rows = pl.items.map((it, i) => {
      const li = document.createElement('li');
      li.dataset.i = i;
      li.className = i === cur ? 'cur' : i < cur ? 'done' : '';
      const n = document.createElement('span'); n.className = 'n'; n.textContent = i === cur ? '>>' : String(i + 1).padStart(2, '0');
      const tx = document.createElement('span'); tx.className = 'tx';
      tx.textContent = `${(it.artist || '').toUpperCase()}${it.artist ? ' — ' : ''}${it.title}`;
      const d = document.createElement('span'); d.className = 'd'; d.textContent = it.duration || '';
      li.append(n, tx, d);
      return li;
    });
    head.dataset.i = cur;
    this.ytList.replaceChildren(head, ...rows);
    this.ytList.querySelector('li.cur')?.scrollIntoView({ block: 'nearest' });
  }
}
