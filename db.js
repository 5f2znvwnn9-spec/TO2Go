// Stockage local (IndexedDB) : dossiers de vol et bibliothèque de manuels.
const DB_NAME = 'to2go';
const DB_VERSION = 1;
let dbp;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      // Migrations additives uniquement : on ne crée que ce qui manque, on ne supprime jamais
      // les données de la Bibliothèque lors d'une mise à jour de l'appli.
      const db = req.result;
      const has = (n) => db.objectStoreNames.contains(n);
      if (!has('docs')) db.createObjectStore('docs', { keyPath: 'id' });        // métadonnées
      if (!has('blobs')) db.createObjectStore('blobs');                         // id -> Blob du PDF
      if (!has('pages')) db.createObjectStore('pages', { keyPath: ['docId', 'n'] }).createIndex('docId', 'docId');
      if (!has('kv')) db.createObjectStore('kv');                               // divers (dernier briefing…)
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

const done = (tx) => new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
const result = (req) => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

export async function addDoc(meta, blob, pageTexts) {
  const db = await open();
  const tx = db.transaction(['docs', 'blobs', 'pages'], 'readwrite');
  tx.objectStore('docs').put(meta);
  tx.objectStore('blobs').put(blob, meta.id);
  const ps = tx.objectStore('pages');
  pageTexts.forEach((text, i) => ps.put({ docId: meta.id, n: i + 1, text }));
  await done(tx);
}

export async function listDocs(kind) {
  const db = await open();
  const all = await result(db.transaction('docs').objectStore('docs').getAll());
  return all.filter((d) => !kind || d.kind === kind).sort((a, b) => a.name.localeCompare(b.name));
}

export async function getBlob(id) {
  const db = await open();
  return result(db.transaction('blobs').objectStore('blobs').get(id));
}

export async function deleteDoc(id) {
  const db = await open();
  const tx = db.transaction(['docs', 'blobs', 'pages', 'kv'], 'readwrite');
  tx.objectStore('docs').delete(id);
  tx.objectStore('kv').delete('thumb:' + id); // vignette
  tx.objectStore('blobs').delete(id);
  const idx = tx.objectStore('pages').index('docId');
  idx.openKeyCursor(IDBKeyRange.only(id)).onsuccess = (e) => {
    const c = e.target.result;
    if (c) { tx.objectStore('pages').delete(c.primaryKey); c.continue(); }
  };
  await done(tx);
}

// Recherche plein texte simple (sans accents, insensible à la casse).
export const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export async function search(query, { limit = 50, kind = 'library' } = {}) {
  const q = norm(query.trim());
  if (q.length < 2) return [];
  const db = await open();
  const docs = Object.fromEntries((await listDocs()).map((d) => [d.id, d]));
  const out = [];
  await new Promise((resolve, reject) => {
    const req = db.transaction('pages').objectStore('pages').openCursor();
    req.onsuccess = (e) => {
      const c = e.target.result;
      if (!c || out.length >= limit) return resolve();
      const { docId, n, text } = c.value;
      const doc = docs[docId];
      if (doc && doc.kind === kind) {
        const i = norm(text).indexOf(q);
        if (i >= 0) out.push({ doc, page: n, snippet: text.slice(Math.max(0, i - 60), i + q.length + 80), at: i - Math.max(0, i - 60), len: q.length });
      }
      c.continue();
    };
    req.onerror = () => reject(req.error);
  });
  return out;
}

export async function kvGet(k) { const db = await open(); return result(db.transaction('kv').objectStore('kv').get(k)); }
export async function kvSet(k, v) { const db = await open(); const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); await done(tx); }

// Met à jour les métadonnées d'un document (nom, espace) sans toucher au PDF ni à l'index.
export async function updateMeta(meta) { const db = await open(); const tx = db.transaction('docs', 'readwrite'); tx.objectStore('docs').put(meta); await done(tx); }
export async function kvDel(k) { const db = await open(); const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').delete(k); await done(tx); }

// Texte d'une page (OpsLib : date d'application lue sur les premières pages).
export async function pageText(docId, n) { const db = await open(); return (await result(db.transaction('pages').objectStore('pages').get([docId, n])))?.text || ''; }
// Parcourt toutes les pages indexées (recherche OpsLib à plusieurs modes).
export async function scanPages(fn) {
  const db = await open();
  await new Promise((resolve, reject) => {
    const req = db.transaction('pages').objectStore('pages').openCursor();
    req.onsuccess = (e) => { const c = e.target.result; if (!c) return resolve(); if (fn(c.value) === false) return resolve(); c.continue(); };
    req.onerror = () => reject(req.error);
  });
}
