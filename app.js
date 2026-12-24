import * as pdfjs from './vendor/pdf.min.mjs?v=0.12.14';
import * as thumbs from './thumbs.js?v=0.12.14';
import * as db from './db.js?v=0.12.14';
import { buildBriefing, fmtZ, AIRPORT_NAMES } from './briefing.js?v=0.12.14';
import { isAvioBook } from './aviobook.js?v=0.12.14';
import { buildPreparation } from './prep.js?v=0.12.14';
import { renderPrep } from './render.js?v=0.12.14';
import { openInflight } from './inflight.js?v=0.12.14';
import * as drive from './drive.js?v=0.12.14';
import * as sync from './sync.js?v=0.12.14';
import { openViewer } from './viewer.js?v=0.12.14';
import * as opslib from './opslib.js?v=0.12.14';
import { openTools } from './tools.js?v=0.12.14';
const fmtTs = (ts) => (ts == null ? '—' : new Date(ts).toISOString().slice(11, 16));
const adName = (c) => (AIRPORT_NAMES[c] ? `${c} ${AIRPORT_NAMES[c]}` : c);

export const APP_VERSION = '0.12.14';
pdfjs.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.mjs?v=' + APP_VERSION;

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// Toute erreur s'affiche à l'écran (pratique sur iPhone, sans console).
function showError(err, where = '') {
  const box = document.querySelector('#errors');
  if (!box) return;
  box.hidden = false;
  box.insertAdjacentHTML('beforeend', `<p><b>Erreur${where ? ' (' + where + ')' : ''}</b> : ${String(err?.message || err).replace(/[<>&]/g, '')}<br><small>${String(err?.stack || '').split('\n').slice(0, 3).join(' · ').replace(/[<>&]/g, '')}</small></p>`);
}
addEventListener('error', (e) => showError(e.error || `${e.message} ${e.filename ? '(' + e.filename.split('/').pop() + ':' + e.lineno + ')' : ''}`, 'page'));
addEventListener('unhandledrejection', (e) => showError(e.reason, 'promesse'));

const fmtSize = (b) => (b > 1e9 ? (b / 1e9).toFixed(1) + ' Go' : b > 1e6 ? (b / 1e6).toFixed(1) + ' Mo' : Math.round(b / 1e3) + ' Ko');

// --- Hors ligne -----------------------------------------------------------
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => r.update().catch(() => {}));
}

// Mise à jour automatique : à chaque ouverture avec du réseau, on compare la version en ligne.
// Si elle a changé, on vide le cache du code (jamais la Bibliothèque ni la carte) et on recharge une fois.
async function autoUpdate() {
  if (!navigator.onLine) return;
  try {
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return;
    const { version } = await r.json();
    if (!version || version === APP_VERSION) { sessionStorage.removeItem('updTried'); return; }
    if (sessionStorage.getItem('updTried') === version) return; // une seule tentative par version
    sessionStorage.setItem('updTried', version);
    for (const reg of (await navigator.serviceWorker?.getRegistrations?.()) || []) await reg.unregister();
    for (const k of (await caches?.keys?.()) || []) if (k !== 'to2go-tiles') await caches.delete(k);
    location.replace(location.pathname + '?v=' + version);
  } catch { /* hors ligne ou réseau lent : on garde la version en cache */ }
}
autoUpdate();
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') autoUpdate(); });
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
  document.body.classList.toggle('mrcOn', b.dataset.tab === 'mrc');
  document.body.classList.toggle('ifOn', b.dataset.tab === 'inflight');
  document.querySelector('main').style.maxWidth = ['inflight', 'mrc', 'briefing', 'library', 'fiches', 'opslib'].includes(b.dataset.tab) ? 'none' : '';
  const f = $('#mrcFrame');
  if (b.dataset.tab === 'mrc' && !f.src) f.src = 'mrc/index.html?v=' + APP_VERSION;
  if (b.dataset.tab === 'mrc') fitMrc();
  if (b.dataset.tab === 'opslib') opslib.refresh().catch((err) => showError(err, 'OpsLib'));
  if (b.dataset.tab === 'tools') openTools();
  updScroll();
  if (b.dataset.tab === 'inflight') openInflight(() => db.kvGet('lastBriefing'), adDocs, (b) => db.kvSet('lastBriefing', b)).catch((err) => showError(err, 'En route'));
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

// Cartes SIGWX du dossier (pages « SIGWX_HIG_LON_FIX_1706.GIF ») : page rendue, recadrée, remise à l'endroit.
async function imageBox(page, vp) {
  try {
    const ops = await page.getOperatorList(), O = pdfjs.OPS;
    const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
    let ctm = [1, 0, 0, 1, 0, 0], best = null;
    const stack = [];
    ops.fnArray.forEach((fn, i) => {
      if (fn === O.save) stack.push(ctm);
      else if (fn === O.restore) ctm = stack.pop() || ctm;
      else if (fn === O.transform) ctm = mul(ctm, ops.argsArray[i]);
      else if (fn === O.paintImageXObject || fn === O.paintInlineImageXObject || fn === O.paintJpegXObject) {
        const pts = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => vp.convertToViewportPoint(ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]));
        const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
        const b = [Math.max(0, Math.round(Math.min(...xs))), Math.max(0, Math.round(Math.min(...ys))), Math.min(vp.width, Math.round(Math.max(...xs))), Math.min(vp.height, Math.round(Math.max(...ys)))];
        const area = (b[2] - b[0]) * (b[3] - b[1]);
        if (!best || area > best.area) best = { b, area };
      }
    });
    return best && best.area > vp.width * vp.height * 0.05 ? best.b : null;
  } catch { return null; }
}
async function extractSigwx(file, pages) {
  // SIGWX Lido, profil vertical Lido (VertProf.GIF) et EUROC Météo-France (page image « Données du … UTC »).
  const want = pages.map((t, i) => {
    const s = /SIGWX_(MED|HIG)_(LON|WAS)_FIX_(\d{4})/.exec(t);
    if (s) return [i + 1, { kind: 'sigwx', level: s[1], center: s[2], valid: s[3] }];
    if (/VertProf\.GIF/.test(t)) return [i + 1, { kind: 'vprof', level: 'VPROF', center: '', valid: '' }];
    const e = /^\s*Données du \S+ (\d{1,2}) .{3,25}? à (\d{2}):\d{2} UTC\s*$/.exec(t);
    if (e) return [i + 1, { kind: 'euroc', level: 'EUROC', center: '', valid: '' }];
    return [i + 1, null];
  }).filter(([, m]) => m);
  if (!want.length) return [];
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const out = [];
  for (const [n, m] of want) {
    const page = await pdf.getPage(n);
    const vp = page.getViewport({ scale: 2 });
    const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: g, viewport: vp }).promise;
    // Emprise exacte de la plus grande image de la page (opérateurs PDF) ; à défaut, plus grande zone non blanche.
    const box = await imageBox(page, vp);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const rowInk = (y) => { let k = 0; for (let x = 0; x < c.width; x += 4) { const i = (y * c.width + x) * 4; if (d[i] < 235 || d[i + 1] < 235 || d[i + 2] < 235) k++; } return k; };
    const colInk = (x, y0, y1) => { let k = 0; for (let y = y0; y < y1; y += 4) { const i = (y * c.width + x) * 4; if (d[i] < 235 || d[i + 1] < 235 || d[i + 2] < 235) k++; } return k; };
    let y0 = 0, y1 = c.height - 1, best = [0, 0], run = 0;
    for (let y = 0; y < c.height; y++) { if (rowInk(y) > c.width / 16) { run++; if (run > best[1]) best = [y - run + 1, run]; } else run = 0; }
    [y0, y1] = [best[0], best[0] + best[1]];
    let x0 = 0, x1 = c.width - 1;
    while (x0 < x1 && colInk(x0, y0, y1) < (y1 - y0) / 16) x0++;
    while (x1 > x0 && colInk(x1, y0, y1) < (y1 - y0) / 16) x1--;
    if (box) [x0, y0, x1, y1] = box;
    const w = x1 - x0, h = y1 - y0;
    if (w < 100 || h < 100) continue;
    // Les cartes Lido sont couchées (texte de haut en bas) : rotation de 90° vers la gauche si elles sont plus hautes que larges.
    const portrait = h > w;
    const r = document.createElement('canvas'); r.width = portrait ? h : w; r.height = portrait ? w : h;
    const rg = r.getContext('2d');
    if (portrait) { rg.translate(0, w); rg.rotate(-Math.PI / 2); }
    rg.drawImage(c, x0, y0, w, h, 0, 0, w, h);
    out.push({ ...m, img: r.toDataURL('image/jpeg', 0.82) });
  }
  pdf.destroy();
  return out;
}

// Sections du briefing repliables (petite flèche) ; l'état est gardé sur l'appareil.
const secKey = (el) => 'fold2:' + el.querySelector('span')?.textContent.trim();
const secBody = (el) => { const out = []; for (let n = el.nextElementSibling; n && !n.classList.contains('sec'); n = n.nextElementSibling) out.push(n); return out; };
function setFold(el, closed) { el.classList.toggle('closed', closed); secBody(el).forEach((n) => { n.hidden = closed; }); }
function foldSections() { document.querySelectorAll('#briefingOut .sec').forEach((el) => { const v = localStorage.getItem(secKey(el)); setFold(el, v == null ? el.dataset.fold === '1' : v === '1'); }); }
$('#briefingOut').addEventListener('click', (e) => {
  const el = e.target.closest('.sec');
  if (!el || e.target.closest('a,button,input')) return;
  const closed = !el.classList.contains('closed');
  setFold(el, closed);
  localStorage.setItem(secKey(el), closed ? '1' : '0');
});

// --- Briefing : dossiers chargés, puis bouton « Analyser » ------------------
let loaded = [];
const legLabel = (d) => {
  const m = /\b(TO\d{3,4}[A-Z]?)\s+>>\s+([A-Z]{4})\s+>>\s+([A-Z]{4})/.exec(d.pages.slice(0, 3).join('\n'));
  return m ? `${m[1]} · ${m[2]} → ${m[3]}` : d.fileName;
};
function renderLoaded() {
  const box = $('#loadedOut');
  $('#dossierCount').textContent = loaded.length ? `· ${loaded.map(legLabel).map((x) => x.split(' · ')[1] || x).join(' / ')}` : '';
  if (!loaded.length) $('#dossierBox').open = true;
  box.innerHTML = `<div class="actions">
      <button id="analyseBtn" class="pastille go" ${loaded.length ? '' : 'disabled'}><span class="dot"></span>Analyser${loaded.length > 1 ? ` les ${loaded.length} vols` : ''}</button>
      <button id="eraseBtn" class="pastille erase"><span class="dot"></span>Effacer</button>
    </div>
    ${loaded.length ? `<div class="card loaded"><h3>Dossiers chargés</h3><ul class="list">${loaded.map((d, i) => `<li><div class="grow"><b>${esc(legLabel(d))}</b><div class="sub">${esc(d.fileName)} · ${d.pages.length} p.</div></div><button data-unload="${i}">Retirer</button></li>`).join('')}</ul>
    ${loaded.length === 1 ? '<small class="muted">Ajoute le dossier retour avant d\'analyser pour avoir le fuel et le FMS du retour.</small>' : ''}</div>` : '<p class="muted">Aucun dossier chargé.</p>'}`;
}
$('#loadedOut').addEventListener('click', async (e) => {
  const u = e.target.closest('[data-unload]');
  if (u) { loaded.splice(+u.dataset.unload, 1); await db.kvSet('loadedDossiers', loaded); renderLoaded(); return; }
  if (e.target.closest('#analyseBtn')) analyse();
  if (e.target.closest('#eraseBtn')) {
    if (!confirm('Effacer les dossiers chargés et la préparation affichée ? La Bibliothèque est conservée.')) return;
    loaded = []; await db.kvSet('loadedDossiers', []); await db.kvSet('lastBriefing', null);
    $('#briefingOut').innerHTML = ''; renderLoaded();
  }
});
$('#dossierInput').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  if (!files.length) return;
  const box = $('#loadedOut');
  try {
    for (const [i, file] of files.entries()) {
      const pages = await pdfToText(file, (n, t) => { box.innerHTML = `<p class="muted">Lecture ${files.length > 1 ? `du dossier ${i + 1}/${files.length}, ` : ''}page ${n}/${t}…</p>`; });
      const d = { fileName: file.name, pages };
      try { d.sigwx = await extractSigwx(file, pages); } catch (err) { d.sigwx = []; console.warn('SIGWX', err); }
      const k = legLabel(d);
      loaded = loaded.filter((x) => legLabel(x) !== k);
      loaded.push(d);
    }
    await db.kvSet('loadedDossiers', loaded);
  } catch (err) { showError(err, 'lecture du dossier'); }
  renderLoaded();
  e.target.value = '';
});
async function analyse() {
  const out = $('#briefingOut');
  out.innerHTML = '<p class="muted">Analyse en cours…</p>';
  await new Promise((r) => setTimeout(r, 30));
  try {
    const dossiers = loaded;
    const ap = await fetch('data/ap.json').then((r) => r.json()).catch(() => null);
    // Approches AFC (feuille PPV du Drive) : rafraîchies si Google est déjà connecté, 6 s au plus, sinon la copie de l'appareil.
    if (navigator.onLine && drive.isConnected()) await Promise.race([sync.syncAfc().catch(() => {}), new Promise((r) => setTimeout(r, 6000))]);
    const afc = await db.kvGet('afc').catch(() => null);
    const b = dossiers.every((d) => isAvioBook(d.pages.join('\n')))
      ? buildPreparation(dossiers, { ...commuteOpts(), ap, afc })
      : buildBriefing(dossiers.flatMap((d) => d.pages), dossiers.map((f) => f.fileName).join(' + '));
    if (!b) throw new Error('Aucun vol reconnu dans ce dossier.');
    b.sigwx = Object.fromEntries(loaded.map((d) => [/\b(TO\d{3,4}[A-Z]?)\s+>>/.exec(d.pages.slice(0, 3).join('\n'))?.[1], d.sigwx || []]).filter(([k, v]) => k && v.length));
    renderBriefing(b);
    $('#dossierBox').open = false;
    await db.kvSet('lastBriefing', b);
    out.scrollIntoView({ behavior: 'smooth' });
  } catch (err) {
    out.innerHTML = `<div class="card"><h3>Analyse impossible</h3><p class="muted">${esc(err.message)}</p></div>`;
    showError(err, 'analyse');
  }
}
db.kvGet('loadedDossiers').then((d) => { loaded = d || []; renderLoaded(); }).catch(() => {});

const dash = (v) => (v == null || v === '' ? '—' : esc(v));
const table = (head, rows) => `<div class="scroll"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
  <tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const docBtn = (kw) => (kw ? ` <button class="link" data-libsearch="${esc(kw)}">📖 ${esc(kw)}</button>` : '');

function renderBriefing(b) {
  if (b.version === 4) {
    // Trajet maison : réglage modifiable après coup.
    const o = commuteOpts();
    if (b.showUp) b.leaveHome = b.showUp - o.commuteMin * 60e3;
    if (b.lastSta) b.home = b.lastSta + (30 + o.backMin) * 60e3;
    if (b.lastEta) b.homeEta = b.lastEta + (30 + o.backMin) * 60e3;
    b.commute = o.commuteMin; b.commuteLabel = o.commuteLabel; b.backLabel = o.backLabel;
    $('#briefingOut').innerHTML = `<div class="ppv">${renderPrep(b, adName)}</div>`;
    foldSections();
    fillAoi().catch((err) => showError(err, 'AOI'));
    return;
  }
  if (b.version !== 2) return;
  const L = b.legs;
  const prog = L.length ? table(['', ...L.map((l) => `${esc(l.flight)} ${esc(l.dep)} → ${esc(l.dest)}`)], [
    ['STD / ETOT', ...L.map((l) => `${fmtZ(l.std)} / ${fmtZ(l.etot)}`)],
    ['Trip / ETA / STA', ...L.map((l) => `${dash(l.trip)} / ${fmtZ(l.eta)} / ${fmtZ(l.sta)}`)],
    ['OFP', ...L.map((l) => (l.ofpVersion ? 'v' + esc(l.ofpVersion) : '—') + (l.provisional ? ' (provisoire)' : ''))],
    ['Niveau / CI', ...L.map((l) => `${l.fl ? 'FL' + esc(l.fl) : '—'} / ${l.ci ? 'CI ' + esc(l.ci) : '—'}`)],
    ['Vent moyen', ...L.map((l) => (l.wind ? esc(l.wind.replace(/^P\s?/, '+').replace(/^M\s?/, '−')) + ' kt' : '—'))],
    ['Block fuel', ...L.map((l) => (l.block ? esc(l.block) + ' kg' : '—'))],
    ['Extra', ...L.map((l) => (l.extra ? esc(l.extra) + ' kg' : '—'))],
    ['Dégagement', ...L.map((l) => dash(l.altn && adName(l.altn)))],
    ['En route', ...L.map((l) => dash(l.era && adName(l.era)))],
    ['Pax', ...L.map((l) => dash(l.pax))],
    ['Route ATC', ...L.map((l) => `<small>${dash(l.route)}</small>`)],
  ]) : '<p class="muted">Aucun vol reconnu.</p>';

  const regs = [...new Set(L.map((l) => l.reg).filter(Boolean))];
  const mel = L.flatMap((l) => l.mel);
  const ac = b.aircraft || {};
  const legTxt = (x) => `${esc(x.flight)} ${esc(x.dep)} → ${esc(x.dest)}, ${fmtTs(x.std)}–${fmtTs(x.sta)}`;
  const avion = `<ul class="bul">
    <li><b>Avion</b> : ${dash(regs.join(', '))}${L[0]?.type ? ' (' + esc(L[0].type) + ')' : ''}${L[0]?.callsign ? ', indicatif ' + esc(L[0].callsign) : ''}${ac.basicWeight ? `. Basic weight ${esc(ac.basicWeight)} kg, index ${esc(ac.basicIndex || '—')}` : ''}</li>
    <li><b>Statut technique</b> : ${mel.length ? mel.map((m) => (m.ref ? `MEL ${esc(m.ref)} ${esc(m.label || '')}${m.ops ? ' <span class="tag warn">(O)</span>' : ''}` : 'MEL ' + esc(m))).join(' ; ') : L.some((l) => l.noMel) ? 'aucune MEL' : 'non trouvé dans le dossier'}</li>
    ${ac.prev ? `<li><b>Vol précédent</b> : ${legTxt(ac.prev)}</li>` : ''}
    ${ac.next ? `<li><b>Vol suivant</b> : ${legTxt(ac.next)}</li>` : ''}
    ${L[0]?.crew ? `<li><b>CDB</b> : ${esc(L[0].crew)}</li>` : ''}</ul>`;

  const wxHead = ['Aéroport', 'Rôle', 'Heure utile', 'Prévision TAF à cette heure', 'Point d\'attention'];
  const wxRow = (r) => [esc(adName(r.ad)), esc(r.role), esc(r.when), `<small>${esc(r.forecast)}</small>`,
    (r.hazards.length ? r.hazards.map((h) => `<span class="tag warn">${esc(h)}</span>`).join(' ') : 'RAS') + (r.temp != null ? ` <small class="muted">${r.temp} °C</small>` : '')];
  const wxMain = b.wxRows.filter((r) => !/^(En route|Autre)/.test(r.role));
  const wxMinor = b.wxRows.filter((r) => /^(En route|Autre)/.test(r.role));
  const wx = (wxMain.length ? table(wxHead, wxMain.map(wxRow)) : '<p class="muted">Aucune météo trouvée.</p>')
    + (wxMinor.length ? `<details><summary>Terrains en route (${wxMinor.length}) · ${wxMinor.filter((r) => r.hazards.length).length} avec point d'attention</summary>${table(wxHead, wxMinor.map(wxRow))}</details>` : '');

  const roles = b.notamRoles || {};
  const notamBlock = ([ad, list]) => {
    const key = list.filter((n) => n.tags.length);
    const rest = list.filter((n) => !n.tags.length);
    const minor = /^(En route|FIR)/.test(roles[ad] || '');
    return `<p><b>${esc(ad.startsWith('FIR') ? ad : adName(ad))}</b> <small class="muted">${roles[ad] ? esc(roles[ad]) + ' · ' : ''}${list.length} NOTAM</small></p><ul class="bul">
      ${key.map((n) => `<li>${n.tags.map((t) => `<span class="tag">${esc(t.label)}</span>`).join(' ')} <small class="muted">${esc(n.id || '')}</small> ${minor ? esc(n.body.split('\n')[0]) : `<span class="pre">${esc(n.body)}</span>`}</li>`).join('')}
      ${rest.length ? `<li class="muted"><details><summary>${rest.length} autre(s) NOTAM</summary>${rest.map((n) => `<p class="pre"><small>${esc(n.raw)}</small></p>`).join('')}</details></li>` : ''}</ul>`;
  };
  const entries = Object.entries(b.notamsByAd);
  const majors = entries.filter(([ad]) => !/^(En route|FIR)/.test(roles[ad] || ''));
  const minors = entries.filter(([ad]) => /^(En route|FIR)/.test(roles[ad] || ''));
  const notams = (majors.map(notamBlock).join('') || '<p class="muted">Aucun NOTAM trouvé.</p>')
    + (minors.length ? `<details><summary>Terrains en route et FIR (${minors.reduce((a, [, l]) => a + l.length, 0)} NOTAM)</summary>${minors.map(notamBlock).join('')}</details>` : '');
  const msgs = b.messages?.length ? `<div class="card"><h3>Infos compagnie (Flightbox)</h3><ul class="bul">${b.messages.map((m) => `<li>${esc(m.title)} <small class="muted">depuis ${esc(m.from)}</small></li>`).join('')}</ul></div>` : '';

  const tem = b.tem.length ? table(['#', 'Menace', 'Effet possible', 'Parade / décision'],
    b.tem.map((t, i) => [i + 1, esc(t.threat), esc(t.effect), esc(t.counter) + docBtn(t.doc)])) : '<p class="muted">Aucune menace détectée automatiquement.</p>';

  $('#briefingOut').innerHTML = `
    <div class="card"><h2>Briefing ${esc(L.map((l) => l.flight).join(' / ') || b.fileName)}</h2>
      <p>${esc(b.summary)}</p><p class="muted"><small>${b.source ? esc(b.source) + ' · ' : ''}${b.date && typeof b.date === 'string' ? esc(b.date) + ' · ' : ''}${esc(b.fileName)} · ${b.pages} p. · ${b.notamCount} NOTAM actifs · analysé le ${new Date(b.createdAt).toLocaleString('fr-FR')}</small></p></div>
    <div class="card"><h3>Programme</h3>${prog}</div>
    <div class="card"><h3>Avion et équipage</h3>${avion}</div>
    <div class="card"><h3>Météo</h3>${wx}
      <details><summary>METAR et TAF bruts</summary><pre>${esc(Object.values(b.metars).join('\n'))}\n\n${esc(Object.values(b.tafs).join('\n\n'))}</pre></details></div>
    <div class="card"><h3>NOTAM</h3>${notams}</div>
    ${msgs}
    <div class="card"><h3>Menaces (TEM) et décisions à préparer</h3>${tem}</div>
    <div class="card"><h3>À vérifier avant le briefing équipage</h3><ul class="checks">${b.checks.map((c) => `<li><label><input type="checkbox"> ${esc(c)}</label></li>`).join('')}</ul></div>
    <p class="muted">Briefing automatique, document d'entraînement : le dossier de vol officiel et les manuels en vigueur font foi.</p>`;
}

// Trajet maison → base (Réglages).
function commuteOpts() {
  return { commuteMin: +(localStorage.getItem('commuteMin') || 40), commuteLabel: localStorage.getItem('commuteLabel') || 'métro', backMin: +(localStorage.getItem('backMin') || localStorage.getItem('commuteMin') || 40), backLabel: localStorage.getItem('backLabel') || 'taxi' };
}
{
  const m = $('#commuteMin'), l = $('#commuteLabel'), bm = $('#backMin'), bl = $('#backLabel');
  if (m && l) {
    const o = commuteOpts();
    m.value = o.commuteMin; l.value = o.commuteLabel; bm.value = o.backMin; bl.value = o.backLabel;
    const save = async () => {
      localStorage.setItem('commuteMin', String(Math.max(0, +m.value || 0))); localStorage.setItem('commuteLabel', l.value.trim() || 'métro');
      localStorage.setItem('backMin', String(Math.max(0, +bm.value || 0))); localStorage.setItem('backLabel', bl.value.trim() || 'taxi');
      const b = await db.kvGet('lastBriefing'); if (b && b.version === 4) renderBriefing(b);
    };
    [m, l, bm, bl].forEach((x) => x.addEventListener('change', save));
  }
}

// Section 7 : extraits des AOI de la Bibliothèque pour chaque terrain.
async function fillAoi() {
  const boxes = [...document.querySelectorAll('#briefingOut [data-aoi]')];
  const byAd = await adDocs();
  for (const box of boxes) {
    const ad = box.dataset.aoi;
    const mine = byAd[ad] || [];
    const hits = mine.some((x) => x.type === 'AOI') ? [] : (await db.search(ad, { limit: 200 })).filter((h) => folderOf(h.doc) === 'AOI').slice(0, 3);
    box.innerHTML = (mine.length ? `<div>${adDocButtons(mine)}</div>` : '')
      + (hits.length ? hits.map((h) => `<div class="hit"><small><b>${esc(h.doc.name)}</b> p. ${h.page}</small><br>…${esc(h.snippet.replace(/\s+/g, ' '))}…</div>`).join('') : '')
      + '';
  }
}

// Bouton « 📖 » : ouvre la Bibliothèque sur une recherche.
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-libsearch]');
  if (!t) return;
  document.querySelector('nav button[data-tab=library]').click();
  const s = $('#libSearch'); s.value = t.dataset.libsearch; s.dispatchEvent(new Event('input'));
});
navigator.storage?.persisted?.().then((p) => p || navigator.storage.persist?.()).catch(() => {});
db.kvGet('lastBriefing').then((b) => b && b.version === 4 && renderBriefing(b)).catch((err) => showError(err, 'dernier briefing'));

// --- Bibliothèque : deux espaces, Docunet (manuels) et Lido (cartes) ----------------
// Convention de nom : « OACI TYPE » (ex. « LFPO MRC », « LFPO AOI ») -> terrain et type reconnus automatiquement.
const docKey = (name) => {
  const m = /^([A-Z]{4})[\s_-]+([A-Za-z0-9]+)/.exec(String(name || '').replace(/\.[a-z0-9]+$/i, '').trim());
  return m ? { icao: m[1], type: m[2].toUpperCase() } : null;
};
const LIDO_TYPES = ['MRC', 'AFC', 'IAC', 'SID', 'STAR', 'ADC', 'GND'];
const srcOf = (d) => d.source || (LIDO_TYPES.includes(docKey(d.name)?.type || d.folder) ? 'lido' : 'docunet');
const folderOf = (d) => docKey(d.name)?.type || d.folder || 'Autres';
const BASE_FOLDERS = { docunet: ['MANEX', 'AOI'], lido: ['MRC', 'AFC'], drive: [] };
let currentSrc = localStorage.getItem('libSrc') || 'docunet';
let currentFolder = localStorage.getItem('libFolder') || 'Tous';
function renderFolders(docs) {
  document.querySelectorAll('#libSources [data-src]').forEach((b) => b.classList.toggle('active', b.dataset.src === currentSrc));
  document.querySelector('#library .drop').style.display = currentSrc === 'drive' ? 'none' : '';
  const folders = [...new Set([...BASE_FOLDERS[currentSrc], ...docs.map(folderOf)])];
  if (currentFolder !== 'Tous' && !folders.includes(currentFolder)) currentFolder = 'Tous';
  const count = (f) => docs.filter((d) => f === 'Tous' || folderOf(d) === f).length;
  $('#libFolders').innerHTML = ['Tous', ...folders].map((f) => `<button data-folder="${esc(f)}" class="${f === currentFolder ? 'active' : ''}">${esc(f)} <small>${count(f)}</small></button>`).join('');
  $('#libTarget').textContent = `${currentSrc === 'lido' ? 'Lido' : currentSrc === 'drive' ? 'Drive' : 'Docunet'}${currentFolder === 'Tous' ? '' : ' · ' + currentFolder}`;
}
// Espace « Drive » : dossiers Google Drive, consultables avec du réseau.
let driveFolder = 'Tous';
async function refreshDrive() {
  renderFolders([]);
  $('#libFolders').innerHTML = '';
  const box = $('#libList');
  if (!navigator.onLine) { box.innerHTML = '<li class="muted">Pas de réseau : Drive indisponible. Utilise Docunet et Lido (documents de l\'appareil).</li>'; return; }
  if (!drive.clientId()) { box.innerHTML = '<li class="muted">Renseigne l\'ID client Google dans Réglages pour activer Drive.</li>'; return; }
  if (!drive.isConnected()) { box.innerHTML = '<li><div class="grow">Google Drive non connecté.</div><button data-gconnect="1">Se connecter</button></li>'; return; }
  box.innerHTML = '<li class="muted">Lecture du Drive…</li>';
  try {
    const all = await drive.listDocs();
    const tops = [...new Set(all.map((d) => d.folder.split(' / ')[0]))];
    if (driveFolder !== 'Tous' && !tops.includes(driveFolder)) driveFolder = 'Tous';
    $('#libFolders').innerHTML = ['Tous', ...tops].map((f) => `<button data-dfolder="${esc(f)}" class="${f === driveFolder ? 'active' : ''}">${esc(f)} <small>${all.filter((d) => f === 'Tous' || d.folder.split(' / ')[0] === f).length}</small></button>`).join('');
    const docs = all.filter((d) => driveFolder === 'Tous' || d.folder.split(' / ')[0] === driveFolder);
    box.innerHTML = docs.map((d) => `<li><div class="grow"><div>${esc(d.name)}</div><div class="sub">${esc(d.folder)}${d.size ? ' · ' + fmtSize(d.size) : ''}</div></div>
      <button data-gopen="${esc(d.id)}">Ouvrir</button><button class="ghost" data-gkeep="${esc(d.id)}" title="Garder hors ligne dans la Bibliothèque">⬇</button></li>`).join('')
      || `<li class="muted">Aucun fichier trouvé dans les dossiers « ${esc(drive.folderNames().join(' », « '))} ».</li>`;
  } catch (err) { box.innerHTML = `<li class="muted">Drive : ${esc(err.message)}</li>`; }
}
async function driveFile(id) { return (await drive.listDocs()).find((d) => d.id === id); }
async function openDrive(id) {
  try { const f = await driveFile(id); const blob = await drive.getBlob(f); await openViewer(blob, /google-apps/.test(f.mimeType) ? f.name + '.pdf' : f.name); }
  catch (err) { showError(err, 'Drive'); }
}
async function keepDrive(id) {
  const f = await driveFile(id);
  $('#libStatus').textContent = `Téléchargement de ${f.name}…`;
  const blob = await drive.getBlob(f);
  const file = new File([blob], /\.pdf$/i.test(f.name) ? f.name : f.name + '.pdf', { type: 'application/pdf' });
  const pages = await pdfToText(file, (n, t) => { $('#libStatus').textContent = `Indexation ${f.name} : page ${n}/${t}`; });
  const k = docKey(f.name);
  await db.addDoc({ id: 'g-' + f.id, kind: 'library', source: LIDO_TYPES.includes(k?.type) ? 'lido' : 'docunet', folder: k?.type || f.folder.split(' / ')[0], name: file.name, size: file.size, pages: pages.length, added: Date.now(), driveId: f.id }, file, pages);
  $('#libStatus').textContent = `${f.name} gardé hors ligne (${LIDO_TYPES.includes(k?.type) ? 'Lido' : 'Docunet'}).`;
}
document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-gopen],[data-gkeep],[data-gconnect],[data-dfolder]');
  if (!t) return;
  try {
    if (t.dataset.gopen) await openDrive(t.dataset.gopen);
    if (t.dataset.gkeep) await keepDrive(t.dataset.gkeep);
    if (t.dataset.gconnect) { await drive.connect(); refreshLibrary(); }
    if (t.dataset.dfolder) { driveFolder = t.dataset.dfolder; refreshDrive(); }
  } catch (err) { showError(err, 'Drive'); }
});

async function refreshLibrary() {
  if (currentSrc === 'drive') return refreshDrive();
  const all = (await db.listDocs('library')).filter((d) => srcOf(d) === currentSrc);
  renderFolders(all);
  const docs = all.filter((d) => currentFolder === 'Tous' || folderOf(d) === currentFolder);
  $('#libList').innerHTML = docs.map((d) => thumbs.card(d, { open: 'data-open',
    sub: `${folderOf(d)}${docKey(d.name) ? ' · ' + docKey(d.name).icao : ''} · ${d.pages} p. · ${fmtSize(d.size)}`,
    actions: `<button class="ghost" data-ren="${d.id}">✎ Renommer</button><button class="ghost" data-move="${d.id}">⇄ ${srcOf(d) === 'lido' ? 'Vers Docunet' : 'Vers Lido'}</button><button class="del" data-del="${d.id}">Supprimer</button>` })).join('')
    || `<li class="muted">Aucun document${currentFolder === 'Tous' ? '' : ' dans ' + esc(currentFolder)}. Ajoute tes PDF ci-dessus.</li>`;
  thumbs.hydrate($('#libList'));
}
document.addEventListener('click', async (e) => {
  const s = e.target.closest('#libSources [data-src]');
  if (s) { currentSrc = s.dataset.src; currentFolder = 'Tous'; localStorage.setItem('libSrc', currentSrc); localStorage.setItem('libFolder', 'Tous'); refreshLibrary(); return; }
  const f = e.target.closest('[data-folder]');
  if (f) { currentFolder = f.dataset.folder; localStorage.setItem('libFolder', currentFolder); refreshLibrary(); return; }
  const r = e.target.closest('[data-ren],[data-move]');
  if (!r) return;
  const d = (await db.listDocs()).find((x) => x.id === (r.dataset.ren || r.dataset.move));
  if (!d) return;
  if (r.dataset.ren) {
    const n = prompt('Nouveau nom (ex. « LFPO MRC ») :', d.name.replace(/\.pdf$/i, ''));
    if (!n || !n.trim()) return;
    d.name = n.trim() + (/\.pdf$/i.test(d.name) && !/\.pdf$/i.test(n) ? '.pdf' : '');
    if (docKey(d.name)) d.folder = docKey(d.name).type;
  } else d.source = srcOf(d) === 'lido' ? 'docunet' : 'lido';
  await db.updateMeta(d);
  refreshLibrary();
});

$('#libInput').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  for (const [i, file] of files.entries()) {
    const label = `(${i + 1}/${files.length}) ${file.name}`;
    const folder = docKey(file.name)?.type || (currentFolder === 'Tous' ? 'Autres' : currentFolder);
    try {
      const pages = await pdfToText(file, (n, t) => { $('#libStatus').textContent = `Indexation ${label} : page ${n}/${t}`; });
      const id = (crypto.randomUUID && crypto.randomUUID()) || String(Date.now()) + Math.random().toString(16).slice(2);
      await db.addDoc({ id, kind: 'library', source: currentSrc, folder, name: file.name, size: file.size, pages: pages.length, added: Date.now() }, file, pages);
    } catch (err) {
      $('#libStatus').textContent = `Échec sur ${file.name} : ${err.message}`;
    }
  }
  $('#libStatus').textContent = files.length ? `${files.length} document(s) ajouté(s) dans ${currentSrc === 'lido' ? 'Lido' : 'Docunet'}.` : '';
  e.target.value = '';
  navigator.storage?.persist?.();
  refreshLibrary();
});

// Documents d'un terrain d'après leur nom « OACI TYPE » : { LFPO: [{id, type, name}] }.
async function adDocs() {
  const out = {};
  for (const d of await db.listDocs('library')) { const k = docKey(d.name); if (k) (out[k.icao] ||= []).push({ id: d.id, type: k.type, name: d.name }); }
  // En ligne : cartes « OACI TYPE » du Drive qui ne sont pas déjà sur l'appareil.
  if (navigator.onLine && drive.isConnected()) {
    for (const f of await drive.listDocs().catch(() => [])) {
      const k = docKey(f.name);
      if (k && !(out[k.icao] || []).some((x) => x.type === k.type)) (out[k.icao] ||= []).push({ gid: f.id, type: k.type, name: f.name });
    }
  }
  for (const v of Object.values(out)) v.sort((a, b) => a.type.localeCompare(b.type));
  return out;
}
const adDocButtons = (list) => (list || []).map((x) => (x.gid ? `<button class="link" data-gopen="${esc(x.gid)}">☁ ${esc(x.type)}</button>` : `<button class="link" data-open="${x.id}">📄 ${esc(x.type)}</button>`)).join(' ');

// Ouverture dans la visionneuse de l'appli (window.open est bloqué dans l'appli installée sur iPad).
async function openDoc(id, page) {
  const blob = await db.getBlob(id);
  if (!blob) return showError(new Error('fichier absent de l\'appareil'), 'Ouvrir');
  const meta = (await db.listDocs()).find((d) => d.id === id);
  await openViewer(blob, meta?.name || 'Document', { page });
}

document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-open],[data-del]');
  if (!t) return;
  if (t.dataset.open) openDoc(t.dataset.open, t.dataset.page).catch((err) => showError(err, 'Ouvrir'));
  if (t.dataset.del && confirm('Supprimer ce document de l\'appli ?')) { await db.deleteDoc(t.dataset.del); refreshLibrary(); }
});

let searchTimer;
$('#libSearch').addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(async () => {
    const q = e.target.value;
    const hits = await db.search(q);
    $('#libList').style.display = q.trim().length >= 2 ? 'none' : '';
    const local = hits.map((h) => {
      const s = h.snippet;
      return `<li><div class="grow"><div>${esc(h.doc.name)} · p. ${h.page}</div>
        <div class="sub">…${esc(s.slice(0, h.at))}<mark>${esc(s.slice(h.at, h.at + h.len))}</mark>${esc(s.slice(h.at + h.len))}…</div></div>
        <button data-open="${h.doc.id}" data-page="${h.page}">Ouvrir</button></li>`;
    }).join('');
    $('#libResults').innerHTML = local || (q.trim().length >= 2 ? '<li class="muted">Aucun résultat sur l\'appareil.</li>' : '');
    // Avec du réseau et Drive connecté : résultats Google Drive en plus.
    if (q.trim().length >= 3 && navigator.onLine && drive.isConnected()) {
      const gh = await drive.search(q.trim()).catch(() => []);
      if (e.target.value === q && gh.length) $('#libResults').insertAdjacentHTML('beforeend', gh.map((d) => `<li><div class="grow"><div>☁ ${esc(d.name)}</div><div class="sub">Drive · ${esc(d.folder)}</div></div><button data-gopen="${esc(d.id)}">Ouvrir</button></li>`).join(''));
    }
  }, 250);
});
refreshLibrary();

// --- OpsLib : manuels (espace Docunet de la Bibliothèque, hors cartes « OACI TYPE » et fiches AOI) ---------
opslib.init({
  docs: async () => (await db.listDocs('library')).filter((d) => srcOf(d) === 'docunet' && !['AOI', 'NADP', ...LIDO_TYPES].includes(docKey(d.name)?.type) && d.folder !== 'AOI'),
  open: (id, page) => openDoc(id, page).catch((err) => showError(err, 'OpsLib')),
});

// --- Ascenseur à droite (onglet En route) : fait défiler la page sans toucher aux cartes. ---------------
const pscroll = $('#pageScroll'), pthumb = pscroll.querySelector('.pthumb');
function updScroll() {
  const on = document.body.classList.contains('ifOn');
  const max = document.documentElement.scrollHeight - innerHeight;
  pscroll.hidden = !on || max < 40;
  if (pscroll.hidden) return;
  const tr = pscroll.clientHeight, th = Math.max(48, tr * innerHeight / document.documentElement.scrollHeight);
  pthumb.style.height = th + 'px';
  pthumb.style.transform = `translateY(${(tr - th) * (scrollY / max)}px)`;
}
addEventListener('scroll', () => { if (!pscroll.classList.contains('drag')) updScroll(); }, { passive: true });
addEventListener('resize', updScroll);
setInterval(updScroll, 1500);
{
  let drag = null;
  // Le pouce suit le doigt tout de suite ; la page défile une fois par image (pas de saccade).
  let raf = 0, want = 0;
  const go = (y) => {
    const r = pscroll.getBoundingClientRect(), th = pthumb.offsetHeight;
    const f = Math.max(0, Math.min(1, (y - r.top - (drag ?? th / 2)) / (r.height - th)));
    pthumb.style.transform = `translateY(${(r.height - th) * f}px)`;
    want = f * (document.documentElement.scrollHeight - innerHeight);
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; window.scrollTo({ top: want, behavior: 'instant' }); });
  };
  pscroll.addEventListener('pointerdown', (e) => {
    const tr = pthumb.getBoundingClientRect();
    drag = e.clientY >= tr.top && e.clientY <= tr.bottom ? e.clientY - tr.top : null;
    pscroll.classList.add('drag'); pscroll.setPointerCapture(e.pointerId); go(e.clientY); drag ??= pthumb.offsetHeight / 2; e.preventDefault();
  });
  pscroll.addEventListener('pointermove', (e) => { if (drag != null) go(e.clientY); });
  const end = () => { drag = null; pscroll.classList.remove('drag'); };
  pscroll.addEventListener('pointerup', end); pscroll.addEventListener('pointercancel', end);
}

// --- Réglages -------------------------------------------------------------
async function showStorage() {
  if (!navigator.storage?.estimate) { $('#storageInfo').textContent = 'Information indisponible sur cet appareil.'; return; }
  const { usage, quota } = await navigator.storage.estimate();
  const persisted = await navigator.storage.persisted?.();
  $('#storageInfo').textContent = `Utilisé : ${fmtSize(usage)} sur ${fmtSize(quota)} disponibles. Stockage persistant : ${persisted ? 'oui' : 'non'}.`;
}
$('#persistBtn').addEventListener('click', async () => { await navigator.storage?.persist?.(); showStorage(); });

// Version visible et remise à zéro (en cas de souci de mise à jour).
document.querySelector('#ver').textContent = APP_VERSION;
document.querySelector('#resetBtn')?.addEventListener('click', async () => {
  if (!confirm('Recharger la dernière version de TO2Go ? Tes documents de la Bibliothèque et tes fiches sont conservés.')) return;
  for (const r of (await navigator.serviceWorker?.getRegistrations?.()) || []) await r.unregister();
  for (const k of (await caches?.keys?.()) || []) if (k !== 'to2go-tiles') await caches.delete(k);
  await db.kvSet('lastBriefing', null);
  location.replace(location.pathname + '?r=' + Date.now());
});

// L'onglet MRC occupe toute la hauteur restante de l'écran.
function fitMrc() {
  const f = document.querySelector('#mrcFrame');
  if (f && document.body.classList.contains('mrcOn')) f.style.height = Math.max(300, innerHeight - f.getBoundingClientRect().top) + 'px';
}
addEventListener('resize', fitMrc);
addEventListener('orientationchange', () => setTimeout(fitMrc, 300));

// --- Fiche info : cours résumés et doc perso (stockés sur l'appareil, jamais en ligne) ------
let ficheTheme = localStorage.getItem('ficheThemeSel') || 'Toutes';
const textOf = async (file) => {
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return pdfToText(file, (n, t) => { $('#ficheStatus').textContent = `Indexation ${file.name} : page ${n}/${t}`; });
  if (/^image\//.test(file.type)) return [file.name];
  const raw = await file.text();
  const txt = /\.html?$/i.test(file.name) ? new DOMParser().parseFromString(raw, 'text/html').body.textContent : raw;
  return [txt.replace(/\s+\n/g, '\n')];
};
async function refreshFiches() {
  const all = await db.listDocs('fiche');
  const themes = [...new Set(all.map((d) => d.folder || 'Divers'))].sort();
  if (ficheTheme !== 'Toutes' && !themes.includes(ficheTheme)) ficheTheme = 'Toutes';
  $('#ficheThemes').innerHTML = ['Toutes', ...themes].map((t) => `<button data-ftheme="${esc(t)}" class="${t === ficheTheme ? 'active' : ''}">${esc(t)} <small>${all.filter((d) => t === 'Toutes' || (d.folder || 'Divers') === t).length}</small></button>`).join('');
  $('#ficheThemeList').innerHTML = themes.map((t) => `<option value="${esc(t)}">`).join('');
  if (ficheTheme !== 'Toutes' && !$('#ficheTheme').value) $('#ficheTheme').value = ficheTheme;
  const ord = ficheOrder(), rank = (d) => { const i = ord.indexOf(d.id); return i < 0 ? 1e9 : i; };
  const docs = all.filter((d) => ficheTheme === 'Toutes' || (d.folder || 'Divers') === ficheTheme).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  $('#ficheList').innerHTML = docs.map((d) => thumbs.card(d, { open: 'data-fopen',
    sub: `${d.folder || 'Divers'} · ${d.pages} p. · ${fmtSize(d.size)}`,
    actions: `<button class="del" data-fdel="${d.id}">Supprimer</button>` })).join('')
    || '<li class="muted">Aucune fiche. Choisis un thème puis ajoute tes cours résumés (PDF, images, HTML ou texte).</li>';
  thumbs.hydrate($('#ficheList'));
}
// Checklist : appui long sur une vignette, puis glisser pour la ranger où l'on veut (ordre gardé sur l'appareil).
function ficheOrder() { try { return JSON.parse(localStorage.getItem('ficheOrder') || '[]'); } catch { return []; } }
{
  const list = $('#ficheList');
  let hold = null, drag = null, stopClick = false;
  const cancel = () => { clearTimeout(hold); hold = null; };
  list.addEventListener('pointerdown', (e) => {
    const card = e.target.closest('.tcard');
    if (!card || e.target.closest('.tmore,.tacts')) return;
    const x0 = e.clientX, y0 = e.clientY;
    hold = setTimeout(() => {
      hold = null;
      const r = card.getBoundingClientRect();
      drag = { card, dx: x0 - r.left, dy: y0 - r.top, id: e.pointerId };
      card.classList.add('dragging');
      try { list.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      navigator.vibrate?.(15);
    }, 380);
    const early = (ev) => { if (hold && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 10) cancel(); };
    list.addEventListener('pointermove', early, { once: false });
    setTimeout(() => list.removeEventListener('pointermove', early), 420);
  });
  list.addEventListener('pointermove', (e) => {
    if (!drag) return;
    e.preventDefault();
    const { card } = drag;
    card.style.visibility = 'hidden';
    const under = document.elementFromPoint(e.clientX, e.clientY)?.closest('#ficheList .tcard');
    card.style.visibility = '';
    if (under && under !== card) {
      const r = under.getBoundingClientRect();
      const after = e.clientY > r.bottom - r.height / 3 || (e.clientY > r.top && e.clientX > r.left + r.width / 2);
      list.insertBefore(card, after ? under.nextSibling : under);
    }
    // Défilement automatique près des bords de l'écran.
    if (e.clientY < 90) scrollBy(0, -12); else if (e.clientY > innerHeight - 60) scrollBy(0, 12);
  });
  const end = () => {
    cancel();
    if (!drag) return;
    drag.card.classList.remove('dragging');
    drag = null; stopClick = true; setTimeout(() => { stopClick = false; }, 350);
    const shown = [...list.querySelectorAll('.tcard')].map((c) => c.dataset.tid);
    const rest = ficheOrder().filter((id) => !shown.includes(id));
    localStorage.setItem('ficheOrder', JSON.stringify([...shown, ...rest]));
  };
  // iOS : empêcher le défilement de la page pendant qu'on déplace une vignette.
  list.addEventListener('touchmove', (e) => { if (drag) e.preventDefault(); }, { passive: false });
  list.addEventListener('pointerup', end); list.addEventListener('pointercancel', end);
  list.addEventListener('click', (e) => { if (stopClick) { e.stopPropagation(); e.preventDefault(); } }, true);
  list.addEventListener('contextmenu', (e) => { if (e.target.closest('.tcard')) e.preventDefault(); });
}

document.addEventListener('click', async (e) => {
  const th = e.target.closest('[data-ftheme]');
  if (th) { ficheTheme = th.dataset.ftheme; localStorage.setItem('ficheThemeSel', ficheTheme); $('#ficheTheme').value = ficheTheme === 'Toutes' ? '' : ficheTheme; refreshFiches(); return; }
  const t = e.target.closest('[data-fopen],[data-fdel]');
  if (!t) return;
  if (t.dataset.fopen) openFiche(t.dataset.fopen, t.dataset.page).catch((err) => showError(err, 'Ouvrir'));
  if (t.dataset.fdel && confirm('Supprimer cette fiche de l\'appli ?')) { await db.deleteDoc(t.dataset.fdel); refreshFiches(); }
});
async function openFiche(id, page) {
  const blob = await db.getBlob(id);
  const meta = (await db.listDocs('fiche')).find((d) => d.id === id);
  // Les fichiers texte / Markdown s'ouvrent en texte brut lisible ; le reste avec son type d'origine.
  const typed = /\.(md|txt)$/i.test(meta?.name || '') ? new Blob([await blob.text()], { type: 'text/plain;charset=utf-8' }) : blob;
  await openViewer(typed, meta?.name || 'Fiche', { page });
}
$('#ficheInput').addEventListener('change', async (e) => {
  const files = [...e.target.files];
  const folder = $('#ficheTheme').value.trim() || (ficheTheme !== 'Toutes' ? ficheTheme : 'Divers');
  for (const file of files) {
    try {
      const pages = await textOf(file);
      const id = (crypto.randomUUID && crypto.randomUUID()) || String(Date.now()) + Math.random().toString(16).slice(2);
      await db.addDoc({ id, kind: 'fiche', folder, name: file.name, size: file.size, type: file.type, pages: pages.length, added: Date.now() }, file, pages);
    } catch (err) { $('#ficheStatus').textContent = `Échec sur ${file.name} : ${err.message}`; }
  }
  $('#ficheStatus').textContent = files.length ? `${files.length} fiche(s) ajoutée(s) dans ${folder}.` : '';
  e.target.value = '';
  navigator.storage?.persist?.();
  ficheTheme = folder; localStorage.setItem('ficheThemeSel', folder);
  refreshFiches();
});
let ficheTimer;
$('#ficheSearch').addEventListener('input', (e) => {
  clearTimeout(ficheTimer);
  ficheTimer = setTimeout(async () => {
    const q = e.target.value;
    const hits = await db.search(q, { kind: 'fiche' });
    $('#ficheList').style.display = q.trim().length >= 2 ? 'none' : '';
    $('#ficheResults').innerHTML = hits.map((h) => {
      const s = h.snippet;
      return `<li><div class="grow"><div>${esc(h.doc.name)} · p. ${h.page}</div>
        <div class="sub">…${esc(s.slice(0, h.at))}<mark>${esc(s.slice(h.at, h.at + h.len))}</mark>${esc(s.slice(h.at + h.len))}…</div></div>
        <button data-fopen="${h.doc.id}" data-page="${h.page}">Ouvrir</button></li>`;
    }).join('') || (q.trim().length >= 2 ? '<li class="muted">Aucun résultat.</li>' : '');
  }, 250);
});
refreshFiches();

// Logons CPDLC (Réglages) ; pré-rempli avec les FIR traversées du dernier briefing.
{
  const ta = $('#cpdlcLogons');
  ta.value = localStorage.getItem('cpdlcLogons') || '';
  $('#cpdlcSave').addEventListener('click', () => { localStorage.setItem('cpdlcLogons', ta.value); $('#cpdlcState').textContent = 'Enregistré.'; });
}

// Google Drive : réglages et connexion.
{
  const id = $('#gClientId'), fo = $('#gFolders');
  id.value = drive.clientId(); fo.value = drive.folderNames().join(', ');
  const state = () => { $('#gState').textContent = !drive.clientId() ? 'ID client à renseigner.' : drive.isConnected() ? 'Connecté.' : navigator.onLine ? 'Non connecté.' : 'Hors ligne : Bibliothèque de l\'appareil.'; };
  id.addEventListener('change', () => { localStorage.setItem('gClientId', id.value.trim()); state(); });
  fo.addEventListener('change', () => { localStorage.setItem('gFolders', fo.value); state(); });
  $('#gConnect').addEventListener('click', async () => { try { localStorage.setItem('gClientId', id.value.trim()); await drive.connect(); } catch (err) { showError(err, 'Google Drive'); } state(); });
  $('#gDisconnect').addEventListener('click', () => { drive.disconnect(); state(); });
  state();
}

// --- Synchronisation Drive -> appareil (MRC, Bibliothèque, Fiche info), consultable hors ligne.
{
  const S = sync.syncSets();
  const map = { syMrc: 'mrc', syDocunet: 'docunet', syLido: 'lido', syFiche: 'fiche' };
  for (const [id, k] of Object.entries(map)) {
    $('#' + id).value = S[k];
    $('#' + id).addEventListener('change', () => { const s = sync.syncSets(); s[k] = $('#' + id).value.trim(); sync.saveSyncSets(s); });
  }
  const auto = $('#syAuto');
  auto.checked = localStorage.getItem('syncAuto') !== '0';
  auto.addEventListener('change', () => localStorage.setItem('syncAuto', auto.checked ? '1' : '0'));
}
const syncState = (t) => document.querySelectorAll('.sync-state').forEach((x) => { x.textContent = t; });
function lastSyncText() {
  try {
    const l = JSON.parse(localStorage.getItem('syncLast') || 'null');
    if (!l) return 'Jamais synchronisé.';
    return `Dernière synchro ${new Date(l.at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} : ${l.added} ajouté(s), ${l.updated} mis à jour, ${l.removed} retiré(s), ${l.mrc} carte(s) MRC${l.errors?.length ? ` · ${l.errors.length} erreur(s) : ${l.errors[0]}` : ''}.`;
  } catch { return ''; }
}
syncState(lastSyncText());
window.addEventListener('to2go-syncstate', () => { if (!sync.isRunning()) syncState(lastSyncText()); });
async function runSync({ interactive = false, only } = {}) {
  if (sync.isRunning()) return;
  if (!navigator.onLine) { if (interactive) syncState('Pas de réseau : la synchro se fera au retour du réseau. Tout ce qui est déjà sur l\'appareil reste consultable.'); return; }
  if (!drive.clientId()) { if (interactive) syncState('Renseigne l\'ID client Google dans Réglages pour activer la synchro.'); return; }
  try {
    if (!drive.isConnected()) { if (!interactive) return; await drive.connect(); }
    document.querySelectorAll('.sync-now').forEach((b) => { b.disabled = true; });
    const rep = await sync.syncAll({
      pdfToText, ...(only ? { only } : {}),
      onStep: (t) => syncState('Synchro : ' + t),
      confirmBig: async (bytes, n) => !interactive ? false : confirm(`Première synchronisation : ${n} fichiers, ${fmtSize(bytes)} à télécharger. Continuer ?`),
    });
    syncState(lastSyncText());
    if (rep.mrc || rep.removed) { const f = $('#mrcFrame'); if (f?.src) f.src = 'mrc/index.html?v=' + APP_VERSION + '&r=' + Date.now(); }
    refreshLibrary(); refreshFiches(); if ($('#opslib').classList.contains('active')) opslib.refresh();
  } catch (err) { syncState('Synchro : ' + err.message); }
  finally { document.querySelectorAll('.sync-now').forEach((b) => { b.disabled = false; }); }
}
// data-only="mrc" / "library" / "fiche" : une seule partie ; sans attribut : tout.
document.addEventListener('click', (e) => { const b = e.target.closest('.sync-now'); if (b) runSync({ interactive: true, only: b.dataset.only ? b.dataset.only.split(',') : undefined }); });
const autoSync = () => { if (localStorage.getItem('syncAuto') !== '0') runSync(); };
window.addEventListener('online', autoSync);
setTimeout(autoSync, 4000);
setInterval(autoSync, 30 * 60e3);

// Briefing PNC : cocher les phases où la SIGWX montre de la turbulence (gardé par vol sur l'appareil).
document.addEventListener('click', async (e) => {
  const c = e.target.closest('[data-turb]');
  if (!c) return;
  const key = 'turb:' + c.dataset.turb;
  let man = [];
  try { man = JSON.parse(localStorage.getItem(key) || '[]'); } catch { man = []; }
  man = man.includes(c.dataset.ph) ? man.filter((x) => x !== c.dataset.ph) : [...man, c.dataset.ph];
  localStorage.setItem(key, JSON.stringify(man));
  const y = scrollY;
  const b = await db.kvGet('lastBriefing'); if (b && b.version === 4) renderBriefing(b);
  scrollTo(0, y);
});

// Fuel PPV : saisir le bloc du briefing PPV ; vide = revenir au calcul de l'appli.
document.addEventListener('click', async (e) => {
  const p = e.target.closest('[data-ppvfuel]');
  if (!p) return;
  const key = p.dataset.ppvfuel;
  const txt = prompt(`Fuel bloc du briefing PPV pour ${p.dataset.flight}, en kg (vide = calcul TO2Go) :`, localStorage.getItem(key) || '');
  if (txt == null) return;
  const n = +txt.replace(/[^\d]/g, '');
  if (!txt.trim()) localStorage.removeItem(key);
  else if (n >= 2000 && n <= 20000) localStorage.setItem(key, String(n));
  else { alert('Entre le bloc en kg, par exemple 7300.'); return; }
  const y = scrollY;
  const b = await db.kvGet('lastBriefing'); if (b && b.version === 4) renderBriefing(b);
  scrollTo(0, y);
});

// ATIS : coller le texte copié sur ATIS Guru (gardé 3 h par terrain sur l'appareil).
document.addEventListener('click', async (e) => {
  const p = e.target.closest('[data-atispaste]'), x = e.target.closest('[data-atisclear]');
  if (!p && !x) return;
  const ad = (p || x).dataset.atispaste || (p || x).dataset.atisclear;
  if (x) localStorage.removeItem('atis:' + ad);
  else {
    let txt = '';
    try { txt = await navigator.clipboard.readText(); } catch { txt = ''; }
    if (!txt) txt = prompt(`Colle ici l'ATIS ${ad} copié sur ATIS Guru :`) || '';
    txt = txt.replace(/\s+/g, ' ').trim();
    if (!txt) return;
    localStorage.setItem('atis:' + ad, JSON.stringify({ txt: txt.slice(0, 1500), at: Date.now() }));
  }
  const y = scrollY;
  const b = await db.kvGet('lastBriefing'); if (b && b.version === 4) renderBriefing(b);
  scrollTo(0, y);
});
