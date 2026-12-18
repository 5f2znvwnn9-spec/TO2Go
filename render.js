// Rendu du briefing au format PPV (en-tête vert, sections numérotées).
import { fmtZ, fmtLT } from './prep.js?v=0.7.0';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const dash = (v) => (v == null || v === '' ? '—' : esc(v));
const kg = (n) => (n == null ? '—' : Number(n).toLocaleString('fr-FR'));
const hhmm = (s) => (s ? s.replace(/^(\d{2}):?(\d{2})$/, (m, h, mi) => `${+h}h${mi}`) : '—');
const DAYS = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
const sec = (n, title, right = '') => `<div class="sec"><span>${n} · ${esc(title)}</span><small>${right}</small></div>`;
const docBtn = (kw) => (kw ? ` <button class="link" data-libsearch="${esc(kw)}">📖</button>` : '');

function missionCard(l) {
  const delta = l.eta && l.sta ? Math.round((l.eta - l.sta) / 60000) : null;
  return `<div class="mission">
    <div class="m-top">
      <div><div class="big">${esc(l.dep)}</div><div class="sub">${esc(l.depIata || '')} · ${esc((l.depName || '').toUpperCase())}</div></div>
      <div class="m-mid"><div class="fl">${esc(l.flight)} <small>${esc(l.callsign || '')}</small></div>
        <span class="pill2">OFP ${esc(l.ofpVersion || '—')} · ${esc(l.ofpTime || '')}${l.released === false ? ' · provisoire' : ''}</span>
        <div class="sub"><b>FLIGHT TIME</b> ${hhmm(l.trip)} · <b>BLOCK OFP</b> ${kg(l.fuel?.block ?? l.block)} kg · <b>FL</b> ${dash(l.fl)}</div></div>
      <div class="r"><div class="big">${esc(l.dest)}</div><div class="sub">${esc(l.destIata || '')} · ${esc((l.destName || '').toUpperCase())}</div>
        <div class="sub">ALT 1 ${esc(l.altn || '—')} ${esc(l.altnName || '')}${l.fuel?.altn ? ` (${kg(l.fuel.altn)} kg)` : ''}${l.era ? ` · ERA ${esc(l.era)} ${esc(l.eraName || '')}` : ''}</div></div>
    </div>
    <svg class="arc" viewBox="0 0 100 10" preserveAspectRatio="none"><path d="M0 9 C 25 9, 30 1, 50 1 S 75 9, 100 9" fill="none" stroke="#8fd7ff" stroke-width="0.6"/></svg>
    <div class="tl">
      <div><small>● STD</small><b>${fmtZ(l.std)}</b></div>
      <div class="box"><small>départ prévu</small>RWY ${dash(l.depRwy)} · <b>${dash(l.sid)}</b></div>
      <div><small>● ETOT</small><b>${fmtZ(l.etot)}</b></div>
      <div><small>● ELDT</small><b>${fmtZ(l.eldt)}</b></div>
      <div class="box"><small>arrivée prévue</small>${l.star ? `<b>${esc(l.star)}</b> · ` : ''}RWY ${dash(l.arrRwy)}</div>
      <div><small>● ETA</small><b>${fmtZ(l.eta)}</b></div>
      <div><small>STA</small><b>${fmtZ(l.sta)}</b>${delta != null ? `<small>(${delta > 0 ? '+' : '−'}${Math.abs(delta)} min)</small>` : ''}</div>
    </div></div>`;
}

function grid(head, rows, cls = '') {
  return `<div class="scroll"><table class="${cls}"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function wxTable(rows) {
  return rows.map((r) => `<div class="wxc">
    <div class="wxh"><b>${esc(r.role)}</b> ${esc(r.iata || '')} · ${esc(r.ad)} <small>${fmtZ(r.from).slice(0, 5)}-${fmtZ(r.to)}</small>
      <span class="wxr">${dash(r.wind)} · ${r.temp != null ? r.temp + ' °C' : 'T —'}${r.qnh ? ' · Q' + r.qnh : ''}${r.rwy ? ` · <b>QFU ${esc(r.rwy)}</b>` : ''}${r.proc ? ' ' + esc(r.proc) : ''}</span></div>
    <div class="mono">${dash(r.metar)}</div>
    <div class="mono">TAF : ${highlight(r.tafWin)}</div>
    ${r.hazards.length ? `<div>${r.hazards.map((h) => `<span class="tag warn">${esc(h)}</span>`).join(' ')}</div>` : ''}
  </div>`).join('');
}

// Met en évidence les phénomènes significatifs dans le TAF.
function highlight(s) {
  if (!s) return '—';
  return esc(s).replace(/\b((?:\+|-)?(?:TS|SH)?\w*?(?:TS|FG|SN|FZ\w+|GR)\w*|\w*CB|BKN00\d|OVC00\d|VV00\d|\d{3}\d{2}G\d{2}KT|0\d{3}|1[0-5]\d{2})\b/g, '<mark>$1</mark>');
}

export function renderPrep(b, adName) {
  const L = b.legs;
  const first = L[0];
  const date = first.std ? DAYS.format(new Date(first.std)) : '';
  const head = `<div class="ppv-head">
    <div class="brand">✈ BRIEFING</div>
    ${L.map((l) => `<div class="hleg"><div>${esc(l.flight)} · ${esc(l.depIata || l.dep)} → ${esc(l.destIata || l.dest)}</div><b>${fmtZ(l.std)} → ${fmtZ(l.sta)}</b></div>`).join('')}
    <div class="hreg"><b>${esc(first.reg || '')}</b><small>${esc(first.type === 'A20N' ? 'A320neo' : first.type || '')} · ${esc(date)}</small></div></div>`;

  const fuelBox = `<div class="tiles">
    <div class="tile fuel"><small>FUEL</small>${grid(['', 'Mini (OFP)', 'Proposé'], L.map((l, i) => [esc(l.flight), kg(b.fuel[i]?.ofp), `<b class="big2">${kg(b.fuel[i]?.proposed)}</b>`]))}</div>
    <div class="tile"><small>🛫 PRÉSENTATION</small><b class="big2">${fmtLT(b.showUp)} LT</b><div>≈ STD − 1 h 15 · STD ${fmtLT(first.std, first.dep)} LT</div></div>
    <div class="tile"><small>🛬 FIN DE SERVICE</small><b class="big2">≈ ${fmtLT(b.endOfDuty, L[L.length - 1].dest)} LT</b><div>posé ${esc(L[L.length - 1].dest)} ${fmtLT(L[L.length - 1].eta ?? L[L.length - 1].sta, L[L.length - 1].dest)} LT + 30 min</div></div>
  </div>`;

  const paxRows = [
    ['PAX', ...L.map((l) => `${dash(l.pax)}${l.paxDetail ? `<br><small>${esc(l.paxDetail)}</small>` : ''}${l.ssr && Object.keys(l.ssr).length ? `<br><small>${Object.entries(l.ssr).map(([k, v]) => `${v} ${k}`).join(' · ')}</small>` : l.ssr ? '<br><small>SSR : aucun</small>' : ''}`)],
    ['Provenance avion', ...L.map((l, i) => (i > 0 && L[i - 1].flight === l.prev?.flight ? `${esc(l.prev.dep)}, ${esc(l.prev.flight)} (notre aller)` : l.prev ? `${esc(l.prev.dep)}, ${esc(l.prev.flight)} · posé ${fmtZ(l.prev.sta)}` : '—'))],
    ['Suite', ...L.map((l) => (l.next ? `${esc(l.next.flight)} ${esc(l.next.dep)} → ${esc(l.next.dest)} · ${fmtZ(l.next.std)}${l.turnMin != null ? ` · escale ${l.turnMin} min` : ''}` : '—'))],
    ['PEQ', ...L.map((l) => (l.crew?.length ? esc(l.crew.join(' · ')) : '—'))],
  ];
  const pax = grid(['', ...L.map((l) => `${esc(l.flight)} · ${esc(l.callsign || '')}`)], paxRows.map((r) => [`<b>${r[0]}</b>`, ...r.slice(1)]), 'kvt');

  const mel = uniqBy(L.flatMap((l) => l.mel || []), (m) => m.ref);
  const tech = grid(['', ''], [
    [`<b>MEL / CDL · ${esc(first.reg || '')}</b>`, mel.length ? mel.map((m) => `<b>MEL ${esc(m.ref)}</b> · ${esc(m.label)} · ${m.ops ? '<span class="tag warn">procédure opérationnelle (O)</span>' : 'pas de procédure opérationnelle'}`).join('<br>') : 'Aucune MEL'],
    ['<b>Masses</b>', L.map((l) => `${esc(l.flight)} : ZFW ${kg(l.zfw)} · TOW ${kg(l.tow)} · LAW ${kg(l.law)} kg`).join('<br>') + (first.basicWeight ? `<br><small>Basic weight ${kg(first.basicWeight)} kg · index ${esc(first.basicIndex)}</small>` : '')],
  ], 'kvt nohead');

  const major = Object.entries(b.notams).filter(([, v]) => !/^(En route|FIR|Option)/.test(v.role));
  const minor = Object.entries(b.notams).filter(([, v]) => /^(En route|FIR|Option)/.test(v.role));
  const notamBlock = ([ad, v], compact) => {
    const key = v.list.filter((n) => n.tags.some((t) => t.w >= (compact ? 2 : 1)));
    const rest = v.list.filter((n) => !key.includes(n));
    if (compact && !key.length) return '';
    return `<div class="nb"><div class="nh"><b>${esc(ad.startsWith('FIR') ? ad : `${adName(ad)}`)}</b> <small>${esc(v.role)} · ${v.list.length} NOTAM</small>${docBtn(ad.startsWith('FIR') ? null : ad)}</div>
      <ul class="nl">${key.map((n) => `<li>${n.tags.filter((t) => t.w >= 1).map((t) => `<span class="tag">${esc(t.label)}</span>`).join(' ')} ${esc(n.short)} <details class="inl"><summary>${esc(n.id)}</summary><pre>${esc(n.body)}</pre></details></li>`).join('')}</ul>
      ${rest.length && !compact ? `<details><summary>${rest.length} autre(s) NOTAM</summary><ul class="nl">${rest.map((n) => `<li>${esc(n.short)} <details class="inl"><summary>${esc(n.id)}</summary><pre>${esc(n.body)}</pre></details></li>`).join('')}</ul></details>` : ''}</div>`;
  };
  const notams = major.map((e) => notamBlock(e, false)).join('')
    + (minor.length ? `<details><summary>Terrains en route, options et FIR (${minor.reduce((a, [, v]) => a + v.list.length, 0)} NOTAM)</summary>${minor.map((e) => notamBlock(e, true)).join('') || '<p class="muted">Rien de marquant.</p>'}</details>` : '');

  const MAIN = /^(Départ|Arrivée|Dégagement$|Dégagement 2|Dégagement en route|Dégagement décollage)/;
  const meteo = L.map((l, i) => `<div class="legh">${i === 0 && L.length > 1 ? 'ALLER' : i > 0 ? 'RETOUR' : ''} ${esc(l.flight)} · décollage ${fmtZ(l.etot)} → atterrissage ${fmtZ(l.eldt ?? l.eta)}</div>${wxTable(b.rowsByLeg[i].filter((r) => MAIN.test(r.role)), l)}`).join('');
  const meteoEnr = L.map((l, i) => {
    const rows = b.rowsByLeg[i].filter((r) => !MAIN.test(r.role));
    return rows.length ? `<div class="legh">${esc(l.flight)}</div>${wxTable(rows, l)}` : '';
  }).join('');

  const fuelSec = grid(['', ...L.map((l) => `${esc(l.flight)} (OFP ${esc(l.ofpVersion || '')})`)], [
    ['<b>FUEL BLOC</b>', ...L.map((l, i) => `<b class="big2">${kg(b.fuel[i]?.proposed)} kg</b><br><small>${esc(b.fuel[i]?.text || '')}</small>`)],
    ['Trip', ...L.map((l) => `${kg(l.fuel?.trip)} · ${hhmm(l.fuel?.tripTime)}`)],
    ['Contingency', ...L.map((l) => `${kg(l.fuel?.cont)}${l.fuel?.contAd ? ' · ' + esc(l.fuel.contAd) : ''}`)],
    ['Dégagement', ...L.map((l) => `${kg(l.fuel?.altn)} · ${hhmm(l.fuel?.altnTime)} · ${esc(l.altn || '')}`)],
    ['Final reserve', ...L.map((l) => kg(l.fuel?.final))],
    ['Additional / Extra / Tankering', ...L.map((l) => `${kg(l.fuel?.addnl)} / ${kg(l.fuel?.extra)} / ${kg(l.fuel?.tankering)}`)],
    ['Taxi', ...L.map((l) => kg(l.fuel?.taxi))],
    ['Arrivée (block − trip − taxi)', ...L.map((l) => (l.fuel?.block ? `≈ ${kg(l.fuel.block - l.fuel.trip - (l.fuel.taxi || 0))} kg` : '—'))],
  ], 'kvt');

  const fms = L.map((l) => `<div class="legh">${esc(l.dep)} → ${esc(l.dest)}</div><div class="fms">
    ${[['FLIGHT', l.flight], ['FLT NBR', l.callsign], ['DATE', l.std ? new Date(l.std).toISOString().slice(0, 10) : '—'], ['COST INDEX', l.ci], ['CRZ FL', `FL${l.fl || '—'} · ISA ${l.isa || '—'}`],
      ['ZFW', l.zfw ? (l.zfw / 1000).toFixed(1) : '—'], ['BLOCK', l.fuel?.block ? (l.fuel.block / 1000).toFixed(1) : '—'], ['TAXI', l.fuel?.taxi ? (l.fuel.taxi / 1000).toFixed(1) : '—'],
      ['ALTN', `${l.altn || '—'} ${l.fuel?.altn ? (l.fuel.altn / 1000).toFixed(1) + '/' + (l.fuel.altnTime || '') : ''}`], ['RWY / SID', `${l.depRwy || '—'} / ${l.sid || '—'}`],
      ['TRIP WIND', l.wind != null ? (+l.wind < 0 ? `HD${String(-l.wind).padStart(3, '0')}` : `TL${String(+l.wind).padStart(3, '0')}`) : '—'], ['STAR / RWY', `${l.star || '—'} / ${l.arrRwy || '—'}`],
      ['PERF / F-F FACTOR', l.ffFactor || '—']].map(([k, v]) => `<div><small>${k}</small><b>${dash(v)}</b></div>`).join('')}
  </div>${l.optiClimb?.length ? `<p class="muted"><small>OptiClimb : ${esc(l.optiClimb.join(' → '))}</small></p>` : ''}`).join('');

  const COLORS = { 'élevé': 'hi', 'modéré': 'mid', 'faible': 'lo', 'temps froid': 'cold' };
  const tem = b.tem.length ? b.tem.map((t, i) => `<div class="tem ${COLORS[t.level]}"><div class="tn">${i + 1}</div><div><b>${esc(t.title.toUpperCase())}</b><div>→ ${esc(t.text)}${docBtn(t.doc)}</div></div></div>`).join('')
    : '<p class="muted">Aucune menace particulière détectée.</p>';

  return `${head}${fuelBox}
    ${sec(1, 'MISSION', esc(b.tzLine))}${L.map(missionCard).join('')}${pax}
    ${sec(2, 'ÉTAT TECHNIQUE')}${tech}
    ${sec(3, 'NOTAM', `${Object.values(b.notams).reduce((a, v) => a + v.list.length, 0)} actifs pendant les vols`)}${notams}
    ${sec(4, 'MÉTÉO', 'TAF limité au créneau utile')}${meteo}
    ${sec(5, 'FUEL', 'chapitre clé')}${fuelSec}
    ${sec(6, 'FMS', '')}${fms}
    ${sec(7, 'MÉTÉO DES TERRAINS EN ROUTE', '')}<details><summary>Afficher</summary>${meteoEnr || '<p class="muted">Aucun.</p>'}</details>
    ${sec(8, 'TEM', '<span class="lg hi">élevé</span> <span class="lg mid">modéré</span> <span class="lg lo">faible</span> <span class="lg cold">temps froid / LVP</span>')}${tem}
    ${sec(9, 'À VÉRIFIER ET INFOS COMPAGNIE', '')}<ul class="checks">${b.checks.map((c) => `<li><label><input type="checkbox"> ${esc(c)}</label></li>`).join('')}</ul>
    ${b.messages?.length ? `<ul class="bul">${b.messages.map((m) => `<li>${esc(m.title)} <small class="muted">depuis ${esc(m.from)}</small></li>`).join('')}</ul>` : ''}
    <p class="muted"><small>À venir avec du réseau : feedback Flightradar24, TSV, AOI, ASR, fiche escale, briefing PNC, lever et coucher du soleil, contacts FIR.<br>
    ${esc(b.files.join(' + '))} · ${b.pages} p. · préparé le ${new Date(b.createdAt).toLocaleString('fr-FR')}. Document d'entraînement : le dossier de vol officiel et les manuels en vigueur font foi.</small></p>`;
}

function uniqBy(a, f) { const s = new Set(); return a.filter((x) => !s.has(f(x)) && s.add(f(x))); }
