// Visionneuse intégrée (PDF, images, texte) : l'appli installée sur iPad ne peut pas ouvrir un fichier
// de l'appareil dans un nouvel onglet (window.open est bloqué), on l'affiche donc dans l'appli, hors ligne.
import * as pdfjs from './vendor/pdf.min.mjs?v=0.11.22';

let cur = null;
const $ = (s, r = document) => r.querySelector(s);

function shell(name) {
  close();
  const el = document.createElement('div');
  el.className = 'viewer';
  el.innerHTML = `<div class="vw-bar">
      <button class="vw-close" title="Fermer">✕</button>
      <div class="vw-name"></div>
      <span class="vw-page muted"></span>
      <button class="vw-out" title="Dézoomer">－</button><button class="vw-fit" title="Ajuster à l'écran">⤢</button><button class="vw-in" title="Zoomer">＋</button>
      <button class="vw-share" title="Partager / ouvrir dans une autre appli">⤴︎</button>
    </div>
    <div class="vw-body"></div>`;
  $('.vw-name', el).textContent = name;
  document.body.appendChild(el);
  document.body.classList.add('vw-open');
  $('.vw-close', el).onclick = close;
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  return el;
}

export function close() {
  if (!cur) return;
  cur.cleanup?.();
  cur.el.remove();
  document.body.classList.remove('vw-open');
  cur = null;
}

export async function openViewer(blob, name = 'Document', { page = 1 } = {}) {
  const el = shell(name);
  const body = $('.vw-body', el);
  cur = { el, zoom: 1 };
  const file = new File([blob], name, { type: blob.type });
  $('.vw-share', el).onclick = async () => {
    try {
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: name });
      else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); }
    } catch { /* partage annulé */ }
  };
  const isPdf = blob.type === 'application/pdf' || /\.pdf$/i.test(name);
  const isImg = /^image\//.test(blob.type) || /\.(png|jpe?g|gif|webp|heic)$/i.test(name);
  const isHtml = /^text\/html/.test(blob.type) || /\.html?$/i.test(name);
  if (isImg) return showImage(el, body, blob);
  if (isHtml) return showHtml(el, body, blob);
  if (!isPdf) {
    const pre = document.createElement('pre'); pre.className = 'vw-text';
    pre.textContent = await blob.text(); body.appendChild(pre);
    zoomCss(el, pre); return;
  }
  return showPdf(el, body, blob, +page || 1);
}

function zoomCss(el, target) {
  const set = (z) => { cur.zoom = Math.max(0.6, Math.min(3, z)); target.style.fontSize = `${14 * cur.zoom}px`; };
  $('.vw-in', el).onclick = () => set(cur.zoom * 1.25);
  $('.vw-out', el).onclick = () => set(cur.zoom / 1.25);
  $('.vw-fit', el).onclick = () => set(1);
  pinch(target.parentElement, (f) => set(cur.zoom * f));
}

// Pincement à deux doigts : aperçu instantané (transform), zoom réel appliqué à la fin du geste.
function pinch(area, apply, preview) {
  let d0 = 0, f = 1;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  area.addEventListener('touchstart', (e) => { if (e.touches.length === 2) { d0 = dist(e.touches); f = 1; } }, { passive: true });
  area.addEventListener('touchmove', (e) => {
    if (e.touches.length !== 2 || !d0) return;
    e.preventDefault();
    f = dist(e.touches) / d0;
    preview?.(f);
  }, { passive: false });
  const end = (e) => { if (d0 && e.touches.length < 2) { d0 = 0; preview?.(1); if (Math.abs(f - 1) > 0.03) apply(f); f = 1; } };
  area.addEventListener('touchend', end); area.addEventListener('touchcancel', end);
  // Safari : gestes natifs (évite le zoom de toute la page de l'appli)
  area.addEventListener('gesturestart', (e) => e.preventDefault());
}

// Fiche HTML : rendue telle quelle (sans scripts), ajustée à la largeur de l'écran.
async function showHtml(el, body, blob) {
  const fr = document.createElement('iframe');
  fr.className = 'vw-html'; fr.setAttribute('sandbox', 'allow-same-origin');
  fr.srcdoc = await blob.text();
  body.classList.add('vw-body-html');
  body.appendChild(fr);
  await new Promise((r) => { fr.onload = r; });
  const doc = fr.contentDocument;
  if (!doc) return;
  const root = doc.documentElement;
  let fit = 1;
  const set = (z) => { cur.zoom = Math.max(0.2, Math.min(5, z)); root.style.zoom = String(cur.zoom); };
  const measure = () => { root.style.zoom = '1'; const w = Math.max(root.scrollWidth, doc.body?.scrollWidth || 0); fit = Math.min(1, (fr.clientWidth - 4) / (w || 1)); set(fit); };
  measure();
  $('.vw-in', el).onclick = () => set(cur.zoom * 1.25);
  $('.vw-out', el).onclick = () => set(cur.zoom / 1.25);
  $('.vw-fit', el).onclick = () => measure();
  pinch(doc, (f) => set(cur.zoom * f), (f) => { root.style.transformOrigin = '0 0'; root.style.transform = f === 1 ? '' : `scale(${f})`; });
}

function showImage(el, body, blob) {
  const u = URL.createObjectURL(blob);
  const img = document.createElement('img'); img.className = 'vw-img'; img.src = u; img.alt = '';
  body.appendChild(img);
  const set = (z) => { cur.zoom = Math.max(1, Math.min(6, z)); img.style.width = `${100 * cur.zoom}%`; img.style.maxWidth = cur.zoom > 1 ? 'none' : ''; };
  $('.vw-in', el).onclick = () => set(cur.zoom * 1.4);
  $('.vw-out', el).onclick = () => set(cur.zoom / 1.4);
  img.ondblclick = () => set(cur.zoom > 1 ? 1 : 2.5);
  $('.vw-fit', el).onclick = () => set(1);
  pinch(body, (f) => set(cur.zoom * f), (f) => { img.style.transformOrigin = '50% 0'; img.style.transform = f === 1 ? '' : `scale(${f})`; });
  cur.cleanup = () => URL.revokeObjectURL(u);
}

async function showPdf(el, body, blob, page) {
  body.innerHTML = '<p class="muted vw-wait">Ouverture…</p>';
  const pdf = await pdfjs.getDocument({ data: await blob.arrayBuffer() }).promise;
  if (!cur || cur.el !== el) { pdf.destroy(); return; }
  body.innerHTML = '';
  const n = pdf.numPages;
  const first = await pdf.getPage(1);
  const vp1 = first.getViewport({ scale: 1 });
  const slots = [];
  for (let i = 1; i <= n; i++) {
    const s = document.createElement('div'); s.className = 'vw-pg'; s.dataset.n = i;
    s.innerHTML = `<canvas></canvas><span class="vw-pn">${i}</span>`;
    body.appendChild(s); slots.push(s);
  }
  const width = () => Math.max(200, (body.clientWidth - 16) * cur.zoom);
  const size = () => slots.forEach((s) => { const w = width(); s.style.width = `${w}px`; s.style.height = `${w * vp1.height / vp1.width}px`; });
  size();
  const rendered = new Map(); // n -> largeur rendue
  const render = async (s) => {
    const i = +s.dataset.n, w = width();
    if (rendered.get(i) === w) return;
    rendered.set(i, w);
    const p = await pdf.getPage(i);
    const v0 = p.getViewport({ scale: 1 });
    const scale = Math.min(w * Math.min(devicePixelRatio || 1, 2) / v0.width, 4);
    const vp = p.getViewport({ scale });
    const c = s.querySelector('canvas');
    c.width = vp.width; c.height = vp.height;
    s.style.height = `${w * v0.height / v0.width}px`;
    await p.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise.catch(() => {});
  };
  // Pages hors de vue libérées (manuels de centaines de pages : mémoire de l'iPad).
  const io = new IntersectionObserver((es) => es.forEach((e) => {
    if (e.isIntersecting) render(e.target);
    else { const c = e.target.querySelector('canvas'); c.width = c.height = 0; rendered.delete(+e.target.dataset.n); }
  }), { root: body, rootMargin: '1500px 0px' });
  slots.forEach((s) => io.observe(s));
  const lbl = $('.vw-page', el);
  const onScroll = () => {
    const mid = body.scrollTop + body.clientHeight / 2;
    const s = slots.find((x) => x.offsetTop + x.offsetHeight > mid) || slots[n - 1];
    lbl.textContent = `${s.dataset.n} / ${n}`;
  };
  body.addEventListener('scroll', onScroll, { passive: true });
  const rezoom = (z) => {
    const s = slots.find((x) => x.offsetTop + x.offsetHeight > body.scrollTop) || slots[0];
    cur.zoom = Math.max(0.3, Math.min(5, z)); size();
    slots.forEach((x) => { if (x.getBoundingClientRect().bottom > -800 && x.getBoundingClientRect().top < innerHeight + 800) render(x); });
    s.scrollIntoView({ block: 'start' });
  };
  $('.vw-in', el).onclick = () => rezoom(cur.zoom * 1.25);
  $('.vw-out', el).onclick = () => rezoom(cur.zoom / 1.25);
  $('.vw-fit', el).onclick = () => rezoom(1);
  pinch(body, (f) => rezoom(cur.zoom * f), (f) => { body.style.transformOrigin = '50% 0'; slots.forEach((x) => { x.style.transform = f === 1 ? '' : `scale(${f})`; x.style.transformOrigin = '50% 0'; }); });
  slots[Math.min(n, Math.max(1, page)) - 1].scrollIntoView({ block: 'start' });
  onScroll();
  cur.cleanup = () => { io.disconnect(); pdf.destroy(); };
}
