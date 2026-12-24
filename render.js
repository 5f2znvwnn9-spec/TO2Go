// Rendu de la préparation au format des briefings PPV (modèle « Briefing TO7998 Malte v20 ») :
// en-tête vert, tuiles FUEL / départ maison / retour maison, PARTIE 1 · DISPATCH (1 à 11),
// PARTIE 2 · IN-FLIGHT (12 FMS, 13 terrains en route).
import { fmtZ, fmtLT, cityName } from './prep.js?v=0.12.14';
import { atisRwy, withAtis } from './rwy.js?v=0.12.14';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const NF = '<span class="nf">non trouvé</span>';
const v = (x) => (x == null || x === '' ? NF : esc(x));
const kg = (n) => (n == null || n === '' ? NF : Number(n).toLocaleString('fr-FR'));
const hm = (s) => (s ? s.replace(/^(\d{2}):?(\d{2})$/, (m, h, mi) => `${+h}h${mi}`) : NF);
const DATE = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const sec = (n, title, right = '', fold = false) => `<div class="sec"${fold ? ' data-fold="1"' : ''}><span>${esc(title)}</span></div>`;
const part = (t, right = '') => `<div class="part"><span>${esc(t)}</span><small>${esc(right)}</small></div>`;
const plain = (h) => String(h || '').replace(/<[^>]+>/g, '').replace(/"/g, '');
// data-h : en-tête de colonne répété au-dessus de chaque cellule quand le tableau est empilé (iPhone).
const table = (rows, head) => `<table class="pt">${head ? `<thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead>` : ''}<tbody>${rows.filter(Boolean).map((r) => `<tr>${r.map((c, i) => `<td${i === 0 ? ' class="lab"' : ''}${i && head?.[i] && !(r.length === 2 && head.length > 2) ? ` data-h="${plain(head[i])}"` : ''}${r.length === 2 && i === 1 && head?.length > 2 ? ` colspan="${head.length - 1}"` : ''}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const bul = (items) => `<ul class="b">${items.filter(Boolean).map((x) => `<li>${x}</li>`).join('')}</ul>`;
const lib = (q, label) => `<button class="link" data-libsearch="${esc(q)}">📖 ${esc(label || q)}</button>`;
const mono = (s) => `<span class="mono">${s}</span>`;
const noRef = (x) => String(x || '').replace(/\s*\(?\b[0-9A-Z]{1,3}\d{2,5}\/\d{2}\b\)?/g, '');
// TEM : 2 à 6 puces courtes par rubrique, jamais de paragraphe.
const puces = (k, txt) => {
  const p = String(txt || '').split(/\s*;\s*|\.\s+(?=[A-ZÀ-Ý])/).map((x) => x.trim().replace(/\.$/, '')).filter(Boolean).slice(0, 6);
  return p.length ? `<div class="tp"><b>${k}</b><ul>${p.map((x) => `<li>${fr(x)}</li>`).join('')}</ul></div>` : '';
};
// Turbulence pour le briefing PNC : phases détectées (vent au sol, log de nav) + phases cochées d'après la SIGWX.
const PH = [['clb', 'en montée'], ['crz', 'en croisière'], ['des', 'en descente']];
function turbCell(l, t = {}) {
  let man = [];
  try { man = JSON.parse(localStorage.getItem('turb:' + l.flight) || '[]'); } catch { man = []; }
  const lines = PH.filter(([k]) => t[k]?.length || man.includes(k)).map(([k, lab]) => `<div><b>Possibles ${lab}</b>${t[k]?.length ? ' · ' + esc(t[k].join(', ')) : ''}${man.includes(k) ? ' · SIGWX' : ''}</div>`);
  const chips = PH.map(([k, lab]) => `<button class="tchip${man.includes(k) ? ' on' : ''}" data-turb="${esc(l.flight)}" data-ph="${k}">SIGWX ${lab.replace('en ', '')}</button>`).join('');
  return `<div class="turbc"><div class="tleg">${esc(l.flight)}</div>${lines.join('') || '<div>Pas de turbulence détectée</div>'}<div class="tchips">${chips}</div></div>`;
}
const LEVEL = { 'élevé': 'hi', 'modéré': 'mid', 'faible': 'lo', 'temps froid': 'yel' };
const fr = (s) => esc(s);
// Valeurs des fiches STATION INFO en français.
const st = (x) => (x == null ? NF : esc(x.replace(/^YES\b/, 'oui').replace(/^NO\b/, 'non').replace(/\bALLOWED\b/, 'autorisé').replace(/\bNOT AVAILABLE\b/, 'non disponible')
  .replace(/\bDONE BY GROUND HANDLER\b/, 'par le handler').replace(/\bDONE BY FUELER\b/, 'par le fuelist').replace(/\bNO ADDITIONAL CHARGE\b/, 'sans frais').replace(/\bAVAILABLE\b/, 'disponible')));

// « **texte** » -> <b>texte</b> (résumés NOTAM).
const md = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
// TAF complet, groupes actifs dans la fenêtre surlignés (stabilo).
const KEY_TOK = /^(\d{3}|VRB)\d{2,3}(G\d{2,3})?KT$|^\d{4}$|^CAVOK$|^(BKN|OVC|VV)\d{3}(CB|TCU)?$|^NSC$/;
// <br class="tb"> avant chaque groupe BECMG / TEMPO / PROB / FM : une petite ligne par groupe sur iPhone (masqué sur iPad).
const brk = (h) => h.replace(/ · (?=(?:BECMG|TEMPO|PROB\d\d|FM\d{6})\b)/g, ' ').replace(/ (?=(?:BECMG|PROB\d\d|FM\d{6})\b)/g, '<br class="tb"> ').replace(/(?<!PROB\d\d) (?=TEMPO\b)/g, '<br class="tb"> ');
const stab = (t) => brk(t.split(' ').map((x) => (KEY_TOK.test(x) ? `<mark>${esc(x)}</mark>` : esc(x))).join(' '));
const tafMarked = (w) => (w.tafSeg?.length ? w.tafSeg.map((g) => (g.hit ? stab(g.t) : `<span class="dim">${brk(esc(g.t))}</span>`)).join('<br class="tb"> ') : brk(wxHi(w.taf)));
// « ILS ou RNP · … » -> « ILS », pour afficher « ILS 35R » en gras.
const apchShort = (a) => (!a ? '' : /^ILS/.test(a) ? 'ILS' : /^RNP/.test(a) ? 'RNP' : /^(VOR|NDB|LOC)/.exec(a)?.[1] || '');
// Colonne « piste en service · approche · minima ».
const rlen = (p) => (p?.len ? `<div class="rlen">${p.len.toLocaleString('fr-FR')} m</div>` : '');
// ATIS en tête du chapitre Météo : bouton ATIS Guru + « Coller » (texte copié sur le site, gardé 3 h sur l'appareil).
function atisBar(ads) {
  const rows = ads.map((ad) => {
    let a = null;
    try { a = JSON.parse(localStorage.getItem('atis:' + ad) || 'null'); } catch { a = null; }
    if (a && Date.now() - a.at > 3 * 3600e3) a = null;
    const r = a ? atisRwy(a.txt) : null;
    const rw = r ? [r.apch && `<b class="qfu">${esc(r.apch)}</b>`, r.arr && `ARR <b class="qfu">${esc(r.arr)}</b>`, r.dep && `DEP <b class="qfu">${esc(r.dep)}</b>`, !r.arr && !r.dep && !r.apch && r.any && `RWY <b class="qfu">${esc(r.any)}</b>`].filter(Boolean).join(' · ') : '';
    return `<div class="atisrow"><div class="atish"><b class="adc">${esc(ad)}</b>${r?.letter ? ` <span class="atl">ATIS ${esc(r.letter)}</span>` : ''}
      ${atisLink(ad)} <button class="atisp" data-atispaste="${esc(ad)}">📋 Coller</button>${a ? ` <button class="atisx" data-atisclear="${esc(ad)}">✕</button>` : ''}</div>
      ${a ? `<div class="atisrw">${rw}</div><div class="mono atist">${esc(a.txt)}</div><div class="muted">collé à ${new Date(a.at).toISOString().slice(11, 16)}Z</div>` : ''}</div>`;
  }).join('');
  return `<div class="atisbar">${rows}</div>`;
}
// ATIS en ligne (ATIS Guru) : lien par terrain, s'ouvre dans Safari (réseau nécessaire).
const atisLink = (ad) => (ad ? `<a class="atis" href="https://atis.guru/atis/${encodeURIComponent(ad)}" target="_blank" rel="noopener">ATIS ${esc(ad)}</a>` : '');
function planCell(p, { dep = false, proc = null } = {}) {
  if (!p?.rwy) return NF;
  const src = p.src === 'ATIS' ? 'ATIS' : p.src === 'OFP' ? 'OFP' : p.src === 'notam' ? `RWY ${esc(p.ofpClosed)} OFP indisponible NOTAM` : p.src === 'orly' ? 'configuration Orly' : p.src === 'vent' ? `vent ${esc(p.windTxt)}` : 'vent faible, piste principale';
  const alt = p.wind ? `<div class="muted">vent ${esc(p.windTxt)} : RWY ${esc(p.wind)} possible</div>` : '';
  if (dep) return `<b class="qfu">${esc(p.rwy)}</b> <small>(${src})</small>${proc ? ` · ${esc(proc)}` : ''}${rlen(p)}${alt}`;
  return `<b class="qfu">${esc(`${apchShort(p.apch)} ${p.rwy}`.trim())}</b> <small>(${src})</small> · <b>${esc(p.apch)}</b>${proc ? ` <small>via ${esc(proc)}</small>` : ''}${rlen(p)}${alt}<div class="mins">${p.minima.map(esc).join('<br>')}</div>`;
}

// Met en gras les éléments significatifs d'un METAR / TAF.
function wxHi(s) {
  if (!s) return NF;
  return esc(s).replace(/\b(\d{3}\d{2,3}(?:G\d{2,3})?KT|VRB\d{2}KT|(?:BKN|OVC|VV)00\d|(?:\+|-)?(?:TS|SH|FZ)?(?:RA|DZ|SN|FG|BR|GR)+|TS\w*|\w*CB|(?<![\/\d])[0-4]\d{3}(?=\s|$)|CAVOK)\b/g, '<b>$1</b>');
}

// Dernier point de la route ATC avant la destination (quand l'OFP ne donne pas de STAR).
// Niveau de croisière OFP (ALT/FL, CRZ ALT) ; si le plan de vol ATC monte plus haut (step climb), « 180 → 380 ».
const crzFl = (l) => { const o = l.fl || l.crzAlt || null; const f = [...(l.route || '').matchAll(/F(\d{3})\b/g)].map((m) => +m[1]); const mx = f.length ? Math.max(...f) : null; return mx && o && mx > +o + 20 ? `${o} → ${mx}` : o || (mx ? String(mx) : null); };
const lastFix = (l) => (l.route || '').split(' ').filter((x) => x && x !== 'DCT' && !/^[A-Z]{4}(\/\w+)?$/.test(x) && !/^[A-Z]{1,2}\d{1,4}$/.test(x)).map((x) => x.split('/')[0]).slice(-1)[0] || null;

// Fuel bloc du briefing PPV, gardé par vol et par date sur l'appareil.
const ppvKey = (l) => `ppv:${l.flight}:${l.std ? new Date(l.std).toISOString().slice(0, 10) : ''}`;
const ppvFuel = (l) => { try { return +localStorage.getItem(ppvKey(l)) || null; } catch { return null; } };
const condOf = (f) => { const c = (f?.threats || []).reduce((a, t) => a + (t.cond || 0), 0); return c ? `<small class="fcond">+${kg(c)} si dégivrage</small>` : ''; };
const signed = (n) => `${n < 0 ? '−' : '+'}${kg(Math.abs(n))}`;

function missionCard(l, b) {
  const W = b.wxByLeg?.[l.flight] || {};
  const dp = withAtis(l.dep, W.dep?.plan || (l.depRwy ? { rwy: l.depRwy } : null), true), ap = withAtis(l.dest, W.dest?.plan);
  const depTxt = [dp?.rwy && `RWY ${dp.rwy}`, (!dp?.rwy || dp.rwy === l.depRwy) && l.sid].filter(Boolean).join(' · ');
  const arrTxt = [l.star, ap?.rwy && `${apchShort(ap.apch) || 'RWY'} ${ap.rwy}`].filter(Boolean).join(' · ');
  // Bandeau sobre façon EFB : OACI + ville, vol au centre (OFP, temps de vol, bloc, FL), profil et frise des heures.
  const hhmm = (t) => (t ? fmtZ(t).slice(0, 5) : '');
  const ofp = l.partial ? null : `OFP ${esc(l.ofpVersion || '?')}${l.ofpTime ? ' ' + esc(String(l.ofpTime).replace(':', '')) : ''}`;
  const pts = [['STD', l.std], ['ETOT', l.etot], ['ELDT', l.eldt]].filter(([, t]) => t);
  const tail = [['STA', l.sta], ['ETA', l.eta]].filter(([, t]) => t).sort((x, y) => x[1] - y[1]);
  const pos = [2, 24, 72];
  const all = [...pts.map((p, i) => [...p, pos[i]]), ...tail.map((p, i) => [...p, tail.length === 1 ? 98 : [85, 98][i]])];
  const city = (iata, name, rev) => esc([iata, (name || '').toUpperCase()].filter(Boolean)[rev ? 'reverse' : 'slice']().join(' - '));
  return `<div class="fban">
    <div class="fb-ad"><div class="fb-icao"><span class="fb-ic to">✈</span>${esc(l.dep)}</div><div class="fb-city">${city(l.depIata, l.depName)}</div>${depTxt ? `<div class="fb-rw">${esc(depTxt)}</div>` : ''}</div>
    <div class="fb-ad r"><div class="fb-icao"><span class="fb-ic ld">✈</span>${esc(l.dest)}</div><div class="fb-city">${city(l.destIata, l.destName, true)}</div>${arrTxt ? `<div class="fb-rw">${esc(arrTxt)}</div>` : ''}</div>
    <div class="fb-mid"><div class="fb-fl">${esc(l.flight)}</div>${ofp ? `<span class="fb-ofp">${ofp}</span>` : ''}
      ${l.trip ? `<div><b>FLIGHT TIME:</b> ${hm(l.trip).replace(/h(\d+)$/, "h $1m")}</div>` : ''}${l.fuel?.block ? `<div><b>BLOCK</b> ${kg(l.fuel.block)} KG</div>` : ''}${crzFl(l) ? `<div><b>FL:</b> ${esc(String(crzFl(l)).split(' → ').pop())}</div>` : ''}</div>
    <svg class="fb-prof" viewBox="0 0 100 20" preserveAspectRatio="none"><path d="M0 18 L24 18 C 32 18, 35 4, 43 4 L 53 4 C 61 4, 64 18, 72 18 L100 18" fill="none" stroke="#8fd3ff" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>
    <div class="fb-tl">${all.map(([k, t, x]) => `<div class="fb-pt" style="left:${x}%"><i></i><b>${k}</b><span>${hhmm(t)}</span></div>`).join('')}</div>
  </div>`;
}

export function renderPrep(b, adName = (x) => x) {
  const L = b.legs;
  const A = L[0], R = L.length > 1 ? L[L.length - 1] : null;
  const cols = R ? [A, R] : [A];
  const H = ['', ...cols.map((l, i) => `${i ? 'Retour' : 'Aller'} ${esc(l.flight)}`)];
  const row = (label, f) => [`<b>${label}</b>`, ...cols.map(f)];
  const W = b.wxByLeg;
  const city = (ad) => cityName(ad);

  // Fuel du briefing PPV saisi à la main : il remplace le fuel proposé partout (tuile, FUEL, FMS).
  b = { ...b, fuel: { ...b.fuel } };
  for (const l of L) {
    const p = ppvFuel(l), f = b.fuel[l.flight] || {};
    const mini = f.mini ?? l.fuel?.block ?? null;
    if (p) b.fuel[l.flight] = { ...f, mini, calc: f.proposed ?? null, proposed: p, add: mini != null ? p - mini : 0, ppv: true };
  }

  // En-tête
  const head = `<div class="ppv-head">
    <img class="logo" src="icons/icon-180.png" alt="">
    ${L.map((l) => `<div class="hleg"><div>${esc(l.flight)} · ${esc(l.depIata || l.dep)} → ${esc(l.destIata || l.dest)}</div><b>${fmtZ(l.std).slice(0, 5)}Z → ${fmtZ(l.sta).slice(0, 5)}Z</b></div>`).join('')}
    <div class="htv">${L.map((l, i) => { const t = l.trip ? hm(l.trip) : l.sta && l.std ? `${hm(new Date(l.sta - l.std).toISOString().slice(11, 16))} bloc` : '—'; return `<div><small>${L.length > 1 ? (i ? 'TEMPS DE VOL RETOUR' : 'TEMPS DE VOL ALLER') : 'TEMPS DE VOL'}</small><b>${t}</b></div>`; }).join('')}</div>
    <div class="hreg"><b>${esc(A.reg || '')}</b></div></div>`;

  // Tuiles : données brutes seulement.
  const lastAd = L[L.length - 1].dest;
  const tiles = `<div class="tiles">
    <div class="tile fuel"><small>FUEL</small><table><tr><th></th><th>Prévu</th><th>Proposé</th><th>TEM</th></tr>
      ${cols.map((l, i) => { const f = b.fuel[l.flight]; return `<tr><td>${i ? 'Retour' : 'Aller'}</td><td>${kg(l.partial ? l.fuel?.block : f?.mini)}</td><td>${l.partial && !f?.ppv ? NF : `<b class="big2">${kg(f?.proposed)}</b>${condOf(f)}`}</td><td>${l.partial && !f?.ppv ? '' : `<b class="fadd2">${signed(f?.add || 0)}</b>`}</td><td><button class="tchip${f?.ppv ? ' on' : ''}" data-ppvfuel="${esc(ppvKey(l))}" data-flight="${esc(l.flight)}">PPV${f?.ppv ? ' ✓' : ''}</button></td></tr>`; }).join('')}</table></div>
    <div class="tile"><small>🏠 DÉPART MAISON · ${esc(b.commuteLabel)}</small><b class="big2">${fmtLT(b.leaveHome, A.dep)} LT</b></div>
    <div class="tile"><small>CHECK-IN PPV</small><b class="big2">${fmtLT(b.showUp, A.dep)} LT</b></div>
    <div class="tile"><small>🛬 RETOUR MAISON · ${esc(b.backLabel || 'taxi')}</small><b class="big2">${fmtLT(b.home, lastAd)} LT</b></div>
  </div>`;

  // 1 · MISSION
  const rep = b.report;
  const peq = rep?.crew?.length ? rep.crew.map((c) => `${esc(c.role)} <b>${esc(c.first)}</b>`).join(' · ') : (A.crew || []).map(esc).join(' · ');
  const mission = sec(1, 'MISSION') + L.map((l) => missionCard(l, b)).join('') + table([
    row('PAX', (l) => (l.pax ? `<b class="big3">${esc(l.pax)}</b>` : NF)),
    row('<small>Avion vient de</small>', (l) => {
      const from = l.partial ? A.dep : l.prev?.dep;
      return from ? `<small>${esc(from)}</small>` : NF;
    }),
    [`<b>PEQ</b>`, `${peq || NF}${rep?.gate ? ` · poste départ <b>${esc(rep.gate)}</b>` : ''}`],
  ], H);

  // 2 · ÉTAT TECHNIQUE
  const mel = uniqBy(L.flatMap((l) => l.mel || []), (m) => m.ref);
  const mx = (ad) => {
    const o = b.outstations?.[ad], s = b.station?.[ad];
    const yes = o?.a320 === 'YES' || /^YES/i.test(s?.mxA320 || '');
    return `<b>${esc(ad)}</b> ${yes ? 'YES' : 'TBC'}`;
  };
  const tech = sec(2, 'ÉTAT TECHNIQUE') + table([
    ['<b>MEL</b>', mel.length ? bul(mel.map((m) => `<b>${esc(m.ref)}</b> ${esc(m.label)}${m.ops ? ' <b>(o)</b>' : ''}${m.mx ? ' <b>(m)</b> · <b class="mcc">Appeler le MCC</b>' : ''}`)) : '<b>NIL</b>'],
    ['<b>CDL</b>', '<b>NIL</b>'],
    ['<b>Mécanique</b>', [...new Set(L.flatMap((l) => [l.dep, l.dest]))].map(mx).join(' · ')],
  ]);

  // 3 · NOTAM
  const MAIN = ['Départ', 'Arrivée', 'Dégagement', 'Dégagement en route'];
  const ROLE_LAB = { 'Départ': '', 'Arrivée': '', 'Dégagement': 'ALTN', 'Dégagement en route': 'ERA' };
  const nItem = (n) => `<details class="nl${n.line?.key ? ' key' : ''}"><summary>${n.line ? md(n.line.txt) : esc(n.fr)}</summary><pre>${esc(n.body)}</pre></details>`;
  const mainN = Object.entries(b.notams).filter(([k, x]) => MAIN.includes(x.role) && !k.startsWith('FIR'));
  const otherN = Object.entries(b.notams).filter(([k, x]) => !MAIN.includes(x.role) || k.startsWith('FIR'));
  const notams = sec(3, 'NOTAM')
    + `<table class="pt"><tbody>${mainN.map(([ad, x]) => {
      const top = x.list.filter((n) => n.line?.key).slice(0, 12);
      const half = Math.ceil(top.length / 2);
      const rest = x.list.filter((n) => !top.includes(n));
      return `<tr><td class="lab"><b>${esc(ad)}</b></td><td>${bul(top.slice(0, half).map(nItem))}</td><td>${bul(top.slice(half).map(nItem))}${rest.length ? `<details class="nmore"><summary>+${rest.length}</summary>${bul(rest.map(nItem))}</details>` : ''}</td></tr>`;
    }).join('')}</tbody></table>`
    + (otherN.length ? `<details class="more"><summary>Autres terrains et FIR (${otherN.reduce((a, [, x]) => a + x.list.length, 0)})</summary>${otherN.map(([ad, x]) => `<div class="nh"><b>${esc(ad)}</b> <small>${esc(x.role)}</small></div>${bul(x.list.map(nItem))}`).join('')}</details>` : '');

  // 4 · MÉTÉO
  const wxRow = (label, w, l) => {
    if (!w) return null;
    const wp = withAtis(w.ad, w.plan, w.role === 'Départ');
    const qfu = wp?.rwy ? `<b class="qfu">${esc(w.role === 'Départ' ? wp.rwy : `${apchShort(wp.apch)} ${wp.rwy}`.trim())}</b>${wp.len ? ` <span class="rlen1">${wp.len.toLocaleString('fr-FR')} m</span>` : ''}${w.role !== 'Départ' && /^(ILS Cat|RNP$|RNP |VOR|LOC|NDB)/.test(wp.apch || '') ? `<div>${esc(wp.apch)}</div>` : ''}` : NF;
    return [`<b>${label}</b><div class="muted">[${fmtZ(w.from).slice(0, 5)}–${fmtZ(w.to).slice(0, 5)}Z]</div>`, `<div class="mono">${w.metar ? wxHi(w.metar) : NF}</div><div class="mono">${w.taf ? 'TAF ' + tafMarked(w) : NF}</div>${w.borrowed ? '<small class="muted">TAF du dossier aller</small>' : ''}`, qfu];
  };
  const meteo = sec(4, 'MÉTÉO')
    + atisBar([...new Set(L.flatMap((l) => [l.dep, l.dest, l.altn]).filter(Boolean))])
    + `<table class="pt wx"><thead><tr><th>Terrain</th><th>METAR · TAF</th><th>Piste en service</th></tr></thead><tbody>${cols.map((l, i) => {
      const w = W[l.flight] || {};
      const p = i ? 'Retour · ' : '';
      return [wxRow(esc(l.dep), w.dep, l), wxRow(esc(l.dest), w.dest, l), wxRow(`${esc(l.altn || '')} <small>ALTN</small>`, w.altn, l), wxRow(`${esc(l.era || '')} <small>ERA</small>`, w.era, l)]
        .filter(Boolean).map((r) => `<tr>${r.map((c, j) => `<td${j === 0 ? ' class="lab"' : ''}>${c}</td>`).join('')}</tr>`).join('');
    }).join('')}</tbody></table><p class="note">Surligné : groupes du TAF actifs dans la fenêtre (départ ETOT ± 1 h, arrivée ETA ± 1 h, ALTN ETA − 30 min à + 1 h 30). Piste : OFP, sinon la mieux face au vent prévu (BECMG compris, TEMPO exclus). Minima Cat I standard : la DA exacte est sur l'IAC. SIGMET : aucun dans le dossier. Heures des TAF : deux chiffres = jour, deux = heure UTC (ex. 1702/1711 = le 17 de 02 à 11Z).</p>`;

  // 5 · FR24, 6 · TSV, 7 · AOI
  const fr24 = sec(5, 'FEEDBACK FLIGHTRADAR24', 'nécessite le réseau') + table([
    ['<b>Aéroport</b>', '<b>Aujourd\'hui</b>', '<b>Retard moyen</b>', '<b>Indice</b>'],
    [`<b>${esc(A.depIata || A.dep)} · départs</b>`, NF, NF, NF], [`<b>${esc(A.destIata || A.dest)} · arrivées</b>`, NF, NF, NF],
    [`<b>Derniers 5 vols ${esc(A.flight)}</b>`, `${NF} : pas de réseau ou hors ligne`, '', ''],
  ]);
  const tsv = sec(6, 'TSV', '', true) + (rep?.crew?.length
    ? table(uniqBy(rep.crew, (c) => [c.fdp, c.maxFdp, c.maxFdpCdb].join()).map((c) => {
        const same = rep.crew.filter((x) => x.fdp === c.fdp && x.maxFdp === c.maxFdp && x.maxFdpCdb === c.maxFdpCdb);
        const label = same.length === rep.crew.length ? 'PNT · PNC' : same.map((x) => x.role).join(' · ');
        return [`<b>${esc(label)}</b>`, `<b>${esc(c.fdp)}</b>${rep.blk ? ` · block ${esc(rep.blk)}` : ''}`, `${esc(c.maxFdp)} · arrivée au plus tard <b>${esc(c.lastArr)}</b>`, `${esc(c.maxFdpCdb)} · arrivée au plus tard <b>${esc(c.lastArrCdb)}</b>`];
      }), ['', 'TSV prévu', 'Max sans marge CDB', 'Max avec marge CDB'])
    : '');
  const aoiAds = [...new Set(L.flatMap((l) => [l.dep, l.dest]))];
  const aoi = sec(7, 'AOI', '', true) + `<table class="pt"><tbody>${aoiAds.map((ad) => {
    const s = b.station?.[ad];
    const l = L.find((x) => x.dep === ad && !x.partial) || L.find((x) => x.dest === ad && !x.partial);
    const elev = l ? (l.dep === ad ? l.depElev : l.destElev) : null;
    return `<tr><td class="lab"><b>${esc(ad)} · ${esc(city(ad).toUpperCase())}</b></td><td>${bul([
      elev != null ? `Altitude terrain (OFP) : ${elev} ft` : null,
      ...(s?.cat || []).map((c) => `Station info : A320neo ${esc(c)}`),
      s?.nadp ? `NADP ${esc(s.nadp)}` : null,
    ])}</td><td><div class="aoi" data-aoi="${esc(ad)}"><small class="muted">Recherche ${esc(ad)} dans les AOI de la Bibliothèque…</small></div>${lib(ad, 'AOI ' + ad)}</td></tr>`;
  }).join('')}</tbody></table>`;

  // 8 · FICHE ESCALE
  const esc8 = sec(8, 'FICHE ESCALE', '', true) + `<table class="pt"><tbody>${aoiAds.map((ad) => {
    const s = b.station?.[ad];
    if (!s) return `<tr><td class="lab"><b>${esc(ad)}</b></td><td colspan="2">${NF}</td></tr>`;
    const gate = rep?.gate && ad === A.dep ? `Poste <b>${esc(rep.gate)}</b>` : null;
    const comp = (b.company?.[ad] || []).filter((n) => !/^CO/.test(n.id) || !/STATION INFO/.test(n.body)).slice(0, 3);
    return `<tr><td class="lab"><b>${esc(ad)} · ${esc(city(ad).toUpperCase())}</b></td><td>${bul([
      `Handling <b>${v(s.handling)}</b> · ACARS ${v(s.acars)}`,
      `Supervision ${s.supervision && !/^(NO|-)$/.test(s.supervision) ? `<b>${esc(s.supervision)}</b>` : '<b>non</b>'}${s.terminal ? ` · terminal <b>${esc(s.terminal)}</b>` : ''} · D-ATIS : ${v(s.datis)}`,
      `Carburant <b>${v(s.fuel)}</b> · PAX à bord : ${st(s.fuelPax)} · supervision : ${st(s.fuelSup)}${s.fuelSwitch ? ' · commutateurs : ' + st(s.fuelSwitch) : ''}`,
    ])}</td><td>${bul([
      `CPDLC : <b>${st(s.cpdlc)}</b> · NADP ${v(s.nadp)} · ${st(s.gpu)}${s.apu ? ' · APU : ' + esc(s.apu) : ''}`,
      `Maintenance A320neo : <b>${st(s.mxA320)}</b> (station info)`,
      gate,
      ...(b.notices?.[ad] || []).map((m) => `Notice : ${esc(m.title.replace(/^\[[^\]]+\]\s*/, ''))} (depuis ${esc(m.from)})`),
      ...comp.map((n) => `${esc(n.id)} : ${esc(n.fr)}`),
    ])}</td></tr>`;
  }).join('')}</tbody></table>`;

  // 9 · TEM
  const tem = sec(9, 'TEM')
    + (b.tem.length ? b.tem.map((t, i) => `<details class="tem ${LEVEL[t.level]}"><summary><span class="dot"></span><b class="tt">${esc(t.title)}</b></summary><div class="temd">${puces('Pourquoi', noRef(t.why))}${puces('Mitigation', t.parade)}</div></details>`).join('') : '<p class="muted">Aucune menace particulière détectée.</p>');

  // 10 · FUEL
  const fuel = sec(10, 'FUEL') + table([
    row('Fuel prévu', (l) => `<b class="big3">${kg(l.partial ? l.fuel?.block : b.fuel[l.flight]?.mini ?? l.fuel?.block)} kg</b>`),
    row('Fuel proposé', (l) => { const f = b.fuel[l.flight]; return f?.proposed ? `<b class="huge">${kg(f.proposed)} kg</b>${f.add ? ` <span class="tag warn">${signed(f.add)} kg</span>` : ' <span class="tag ok">= OFP</span>'}${f.ppv ? ' <span class="tag ok">PPV</span>' : ''}` : NF; }),
    cols.some((l) => b.fuel[l.flight]?.ppv && b.fuel[l.flight].calc) ? row('Calcul TO2Go', (l) => { const c = b.fuel[l.flight]?.calc; return c ? `${kg(c)} kg` : ''; }) : null,
    row('TEM', (l) => {
      const f = b.fuel[l.flight];
      if (!f?.threats) return f?.reason ? esc(f.reason) : '';
      return f.threats.length ? f.threats.map((t) => `<details class="fthr ${LEVEL[t.level] || 'lo'}"><summary><b>${esc(t.title)}</b>${t.kg ? ` <span class="tag warn">+${kg(t.kg)} kg</span>` : ''}${t.cond ? ` <span class="tag">+${kg(t.cond)} kg si dégivrage</span>` : ''}</summary><div>${esc(t.why)}</div></details>`).join('') : '<b>RAS</b>';
    }),
    cols.some((l) => b.fuel[l.flight]?.round > 0 && !b.fuel[l.flight].ppv) ? row('Arrondi', (l) => { const f = b.fuel[l.flight]; return f?.round > 0 && !f.ppv ? `+${kg(f.round)} kg` : ''; }) : null,
    cols.some((l) => b.fuel[l.flight]?.variants?.length) ? row('Si ça change', (l) => (b.fuel[l.flight]?.variants || []).map((x) => `<div>${esc(x.when)} : <b>${x.total ? `${kg(x.total)} kg` : `+${kg(x.plus)} kg`}</b></div>`).join('')) : null,
  ], H);

  // 11 · BRIEFING PNC
  const wA = W[A.flight] || {};
  const trip = A.trip ? A.trip.replace(/^(\d{2}):?(\d{2})$/, (m, h, mi) => `${+h} h ${mi}`) : null;
  const wD = wA.dest;
  const pnc = sec(11, 'BRIEFING PNC', '', true) + table([
    A.prev ? ['<b>Avion</b>', `arrive de <b>${esc(city(A.prev.dep))}</b>`] : null,
    A.search ? ['<b>Fouille</b>', `<b>${esc(A.search)}</b>`] : null,
    ['<b>Temps de vol</b>', cols.map((l) => (l.trip ? `${esc(l.flight)} <b>${hm(l.trip)}</b>` : '')).filter(Boolean).join(' · ') || NF],
    cols.some((l) => l.ctot) ? ['<b>Créneau</b>', cols.map((l) => (l.ctot ? `${esc(l.flight)} CTOT <b>${esc(l.ctot)}</b>` : '')).filter(Boolean).join(' · ')] : null,
    rep?.gate ? ['<b>Parking</b>', `<b>${esc(rep.gate)}</b>`] : null,
    wD ? ['<b>Météo arrivée</b>', `${esc(city(A.dest))} : ${esc(wD.short || 'RAS')}${wD.temp != null ? ` · <b>${wD.temp} °C</b>` : ''}`] : null,
  ]);

  // 12 · FMS : pages MCDU (INIT, INIT FUEL PRED, DEPARTURE, ARRIVAL, STATUS). Une case sans donnée n'est pas affichée.
  const tn = (n) => (n == null || n === '' ? null : (Number(n) / 1000).toFixed(1));
  // Bloc arrondi à 50 kg : deux décimales quand il le faut (7 050 kg -> 7.05).
  const tnBlock = (n) => (n && n % 100 ? (Number(n) / 1000).toFixed(2) : tn(n));
  const pair = (a, b2) => (a == null && b2 == null ? null : `${a ?? '---'}/${b2 ?? '---'}`);
  const mcdu = (title, rows) => {
    const r = rows.filter((x) => x && (x[1] != null || x[3] != null));
    if (!r.length) return '';
    const cell = (k, x, right) => (x == null ? '<div></div>' : `<div class="${right ? 'rt' : ''}"><small>${k}</small><b>${esc(x)}</b></div>`);
    return `<div class="mcdu"><div class="mt">${esc(title)}</div>${r.map(([k1, v1, k2, v2]) => `<div class="mr">${cell(k1, v1)}${cell(k2, v2, true)}</div>`).join('')}</div>`;
  };
  const fmsLeg = (l) => {
    if (l.partial) return '';
    const f = b.fuel[l.flight] || {}, F = l.fuel || {};
    const dep = W[l.flight]?.dep, dest = W[l.flight]?.dest;
    const fl = crzFl(l);
    const tim = (x) => (x ? String(x).replace(':', '') : null);
    const block = f.proposed || F.block;
    const dBlk = block && F.block ? block - F.block : 0; // masses avec le bloc proposé
    const dp = withAtis(l.dest, dest?.plan);
    const appr = dp?.rwy ? `${apchShort(dp.apch) || ''}${dp.rwy}` : l.arrRwy ? `RWY ${l.arrRwy}` : null;
    const depRwyF = withAtis(l.dep, dep?.plan || { rwy: l.depRwy }, true)?.rwy || l.depRwy;
    const ff = l.ffFactor != null ? (Math.round((parseFloat(l.ffFactor) - 1) * 10) / 10).toFixed(1) : null;
    return `<div class="legh">${esc(l.flight)} · ${esc(l.dep)} → ${esc(l.dest)}</div><div class="mcdus">
      ${mcdu('INIT', [
        ['FLT NBR', l.callsign, 'FROM/TO', `${l.dep}/${l.dest}`],
        ['ALTN/CO RTE', l.altn, 'TROPO', l.tropo ? String(l.tropo) : null],
        ['COST INDEX', l.ci, 'GND TEMP', dep?.temp != null ? `${dep.temp > 0 ? '+' : ''}${dep.temp}°` : null],
        ['CRZ FL/TEMP', fl ? `FL${String(fl).split(' → ').pop()}${l.tocTemp != null ? '/' + l.tocTemp + '°' : ''}` : null, '', null],
      ])}
      ${mcdu('INIT FUEL PRED', [
        ['TAXI', tn(F.taxi), 'ZFW/ZFWCG', l.zfw ? `${tn(l.zfw)}/30.0` : null],
        ['TRIP/TIME', F.trip ? pair(tn(F.trip), tim(F.tripTime)) : null, 'BLOCK', tnBlock(block)],
        ['RTE RSV/%', F.cont ? (/(\d+(?:\.\d+)?)%/.test(l.contType || '') ? pair(tn(F.cont), (+/(\d+(?:\.\d+)?)%/.exec(l.contType)[1]).toFixed(1)) : tn(F.cont)) : null, 'TOW/LW', l.tow ? pair(tn(l.tow + dBlk), tn(l.law + dBlk)) : null],
        ['ALTN/TIME', F.altn ? pair(tn(F.altn), tim(F.altnTime)) : null, 'EXTRA', F.extra ? tn(F.extra) : null],
        ['FINAL/TIME', F.final ? `${tn(F.final)}/0030` : null, 'MIN DEST FOB', F.final && F.altn ? tn(F.final + F.altn) : null],
      ])}
      ${mcdu(`DEPARTURE ${l.dep}`, [['RWY', depRwyF, 'SID', depRwyF !== l.depRwy ? null : l.sid]])}
      ${mcdu(`ARRIVAL ${l.dest}`, [['APPR', appr, 'STAR', l.star], ['VIA', null, 'TRANS', null]])}
      ${mcdu('A/C STATUS', [['IDLE/PERF', ff != null ? `+0.0/${Number(ff) >= 0 ? '+' : ''}${ff}` : null, '', null]])}
    </div>`;
  };
  const clbOf = (l) => (l.optiClimb || []).map((x) => (/(\d+)\/ ?FL(\d+)/.exec(x) || []).slice(1)).filter((x) => x.length);
  const nadpOf = (ad) => { const n = b.station?.[ad]?.nadp; return n ? `${ad} NADP ${String(n).replace(/^NADP\s*/i, '')}` : null; };
  const nadps = [...new Set(L.flatMap((l) => [l.dep, l.dest]))].map(nadpOf).filter(Boolean);
  const fms = sec(12, 'FMS') + cols.map(fmsLeg).join('') + table([
    clbOf(A).length ? ['<b>OptiClimb</b>', clbOf(A).map(([sp, f2]) => `<div class="clb"><b>${sp}</b> jusqu'au <b>FL${f2}</b></div>`).join('')] : null,
    nadps.length ? ['<b>NADP</b>', `<b>${nadps.map(esc).join(' · ')}</b>`] : null,
  ]);

  // 13 · TERRAINS EN ROUTE
  const enr = sec(13, 'TERRAINS EN ROUTE') + L.filter((l) => !l.partial).map((l, li, arr) => {
    const e = b.enroute?.[l.flight] || { rows: [], dropped: [] };
    // Pastille terrain : vert (≥ 1 500 m et ≥ 1 000 ft), jaune, orange (aux minima), rouge (sous les minima ou sans piste).
    const pastille = (r) => {
      const tk = String(r.tafWin || '').split(/\s+/);
      const vis = Math.min(...tk.filter((x) => /^\d{4}$/.test(x)).map(Number), 9999);
      const ceil = Math.min(...tk.map((x) => /^(?:BKN|OVC|VV)(\d{3})/.exec(x)).filter(Boolean).map((m) => +m[1]), 999);
      if (!r.plan?.rwy || vis < 550 || ceil < 2) return 'red';
      if (vis < 800 || ceil <= 2) return 'org';
      if (vis >= 1500 && ceil >= 10) return 'grn';
      return 'yel';
    };
    const rowsH = (rows) => rows.map((r0) => ({ ...r0, plan: withAtis(r0.ad, r0.plan) })).map((r) => `<tr><td class="lab"><span class="apd ${pastille(r)}"></span><b class="adc">${esc(r.ad)}</b>${r.role ? ` <b>${r.role}</b>` : ''}</td>
      <td class="mono">${b.wxAll?.[r.ad]?.metar ? `<div class="dim">${esc(b.wxAll[r.ad].metar.replace(/^(METAR |SPECI )?[A-Z]{4} /, ''))}</div>` : ''}${r.tafWin ? 'TAF ' + stab(r.tafWin) : ''}</td><td>${r.plan?.rwy ? `<b class="qfu">${esc(`${apchShort(r.plan.apch)} ${r.plan.rwy}`.trim())}</b>${r.plan.apch && r.plan.apch !== apchShort(r.plan.apch) ? ` <small>${esc(r.plan.apch)}</small>` : ''}${r.plan.tl ? ` · <b>TL ${r.plan.tl} kt</b>` : ''}${rlen(r.plan)}${r.plan.tl > 15 ? '<div class="tlw">circling à envisager</div>' : ''}` : NF}</td></tr>`).join('');
    const enRows = e.rows.filter((r) => !r.role), alt = e.rows.filter((r) => r.role);
    return `<table class="pt wx"><thead><tr><th>Terrain</th><th>TAF au passage (OFP ${esc(l.ofpVersion || '?')})</th><th>QFU · approche</th></tr></thead><tbody>
      <tr class="grp"><td colspan="3">${L.length > 1 ? (l === L[0] ? 'ALLER ' : 'RETOUR ') : ''}${esc(l.flight)}</td></tr>${rowsH(enRows)}
      ${alt.length ? `<tr class="grp"><td colspan="3">ALTN ET ERA</td></tr>${rowsH(alt)}` : ''}</tbody></table>
`;
  }).join('') + (R?.partial ? `<p class="note">RETOUR ${esc(R.flight)} : non traité, dossier non chargé.</p>` : '');

  return prune(`${head}${tiles}
    ${mission}${tech}${notams}${meteo}${rep?.crew?.length ? tsv : ''}${aoi}${esc8}${tem}${fuel}${pnc}
    ${fms}${enr}`);
}

// Élagage : rien de « non trouvé », pas de petites notes. Une puce, une ligne ou un tableau sans donnée disparaît ;
// les sections sont renumérotées.
function prune(html) {
  if (typeof DOMParser === 'undefined') return html;
  const doc = new DOMParser().parseFromString(`<div id="r">${html}</div>`, 'text/html');
  const root = doc.getElementById('r');
  root.querySelectorAll('p.note').forEach((e) => e.remove());
  const empty = (el) => !el.textContent.replace(/[\s·:,;()–—-]+/g, '');
  root.querySelectorAll('span.nf').forEach((sp) => {
    if (!/^non trouvé$/.test(sp.textContent.trim())) return;
    const li = sp.closest('li');
    if (li) { li.remove(); return; }
    const td = sp.closest('td');
    sp.remove();
    if (td && !td.classList.contains('lab') && empty(td)) td.innerHTML = '';
  });
  root.querySelectorAll('ul.b').forEach((u) => { if (!u.querySelector('li')) u.remove(); });
  root.querySelectorAll('table.pt tbody tr').forEach((tr) => {
    const tds = [...tr.children].filter((td) => !td.classList.contains('lab'));
    if (tds.length && tds.every(empty) && !tr.classList.contains('grp')) tr.remove();
  });
  root.querySelectorAll('table.pt').forEach((t) => { if (!t.querySelector('tbody tr')) t.remove(); });
  return root.innerHTML;
}

function uniqBy(a, f) { const s = new Set(); return a.filter((x) => !s.has(f(x)) && s.add(f(x))); }
