// Lecture d'un dossier de vol AvioBook (export PDF Transavia, un leg par dossier).
// Repères : en-tête « TO7998 >> LFPO >> LMML >> Dec 17, 2026 08:15 », pages Overview,
// Messages, OFP Lido, Weather et Notams classés par rôle de terrain.

const MON = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };

export const isAvioBook = (text) => /\bTO\d{3,4}[A-Z]?\s+>>\s+[A-Z]{4}\s+>>\s+[A-Z]{4}\s+>>/.test(text);

// « Dec 17, 2026 08:15 » -> horodatage UTC (ms). Les heures AvioBook sont en UTC.
export function parseDate(s) {
  const m = /\b([A-Z][a-z]{2}) (\d{1,2}), (\d{4})(?: (\d{2}):(\d{2}))?/.exec(s || '');
  if (!m) return null;
  return Date.UTC(+m[3], MON[m[1].toUpperCase()], +m[2], +(m[4] || 0), +(m[5] || 0));
}

// Nettoie le texte : espaces multiples, en-têtes et pieds de page répétés.
export function clean(pages) {
  return pages.map((p) => p.split('\n')
    .map((l) => l.replace(/[ \t]{2,}/g, ' ').trimEnd())
    .filter((l) => !/^TO\d{3,4}[A-Z]? >> /.test(l) && !/^-{20,}\s*$/.test(l) && !/^OFP REV \d+ .*RELEASED/.test(l) && !/^EXPORTED AT /.test(l))
    .join('\n'));
}

const val = (re, t) => { const m = re.exec(t); return m ? m[1].trim() : null; };

export function parseOverview(t) {
  const head = /\b(TO\d{3,4}[A-Z]?) >> ([A-Z]{4}) >> ([A-Z]{4}) >>/.exec(t);
  const reg = val(/^REGISTRATION (\S+)/m, t);
  const prev = /PREVIOUS LEG DEP: ([A-Z]{4})[^\n]*\nSTD: ([^\n]+)\n(TO\d+)\s*\nDEST: ([A-Z]{4})[^\n]*\nSTA: ([^\n]+)/.exec(t);
  const next = /NEXT LEG DEP: ([A-Z]{4})[^\n]*\nSTD: ([^\n]+)\n(?:[^\n]*\n)?(TO\d+)\s*\nDEST: ([A-Z]{4})[^\n]*\nSTA: ([^\n]+)/.exec(t);
  const routeM = /ATC Route ([\s\S]*?)\n(?:DEST ALT|ENR ALT|GDIS)/.exec(t);
  const mel = [...t.matchAll(/^MEL : (\d{2}-\d{2}-\d{2}[A-Z]?)\s*\nLIB : ([^\n]+)(?:\nOPERATIONN?AL PROCEDURE : (\w+))?/gm)]
    .map((m) => ({ ref: m[1], label: m[2].trim(), ops: m[3] === 'YES' }));
  const ofpLine = val(/^OFP version ([^\n]+)/m, t);
  const status = val(/OFP REV \d+ \S+ - (\w+)/, t);
  return {
    flight: head?.[1], dep: head?.[2], dest: head?.[3],
    callsign: val(/C\/S (TVF\w+)/, t),
    ofpVersion: ofpLine?.split(' ')[0] || null,
    ofpTime: ofpLine?.split(' ')[1] || null,
    released: status ? status === 'RELEASED' : null,
    dispatchRemarks: val(/^OFP remarks\s*\n([^\n]+)/m, t),
    std: parseDate(val(/^STD ([^\n]+)/m, t)),
    etot: parseDate(val(/^ETOT ([^\n]+)/m, t)),
    eta: parseDate(val(/^ETA ([^\n]+)/m, t)),
    sta: parseDate(val(/^STA ([^\n]+)/m, t)),
    trip: val(/^TRIP (\d{2}:\d{2})/m, t),
    route: routeM ? routeM[1].replace(/\s+/g, ' ').trim() : null,
    altn: val(/^DEST ALT 1 ([A-Z]{4})/m, t),
    era: val(/^ENR ALT ([A-Z]{4})/m, t),
    wind: val(/^A\/WC ([+\-]?\d+)/m, t),
    fl: val(/^ALT\/FL (\d{3})/m, t),
    isaDev: val(/^T° DEV ([+\-]?[\d.]+)/m, t),
    block: val(/^BLOCK (\d+) KG/m, t),
    ci: val(/^CI (\d+)/m, t),
    extra: val(/^EXTRA (\d+) KG/m, t),
    add: val(/^ADD (\d+) KG/m, t),
    tankering: val(/^TANKERING (\d+) KG/m, t),
    type: val(/^TYPE (\w+)/m, t),
    reg: reg ? reg.replace(/^F-?([A-Z]{4})$/, 'F-$1') : null,
    pax: val(/^PAX (\d+)/m, t),
    paxDetail: (() => { const m = /^MALE (\d+)\s*\nFEMALE (\d+)\s*\nCHILDREN (\d+)/m.exec(t); return m ? `${m[1]} H, ${m[2]} F, ${m[3]} enfants` : null; })(),
    prev: prev ? { dep: prev[1], std: parseDate(prev[2]), flight: prev[3], dest: prev[4], sta: parseDate(prev[5]) } : null,
    next: next ? { dep: next[1], std: parseDate(next[2]), flight: next[3], dest: next[4], sta: parseDate(next[5]) } : null,
    nextBlock: val(/PLANNED BLOCK OFF FUEL: (\d+)/, t),
    basicWeight: val(/BASIC WEIGHT\s*: (\d+)/, t),
    basicIndex: val(/BASIC INDEX\s*: ([\d.]+)/, t),
    mel,
  };
}

// Titres des messages compagnie (onglet Messages / Flightbox).
export function parseMessages(t) {
  const start = t.indexOf('\nMessages');
  const end = t.indexOf('GENERAL DECLARATION');
  const zone = t.slice(start, end > start ? end : undefined);
  return [...zone.matchAll(/\n([^\n]{3,90}?)\s*\nValid from ([^\n]+?) to ([^\n]*)/g)]
    .map((m) => ({ title: m[1].trim(), from: m[2].trim(), to: m[3].trim() }))
    .filter((m) => !/^(GENDEC\.pdf|CommercialBrief|CrewAlert)$/.test(m.title));
}

const ROLE_FR = {
  'DEPARTURE': 'Départ', 'DESTINATION': 'Arrivée', 'DESTINATION ALTERNATE 1': 'Dégagement',
  'DESTINATION ALTERNATE 2': 'Dégagement 2', 'DESTINATION ALTERNATE OPTION': 'Option dégagement',
  'ENROUTE ALTERNATE': 'Dégagement en route', 'ENROUTE': 'En route', 'TAKEOFF ALTERNATE': 'Dégagement décollage',
};
const ROLE_RE = /^(DEPARTURE|DESTINATION ALTERNATE \d|DESTINATION ALTERNATE OPTION|DESTINATION|ENROUTE ALTERNATE|ENROUTE|TAKEOFF ALTERNATE):\s*\n([A-Z]{4}) - (\S+) - ([^\n]+)/gm;

function sections(zone) {
  const out = [];
  const hits = [...zone.matchAll(ROLE_RE)];
  hits.forEach((m, i) => out.push({
    roleKey: m[1], role: ROLE_FR[m[1]] || m[1], ad: m[2], iata: m[3], name: m[4].trim(),
    body: zone.slice(m.index + m[0].length, hits[i + 1]?.index ?? zone.length),
  }));
  return out;
}

export function parseWeather(t) {
  const a = t.search(/\nWeather\s*\n/);
  const b = t.search(/\nNotams\s*\n/);
  if (a < 0) return [];
  return sections(t.slice(a, b > a ? b : undefined)).map((s) => {
    const metar = (/METAR:\s*\n([\s\S]*?)(?=\nTAF:|$)/.exec(s.body) || [])[1];
    const taf = (/TAF:\s*\n([\s\S]*)$/.exec(s.body) || [])[1];
    const norm = (x) => (x ? x.replace(/\s+/g, ' ').trim() : null);
    return { ...s, body: undefined, metar: norm(metar)?.replace(/^SA /, `${s.ad} `) || null, taf: norm(taf)?.replace(/^FT /, `TAF ${s.ad} `) || null };
  });
}

export function parseNotams(t) {
  const a = t.search(/\nNotams\s*\n/);
  if (a < 0) return [];
  const zone = t.slice(a);
  const firAt = zone.search(/\nFIR Notams\s*\n/);
  const out = [];
  const roleOf = (idx) => {
    if (firAt >= 0 && idx > firAt) return 'FIR';
    let role = null;
    for (const m of zone.slice(0, idx).matchAll(/^(DEPARTURE|DESTINATION ALTERNATE \d|DESTINATION ALTERNATE OPTION|DESTINATION|ENROUTE ALTERNATE|ENROUTE|TAKEOFF ALTERNATE):\s*$/gm)) role = ROLE_FR[m[1]];
    return role;
  };
  const HEAD = /^([A-Z]{2}--|[A-Z]{4}) - ([A-Z0-9]+\/\d{2}) - ([^\n]*?) to ([^\n]*)$/gm;
  const heads = [...zone.matchAll(HEAD)];
  heads.forEach((m, i) => {
    let body = zone.slice(m.index + m[0].length, heads[i + 1]?.index ?? zone.length);
    body = body.replace(/\n(DEPARTURE|DESTINATION ALTERNATE \d|DESTINATION ALTERNATE OPTION|DESTINATION|ENROUTE ALTERNATE|ENROUTE|TAKEOFF ALTERNATE):\s*\n[A-Z]{4} - \S+ - [^\n]+/g, '')
      .replace(/\nFIR Notams[\s\S]*$/, '').replace(/\n[A-Z]{2}-- - null\s*$/, '').trim();
    const to = m[4].trim();
    out.push({
      ad: m[1], id: m[2], role: roleOf(m.index),
      from: parseDate(m[3]), to: /PERM|UFN/.test(to) ? null : parseDate(to), toText: to,
      company: /^C[CO]\d/.test(m[2]),
      body,
    });
  });
  return out;
}

// OFP Lido (page « DISPATCH BRIEFING ») : bilan carburant, masses, piste et SID.
export function parseLido(t) {
  const i = t.indexOf('DISPATCH BRIEFING');
  if (i < 0) return {};
  const z = t.slice(i, i + 6000);
  const num = (re) => { const m = re.exec(z); return m ? +m[1] : null; };
  const mftr = /MFT\/R ([A-Z]{4})\/(\w+) ([A-Z0-9]+)[\s\S]*?([A-Z]{4})\/(\w+)\s*\n/.exec(z);
  const route = (/MFT\/R [A-Z]{4}\/\w+ ([\s\S]*?)[A-Z]{4}\/\w+\s*\n/.exec(z) || [])[1]?.replace(/\s+/g, ' ').trim().split(' ') || [];
  const last = route.filter((x) => x !== 'DCT').slice(-1)[0];
  return {
    fuel: {
      trip: num(/^TRIP (\d+) /m), tripTime: (/^TRIP \d+ (\d{4})/m.exec(z) || [])[1] || null,
      cont: num(/^CONT \w+ (\d+) /m), contAd: (/^CONT \w+ \d+ \d{4} ([A-Z]{4})/m.exec(z) || [])[1] || null,
      altn: num(/^ALTN (\d+) /m), altnTime: (/^ALTN \d+ (\d{4})/m.exec(z) || [])[1] || null,
      final: num(/^FINAL (\d+) /m), addnl: num(/^ADDNL (\d+)/m), extra: num(/^EXTRA (\d+)/m),
      tankering: num(/^TANKERING (\d+)/m), tof: num(/^PLN TOF (\d+)/m), taxi: num(/^TAXI (\d+)/m), block: num(/^BLOCK (\d+)/m),
    },
    zfw: num(/ESTIMATED ZFW (\d+)/), law: num(/ESTIMATED ZFW \d+ LAW (\d+)/), tow: num(/ESTIMATED ZFW \d+ LAW \d+ TOW (\d+)/),
    maxZfw: num(/MAXIMUM ZFW (\d+)/), maxTow: num(/MAXIMUM ZFW \d+ LAW \d+ TOW (\d+)/),
    ffFactor: (/F-F FACTOR ([+\-]?[\d.]+)/.exec(z) || [])[1] || null,
    isa: (/AVG ISA ?:? ?([PM]\d+)/.exec(z) || [])[1] || null,
    depElev: num(/FROM: [A-Z]{4} ELEV \+?(-?\d+)/), destElev: num(/TO: [A-Z]{4} ELEV \+?(-?\d+)/),
    depRwy: mftr?.[2] || null, sid: mftr && /\d[A-Z]$/.test(mftr[3]) ? mftr[3] : null,
    arrRwy: mftr?.[5] || null, star: last && /\d[A-Z]$/.test(last) ? last : null,
  };
}

// Équipage : page GENERAL DECLARATION (noms suivis de « DEP / ARR »).
export function parseCrew(t) {
  const i = t.indexOf('NAMES OF CREW');
  if (i < 0) return [];
  const z = t.slice(i, i + 1500).split('\n');
  const out = [];
  for (const l of z) {
    const m = /^([A-ZÀ-Ü' -]{2,}[A-Za-zÀ-ÿ' -]*?) [A-Z]{4} \/ [A-Z]{4}\s*$/.exec(l.trim());
    if (m) out.push(m[1].trim());
    else if (/^Departure Place/.test(l)) break;
  }
  return out;
}

// Liste SSR (WCHR, WCHS, MAAS, PETC, AVIH…) : compte par code.
export function parseSsr(t) {
  const m = /SSR LIST FOR [^\n]*\n([\s\S]*?)END SSR LIST/.exec(t);
  if (!m) return null;
  const counts = {};
  for (const c of m[1].matchAll(/\b(WCH[RSC]|MAAS|UMNR|DEAF|BLND|DPNA|PETC|AVIH|MEDA|STCR|INFT|EXST|CBBG|POXY)\b/g)) counts[c[1]] = (counts[c[1]] || 0) + 1;
  return counts;
}

export function parseOptiClimb(t) {
  const i = t.indexOf('OptiClimb');
  if (i < 0) return [];
  const z = t.slice(i, i + 1200);
  return [...z.matchAll(/(enter (?:new )?CLB SPD LIM : \d+\/ ?FL\d+|continue in MANAGED MODE[^\n]*)/gi)].map((m) => m[1].trim());
}

// Un dossier AvioBook complet -> un leg.
export function parseDossier(pages, fileName) {
  const t = clean(pages).join('\n');
  const raw = pages.join('\n').replace(/[ \t]{2,}/g, ' ');
  const o = parseOverview(raw);
  const names = {};
  for (const m of raw.matchAll(/\b([A-Z]{4}) - ([A-Z]{3}) - ([^\n]+)/g)) names[m[1]] ||= { iata: m[2], name: m[3].replace(/\s+/g, ' ').trim() };
  return {
    ...o, ...parseLido(raw), fileName,
    eldt: parseDate(/^ELDT ([^\n]+)/m.exec(raw)?.[1]),
    crew: parseCrew(raw), ssr: parseSsr(raw), optiClimb: parseOptiClimb(raw),
    messages: parseMessages(t), wx: parseWeather(t), notams: parseNotams(t), names,
  };
}
