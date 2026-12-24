// Briefing TO2Go, sur le modèle des briefings PPV :
// Programme · Avion et équipage · Météo à l'heure utile · NOTAM par terrain ·
// Menaces (TEM) et décisions · À vérifier.
// Tout est calculé sur l'appareil, par heuristiques. Les formats exacts de l'OFP
// AvioBook sont à calibrer sur de vrais dossiers.

import * as AB from './aviobook.js?v=0.12.14';

const MONTHS = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
const ICAO_RE = '(?:L[A-Z]{3}|E[A-Z]{3}|G[A-Z]{3}|D[A-Z]{3}|H[A-Z]{3}|O[A-Z]{3}|B[A-Z]{3})';
const FLIGHT_RE = /\b(?:TO|TVF)\s?(\d{3,4})[A-Z]?\b/g;

export const AIRPORT_NAMES = {
  LFPO: 'Orly', LFPG: 'Charles-de-Gaulle', LFBO: 'Toulouse', LFML: 'Marseille', LFLL: 'Lyon', LFMN: 'Nice',
  LFBD: 'Bordeaux', LFRS: 'Nantes', LFRN: 'Rennes', LFSB: 'Bâle-Mulhouse', LFMT: 'Montpellier', LFKJ: 'Ajaccio',
  LFKB: 'Bastia', LFOB: 'Beauvais', LPPT: 'Lisbonne', LPFR: 'Faro', LPPR: 'Porto', LPMA: 'Madère', GMMX: 'Marrakech',
  GMAD: 'Agadir', GMFF: 'Fès', GMMN: 'Casablanca', GMTT: 'Tanger', GMME: 'Rabat', DTTA: 'Tunis', DTTJ: 'Djerba',
  DTMB: 'Monastir', DAAG: 'Alger', LEMD: 'Madrid', LEBL: 'Barcelone', LEPA: 'Palma', LEMG: 'Malaga', LEAL: 'Alicante',
  GCLP: 'Gran Canaria', GCTS: 'Tenerife Sud', GCRR: 'Lanzarote', GCFV: 'Fuerteventura', LIRF: 'Rome', LIMC: 'Milan',
  LIPZ: 'Venise', LICC: 'Catane', LIRN: 'Naples', LGAV: 'Athènes', LGIR: 'Héraklion', LGRP: 'Rhodes', LTFM: 'Istanbul',
  LTAI: 'Antalya', HECA: 'Le Caire', HEGN: 'Hurghada', OJAQ: 'Aqaba', LLBG: 'Tel Aviv', EBBR: 'Bruxelles', EHAM: 'Amsterdam',
  LSGG: 'Genève', LCLK: 'Larnaca', LMML: 'Malte', LDDU: 'Dubrovnik', HESH: 'Sharm el-Sheikh', LFTH: 'Toulon', LFMP: 'Perpignan',
};
const adName = (c) => (AIRPORT_NAMES[c] ? `${c} ${AIRPORT_NAMES[c]}` : c);

const uniq = (a) => [...new Set(a)];
const pad = (n) => String(n).padStart(2, '0');
export const fmtZ = (min) => (min == null ? '—' : `${pad(Math.floor(((min % 1440) + 1440) % 1440 / 60))}:${pad(((min % 60) + 60) % 60)}`);
const hhmmToMin = (s) => { const m = /(\d{2}):?(\d{2})/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; };
const first = (re, text, g = 1) => { const m = re.exec(text); return m ? m[g] : null; };

// ------------------------------------------------------------------ Date
export function findDate(text) {
  let m = /\b(\d{2})(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)(\d{2,4})\b/.exec(text);
  if (m) return { day: +m[1], month: MONTHS[m[2]], year: +(m[3].length === 2 ? '20' + m[3] : m[3]) };
  m = /\b(\d{2})\/(\d{2})\/(20\d{2})\b/.exec(text);
  if (m) return { day: +m[1], month: +m[2], year: +m[3] };
  return null;
}

// ------------------------------------------------------------------ Legs
// Découpe le texte en sections, une par numéro de vol, puis lit les champs de l'OFP.
export function splitLegs(text) {
  const hits = [...text.matchAll(FLIGHT_RE)];
  const order = uniq(hits.map((m) => m[1]));
  // Chaque section commence au début de la ligne où le vol apparaît pour la première fois.
  const starts = order.map((n) => text.lastIndexOf('\n', hits.find((m) => m[1] === n).index) + 1);
  return order.map((n, i) => ({ flight: 'TO' + n, text: text.slice(starts[i], starts[i + 1] ?? text.length) }));
}

export function parseLeg(flight, t) {
  const pair = new RegExp(`\\b(${ICAO_RE})\\s?[-/]\\s?(${ICAO_RE})\\b`).exec(t);
  const leg = {
    flight,
    dep: pair?.[1] || null,
    dest: pair?.[2] || null,
    std: hhmmToMin(first(/\b(?:STD|SOBT|ETD)\W{0,3}(\d{2}:?\d{2})/, t)),
    sta: hhmmToMin(first(/\b(?:STA|SIBT)\W{0,3}(\d{2}:?\d{2})/, t)),
    eta: hhmmToMin(first(/\bETA\W{0,3}(\d{2}:?\d{2})/, t)),
    etot: hhmmToMin(first(/\b(?:ETOT|CTOT)\W{0,3}(\d{2}:?\d{2})/, t)),
    trip: first(/\bTRIP\b[^\n]*?\b(\d{1,2}[:.]\d{2})\b/, t),
    tripFuel: first(/\bTRIP\s+(?:FUEL\s+)?(\d{3,5})\b/, t),
    block: first(/\b(?:BLOCK|BLOCK FUEL|BLK|TOTAL FUEL)\W{0,3}(\d{4,5})\b/, t),
    extra: first(/\bEXTRA\W{0,3}(\d{1,5})\b/, t),
    fl: first(/\b(?:INIT(?:IAL)?\s+FL|CRZ\s+FL|FL)\s?(\d{3})\b/, t),
    ci: first(/\b(?:CI|COST INDEX)\W{0,3}(\d{1,3})\b/, t),
    wind: first(/\b(?:AVG\s+W\/C|AVG\s+WIND|W\/C|WC)\W{0,3}([PM+\-]\s?\d{1,3})\b/, t),
    altn: first(new RegExp(`\\b(?:ALTN|ALTERNATE|DEST ALTN)\\W{0,3}(${ICAO_RE})\\b`), t),
    era: first(new RegExp(`\\b(?:ERA|EN ?ROUTE ALTN|ERA ALTN)\\W{0,3}(${ICAO_RE})\\b`), t),
    pax: first(/\bPAX\W{0,3}(\d{1,3})\b/, t),
    reg: first(/\b(F-H[A-Z]{3}|F-G[A-Z]{3}|FH[A-Z]{3})\b/, t),
    type: first(/\b(A20N|A320|A21N|A321|B738|B38M|B737)\b/, t),
    ofpVersion: first(/\b(?:OFP|PLAN|RELEASE)\s*(?:NR|NO|VERSION|V|#)?\.?\s*(\d{1,2})\b/, t),
    provisional: /\b(PRELIM\w*|PROVISIONAL|PROVISOIRE|DRAFT|NOT RELEASED)\b/.test(t),
    route: (/(?:^|\n)([A-Z]{2,5}\d[A-Z] (?:[A-Z0-9/]+ ){3,}[A-Z0-9/]+)/.exec(t) || [])[1]?.trim() || null,
    mel: uniq([...t.matchAll(/\bMEL\s*(?:ITEM\s*)?(\d{2}-\d{2}-\d{2}[A-Z]?)/g)].map((m) => m[1])),
    noMel: /\bMEL\b[^\n]{0,20}\b(NIL|NONE|N\/A)\b/.test(t),
    crew: first(/\b(?:CDB|CPT|CAPTAIN|CMD)\W{0,3}([A-Z][A-Za-zÀ-ÿ' -]{2,40})/, t),
  };
  if (leg.eta == null && leg.sta != null) leg.eta = leg.sta;
  if (leg.etot == null && leg.std != null) leg.etot = leg.std + 15;
  return leg;
}

// ------------------------------------------------------------------ Météo
export function extractWeather(text) {
  const lines = text.split(/\n/);
  const metars = {}, tafs = {};
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    const mm = /^(?:METAR|SPECI)?\s*(?:COR\s)?([A-Z]{4})\s(\d{6})Z\s/.exec(l);
    if (/^TAF\b/.test(l)) {
      let t = l;
      while (i + 1 < lines.length && /^\s*(BECMG|TEMPO|PROB\d\d|FM\d{6}|\d{4}\/\d{4}|[0-9]{5}(G\d\d)?KT|CAVOK|NSW|\d{4}\s)/.test(lines[i + 1])) t += ' ' + lines[++i].trim();
      const ad = (/^TAF\s(?:AMD\s|COR\s)?([A-Z]{4})/.exec(t) || [])[1];
      if (ad) tafs[ad] = t.replace(/\s+/g, ' ');
    } else if (mm && !/^TAF/.test(l)) {
      metars[mm[1]] = l.replace(/^(METAR|SPECI)\s/, '');
    }
  }
  return { metars, tafs };
}

// Découpe un TAF en groupes avec leur période de validité (minutes depuis le début du mois).
export function parseTaf(taf) {
  const tok = taf.split(' ');
  const toMin = (dd, hh) => +dd * 1440 + +hh * 60;
  const groups = [];
  let i = tok.findIndex((x) => /^\d{4}\/\d{4}$/.test(x));
  if (i < 0) return groups;
  const [a, b] = tok[i].split('/');
  let base = { kind: 'BASE', from: toMin(a.slice(0, 2), a.slice(2)), to: toMin(b.slice(0, 2), b.slice(2)), wx: [] };
  if (base.to < base.from) base.to += 31 * 1440;
  const validTo = base.to;
  groups.push(base);
  let cur = base;
  for (i = i + 1; i < tok.length; i++) {
    const x = tok[i];
    let m;
    if ((m = /^PROB(\d\d)$/.exec(x))) {
      const tempo = tok[i + 1] === 'TEMPO';
      if (tempo) i++;
      cur = { kind: `PROB${m[1]}${tempo ? ' TEMPO' : ''}`, wx: [] }; groups.push(cur);
    } else if (x === 'TEMPO' || x === 'BECMG') {
      cur = { kind: x, wx: [] }; groups.push(cur);
    } else if ((m = /^FM(\d{2})(\d{2})(\d{2})$/.exec(x))) {
      cur = { kind: 'FM', from: toMin(m[1], m[2]) + +m[3], to: validTo, wx: [] }; groups.push(cur);
    } else if (cur !== base && cur.from == null && (m = /^(\d{2})(\d{2})\/(\d{2})(\d{2})$/.exec(x))) {
      cur.from = toMin(m[1], m[2]); cur.to = toMin(m[3], m[4]); if (cur.to < cur.from) cur.to += 31 * 1440;
    } else {
      cur.wx.push(x);
    }
  }
  // BECMG : la nouvelle situation reste valable jusqu'à la fin du TAF.
  for (const g of groups) if (g.kind === 'BECMG') g.persistTo = validTo;
  return groups.filter((g) => g.from != null);
}

// Groupes du TAF qui s'appliquent entre t0 et t1 (minutes depuis le début du mois).
const cat = (x) => (/KT$|^VRB/.test(x) ? 'wind' : /^\d{4}$|^CAVOK$/.test(x) ? 'vis' : /^(FEW|SCT|BKN|OVC|VV|NSC|SKC)/.test(x) ? 'cloud' : /^(T[XN]|Q\d)/.test(x) ? 'other' : 'wx');
export function tafWindow(taf, t0, t1) {
  if (!taf) return [];
  const groups = parseTaf(taf).filter((g) => g.from < t1 && (g.persistTo ?? g.to) > t0).map((g) => ({ ...g, wx: [...g.wx] }));
  // Un BECMG terminé (ou un FM commencé) avant la fenêtre remplace les éléments correspondants de tout ce qui précède :
  // groupe de base, mais aussi BECMG / FM antérieurs (sinon leurs vieilles rafales restaient comptées).
  const lasting = groups.filter((g) => /^(BASE|BECMG|FM)$/.test(g.kind));
  lasting.forEach((g, i) => {
    if (!(g.kind === 'BECMG' && g.to <= t0) && !(g.kind === 'FM' && g.from <= t0)) return;
    const cats = new Set(g.wx.map(cat));
    if (g.wx.includes('NSW')) cats.add('wx');
    if (g.wx.includes('CAVOK')) { cats.add('cloud'); cats.add('wx'); }
    for (const p of lasting.slice(0, i)) p.wx = g.kind === 'FM' ? [] : p.wx.filter((x) => !cats.has(cat(x)) || cat(x) === 'other');
  });
  return groups.filter((g) => g.kind === 'BASE' || g.wx.length);
}

const HAZARDS = [
  { re: /^(?:\+|-|VC)?(?:TS\w*)$|^CB$|^\w+CB$/, key: 'ts', label: 'Orages / CB' },
  { re: /^FZ(RA|DZ|FG)$/, key: 'fz', label: 'Phénomènes givrants' },
  { re: /^(?:MI|BC|PR|VC)?FG$/, key: 'fg', label: 'Brouillard' },
  { re: /^BR$/, key: 'br', label: 'Brume' },
  { re: /^(?:\+|-)?(?:SH)?(SN|SG|PL|GR|GS)$/, key: 'sn', label: 'Neige / grêle' },
  { re: /^(SQ|FC|\+?SS|\+?DS)$/, key: 'sq', label: 'Grains / tempête' },
  { re: /^\d{3}\d{2,3}G(\d{2,3})KT$/, key: 'gust', label: 'Rafales', test: (m) => +m[1] >= 25 },
  { re: /^(?:VV|BKN|OVC)(\d{3})$/, key: 'ceil', label: 'Plafond bas', test: (m) => +m[1] <= 4 },
  { re: /^(\d{4})$/, key: 'vis', label: 'Visibilité réduite', test: (m) => +m[1] < 800 },
  { re: /^(\d{4})$/, key: 'vis1600', label: 'Visibilité ≤ 1600 m', test: (m) => +m[1] <= 1600 && +m[1] >= 800 },
];

export function hazardsOf(tokens) {
  const out = new Map();
  for (const x of tokens) for (const h of HAZARDS) {
    const m = h.re.exec(x);
    if (m && (!h.test || h.test(m))) out.set(h.key, h.label);
  }
  return out;
}

export function metarTemp(metar) {
  const m = /\s(M?\d{2})\/(M?\d{2})\s/.exec(' ' + (metar || '') + ' ');
  return m ? +m[1].replace('M', '-') : null;
}

// ------------------------------------------------------------------ NOTAM
const NOTAM_KEYS = [
  [/\bRWY\b[^.]*\b(CLSD|CLOSED|CLOSURES?)\b|\b(CLSD|CLOSED|CLOSURES?)\b[^.]*\bRWY\b/, 'Piste fermée', 'rwy'],
  [/\b(MINIMA?|MNM|RVR)\b[^.]*\b(MODIFIED|CHANGED|RAISED|NOT APPLICABLE|NOT AVBL|READ)\b/, 'Minima / RVR modifiés', 'minima'],
  [/\b(ILS|LOC|GP|GS|VOR|DME|NDB)\b[^.]*\b(U\/S|UNSERVICEABLE|OUT OF SERVICE|NOT AVBL)\b/, 'Moyen radio hors service', 'navaid'],
  [/\bCAT\s?(II|III|I)\b[^.]*\b(NOT AVBL|DOWNGRADED|SUSPENDED)\b|\bDOWNGRADED\b/, 'Catégorie ILS réduite', 'cat'],
  [/\b(SID|STAR|APCH|IAP|PROC\w*)\b[^.]*\b(SUSPENDED|NOT AVBL|WITHDRAWN|TEMPO)\b/, 'Procédures modifiées', 'proc'],
  [/\bTWY\b[^.]*\b(CLSD|CLOSED)\b/, 'Taxiway fermé', 'twy'],
  [/\b(CRANE|OBST)\w*\b/, 'Obstacle / grue', 'obst'],
  [/\bBIRD\w*\b/, 'Péril aviaire', 'bird'],
  [/\b(GPS|GNSS)\b[^.]*\b(JAMMING|INTERFERENCE|UNRELIABLE|OUTAGE)\b/, 'Brouillage GNSS', 'gnss'],
  [/\bFUEL\b[^.]*\b(NOT AVBL|UNAVAILABLE|SHORTAGE|LIMITED)\b/, 'Carburant limité', 'fuel'],
  [/\bLVP\b/, 'LVP', 'lvp'],
  [/\b(STRIKE|GREVE|INDUSTRIAL ACTION)\b/, 'Grève', 'strike'],
  [/\bAD\b[^.]*\b(CLSD|CLOSED)\b|\bNOT AVBL AS ALTN\b/, 'Terrain fermé / non utilisable en dégagement', 'ad'],
];

export function extractNotams(text) {
  const parts = text.split(/(?=\b[A-Z]\d{4}\/\d{2}\b)/).filter((p) => /^[A-Z]\d{4}\/\d{2}/.test(p));
  return parts.map((p) => {
    const raw = p.replace(/\s+/g, ' ').trim().slice(0, 700);
    const ad = (/\bA\)\s?([A-Z]{4})/.exec(raw) || /^[A-Z]\d{4}\/\d{2}\s+(?:NOTAM\w?\s+)?([A-Z]{4})\b/.exec(raw) || [])[1] || '—';
    const tags = NOTAM_KEYS.filter(([re]) => re.test(raw)).map(([, label, key]) => ({ label, key }));
    const body = (/\bE\)\s?(.*?)(?:\s[FG]\)\s|$)/.exec(raw) || [])[1] || raw;
    return { id: raw.slice(0, 8), ad, tags, body: body.slice(0, 400), raw };
  });
}

// ------------------------------------------------------------------ TEM
// Chaque menace : { threat, effect, counter, doc } — doc = mot-clé à chercher dans la Bibliothèque.
function buildTem(legs, wxRows, notams) {
  const tem = [];
  const byAd = (ad) => wxRows.filter((r) => r.ad === ad);
  const has = (r, k) => r.hazards.has(k);

  for (const leg of legs) {
    const dest = byAd(leg.dest).find((r) => r.role.startsWith('Arrivée'));
    const altn = byAd(leg.altn).find((r) => r.role.startsWith('Dégagement'));
    const destFog = dest && (has(dest, 'fg') || has(dest, 'vis'));
    const altnFog = altn && (has(altn, 'fg') || has(altn, 'vis'));
    if (destFog) {
      tem.push({
        threat: `Brouillard / visibilité réduite prévus à ${adName(leg.dest)} vers l'arrivée du ${leg.flight}`,
        effect: altnFog ? 'Destination et dégagement touchés en même temps : LVP, attente, déroutement' : 'LVP, attente, approche CAT II/III',
        counter: altnFog
          ? `Choisir un dégagement hors de la même masse d'air que ${leg.dest}/${leg.altn}, prévoir du carburant pour l'attente, relire TAF et METAR juste avant le départ`
          : 'Relire le TAF avant le départ, vérifier la CAT disponible, prévoir du carburant pour l\'attente. Le CDB est PF dès que les LVP sont actives',
        doc: 'LVO',
      });
    } else if (altnFog) {
      tem.push({ threat: `Dégagement ${adName(leg.altn)} sous brouillard possible à l'heure utile`, effect: 'Dégagement non conforme aux minima de planification', counter: 'Comparer le TAF aux minima de planification du dégagement, envisager un autre dégagement', doc: 'minima dégagement' });
    }
  }

  const mainRoles = /^(Départ|Arrivée|Dégagement)/;
  for (const r of wxRows.filter((x) => mainRoles.test(x.role))) {
    if (r.role.startsWith('Départ') && (has(r, 'ceil') || has(r, 'vis') || has(r, 'vis1600') || has(r, 'fg'))) {
      tem.push({ threat: `Plafond bas / visibilité réduite possibles au départ de ${adName(r.ad)}`, effect: 'Minima de décollage, retour impossible au terrain de départ', counter: 'Vérifier minima de décollage et besoin d\'un dégagement au décollage, briefer le retour immédiat', doc: 'minima décollage' });
    }
    if (has(r, 'ts')) tem.push({ threat: `Orages / CB à ${adName(r.ad)} (${r.role.toLowerCase()})`, effect: 'Cisaillement, turbulence, déroutement', counter: 'Briefer l\'évitement radar et le windshear, carburant pour contourner ou attendre', doc: 'windshear' });
    if (has(r, 'gust')) tem.push({ threat: `Rafales à ${adName(r.ad)} (${r.role.toLowerCase()})`, effect: 'Vent traversier, approche instable', counter: 'Vérifier les limites de vent traversier et la piste en service', doc: 'vent traversier' });
    if (has(r, 'fz') || has(r, 'sn')) tem.push({ threat: `Précipitations givrantes / neige à ${adName(r.ad)}`, effect: 'Dégivrage, contamination de piste', counter: 'Prévoir le dégivrage et les performances piste contaminée', doc: 'temps froid' });
    if (r.temp != null && r.temp <= 5 && r.role.startsWith('Départ') && (has(r, 'br') || has(r, 'fg') || has(r, 'vis') || has(r, 'vis1600'))) {
      tem.push({ threat: `Givrage au sol à ${adName(r.ad)} (OAT ${r.temp} °C, brume)`, effect: 'Givre ou glace sur les moteurs au roulage', counter: 'Si brume ou visibilité ≤ 1600 m : ENG ANTI ICE ON', doc: 'temps froid' });
    }
  }

  const temRoles = ['Départ', 'Arrivée', 'Dégagement', 'Dégagement en route', 'Dégagement décollage'];
  const keyNotams = notams.filter((n) => (!n.role || temRoles.includes(n.role)) && n.tags.some((t) => ['rwy', 'navaid', 'cat', 'proc', 'ad', 'strike', 'gnss', 'fuel', 'minima'].includes(t.key)));
  const notamAds = uniq(keyNotams.map((n) => n.ad));
  for (const ad of notamAds) {
    const labels = uniq(keyNotams.filter((n) => n.ad === ad).flatMap((n) => n.tags.map((t) => t.label)));
    tem.push({ threat: `NOTAM ${adName(ad)} : ${labels.join(', ').toLowerCase()}`, effect: 'Configuration ou procédures différentes de l\'habitude', counter: 'Lire les NOTAM complets, comparer SID/STAR de l\'OFP avec les cartes en vigueur, confirmer à l\'ATIS', doc: ad });
  }

  for (const leg of legs) {
    if (leg.provisional) tem.push({ threat: `OFP du ${leg.flight} provisoire${leg.ofpVersion ? ' (v' + leg.ofpVersion + ')' : ''}`, effect: 'Carburant, dégagement ou niveau qui changent', counter: 'Travailler sur l\'OFP final', doc: null });
    if (leg.mel.length) tem.push({ threat: `${leg.reg || 'Avion'} sous MEL ${leg.mel.map((m) => m.ref || m).join(', ')}`, effect: 'Limitations opérationnelles', counter: leg.mel.some((m) => m.ops) ? 'Au moins un item avec procédure opérationnelle (O) : la relire et la briefer' : 'Items sans procédure opérationnelle, vérifier les éventuelles limitations', doc: 'MEL' });
  }
  for (const leg of legs) {
    if (leg.turn != null && leg.turn <= 50) tem.push({ threat: `Escale courte de ${leg.turn} min à ${adName(leg.dest)} avant le ${leg.nextFlight}${leg.turnEta != null && leg.turnEta < leg.turn ? ` (${leg.turnEta} min avec l'ETA)` : ''}`, effect: 'Préparation pressée, erreurs de saisie', counter: 'Préparer le retour pendant la croisière aller, garder les cross-checks', doc: null });
  }
  if (legs.length >= 2 && legs[0].sta != null && legs[1].std != null) {
    const turn = legs[1].std - legs[0].sta;
    if (turn > 0 && turn <= 50) tem.push({ threat: `Escale courte de ${turn} min à ${adName(legs[0].dest)}`, effect: 'Préparation pressée, erreurs de saisie', counter: 'Préparer le retour pendant la croisière aller, garder les cross-checks', doc: null });
  }
  return tem;
}

// ------------------------------------------------------------------ Briefing
export function buildBriefing(pageTexts, fileName) {
  if (AB.isAvioBook(pageTexts.join('\n'))) return buildAvioBook(pageTexts, fileName);
  const text = pageTexts.join('\n').toUpperCase();
  const date = findDate(text);
  const legs = splitLegs(text).map((l) => parseLeg(l.flight, l.text)).filter((l) => l.dep && l.dest).slice(0, 6);
  const { metars, tafs } = extractWeather(text);
  const notams = extractNotams(text);
  const day = date?.day ?? (() => { const t = Object.values(tafs)[0]; const m = t && /\s(\d{2})\d{4}Z\s/.exec(t); return m ? +m[1] : null; })();
  const abs = (min) => (day == null || min == null ? null : day * 1440 + min);

  // Tableau météo : un terrain par rôle, avec la prévision à l'heure utile.
  const wxRows = [];
  const addRow = (ad, role, t0, t1) => {
    if (!ad) return;
    const groups = tafWindow(tafs[ad], abs(t0) ?? -1e9, abs(t1) ?? 1e9);
    const tokens = groups.flatMap((g) => g.wx);
    wxRows.push({
      ad, role,
      when: t0 == null ? '—' : t1 - t0 > 90 ? `${fmtZ(t0)}–${fmtZ(t1)}` : `~${fmtZ(t0)}`,
      forecast: groups.map((g) => (g.kind === 'BASE' ? '' : g.kind + ' ') + g.wx.join(' ')).join(' · ') || (tafs[ad] ? '—' : 'TAF absent du dossier'),
      hazards: hazardsOf(tokens),
      temp: metarTemp(metars[ad]),
      metar: metars[ad] || null,
    });
  };
  for (const l of legs) {
    addRow(l.dep, `Départ ${l.flight}`, l.etot ?? l.std, (l.etot ?? l.std) != null ? (l.etot ?? l.std) + 60 : null);
    addRow(l.dest, `Arrivée ${l.flight}`, l.eta != null ? l.eta - 60 : null, l.eta != null ? l.eta + 60 : null);
    addRow(l.altn, `Dégagement ${l.flight}`, l.eta, l.eta != null ? l.eta + 120 : null);
    if (l.era) addRow(l.era, `Dégagement en route ${l.flight}`, l.std, l.eta);
  }
  // Terrains présents dans le dossier mais sans rôle identifié.
  const known = new Set(wxRows.map((r) => r.ad));
  for (const ad of Object.keys(tafs)) if (!known.has(ad)) addRow(ad, 'Autre terrain du dossier', null, null);

  const tem = buildTem(legs, wxRows, notams);

  const checks = [];
  if (legs.some((l) => l.provisional)) checks.push('OFP finaux : carburant, dégagements, niveaux');
  checks.push('NOTAM complets des terrains de départ, d\'arrivée et de dégagement');
  if (legs.length >= 2) checks.push(`Avant le ${legs[legs.length - 1].flight} : nouveaux TAF de ${uniq([legs[legs.length - 1].dest, legs[legs.length - 1].altn].filter(Boolean)).join(', ')}, puis décision dégagement et extra`);
  if (tem.some((t) => t.doc === 'LVO')) checks.push('Minima de planification du dégagement face au TAF à l\'ETA');
  if (notams.some((n) => n.tags.some((t) => t.key === 'proc'))) checks.push('Cartes en vigueur (TEMPO / AIP SUP) contre SID et STAR de l\'OFP');
  checks.push('Aircraft Briefing Card et infos compagnie (Flightbox)');

  const notamsByAd = {};
  for (const n of notams) (notamsByAd[n.ad] ||= []).push(n);

  // Résumé en une phrase.
  const route = legs.map((l) => l.dep).concat(legs.length ? [legs[legs.length - 1].dest] : []).join('-');
  const mainThreat = tem[0]?.threat;
  const summary = legs.length
    ? `${legs.map((l) => l.flight).join(' / ')} ${route}${legs[0].reg ? ' sur ' + legs[0].reg : ''}${legs[0].type ? ' (' + legs[0].type + ')' : ''}. `
      + (mainThreat ? `Menace principale : ${mainThreat.charAt(0).toLowerCase() + mainThreat.slice(1)}.` : 'Aucune menace majeure détectée automatiquement.')
      + ' Heures en UTC.'
    : 'Aucun vol reconnu dans ce PDF. Le format du dossier n\'est peut-être pas encore pris en charge.';

  return {
    version: 2,
    fileName,
    createdAt: new Date().toISOString(),
    date,
    pages: pageTexts.length,
    summary,
    legs,
    wxRows: wxRows.map((r) => ({ ...r, hazards: [...r.hazards.values()] })),
    metars, tafs,
    notamsByAd,
    notamCount: notams.length,
    tem,
    checks,
  };
}

// ------------------------------------------------------------------ AvioBook
const minOfDay = (ts) => (ts == null ? null : new Date(ts).getUTCHours() * 60 + new Date(ts).getUTCMinutes());
const monthMin = (ts) => (ts == null ? null : (new Date(ts).getUTCDate()) * 1440 + minOfDay(ts));
const H = 3600e3;

function tagNotam(body) {
  return NOTAM_KEYS.filter(([re]) => re.test(body)).map(([, label, key]) => ({ label, key }));
}

export function buildAvioBook(pageTexts, fileName) {
  const t = AB.clean(pageTexts).join('\n');
  const raw = pageTexts.join('\n').replace(/[ \t]{2,}/g, ' ');
  const o = AB.parseOverview(raw);
  const wx = AB.parseWeather(t);
  const notamsAll = AB.parseNotams(t);
  const messages = AB.parseMessages(t);

  const etot = o.etot ?? o.std;
  const eta = o.eta ?? o.sta;
  const leg = {
    flight: o.flight, dep: o.dep, dest: o.dest,
    std: minOfDay(o.std), etot: minOfDay(o.etot), eta: minOfDay(o.eta), sta: minOfDay(o.sta),
    trip: o.trip, block: o.block, extra: o.extra, fl: o.fl, ci: o.ci,
    wind: o.wind ? (+o.wind < 0 ? `M${-o.wind}` : `P${+o.wind}`) : null,
    altn: o.altn, era: o.era, pax: o.pax && (o.paxDetail ? `${o.pax} (${o.paxDetail})` : o.pax),
    route: o.route, reg: o.reg, type: o.type,
    ofpVersion: o.ofpVersion ? o.ofpVersion + (o.ofpTime ? ' — ' + o.ofpTime : '') : null,
    provisional: o.released === false,
    mel: o.mel, noMel: o.mel.length === 0,
    callsign: o.callsign,
    turn: o.next?.std && o.sta ? Math.round((o.next.std - o.sta) / 60000) : null,
    nextFlight: o.next?.flight,
    turnEta: o.next?.std && o.eta ? Math.round((o.next.std - o.eta) / 60000) : null,
  };

  // Météo : une ligne par terrain et par rôle, avec le TAF à l'heure utile.
  const windowFor = (role) => {
    switch (role) {
      case 'Départ': return [etot - 0.5 * H, etot + H];
      case 'Arrivée': return [eta - H, eta + H];
      case 'Dégagement': case 'Dégagement 2': case 'Option dégagement': return [eta, eta + 2 * H];
      case 'Dégagement décollage': return [etot, etot + H];
      default: return [etot, eta];
    }
  };
  const seen = new Set();
  const wxRows = [];
  for (const w of wx) {
    const k = w.ad + w.role;
    if (seen.has(k)) continue;
    seen.add(k);
    const [a, b] = windowFor(w.role);
    const groups = tafWindow(w.taf, monthMin(a), monthMin(b));
    wxRows.push({
      ad: w.ad, role: w.role,
      when: b - a > 1.6 * H ? `${fmtZ(minOfDay(a))}–${fmtZ(minOfDay(b))}` : `~${fmtZ(minOfDay(a + (b - a) / 2))}`,
      forecast: groups.map((g) => (g.kind === 'BASE' ? '' : g.kind + ' ') + g.wx.join(' ')).join(' · ') || (w.taf ? '—' : 'TAF absent'),
      hazards: hazardsOf(groups.flatMap((g) => g.wx)),
      temp: metarTemp(w.metar),
      metar: w.metar, taf: w.taf,
    });
  }

  // NOTAM actifs pendant le vol (départ − 1 h à arrivée + 2 h).
  const t0 = (o.std ?? etot) - H, t1 = (eta ?? etot) + 2 * H;
  const notams = notamsAll.map((n) => ({ ...n, tags: tagNotam(n.body), active: (n.from == null || n.from <= t1) && (n.to == null || n.to >= t0) }));
  const active = notams.filter((n) => n.active);
  const order = ['Départ', 'Arrivée', 'Dégagement', 'Dégagement 2', 'Option dégagement', 'Dégagement en route', 'Dégagement décollage', 'En route', 'FIR'];
  const notamsByAd = {};
  for (const n of active.sort((x, y) => order.indexOf(x.role) - order.indexOf(y.role))) {
    const key = n.role === 'FIR' ? `FIR ${n.ad}` : n.ad;
    (notamsByAd[key] ||= { role: n.role, list: [] }).list.push({ id: n.id, ad: n.ad, tags: n.tags, company: n.company, body: n.body.slice(0, 900), raw: `${n.id} (${n.toText}) ${n.body}` });
  }

  const tem = buildTem([leg], wxRows, active);

  const checks = [];
  if (leg.provisional) checks.push('OFP final : carburant, dégagements, niveaux');
  checks.push('NOTAM complets du départ, de l\'arrivée et des dégagements');
  if (active.some((n) => /TEMPO CHARTS|CARTES TEMPO/.test(n.body))) checks.push('Cartes TEMPO distribuées : SID et STAR de l\'OFP à comparer');
  if (tem.some((x) => x.doc === 'LVO')) checks.push('Minima de planification du dégagement face au TAF à l\'ETA');
  if (o.next) checks.push(`Avant le ${o.next.flight} : nouveaux TAF de ${o.next.dest}, puis décision dégagement et extra (block prévu ${o.nextBlock || '—'} kg)`);
  if (messages.some((m) => /Briefing Card|ABC/.test(m.title))) checks.push(`Aircraft Briefing Card ${leg.reg || ''}`.trim());
  checks.push('Messages compagnie (Flightbox) listés plus haut');

  const route = `${leg.dep}-${leg.dest}`;
  const mainThreat = tem[0]?.threat;
  const summary = `${leg.flight} ${route}${leg.reg ? ' sur ' + leg.reg : ''}${leg.type ? ' (' + leg.type + ')' : ''}, ${leg.mel.length ? leg.mel.length + ' MEL' : 'aucune MEL'}. `
    + (mainThreat ? `Menace principale : ${mainThreat.charAt(0).toLowerCase() + mainThreat.slice(1)}.` : 'Aucune menace majeure détectée automatiquement.')
    + ' Heures en UTC.';

  return {
    version: 2, source: 'AvioBook',
    fileName, createdAt: new Date().toISOString(),
    date: o.std ? new Date(o.std).toISOString().slice(0, 10) : null,
    pages: pageTexts.length,
    summary,
    legs: [leg],
    aircraft: { prev: o.prev, next: o.next, basicWeight: o.basicWeight, basicIndex: o.basicIndex, mel: o.mel },
    wxRows: wxRows.map((r) => ({ ...r, hazards: [...r.hazards.values()] })),
    metars: Object.fromEntries(wxRows.map((r) => [r.ad, r.metar])),
    tafs: Object.fromEntries(wxRows.map((r) => [r.ad, r.taf])),
    notamsByAd: Object.fromEntries(Object.entries(notamsByAd).map(([k, v]) => [k, v.list])),
    notamRoles: Object.fromEntries(Object.entries(notamsByAd).map(([k, v]) => [k, v.role])),
    notamCount: active.length,
    notamInactive: notams.length - active.length,
    messages,
    tem, checks,
  };
}
