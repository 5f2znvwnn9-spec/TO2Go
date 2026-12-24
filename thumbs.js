// Vignettes façon Google Drive pour Bibliothèque et Fiche info.
// Générées sur l'appareil à la première vue (1re page du PDF / image), gardées dans kv 'thumb:<id>'.
import * as pdfjs from './vendor/pdf.min.mjs?v=0.12.14';
import * as db from './db.js?v=0.12.14';

const W = 360; // largeur de la vignette en px
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const stamp = (d) => String(d.driveMod || d.added || '');
const kindOf = (d) => (/\.pdf$/i.test(d.name) || d.type === 'application/pdf' ? 'PDF'
  : /^image\//.test(d.type || '') || /\.(jpe?g|png|gif|webp|heic)$/i.test(d.name) ? 'IMG'
  : /\.html?$/i.test(d.name) || d.type === 'text/html' ? 'HTML' : 'TXT');

// Carte : vignette en haut, titre dessous, menu ⋯ pour les actions.
export function card(d, { open, actions = '', sub = '' }) {
  const k = kindOf(d);
  return `<li class="tcard" data-tid="${esc(d.id)}" data-tstamp="${esc(stamp(d))}">
    <button class="tthumb" ${open}="${esc(d.id)}" aria-label="Ouvrir ${esc(d.name)}"><span class="tph">${k}</span></button>
    <div class="tmeta"><span class="tkind t${k}">${k}</span><div class="tname" title="${esc(d.name)}">${esc(d.name.replace(/\.(pdf|html?|txt|md|jpe?g|png)$/i, '').replace(/_/g, ' '))}</div>
      ${actions ? `<button class="tmore" aria-label="Actions">⋯</button>` : ''}</div>
    ${sub ? `<div class="tsub">${esc(sub)}</div>` : ''}
    ${actions ? `<div class="tacts" hidden>${actions}</div>` : ''}</li>`;
}

async function make(d, blob) {
  const k = kindOf(d);
  const cv = document.createElement('canvas');
  if (k === 'PDF') {
    const pdf = await pdfjs.getDocument({ data: await blob.arrayBuffer() }).promise;
    try {
      const page = await pdf.getPage(1);
      const v0 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: W / v0.width });
      cv.width = W; cv.height = Math.min(Math.round(vp.height), Math.round(W * 0.9));
      const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
    } finally { pdf.destroy(); }
  } else if (k === 'IMG') {
    const bmp = await createImageBitmap(blob);
    const s = W / bmp.width;
    cv.width = W; cv.height = Math.min(Math.round(bmp.height * s), Math.round(W * 0.9));
    cv.getContext('2d').drawImage(bmp, 0, 0, W, bmp.height * s);
    bmp.close?.();
  } else return null; // HTML / texte : pas de rendu (scripts interdits), on garde l'étiquette
  return cv.toDataURL('image/jpeg', 0.72);
}

const queue = [];
let busy = false;
async function pump() {
  if (busy) return; busy = true;
  while (queue.length) {
    const el = queue.shift();
    if (!el.isConnected) continue;
    const id = el.dataset.tid, key = 'thumb:' + id, st = el.dataset.tstamp;
    try {
      let t = await db.kvGet(key);
      if (!t || t.stamp !== st) {
        const blob = await db.getBlob(id);
        const meta = { id, name: el.querySelector('.tname')?.title || '', type: blob?.type };
        const url = blob ? await make(meta, blob) : null;
        t = { stamp: st, url };
        await db.kvSet(key, t);
      }
      if (t.url) el.querySelector('.tthumb').innerHTML = `<img src="${t.url}" alt="">`;
    } catch { /* vignette impossible : l'étiquette reste */ }
  }
  busy = false;
}
const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => es.forEach((e) => {
  if (e.isIntersecting) { io.unobserve(e.target); queue.push(e.target); pump(); }
}), { rootMargin: '400px' }) : null;

// À appeler après chaque rendu d'une grille.
export function hydrate(root) {
  root.querySelectorAll('.tcard').forEach((el) => (io ? io.observe(el) : (queue.push(el), pump())));
}

// Menu ⋯ : affiche / cache les actions de la carte.
document.addEventListener('click', (e) => {
  const m = e.target.closest('.tmore');
  if (!m) return;
  const a = m.closest('.tcard').querySelector('.tacts');
  document.querySelectorAll('.tacts').forEach((x) => { if (x !== a) x.hidden = true; });
  a.hidden = !a.hidden;
});
