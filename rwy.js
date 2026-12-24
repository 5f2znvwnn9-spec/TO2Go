// Piste probable, approche prévue et minima associés pour un terrain.
// Sources : piste OFP, vent du TAF à l'heure utile, pistes OurAirports (data/ap.json),
// NOTAM résumés (pistes fermées, minima non applicables, RVR modifiées), station info (CAT II/III).
// Rien ici ne remplace l'IAC : les minima Cat I affichés sont les minima opérationnels standard.

// Premier vent d'un texte METAR/TAF : { dir, kt, gust } ou null.
export function windOf(s) {
  const m = /\b(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?KT\b/.exec(s || '');
  return m ? { dir: m[1] === 'VRB' ? null : +m[1], kt: +m[2], gust: m[3] ? +m[3] : null } : null;
}

// Vent prévu : dernier vent des groupes de base / BECMG / FM (les TEMPO et PROB sont ignorés).
export function windPlan(txt) {
  const segs = String(txt || '').split(' · ').filter((x) => !/^(TEMPO|PROB)/.test(x));
  let w = null;
  for (const x of segs) w = windOf(x) || w;
  return w;
}

const hw = (dir, kt, hdg) => kt * Math.cos(((dir - hdg) * Math.PI) / 180);

// Traversier le plus fort sur une piste parmi les vents dominants (base / BECMG / FM) du créneau, rafales comprises.
export function worstXw(txt, hdg) {
  let out = null;
  for (const x of String(txt || '').split(' · ').filter((y) => !/^(TEMPO|PROB)/.test(y))) {
    const w = windOf(x);
    if (!w || w.dir == null || hdg == null) continue;
    const kt = w.gust || w.kt, a = ((w.dir - hdg) * Math.PI) / 180, xw = Math.round(Math.abs(kt * Math.sin(a)));
    if (!out || xw > out.xw) out = { xw, hw: Math.round(kt * Math.cos(a)), gust: !!w.gust };
  }
  return out;
}

// Pistes fermées d'après les lignes NOTAM (« RWY 06/24 fermée »).
function closedRwys(lines) {
  const out = new Set();
  for (const t of lines) for (const m of t.matchAll(/RWY ((?:\d{2}[LRC]?\/\d{2}[LRC]?)(?:, \d{2}[LRC]?\/\d{2}[LRC]?)*) fermée/g)) m[1].split(/, |\//).forEach((r) => out.add(r));
  return out;
}

// Pistes où les NOTAM rendent l'arrivée impossible : approches suspendues sur ce QFU / cette piste.
function noArrival(lines) {
  const out = new Set();
  for (const t of lines) {
    const m = /approches suspendues (?:QFU|RWY) ([\d, LRC]+)/.exec(t);
    if (m) m[1].split(/,\s*/).forEach((r) => out.add(r.trim()));
  }
  return out;
}

// Orly : pistes par configuration (Wissam, 22/12/2026 : 06/24 rouverte, la 02/20 ne sert plus).
// Face à l'ouest : décollage 24, atterrissage 25. Face à l'est : décollage 07, atterrissage 06.
const ORLY = { W: { dep: '24', arr: '25' }, E: { dep: '07', arr: '06' } };
const orlySide = (r) => (+String(r).slice(0, 2) >= 18 ? 'W' : 'E');

// Roissy : atterrissage sur les pistes extérieures (doublets : 27R / 26L face à l'ouest, 09L / 08R face à l'est).
const CDG_ARR = { W: ['27R', '26L'], E: ['09L', '08R'] };

// Feuille Drive « PPV – Approches AFC des terrains » (CSV) -> { LMML: { 31: 'ILS Cat 1', 05: 'RNP' } }.
// Gardée sur l'appareil seulement : rien de la documentation compagnie dans le dépôt.
export function parseAfc(csv) {
  const rows = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (quoted) { if (c === '"' && csv[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"') quoted = true;
    else if (c === ',') { rows[rows.length - 1].push(cell); cell = ''; }
    else if (c === '\n') { rows[rows.length - 1].push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows[rows.length - 1].push(cell);
  const cols = (rows[0] || []).map((h, i) => [/^QFU \d+$/.test(h.trim()), i]).filter(([ok]) => ok).map(([, i]) => i);
  const out = {};
  for (const r of rows.slice(1)) {
    const ad = (r[0] || '').trim();
    if (!/^[A-Z]{4}$/.test(ad)) continue;
    for (const i of cols) {
      const m = /^(\d{1,2})([LRC]?)$/.exec((r[i] || '').trim()), a = (r[i + 1] || '').trim();
      if (m && a) (out[ad] ||= {})[m[1].padStart(2, '0') + m[2]] = a;
    }
  }
  return out;
}

// Note compagnie de travaux : sans date de fin, ou qui décrit des phases (« PHASE 2 : RWY 06/24 CLSD … FINAL PHASE : … OPN »).
// Elle ne dit pas quelle phase est en cours : une vraie fermeture est aussi publiée par un NOTAM officiel, qui compte.
export const worksNote = (n) => !!n.company && (n.to == null || /\bPHASE \d/.test(n.body || ''));

// Lignes NOTAM utiles au choix de piste entre a et b (ms UTC). À Orly, une fermeture ne compte que si elle est active
// au créneau : les notes compagnie sans date de fin (AOI des travaux, par phases) restent au dossier après la réouverture.
export function rwyLines(ad, list, a = null, b = a) {
  return (list || []).filter((n) => {
    const t = n.line?.txt || '';
    if (ad !== 'LFPO' || !/RWY [^·]*fermée|approches suspendues/.test(t)) return true;
    if (worksNote(n)) return false;
    if (a == null) return true;
    if ((n.from != null && n.from > b) || (n.to != null && n.to < a)) return false;
    const d = /^(\d\d):(\d\d)-(\d\d):(\d\d)Z$/.exec(n.daily || '');
    if (!d) return true;
    const s = +d[1] * 60 + +d[2], e = +d[3] * 60 + +d[4], len = (e - s + 1440) % 1440 || 1440;
    const at = new Date(a), m = at.getUTCHours() * 60 + at.getUTCMinutes();
    return (m - s + 1440) % 1440 <= len || (s - m + 1440) % 1440 <= (b - a) / 60e3;
  }).map((n) => n.line?.txt || '');
}

export function rwyPlan(ad, { ofpRwy = null, wxText = '', cat = [], lines = [], ap = null, arr = true, afc = null } = {}) {
  const rwys = (ap?.[ad]?.[5] || []).filter(([id]) => /^\d{2}[LRC]?$/.test(id));
  const closed = closedRwys(lines);
  if (arr) for (const r of noArrival(lines)) rwys.forEach(([id]) => { if (id === r || id.replace(/[LRC]$/, '') === r) closed.add(id); });
  // AFC : un QFU sans approche n'est pas proposé à l'arrivée.
  const chart = afc?.[ad] || {};
  if (arr) for (const [id, a] of Object.entries(chart)) if (/^Aucune/i.test(a) && rwys.some(([x]) => x !== id && !closed.has(x) && !/^Aucune/i.test(chart[x] || ''))) closed.add(id);
  const open = rwys.filter(([id]) => !closed.has(id));
  const w = windPlan(wxText);
  let wind = null;
  if (w && w.dir != null && w.kt >= 6 && open.length) {
    const best = open.map(([id, hdg]) => ({ id, h: hw(w.dir, w.gust || w.kt, hdg) })).sort((a, b) => b.h - a.h)[0];
    wind = best.id;
  }
  // Piste retenue : celle de l'OFP sauf si le vent la met nettement en vent arrière, ou si un NOTAM la ferme.
  let rwy = ofpRwy && !closed.has(ofpRwy) ? ofpRwy : null, src = 'OFP';
  if (ofpRwy && w && w.dir != null) {
    const r = rwys.find(([id]) => id === ofpRwy);
    if (r && hw(w.dir, w.gust || w.kt, r[1]) < -5 && wind) { rwy = wind; src = 'vent'; }
  }
  if (!rwy && wind) { rwy = wind; src = 'vent'; }
  if (!rwy && open.length) {
    const c3 = cat.find((c) => /CAT III/.test(c));
    const pref = c3 && open.find(([id]) => new RegExp(`\\b${id}\\b`).test(c3));
    rwy = (pref || [...open].sort((a, b) => b[2] - a[2])[0])[0]; src = 'vent faible';
  }
  // Orly : le sens vient de l'OFP (sauf plus de 5 kt arrière), sinon du vent, sinon ouest ; la paire donne la piste.
  if (ad === 'LFPO') {
    const back = (s) => { const r = rwys.find(([id]) => id === ORLY[s].arr); return r && w && w.dir != null ? -hw(w.dir, w.gust || w.kt, r[1]) : 0; };
    let side = ofpRwy ? orlySide(ofpRwy) : 'W';
    if (back(side) > (ofpRwy ? 5 : 2)) side = side === 'W' ? 'E' : 'W';
    const r = ORLY[side][arr ? 'arr' : 'dep'];
    if (!closed.has(r)) {
      src = r === ofpRwy ? 'OFP' : 'orly';
      rwy = r; wind = null;
    }
  }
  if (ad === 'LFPG' && arr && rwy && !ofpRwy) {
    const pair = CDG_ARR[orlySide(rwy)];
    const r = pair.includes(rwy) ? rwy : pair.find((x) => !closed.has(x));
    if (r) { rwy = r; wind = null; }
  }
  if (!rwy) return { lens: Object.fromEntries(rwys.map(([id, , ft]) => [id, ft ? Math.round(ft * 0.3048 / 10) * 10 : null])), rwy: null, src: null, apch: null, minima: [] };
  const num = rwy.replace(/[LRC]$/, '');
  const onRwy = (t) => new RegExp(`RWY [^·]*\\b${num}\\b`).test(t);
  const noLoc = lines.some((t) => /minima LOC/.test(t) && onRwy(t));
  const noRnp = lines.some((t) => /minima RNP/.test(t) && /non applicables/.test(t) && onRwy(t));
  const tempo = lines.some((t) => /approches TEMPO RWY/.test(t) && onRwy(t));
  const cat3 = cat.find((c) => /CAT III/.test(c) && new RegExp(`\\b${num}`).test(c));
  const cat2 = cat.find((c) => /CAT II\b/.test(c) && new RegExp(`\\b${num}`).test(c));
  // ILS / LOC / GP hors service sur cette piste (NOTAM « ILS xxx RWY 25 HS ») : approche de repli.
  const ilsOut = lines.some((t) => /\b(ILS|LOC|GP)\b[^·]*HS/.test(t) && onRwy(t));
  const known = arr && !/^Aucune/i.test(chart[rwy] || '') ? chart[rwy] : null; // approche relevée sur l'AFC
  const apch = known && !(ilsOut && /^(ILS|LOC)/.test(known))
    ? `${known}${tempo ? ' (carte TEMPO)' : ''}${noRnp && /^RNP/.test(known) ? ' · RNP non applicable' : ''}`
    : ilsOut
    ? (noRnp ? 'VOR ou visuelle (ILS HS, RNP non applicable)' : 'RNP (ILS HS)')
    : `${cat2 || cat3 ? 'ILS' : 'ILS ou RNP'}${tempo ? ' (carte TEMPO)' : ''}${noLoc || noRnp ? ` · ${[noLoc && 'LOC', noRnp && 'RNP'].filter(Boolean).join(' et ')} non applicables` : ''}`;
  const minima = ['Cat I : DH 200 ft · RVR 550 m (DA sur l\'IAC)'];
  const rvrMod = lines.find((t) => /RVR modifiées/.test(t) && onRwy(t));
  if (rvrMod) { const m = /\(([^)]+)\)/.exec(rvrMod); if (m) minima[0] = `Cat I modifiés NOTAM : ${m[1].replace(/ILS CAT I /, 'ILS ')}`; }
  if (ilsOut) minima.splice(0, minima.length, 'Minima : IAC de l\'approche de repli');
  if (known && !/^ILS/.test(known)) minima.splice(0, minima.length, 'Minima : sur l\'IAC');
  if (cat2 && !ilsOut) minima.push('Cat II : DH 100 ft · RVR 300 m');
  if (cat3 && !ilsOut) { const m = /\[(\d+)'-(\d+)\]/.exec(cat3); minima.push(m ? `Cat III : DH ${m[1]} ft · RVR ${m[2]} m` : 'Cat III disponible'); }
  const lenFt = rwys.find(([id]) => id === rwy)?.[2];
  const lens = Object.fromEntries(rwys.map(([id, , ft]) => [id, ft ? Math.round(ft * 0.3048 / 10) * 10 : null]));
  const hdgR = rwys.find(([id]) => id === rwy)?.[1];
  const hwR = w && w.dir != null && hdgR != null ? hw(w.dir, w.gust || w.kt, hdgR) : null;
  const tl = hwR != null && hwR < -1 ? Math.round(-hwR) : null;
  const len = lenFt ? Math.round(lenFt * 0.3048 / 10) * 10 : null;
  const xw = w && w.dir != null && hdgR != null ? Math.round(Math.abs((w.gust || w.kt) * Math.sin(((w.dir - hdgR) * Math.PI) / 180))) : null;
  const worst = worstXw(wxText, hdgR);
  return { lens, rwy, xw, worst, src: ofpRwy && closed.has(ofpRwy) && src !== 'orly' ? 'notam' : src, ofpClosed: ofpRwy && closed.has(ofpRwy) && src !== 'orly' ? ofpRwy : null, len, tl, wind: wind !== rwy ? wind : null, windTxt: w ? (w.dir == null ? 'VRB' : String(w.dir).padStart(3, '0')) + '/' + w.kt + (w.gust ? 'G' + w.gust : '') : null, apch, minima };
}

// ---------------------------------------------------------------- ATIS collé (prioritaire sur la piste calculée)
export function atisRwy(txt) {
  const t = txt.toUpperCase();
  const arr = /\b(?:ARR(?:IVAL)?|LDG|LANDING)\s*(?:RWY|RUNWAYS?)\s*(?:IN USE\s*)?:?\s*(\d{2}[LRC]?(?:\s*(?:AND|\/|,)\s*\d{2}[LRC]?)*)/.exec(t);
  const dep = /\b(?:DEP(?:ARTURE)?|TKOF|TAKE-?OFF)\s*(?:RWY|RUNWAYS?)\s*(?:IN USE\s*)?:?\s*(\d{2}[LRC]?(?:\s*(?:AND|\/|,)\s*\d{2}[LRC]?)*)/.exec(t);
  const any = /\b(?:RWY|RUNWAY)S?\s*(?:IN USE|IN SERVICE)\s*:?\s*(\d{2}[LRC]?)/.exec(t) || /\bEXPECT\s+\w+\s+(?:Z\s*)?(?:RWY\s*)?(\d{2}[LRC]?)/.exec(t);
  const apch = /\bEXPECT\s+(ILS|RNP|VOR|LOC|NDB|VISUAL)\b(?:\s+[A-Z])?(?:\s+(?:APPROACH|APCH))?\s*(?:FOR\s*)?(?:RWY\s*)?([A-Z]?\s*\d{2}[LRC]?)/.exec(t);
  const letter = /\b(?:INFORMATION|INFO|ATIS)\s+([A-Z])\b/.exec(t);
  return { arr: arr?.[1].replace(/\s+/g, ' '), dep: dep?.[1].replace(/\s+/g, ' '), any: any?.[1], apch: apch ? `${apch[1]} ${apch[2].replace(/\s+/g, '')}` : null, letter: letter?.[1] || null };
}
export function atisFor(ad) {
  try {
    const a = JSON.parse(localStorage.getItem('atis:' + ad) || 'null');
    return a && Date.now() - a.at <= 3 * 3600e3 ? a : null;
  } catch { return null; }
}
// Remplace la piste calculée par celle de l'ATIS collé (DEP pour un départ, approche / ARR sinon).
export function withAtis(ad, plan, dep = false) {
  const a = atisFor(ad);
  if (!a) return plan;
  const r = atisRwy(a.txt);
  const first = (x) => (x ? String(x).split(/\s*(?:AND|\/|,)\s*/)[0].trim() : null);
  const apchRwy = r.apch ? r.apch.split(' ')[1] : null;
  let rwy = dep ? first(r.dep) || first(r.any) : apchRwy || first(r.arr) || first(r.any);
  // Orly : un ATIS qui ne donne que l'autre piste de la paire suffit (ARR 25 -> DEP 24).
  const other = dep ? apchRwy || first(r.arr) : first(r.dep);
  if (!rwy && ad === 'LFPO' && other) rwy = ORLY[orlySide(other)][dep ? 'dep' : 'arr'];
  if (!rwy) return plan;
  const out = { ...(plan || {}), rwy, src: 'ATIS', ofpClosed: null, wind: null };
  out.len = plan?.lens?.[rwy] ?? (plan?.rwy === rwy ? plan.len : null);
  if (!dep && r.apch) out.apch = r.apch.split(' ')[0];
  if (!out.minima) out.minima = [];
  return out;
}
