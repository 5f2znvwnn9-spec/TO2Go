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

export function rwyPlan(ad, { ofpRwy = null, wxText = '', cat = [], lines = [], ap = null, arr = true } = {}) {
  const rwys = (ap?.[ad]?.[5] || []).filter(([id]) => /^\d{2}[LRC]?$/.test(id));
  const closed = closedRwys(lines);
  if (arr) for (const r of noArrival(lines)) rwys.forEach(([id]) => { if (id === r || id.replace(/[LRC]$/, '') === r) closed.add(id); });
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
  if (!rwy) return { rwy: null, src: null, apch: null, minima: [] };
  const num = rwy.replace(/[LRC]$/, '');
  const onRwy = (t) => new RegExp(`RWY [^·]*\\b${num}\\b`).test(t);
  const noLoc = lines.some((t) => /minima LOC/.test(t) && onRwy(t));
  const noRnp = lines.some((t) => /minima RNP/.test(t) && /non applicables/.test(t) && onRwy(t));
  const tempo = lines.some((t) => /approches TEMPO RWY/.test(t) && onRwy(t));
  const cat3 = cat.find((c) => /CAT III/.test(c) && new RegExp(`\\b${num}`).test(c));
  const cat2 = cat.find((c) => /CAT II\b/.test(c) && new RegExp(`\\b${num}`).test(c));
  // ILS / LOC / GP hors service sur cette piste (NOTAM « ILS xxx RWY 25 HS ») : approche de repli.
  const ilsOut = lines.some((t) => /\b(ILS|LOC|GP)\b[^·]*HS/.test(t) && onRwy(t));
  const apch = ilsOut
    ? (noRnp ? 'VOR ou visuelle (ILS HS, RNP non applicable)' : 'RNP (ILS HS)')
    : `${cat2 || cat3 ? 'ILS' : 'ILS ou RNP'}${tempo ? ' (carte TEMPO)' : ''}${noLoc || noRnp ? ` · ${[noLoc && 'LOC', noRnp && 'RNP'].filter(Boolean).join(' et ')} non applicables` : ''}`;
  const minima = ['Cat I : DH 200 ft · RVR 550 m (DA sur l\'IAC)'];
  const rvrMod = lines.find((t) => /RVR modifiées/.test(t) && onRwy(t));
  if (rvrMod) { const m = /\(([^)]+)\)/.exec(rvrMod); if (m) minima[0] = `Cat I modifiés NOTAM : ${m[1].replace(/ILS CAT I /, 'ILS ')}`; }
  if (ilsOut) minima.splice(0, minima.length, 'Minima : IAC de l\'approche de repli');
  if (cat2 && !ilsOut) minima.push('Cat II : DH 100 ft · RVR 300 m');
  if (cat3 && !ilsOut) { const m = /\[(\d+)'-(\d+)\]/.exec(cat3); minima.push(m ? `Cat III : DH ${m[1]} ft · RVR ${m[2]} m` : 'Cat III disponible'); }
  const lenFt = rwys.find(([id]) => id === rwy)?.[2];
  const hdgR = rwys.find(([id]) => id === rwy)?.[1];
  const hwR = w && w.dir != null && hdgR != null ? hw(w.dir, w.gust || w.kt, hdgR) : null;
  const tl = hwR != null && hwR < -1 ? Math.round(-hwR) : null;
  const len = lenFt ? Math.round(lenFt * 0.3048 / 10) * 10 : null;
  return { rwy, src: ofpRwy && closed.has(ofpRwy) ? 'notam' : src, ofpClosed: ofpRwy && closed.has(ofpRwy) ? ofpRwy : null, len, tl, wind: wind !== rwy ? wind : null, windTxt: w ? (w.dir == null ? 'VRB' : String(w.dir).padStart(3, '0')) + '/' + w.kt + (w.gust ? 'G' + w.gust : '') : null, apch, minima };
}
