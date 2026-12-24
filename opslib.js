// Onglet OpsLib : les manuels rangés par rubrique (OMA, OMB, OMC),
// des « Bureaux » où l'on dépose les pages utiles, une recherche plein texte avec filtres et la visionneuse.
// Tout est lu sur l'appareil (documents synchronisés ou importés dans la Bibliothèque) : fonctionne hors ligne.
import * as db from './db.js?v=0.12.14';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const title = (d) => d.name.replace(/\.(pdf|html?|txt|md)$/i, '').replace(/_/g, ' ');
const uid = () => (crypto.randomUUID && crypto.randomUUID()) || String(Date.now()) + Math.random().toString(16).slice(2);
const lsGet = (k, def) => { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } };
const lsSet = (k, v) => localStorage.setItem(k, JSON.stringify(v));

// Trois rubriques seulement (Wissam 22/12) : OMA, OMB, OMC. Dans l'OMB, seulement les manuels du dossier
// « MANEX B » lui-même (pas le sous-dossier FCOM 0 AIRCRAFT SYSTEMS) : CCTM, EUM, FCOM 1 à 6, FCTM, MEL, MSS, QRH.
export const CATS = ['OMA', 'OMB', 'OMC'];
const OMB_KEEP = /^(CCTM|EUM|FCOM\s*[1-6]\b|FCTM|MEL|MSS|QRH)/i;
const autoCat = (d) => {
  const m = /manex[\s_-]*([abc])\b/i.exec(d.folder || '') || (!d.sync && /manex[\s_-]*([abc])\b/i.exec(d.name));
  if (!m) return null;
  const c = CATS['abc'.indexOf(m[1].toLowerCase())];
  if (c === 'OMB' && (d.sub || !OMB_KEEP.test(title(d)))) return null;
  return c;
};
const OLD_CAT = { 'Manex A Transavia': 'OMA', 'Manex B Transavia': 'OMB', 'Manex C Transavia': 'OMC' };

let opts = { docs: async () => [], open: async () => {} };
let mode = localStorage.getItem('olMode') || 'lib'; // lib | desk | search
let meta = {}; // id -> { cat, date } (choix faits dans le menu ⋯)

async function loadMeta() { meta = (await db.kvGet('opslib:meta')) || {}; }
const saveMeta = () => db.kvSet('opslib:meta', meta);
const catOf = (d) => { const c = meta[d.id]?.cat; return c === 'autres manuels TO' ? null : OLD_CAT[c] || c || autoCat(d); };

// Date d'application lue sur les 3 premières pages (« Applicable le 26/08/2026 », « Effective date 15 OCT 2026 »…).
const MOIS = { jan: 1, janv: 1, fev: 2, feb: 2, mar: 3, mars: 3, avr: 4, apr: 4, mai: 5, may: 5, jun: 6, juin: 6, jul: 7, juil: 7, aou: 8, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const two = (n) => String(n).padStart(2, '0');
function parseDate(t) {
  const s = db.norm(t);
  const re = [
    /(?:applicable|date d'application|en vigueur|effective(?: date)?|valid(?:e|ity)? (?:from|du|le|a compter du))\s*(?:le|du|from|on|a compter du|:)?\s*:?\s*(\d{1,2})[\s/.-]+(\d{1,2}|[a-z]{3,5})\.?[\s/.-]+(\d{2,4})/,
    /(?:revision|rev\.?|edition|ed\.?)\s*(?:n[°o]?\s*)?\d*\s*(?:du|of|dated|-)?\s*:?\s*(\d{1,2})[\s/.-]+(\d{1,2}|[a-z]{3,5})\.?[\s/.-]+(\d{2,4})/,
  ];
  for (const r of re) {
    const m = r.exec(s);
    if (!m) continue;
    const mo = /^\d+$/.test(m[2]) ? +m[2] : MOIS[m[2].slice(0, 4)] || MOIS[m[2].slice(0, 3)];
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    if (mo >= 1 && mo <= 12 && +m[1] >= 1 && +m[1] <= 31 && y > 1990 && y < 2100) return `${two(m[1])}/${two(mo)}/${y}`;
  }
  return null;
}
async function dateOf(d) {
  if (meta[d.id]?.date) return meta[d.id].date;
  const k = 'oldate:' + d.id, st = String(d.driveMod || d.added || '');
  const c = await db.kvGet(k);
  if (c && c.st === st) return c.date;
  let date = null;
  for (let n = 1; n <= Math.min(3, d.pages || 1) && !date; n++) date = parseDate(await db.pageText(d.id, n));
  await db.kvSet(k, { st, date });
  return date;
}

// --- Squelette de l'onglet --------------------------------------------------------------
const ICON = {
  search: '<svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>',
  books: '<svg viewBox="0 0 24 24"><path d="M3 4h4v16H3zM8 6h4v14H8zM13.5 5.2l3.8-1 4 15.5-3.8 1z"/></svg>',
  folder: '<svg viewBox="0 0 24 24"><path d="M3 6.5h6l2 2h10v10.5H3z"/></svg>',
  folderPlus: '<svg viewBox="0 0 24 24"><path d="M3 6.5h6l2 2h10v10.5H3z"/><path d="M15 11.5v5M12.5 14h5"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/></svg>',
  list: '<svg viewBox="0 0 24 24"><path d="M4 6h3v3H4zM4 15h3v3H4zM10 7.5h10M10 16.5h10"/></svg>',
  pen: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M5 7h14M9 7V4.5h6V7M7 7l1 13h8l1-13"/></svg>',
  clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5h-4"/></svg>',
  filter: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5"/><path d="M7 9h10M8.5 12h7M10 15h4"/></svg>',
  sync: '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 0 1-14 5.3M4 12a8 8 0 0 1 14-5.3"/><path d="M18 3v4h-4M6 21v-4h4"/></svg>',
};

function shell() {
  const sec = $('#opslib');
  sec.innerHTML = `<div class="ol-top"></div><div class="ol-body"></div>
    <div class="ol-bottom">
      <button class="ol-b ol-bsearch" data-olmode="search">${ICON.search}<span>Recherche</span></button>
      <div class="ol-seg"><button class="ol-b" data-olmode="lib">${ICON.books}<span>Bibliothèques</span></button><button class="ol-b" data-olmode="desk">${ICON.folder}<span>Bureaux</span></button></div>
      <button class="ol-b ol-bview" data-olview="1">${ICON.eye}<span>Visionneuse</span></button>
    </div>`;
}

export function init(o) {
  opts = { ...opts, ...o };
  shell();
  document.addEventListener('click', onClick);
  $('#opslib').addEventListener('input', onInput);
  $('#opslib').addEventListener('change', onChange);
}

export async function refresh() {
  await loadMeta();
  document.querySelectorAll('#opslib [data-olmode]').forEach((b) => b.classList.toggle('active', b.dataset.olmode === mode));
  if (mode === 'desk') return renderDesk();
  if (mode === 'search') return renderSearch();
  return renderLib();
}

// --- Bibliothèques : une rangée par rubrique, étiquette verticale verte ---------------------------
async function renderLib() {
  $('#opslib .ol-top').innerHTML = `<button class="ol-upd sync-now" data-only="library">${ICON.sync}<span>Mettre à jour</span></button>
    <div class="ol-title">A320neo</div><div class="ol-icons"></div><div class="ol-sync sync-state"></div>`;
  window.dispatchEvent(new Event('to2go-syncstate'));
  const docs = await opts.docs();
  const body = $('#opslib .ol-body');
  if (!docs.length) {
    body.innerHTML = `<p class="ol-empty">Aucun manuel sur l'appareil. Touche « Mettre à jour » pour copier les dossiers Drive « 00 Manex TO » et « 01 DocuNet », ou ajoute des PDF dans Bibliothèque › Docunet.</p>`;
    return;
  }
  const rows = CATS.map((c) => [c, docs.filter((d) => catOf(d) === c).sort((a, b) => title(a).localeCompare(title(b), 'fr', { numeric: true }))]);
  body.innerHTML = rows.map(([c, l]) => `<div class="ol-row"><div class="ol-cat"><span>${esc(c)}</span></div>
    <div class="ol-cards">${l.map((d) => `<div class="ol-card" data-olopen="${esc(d.id)}">
      <div class="ol-chead"><button class="ol-more" data-olmenu="${esc(d.id)}" aria-label="Actions">•••</button></div>
      <div class="ol-cname">${esc(title(d))}</div>
      <div class="ol-cdate" data-oldate="${esc(d.id)}"></div></div>`).join('') || '<div class="ol-none">Aucun manuel</div>'}</div></div>`).join('');
  for (const d of docs) {
    dateOf(d).then((t) => { const el = body.querySelector(`[data-oldate="${CSS.escape(d.id)}"]`); if (el && t) el.innerHTML = `Applicable le<br>${esc(t)}`; }).catch(() => {});
  }
}

// Menu ⋯ d'un manuel.
async function showMenu(btn, id) {
  closeMenu();
  const d = (await opts.docs()).find((x) => x.id === id);
  if (!d) return;
  const m = document.createElement('div');
  m.className = 'ol-menu';
  m.innerHTML = `<div class="ol-mt">${esc(title(d))}</div>
    <button data-olact="open" data-id="${esc(id)}">Ouvrir</button>
    <button data-olact="desk" data-id="${esc(id)}">Déposer sur un bureau</button>
    <button data-olact="date" data-id="${esc(id)}">Date d'application…</button>
    <div class="ol-ml">Rubrique</div>
    ${CATS.map((c) => `<button data-olact="cat" data-id="${esc(id)}" data-cat="${esc(c)}" class="${catOf(d) === c ? 'on' : ''}">${esc(c)}</button>`).join('')}`;
  document.body.appendChild(m);
  const r = btn.getBoundingClientRect();
  m.style.top = Math.min(innerHeight - m.offsetHeight - 8, r.bottom + 4) + 'px';
  m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, r.right - m.offsetWidth)) + 'px';
}
const closeMenu = () => document.querySelectorAll('.ol-menu').forEach((x) => x.remove());

// --- Bureaux : pages déposées pour le vol (ex. « LVO ») --------------------------------------
const desks = () => lsGet('olDesks', []);
const saveDesks = (l) => lsSet('olDesks', l);
let deskId = localStorage.getItem('olDesk') || '';
function curDesk() { const l = desks(); return l.find((x) => x.id === deskId) || l[0] || null; }

async function renderDesk() {
  const dk = curDesk();
  $('#opslib .ol-top').innerHTML = `<div class="ol-left"></div>
    <button class="ol-title ol-pick" data-olact="desks">${esc(dk ? dk.name : 'Bureaux')} <small>▾</small></button>
    <div class="ol-icons"><button data-olact="newdesk" title="Nouveau bureau">${ICON.folderPlus}</button>
      ${dk ? `<button data-olact="rendesk" title="Renommer le bureau">${ICON.pen}</button><button data-olact="deldesk" title="Supprimer le bureau">${ICON.trash}</button>` : ''}</div>`;
  const body = $('#opslib .ol-body');
  if (!dk) { body.innerHTML = '<p class="ol-empty">Aucun bureau. Crée-en un avec l\'icône dossier ＋ (ex. « LVO », « Dégivrage »), puis dépose-y des manuels ou des pages trouvées dans Recherche.</p>'; return; }
  const all = Object.fromEntries((await opts.docs()).map((d) => [d.id, d]));
  const items = dk.items.filter((it) => all[it.docId]);
  body.innerHTML = items.length
    ? `<div class="ol-cards ol-desk">${items.map((it, i) => `<div class="ol-card" data-olopen="${esc(it.docId)}" data-page="${it.page || 1}">
        <div class="ol-chead"><button class="ol-more" data-olact="unpin" data-i="${i}" aria-label="Retirer">✕</button></div>
        <div class="ol-cname">${esc(title(all[it.docId]))}</div>
        <div class="ol-cdate">${it.page > 1 ? `Page ${it.page}` : ''}${it.note ? `<br>${esc(it.note)}` : ''}</div></div>`).join('')}</div>`
    : '<p class="ol-empty">Bureau vierge – aucun document déposé.</p>';
}

async function pickDesk(title) {
  let l = desks();
  if (!l.length) { const n = prompt('Nom du nouveau bureau (ex. LVO) :'); if (!n?.trim()) return null; l = [{ id: uid(), name: n.trim(), items: [] }]; saveDesks(l); return l[0]; }
  const txt = l.map((d, i) => `${i + 1}. ${d.name}`).join('\n');
  const a = prompt(`${title}\n${txt}\n${l.length + 1}. Nouveau bureau…\n\nNuméro :`, String(l.findIndex((d) => d.id === curDesk()?.id) + 1 || 1));
  const i = parseInt(a, 10) - 1;
  if (i === l.length) { const n = prompt('Nom du nouveau bureau :'); if (!n?.trim()) return null; const d = { id: uid(), name: n.trim(), items: [] }; l.push(d); saveDesks(l); return d; }
  return l[i] || null;
}
function pin(docId, page, note) {
  return pickDesk('Déposer sur quel bureau ?').then((d) => {
    if (!d) return;
    const l = desks(), x = l.find((y) => y.id === d.id);
    if (!x.items.some((it) => it.docId === docId && (it.page || 1) === (page || 1))) x.items.push({ docId, page: page || 1, ...(note ? { note } : {}) });
    saveDesks(l);
    toast(`Déposé sur « ${x.name} »`);
  });
}

// --- Recherche : filtres par rubrique / manuel, précision, classement, historique ----------------
let q = '', precision = localStorage.getItem('olPrec') || 'all', classement = localStorage.getItem('olSort') || 'manuel';
let showFilters = innerWidth > 700, openCats = new Set(), lastHits = null, searchSeq = 0;
const excluded = () => new Set(lsGet('olExcl', []));

async function renderSearch() {
  $('#opslib .ol-top').innerHTML = `<div class="ol-left"><button data-olact="filters" title="Filtres" class="${showFilters ? 'on' : ''}">${ICON.filter}</button></div>
    <input type="search" class="ol-q" placeholder="Rechercher" value="${esc(q)}" enterkeyhint="search">
    <div class="ol-icons"><button data-olact="hist" title="Recherches récentes">${ICON.clock}</button></div>`;
  const docs = await opts.docs(), ex = excluded();
  const sel = docs.filter((d) => !ex.has(d.id) && catOf(d));
  const grp = CATS.map((c) => [c, docs.filter((d) => catOf(d) === c)]).filter(([, l]) => l.length);
  const radio = (name, val, cur, label) => `<button data-ol${name}="${val}" class="${cur === val ? 'on' : ''}"><span>${cur === val ? '✓' : ''}</span>${label}</button>`;
  $('#opslib .ol-body').innerHTML = `<div class="ol-search ${showFilters ? '' : 'nofilt'}">
    <aside class="ol-filters">
      <h3>Filtres</h3>
      <div class="ol-fl">DOMAINE DE RECHERCHE <b>A320neo</b></div>
      <div class="ol-box">${grp.map(([c, l]) => {
        const n = l.filter((d) => !ex.has(d.id)).length;
        return `<div class="ol-fcat"><label><input type="checkbox" data-olcat="${esc(c)}" ${n === l.length ? 'checked' : ''} ${n && n < l.length ? 'data-partial="1"' : ''}><span class="ol-n">${n}/${l.length}</span> ${esc(c)}</label>
          <button class="ol-chev" data-olact="opencat" data-cat="${esc(c)}">${openCats.has(c) ? '⌄' : '›'}</button></div>
          ${openCats.has(c) ? `<div class="ol-fdocs">${l.map((d) => `<label><input type="checkbox" data-oldoc="${esc(d.id)}" ${ex.has(d.id) ? '' : 'checked'}> ${esc(title(d))}</label>`).join('')}</div>` : ''}`;
      }).join('') || '<div class="ol-none">Aucun manuel</div>'}</div>
      <div class="ol-fl">PRÉCISION</div>
      <div class="ol-box ol-radio">${radio('prec', 'all', precision, 'Tous les mots')}${radio('prec', 'any', precision, 'Au moins un mot')}${radio('prec', 'exact', precision, 'Suite exacte de mots')}</div>
      <div class="ol-fl">CLASSEMENT</div>
      <div class="ol-box ol-radio">${radio('sort', 'manuel', classement, 'Par manuel')}${radio('sort', 'score', classement, 'Par pertinence')}</div>
    </aside>
    <div class="ol-results"><div class="ol-rhead"><b>A320neo</b><span class="ol-count">${lastHits ? '' : `0/0 résultat(s) dans 0/${sel.length} manuel(s) sélectionné(s)`}</span></div><div class="ol-rlist"></div></div>
  </div>`;
  $('#opslib .ol-body').querySelectorAll('[data-partial]').forEach((x) => { x.indeterminate = true; });
  if (q.trim().length >= 2) runSearch(); else $('#opslib .ol-count').textContent = `0/0 résultat(s) dans 0/${sel.length} manuel(s) sélectionné(s)`;
}

async function runSearch() {
  const seq = ++searchSeq;
  const docs = await opts.docs(), ex = excluded();
  const sel = Object.fromEntries(docs.filter((d) => !ex.has(d.id) && catOf(d)).map((d) => [d.id, d]));
  const nq = db.norm(q.trim()).replace(/\s+/g, ' ');
  const words = nq.split(' ').filter((w) => w.length >= 2);
  const out = $('#opslib .ol-rlist'), cnt = $('#opslib .ol-count');
  if (!out || !words.length) return;
  out.innerHTML = '<p class="ol-empty">Recherche…</p>';
  const hits = [];
  const MAX = 400;
  await db.scanPages(({ docId, n, text }) => {
    if (seq !== searchSeq) return false;
    if (!sel[docId]) return;
    const t = db.norm(text);
    let score = 0, first = -1, len = 0;
    if (precision === 'exact') {
      for (let i = t.indexOf(nq); i >= 0; i = t.indexOf(nq, i + 1)) { if (first < 0) first = i; score++; }
      len = nq.length;
    } else {
      let ok = precision === 'all';
      for (const w of words) {
        let c = 0;
        for (let i = t.indexOf(w); i >= 0; i = t.indexOf(w, i + 1)) { if (first < 0 || i < first) { first = i; len = w.length; } c++; }
        score += c;
        if (precision === 'all' && !c) { ok = false; break; }
        if (precision === 'any' && c) ok = true;
      }
      if (!ok) score = 0;
    }
    if (score > 0) hits.push({ docId, n, score, snip: text.slice(Math.max(0, first - 70), first + len + 110), at: first - Math.max(0, first - 70), len });
    if (hits.length >= MAX) return false;
  });
  if (seq !== searchSeq) return;
  lastHits = hits;
  const nDocs = new Set(hits.map((h) => h.docId)).size;
  cnt.textContent = `${hits.length}${hits.length >= MAX ? '+' : ''} résultat(s) dans ${nDocs}/${Object.keys(sel).length} manuel(s) sélectionné(s)`;
  const line = (h) => `<div class="ol-hit" data-olopen="${esc(h.docId)}" data-page="${h.n}">
      <div class="ol-hmeta"><b>${esc(title(sel[h.docId]))}</b> · p. ${h.n}${classement === 'score' ? ` · ${h.score}×` : ''}
        <button class="ol-pin" data-olact="pinhit" data-id="${esc(h.docId)}" data-page="${h.n}" title="Déposer sur un bureau">📌</button></div>
      <div class="ol-snip">…${esc(h.snip.slice(0, h.at))}<mark>${esc(h.snip.slice(h.at, h.at + h.len))}</mark>${esc(h.snip.slice(h.at + h.len))}…</div></div>`;
  if (!hits.length) { out.innerHTML = '<p class="ol-empty">Aucun résultat dans les manuels sélectionnés.</p>'; return; }
  if (classement === 'score') { out.innerHTML = hits.sort((a, b) => b.score - a.score).map(line).join(''); return; }
  const by = {};
  hits.forEach((h) => (by[h.docId] ||= []).push(h));
  out.innerHTML = Object.entries(by).sort((a, b) => CATS.indexOf(catOf(sel[a[0]])) - CATS.indexOf(catOf(sel[b[0]])) || title(sel[a[0]]).localeCompare(title(sel[b[0]])))
    .map(([id, l]) => `<details class="ol-grp" open><summary>${esc(title(sel[id]))} <small>${esc(catOf(sel[id]))} · ${l.length}</small></summary>${l.sort((a, b) => a.n - b.n).map(line).join('')}</details>`).join('');
}
function remember(s) {
  s = s.trim(); if (s.length < 2) return;
  lsSet('olHist', [s, ...lsGet('olHist', []).filter((x) => x !== s)].slice(0, 15));
}

// --- Événements ----------------------------------------------------------------------------------
let searchTimer;
function onInput(e) {
  if (!e.target.matches('.ol-q')) return;
  q = e.target.value; lastHits = null;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { if (q.trim().length >= 2) runSearch(); }, 300);
}
async function onChange(e) {
  const t = e.target;
  if (t.matches('.ol-q')) { remember(t.value); return; }
  const ex = excluded();
  if (t.dataset.olcat) {
    const ids = (await opts.docs()).filter((d) => catOf(d) === t.dataset.olcat).map((d) => d.id);
    ids.forEach((id) => (t.checked ? ex.delete(id) : ex.add(id)));
  } else if (t.dataset.oldoc) t.checked ? ex.delete(t.dataset.oldoc) : ex.add(t.dataset.oldoc);
  else return;
  lsSet('olExcl', [...ex]);
  renderSearch();
}

async function onClick(e) {
  const inMenu = e.target.closest('.ol-menu');
  if (!inMenu && !e.target.closest('[data-olmenu]')) closeMenu();
  const t = e.target.closest('[data-olmode],[data-olview],[data-olmenu],[data-olact],[data-olprec],[data-olsort],[data-olopen]');
  if (!t || !(t.closest('#opslib') || inMenu)) return;
  if (t.dataset.olmode) { mode = t.dataset.olmode; localStorage.setItem('olMode', mode); return refresh(); }
  if (t.dataset.olview) {
    const l = lsGet('olLast', null);
    if (!l) return toast('Ouvre d\'abord un manuel : la visionneuse le rouvrira ici.');
    return opts.open(l.id, l.page);
  }
  if (t.dataset.olmenu) { e.stopPropagation(); return showMenu(t, t.dataset.olmenu); }
  if (t.dataset.olprec) { precision = t.dataset.olprec; localStorage.setItem('olPrec', precision); lastHits = null; return renderSearch(); }
  if (t.dataset.olsort) { classement = t.dataset.olsort; localStorage.setItem('olSort', classement); lastHits = null; return renderSearch(); }
  const a = t.dataset.olact;
  if (a) {
    e.stopPropagation();
    const id = t.dataset.id;
    if (a === 'open') { closeMenu(); return openDoc(id, 1); }
    if (a === 'desk') { closeMenu(); return pin(id, 1); }
    if (a === 'date') {
      closeMenu();
      const cur = meta[id]?.date || (await db.kvGet('oldate:' + id))?.date || '';
      const v = prompt('Date d\'application (jj/mm/aaaa), vide pour la date lue dans le manuel :', cur);
      if (v === null) return;
      meta[id] = { ...meta[id], date: v.trim() || undefined }; await saveMeta(); return refresh();
    }
    if (a === 'cat') { closeMenu(); meta[id] = { ...meta[id], cat: t.dataset.cat }; await saveMeta(); return refresh(); }
    if (a === 'pinhit') return pin(id, +t.dataset.page);
    if (a === 'newdesk') { const n = prompt('Nom du nouveau bureau (ex. LVO) :'); if (!n?.trim()) return; const d = { id: uid(), name: n.trim(), items: [] }; saveDesks([...desks(), d]); deskId = d.id; localStorage.setItem('olDesk', deskId); return renderDesk(); }
    if (a === 'desks') { const d = await pickDesk('Ouvrir quel bureau ?'); if (d) { deskId = d.id; localStorage.setItem('olDesk', deskId); } return renderDesk(); }
    if (a === 'rendesk') { const dk = curDesk(); const n = prompt('Nouveau nom du bureau :', dk.name); if (!n?.trim()) return; saveDesks(desks().map((x) => (x.id === dk.id ? { ...x, name: n.trim() } : x))); return renderDesk(); }
    if (a === 'deldesk') { const dk = curDesk(); if (!confirm(`Supprimer le bureau « ${dk.name} » ? Les manuels restent dans l'appli.`)) return; saveDesks(desks().filter((x) => x.id !== dk.id)); deskId = ''; return renderDesk(); }
    if (a === 'unpin') { const l = desks(), dk = l.find((x) => x.id === curDesk().id); dk.items.splice(+t.dataset.i, 1); saveDesks(l); return renderDesk(); }
    if (a === 'filters') { showFilters = !showFilters; return renderSearch(); }
    if (a === 'opencat') { const c = t.dataset.cat; openCats.has(c) ? openCats.delete(c) : openCats.add(c); return renderSearch(); }
    if (a === 'hist') {
      const h = lsGet('olHist', []);
      if (!h.length) return toast('Pas encore de recherche récente.');
      const v = prompt(`Recherches récentes :\n${h.map((x, i) => `${i + 1}. ${x}`).join('\n')}\n\nNuméro :`, '1');
      const s = h[parseInt(v, 10) - 1]; if (!s) return;
      q = s; lastHits = null; return renderSearch();
    }
    return;
  }
  if (t.dataset.olopen) { if (q.trim()) remember(q); return openDoc(t.dataset.olopen, +t.dataset.page || 1); }
}
function openDoc(id, page) { lsSet('olLast', { id, page }); return opts.open(id, page); }

function toast(msg) {
  const el = document.createElement('div');
  el.className = 'ol-toast'; el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}
