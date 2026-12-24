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
  const mel = [...t.matchAll(/^MEL : (\d{2}-\d{2}-\d{2}[A-Z]?)\s*\nLIB : ([^\n]+)((?:\n(?!MEL :|\*{5})(?!(?:OPERATIONN?AL|MAINTENANCE) PROCEDURE)[^\n]*){0,4}(?:\n(?:OPERATIONN?AL|MAINTENANCE) PROCEDURE : \w+)*)/gm)]
    .map((m) => ({ ref: m[1], label: m[2].replace(/\s*\((?:M|O)\)\s*/g, ' ').trim(), ops: /OPERATIONN?AL PROCEDURE : YES/.test(m[3]) || /\(O\)/.test(m[2]), mx: /MAINTENANCE PROCEDURE : YES/.test(m[3]) || /\(M\)/.test(m[2]) }));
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
    paxDetail: (() => { const m = /^MALE (\d+)\s*\nFEMALE (\d+)\s*\nCHILDREN (\d+)/m.exec(t); return m ? `${m[1]} H, ${m[2]} F, ${m[3]} childs` : null; })(),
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
    return { ...s, body: undefined, metar: norm(metar)?.replace(/^SA /, `${s.ad} `) || null, taf: norm(taf)?.replace(/^FT /, `TAF ${s.ad} `).replace(/\s*OFP REV \d+.*$/, "") || null };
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
  // Route MFT/R : jusqu'à la première ligne vide ; destination = dernier « XXXX » ou « XXXX/RWY ».
  // Ligne de route : « MFT/R » ou nom de route compagnie (« MLAORY3 »), puis « XXXX/RWY ».
  const blk = (/(?:^|\n)(?:MFT\/R|[A-Z0-9]{4,10})[ \t]+([A-Z]{4}\/\w+ [\s\S]*?)\n(?:\s*\n|-{5,}|[A-Z ]+:)/.exec(z) || [])[1] || "";
  const toks = blk.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  let di = toks.length - 1;
  while (di > 0 && !/^[A-Z]{4}(\/\w+)?$/.test(toks[di])) di--;
  const d0 = (toks[0] || '').split('/'), d1 = (toks[di] || '').split('/');
  const mftr = toks.length > 2 ? [null, d0[0], d0[1] || null, toks[1], d1[0], d1[1] || null] : null;
  const route = toks.slice(1, di);
  const last = route.filter((x) => x !== 'DCT').slice(-1)[0];
  // Repli : STAR dans le plan de vol ATC (« ... ARDOL9W -LFPO0210 »).
  const fplStar = d1[0] ? (new RegExp(`\\b([A-Z]{2,5}\\d[A-Z])\\s*-?\\s*${d1[0]}\\d{4}`).exec(t) || [])[1] : null;
  return {
    fuel: {
      trip: num(/^TRIP (\d+) /m), tripTime: (/^TRIP \d+ (\d{4})/m.exec(z) || [])[1] || null,
      cont: num(/^CONT \S+ (\d+) /m), contAd: (/^CONT \S+ \d+ \d{4} ([A-Z]{4})/m.exec(z) || [])[1] || null,
      altn: num(/^ALTN (\d+) /m), altnTime: (/^ALTN \d+ (\d{4})/m.exec(z) || [])[1] || null,
      final: num(/^FINAL (\d+) /m), addnl: num(/^ADDNL (\d+)/m), extra: num(/^EXTRA (\d+)/m),
      tankering: num(/^TANKERING (\d+)/m), tof: num(/^PLN TOF (\d+)/m), taxi: num(/^TAXI (\d+)/m), block: num(/^BLOCK (\d+)/m),
    },
    zfw: num(/ESTIMATED ZFW (\d+)/), law: num(/ESTIMATED ZFW \d+ LAW (\d+)/), tow: num(/ESTIMATED ZFW \d+ LAW \d+ TOW (\d+)/),
    zfwSens: [...z.matchAll(/(?:^|\n)ZFW (\d{5}) : PLN TOF (\d+)\/TRIP (\d+)/g)].map((m) => ({ zfw: +m[1], tof: +m[2], trip: +m[3] })),
    maxZfw: num(/MAXIMUM ZFW (\d+)/), maxTow: num(/MAXIMUM ZFW \d+ LAW \d+ TOW (\d+)/),
    ffFactor: (/F-F FACTOR ([+\-]?[\d.]+)/.exec(z) || [])[1] || null,
    isa: (/AVG ISA ?:? ?([PM]\d+)/.exec(z) || [])[1] || null,
    depElev: num(/FROM: [A-Z]{4} ELEV \+?(-?\d+)/), destElev: num(/TO: [A-Z]{4} ELEV \+?(-?\d+)/),
    depRwy: mftr?.[2] || null, sid: mftr && /\d[A-Z]$/.test(mftr[3]) ? mftr[3] : null,
    arrRwy: mftr?.[5] || null, star: last && /^[A-Z]{2,5}\d[A-Z]$/.test(last) ? last : fplStar || null,
    altOpts: parseAltSummary(t),
  };
}

// ALTERNATE SUMMARY de l'OFP : dégagements possibles avec distance, niveau, temps et carburant.
export function parseAltSummary(t) {
  const i = t.indexOf('ALTERNATE SUMMARY');
  if (i < 0) return [];
  const z = t.slice(i, i + 2500);
  const out = [];
  for (const m of z.matchAll(/(INFO\/)?([A-Z]{4})\/(\d{2}[LRC]?)\s+(\d{2,4})\s+(\d{3})\s+[HT]\d{3}\s+(\d{4})\s+(\d{3,5})\b/g)) {
    if (!out.some((o) => o.ad === m[2])) out.push({ ad: m[2], rwy: m[3], dist: +m[4], fl: +m[5], time: m[6], fuel: +m[7], info: !!m[1] });
  }
  return out;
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
  const lido = parseLido(raw);
  if (!lido.star && o.route) {
    const rt = o.route.split(' ').filter((x) => x !== 'DCT' && !/^[A-Z]{4}(\/\w+)?$/.test(x) || x === o.dest);
    const st = rt.filter((x) => /^[A-Z]{2,5}\d[A-Z]$/.test(x)).slice(-1)[0];
    if (st && rt.indexOf(st) >= rt.length - 3) lido.star = st;
  }
  return {
    ...o, ...lido, fileName,
    eldt: parseDate(/^ELDT ([^\n]+)/m.exec(raw)?.[1]),
    crew: parseCrew(raw), ssr: parseSsr(raw), optiClimb: parseOptiClimb(raw),
    messages: parseMessages(t), wx: parseWeather(t), notams: parseNotams(t), names,
    station: parseStationInfo(t), outstations: parseOutstations(pages), report: parseFlightReport(raw),
    nav: parseNavLog(raw, o.dep, o.dest), ...parseOfpExtras(raw),
  };
}

// Fiches « STATION INFO » (NOTAM compagnie) : handling, ACARS, carburant, CPDLC, NADP, MX…
export function parseStationInfo(t) {
  const out = {};
  for (const m of t.matchAll(/\*+ STATION INFO ([A-Z]{4})\/([^*\n]+?) \*+\s*\n([\s\S]*?)(?=\n\*{10,}|\n[A-Z]{4} - [A-Z0-9]+\/\d{2} - )/g)) {
    const kv = {};
    let lastKey = null;
    for (const line of m[3].split('\n')) {
      const p = /^([A-Z0-9][A-Z0-9 .\-\/]*?)\s*:\s*(.*)$/.exec(line.trim());
      if (p) { lastKey = p[1].replace(/\s+/g, ' ').trim(); kv[lastKey] = p[2].trim(); }
      else if (lastKey && line.trim() && !/^[A-Z]{4} - /.test(line)) kv[lastKey] += ' ' + line.trim();
    }
    out[m[1]] ||= { name: m[2].trim(), ...kv };
  }
  return out;
}

// Tableau « Management outstations » : maintenance A320neo et MRO sous contrat.
export function parseOutstations(pages) {
  const out = {};
  for (const p of pages) {
    for (const line of p.split('\n')) {
      const f = line.trim().split(/\s{3,}/);
      if (f.length < 6 || !/^[A-Z]{4}$/.test(f[0]) || !/^[A-Z]{3}$/.test(f[1]) || !/\(.+\)/.test(f[2])) continue;
      let rest = f.slice(4);
      const hasDest = /^(A320|B737|A320\/B737|Dégagement)$/.test(rest[0]);
      const dest = hasDest ? rest[0] : null;
      if (hasDest) rest = rest.slice(1);
      out[f[0]] ||= { city: f[3], dest, b737: rest[0] || null, a320: rest[1] || null, mro: rest[2] || null };
    }
  }
  return out;
}

// Flight Report : fonctions, TSV (FDP) et poste de départ.
export function parseFlightReport(raw) {
  const i = raw.indexOf('Flight Report');
  if (i < 0) return null;
  const z = raw.slice(i, i + 4000);
  const ROLE = { CDB: 'CDB', OPL: 'OPL', CC: 'SCCM', CA: 'CCM', PU: 'SCCM', HS: 'CCM' };
  const crew = [];
  for (const m of z.matchAll(/^(CDB|OPL|CC|CA|PU|HS) [A-Z]{3} (?:© )?(.+?) (Standard|Reduced|Extended|\w+) (\d{1,2}:\d{2}) (\d{1,2}:\d{2}) (\d{1,2}:\d{2})(\*?) (\d{1,2}:\d{2}) (\d{1,2}:\d{2})(\*?)\s*$/gm)) {
    const tokens = m[2].trim().split(' ');
    const mixed = tokens.filter((x) => /[a-zà-ÿ]/.test(x));
    let first = mixed.length ? mixed : tokens.length >= 4 ? tokens.slice(-2) : tokens.slice(-1);
    const tc = (w) => w.toLowerCase().replace(/(^|[-' ])(\p{L})/gu, (a, b, c) => b + c.toUpperCase());
    crew.push({
      role: ROLE[m[1]] || m[1], code: m[1], name: m[2].trim(), first: tc(first.join('-')),
      fdp: m[4], maxFdp: m[5], lastArr: m[6], maxFdpCdb: m[8], lastArrCdb: m[9], limiting: !!(m[7] || m[10]),
    });
  }
  const gate = (/\b([A-Z]?\d{1,3}[A-Z]?) Dep Gate/.exec(z) || [])[1] || null;
  const tz = (/\b[A-Z]{3} [A-Z]{3} (UTC[+\-]\d+)/.exec(z) || [])[1] || null;
  const duty = [...z.matchAll(/^Flight (TO\d+) ([A-Z]{3}) (\d{2}\/\d{2}\/\d{2}) ([A-Z]{3}) (\d{2}:\d{2}) (\d{2}:\d{2})/gm)]
    .map((m) => ({ flight: m[1], dep: m[2], date: m[3], dest: m[4], std: m[5], sta: m[6] }));
  const blk = (/Blk = (\d{1,2}:\d{2})/.exec(z) || [])[1] || null;
  return { crew, gate, tz, duty, blk };
}

// Log de navigation Lido : coordonnées des points, temps cumulés (TTE) et tropopause.
export function parseNavLog(raw, dep, dest) {
  const coord = (ns, d, m, ew, D, M) => ({ lat: (ns === 'S' ? -1 : 1) * (+d + +m / 60), lon: (ew === 'W' ? -1 : 1) * (+D + +M / 60) });
  const pts = [];
  const re = /\b([A-Z0-9]{2,7}) +([NS])(\d{2})(\d{2}\.\d)([EW])(\d{3})(\d{2}\.\d)/g;
  let started = false;
  for (const m of raw.matchAll(re)) {
    if (!started) { if (m[1] !== dep) continue; started = true; }
    pts.push({ id: m[1], ...coord(m[2], m[3], m[4], m[5], m[6], m[7]) });
    if (m[1] === dest && pts.length > 1) break;
  }
  const a = raw.indexOf('WAYPNT TRK');
  const tte = {};
  let tropo = null, tocTemp = null, pending = null, lastT = 0;
  const levels = []; // T-O-C / T-O-S avec niveau, T-O-D : profil vertical estimé
  const winds = []; // vent du log de nav par point, avec la phase (montée / croisière / descente)
  let phase = 'clb';
  if (a >= 0) {
    const zone = raw.slice(a, raw.indexOf('DESTINATION ALTERNATE', a) > 0 ? raw.indexOf('DESTINATION ALTERNATE', a) : a + 8000);
    for (const line of zone.split('\n')) {
      const w = /^(\S+) .*?\.{4}\/\.{4}\s*(.*)$/.exec(line.trim());
      if (w) {
        if (pending != null && !(w[1] in tte)) tte[w[1]] = pending;
        const lv = w[2].trim().split(/\s+/)[0];
        const wd = /(\d{3})\/(\d{3})\s+[\d.]+\s*$/.exec(w[2].trim());
        if (w[1] === 'T-O-D') phase = 'des';
        if (wd) winds.push({ id: w[1], ph: /CLB/.test(w[2]) || w[1] === 'T-O-C' ? 'clb' : phase === 'des' ? 'des' : 'crz', dir: +wd[1], spd: +wd[2] });
        if (w[1] === 'T-O-C') phase = 'crz';
        if (/^T-O-[A-CE-Z]$/.test(w[1]) && /^\d{3}$/.test(lv) && tte[w[1]] != null) levels.push({ id: w[1], fl: +lv, t: tte[w[1]], prevT: lastT });
        if (w[1] === 'T-O-D' && tte[w[1]] != null) levels.push({ id: 'T-O-D', t: tte[w[1]], prevT: lastT });
        if (tte[w[1]] != null) lastT = tte[w[1]];
        if (w[1] === 'T-O-C') {
          const f = w[2].trim().split(/\s+/);
          // « 390 39 -65 209/059 5.5 » : FL, TP, TMP, vent, EFOB
          if (/^\d{3}$/.test(f[0]) && /^\d{2}$/.test(f[1])) { tropo = +f[1] * 1000; tocTemp = +f[2]; }
        }
        pending = null;
        continue;
      }
      const t2 = /\b(\d{4})\/(\d{4})\s*$/.exec(line.trim());
      if (t2) pending = +t2[2].slice(0, 2) * 60 + +t2[2].slice(2);
    }
  }
  return { pts, tte, tropo, tocTemp, levels, winds };
}

// Lignes utiles de l'OFP : contingence (type, ERA et fenêtre), attente indicative.
export function parseOfpExtras(raw) {
  const c = /^CONT (\S+) (\d+) (\d{4})(?: ([A-Z]{4}) (\d{2}:\d{2}) (\d{2}:\d{2}))?/m.exec(raw);
  const h = /(\d+) MIN HOLD ([A-Z]{4}):\s*(\d+)/.exec(raw);
  const ofpHead = /^OFP (\d+) (\d{2}[A-Z]{3}\d{2})\/(\d{2}:\d{2})/m.exec(raw);
  return {
    contType: c?.[1] || null, contMin: c ? +c[3].slice(0, 2) * 60 + +c[3].slice(2) : null,
    eraWin: c?.[5] ? `${c[5]}-${c[6]}Z` : null,
    hold: h ? { min: +h[1], ad: h[2], kg: +h[3] } : null,
    ofpDate: ofpHead?.[2] || null,
    fmcRes: (/FMC-RES FUEL: ?(\d+)/.exec(raw) || [])[1] || null,
    crzAlt: (/CRZ ALT ?: ?(\d{3})/.exec(raw) || [])[1] || null,
  };
}
