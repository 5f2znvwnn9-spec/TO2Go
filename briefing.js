// Extraction d'un briefing à partir du texte du dossier de vol.
// Version 0 : heuristiques génériques (METAR/TAF/NOTAM, aérodromes, points d'attention).
// À affiner avec de vrais dossiers AvioBook.

const ICAO = /\b(L[A-Z]{3}|E[A-Z]{3}|G[A-Z]{3}|D[A-Z]{3}|H[A-Z]{3}|O[A-Z]{3}|B[A-Z]{3})\b/g;
const FLIGHT = /\b(TO|TVF|HV|TRA)\s?(\d{3,4}[A-Z]?)\b/g;

const WX_HAZARDS = [
  [/\b(\+?TS\w*|CB)\b/, 'Orages / CB'],
  [/\bFZ(RA|DZ|FG)\b/, 'Phénomènes givrants'],
  [/\b(FG|BR)\b/, 'Brouillard / brume'],
  [/\b(SN|SG|PL|GR|GS)\b/, 'Neige / grêle'],
  [/\b(SQ|FC|SS|DS)\b/, 'Grains / tempête'],
  [/\b\d{3}(\d{2,3})G(\d{2,3})KT\b/, 'Rafales'],
  [/\b(VV00\d|BKN00[0-4]|OVC00[0-4])\b/, 'Plafond bas'],
  [/\s(0[0-7]\d{2}|0[0-9]{3})\s/, 'Visibilité réduite (< 800 m)'],
];

const NOTAM_KEYS = [
  [/\bRWY\b.*\b(CLSD|CLOSED)\b|\b(CLSD|CLOSED)\b.*\bRWY\b/, 'Piste fermée'],
  [/\b(ILS|LOC|GP|GS|VOR|DME)\b.*\b(U\/S|UNSERVICEABLE|OUT OF SERVICE)\b/, 'Moyen radio hors service'],
  [/\bTWY\b.*\bCLSD\b/, 'Taxiway fermé'],
  [/\bCRANE\b|\bOBST\b/, 'Obstacle / grue'],
  [/\bBIRD\b/, 'Péril aviaire'],
  [/\bGPS\b.*\b(JAMMING|INTERFERENCE|UNRELIABLE)\b|\bGNSS\b.*\b(JAMMING|INTERFERENCE|UNRELIABLE)\b/, 'Brouillage GNSS'],
  [/\bFUEL\b.*\b(NOT AVBL|UNAVAILABLE|SHORTAGE)\b/, 'Carburant limité'],
  [/\bLVP\b/, 'LVP'],
];

function uniq(a) { return [...new Set(a)]; }

export function extractWeather(text) {
  const lines = text.split(/\n/);
  const metars = [], tafs = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (/^(METAR|SPECI)\b|^[A-Z]{4}\s\d{6}Z\s/.test(l) && !/^TAF/.test(l)) metars.push(l);
    if (/^TAF\b/.test(l)) {
      let t = l;
      while (i + 1 < lines.length && /^\s*(BECMG|TEMPO|PROB\d\d|FM\d{6}|\d{4}\/\d{4})/.test(lines[i + 1])) t += '\n  ' + lines[++i].trim();
      tafs.push(t);
    }
  }
  return { metars: uniq(metars), tafs: uniq(tafs) };
}

export function extractNotams(text) {
  // Découpe grossière : blocs commençant par un identifiant NOTAM type A1234/26.
  const parts = text.split(/(?=\b[A-Z]\d{4}\/\d{2}\b)/).filter((p) => /^[A-Z]\d{4}\/\d{2}/.test(p));
  return parts.map((p) => p.trim().slice(0, 600));
}

export function buildBriefing(pageTexts, fileName) {
  const text = pageTexts.join('\n');
  const upper = text.toUpperCase();

  const flights = uniq([...upper.matchAll(FLIGHT)].map((m) => m[1] + m[2])).slice(0, 5);
  const airports = uniq([...upper.matchAll(ICAO)].map((m) => m[1]));
  // Les plus fréquents en premier : en général départ, arrivée, dégagements.
  const freq = Object.fromEntries(airports.map((a) => [a, (upper.match(new RegExp('\\b' + a + '\\b', 'g')) || []).length]));
  airports.sort((a, b) => freq[b] - freq[a]);

  const { metars, tafs } = extractWeather(upper);
  const notams = extractNotams(upper);

  const alerts = [];
  for (const block of [...metars, ...tafs]) {
    const ad = (block.match(/\b[A-Z]{4}\b(?=\s\d{6}Z)/) || [])[0] || '';
    for (const [re, label] of WX_HAZARDS) if (re.test(block)) alerts.push({ type: 'Météo', ad, label, src: block });
  }
  for (const n of notams) {
    for (const [re, label] of NOTAM_KEYS) if (re.test(n)) alerts.push({ type: 'NOTAM', ad: (n.match(/\bA\)\s?([A-Z]{4})/) || [])[1] || '', label, src: n });
  }

  return {
    fileName,
    createdAt: new Date().toISOString(),
    pages: pageTexts.length,
    flights,
    airports: airports.slice(0, 8),
    metars, tafs,
    notamCount: notams.length,
    alerts,
  };
}
