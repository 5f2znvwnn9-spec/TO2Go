// Préparation des vols au format des briefings PPV (Beyrouth, Djerba, Lisbonne).
// Entrée : un ou plusieurs dossiers AvioBook (un leg par dossier, par ex. aller + retour).
import * as AB from './aviobook.js?v=0.12.12';
import { tafWindow, hazardsOf, metarTemp, AIRPORT_NAMES } from './briefing.js?v=0.12.12';
import { abeam } from './airports.js?v=0.12.12';
import { rwyPlan, rwyLines } from './rwy.js?v=0.12.12';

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
  DTMB: 'Monastir', DTTJ: 'Djerba', LFPG: 'Roissy', LSGG: 'Genève', LIMF: 'Turin Caselle', LIMC: 'Milan Malpensa', LIML: 'Milan Linate',
  LIRP: 'Pise', LIEA: 'Alghero', LIEE: 'Cagliari', LIRF: 'Rome Fiumicino', LIRA: 'Rome Ciampino', LFLL: 'Lyon', LFMN: 'Nice', LFBD: 'Bordeaux',
  LFRS: 'Nantes', LFLX: 'Châteauroux', EBBR: 'Bruxelles', LIPE: 'Bologne', LIPZ: 'Venise', LIRN: 'Naples', LEBL: 'Barcelone', LEPA: 'Palma',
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

// ---------------------------------------------------------------- NOTAM en français
// Traduction mot à mot des abréviations courantes : le sens reste lisible hors ligne.
const FR = [
  [/\*{2,}\s*(END OF )?LIDO REMARK\s*\*{2,}|\*{3,}/g, ' '],
  [/\bREF\.? (AIP|SUP)\b[^.]*?(?=\.|$)/g, ''], [/\bREF AD 2-\S+/g, ''],
  [/\bAIRAC AIP SUP (\d+\/\d+) -/g, 'SUP $1 :'],
  [/\b\d{6}(?:\.\d+)?N ?0?\d{6}(?:\.\d+)?E\b/g, ''], [/\bPSN ?: ?\S+ \S+/g, ''],
  [/\bNOT AVBL\b|\bUNAVAILABLE\b|\bNOT AVAILABLE\b/g, 'indisponible'], [/\bAVBL\b/g, 'disponible'],
  [/\bU\/S\b|\bOUT OF SERVICE\b|\bUNSERVICEABLE\b/g, 'HS'],
  [/\bCLSD\b|\bCLOSED\b/g, 'fermé'], [/\bCLOSURES?\b/g, 'fermetures'], [/\bCLOSURE OF\b/g, 'fermeture de'],
  [/\bIS NOT APPLICABLE\b|\bNOT APPLICABLE\b/g, 'non applicable'], [/\bNOT PERMITTED\b/g, 'interdit'],
  [/\bMUST BE ANNOUNCED ON FIRST CONTACT WITH\b/g, 'à annoncer au premier contact avec'],
  [/\bCHECK TEMPO CHARTS DISTRIBUTED FOR THIS AD\.?/g, 'cartes TEMPO distribuées à vérifier.'],
  [/\bARRIVAL PROCEDURES\b/g, "procédures d'arrivée"], [/\bDEP PROC\b/g, 'procédures de départ'],
  [/\bAPCH PROCS?\b/g, "procédures d'approche"], [/\bAPPROACH LIGHTS\b/g, "feux d'approche"],
  [/\bLENGTH REDUCED TO\b/g, 'longueur réduite à'], [/\bMETERS\b/g, 'm'],
  [/\bTEMPORARY\b|\bTEMPO\b/g, 'temporaire'], [/\bOBSTA?B?CLE\b|\bOBST\b/g, 'obstacle'], [/\bCRANE\b/g, 'grue'],
  [/\bERECTED\b/g, ''], [/\bWITHIN A RADIUS OF\b|\bWITH A RADIUS OF\b/g, 'rayon'], [/\bAT (AN )?ELEVATION OF\b|\bAND AN EL[EA]?[VA]?TION OF\b/g, 'alt.'],
  [/\bAT LOCATION\b|\bON COORDINATES\b/g, ''], [/\bMODIFIED\b/g, 'modifié'], [/\bSUSPENDED\b/g, 'suspendu'],
  [/\bIMPLEMENTED\b/g, 'en vigueur'], [/\bIN USE\b/g, 'en service'], [/\bDUE TO\b/g, 'en raison de'],
  [/\bWIP\b/g, 'travaux'], [/\bBTN\b/g, 'entre'], [/\bAND\b/g, 'et'], [/\bWITH\b/g, 'avec'], [/\bFM\b/g, 'de'],
  [/\bUFN\b/g, "jusqu'à nouvel ordre"], [/\bDAILY\b/g, 'chaque jour'], [/\bTAKE-?OFF\b/g, 'décollage'],
  [/\bACFT STANDS?\b|\bSTANDS?\b/g, 'postes'], [/\bACFT\b/g, 'avions'], [/\bHLDG BAYS\b/g, 'baies'], [/\bHLDG POINT\b/g, "point d'attente"],
  [/\bAPCH\b|\bAPPROACH\b/g, 'approche'], [/\bREAD\b(?!-)/g, 'lire'], [/\bBELOW\b/g, 'sous'],
  [/\bALL\b/g, 'tous'], [/\bTHEN\b/g, 'puis'], [/\bON FIRST CONTACT\b/g, 'au premier contact'],
  [/\s+([,.:;])/g, '$1'], [/\s{2,}/g, ' '], [/^[\s:,-]+/, ''],
];
export function frNotam(body, max = 200) {
  let t = body.replace(/\s+/g, ' ');
  t = t.replace(/^(C[CO]\d+\/\d+ COMPANY NOTAM|SX0?\d+\/\d+ AIP SUPPLEMENT \S+ VALIDITY: \S+)\s*/, '');
  for (const [re, to] of FR) t = t.replace(re, to);
  t = t.trim();
  return t.length > max ? t.slice(0, max - 1).replace(/\s\S*$/, '') + '…' : t;
}

const fmtDM = (ts) => (ts == null ? null : new Date(ts).toISOString().replace(/^\d{4}-(\d\d)-(\d\d)T(\d\d:\d\d).*/, '$2/$1 $3'));
const notamWhen = (n) => {
  if (n.to == null) return /PERM/.test(n.toText || '') ? 'permanent' : '';
  return `${fmtDM(n.from)} → ${fmtDM(n.to)}`;
};


// ---------------------------------------------------------------- NOTAM en une ligne
// Résumé court : ce qui change pour l'équipage (piste, taxiways, minima, procédures, moyens radio…).
const dd = (ts) => (ts == null ? null : new Date(ts).toISOString().replace(/^\d{4}-(\d\d)-(\d\d)T(\d\d):(\d\d).*/, '$2/$1'));
function list(seg, max = 5) {
  const ids = uniq((seg.match(/\b[A-Z]{1,3}\d{0,3}(?:-[A-Z]{1,2}\d{1,3})?\b/g) || []).filter((x) => !/^(RWY|TWYS?|TXL|FT|M|AMSL|AND|BTN|FM|TO|CLSD|CLOSED|DUE|WIP|ON|OF|THE|FOR|IN|AT|SEE|ACFT|STAND|STANDS|NR|EXC|BY|ALL|DAY|ARE|IS|BE|U|S|WITH|AS|AD|AIP|SUP|PART|REF|N|E|W|SFC|AGL|AMSL|LGT|LIGHTS?|OPS|OR|NOT|AVBL)$/.test(x)));
  return ids.length > max ? ids.slice(0, max).join(', ') + '…' : ids.join(', ');
}
const sidC0 = (b) => /\bALL SIDS? FROM \w{4} TO \w{3,5} ARE CLOSED/.test(b);
export function notamLine(n) {
  const b = n.body.replace(/\s+/g, ' ').replace(/\*{2,}\s*(END OF )?LIDO REMARK\s*\*{2,}|\*{3,}/g, ' ');
  const rwys = uniq([...b.matchAll(/\bRWY ?(\d{2}[LRC]?(?:\/\d{2}[LRC]?)?)/g)].map((m) => m[1]));
  const parts = [];
  const closed = /\b(CLSD|CLOSED|CLOSURES?)\b/.test(b);
  const rwyC = uniq(n.body.split('\n').flatMap((ln) => [...ln.matchAll(/\bRWY ?(\d{2}[LRC]?\/\d{2}[LRC]?)(?: AND (?:RWY )?(\d{2}[LRC]?\/\d{2}[LRC]?))? (?:CLSD|CLOSED)\b|\bCLOSURES?\s*:?\s*-?\s*RWY ?(\d{2}[LRC]?\/\d{2}[LRC]?)/g)].flatMap((m) => [m[1], m[2], m[3]].filter(Boolean))).concat([...n.body.matchAll(/\bCLOSURES?\s*:?\s*\n\s*-?\s*RWY ?(\d{2}[LRC]?\/\d{2}[LRC]?)\s*\n/g)].map((m) => m[1])));
  if (!sidC0(b) && rwyC.length && !/DUE TO THE CLOSURE OF RWY/.test(b)) {
    // Notes de travaux : la fermeture ne vaut que pour une phase, ou jusqu'à une fin estimée.
    const i = b.search(/\bRWY ?\d{2}[LRC]?\/\d{2}[LRC]? (?:CLSD|CLOSED)\b/);
    const ph = n.company && n.to == null && i > 0 ? [...b.slice(0, i).matchAll(/\bPHASE (\d+)\b/g)].pop()?.[1] : null;
    const end = n.company && n.to == null ? /\bEST END (\d{1,2} [A-Z]{3})\b/.exec(b)?.[1] : null;
    parts.push(`**RWY ${rwyC.join(', ')} fermée**${ph ? ` en phase ${ph}` : end ? `, fin prévue ${end}` : ''}`);
  }
  const twy = /\b(TWYS?|TXL|TAXILANE)\b([^.]{0,160})/.exec(b);
  const twyL = twy && list(twy[2]);
  if (closed && twyL) parts.push(`TWY ${twyL} fermé(s)`);
  const st = /\b(ACFT )?STANDS? ([^.]{0,80})/.exec(b);
  const stL = st && list(st[2], 4);
  if (closed && stL && /\d/.test(stL)) parts.push(`postes ${stL} fermés`);
  if (/\b(OCA|OCH|MINIMA?|MNM)\b[^.]*\bNOT APPLICABLE\b/.test(b)) parts.push(`**minima ${/LOC/.test(b) ? 'LOC' : /LNAV|RNP/.test(b) ? 'RNP LNAV' : ''} RWY ${rwys.join(', ')} non applicables**`);
  const rvr = [...b.matchAll(/\b(ILS CAT ?1|LOC|LPV)\s*:\s*RVR (\d{3,4})/g)].map((m) => `${m[1].replace(/ ?CAT ?1/, ' CAT I')} ${m[2]} m`);
  if (/\bRVR\b[^.]*\bMODIFIED\b/.test(b) || rvr.length) parts.push(`**RVR modifiées RWY ${rwys.join(', ')}**${rvr.length ? ' (' + rvr.slice(0, 3).join(', ') + ')' : ''}`);
  const rvrU = /\bRVR\b([^.]{0,40}?)\b(NOT AVBL|U\/S)\b/.exec(b);
  if (rvrU) parts.push(`**RVR ${(rwys.join(', ') || rvrU[1].trim().toLowerCase().replace(/\bthr\b/, 'seuil').replace(/median/, 'milieu').replace(/\band\b/, 'et')).trim()} indisponible**`);
  const tApch = /TEMPO APCH PROC ON RWY ?(\d{2}[LRC]?)(?: AND DEP PROC ON RWY ?(\d{2}[LRC]?))?/.exec(b);
  if (tApch) parts.push(`**approches TEMPO RWY ${tApch[1]}${tApch[2] ? ', départs RWY ' + tApch[2] : ''}**`);
  const minMod = /MINIMA[^.]{0,40}\bMODIFIED\b/.test(b) && uniq([...b.matchAll(/\b(RNP|ILS|LOC|VOR) RWY ?(\d{2}[LRC]?)/g)].map((m) => m[2]));
  if (minMod && minMod.length) parts.push(`**minima ${/LNAV-VNAV/.test(b) ? 'RNP LNAV-VNAV' : /LNAV/.test(b) ? 'RNP LNAV' : ''} modifiés RWY ${minMod.join(', ')}**`);
  const sidC = /\bALL SIDS? FROM (\w{4}) TO (\w{3,5}) ARE CLOSED/.exec(b);
  if (sidC) parts.push(`SID vers ${sidC[2]} fermés (planification)`);
  if (!tApch && /\b(ARRIVAL PROCEDURES|APCH|IAC|SID|STAR|DEP(ARTURE)? PROC\w*)\b[^.]*\bSUSPENDED\b/.test(b)) parts.push(`**${/ARRIVAL|APCH|IAC/.test(b) ? 'approches suspendues' : 'départs suspendus'}${/QFU (\d{2})/.test(b) ? ' QFU ' + /QFU (\d{2})/.exec(b)[1] : rwys.length ? ' RWY ' + rwys.join(', ') : ''}**`);
  if (/\bTEMPO (APCH|SIDS?|CHARTS?)\b|\bCHECK TEMPO CHARTS\b/.test(b)) parts.push('cartes TEMPO à utiliser');
  const nav = /\b(ILS|LOC|GP|VOR\/DME|VOR|DME|NDB)\b ?'?([A-Z]{2,3})?'?([^.]{0,60})\b(U\/S|OUT OF SERVICE|UNSERVICEABLE|NOT AVBL)\b/.exec(b);
  if (nav && !/RVR/.test(nav[0])) {
    const q = /'([A-Z]{2,3})'/.exec(b);
    const id = q ? q[1] : nav[2] && !/^(REM|AND|THE|FOR|ARE|IS)$/.test(nav[2]) ? nav[2] : (/\b([A-Z]{3})\b(?= ?\(| ?\d{3}\.\d)/.exec(nav[3]) || [])[1] || (/\b(?!REM|AND|THE|FOR)([A-Z]{3})\b/.exec(nav[3]) || [])[1] || '';
    const ind = /STATUS INDICATOR|REMOTE STATUS|MONITOR/.test(nav[0]);
    parts.push(ind ? `${nav[1]} ${id} : indicateur de statut HS` : `**${nav[1]}${id ? ' ' + id : ''}${rwys.length ? ' RWY ' + rwys.join(', ') : ''} HS**`);
  }
  const lights = /APPROACH LIGHTS? LENGTH REDUCED TO (\d+)/.exec(b);
  if (lights) parts.push(`feux d'approche RWY ${rwys.join(', ')} réduits à ${lights[1]} m`);
  if (/\bTAKE-?OFF\b[^.]*\bRVR BELOW (\d+)/.test(b)) parts.push(`**décollage interdit RVR < ${/RVR BELOW (\d+)/.exec(b)[1]} m**`);
  if (/OPTI ?CLIMB/.test(b)) parts.push('**OptiClimb à annoncer au premier contact**');
  const obst = /\b(CRANE|OBST\w*|MASTS?|OIL RIG)\b.{0,200}?\(?(\d{3,4}) ?FT\)?/.exec(b);
  if (!parts.length && obst) parts.push(`${/CRANE/.test(b) ? 'grue' : 'obstacle'} ${obst[2]} ft${/AMSL/.test(obst[0]) ? ' AMSL' : ''}${/\/([A-Z]{4,})\b/.test(b) && !/LMML|LFPO/.test(/\/([A-Z]{4,})\b/.exec(b)[1]) ? ' (' + /\/([A-Z]{4,})\b/.exec(b)[1].toLowerCase() + ')' : ''}`);
  if (/\bLVP\b/.test(b) && !parts.length) parts.push('**LVP**');
  if (/\b(STRIKE|INDUSTRIAL ACTION)\b/.test(b)) parts.push('**grève**');
  if (/\b(GPS|GNSS)\b[^.]*\b(JAMMING|INTERFERENCE|UNRELIABLE|SPOOFING)\b/.test(b)) parts.push('**brouillage GNSS**');
  if (/AOI (ARR|DEP) COM FAIL/.test(b)) parts.push(`panne radio ${/ARR/.test(b) ? 'arrivée' : 'départ'} : procédure AOI spécifique`);
  let txt = parts.length ? parts.join(' · ') : frNotam(n.body, 90);
  const when = daily(b) ? ' ' + daily(b) : n.to && n.to - (n.from || 0) < 3 * 864e5 ? ` jusqu'au ${dd(n.to)} ${new Date(n.to).toISOString().slice(11, 16)}Z` : '';
  return { txt: txt + when, key: parts.some((p) => !/^(grue|obstacle)/.test(p)) };
}

// ---------------------------------------------------------------- météo en clair
const WX_FR = { RA: 'pluie', DZ: 'bruine', SN: 'neige', TS: 'orages', FG: 'brouillard', BR: 'brume', GR: 'grêle', FZ: 'verglaçante' };
function wxPlain(tokens) {
  const out = [];
  for (const x of tokens) {
    let m;
    if (x === 'CAVOK') out.push('CAVOK');
    else if ((m = /^(\d{4})$/.exec(x))) out.push(+m[1] >= 9999 ? '9999' : `visibilité ${+m[1] >= 5000 ? Math.round(+m[1] / 1000) + ' km' : m[1] + ' m'}`);
    else if ((m = /^(BKN|OVC|VV)(\d{3})/.exec(x)) && +m[2] <= 15) out.push(`plafond bas (${+m[2] * 100} ft)`);
    else if ((m = /^(\d{3}|VRB)(\d{2})(?:G(\d{2}))?KT$/.exec(x)) && (+m[2] >= 15 || m[3])) out.push(`vent ${m[1] === 'VRB' ? 'variable' : m[1] + '°'} ${+m[2]} kt${m[3] ? ' rafales ' + +m[3] : ''}`);
    else if ((m = /^([+-]?)(SH|TS|FZ)?(RA|DZ|SN|FG|BR|GR|DZRA|RADZ)?$/.exec(x)) && (m[2] || m[3])) {
      const ph = (m[3] || '').match(/RA|DZ|SN|FG|BR|GR/g) || [];
      let w = [m[2] === 'TS' ? 'orages' : null, ...ph.map((p) => WX_FR[p]), m[2] === 'FZ' ? 'verglaçante' : null].filter(Boolean).join(' et ');
      if (m[2] === 'SH') w = 'averses de ' + w;
      out.push(m[1] === '-' ? w + ' faible' : m[1] === '+' ? w + ' forte' : w);
    }
  }
  return uniq(out).join(', ');
}

// Résumé court pour les PNC : situation de base, puis le pire « par moments ».
function wxShort(groups) {
  const base = groups.find((g) => g.kind === 'BASE');
  const others = groups.filter((g) => g !== base);
  const toks = others.flatMap((g) => g.wx);
  const precip = uniq(toks.filter((x) => /^[+-]?(SH|TS|FZ)?(RA|DZ|SN|GR)+$|^[+-]?TS/.test(x))).slice(0, 1);
  const ceil = toks.filter((x) => /^(BKN|OVC|VV)\d{3}$/.test(x)).sort((a, b) => +a.slice(-3) - +b.slice(-3))[0];
  const fog = toks.find((x) => /FG/.test(x));
  const parts = [];
  const b = base ? wxPlain(base.wx) : '';
  if (b) parts.push(b);
  const m = [precip.length && wxPlain(precip) + ' possible', fog && 'brouillard possible', ceil && +ceil.slice(-3) <= 15 && `plafond bas (${+ceil.slice(-3) * 100} ft) par moments`].filter(Boolean);
  parts.push(...m);
  const wind = others.flatMap((g) => g.wx).find((x) => /KT$/.test(x));
  if (wind && others.some((g) => g.kind === 'BECMG')) parts.push(`vent qui tourne au ${wind.slice(0, 3)}° (${+wind.slice(3, 5)} kt)`);
  return parts.join(', ') || 'RAS';
}

// ---------------------------------------------------------------- lignes météo
const pad2 = (n) => String(n).padStart(2, '0');
const tafTime = (m) => `${pad2(Math.floor(m / 1440))}${pad2(Math.floor((m % 1440) / 60))}`;
function groupsText(groups) {
  return groups.map((g) => (g.kind === 'BASE' ? '' : `${g.kind} ${tafTime(g.from)}/${tafTime(g.to)} `) + g.wx.join(' ')).join(' · ');
}
// TAF complet découpé en groupes ; hit = groupe actif dans la fenêtre [t0, t1] (minutes du mois).
function tafSegments(taf, t0, t1) {
  if (!taf) return null;
  const tok = taf.split(' ');
  const segs = [];
  let cur = { t: [], from: null, to: null, base: true };
  const toMin = (dd, hh) => +dd * 1440 + +hh * 60;
  for (let i = 0; i < tok.length; i++) {
    const x = tok[i];
    const start = /^(PROB\d\d|TEMPO|BECMG|FM\d{6})$/.test(x) && !(x === 'TEMPO' && /^PROB\d\d$/.test(tok[i - 1] || ''));
    if (start) { segs.push(cur); cur = { t: [], from: null, to: null, base: false }; }
    let m;
    if ((m = /^FM(\d{2})(\d{2})(\d{2})$/.exec(x))) { cur.from = toMin(m[1], m[2]) + +m[3]; cur.to = 1e9; cur.fm = true; }
    else if ((m = /^(\d{2})(\d{2})\/(\d{2})(\d{2})$/.exec(x)) && cur.from == null) { cur.from = toMin(m[1], m[2]); cur.to = toMin(m[3], m[4]); if (cur.to < cur.from) cur.to += 31 * 1440; }
    cur.t.push(x);
  }
  segs.push(cur);
  const fmBefore = segs.some((g) => g.fm && g.from <= t0);
  return segs.filter((g) => g.t.length).map((g) => ({ t: g.t.join(' '), hit: g.base ? !fmBefore : g.from != null && g.from < t1 && g.to > t0 && !(g.fm && segs.some((h) => h.fm && h.from > g.from && h.from <= t0)) }));
}

function wxLine(w, role, a, b, leg, extra = {}) {
  const groups = w?.taf ? tafWindow(w.taf, monthMin(a), monthMin(b)) : [];
  const hz = hazardsOf(groups.flatMap((g) => g.wx));
  return {
    role, from: a, to: b, metar: w?.metar?.replace(/^[A-Z]{4} /, '') || null, taf: w?.taf?.replace(/^TAF [A-Z]{4} /, '') || null,
    tafWin: groupsText(groups) || null, tafSeg: tafSegments(w?.taf?.replace(/^TAF [A-Z]{4} /, ''), monthMin(a), monthMin(b)), groups, hz, plain: wxPlain(groups.flatMap((g) => g.wx)), short: wxShort(groups), ...metarParts(w?.metar), ...extra,
  };
}

// ---------------------------------------------------------------- station info
const yesNo = (s) => (s == null ? null : /^YES/.test(s) ? 'oui' : /^NO/.test(s) ? 'non' : s);
function stationCard(st, ad) {
  const s = st?.[ad];
  if (!s) return null;
  const cat = Object.entries(s).filter(([k]) => /^A320NEO CAT/.test(k)).map(([k, v]) => `${k.replace('A320NEO ', '')} ${v.replace(/\s*\[ROUTE MANUAL\]/, ' (route manual)')}`);
  return {
    handling: s.HANDLING || null, acars: s.ACARS || null, datis: yesNo(s['D-ATIS']), supervision: s.SUPERVISION || null, terminal: s.TERMINAL || null,
    fuel: s['FUEL SUPPLIER'] || null, fuelPax: s['FUEL WITH PAX'] || null, fuelSup: s['FUEL SUPERVISION'] || null, fuelSwitch: s['FUEL SWITCHES'] || null,
    apu: s.APU && s.APU !== '-' ? s.APU : null, gpu: s['EXTERNAL PWR'] || null, nadp: s.NADP || null, cpdlc: s.CPDLC || null,
    mx: s['MX SUPPORT'] || null, mxA320: (/A320NEO (YES|NO)/.exec(s['MX SUPPORT'] || '') || [])[1] || null, cat,
  };
}

// ---------------------------------------------------------------- TEM
const LVL = { 'élevé': 0, 'modéré': 1, 'temps froid': 2, 'faible': 3 };
const activeAt = (n, t0, t1) => (n.from == null || n.from <= t1) && (n.to == null || n.to >= t0);
const daily = (body) => (/\b([01]\d|2[0-3])([0-5]\d)-([01]\d|2[0-4])([0-5]\d)\b/.exec(body) || [])[0]?.replace(/(\d\d)(\d\d)-(\d\d)(\d\d)/, '$1:$2-$3:$4Z') || null;
const isTaxi = (b) => /\b(TWY|TXL|TAXILANE|STANDS?|HLDG BAYS?)\b[\s\S]{0,200}\b(CLSD|CLOSED|CLOSURES?)\b|\b(CLSD|CLOSED|CLOSURES?)\b[\s\S]{0,200}\b(TWY|TXL|TAXILANE|STANDS?)\b/.test(b);

const nl = (n, max) => (n.line?.key ? n.line.txt.replace(/\*\*/g, '') : frNotam(n.body, max));
function buildTem(legs, wxByLeg, notams) {
  const tem = [];
  const add = (level, title, why, parade) => tem.push({ level, title, why, parade });
  legs.forEach((leg) => {
    if (leg.partial) return;
    const W = wxByLeg[leg.flight] || {};
    const { dep, dest, altn, era } = W;
    const city = (ad) => CITY[ad] || leg.names?.[ad]?.name || ad;
    const etot = leg.etot ?? leg.std, eta = leg.eta ?? leg.sta;
    // Départ : météo à l'ETOT
    if (dep && dep.groups.length) {
      const bad = dep.groups.filter((g) => hazardsOf(g.wx).size || g.wx.some((x) => /RA|DZ|SN|FG|BR/.test(x)) || g.wx.some((x) => /^(BKN|OVC|VV)0(0\d|1[0-2])$/.test(x)));
      const lvpG = dep.groups.filter((g) => g.wx.some((x) => (/^\d{4}$/.test(x) && +x <= 600) || (/^(BKN|OVC|VV)(\d{3})$/.test(x) && +x.slice(-3) <= 2)));
      const lvp = lvpG.length > 0;
      if (bad.length) {
        const wet = dep.groups.some((g) => g.wx.some((x) => /RA|DZ|SN/.test(x)));
        const main = wxPlain(bad[0].wx.filter((x) => !/^\d{4}$|^(FEW|SCT|BKN|OVC)/.test(x))) || wxPlain(bad[0].wx) || 'météo dégradée';
        const lvpTxt = !lvp ? 'Pas de LVP prévu (seuils 600 m / 200 ft).' : lvpG.every((g) => /^PROB/.test(g.kind)) ? `LVP possibles seulement en ${lvpG.map((g) => g.kind).join(', ')} (seuils 600 m / 200 ft).` : 'LVP probables (seuils 600 m / 200 ft).';
        const strongLvp = lvp && !lvpG.every((g) => /^PROB/.test(g.kind));
        add(strongLvp ? 'élevé' : 'modéré', `Départ ${city(leg.dep)} : ${main}`,
          `ETOT ${fmtZ(etot)} dans ${bad.map((g) => `${g.kind === 'BASE' ? 'le TAF de base' : 'le ' + g.kind + ' ' + tafTime(g.from) + '/' + tafTime(g.to)} ${g.wx.join(' ')}`).join(', et ')}. ${lvpTxt}`,
          `${wet ? 'Piste probablement mouillée : calcul de performance décollage en état WET. ' : ''}Rafraîchir METAR/TAF avant la signature du carburant${lvp ? ' ; briefer LVP / LVTO et le dégagement au décollage si la visibilité baisse' : ''} ; prévoir une attente possible.`);
      }
    }
    // Roulage au départ
    const taxi = (ad, t) => (notams[ad]?.list || []).filter((n) => isTaxi(n.body) && activeAt(n, t - H, t + H)).sort((a, b) => a.company - b.company);
    const tdep = taxi(leg.dep, etot);
    if (tdep.length) add('modéré', `Roulage ${city(leg.dep)} : fermetures`, tdep.slice(0, 3).map((n) => `NOTAM ${n.id} : ${nl(n, 150)}`).join(' · '),
      `Préparer le roulage vers RWY ${wxByLeg[leg.flight]?.dep?.plan?.rwy || leg.depRwy || '?'} avec la carte du jour ; demander le guidage au contrôle sol.`);
    // Approche destination
    if (dest) {
      const becmg = dest.groups.find((g) => g.kind === 'BECMG' && g.wx.some((x) => /KT$/.test(x)));
      const baseWind = dest.groups.find((g) => g.kind === 'BASE')?.wx.find((x) => /KT$/.test(x));
      const proc = (notams[leg.dest]?.list || []).filter((n) => n.tags.some((t) => ['minima', 'proc', 'navaid', 'cat'].includes(t.key)));
      const hz = dest.hz;
      const lvl = hz.has('ts') || hz.has('fg') || hz.has('vis') ? 'élevé' : (becmg || proc.length || hz.size) ? 'modéré' : 'faible';
      const why = [`arrivée ${fmtZ(eta)}${becmg ? ` dans le BECMG ${tafTime(becmg.from)}/${tafTime(becmg.to)} qui fait passer le vent de ${baseWind || '?'} à ${becmg.wx.find((x) => /KT$/.test(x))}` : ''}`];
      if (dest.tafWin) why.push(`TAF ${dest.tafWin}`);
      if (proc.length) why.push(proc.slice(0, 2).map((n) => `${nl(n, 100)} (${n.id})`).join(' ; '));
      add(lvl, `Approche ${city(leg.dest)}${becmg ? ', vent qui tourne' : ''}`, why.join('. ') + '.',
        `Prévoir la RWY ${dest.plan?.rwy || leg.arrRwy || '?'}${leg.star ? ' via ' + leg.star : ''} et revérifier le vent à l'approche. Minima : IAC du jour.`);
    }
    // Roulage à l'arrivée
    const tarr = taxi(leg.dest, eta);
    if (tarr.length) add('faible', `Roulage à ${city(leg.dest)} à l'arrivée`, tarr.slice(0, 3).map((n) => `${n.id}${n.daily ? ' ' + n.daily : ''} : ${nl(n, 90)}`).join(' · ') + `. Arrivée ${fmtZ(eta)}, pendant les fermetures.`,
      'Demander poste et roulage au contrôle à l\'arrivée ; prévoir un roulage alternatif.');
    // Dégagements
    if (altn || era) {
      const bad = [altn, era].filter((x) => x && x.hz.size);
      add(bad.length ? 'modéré' : 'faible', 'Dégagements',
        [altn && (altn.plain || altn.tafWin) && `ALTN ${altn.ad} : ${altn.plain || altn.tafWin}`, era && (era.plain || era.tafWin) && `ERA ${era.ad} : ${era.plain || era.tafWin}`].filter(Boolean).join(' ; ') + '.',
        bad.length ? 'Météo dégradée au dégagement : en choisir un autre ou ajouter du carburant.' : `Aucune action particulière ; la réserve couvre l'ALTN (${leg.fuel?.altn?.toLocaleString('fr-FR') ?? '?'} kg)${era ? ` et l'ERA est prévue dans la contingence (${leg.fuel?.cont ?? '?'} kg)` : ''}.`);
    }
    // OptiClimb à annoncer
    const opti = (notams[leg.dep]?.list || []).find((n) => /OPTI ?CLIMB/.test(n.body) && !n.company);
    if (opti && leg.optiClimb?.length) add('faible', `OptiClimb et contrôle ${city(leg.dep)}`, `NOTAM ${opti.id} : ${nl(opti, 150)}`,
      'Annoncer l\'OptiClimb au premier contact ; vérifier vitesses et niveau dans le FMS avant le décollage.');
    if (leg.mel?.some((m) => m.ops)) add('modéré', 'MEL avec procédure opérationnelle', leg.mel.filter((m) => m.ops).map((m) => `${m.ref} ${m.label}`).join(' ; '), 'Relire et briefer le (O) de la MEL.');
    if (leg.turnMin != null && leg.turnMin <= 50) add('modéré', `Escale de ${leg.turnMin} min à ${city(leg.dest)}`, `Avant le ${leg.next?.flight}${leg.turnEtaMin != null && leg.turnEtaMin < leg.turnMin ? ` (${leg.turnEtaMin} min avec l'ETA)` : ''}.`, 'Préparer le retour en croisière ; garder les cross-checks pendant l\'escale.');
    if (eta && isNight(leg.dest, eta)) add('modéré', `Arrivée de nuit à ${city(leg.dest)}`, `ETA ${fmtZ(eta)}, soleil couché.`, 'Briefer l\'environnement de nuit (relief, feux, fatigue).');
    if (dep?.temp != null && dep.temp <= 3) add('temps froid', `Temps froid à ${city(leg.dep)}`, `OAT ${dep.temp} °C au METAR.`, 'Anticiper le dégivrage et ENG ANTI ICE selon les conditions.');
  });
  for (const [k, v] of Object.entries(notams)) if (v.role === 'FIR' || v.role === 'En route') {
    const hot = v.list.filter((n) => n.tags.some((t) => ['gnss', 'strike'].includes(t.key)));
    if (hot.length) add('modéré', `${k} : ${uniq(hot.flatMap((n) => n.tags.filter((t) => ['gnss', 'strike'].includes(t.key)).map((t) => t.label.toLowerCase()))).join(', ')}`, hot.slice(0, 2).map((n) => `${n.id} : ${nl(n, 120)}`).join(' · '), 'Briefer la conduite à tenir (contrôle croisé de la navigation, procédures non GNSS).');
  }
  return tem.sort((a, b) => LVL[a.level] - LVL[b.level]);
}

// ---------------------------------------------------------------- carburant : choix sous l'angle des menaces (TEM)
// Chaque menace identifiée a un effet carburant chiffré à partir de l'OFP :
// attente = consommation de la réserve finale (FINAL / 30 min), roulage = TAXI de l'OFP, LVP = Manex A 08-01-07 ligne 1 (+300 kg).
export function fuelChoice(leg, W, notams = {}, tafs = {}, planFn = null) {
  const f = leg.fuel || {};
  // Base = BLOCK de l'OFP (comme le briefing PPV) ; repli : PLN TOF + TAXI.
  const mini = f.block ?? (f.tof != null ? f.tof + (f.taxi || 0) : null);
  if (!mini) return { mini: null, proposed: null, threats: [], lines: ['BLOCK non trouvé dans l\'OFP.'] };
  const perMin = f.final ? f.final / 30 : 70; // kg/min en attente (réserve finale = 30 min)
  const kgMin = (m) => Math.round(perMin * m / 10) * 10;
  const threats = [];
  // cond : carburant à ajouter seulement si la menace se confirme, montré à part, hors du total.
  const T = (level, title, why, kg = 0, cond = 0) => threats.push({ level, title, why, kg, cond });
  const dep = W?.dep, dest = W?.dest, altn = W?.altn;
  const toks = (w) => (w?.groups || []).flatMap((g) => g.wx);
  // Charge réelle plus forte que l'OFP : ZFW attendue = BASIC WEIGHT + équipage (≈ 510 kg) + PAX × 88 kg
  // (calé sur TO7998/TO7999). Effet trip d'après les lignes « ZFW … : PLN TOF … » de l'OFP (≈ 60 kg/t).
  const paxN = parseInt(leg.pax, 10);
  if (paxN && leg.basicWeight && leg.zfw) {
    const zExp = +leg.basicWeight + 510 + paxN * 88;
    const dz = zExp - leg.zfw;
    if (dz >= 1000) {
      const s1 = (leg.zfwSens || []).find((x) => x.zfw > leg.zfw);
      const rate = s1 && f.tof ? Math.max(30, Math.min(100, (s1.tof - f.tof) / ((s1.zfw - leg.zfw) / 1000))) : 60;
      const seats = /A20N|A320/.test(leg.type || 'A20N') ? 186 : null;
      const t = (dz / 1000).toFixed(1).replace('.', ',');
      T('élevé', `Avion plus chargé que l'OFP (ZFW +${t} t)`, `${paxN} PAX au dossier${seats && paxN > seats ? ` pour ${seats} sièges (surbooking à régler avec l'escale)` : ''} : ZFW ≈ ${(zExp / 1000).toFixed(1).replace('.', ',')} t contre ${(leg.zfw / 1000).toFixed(1).replace('.', ',')} t dans l'OFP. Trip plus fort, OptiClimb à revoir.`, Math.round(dz / 1000 * rate / 5) * 5);
    }
  }
  // LVP au départ (Manex A 08-01-07, ligne 1) : visibilité ≤ 800 m ou plafond ≤ 200 ft au TAF vers l'ETOT.
  const lowTok = toks(dep).filter((x) => (/^\d{4}$/.test(x) && +x <= 800) || (/^(BKN|OVC|VV)(\d{3})$/.test(x) && +x.slice(-3) <= 2));
  const deice = dep?.temp != null && dep.temp <= 3 && toks(dep).some((x) => /^(?:\+|-)?(?:FZ|SH)?(RA|DZ|SN|SG|PL|FG|BR)$/.test(x));
  if (lowTok.length) T('élevé', `LVP possibles au départ ${leg.dep}`, `TAF ${uniq(lowTok).join(' ')} vers l'ETOT : attente au sol et roulage LVP (Manex A 08-01-07, ligne 1).`, 300);
  // Dégivrage : +300 kg à part, « si dégivrage », comme le briefing PPV (Bari 23/12) ; déjà couvert si LVP au départ (même ligne 1).
  if (deice) T('modéré', `Dégivrage possible à ${leg.dep}`, `OAT ${dep.temp} °C avec précipitations ou brume : roulage et attente au dégivrage plus longs${lowTok.length ? ' (déjà couvert par les 300 kg LVP)' : ''}.`, 0, lowTok.length ? 0 : 300);
  const hz = dest?.hz || new Map();
  const destBad = ['ts', 'fg', 'vis', 'ceil'].filter((k) => hz.has(k));
  const dTok = toks(dest);
  const visMin = Math.min(...dTok.filter((x) => /^\d{4}$/.test(x)).map(Number), 9999);
  const lvpDest = hz.has('fg') || visMin <= 1000 || dTok.some((x) => /^(?:VV|BKN|OVC)00[0-2]$/.test(x));
  // Matrice Manex A 08-01-07 : ligne 4 (CB / orage à destination : +500 kg A320), ligne 3 (VIS ≤ 1 000 m ou LVP : +1 000 kg minimum).
  if (hz.has('ts')) T('élevé', `Orages / CB à l'arrivée ${leg.dest}`, 'TAF avec TS ou CB vers l\'ETA. Contournements et attente probables. Manex A 08-01-07, ligne 4.', 500);
  if (lvpDest) T('élevé', `LVP possibles à l'arrivée ${leg.dest}`, `TAF ${visMin < 9999 ? visMin + ' m' : 'brouillard / plafond bas'} vers l'ETA. Attente et approche LVP probables. Manex A 08-01-07, ligne 3 (minimum).`, 1000);
  else if (destBad.length && !hz.has('ts')) T('élevé', `Arrivée dégradée à ${leg.dest} (${destBad.map((k) => hz.get(k).toLowerCase()).join(', ')})`, 'Attente probable à l\'ETA. Prévoir 15 min.', kgMin(15));
  // Remise de gaz / 2e approche (+350 kg, comme le briefing PPV) : rafales ≥ 25 kt, traversier ≥ 15 kt,
  // vent arrière ≥ 10 kt, ou approche de non-précision de nuit (ILS HS).
  const dp = dest?.plan || {};
  const etaN = leg.eta ?? leg.sta;
  const gustKt = Math.max(0, ...dTok.map((x) => +((/^(?:\d{3}|VRB)\d{2,3}G(\d{2,3})KT$/.exec(x) || [])[1] || 0)));
  const ga = [
    hz.has('gust') && `rafales ${gustKt || '≥ 25'} kt`,
    dp.xw >= 15 && `traversier ${dp.xw} kt en ${dp.rwy}`,
    dp.tl >= 10 && `vent arrière ${dp.tl} kt en ${dp.rwy}`,
    /ILS HS/.test(dp.apch || '') && etaN && isNight(leg.dest, etaN) && `${dp.apch.split(' (')[0]} de nuit`,
  ].filter(Boolean);
  const goAround = !hz.has('ts') && !lvpDest && ga.length > 0;
  if (goAround) T('élevé', `Remise de gaz possible à ${leg.dest}`, `${ga.join(', ')} vers l'ETA${dp.windTxt ? ` (vent ${dp.windTxt})` : ''} : prévoir une 2e approche.`, 350);
  // Brouillard du soir à Orly : menace retenue dès 3 indices.
  const etaZ = leg.eta ?? leg.sta;
  if (leg.dest === 'LFPO' && !lvpDest && etaZ && new Date(etaZ).getUTCHours() >= 15) {
    const met = dest?.metar || tafs.LFPO?.metar || '';
    const td = /\s(M?\d{2})\/(M?\d{2})\s/.exec(` ${met} `);
    const spread = td ? +td[1].replace('M', '-') - +td[2].replace('M', '-') : null;
    const wk = /\b(?:\d{3}|VRB)(\d{2})(?:G\d{2})?KT\b/.exec(met);
    const cdg = `${tafs.LFPG?.metar || ''} ${tafs.LFPG?.taf || ''}`;
    const tafO = dest?.taf || tafs.LFPO?.taf || '';
    const ind = [
      spread != null && spread <= 2 && `T/Td ${spread} °C`,
      wk && +wk[1] <= 5 && `vent ${+wk[1]} kt`,
      /\b(NSC|SKC|CAVOK|FEW\d{3})\b/.test(tafO.split(/BECMG|TEMPO/).slice(1).join(' ')) && 'ciel qui se dégage',
      /\b(BR|FG|BCFG|MIFG)\b/.test(cdg) && 'CDG en BR/FG',
      /\b(BR|FG|BCFG|MIFG)\b/.test(tafO) && 'TAF Orly avec BR/FG',
    ].filter(Boolean);
    if (ind.length >= 3) T('élevé', 'Brouillard du soir possible à Orly', `${ind.join(', ')}. Manex A 08-01-07, ligne 3 (minimum).`, 1000);
  }
  // Orages au départ : attente au sol derrière une cellule, roulage plus long.
  if (dep?.hz?.has('ts')) T('modéré', `Orages possibles au départ ${leg.dep}`, 'TAF avec TS ou CB vers l\'ETOT. Attente au sol si une cellule est sur la SID.', 150);
  // Dégagement dans la même météo que la destination (vent fort / rafales, LVP, orages) :
  // prendre le premier dégagement de l'ALTERNATE SUMMARY qui en est épargné, au carburant de l'OFP.
  const altHz = altn?.hz || new Map();
  let altDone = false;
  const altXw = altn?.plan?.xw ?? 0;
  const windy = hz.has('gust') || goAround;
  const same = (windy && (altHz.has('gust') || altXw >= 20)) || (lvpDest && ['fg', 'vis', 'ceil'].some((k) => altHz.has(k))) || (hz.has('ts') && altHz.has('ts'));
  if (same && f.altn && (leg.altOpts || []).length) {
    const t1 = (leg.eta ?? leg.sta) + 0.5 * H;
    const ok = leg.altOpts.filter((o) => o.ad !== leg.altn && o.fuel > f.altn).find((o) => {
      const taf = tafs[o.ad]?.taf;
      if (!taf) return false;
      const gr = tafWindow(taf, monthMin(t1 - H), monthMin(t1 + H));
      const hzO = hazardsOf(gr.flatMap((g) => g.wx));
      if (['ts', 'fg', 'vis', 'ceil'].some((k) => hzO.has(k))) return false;
      // Vent : épargné si le traversier de base reste < 20 kt sur la meilleure piste (Lyon 16012 en 17L).
      const pO = planFn ? planFn(o.ad, o.rwy || null, groupsText(gr), [], true) : null;
      return pO && pO.xw != null ? pO.xw < 20 : !hzO.has('gust');
    });
    if (ok) {
      altDone = true;
      const d = ok.fuel - f.altn;
      T('élevé', `Dégagement ${leg.altn} dans la même météo que ${leg.dest}`, `${leg.altn} touché par ${[altXw >= 20 && `traversier ${altXw} kt`, ...altHz.values()].filter(Boolean).join(', ').toLowerCase()}. ${ok.ad} épargné au TAF : ${ok.fuel.toLocaleString('fr-FR')} kg au lieu de ${f.altn.toLocaleString('fr-FR')} (OFP, ALTERNATE SUMMARY).`, Math.ceil(d / 50) * 50);
    }
  }
  const altBad = ['ts', 'fg', 'vis', 'ceil'].filter((k) => altn?.hz?.has(k));
  // Matrice ligne 4 au dégagement : +500 kg si l'orage n'est qu'au dégagement (Brindisi, PPV Bari 23/12). La ligne 4 ne compte qu'une fois.
  const altTs = altHz.has('ts') && !hz.has('ts') && !altDone;
  if (altTs) T('élevé', `Orages / CB au dégagement ${leg.altn}`, `TAF ${leg.altn} avec TS ou CB à l'heure utile. Manex A 08-01-07, ligne 4. Voir aussi un ALTN épargné (nouvel OFP).`, 500);
  if (altBad.length && !altDone && !(altTs && altBad.length === 1)) T(destBad.length ? 'élevé' : 'modéré', `Dégagement ${leg.altn} lui aussi dégradé (${altBad.map((k) => altn.hz.get(k).toLowerCase()).join(', ')})`, destBad.length ? 'Même masse d\'air que la destination : envisager un dégagement plus éloigné et le carburant qui va avec (nouvel OFP).' : 'Vérifier les minima de planification du dégagement.', 0);
  // Orly : travaux et approches TEMPO sont déjà dans l'OFP, le briefing PPV n'ajoute rien (Malte, Djerba, Lisbonne, Monastir).
  const eta = leg.eta ?? leg.sta;
  const rwyOk = new Set(rwyLines(leg.dest, notams[leg.dest]?.list, eta ? eta - H : null, eta ? eta + H : null));
  const rwyN = (notams[leg.dest]?.list || []).filter((n) => rwyOk.has(n.line?.txt || '') && /RWY[^·]*ferm|approches TEMPO|ILS[^·]*(hors service|U\/S|indispon)/i.test(n.line?.txt || n.fr || '') && (!eta || activeAt(n, eta - H, eta + H)));
  if (rwyN.length) T('modéré', `Configuration réduite à ${leg.dest}`, `${uniq(rwyN.map((n) => (n.line?.txt || n.fr).replace(/\*\*/g, '').split(' · ')[0])).slice(0, 2).join(' ; ')} : guidage radar et trajectoire plus longs${leg.dest === 'LFPO' ? '' : ', prévoir 5 min'}.`, leg.dest === 'LFPO' ? 0 : kgMin(5));
  if (leg.turnMin != null && leg.turnMin <= 40) T('faible', `Escale courte à ${leg.dest} (${leg.turnMin} min)`, 'Le carburant du retour se décide avant le départ : avoir le chiffre en tête dès l\'arrivée.', 0);
  if (f.tankering) T('faible', 'Tankering prévu par l\'OFP', `${f.tankering} kg déjà inclus dans l'OFP.`, 0);
  threats.sort((a, b) => LVL[a.level] - LVL[b.level]);
  const sum = threats.reduce((a, t) => a + t.kg, 0);
  const proposed = sum ? Math.ceil((mini + sum) / 100) * 100 : mini;
  const add = proposed - mini, round = add - sum;
  const reason = threats.length ? threats.filter((t) => t.kg).map((t) => `${t.title} +${t.kg} kg`).join(' ; ') || 'Menaces sans effet carburant direct' : 'Aucune menace carburant identifiée : carburant OFP suffisant';
  return { mini, proposed, add, round, threats, reason, lines: [], block: f.block ?? null, taxi: f.taxi ?? null, ofp: f };
}

// ---------------------------------------------------------------- turbulence (briefing PNC)
// Montée / descente : vent fort ou rafales au sol (METAR, TAF à l'heure utile), cisaillement dans le log de nav.
// Croisière : jet (≥ 120 kt) ou forte variation de vent entre deux points du log.
function turbulence(leg, W = {}) {
  const out = { clb: [], crz: [], des: [] };
  const strong = (w) => {
    const tk = [w?.metar || '', ...(w?.groups || []).flatMap((g) => g.wx)].join(' ');
    const g = Math.max(0, ...[...tk.matchAll(/\b\d{3}\d{2,3}G(\d{2,3})KT\b/g)].map((m) => +m[1]));
    const k = Math.max(0, ...[...tk.matchAll(/\b(?:\d{3}|VRB)(\d{2,3})(?:G\d{2,3})?KT\b/g)].map((m) => +m[1]));
    return g >= 25 ? `rafales ${g} kt` : k >= 20 ? `vent ${k} kt` : null;
  };
  const sd = strong(W.dep), sa = strong(W.dest);
  if (sd) out.clb.push(`${sd} au départ`);
  if (sa) out.des.push(`${sa} à l'arrivée`);
  const wn = leg.nav?.winds || [];
  const vec = (w) => [w.spd * Math.sin(w.dir * Math.PI / 180), w.spd * Math.cos(w.dir * Math.PI / 180)];
  let jet = 0;
  for (let i = 1; i < wn.length; i++) {
    const a = wn[i - 1], b = wn[i];
    const [ax, ay] = vec(a), [bx, by] = vec(b);
    const d = Math.round(Math.hypot(bx - ax, by - ay));
    const ph = b.ph === 'crz' && a.ph === 'crz' ? 'crz' : b.ph === 'des' ? 'des' : a.ph === 'clb' ? 'clb' : 'crz';
    if (d >= (ph === 'crz' ? 30 : 40)) out[ph].push(`cisaillement ${a.spd} → ${b.spd} kt vers ${b.id}`);
    if (b.ph === 'crz') jet = Math.max(jet, b.spd);
  }
  if (jet >= 120) out.crz.push(`jet ${jet} kt`);
  for (const k of Object.keys(out)) out[k] = [...new Set(out[k])].slice(0, 2);
  return out;
}

// ---------------------------------------------------------------- terrains en route
function enroute(leg, tafs = {}) {
  const pts = leg.nav?.pts || [];
  if (pts.length < 2) return { rows: [], dropped: [] };
  const known = Object.fromEntries(pts.filter((p) => /^[A-Z]{4}$/.test(p.id)).map((p) => [p.id, p]));
  const seen = new Set([leg.dep, leg.dest]);
  const rows = [], dropped = [];
  for (const w of leg.wx) {
    if (!['En route', 'Dégagement en route', 'Dégagement'].includes(w.role) || seen.has(w.ad)) continue;
    seen.add(w.ad);
    const isAltn = w.role !== 'En route';
    const ab = abeam(w.ad, pts, leg.nav.tte, known);
    if (!isAltn && (!ab || ab.atStart || ab.atEnd || ab.distNm > 150 || ab.min == null || ab.min < 20)) { dropped.push(w.ad); continue; }
    const base = leg.etot ?? leg.std;
    let pass = ab?.min != null ? base + ab.min * MIN : null;
    if (w.role === 'Dégagement') pass = (leg.eta ?? leg.sta) + (leg.fuel?.altnTime ? (+leg.fuel.altnTime.slice(0, 2) * 60 + +leg.fuel.altnTime.slice(2)) * MIN : 0);
    // TAF : seulement le morceau utile, passage ± 1 h (ERA : passage au travers, sinon milieu du vol).
    const taf = w.taf || tafs[w.ad]?.taf || null;
    const tw = pass ?? (base + (leg.trip ? (+leg.trip.replace(':', '').slice(0, 2) * 60 + +leg.trip.replace(':', '').slice(2)) * MIN / 2 : 0));
    const groups = taf && tw ? tafWindow(taf, monthMin(tw - H), monthMin(tw + H)) : [];
    rows.push({
      ad: w.ad, name: CITY[w.ad] || w.name, role: w.role === 'Dégagement' ? 'ALTN' : w.role === 'Dégagement en route' ? 'ERA' : null,
      pass: w.role === 'Dégagement en route' ? null : pass, eraWin: w.role === 'Dégagement en route' ? leg.eraWin : null, distNm: ab?.distNm ?? null,
      tafWin: groupsText(groups) || null, hz: [...hazardsOf(groups.flatMap((g) => g.wx)).values()],
      cat: stationCard(leg.station, w.ad)?.cat || [],
    });
  }
  rows.sort((a, b) => (a.role ? 1 : 0) - (b.role ? 1 : 0) || (a.pass ?? 9e15) - (b.pass ?? 9e15));
  return { rows, dropped };
}

// ---------------------------------------------------------------- assemblage
function legFromNext(prev) {
  const n = prev.next;
  return { flight: n.flight, dep: n.dep, dest: n.dest, std: n.std, sta: n.sta, eta: null, etot: null, partial: true,
    names: prev.names, block: prev.nextBlock, fuel: { block: prev.nextBlock ? +prev.nextBlock : null }, reg: prev.reg, type: prev.type,
    wx: [], notams: [], station: prev.station, messages: [], mel: [] };
}

export function buildPreparation(dossiers, opts = {}) {
  const seenLeg = new Set();
  const legs = dossiers.map((d) => {
    const l = AB.parseDossier(d.pages, d.fileName);
    // Créneau (CTOT / SLOT) et fouille avion, s'ils figurent dans le dossier.
    const t = d.pages.join('\n');
    const c = /\b(?:CTOT|SLOT)\s*[:=]?\s*(\d{2}:?\d{2})\s*Z?\b/.exec(t);
    if (c) l.ctot = c[1].replace(/^(\d{2})(\d{2})$/, '$1:$2') + 'Z';
    const f = /(?:FOUILLE|SECURITY SEARCH|AIRCRAFT SEARCH)[^\n]{0,50}/i.exec(t);
    if (f) l.search = f[0].trim();
    return l;
  }).filter((l) => l.flight)
    .filter((l) => !seenLeg.has(l.flight + l.std) && seenLeg.add(l.flight + l.std))
    .sort((a, b) => (a.std ?? 0) - (b.std ?? 0));
  if (!legs.length) return null;
  const all = [...legs];
  const lastLoaded = legs[legs.length - 1];
  // Retour non chargé : seulement pour un aller seul dont le vol suivant revient à la base.
  if (legs.length === 1 && lastLoaded.next?.flight && lastLoaded.next.dest === legs[0].dep) all.push(legFromNext(lastLoaded));
  for (const l of all) {
    l.turnMin = l.next?.std && l.sta ? Math.round((l.next.std - l.sta) / MIN) : null;
    l.turnEtaMin = l.next?.std && l.eta ? Math.round((l.next.std - l.eta) / MIN) : null;
    l.depName = CITY[l.dep] || l.names?.[l.dep]?.name; l.destName = CITY[l.dest] || l.names?.[l.dest]?.name;
    l.depIata = l.names?.[l.dep]?.iata; l.destIata = l.names?.[l.dest]?.iata;
    l.altnName = CITY[l.altn] || l.names?.[l.altn]?.name; l.eraName = CITY[l.era] || l.names?.[l.era]?.name;
  }

  // TAF de tous les dossiers, par terrain (un leg non chargé réutilise ceux des autres).
  const tafs = {};
  for (const l of legs) for (const w of l.wx) tafs[w.ad] ||= w;

  const wxByLeg = {};
  for (const leg of all) {
    const get = (role, ad) => leg.wx.find((w) => w.role === role && w.ad === ad) || tafs[ad];
    const etot = leg.etot ?? leg.std, eta = leg.eta ?? leg.sta;
    const st = (ad) => stationCard(leg.station, ad);
    const mk = (role, ad, a, b, extra = {}) => wxLine(get(role, ad), role, a, b, leg, { ad, datis: st(ad)?.datis, cat: st(ad)?.cat || [], borrowed: leg.partial, ...extra });
    wxByLeg[leg.flight] = {
      dep: mk('Départ', leg.dep, etot - H, etot + H, { rwy: leg.depRwy, proc: leg.sid }),
      dest: mk('Arrivée', leg.dest, eta - H, eta + H, { rwy: leg.arrRwy, proc: leg.star }),
      altn: leg.altn ? mk('Dégagement', leg.altn, eta - 0.5 * H, eta + 1.5 * H) : null,
      era: leg.era ? mk('Dégagement en route', leg.era, etot, eta, { win: leg.eraWin }) : null,
    };
  }

  // NOTAM : union des dossiers, actifs dans la journée ; les fiches STATION INFO vont à la fiche escale.
  const t0 = all[0].std - H, t1 = (all[all.length - 1].eta ?? all[all.length - 1].sta) + 2 * H;
  const notams = {};
  const company = {};
  const seenId = new Set();
  for (const leg of legs) for (const n of leg.notams) {
    if (seenId.has(n.ad + n.id)) continue;
    seenId.add(n.ad + n.id);
    if (/STATION INFO/.test(n.body) || !activeAt(n, t0, t1)) continue;
    let role = n.role;
    for (const l of all) { if (n.ad === l.dep) role = best(role, 'Départ'); if (n.ad === l.dest) role = best(role, 'Arrivée'); if (n.ad === l.altn) role = best(role, 'Dégagement'); }
    const item = { ad: n.ad, id: n.id, tags: tagNotam(n.body), company: n.company, fr: frNotam(n.body), line: notamLine(n), when: notamWhen(n), from: n.from, to: n.to, body: n.body.slice(0, 1500), daily: daily(n.body) };
    if (n.company) (company[n.ad] ||= []).push(item);
    const key = n.role === 'FIR' ? `FIR ${n.ad}` : n.ad;
    const e = (notams[key] ||= { role, list: [] });
    e.role = best(e.role, role);
    e.list.push(item);
  }
  const weight = (n) => Math.max(0, ...n.tags.map((t) => t.w)) + (n.company ? 0.5 : 0) + (isTaxi(n.body) ? 0.6 : 0) - (/\b(MASTS?|TREE|OIL RIG)\b/.test(n.body) ? 1 : 0);
  for (const v of Object.values(notams)) v.list.sort((a, b) => weight(b) - weight(a));
  const notamsSorted = Object.fromEntries(Object.entries(notams).sort(([, a], [, b]) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role)));

  const plan = (ad, ofpRwy, wxText, cat, arr = true, a = t0, b = t1) => rwyPlan(ad, { ofpRwy, wxText, cat, lines: rwyLines(ad, notams[ad]?.list, a, b), ap: opts.ap, arr });
  for (const v of Object.values(wxByLeg)) for (const x of Object.values(v)) if (x) x.plan = plan(x.ad, x.rwy, x.tafWin || x.metar, x.cat || [], x.role !== 'Départ', x.from ?? t0, x.to ?? t1);
  const tem = buildTem(all, wxByLeg, notams);
  const fuel = Object.fromEntries(all.map((l) => [l.flight, l.partial
    ? { mini: null, proposed: null, lines: [`OFP du ${l.flight} non chargé : bloc prévu ${l.fuel?.block ? l.fuel.block.toLocaleString('fr-FR') + ' kg' : 'non trouvé'} (dossier aller). Charger son dossier pour le calcul.`] }
    : fuelChoice(l, wxByLeg[l.flight], notams, tafs, plan)]));
  // Les menaces carburant fortes (matrice 08-01-07) ont aussi leur ligne TEM avec la mitigation.
  const MIT = [
    [/^Avion plus chargé/, (l, t) => `Faire refaire l'OFP par le Dispatch avec la ZFW réelle ; vérifier l'OptiClimb (vitesses, niveaux) ; à défaut emporter +${t.kg} kg`],
    [/^Remise de gaz/, (l, t) => `Emporter +${t.kg} kg (une 2e approche) ; briefer la remise de gaz, les limites de vent et le windshear ; décider tôt du dégagement ${l.altn || ''}`],
    [/^Dégagement .* dans la même météo/, (l, t) => `Prendre l'ALTN épargné de l'OFP (+${t.kg} kg) ; le faire mettre dans l'OFP ; garder ${l.altn || ''} en secours`],
    [/^Orages \/ CB au dégagement/, (l, t) => `Emporter +${t.kg} kg (ligne 4) ; demander au Dispatch un ALTN hors orages ; relire le TAF ${l.altn || ''} avant de signer`],
    [/^Orages/, (l, t) => `Emporter +${t.kg} kg (ligne 4) ; contourner au radar ; briefer la remise de gaz et le dégagement ${l.altn || ''}`],
    [/^LVP possibles à l'arrivée|^Brouillard du soir/, (l, t) => `Emporter +${t.kg} kg minimum (ligne 3) ; briefer LVP et CAT II/III ; +350 kg par tranche de 10 min de retard (ligne 5) ; vérifier ALTN ${l.altn || ''}`],
  ];
  for (const l of all) for (const t of fuel[l.flight]?.threats || []) {
    const m = MIT.find(([re]) => re.test(t.title));
    if (m && !tem.some((x) => x.title === t.title)) tem.push({ level: t.level, title: t.title, why: t.why, parade: m[1](l, t) });
  }
  tem.sort((a, b) => (LVL[a.level] ?? 9) - (LVL[b.level] ?? 9));

  // Fiche escale
  const ads = uniq(all.flatMap((l) => [l.dep, l.dest]));
  const station = Object.fromEntries(ads.map((ad) => [ad, stationCard(legs[0].station, ad)]));
  const outstations = Object.fromEntries(ads.map((ad) => [ad, legs[0].outstations?.[ad] || null]));
  const cityWords = (ad) => uniq([CITY[ad], legs[0].names?.[ad]?.name?.split(/[ /(]/)[0]].filter(Boolean).map((x) => x.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')));
  const notices = Object.fromEntries(ads.map((ad) => [ad, uniq(legs.flatMap((l) => l.messages)).filter((m) => cityWords(ad).some((w) => m.title.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(w)))]));

  const enr = Object.fromEntries(legs.map((l) => [l.flight, enroute(l, tafs)]));
  for (const e of Object.values(enr)) for (const r of e.rows) r.plan = plan(r.ad, null, r.tafWin, r.cat);
  const first = all[0], last = all[all.length - 1];
  const commute = opts.commuteMin ?? 40;
  const showUp = first.std ? first.std - 75 * MIN : null;
  const lastSta = last.sta ?? last.eta;

  const tzLine = ['Z = UTC', ...uniq(all.flatMap((l) => [l.dep, l.dest])).map((ad) => {
    const off = utcOffset(ad, first.std);
    return off == null ? null : `${CITY[ad] || ad} = UTC${off >= 0 ? '+' : ''}${off}`;
  }).filter(Boolean)];

  return {
    version: 4, source: 'AvioBook', createdAt: new Date().toISOString(),
    files: dossiers.map((d) => d.fileName), pages: dossiers.reduce((a, d) => a + d.pages.length, 0),
    legs: all.map(({ wx, notams: _n, names, station: _s, outstations: _o, messages, nav, ...l }) => ({ ...l, tropo: nav?.tropo ?? null, tocTemp: nav?.tocTemp ?? null, navPts: nav?.pts || [], tte: nav?.tte || {}, levels: nav?.levels || [] })),
    wxByLeg: Object.fromEntries(Object.entries(wxByLeg).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([r, x]) => [r, x && { ...x, hz: [...x.hz.values()], groups: undefined }]))])),
    notams: notamsSorted, company, tem, fuel, turb: Object.fromEntries(all.map((l) => [l.flight, turbulence(l, wxByLeg[l.flight])])), station, outstations, notices, enroute: enr, report: legs[0].report,
    authorized: Object.entries(legs[0].outstations || {}).filter(([, o]) => /A320|Dégagement/.test(o.dest || '')).map(([icao, o]) => ({ icao, city: o.city, dest: o.dest })),
    wxAll: Object.fromEntries(Object.entries(tafs).map(([ad, w]) => [ad, { metar: w.metar, taf: w.taf, name: w.name }])),
    stationAll: Object.fromEntries(Object.keys(legs[0].station || {}).map((ad) => [ad, stationCard(legs[0].station, ad)])),
    tzLine: uniq(tzLine).join(' · '),
    commute, commuteLabel: opts.commuteLabel || 'trajet',
    showUp, leaveHome: showUp ? showUp - commute * MIN : null,
    lastSta, lastEta: last.eta ?? null, home: lastSta ? lastSta + (30 + commute) * MIN : null,
    homeEta: last.eta ? last.eta + (30 + commute) * MIN : null,
    messages: legs[0].messages,
  };
}

export const cityName = (icao) => CITY[icao] || icao;
