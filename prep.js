// Préparation des vols au format des briefings PPV (Beyrouth, Djerba, Lisbonne).
// Entrée : un ou plusieurs dossiers AvioBook (un leg par dossier, par ex. aller + retour).
import * as AB from './aviobook.js?v=0.7.0';
import { tafWindow, hazardsOf, metarTemp, AIRPORT_NAMES } from './briefing.js?v=0.7.0';

const H = 3600e3;
const MIN = 60e3;
const uniq = (a) => [...new Set(a)];
const monthMin = (ts) => (ts == null ? null : new Date(ts).getUTCDate() * 1440 + new Date(ts).getUTCHours() * 60 + new Date(ts).getUTCMinutes());

// Fuseaux horaires par préfixe OACI, pour les heures locales.
const TZ = {
  LF: 'Europe/Paris', LP: 'Europe/Lisbon', GC: 'Atlantic/Canary', LE: 'Europe/Madrid', LI: 'Europe/Rome', LM: 'Europe/Malta',
  GM: 'Africa/Casablanca', DT: 'Africa/Tunis', DA: 'Africa/Algiers', LG: 'Europe/Athens', LT: 'Europe/Istanbul', OL: 'Asia/Beirut',
  HE: 'Africa/Cairo', OJ: 'Asia/Amman', LL: 'Asia/Jerusalem', LC: 'Asia/Nicosia', EB: 'Europe/Brussels', EH: 'Europe/Amsterdam',
  LS: 'Europe/Zurich', LD: 'Europe/Zagreb', ED: 'Europe/Berlin', ET: 'Europe/Berlin', EG: 'Europe/London', EI: 'Europe/Dublin',
  LO: 'Europe/Vienna', LK: 'Europe/Prague', LH: 'Europe/Budapest', LY: 'Europe/Belgrade', LB: 'Europe/Sofia', LR: 'Europe/Bucharest',
  LW: 'Europe/Skopje', LA: 'Europe/Tirane', LQ: 'Europe/Sarajevo', LJ: 'Europe/Ljubljana', LZ: 'Europe/Bratislava', EP: 'Europe/Warsaw',
  EK: 'Europe/Copenhagen', EN: 'Europe/Oslo', ES: 'Europe/Stockholm', EF: 'Europe/Helsinki', BI: 'Atlantic/Reykjavik',
  LX: 'Europe/Gibraltar', GV: 'Atlantic/Cape_Verde', OM: 'Asia/Dubai', OT: 'Asia/Qatar', OE: 'Asia/Riyadh', LU: 'Europe/Chisinau', UK: 'Europe/Kyiv',
};
export const tzOf = (icao) => TZ[icao?.slice(0, 2)] || null;
export function utcOffset(icao, ts) {
  const tz = tzOf(icao);
  if (!tz) return null;
  let s;
  try { s = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'shortOffset' }).formatToParts(new Date(ts)).find((p) => p.type === 'timeZoneName')?.value || ''; } catch { return null; }
  const m = /GMT([+\-]\d+)?(?::(\d\d))?/.exec(s);
  return m ? (m[1] ? +m[1] : 0) + (m[2] ? Math.sign(+m[1]) * +m[2] / 60 : 0) : null;
}
export const fmtLT = (ts, icao = 'LFPO') => (ts == null ? '—' : new Intl.DateTimeFormat('fr-FR', { timeZone: tzOf(icao) || 'UTC', hour: '2-digit', minute: '2-digit' }).format(new Date(ts)));
export const fmtZ = (ts) => (ts == null ? '—' : new Date(ts).toISOString().slice(11, 16) + 'Z');

const CITY = {
  ...AIRPORT_NAMES, LMML: 'Malte', LICC: 'Catane', LICB: 'Comiso', LICJ: 'Palerme', OLBA: 'Beyrouth', LCPH: 'Paphos', LCLK: 'Larnaca',
  DTMB: 'Monastir', DTTJ: 'Djerba', LFPG: 'Roissy',
};

const NOTAM_KEYS = [
  [/\bRWY\b[^.]*\b(CLSD|CLOSED|CLOSURES?)\b|\b(CLSD|CLOSED|CLOSURES?)\b[^.]*\bRWY\b/, 'Piste fermée', 'rwy', 2],
  [/\b(ILS|LOC|GP|GS|VOR|DME|NDB)\b[^.]*\b(U\/S|UNSERVICEABLE|OUT OF SERVICE|NOT AVBL|UNUSABLE)\b/, 'Moyen radio HS', 'navaid', 2],
  [/\bCAT\s?(II|III|I)\b[^.]*\b(NOT AVBL|DOWNGRADED|SUSPENDED)\b|\bDOWNGRADED\b/, 'Catégorie ILS réduite', 'cat', 2],
  [/\b(MINIMA?|MNM|RVR|OCA)\b[^.]*\b(MODIFIED|CHANGED|RAISED|NOT APPLICABLE|NOT AVBL|READ)\b/, 'Minima / RVR modifiés', 'minima', 1],
  [/\bTEMPO (CHARTS?|SIDS?|APCH|PROC)|\b(SID|STAR|APCH|IAP)\b[^.]*\b(SUSPENDED|WITHDRAWN)\b/, 'Procédures TEMPO / suspendues', 'proc', 2],
  [/\b(GPS|GNSS)\b[^.]*\b(JAMMING|INTERFERENCE|UNRELIABLE|OUTAGE|SPOOFING)\b/, 'Brouillage GNSS', 'gnss', 2],
  [/\bEGPWS\b|\bTERR(AIN)? (MODE|FUNCTION)S?\b[^.]*INHIB/, 'EGPWS', 'egpws', 2],
  [/\bLVP\b/, 'LVP', 'lvp', 1],
  [/\b(STRIKE|INDUSTRIAL ACTION)\b/, 'Grève', 'strike', 2],
  [/\bNOT AVBL AS ALTN\b|\bAD\b[^.]*\b(CLSD|CLOSED)\b/, 'Terrain fermé / pas en dégagement', 'ad', 2],
  [/\bFUEL\b[^.]*\b(NOT AVBL|UNAVAILABLE|SHORTAGE|LIMITED)\b/, 'Carburant limité', 'fuel', 2],
  [/\bTWY\b[^.]*\b(CLSD|CLOSED)\b/, 'Taxiway fermé', 'twy', 0],
  [/\b(CRANE|OBST)\w*\b/, 'Obstacle / grue', 'obst', 0],
  [/\bBIRD\w*\b/, 'Péril aviaire', 'bird', 0],
  [/\bLASER\b/, 'Laser', 'laser', 0],
];
const tagNotam = (body) => NOTAM_KEYS.filter(([re]) => re.test(body)).map(([, label, key, w]) => ({ label, key, w }));

// Résumé court d'un NOTAM : la première ligne utile.
function shortNotam(body) {
  const txt = body.replace(/\*{2,}\s*(END OF )?LIDO REMARK\s*\*{2,}|\*{3,}/g, ' ').replace(/\s+/g, ' ').trim();
  return txt.length > 170 ? txt.slice(0, 167) + '…' : txt;
}

const ROLE_ORDER = ['Départ', 'Arrivée', 'Dégagement', 'Dégagement 2', 'Dégagement en route', 'Dégagement décollage', 'Option dégagement', 'En route', 'FIR'];
const best = (a, b) => (ROLE_ORDER.indexOf(a) <= ROLE_ORDER.indexOf(b) ? a : b);

function windowFor(role, leg) {
  const etot = leg.etot ?? leg.std, eta = leg.eta ?? leg.sta;
  switch (role) {
    case 'Départ': return [etot - H, etot + H];
    case 'Arrivée': return [eta - H, eta + H];
    case 'Dégagement': case 'Dégagement 2': case 'Option dégagement': return [eta - 0.5 * H, eta + 1.5 * H];
    case 'Dégagement décollage': return [etot, etot + H];
    default: return [etot, eta];
  }
}

function metarParts(metar) {
  if (!metar) return {};
  const w = /\b(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?KT\b/.exec(metar);
  const q = /\bQ(\d{4})\b/.exec(metar);
  return {
    wind: w ? (w[1] === 'VRB' ? 'variable' : `${w[1]}°/${+w[2]}${w[3] ? ' G' + +w[3] : ''} kt`) : null,
    temp: metarTemp(metar), qnh: q ? +q[1] : null,
  };
}

function wxRow(w, leg) {
  const [a, b] = windowFor(w.role, leg);
  const groups = tafWindow(w.taf, monthMin(a), monthMin(b));
  return {
    ad: w.ad, iata: w.iata, name: CITY[w.ad] || w.name, role: w.role, from: a, to: b,
    metar: w.metar?.replace(new RegExp('^' + w.ad + ' \\d{6}Z '), '') || null,
    metarTime: (/\b\d{2}(\d{4})Z\b/.exec(w.metar || '') || [])[1] || null,
    tafWin: groups.map((g) => (g.kind === 'BASE' ? '' : g.kind + ' ') + g.wx.join(' ')).join(' · ') || null,
    hazards: [...hazardsOf(groups.flatMap((g) => g.wx)).values()],
    hz: hazardsOf(groups.flatMap((g) => g.wx)),
    ...metarParts(w.metar),
    rwy: w.role === 'Départ' ? leg.depRwy : w.role === 'Arrivée' ? leg.arrRwy : null,
    proc: w.role === 'Départ' ? leg.sid : w.role === 'Arrivée' ? leg.star : null,
  };
}

// Carburant proposé : bloc OFP arrondi + attente justifiée par la météo et les NOTAM.
function fuelProposal(leg, destRow, destNotams) {
  const ofp = leg.fuel?.block ?? (+leg.block || null);
  if (!ofp) return null;
  const reasons = [];
  let hold = 0;
  const hz = destRow?.hz || new Map();
  if (hz.has('fg') || hz.has('vis') || hz.has('ceil')) { hold += 10; reasons.push(`plafond bas ou visibilité réduite possibles à ${leg.dest} vers l'ETA`); }
  if (hz.has('ts')) { hold += 10; reasons.push(`orages possibles à ${leg.dest}`); }
  if (destNotams.some((n) => n.tags.some((t) => t.key === 'rwy'))) { hold += 5; reasons.push(`piste fermée à ${leg.dest} (capacité réduite)`); }
  const holdKg = Math.round(hold * 35 / 10) * 10; // ≈ 35 kg/min en attente (A320neo)
  const proposed = Math.ceil((ofp + holdKg) / 100) * 100;
  const text = hold
    ? `OFP ${ofp.toLocaleString('fr-FR')} kg + ≈ ${hold} min d'attente (≈ ${holdKg} kg) : ${reasons.join(', ')}. Arrondi.`
    : `OFP ${ofp.toLocaleString('fr-FR')} kg arrondi. Rien de plus vu la météo et les NOTAM.`;
  return { ofp, proposed, holdMin: hold, text };
}

function buildTem(legs, rowsByLeg, notamsByAd) {
  const tem = [];
  legs.forEach((leg, i) => {
    const rows = rowsByLeg[i];
    const r = (role) => rows.find((x) => x.role === role);
    const dep = r('Départ'), dest = r('Arrivée'), altn = r('Dégagement');
    const lowVis = (x) => x && (x.hz.has('fg') || x.hz.has('vis'));
    const night = leg.eta && isNight(leg.dest, leg.eta);
    if (dest?.hz.has('ts')) tem.push({ level: 'élevé', title: `Orages à ${dest.name || leg.dest}${night ? ', arrivée de nuit' : ''}`, text: `${leg.flight} : radar, vent et windshear à briefer, carburant pour attendre ou dérouter${altn ? ' vers ' + (altn.name || leg.altn) : ''}.` });
    if (lowVis(dest)) tem.push({ level: lowVis(altn) ? 'élevé' : 'modéré', title: `Visibilité réduite à ${dest.name || leg.dest}${lowVis(altn) ? ' et au dégagement' : ''}`, text: `${leg.flight} : ${dest.tafWin}. ${lowVis(altn) ? 'Même masse d\'air au dégagement : en choisir un autre et prévoir l\'attente.' : 'Vérifier la CAT disponible, CDB PF si LVP.'}`, doc: 'LVO' });
    if (dep && (dep.hz.has('ceil') || dep.hz.has('vis') || dep.hz.has('vis1600') || dep.hz.has('fg'))) tem.push({ level: 'modéré', title: `Plafond bas au départ de ${dep.name || leg.dep}`, text: `${leg.flight} : ${dep.tafWin}. Minima de décollage, retour immédiat impossible : dégagement au décollage ?`, doc: 'minima décollage' });
    if (dep && dep.temp != null && dep.temp <= 5 && (dep.hz.has('br') || dep.hz.has('fg') || dep.hz.has('vis1600'))) tem.push({ level: 'temps froid', title: `Givrage au sol à ${dep.name || leg.dep}`, text: `OAT ${dep.temp} °C avec brume : ENG ANTI ICE ON au roulage si visibilité ≤ 1600 m.`, doc: 'temps froid' });
    if (dest?.hz.has('gust')) tem.push({ level: 'faible', title: `Rafales à ${dest.name || leg.dest}`, text: `${dest.tafWin}. Limites de vent traversier.` });
    if (leg.turnMin != null && leg.turnMin <= 50) tem.push({ level: 'modéré', title: `Escale de ${leg.turnMin} min à ${CITY[leg.dest] || leg.dest}`, text: `Avant le ${leg.next?.flight}${leg.turnEtaMin != null && leg.turnEtaMin < leg.turnMin ? ` (${leg.turnEtaMin} min avec l'ETA)` : ''} : préparer le retour en croisière, garder les cross-checks.` });
    if (leg.mel?.some((m) => m.ops)) tem.push({ level: 'modéré', title: `MEL avec procédure opérationnelle`, text: leg.mel.filter((m) => m.ops).map((m) => `${m.ref} ${m.label}`).join(' ; ') + ' : relire et briefer le (O).', doc: 'MEL' });
  });
  const mains = Object.entries(notamsByAd).filter(([, v]) => ['Départ', 'Arrivée', 'Dégagement', 'Dégagement en route'].includes(v.role));
  for (const [ad, v] of mains) {
    const keys = uniq(v.list.flatMap((n) => n.tags.filter((t) => t.w >= 2).map((t) => t.label)));
    if (keys.length) tem.push({ level: v.role === 'Dégagement en route' ? 'faible' : 'modéré', title: `${CITY[ad] || ad} : ${keys.join(', ').toLowerCase()}`, text: v.list.filter((n) => n.tags.some((t) => t.w >= 2)).slice(0, 3).map((n) => n.short).join(' · '), doc: ad });
  }
  const rank = { 'élevé': 0, 'modéré': 1, 'temps froid': 2, 'faible': 3 };
  return tem.sort((a, b) => rank[a.level] - rank[b.level]);
}

// Nuit : soleil sous l'horizon (calcul approché, coordonnées connues seulement pour quelques terrains).
const COORDS = { LFPO: [48.72, 2.38], LFPG: [49.01, 2.55], LMML: [35.86, 14.48], OLBA: [33.82, 35.49], LPPT: [38.77, -9.13], DTTJ: [33.87, 10.78], GMMX: [31.61, -8.04], LICC: [37.47, 15.07] };
export function isNight(icao, ts) {
  const c = COORDS[icao];
  if (!c) return false;
  const d = new Date(ts);
  const day = (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5;
  const decl = -23.44 * Math.cos((2 * Math.PI / 365) * (day + 10)) * Math.PI / 180;
  const hourAngle = ((d.getUTCHours() + d.getUTCMinutes() / 60 + c[1] / 15) - 12) * 15 * Math.PI / 180;
  const lat = c[0] * Math.PI / 180;
  const alt = Math.asin(Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(hourAngle));
  return alt < -6 * Math.PI / 180;
}

export function buildPreparation(dossiers) {
  const seenLeg = new Set();
  const legs = dossiers.map((d) => AB.parseDossier(d.pages, d.fileName)).filter((l) => l.flight)
    .filter((l) => !seenLeg.has(l.flight + l.std) && seenLeg.add(l.flight + l.std))
    .sort((a, b) => (a.std ?? 0) - (b.std ?? 0));
  if (!legs.length) return null;
  for (const l of legs) {
    l.turnMin = l.next?.std && l.sta ? Math.round((l.next.std - l.sta) / MIN) : null;
    l.turnEtaMin = l.next?.std && l.eta ? Math.round((l.next.std - l.eta) / MIN) : null;
    l.depName = CITY[l.dep] || l.names[l.dep]?.name; l.destName = CITY[l.dest] || l.names[l.dest]?.name;
    l.depIata = l.names[l.dep]?.iata; l.destIata = l.names[l.dest]?.iata;
    l.altnName = CITY[l.altn] || l.names[l.altn]?.name; l.eraName = CITY[l.era] || l.names[l.era]?.name;
  }

  // Météo par leg : terrains principaux et terrains en route.
  const rowsByLeg = legs.map((leg) => {
    const seen = new Set();
    return leg.wx.filter((w) => !seen.has(w.ad + w.role) && seen.add(w.ad + w.role)).map((w) => wxRow(w, leg));
  });

  // NOTAM : union des legs, actifs pendant la journée, rôle le plus important.
  const t0 = legs[0].std - H, t1 = (legs[legs.length - 1].eta ?? legs[legs.length - 1].sta) + 2 * H;
  const notamsByAd = {};
  const seenId = new Set();
  for (const leg of legs) for (const n of leg.notams) {
    if (seenId.has(n.ad + n.id)) continue;
    seenId.add(n.ad + n.id);
    if (!((n.from == null || n.from <= t1) && (n.to == null || n.to >= t0))) continue;
    let role = n.role;
    // Le départ du retour est l'arrivée de l'aller : garder le rôle le plus fort.
    for (const l of legs) { if (n.ad === l.dep) role = best(role, 'Départ'); if (n.ad === l.dest) role = best(role, 'Arrivée'); if (n.ad === l.altn) role = best(role, 'Dégagement'); }
    const key = n.role === 'FIR' ? `FIR ${n.ad}` : n.ad;
    const e = (notamsByAd[key] ||= { role, list: [] });
    e.role = best(e.role, role);
    e.list.push({ id: n.id, tags: tagNotam(n.body), company: n.company, short: shortNotam(n.body), body: n.body.slice(0, 1200), toText: n.toText });
  }
  for (const v of Object.values(notamsByAd)) v.list.sort((a, b) => Math.max(0, ...b.tags.map((t) => t.w)) - Math.max(0, ...a.tags.map((t) => t.w)));
  const notams = Object.fromEntries(Object.entries(notamsByAd).sort(([, a], [, b]) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role)));

  const fuel = legs.map((leg, i) => fuelProposal(leg, rowsByLeg[i].find((r) => r.role === 'Arrivée'), notamsByAd[leg.dest]?.list || []));
  const tem = buildTem(legs, rowsByLeg, notamsByAd);

  const first = legs[0], last = legs[legs.length - 1];
  const checks = [];
  if (legs.some((l) => l.released === false)) checks.push('OFP finaux (un OFP n\'est pas encore RELEASED)');
  if (Object.values(notamsByAd).some((v) => v.list.some((n) => n.tags.some((t) => t.key === 'proc')))) checks.push('Cartes TEMPO distribuées : SID et STAR de l\'OFP à comparer');
  if (legs.length > 1) checks.push(`Avant le ${last.flight} : TAF de ${last.dest} et ${last.altn || 'du dégagement'} relus, décision carburant`);
  else if (first.next) checks.push(`Avant le ${first.next.flight} : charger son dossier pour préparer le retour (block prévu ${first.nextBlock || '—'} kg)`);
  checks.push('PIL et FCIS croisés');
  if (first.messages.some((m) => /Briefing Card|ABC/.test(m.title))) checks.push(`Aircraft Briefing Card ${first.reg}`);
  checks.push('ATIS au départ, piste et SID confirmées');

  const tzLine = ['Z = UTC', ...uniq(legs.flatMap((l) => [l.dep, l.dest])).map((ad) => {
    const off = utcOffset(ad, first.std);
    return off == null ? null : `${CITY[ad] || ad} = UTC${off >= 0 ? '+' : ''}${off}`;
  }).filter(Boolean)];

  return {
    version: 3, source: 'AvioBook', createdAt: new Date().toISOString(),
    files: dossiers.map((d) => d.fileName), pages: dossiers.reduce((a, d) => a + d.pages.length, 0),
    legs: legs.map(({ wx, notams, names, ...l }) => l),
    rowsByLeg: rowsByLeg.map((rows) => rows.map(({ hz, ...r }) => r)),
    notams, fuel, tem, checks,
    tzLine: uniq(tzLine).join(' · '),
    // Présentation PPV ≈ STD − 1 h 15, fin de service ≈ arrivée + 30 min.
    showUp: first.std ? first.std - 75 * MIN : null,
    endOfDuty: (last.eta ?? last.sta) ? (last.eta ?? last.sta) + 30 * MIN : null,
    messages: first.messages,
  };
}
