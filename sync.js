// Synchronisation Google Drive -> appareil (copie hors ligne, mise à jour incrémentale).
//   MRC          <- « 02 Lido » : cartes « OACI_MRC » / « OACI_STAR » (image) + « OACI_MRC_calage.json »
//   Bibliothèque <- « 00 Manex TO », « 01 DocuNet » (espace Docunet), « 02 Lido » (espace Lido, fiches AOI…)
//   Fiche info   <- « 04 Fiches »
// Seuls les fichiers nouveaux ou modifiés sur le Drive sont téléchargés ; un fichier supprimé du Drive
// est retiré de l'appareil (uniquement ceux venus de la synchro, jamais les imports manuels).
import * as drive from './drive.js?v=0.12.18';
import * as db from './db.js?v=0.12.18';
import { parseAfc } from './rwy.js?v=0.12.18';

// Approches par QFU, relevées dans la feuille du projet PPV : copie sur l'appareil (kv « afc »), lue par l'analyse.
const AFC_SHEET = 'PPV – Approches AFC des terrains';
export async function syncAfc() {
  const csv = await drive.sheetCsv(AFC_SHEET);
  const afc = csv ? parseAfc(csv) : {};
  if (Object.keys(afc).length) await db.kvSet('afc', afc);
}

export const DEFAULT_SETS = {
  mrc: '02 Lido',
  docunet: '00 Manex TO, 01 DocuNet',
  lido: '02 Lido',
  fiche: '04 Fiches',
};
export function syncSets() {
  let s = {};
  try { s = JSON.parse(localStorage.getItem('syncSets') || '{}'); } catch { /* défaut */ }
  return { ...DEFAULT_SETS, ...s };
}
export const saveSyncSets = (s) => localStorage.setItem('syncSets', JSON.stringify(s));
const names = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);

const KEEP = /^(application\/pdf|image\/|text\/plain|text\/html|application\/vnd\.google-apps\.(document|spreadsheet|presentation))/;
const isCalage = (f) => /calage\.json$/i.test(f.name) || f.mimeType === 'application/json';
const chartKey = (name) => { const m = /^([A-Z]{4}|ALPES)[\s_-]+(MRC|STAR)(?![a-z0-9])(.*?)(?:\.[a-z0-9]+)?$/i.exec(name.trim()); return m ? { icao: m[1].toUpperCase(), type: m[2].toUpperCase(), base: name.replace(/\.[a-z0-9]+$/i, '').trim() } : null; };

// « LFPO_MRC_calage.json » ou « LFPO MRC - calage.json » -> « LFPO_MRC » / « LFPO MRC ».
const calBase = (name) => name.replace(/[\s_-]*calage\.json$/i, '').replace(/\.json$/i, '').trim().toUpperCase();
// Calages possibles pour une carte : même nom, dans son dossier ou un dossier parent, du plus proche au plus lointain.
// Un même terrain peut avoir plusieurs captures (une par dossier « Lido JJMMMAAAA ») : on ne mélange pas leurs calages.
export function calagesFor(f, cals) {
  const base = chartKey(f.name).base.toUpperCase(), dir = f.path || [];
  return cals.filter((j) => calBase(j.name) === base && (j.path || []).length <= dir.length && (j.path || []).every((s, i) => s === dir[i]))
    .sort((a, b) => (b.path || []).length - (a.path || []).length);
}
// Le calage ne vaut que pour le même cadrage : même rapport largeur / hauteur (à 0,2 % près), quelle que soit la taille.
export const sameFrame = (data, w, h) => !data?.w || !data?.h || (h > 0 && Math.abs((w / data.w) / (h / data.h) - 1) < 0.002);

// --- Base de l'appli MRC (même origine) : IndexedDB « gpscarte », magasin « charts ».
function mrcDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('gpscarte', 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('charts')) r.result.createObjectStore('charts', { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
const tx = (d, mode, fn) => new Promise((res, rej) => { const t = d.transaction('charts', mode); const out = fn(t.objectStore('charts')); t.oncomplete = () => res(out?.result ?? out); t.onerror = () => rej(t.error); });

async function imgSize(blob) {
  try { const b = await createImageBitmap(blob); const s = { w: b.width, h: b.height }; b.close?.(); return s; }
  catch { return new Promise((res) => { const u = URL.createObjectURL(blob); const i = new Image(); i.onload = () => { URL.revokeObjectURL(u); res({ w: i.naturalWidth, h: i.naturalHeight }); }; i.onerror = () => res({ w: 0, h: 0 }); i.src = u; }); }
}

let running = null;
export const isRunning = () => !!running;

// onStep(texte) pour la progression ; pdfToText(fichier) pour indexer les PDF (recherche hors ligne).
// only : parties à synchroniser, parmi 'mrc', 'library', 'fiche' (toutes par défaut).
export function syncAll({ onStep = () => {}, pdfToText, confirmBig, only = ['mrc', 'library', 'fiche'] } = {}) {
  running ||= run({ onStep, pdfToText, confirmBig, only }).finally(() => { running = null; });
  return running;
}

async function run({ onStep, pdfToText, confirmBig, only }) {
  const sets = syncSets();
  const rep = { added: 0, updated: 0, removed: 0, mrc: 0, skipped: 0, errors: [] };
  const trees = new Map();
  try { await syncAfc(); } catch (err) { rep.errors.push(`Approches AFC : ${err.message}`); }
  const tree = async (name) => {
    if (!trees.has(name)) {
      onStep(`Lecture du dossier « ${name} »…`);
      const f = await drive.findFolder(name);
      trees.set(name, f ? { root: f, files: await drive.listTree(f) } : null);
      if (!f) rep.errors.push(`Dossier « ${name} » introuvable sur le Drive`);
    }
    return trees.get(name);
  };

  // 1. Plan : fichiers voulus par espace.
  const want = []; // { f, kind, source, folder, sync }
  for (const [source, kind] of [['docunet', 'library'], ['lido', 'library'], ['fiche', 'fiche']].filter(([, k]) => only.includes(k))) {
    for (const name of names(sets[source])) {
      const t = await tree(name); if (!t) continue;
      for (const f of t.files) {
        if (!KEEP.test(f.mimeType) || isCalage(f)) continue;
        const bare = name.replace(/^\d+\s+/, '').toLowerCase();
        const segs = f.path[0]?.toLowerCase() === bare && f.path.length > 1 ? f.path.slice(1) : f.path;
        const folder = segs[0] || (kind === 'fiche' ? 'Divers' : name.replace(/^\d+\s+/, ''));
        want.push({ f, kind, source: kind === 'library' ? source : undefined, folder, sub: segs.slice(1).join('/'), sync: `${source}:${name}` });
      }
    }
  }
  const local = (await db.listDocs()).filter((d) => d.sync && only.includes(d.kind));
  const byKey = new Map(local.map((d) => [d.id, d]));
  const todo = want.filter((w) => { const d = byKey.get(docId(w)); return !d || d.driveMod !== w.f.modified || d.folder !== w.folder || (d.sub ?? null) !== w.sub; });
  const bytes = todo.reduce((a, w) => a + (w.f.size || 0), 0);
  if (bytes > 500e6 && confirmBig && !(await confirmBig(bytes, todo.length))) throw new Error('Synchronisation annulée.');
  navigator.storage?.persist?.().catch(() => {});

  // 2. Téléchargements (bibliothèque et fiches).
  let i = 0;
  for (const w of todo) {
    i++;
    onStep(`${i}/${todo.length} · ${w.f.name}`);
    try {
      const old = byKey.get(docId(w));
      if (old && old.driveMod === w.f.modified) { await db.updateMeta({ ...old, folder: w.folder, sub: w.sub }); continue; }
      const blob = await drive.getBlob(w.f);
      const isPdf = blob.type === 'application/pdf' || /\.pdf$/i.test(w.f.name) || /google-apps/.test(w.f.mimeType);
      const name = /google-apps/.test(w.f.mimeType) ? `${w.f.name}.pdf` : w.f.name;
      const file = new File([blob], name, { type: isPdf ? 'application/pdf' : blob.type });
      let pages = [];
      if (isPdf && pdfToText) { try { pages = await pdfToText(file, () => {}); } catch { pages = []; } }
      else if (/html|text\/plain/.test(blob.type) || /\.(html?|txt|md)$/i.test(name)) {
        const raw = await blob.text();
        pages = [/html/.test(blob.type) || /\.html?$/i.test(name) ? new DOMParser().parseFromString(raw, 'text/html').body.textContent : raw];
      }
      if (old) await db.deleteDoc(old.id);
      await db.addDoc({ id: docId(w), kind: w.kind, ...(w.source ? { source: w.source } : {}), folder: w.folder, sub: w.sub, name, size: file.size, pages: pages.length, added: Date.now(), driveId: w.f.id, driveMod: w.f.modified, sync: w.sync }, file, pages);
      if (old) rep.updated++; else rep.added++;
    } catch (err) { rep.errors.push(`${w.f.name} : ${err.message}`); }
  }
  // 3. Fichiers retirés du Drive (seulement les espaces relus sans erreur).
  const wanted = new Set(want.map(docId));
  const readOk = (s) => trees.get(s.split(':').slice(1).join(':'));
  for (const d of local) if (!wanted.has(d.id) && readOk(d.sync)) { await db.deleteDoc(d.id); rep.removed++; }

  // 4. MRC : cartes calées pour l'onglet MRC.
  for (const name of only.includes('mrc') ? names(sets.mrc) : []) {
    const t = await tree(name); if (!t) continue;
    rep.mrc += await syncMrc(t.files, onStep, rep);
  }
  localStorage.setItem('syncLast', JSON.stringify({ at: Date.now(), ...rep, errors: rep.errors.slice(0, 5) }));
  return rep;
}
const docId = (w) => `s-${w.kind === 'fiche' ? 'f' : w.source[0]}-${w.f.id}`;

async function syncMrc(files, onStep, rep) {
  const charts = files.filter((f) => /^image\//.test(f.mimeType) && chartKey(f.name));
  const cals = files.filter(isCalage);
  const d = await mrcDb();
  const all = await tx(d, 'readonly', (s) => s.getAll());
  const mine = new Map(all.filter((c) => c.syncId).map((c) => [c.syncId, c]));
  let n = 0;
  const stamp = (f, js) => `${f.modified}|${js.map((j) => `${j.id}:${j.modified}`).join(',')}`;
  const mrcs = charts.filter((f) => chartKey(f.name).type === 'MRC'), stars = charts.filter((f) => chartKey(f.name).type === 'STAR');
  const loadCal = async (js, w, h) => {
    for (const j of js) {
      const data = JSON.parse(await (await drive.getBlob(j)).text());
      if (sameFrame(data, w, h)) return data;
    }
    return null;
  };
  const ptsFor = (data, w, h) => (data?.points || data?.pts || []).map((p) => ({ label: p.label, lat: +p.lat, lon: +p.lon, px: +p.px * (data.w ? w / data.w : 1), py: +p.py * (data.h ? h / data.h : 1) })).filter((p) => isFinite(p.lat) && isFinite(p.px));
  // Sans calage sur le Drive, un calage fait à la main sur l'appareil est conservé.
  const ptsOf = (data, w, h, old) => (!data && old?.w === w && old?.h === h && old.pts) || ptsFor(data, w, h);
  const keep = new Set();
  for (const f of mrcs) {
    const k = chartKey(f.name); keep.add('mrc:' + f.id);
    const old = mine.get('mrc:' + f.id);
    const js = calagesFor(f, cals);
    if (old && old.syncStamp === stamp(f, js)) continue;
    onStep(`MRC · ${k.base}`);
    try {
      const blob = await drive.getBlob(f); const { w, h } = await imgSize(blob);
      const data = await loadCal(js, w, h);
      const c = { ...(old || {}), id: old?.id || 'g' + f.id, syncId: 'mrc:' + f.id, syncStamp: stamp(f, js), name: data?.carte || data?.name || k.base, blob, w, h, pts: ptsOf(data, w, h, old), created: old?.created || Date.parse(f.modified) || Date.now(), preset: !!data };
      await tx(d, 'readwrite', (s) => s.put(c)); n++;
    } catch (err) { rep.errors.push(`MRC ${f.name} : ${err.message}`); }
  }
  // STAR : rattachée à la carte MRC du même terrain (liste « STAR » de l'onglet MRC).
  const now = await tx(d, 'readonly', (s) => s.getAll());
  for (const f of stars) {
    const k = chartKey(f.name); keep.add('star:' + f.id);
    const host = now.find((c) => c.syncId?.startsWith('mrc:') && String(c.name).toUpperCase().startsWith(k.icao))
      || now.find((c) => String(c.name).toUpperCase().startsWith(k.icao));
    if (!host) { rep.skipped++; continue; }
    const js = calagesFor(f, cals);
    const prev = (host.stars || []).find((s) => s.syncId === 'star:' + f.id);
    if (prev && prev.syncStamp === stamp(f, js)) continue;
    onStep(`STAR · ${k.base}`);
    try {
      const blob = await drive.getBlob(f); const { w, h } = await imgSize(blob);
      const data = await loadCal(js, w, h);
      const s = { ...(prev || {}), id: prev?.id || 's' + f.id, syncId: 'star:' + f.id, syncStamp: stamp(f, js), name: data?.carte || data?.name || k.base, blob, w, h, pts: ptsOf(data, w, h, prev), er: prev?.er || [] };
      host.stars = [s, ...(host.stars || []).filter((x) => x.syncId !== s.syncId)];
      await tx(d, 'readwrite', (st) => st.put(host)); n++;
    } catch (err) { rep.errors.push(`STAR ${f.name} : ${err.message}`); }
  }
  // Cartes et STAR retirées du Drive.
  for (const c of await tx(d, 'readonly', (s) => s.getAll())) {
    if (c.syncId && !keep.has(c.syncId)) { await tx(d, 'readwrite', (s) => s.delete(c.id)); rep.removed++; continue; }
    const st = (c.stars || []).filter((s) => !s.syncId || keep.has(s.syncId));
    if (c.stars && st.length !== c.stars.length) { c.stars = st; await tx(d, 'readwrite', (s) => s.put(c)); rep.removed++; }
  }
  d.close();
  return n;
}
