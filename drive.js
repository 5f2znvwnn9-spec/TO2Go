// Google Drive en ligne (lecture seule) : dossiers « Manuel de route », « Accès »…
// Connexion Google Identity Services (jeton d'accès en mémoire, rien n'est envoyé ailleurs que chez Google).
// Hors ligne, l'appli utilise la Bibliothèque de l'appareil.
const SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const API = 'https://www.googleapis.com/drive/v3';
const FOLDER = 'application/vnd.google-apps.folder';

let token = null, tokenExp = 0, tokenClient = null, gisLoading = null;
// Jeton gardé sur l'appareil jusqu'à son expiration (1 h) : la synchro automatique au démarrage n'ouvre pas de fenêtre.
try { const t = JSON.parse(localStorage.getItem('gTok') || 'null'); if (t && t.exp > Date.now()) { token = t.token; tokenExp = t.exp; } } catch { /* rien */ }

// ID client OAuth « Web » de TO2Go (public, lié à l'origine GitHub Pages) ; modifiable dans Réglages.
const DEFAULT_CLIENT_ID = '432481639687-vio4sacm88d8o6dskb9hq09nck3glcut.apps.googleusercontent.com';
export const clientId = () => (localStorage.getItem('gClientId') || '').trim() || DEFAULT_CLIENT_ID;
export const folderNames = () => (localStorage.getItem('gFolders') || 'Manuel de route, Accès').split(',').map((x) => x.trim()).filter(Boolean);
export const isConnected = () => !!token && Date.now() < tokenExp;
export const wasConnected = () => localStorage.getItem('gConnected') === '1';

function loadGis() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  gisLoading ||= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = res; s.onerror = () => { gisLoading = null; rej(new Error('Google inaccessible (pas de réseau ?)')); };
    document.head.appendChild(s);
  });
  return gisLoading;
}

// Ouvre la fenêtre Google (premier usage) ou renouvelle le jeton sans fenêtre si déjà autorisé.
export async function connect({ silent = false } = {}) {
  if (!clientId()) throw new Error('ID client Google à renseigner dans Réglages.');
  if (!navigator.onLine) throw new Error('Pas de réseau.');
  await loadGis();
  return new Promise((resolve, reject) => {
    tokenClient = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId(), scope: SCOPE,
      callback: (r) => {
        if (r.error) return reject(new Error(r.error_description || r.error));
        token = r.access_token; tokenExp = Date.now() + (r.expires_in - 60) * 1000;
        localStorage.setItem('gConnected', '1');
        localStorage.setItem('gTok', JSON.stringify({ token, exp: tokenExp }));
        resolve(true);
      },
      error_callback: (e) => reject(new Error(e?.message || e?.type || 'connexion refusée')),
    });
    tokenClient.requestAccessToken({ prompt: silent ? '' : (wasConnected() ? '' : 'consent') });
  });
}
export function disconnect() {
  if (token && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(token, () => {});
  token = null; tokenExp = 0; localStorage.removeItem('gConnected'); localStorage.removeItem('gTok');
}

async function api(path, params = {}, as = 'json') {
  if (!isConnected()) await connect({ silent: true });
  const u = new URL(API + path);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  const r = await fetch(u, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 401) { token = null; localStorage.removeItem('gTok'); throw new Error('Session Google expirée : reconnecte-toi.'); }
  if (!r.ok) throw new Error(`Google Drive ${r.status}`);
  return as === 'blob' ? r.blob() : r.json();
}
const q = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const FIELDS = 'nextPageToken, files(id, name, mimeType, size, modifiedTime, parents)';

async function listAll(query) {
  const out = [];
  let pageToken = '';
  do {
    const r = await api('/files', { q: query, fields: FIELDS, pageSize: '1000', includeItemsFromAllDrives: 'true', supportsAllDrives: 'true', ...(pageToken ? { pageToken } : {}) });
    out.push(...r.files); pageToken = r.nextPageToken || '';
  } while (pageToken);
  return out;
}

// Arborescence des dossiers choisis : [{ id, name, folder: 'Manuel de route / Italie', mimeType, size }].
let cache = null, cacheAt = 0;
export async function listDocs({ force = false } = {}) {
  if (cache && !force && Date.now() - cacheAt < 10 * 60e3) return cache;
  const roots = [];
  for (const name of folderNames()) roots.push(...(await listAll(`name = '${q(name)}' and mimeType = '${FOLDER}' and trashed = false`)).map((f) => ({ ...f, path: f.name })));
  const out = [];
  let level = roots, depth = 0;
  while (level.length && depth < 4) {
    const next = [];
    for (let i = 0; i < level.length; i += 20) {
      const chunk = level.slice(i, i + 20);
      const kids = await listAll(`(${chunk.map((f) => `'${f.id}' in parents`).join(' or ')}) and trashed = false`);
      for (const k of kids) {
        const parent = chunk.find((f) => k.parents?.includes(f.id));
        const path = parent ? parent.path : '';
        if (k.mimeType === FOLDER) next.push({ ...k, path: `${path} / ${k.name}` });
        else out.push({ id: k.id, name: k.name, mimeType: k.mimeType, size: +k.size || 0, modified: k.modifiedTime, folder: path });
      }
    }
    level = next; depth++;
  }
  cache = out.sort((a, b) => a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name)); cacheAt = Date.now();
  return cache;
}

// Contenu d'un fichier ; un Google Doc / Sheet est exporté en PDF.
export async function getBlob(file) {
  if (/^application\/vnd\.google-apps\./.test(file.mimeType || '')) return api(`/files/${file.id}/export`, { mimeType: 'application/pdf' }, 'blob');
  return api(`/files/${file.id}`, { alt: 'media', supportsAllDrives: 'true' }, 'blob');
}

// Première feuille d'un Google Sheet, trouvé par son titre exact, en CSV (null s'il n'existe pas).
export async function sheetCsv(title) {
  const f = (await listAll(`name = '${q(title)}' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`))[0];
  return f ? (await api(`/files/${f.id}/export`, { mimeType: 'text/csv' }, 'blob')).text() : null;
}

// Recherche plein texte de Google Drive, limitée aux fichiers des dossiers choisis.
export async function search(text) {
  const docs = await listDocs();
  const ids = new Set(docs.map((d) => d.id));
  const r = await api('/files', { q: `fullText contains '${q(text)}' and trashed = false`, fields: FIELDS, pageSize: '100', includeItemsFromAllDrives: 'true', supportsAllDrives: 'true' });
  return r.files.filter((f) => ids.has(f.id)).map((f) => docs.find((d) => d.id === f.id));
}

// --- Synchronisation : un dossier Drive par son nom (espaces ignorés) et toute son arborescence.
export async function findFolder(name) {
  const want = name.trim().toLowerCase();
  const words = want.split(/\s+/).filter(Boolean);
  const hits = await listAll(`${words.map((w) => `name contains '${q(w)}'`).join(' and ')} and mimeType = '${FOLDER}' and trashed = false`);
  return hits.find((f) => f.name.trim().toLowerCase() === want) || null;
}
// Tous les fichiers sous un dossier : [{ id, name, mimeType, size, modified, path: ['MANEX A', 'Chap 1'] }].
export async function listTree(root, maxDepth = 8) {
  const out = [];
  let level = [{ ...root, path: [] }], depth = 0;
  while (level.length && depth < maxDepth) {
    const next = [];
    for (let i = 0; i < level.length; i += 20) {
      const chunk = level.slice(i, i + 20);
      const kids = await listAll(`(${chunk.map((f) => `'${f.id}' in parents`).join(' or ')}) and trashed = false`);
      for (const k of kids) {
        const parent = chunk.find((f) => k.parents?.includes(f.id));
        const path = parent ? parent.path : [];
        if (k.mimeType === FOLDER) next.push({ ...k, path: [...path, k.name.trim()] });
        else out.push({ id: k.id, name: k.name, mimeType: k.mimeType, size: +k.size || 0, modified: k.modifiedTime, path });
      }
    }
    level = next; depth++;
  }
  return out;
}
