import * as pdfjs from './vendor/pdf.min.mjs';
import * as db from './db.js';
import { buildBriefing } from './briefing.js';

pdfjs.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.mjs';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmtSize = (b) => (b > 1e9 ? (b / 1e9).toFixed(1) + ' Go' : b > 1e6 ? (b / 1e6).toFixed(1) + ' Mo' : Math.round(b / 1e3) + ' Ko');

// --- Hors ligne -----------------------------------------------------------
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then((r) => {
    navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.version) $('#ver').textContent = e.data.version; });
    r.active?.postMessage('version');
  });
}
function netStatus() {
  const on = navigator.onLine;
  $('#net').textContent = on ? 'En ligne' : 'Hors ligne';
  $('#net').classList.toggle('off', !on);
}
addEventListener('online', netStatus); addEventListener('offline', netStatus); netStatus();

// --- Onglets --------------------------------------------------------------
document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('nav button, .tab').forEach((el) => el.classList.remove('active'));
  b.classList.add('active');
  $('#' + b.dataset.tab).classList.add('active');
  if (b.dataset.tab === 'settings') showStorage();
}));

// --- Lecture PDF ----------------------------------------------------------
async function pdfToText(file, onProgress) {
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const tc = await (await pdf.getPage(n)).getTextContent();
    pages.push(tc.items.map((it) => it.str + (it.hasEOL ? '\n' : ' ')).join(''));
    onProgress?.(n, pdf.numPages);
  }
  pdf.destroy();
  return pages;
}

// --- Briefing -------------------------------------------------------------
$('#dossierInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const out = $('#briefingOut');
  out.innerHTML = '<p class="muted">Lecture du dossier…</p>';
  try {
    const pages = await pdfToText(file, (n, t) => { out.innerHTML = `<p class="muted">Lecture page ${n}/${t}…</p>`; });
    const b = buildBriefing(pages, file.name);
    await db.kvSet('lastBriefing', b);
    renderBriefing(b);
  } catch (err) {
    out.innerHTML = `<div class="card"><h3>Impossible de lire ce PDF</h3><p class="muted">${esc(err.message)}</p></div>`;
  }
  e.target.value = '';
});

function renderBriefing(b) {
  const alerts = b.alerts.length
    ? b.alerts.map((a) => `<li><span class="tag">${esc(a.type)}</span> <b>${esc(a.ad)}</b> ${esc(a.label)}</li>`).join('')
    : '<li class="muted">Aucun point d\'attention détecté automatiquement.</li>';
  $('#briefingOut').innerHTML = `
    <div class="card"><h3>${esc(b.fileName)}</h3>
      <div class="kv">
        <b>Vol</b><span>${esc(b.flights.join(', ') || '—')}</span>
        <b>Aérodromes</b><span>${b.airports.map((a) => `<span class="tag">${esc(a)}</span>`).join('') || '—'}</span>
        <b>Pages</b><span>${b.pages}</span>
        <b>NOTAM</b><span>${b.notamCount}</span>
        <b>Analysé le</b><span>${new Date(b.createdAt).toLocaleString('fr-FR')}</span>
      </div></div>
    <div class="card"><h3>Points d'attention</h3><ul class="list">${alerts}</ul></div>
    <div class="card"><h3>METAR</h3><pre>${esc(b.metars.join('\n') || '—')}</pre></div>
    <div class="card"><h3>TAF</h3><pre>${esc(b.tafs.join('\n\n') || '—')}</pre></div>
    <p class="muted">Briefing automatique, version 0 : à vérifier avec le dossier officiel.</p>`;
}
db.kvGet('lastBriefing').then((b) => b && renderBriefing(b));

// --- Bibliothèque ---------------------------------------------------------
async function refreshLibrary() {
  const docs = await db.listDocs('library');
  $('#libList').innerHTML = docs.map((d) => `
    <li><div class="grow"><div>${esc(d.name)}</div><div class="sub">${d.pages} p. · ${fmtSize(d.size)}</div></div>
      <button data-open="${d.id}">Ouvrir</button><button class="del" data-del="${d.id}">Suppr.</button></li>`).join('')
    || '<li class="muted">Aucun document. Ajoute tes manuels et cartes MRC ci-dessus.</li>';
}

$('#libInput').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  for (const [i, file] of files.entries()) {
    const label = `(${i + 1}/${files.length}) ${file.name}`;
    try {
      const pages = await pdfToText(file, (n, t) => { $('#libStatus').textContent = `Indexation ${label} : page ${n}/${t}`; });
      await db.addDoc({ id: crypto.randomUUID(), kind: 'library', name: file.name, size: file.size, pages: pages.length, added: Date.now() }, file, pages);
    } catch (err) {
      $('#libStatus').textContent = `Échec sur ${file.name} : ${err.message}`;
    }
  }
  $('#libStatus').textContent = files.length ? `${files.length} document(s) ajouté(s).` : '';
  e.target.value = '';
  navigator.storage?.persist?.();
  refreshLibrary();
});

async function openDoc(id, page) {
  const blob = await db.getBlob(id);
  const url = URL.createObjectURL(blob) + (page ? `#page=${page}` : '');
  window.open(url, '_blank');
}

document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-open],[data-del]');
  if (!t) return;
  if (t.dataset.open) openDoc(t.dataset.open, t.dataset.page);
  if (t.dataset.del && confirm('Supprimer ce document de l\'appli ?')) { await db.deleteDoc(t.dataset.del); refreshLibrary(); }
});

let searchTimer;
$('#libSearch').addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(async () => {
    const q = e.target.value;
    const hits = await db.search(q);
    $('#libList').style.display = q.trim().length >= 2 ? 'none' : '';
    $('#libResults').innerHTML = hits.map((h) => {
      const s = h.snippet;
      return `<li><div class="grow"><div>${esc(h.doc.name)} · p. ${h.page}</div>
        <div class="sub">…${esc(s.slice(0, h.at))}<mark>${esc(s.slice(h.at, h.at + h.len))}</mark>${esc(s.slice(h.at + h.len))}…</div></div>
        <button data-open="${h.doc.id}" data-page="${h.page}">Ouvrir</button></li>`;
    }).join('') || (q.trim().length >= 2 ? '<li class="muted">Aucun résultat.</li>' : '');
  }, 250);
});
refreshLibrary();

// --- Réglages -------------------------------------------------------------
async function showStorage() {
  if (!navigator.storage?.estimate) { $('#storageInfo').textContent = 'Information indisponible sur cet appareil.'; return; }
  const { usage, quota } = await navigator.storage.estimate();
  const persisted = await navigator.storage.persisted?.();
  $('#storageInfo').textContent = `Utilisé : ${fmtSize(usage)} sur ${fmtSize(quota)} disponibles. Stockage persistant : ${persisted ? 'oui' : 'non'}.`;
}
$('#persistBtn').addEventListener('click', async () => { await navigator.storage?.persist?.(); showStorage(); });
