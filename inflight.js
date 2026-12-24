// Onglet In-Flight : carte hors ligne (relief NASA Blue Marble retouché, côtes et frontières Natural Earth,
// limites de FIR VATSpy), tracé du dossier, ombre jour / nuit et crépuscules à l'heure choisie,
// terrains cliquables (météo, piste probable, approche), entrées de FIR.
import * as L from './vendor/leaflet/leaflet-src.esm.js?v=0.12.15';
import { subsolar, altitude, crossings, phase } from './sun.js?v=0.12.15';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const Z = (ts) => (ts == null ? '—' : new Date(ts).toISOString().slice(11, 16) + 'Z');
const MIN = 60e3;
const BOUNDS = [[10, -35], [75, 65]];

import { isAtsu } from './prep.js?v=0.12.15';
import { rwyPlan, rwyLines, withAtis } from './rwy.js?v=0.12.15';

let saveBrief = null;
let data = null, brief = null, panels = [], liveWx = {}, docsByAd = {};
const NM100 = 200; // terrains consultables jusqu'à 200 NM de la route (hôpital, dégagement…)

async function loadData() {
  if (data) return data;
  const get = (u) => fetch(u).then((r) => r.json());
  const [fir, ap, borders] = await Promise.all([get('data/fir.json'), get('data/ap.json'), get('data/borders.json')]);
  data = { fir, ap, borders };
  return data;
}

const rlenOf = (ad, p) => p?.len || (() => { const ft = (data.ap?.[ad]?.[5] || []).find(([id]) => id === p?.rwy)?.[2]; return ft ? Math.round(ft * 0.3048 / 10) * 10 : null; })();
function initMap(el) {
  const map = L.map(el, { zoomControl: true, attributionControl: true, minZoom: 3, maxZoom: 9, maxBounds: [[0, -50], [80, 80]], worldCopyJump: false }).setView([45, 8], 4);
  L.tileLayer('tiles/{z}/{x}/{y}.jpg', { maxNativeZoom: 7, maxZoom: 9, bounds: BOUNDS, errorTileUrl: '',
    attribution: 'Relief NASA Blue Marble · côtes Natural Earth · FIR VATSpy (CC BY-SA 4.0), indicatif, pas pour la navigation' }).addTo(map);
  map.createPane('night'); map.getPane('night').style.zIndex = 350; map.getPane('night').style.pointerEvents = 'none';
  L.geoJSON(data.borders, { style: { color: '#ffffff', weight: 0.8, opacity: 0.55 }, interactive: false }).addTo(map);
  const layers = {};
  layers.fir = L.geoJSON(data.fir, {
    style: () => ({ color: '#ffffff', weight: 1, opacity: 0.85, dashArray: '2 4', fill: false }),
    onEachFeature: (f, l) => l.bindTooltip(`${f.properties.id}${f.properties.name ? ' · ' + f.properties.name : ''}`, { sticky: true, className: 'fir-tip' }),
  }).addTo(map);
  for (const k of ['auth', 'route', 'ads', 'firIn', 'plane']) layers[k] = L.layerGroup().addTo(map);
  return { map, layers };
}

// --------------------------------------------------------------- route et temps
// Legs avec tracé ; un leg sans dossier (retour non chargé) reçoit un tracé direct départ -> arrivée.
function legs() {
  return (brief?.legs || []).map((l) => {
    if (l.navPts?.length > 1) return l;
    const a = data?.ap[l.dep], b = data?.ap[l.dest];
    if (!a || !b) return null;
    const blockMin = l.sta && l.std ? (l.sta - l.std) / MIN - 15 : 150;
    return { ...l, direct: true, navPts: [{ id: l.dep, lat: a[0], lon: a[1] }, { id: l.dest, lat: b[0], lon: b[1] }], tte: { [l.dest]: blockMin } };
  }).filter(Boolean);
}
function routeTimes(leg) {
  // Temps cumulé (min) à chaque point ; points sans TTE interpolés à la distance.
  const pts = leg.navPts, tte = leg.tte || {};
  const d = [0];
  for (let i = 1; i < pts.length; i++) d.push(d[i - 1] + L.latLng(pts[i - 1].lat, pts[i - 1].lon).distanceTo(L.latLng(pts[i].lat, pts[i].lon)));
  const t = pts.map((p, i) => (i === 0 ? 0 : tte[p.id] ?? null));
  for (let i = 1; i < t.length; i++) if (t[i] == null) {
    let j = i; while (j < t.length && t[j] == null) j++;
    const a = t[i - 1], b = j < t.length ? t[j] : a + (d[d.length - 1] - d[i - 1]) / 1852 / 7.5;
    const dj = j < t.length ? d[j] : d[d.length - 1];
    for (let k = i; k < j; k++) t[k] = a + (b - a) * (d[k] - d[i - 1]) / ((dj - d[i - 1]) || 1);
  }
  return t;
}
function posAt(leg, times, min) {
  const p = leg.navPts;
  if (min <= 0) return [p[0].lat, p[0].lon];
  for (let i = 1; i < p.length; i++) if (times[i] >= min) {
    const f = (min - times[i - 1]) / ((times[i] - times[i - 1]) || 1);
    return [p[i - 1].lat + f * (p[i].lat - p[i - 1].lat), p[i - 1].lon + f * (p[i].lon - p[i - 1].lon)];
  }
  return [p[p.length - 1].lat, p[p.length - 1].lon];
}

// --------------------------------------------------------------- ombre jour / nuit
function nightOverlay(P, ts) {
  const W = 200, H = 140;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); const img = g.createImageData(W, H);
  const s = subsolar(ts);
  const [[la0, lo0], [la1, lo1]] = BOUNDS;
  const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
  const y0 = merc(la1), y1 = merc(la0);
  for (let y = 0; y < H; y++) {
    const my = y0 + (y + 0.5) / H * (y1 - y0);
    const lat = (2 * Math.atan(Math.exp(my)) - Math.PI / 2) * 180 / Math.PI;
    for (let x = 0; x < W; x++) {
      const lon = lo0 + (x + 0.5) / W * (lo1 - lo0);
      const a = altitude(lat, lon, ts, s);
      // Jour : transparent ; crépuscules civil, nautique, astronomique de plus en plus sombres.
      const k = a > 0 ? 0 : a > -6 ? 0.22 : a > -12 ? 0.38 : a > -18 ? 0.5 : 0.6;
      const i = (y * W + x) * 4;
      img.data[i] = 8; img.data[i + 1] = 14; img.data[i + 2] = 40; img.data[i + 3] = Math.round(k * 255);
    }
  }
  g.putImageData(img, 0, 0);
  if (P.layers.night) P.layers.night.setUrl(c.toDataURL());
  else P.layers.night = L.imageOverlay(c.toDataURL(), BOUNDS, { pane: 'night', opacity: 1, className: 'night' }).addTo(P.map);
}

// --------------------------------------------------------------- terrains
const linesOf = (ad, w) => rwyLines(ad, brief.notams?.[ad]?.list, w?.from ?? Date.now(), w?.to ?? w?.from ?? Date.now());
function wxFor(ad, w, extra = {}) {
  const st = brief.station?.[ad] || brief.stationAll?.[ad];
  const live = liveWx[ad];
  const metar = live?.metar || w?.metar || brief.wxAll?.[ad]?.metar;
  const tafW = extra.tafWin || w?.tafWin;
  const taf = live?.taf || (!tafW ? brief.wxAll?.[ad]?.taf : null);
  const plan0 = (!live && (w?.plan || extra.plan)) || rwyPlan(ad, { ofpRwy: w?.rwy || null, wxText: tafW || (taf || '').replace(/^TAF (AMD |COR )?[A-Z]{4} \S+ \S+ /, '') || metar, cat: st?.cat || [], lines: linesOf(ad, w), ap: data.ap, arr: w?.role !== 'Départ', afc: brief.afc });
  const plan = withAtis(ad, plan0, w?.role === 'Départ');
  return { st, live, metar, tafW, taf, plan };
}
// TAF : surligne en jaune les groupes valables à l'heure de passage t (ms UTC).
function tafMark(taf, t) {
  const at = new Date(t), toMs = (dd, hh) => { const d = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), +dd, +hh)); if (+dd - at.getUTCDate() > 15) d.setUTCMonth(d.getUTCMonth() - 1); if (at.getUTCDate() - +dd > 15) d.setUTCMonth(d.getUTCMonth() + 1); return d.getTime(); };
  const groups = [];
  String(taf).split(/\s+/).forEach((w) => { if (!groups.length || (/^(BECMG|TEMPO|FM\d{6}|PROB\d{2})$/.test(w) && !/^PROB\d{2}$/.test(groups[groups.length - 1].slice(-1)[0] || ''))) groups.push([]); groups[groups.length - 1].push(w); });
  return groups.map((g, i) => {
    const per = g.map((w) => /^(\d{2})(\d{2})\/(\d{2})(\d{2})$/.exec(w)).find(Boolean);
    const fm = /^FM(\d{2})(\d{2})(\d{2})$/.exec(g[0]);
    let on = false;
    if (per) on = t >= toMs(per[1], per[2]) && t <= toMs(per[3], per[4]);
    if (fm) { const a = toMs(fm[1], fm[2]); const nx = groups.slice(i + 1).find((x) => /^FM/.test(x[0])); const nm = nx && /^FM(\d{2})(\d{2})/.exec(nx[0]); on = t >= a && (!nm || t < toMs(nm[1], nm[2])); }
    const txt = esc(g.join(' '));
    return on && i > 0 ? `<mark>${txt}</mark>` : i === 0 && on ? `<mark>${txt}</mark>` : txt;
  }).join(' ');
}
function adPopup(ad, role, w, extra = {}) {
  const a = data.ap[ad];
  const { st, live, metar, tafW, taf, plan } = wxFor(ad, w, extra);
  return `<div class="adpop"><b>${esc(ad)}</b> ${esc(a?.[2] || '')} <small>${esc(role)}</small>
    ${metar ? `<div class="mono"><b>METAR</b> ${esc(metar)}${live?.metar ? ' <small>(en ligne)</small>' : ''}</div>` : ''}
    ${(() => { const full = live?.taf || brief.wxAll?.[ad]?.taf || taf; if (full && extra.pass) return `<div class="mono"><b>TAF</b> ${tafMark(full, extra.pass)}${live?.taf ? ' <small>(en ligne)</small>' : ''}</div>`; return tafW ? `<div class="mono"><b>TAF utile</b> ${esc(tafW)}</div>` : taf ? `<div class="mono"><b>TAF</b> ${esc(taf)}</div>` : ''; })()}
    <div><b>Piste</b> : ${plan?.rwy ? `<b class="qfu">${esc(plan.rwy)}</b> <small>(${plan.src === 'ATIS' ? 'ATIS' : plan.src === 'OFP' ? 'OFP' : plan.src === 'notam' ? 'RWY ' + esc(plan.ofpClosed) + ' fermée NOTAM' : plan.src === 'orly' ? 'configuration Orly' : plan.src === 'vent' ? 'vent ' + esc(plan.windTxt) : 'vent faible'})</small>${rlenOf(ad, plan) ? ` · <b>${rlenOf(ad, plan).toLocaleString('fr-FR')} m</b>` : ''}` : ''}${plan?.wind ? ` · ${esc(plan.wind)} possible` : ''}</div>
    ${plan?.apch ? `<div><b>Approche</b> : ${esc(plan.apch)}</div><div><small>${plan.minima.map(esc).join('<br>')}</small></div>` : ''}
    ${a ? `<div><small>Altitude ${a[4]} ft · pistes ${a[5].filter((r, i) => i % 2 === 0).map((r) => esc(r[0])).join(', ')}</small></div>` : ''}
    ${st?.cpdlc ? `<div><small>CPDLC ${esc(st.cpdlc)} · NADP ${esc(st.nadp || '—')}</small></div>` : ''}
    ${docsByAd[ad]?.length ? `<div>${docsByAd[ad].map((x) => (x.gid ? `<button class="link" data-gopen="${esc(x.gid)}">☁ ${esc(x.type)}</button>` : `<button class="link" data-open="${esc(x.id)}">📄 ${esc(x.type)}</button>`)).join(' ')}</div>` : ''}</div>`;
}
// Terrain : code OACI au-dessus du point, approche + piste en service en dessous (« ILS 16L »).
// « ILS ou RNP · … » -> « ILS » ; une approche RNP seule -> « RNP ».
const apchShort = (a) => (!a ? '' : /^ILS/.test(a) ? 'ILS' : /^RNP/.test(a) ? 'RNP' : /^(VOR|NDB|LOC)/.exec(a)?.[1] || '');
function adMarker(P, ad, role, html, color, w = null, extra = {}, layer = P.layers.ads, size = 12) {
  const a = data.ap[ad];
  if (!a) return;
  const plan = wxFor(ad, w, extra).plan;
  const rwy = plan?.rwy ? `${apchShort(plan.apch)} ${plan.rwy}`.trim() : '';
  const len = plan?.rwy ? rlenOf(ad, plan) : null;
  L.marker([a[0], a[1]], { icon: L.divIcon({ className: 'adl', iconSize: [90, 58], iconAnchor: [45, 22],
    html: `<b>${esc(ad)}</b><span class="dot" style="background:${color};width:${size}px;height:${size}px"></span><small>${rwy ? esc(rwy) : '&nbsp;'}</small>${len ? `<em>${len.toLocaleString('fr-FR')} m</em>` : ''}` }) })
    .bindPopup(html, { maxWidth: 320 }).addTo(layer);
}
// Logons CPDLC par FIR : table saisie dans Réglages (d'après le manuel de route), une ligne « FIR LOGON ».
export function cpdlcTable() {
  const out = {};
  for (const line of (localStorage.getItem('cpdlcLogons') || '').split(/\n/)) {
    const m = /^\s*([A-Z]{4})\s*[=:; ,]\s*([A-Z0-9]{4})\b/.exec(line.toUpperCase());
    if (m) out[m[1]] = m[2];
  }
  return out;
}

// Distance (NM) d'un point à la route échantillonnée.
function distRoute(lat, lon, samples) {
  const p = L.latLng(lat, lon);
  let d = Infinity;
  for (const s of samples) d = Math.min(d, p.distanceTo(s));
  return d / 1852;
}

// --------------------------------------------------------------- FIR traversées
function inPoly(lat, lon, rings) {
  let inside = false;
  for (const ring of rings) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function firAt(lat, lon) {
  for (const f of data.fir.features) {
    const g = f.geometry, polys = g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates];
    if (polys.some((p) => inPoly(lat, lon, p))) return f.properties;
  }
  return null;
}
function firEntries(leg, times) {
  const total = times[times.length - 1];
  const out = [];
  let cur = null;
  for (let m = 0; m <= total; m += 0.5) {
    const [lat, lon] = posAt(leg, times, m);
    const f = firAt(lat, lon);
    const id = f?.id || null;
    if (id !== cur) { out.push({ id, name: f?.name || '', min: m, lat, lon }); cur = id; }
  }
  return out;
}

const planeSvg = (rot, color) => `<svg viewBox="-20 -20 40 40" width="40" height="40" style="transform:rotate(${(+rot).toFixed(1)}deg)"><g fill="none" stroke-linecap="round">
    <g stroke="#000" stroke-width="5"><path d="M0 -15 V14 M-14 -2 H14 M-6 12 H6"/></g>
    <g stroke="${color}" stroke-width="2.4"><path d="M0 -15 V14 M-14 -2 H14 M-6 12 H6"/></g></g></svg>`;

// --------------------------------------------------------------- rendu (une carte par leg : aller, retour)
function drawStatic(P) {
  const { leg, times, layers, map } = P;
  for (const k of ['auth', 'route', 'ads', 'firIn']) layers[k].clearLayers();
  const t0 = P.takeoff;
  const ll = leg.navPts.map((p) => [p.lat, p.lon]);
  L.polyline(ll, { color: '#ffffff', weight: 3, dashArray: leg.direct ? '2 8' : '6 5' }).addTo(layers.route);
  leg.navPts.forEach((p, i) => {
    if (/^[A-Z]{4}$/.test(p.id) && (i === 0 || i === ll.length - 1)) return;
    L.circleMarker([p.lat, p.lon], { radius: 3, color: '#fff', weight: 1, fillColor: '#fff', fillOpacity: 1 })
      .bindTooltip(`${p.id} · ≈ ${Z(t0 + times[i] * MIN)}`, { permanent: map.getZoom() >= 6, direction: 'right', className: 'wp-tip' }).addTo(layers.route);
  });

  // Terrains autorisés A320 (Management Outstations) : météo jusqu'à 200 NM de la route.
  const total = times[times.length - 1];
  const samples = [];
  for (let m = 0; m <= total; m += 2) samples.push(L.latLng(...posAt(leg, times, m)));
  const main = new Set([leg.dep, leg.dest, leg.altn, leg.era, ...(brief.enroute?.[leg.flight]?.rows || []).map((r) => r.ad)]);
  P.near = [];
  for (const o of brief.authorized || []) {
    const a = data.ap[o.icao];
    if (!a || main.has(o.icao)) continue;
    const d = distRoute(a[0], a[1], samples);
    const here = L.latLng(a[0], a[1]); let bi = 0, bd = Infinity; samples.forEach((q, k) => { const x = here.distanceTo(q); if (x < bd) { bd = x; bi = k; } });
    const pass = t0 + bi * 2 * MIN;
    const near = d <= NM100;
    if (near) P.near.push(o.icao);
    const popup = near ? adPopup(o.icao, `${o.dest} · ${Math.round(d)} NM de la route · passage ≈ ${Z(pass)}`, null, { pass })
      : `<div class="adpop"><b>${esc(o.icao)}</b> ${esc(o.city || a[2])} <small>${esc(o.dest)}</small><div><small>${Math.round(d)} NM de la route : météo non chargée (plus de 200 NM)</small></div>${docsByAd[o.icao]?.length ? `<div>${docsByAd[o.icao].map((x) => (x.gid ? `<button class="link" data-gopen="${esc(x.gid)}">☁ ${esc(x.type)}</button>` : `<button class="link" data-open="${esc(x.id)}">📄 ${esc(x.type)}</button>`)).join(' ')}</div>` : ''}</div>`;
    if (near) adMarker(P, o.icao, 'A320', popup, '#9be7a1', null, {}, layers.auth, 8);
    else L.circleMarker([a[0], a[1]], { radius: 3, color: '#cfd8dc', weight: 1, fillColor: '#90a4ae', fillOpacity: 0.7 })
      .bindPopup(popup, { maxWidth: 320 }).bindTooltip(o.icao, { direction: 'right', className: 'ad-tip' }).addTo(layers.auth);
  }

  // Terrains du dossier
  const W = brief.wxByLeg?.[leg.flight] || {};
  adMarker(P, leg.dep, 'départ', adPopup(leg.dep, 'départ', W.dep, { pass: t0 }), '#1fa84f', W.dep);
  adMarker(P, leg.dest, 'arrivée', adPopup(leg.dest, 'arrivée', W.dest, { pass: t0 + total * MIN }), '#1fa84f', W.dest);
  if (W.altn) adMarker(P, W.altn.ad, 'ALTN', adPopup(W.altn.ad, 'ALTN', W.altn), '#f29900', W.altn);
  if (W.era) adMarker(P, W.era.ad, 'ERA', adPopup(W.era.ad, 'ERA', W.era), '#f29900', W.era);
  for (const r of brief.enroute?.[leg.flight]?.rows || []) if (!r.role) adMarker(P, r.ad, 'en route', adPopup(r.ad, `en route · ≈ ${Z(r.pass)}`, null, r), '#28a8ff', null, r, P.layers.ads, 10);

  // Entrées de FIR
  const logons = cpdlcTable();
  P.entries = firEntries(leg, times);
  P.logons = logons;
  const noCpdlc = legs().some((l) => l.reg === leg.reg && (l.mel || []).some(isAtsu));
  // Une bulle par FIR traversée, première connexion (FIR de départ) comprise : juste le code CPDLC.
  // Code = logon saisi dans Réglages s'il existe, sinon l'indicatif OACI de la FIR (ex. LFFF Paris).
  P.entries.forEach((e) => {
    if (!e.id) return;
    // ATSU en MEL : pas de CPDLC, tout se fait en voix.
    const code = noCpdlc ? 'VOIX' : logons[e.id] || String(e.id).split(/[-_]/)[0];
    L.marker([e.lat, e.lon], { icon: L.divIcon({ className: 'fir-bubble', html: `<span><b>${esc(code)}</b></span>`, iconSize: null }) })
      .bindPopup(`<b>${noCpdlc ? 'Pas de CPDLC (MEL ATSU)' : `CPDLC ${esc(code)}`}</b><br>${esc(e.name)}<br>${e.min ? 'Entrée ≈ ' : 'Au décollage ≈ '}${Z(t0 + e.min * MIN)}`).addTo(layers.firIn);
  });
}

function drawDynamic(P) {
  const { leg, times, layers } = P;
  const total = times[times.length - 1];
  const t0 = P.takeoff;
  layers.plane.clearLayers();
  const now = t0 + P.offset * MIN;
  const [plat, plon] = posAt(leg, times, P.offset);
  // Symbole avion jaune façon ND Airbus, orienté selon la route (cap écran entre la position et 1 min plus loin).
  const total0 = times[times.length - 1];
  const m0 = Math.min(P.offset, Math.max(0, total0 - 1));
  const pa = P.map.latLngToLayerPoint(posAt(leg, times, m0)), pb = P.map.latLngToLayerPoint(posAt(leg, times, m0 + 1));
  const rot = Math.atan2(pb.x - pa.x, -(pb.y - pa.y)) * 180 / Math.PI;
  const svg = planeSvg(rot, '#ffd400');
  L.marker([plat, plon], { zIndexOffset: 2000, interactive: false, icon: L.divIcon({ className: 'plane', html: svg, iconSize: [40, 40], iconAnchor: [20, 20] }) }).addTo(layers.plane);
  nightOverlay(P, now);

  syncCtl(P);
}

// ── Soleil vu de l'avion ───────────────────────────────────────────────────────
// Position + niveau à chaque minute (au sol avant le décollage et après l'atterrissage).
// Horizon abaissé par l'altitude (dip ≈ 1,76′ × √h m). Lever / coucher = bord supérieur à l'horizon apparent (−0,833°).
// Premières lueurs / jour / nuit noire : règle pilote ± 30 min au-delà de 30° de latitude, ± 15 min en dessous.
const H0 = -0.833;
function sunModel(P, t0) {
  const { leg, times } = P;
  const total = times[times.length - 1];
  const sunAt = (m) => {
    const mm = Math.max(0, Math.min(total, m));
    const [la, lo] = posAt(leg, times, mm);
    const fl = m <= 0 || m >= total ? 0 : flAt(leg, times, m);
    return { la, lo, fl, e: altitude(la, lo, t0 + m * MIN) + 1.76 / 60 * Math.sqrt(fl * 30.48) };
  };
  return { total, sunAt };
}
function sunEvents(P, t0, from, to, step = 1) {
  const { sunAt } = sunModel(P, t0);
  const rises = [], sets = [];
  let pv = sunAt(from);
  for (let m = from + step; m <= to; m += step) {
    const cur = sunAt(m);
    if (pv.e < H0 && cur.e >= H0) rises.push({ m, ...cur });
    if (pv.e >= H0 && cur.e < H0) sets.push({ m, ...cur });
    pv = cur;
  }
  return { rises, sets };
}
// Plage d'heures de décollage (±6 h autour de l'ETOT) pour laquelle l'événement a lieu en vol.
function inFlightWindow(P, kind) {
  const base = P.leg.etot ?? P.leg.std, total = P.times[P.times.length - 1];
  const ok = [];
  for (let d = -360; d <= 360; d += 5) {
    const ev = sunEvents(P, base + d * MIN, 0, total, 2)[kind];
    if (ev.length) ok.push(base + d * MIN);
  }
  return ok.length ? [ok[0], ok[ok.length - 1]] : null;
}
function drawSun(P) {
  const { leg, times } = P;
  const total = times[times.length - 1];
  const t0 = P.takeoff;
  const { rises, sets } = sunEvents(P, t0, -480, total + 480);
  const near = (a) => a.sort((x, y) => Math.max(0, -x.m, x.m - total) - Math.max(0, -y.m, y.m - total))[0];
  const r = near(rises), st = near(sets);
  const tw = (ev) => (Math.abs(ev.la) >= 30 ? 30 : 15);
  const where = (m) => {
    if (m <= 0) return `au sol ${esc(leg.dep)}`;
    if (m >= total) return `au sol ${esc(leg.dest)}`;
    const [la, lo] = posAt(leg, times, m);
    const here = L.latLng(la, lo);
    let best = null;
    leg.navPts.forEach((p, i) => { if (!/^[A-Z0-9]{2,5}$/.test(p.id || '')) return; const d = here.distanceTo(L.latLng(p.lat, p.lon)) / 1852; if (!best || d < best.d) best = { p, i, d, t: times[i] }; });
    const fl = flAt(leg, times, m), fa = flAt(leg, times, m - 2), fb = flAt(leg, times, m + 2);
    const ph = fb > fa + 5 ? 'en montée' : fb < fa - 5 ? 'en descente' : 'en croisière';
    const pos = best ? (best.d < 3 ? `verticale ${best.p.id}` : `${Math.round(best.d)} NM ${m < best.t ? 'avant' : 'après'} ${best.p.id}`) : '';
    return `<b>FL${String(fl).padStart(3, '0')}</b> ${ph}${pos ? ` · <b>${pos}</b>` : ''}`;
  };
  const line = (k, m) => `<div class="sun-ev"><span class="sun-k">${k}</span><span class="sun-t">${Z(t0 + m * MIN)}</span><span class="sun-w">${where(m)}</span></div>`;
  const win = (kind, lab) => {
    const ev = kind === 'rises' ? r : st;
    if (ev && ev.m > 0 && ev.m < total) return '';
    const w = inFlightWindow(P, kind);
    return w && w[1] - w[0] >= 15 * MIN ? `<div class="sun-hint">${lab} en vol pour un décollage entre <b>${Z(w[0])}</b> et <b>${Z(w[1])}</b></div>` : '';
  };
  // Quatre heures, rien d'autre : aube (premières lueurs), lever (disque visible), coucher (disque disparaît), nuit noire.
  const hz = (m) => (m == null ? '--:--' : Z(t0 + m * MIN).replace(/Z$/, ''));
  P.el.querySelector('.if-sun-res').innerHTML = `<span>${hz(r ? r.m - tw(r) : null)}<i>↗</i>${hz(r ? r.m : null)}</span><span class="sun-ic">☀︎</span><span>${hz(st ? st.m : null)}<i>↘</i>${hz(st ? st.m + tw(st) : null)} Z</span>`;
  // Dépliée : où et à quel niveau a lieu chaque événement (ou au sol), et la plage de décollage qui le met en vol.
  const evs = [r && ['Aube', r.m - tw(r)], r && ['Lever', r.m], st && ['Coucher', st.m], st && ['Nuit noire', st.m + tw(st)]].filter(Boolean);
  P.el.querySelector('.sun-list').innerHTML = evs.map(([k, m]) => line(k, m)).join('') + win('rises', 'Lever') + win('sets', 'Coucher');
  // Points de lever / coucher sur la carte (seulement s'ils ont lieu en vol).
  const lay = P.layers.sun || (P.layers.sun = L.layerGroup().addTo(P.map));
  lay.clearLayers();
  [[r, '☀︎', 'Lever'], [st, '☾', 'Coucher']].forEach(([ev, ic, lab]) => {
    if (!ev || ev.m <= 0 || ev.m >= total) return;
    const [la, lo] = posAt(leg, times, ev.m);
    L.marker([la, lo], { zIndexOffset: 1500, icon: L.divIcon({ className: 'sun-mk', html: `<span>${ic}</span><b>${lab} ${Z(t0 + ev.m * MIN)} · FL${String(flAt(leg, times, ev.m)).padStart(3, '0')}</b>`, iconSize: null, iconAnchor: [12, 12] }) }).addTo(lay);
  });
  const base = leg.etot ?? leg.std;
  const sl = P.el.querySelector('.sun-to');
  if (document.activeElement !== sl) sl.value = Math.round((t0 - base) / MIN);
  P.el.querySelector('.sun-to-v').textContent = `${Z(t0)}${t0 === base ? ' (ETOT)' : ''}`;
}

function buildPanel(leg, i, n) {
  const el = document.createElement('div');
  el.className = 'if-panel';
  el.innerHTML = `<div class="legh">${n > 1 ? (i === 0 ? 'ALLER' : i === n - 1 ? 'RETOUR' : 'LEG ' + (i + 1)) + ' · ' : ''}${esc(leg.flight)} · ${esc(leg.dep)} → ${esc(leg.dest)}</div>
    <details class="if-sun2"><summary class="if-sun-res"></summary>
      <div class="sun-list"></div><div class="sun-body"><label>Décollage <b class="sun-to-v"></b></label><input class="sun-to" type="range" min="-360" max="360" step="5" value="0"></div></details>
    <div class="if-views"><button data-view="map" class="active">Carte</button>${CHARTS.map(([k, t]) => `<button data-view="${k}">${k === 'euroc' ? 'EUROC' : k === 'vprof' ? 'Coupe verticale' : t}</button>`).join('')}</div>
    <div class="if-view" data-v="map"><div class="if-bar"><label>Décollage (Z) <input class="if-to" type="time"></label>
      <button class="small if-live" title="Position estimée à l'heure actuelle (décollage + temps du log de nav)">⏱ Maintenant</button>
      <button class="small if-gps" title="Position réelle par le GPS de l'iPad">📡 GPS</button></div>
    <div class="if-bar"><input class="if-slider" type="range" min="0" step="1" value="0"><span class="if-now"></span></div>
    <div class="if-map"></div></div>
    ${CHARTS.map(([k]) => `<div class="if-view" data-v="${k}" hidden><div class="if-chart if-sigwx" data-kind="${k}"></div></div>`).join('')}
`;
  document.getElementById('ifPanels').appendChild(el);
  el.hidden = i !== legSel(n);
  const { map, layers } = initMap(el.querySelector('.if-map'));
  // Une seule carte à la fois : boutons Carte / SIGWX / EUROC / Coupe verticale (plus besoin de descendre la page).
  el.querySelector('.if-views').addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]'); if (!b) return;
    const v = b.dataset.view; localStorage.setItem('ifView', v);
    panels.forEach((Q) => showView(Q, v));
  });
  const P = { el, map, layers, leg, times: routeTimes(leg), takeoff: leg.etot ?? leg.std, offset: 0 };
  // Une case « Décollage » et une réglette sur chaque carte, toutes synchronisées.
  el.addEventListener('change', (e) => {
    if (!e.target.classList.contains('if-to') || !e.target.value) return;
    const [h, m] = e.target.value.split(':').map(Number);
    const d = new Date(leg.etot ?? leg.std); d.setUTCHours(h, m, 0, 0); P.takeoff = d.getTime(); drawStatic(P); drawDynamic(P); drawCharts(P); drawSun(P);
  });
  let raf = 0;
  el.addEventListener('input', (e) => {
    if (e.target.classList.contains('sun-to')) {
      P.takeoff = (leg.etot ?? leg.std) + +e.target.value * MIN;
      cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { drawStatic(P); drawDynamic(P); drawCharts(P); drawSun(P); });
      return;
    }
    if (!e.target.classList.contains('if-slider')) return;
    P.live = false; el.querySelector('.if-live').classList.remove('on'); P.offset = +e.target.value;
    cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { drawDynamic(P); drawCharts(P); });
  });
  // Position estimée « maintenant » : décollage + temps écoulé, suivie chaque minute.
  el.querySelector('.if-live').addEventListener('click', (e) => {
    P.live = !P.live; e.currentTarget.classList.toggle('on', P.live);
    if (P.live) followLive(P);
  });
  el.querySelector('.if-gps').addEventListener('click', (e) => toggleGps(e.currentTarget));
  const swBox = el.querySelector('.if-chart[data-kind="sigwx"]');
  swBox.addEventListener('click', (e) => { const b = e.target.closest('[data-sw]'); if (b) { P.swKind = b.dataset.sw; if (P.ch?.sigwx) P.ch.sigwx.cal = null; drawChart(P, 'sigwx'); } });
  swBox.addEventListener('change', async (e) => {
    if (!e.target.classList.contains('sw-file') || !e.target.files[0]) return;
    const img = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(e.target.files[0]); });
    (brief.sigwx ||= {})[leg.flight] = [...(brief.sigwx[leg.flight] || []), { level: 'CAPTURE', center: '', valid: new Date().toISOString().slice(8, 13).replace('T', ''), img }];
    await saveBrief?.(brief);
    P.swKind = 'CAPTURE '; swBox.dataset.shown = ''; drawChart(P, 'sigwx');
  });
  map.on('zoomend', () => { drawStatic(P); drawDynamic(P); });
  drawStatic(P); drawDynamic(P); drawCharts(P); drawSun(P);
  showView(P, localStorage.getItem('ifView') || 'map');
  setTimeout(() => { map.invalidateSize(); map.fitBounds(L.latLngBounds(leg.navPts.map((p) => [p.lat, p.lon])).pad(0.25)); }, 50);
  return P;
}

function showView(P, v) {
  if (!P.el.querySelector(`[data-v="${v}"]`)) v = 'map';
  P.el.querySelectorAll('.if-views [data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  P.el.querySelectorAll('.if-view').forEach((x) => { x.hidden = x.dataset.v !== v; });
  if (v === 'map') setTimeout(() => P.map.invalidateSize(), 30);
  else drawChart(P, v);
}
// Aller / retour : un seul tronçon affiché, choisi par les boutons du haut.
const legSel = (n) => Math.min(n - 1, Math.max(0, +(sessionStorage.getItem('ifLeg') || 0)));
function legTabs(L0) {
  const box = document.getElementById('ifLegs');
  if (!box) return;
  box.hidden = L0.length < 2;
  const sel = legSel(L0.length);
  box.innerHTML = L0.map((l, i) => `<button data-leg="${i}" class="${i === sel ? 'active' : ''}">${i === 0 ? 'Aller' : i === L0.length - 1 ? 'Retour' : 'Leg ' + (i + 1)} <b>${esc(l.dep)} → ${esc(l.dest)}</b></button>`).join('');
  box.onclick = (e) => {
    const b = e.target.closest('[data-leg]'); if (!b) return;
    sessionStorage.setItem('ifLeg', b.dataset.leg);
    box.querySelectorAll('[data-leg]').forEach((x) => x.classList.toggle('active', x === b));
    panels.forEach((P, i) => { P.el.hidden = i !== +b.dataset.leg; if (!P.el.hidden) showView(P, localStorage.getItem('ifView') || 'map'); });
    scrollTo(0, 0);
  };
}

function followLive(P) {
  if (!P.live) return;
  const total = P.times[P.times.length - 1];
  P.offset = Math.max(0, Math.min(total, (Date.now() - P.takeoff) / MIN));
  drawDynamic(P); drawCharts(P);
  clearTimeout(P.liveT); P.liveT = setTimeout(() => followLive(P), 60e3);
}

// GPS de l'appareil : symbole cyan à la position réelle, sur toutes les cartes.
let gpsWatch = null, gpsFix = null;
function toggleGps(btn) {
  const btns = document.querySelectorAll('.if-gps');
  if (gpsWatch != null) {
    navigator.geolocation.clearWatch(gpsWatch); gpsWatch = null; gpsFix = null;
    btns.forEach((b) => { b.classList.remove('on'); b.textContent = '📡 GPS'; });
    panels.forEach((P) => { drawGps(P); drawCharts(P); });
    return;
  }
  if (!navigator.geolocation) { btn.textContent = '📡 GPS indisponible'; return; }
  btns.forEach((b) => { b.classList.add('on'); b.textContent = '📡 GPS…'; });
  let prev = null;
  gpsWatch = navigator.geolocation.watchPosition((p) => {
    const c = p.coords;
    let hdg = c.heading;
    if ((hdg == null || isNaN(hdg)) && prev) hdg = bearing(prev.latitude, prev.longitude, c.latitude, c.longitude);
    if (!prev || L.latLng(prev.latitude, prev.longitude).distanceTo(L.latLng(c.latitude, c.longitude)) > 200) prev = c;
    gpsFix = { lat: c.latitude, lon: c.longitude, hdg, gs: c.speed != null ? Math.round(c.speed * 1.94384) : null, alt: c.altitude != null ? Math.round(c.altitude * 3.28084) : null, acc: Math.round(c.accuracy || 0), at: p.timestamp };
    btns.forEach((b) => { b.textContent = `📡 GPS ${gpsFix.gs != null ? gpsFix.gs + ' kt' : ''}`.trim(); });
    panels.forEach((P) => { drawGps(P); drawCharts(P); });
  }, (err) => {
    btns.forEach((b) => { b.textContent = `📡 GPS : ${err.code === 1 ? 'autorisation refusée' : 'pas de signal'}`; });
  }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 60000 });
}
function bearing(la1, lo1, la2, lo2) {
  const r = Math.PI / 180, y = Math.sin((lo2 - lo1) * r) * Math.cos(la2 * r);
  const x = Math.cos(la1 * r) * Math.sin(la2 * r) - Math.sin(la1 * r) * Math.cos(la2 * r) * Math.cos((lo2 - lo1) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}
function drawGps(P) {
  P.layers.gps ||= L.layerGroup().addTo(P.map);
  P.layers.gps.clearLayers();
  // Soit l'un, soit l'autre : avec le GPS, la croix jaune (position estimée) disparaît.
  if (gpsFix) P.layers.plane.remove(); else P.layers.plane.addTo(P.map);
  if (!gpsFix) return;
  const svg = planeSvg(gpsFix.hdg ?? 0, '#00e5ff');
  L.marker([gpsFix.lat, gpsFix.lon], { zIndexOffset: 2500, icon: L.divIcon({ className: 'plane', html: svg, iconSize: [40, 40], iconAnchor: [20, 20] }) })
    .bindTooltip(`GPS ${Z(gpsFix.at)}${gpsFix.gs != null ? ' · GS ' + gpsFix.gs + ' kt' : ''}${gpsFix.alt != null ? ' · ' + gpsFix.alt + ' ft' : ''} · ±${gpsFix.acc} m`, { direction: 'top', className: 'wp-tip' }).addTo(P.layers.gps);
}

// Cartes du dossier sous la carte de route : SIGWX Lido (Londres / Washington), EUROC Météo-France, profil vertical Lido.
// Calage automatique : les SIGWX Lido EUR et l'EUROC ont un cadre fixe, modélisé par une conique conforme ajustée
// sur une vingtaine d'aéroports (écart ~2 à 3 px). « Recaler à la main » (3 touches) reste possible pour une carte
// au cadre différent ou une capture importée.
const SW_LABEL = { 'MED LON': 'Londres FL100-450', 'HIG LON': 'Londres FL250-600', 'MED WAS': 'Washington FL100-450', 'CAPTURE ': 'Captures' };
const AUTO_CAL = {
  lido: { n: 0.78, lon0: 12, s: [2.227552, 0.072493, 0.497485, -0.695636] },
  euroc: { n: 1, lon0: -14, s: [2.106878, 0.525698, 0.215224, -0.44353] },
};
// Profil vertical Lido (image 1406 × 1110) : départ et arrivée aux bords du graphe, échelle des FL linéaire
// mais dépendante du niveau maxi du vol : on la mesure sur l'image (graduations de l'axe des FL, 20 FL d'écart en bas).
const VPROF = { x0: 110 / 1406, x1: 1282 / 1406, y0: 985.4 / 1110, k: 1.8707 / 1110 };
const vprofAxes = new Map();
function vprofAxis(img) {
  const W = img.naturalWidth, H = img.naturalHeight, id = img.src.length + 'x' + W;
  if (vprofAxes.has(id)) return vprofAxes.get(id);
  let res = { y0: VPROF.y0 * H, k: VPROF.k * H };
  try {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, W, H).data;
    const dark = (x, y, t = 110) => { const i = (y * W + x) * 4; return 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2] < t; };
    const ya = Math.round(H * 0.135), yb = Math.round(H * 0.89);
    let ax = 0, best = 0;
    for (let x = Math.round(W * 0.035); x < Math.round(W * 0.08); x++) { let n = 0; for (let y = ya; y < yb; y++) if (dark(x, y, 100)) n++; if (n > best) { best = n; ax = x; } }
    const ticks = [];
    for (let y = Math.round(H * 0.09); y < Math.round(H * 0.9); y++) {
      let n = 0; for (let x = ax - 8; x < ax - 1; x++) if (dark(x, y)) n++;
      if (n >= 5) { if (ticks.length && y - ticks[ticks.length - 1].at(-1) <= 2) ticks[ticks.length - 1].push(y); else ticks.push([y]); }
    }
    const ys = ticks.map((t) => t.reduce((a, b) => a + b, 0) / t.length).sort((a, b) => b - a);
    const gaps = ys.slice(0, 9).map((y, i, a) => (i ? a[i - 1] - y : null)).filter(Boolean).sort((a, b) => a - b);
    if (best > H * 0.5 && gaps.length >= 4) {
      const k = gaps[Math.floor(gaps.length / 2)] / 20;
      if (k > H * 0.0008 && k < H * 0.004) res = { y0: ys[0] + 20 * k, k };
    }
  } catch { /* image non lisible : échelle par défaut */ }
  vprofAxes.set(id, res);
  return res;
}
const CHARTS = [['sigwx', 'SIGWX'], ['euroc', 'EUROC Météo-France'], ['vprof', 'Profil vertical']];
const mercX = (lon) => lon * Math.PI / 180, mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360));
// Un calage par vol et par type de carte (les cartes Lido d'un même type ont le même cadrage) ; une capture a le sien.
const calKey = (P, c) => (c.level === 'CAPTURE' ? `${P.leg.flight}|CAPTURE|${c.img.length}` : `${P.leg.flight}|${c.level} ${c.center}`);
const cals = () => { try { return JSON.parse(localStorage.getItem('swCal') || '{}'); } catch { return {}; } };
function solve3(A, v) { // Cramer, 3x3
  const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const D = det(A); if (Math.abs(D) < 1e-12) return null;
  return [0, 1, 2].map((k) => det(A.map((row, i) => row.map((x, j) => (j === k ? v[i] : x)))) / D);
}
function calPoints(P) {
  const pts = P.leg.navPts;
  const mid = pts.slice(1, -1).filter((p) => /^[A-Z]{3,5}$/.test(p.id));
  const far = (a, b) => Math.abs(mercX(a.lon) - mercX(b.lon)) + Math.abs(mercY(a.lat) - mercY(b.lat));
  // 3e point : le point nommé le plus éloigné de la droite départ-arrivée.
  const A = pts[0], B = pts[pts.length - 1];
  const dist = (p) => Math.abs((mercX(B.lon) - mercX(A.lon)) * (mercY(A.lat) - mercY(p.lat)) - (mercX(A.lon) - mercX(p.lon)) * (mercY(B.lat) - mercY(A.lat)));
  const third = mid.sort((a, b) => dist(b) - dist(a))[0];
  return [A, B, third].filter(Boolean).filter((p, i, arr) => i === 0 || far(p, arr[0]) > 1e-4);
}

const ctrlHtml = () => `<div class="if-bar if-ctl"><label>Décollage (Z) <input class="if-to" type="time"></label><input class="if-slider" type="range" min="0" step="1" value="0"><span class="if-now"></span></div>`;
function syncCtl(P) {
  const total = Math.ceil(P.times[P.times.length - 1]);
  const hm = new Date(P.takeoff).toISOString().slice(11, 16);
  P.el.querySelectorAll('.if-to').forEach((x) => { if (document.activeElement !== x) x.value = hm; });
  P.el.querySelectorAll('.if-slider').forEach((x) => { x.max = total; if (document.activeElement !== x) x.value = P.offset; });
  let txt = `${Z(P.takeoff + P.offset * MIN)} · ${Math.round(P.offset)} min après le décollage`;
  if (P.live && Date.now() < P.takeoff) txt += ' · pas encore décollé';
  else if (P.live && Date.now() > P.takeoff + total * MIN) txt += ' · arrivé';
  P.el.querySelectorAll('.if-now').forEach((x) => { x.textContent = txt; });
}
function chartList(P, kind) {
  const own = (brief.sigwx?.[P.leg.flight] || []).filter((x) => (x.kind || 'sigwx') === kind);
  if (own.length || kind !== 'euroc') return own;
  // L'EUROC n'est souvent que dans un des dossiers du jour : elle sert aux deux tronçons.
  return Object.values(brief.sigwx || {}).flat().filter((x) => x.kind === 'euroc');
}
function pxFn(P, kind, pick, W) {
  const man = cals()[calKey(P, pick)];
  if (man) return (lat, lon) => { const X = mercX(lon), Y = mercY(lat); return [man.ax[0] * X + man.ax[1] * Y + man.ax[2], man.ay[0] * X + man.ay[1] * Y + man.ay[2]]; };
  const c = kind === 'euroc' ? AUTO_CAL.euroc : pick.center ? AUTO_CAL.lido : null;
  if (!c) return null;
  return (lat, lon) => {
    const r = Math.tan(Math.PI / 4 - lat * Math.PI / 360) ** c.n, th = c.n * (lon - c.lon0) * Math.PI / 180;
    const X = r * Math.sin(th), Y = -r * Math.cos(th);
    return [W * (c.s[0] * X + c.s[1] * Y + c.s[2]), W * (c.s[1] * X - c.s[0] * Y + c.s[3])];
  };
}
// Niveau estimé (FL) à m minutes du décollage : montée jusqu'au T-O-C, paliers (T-O-S), descente après le T-O-D.
function flAt(leg, times, m) {
  const total = times[times.length - 1];
  const k = [[0, 0]];
  let cur = null;
  for (const lv of leg.levels || []) {
    if (lv.id === 'T-O-D') { if (cur != null) k.push([lv.t, cur]); continue; }
    if (cur == null) k.push([lv.t, lv.fl]); else { k.push([Math.max(lv.prevT, k[k.length - 1][0]), cur]); k.push([lv.t, lv.fl]); }
    cur = lv.fl;
  }
  if (cur == null) { cur = +leg.fl || 350; k.push([Math.min(20, total / 3), cur]); }
  if (k.length && k[k.length - 1][1] !== 0 && !(leg.levels || []).some((l) => l.id === 'T-O-D')) k.push([Math.max(k[k.length - 1][0], total - 25), cur]);
  k.push([total, 0]);
  for (let i = 1; i < k.length; i++) if (m <= k[i][0]) { const f = (m - k[i - 1][0]) / ((k[i][0] - k[i - 1][0]) || 1); return Math.round(k[i - 1][1] + f * (k[i][1] - k[i - 1][1])); }
  return 0;
}
function distAt(P, m) {
  const pts = P.leg.navPts, t = P.times;
  P.cum ||= pts.reduce((a, p, i) => (a.push(i ? a[i - 1] + L.latLng(pts[i - 1].lat, pts[i - 1].lon).distanceTo(L.latLng(p.lat, p.lon)) / 1852 : 0), a), []);
  const D = P.cum;
  if (m <= 0) return [0, D[D.length - 1]];
  for (let i = 1; i < t.length; i++) if (t[i] >= m) return [D[i - 1] + (D[i] - D[i - 1]) * (m - t[i - 1]) / ((t[i] - t[i - 1]) || 1), D[D.length - 1]];
  return [D[D.length - 1], D[D.length - 1]];
}
// Distance (NM) le long de la route du point le plus proche de la position GPS.
function gpsAlong(P, lat, lon) {
  distAt(P, 0);
  const pts = P.leg.navPts, c = Math.cos(lat * Math.PI / 180);
  let best = 0, bd = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const ax = pts[i - 1].lon * c, ay = pts[i - 1].lat, bx = pts[i].lon * c, by = pts[i].lat, qx = lon * c, qy = lat;
    const L2 = (bx - ax) ** 2 + (by - ay) ** 2;
    const u = L2 ? Math.max(0, Math.min(1, ((qx - ax) * (bx - ax) + (qy - ay) * (by - ay)) / L2)) : 0;
    const dd = (ax + u * (bx - ax) - qx) ** 2 + (ay + u * (by - ay) - qy) ** 2;
    if (dd < bd) { bd = dd; best = P.cum[i - 1] + u * (P.cum[i] - P.cum[i - 1]); }
  }
  return best;
}
function flAtDist(P, d) {
  const D = P.cum, t = P.times;
  for (let i = 1; i < D.length; i++) if (D[i] >= d) return flAt(P.leg, t, t[i - 1] + (t[i] - t[i - 1]) * (d - D[i - 1]) / ((D[i] - D[i - 1]) || 1));
  return flAt(P.leg, t, t[t.length - 1]);
}
function drawCharts(P) { CHARTS.forEach(([k]) => drawChart(P, k)); }
function drawChart(P, kind) {
  const box = P.el.querySelector(`.if-chart[data-kind="${kind}"]`);
  const S = ((P.ch ||= {})[kind] ||= {});
  const list = chartList(P, kind);
  const t = P.takeoff + P.offset * MIN;
  const at = new Date(t);
  const mm = at.getUTCDate() * 1440 + at.getUTCHours() * 60 + at.getUTCMinutes();
  const nearest = (arr) => arr.map((x) => ({ ...x, d: /^\d{4}$/.test(x.valid) ? Math.abs(+x.valid.slice(0, 2) * 1440 + +x.valid.slice(2) * 60 - mm) : 0 })).sort((a, b) => a.d - b.d)[0];
  const title = CHARTS.find((c) => c[0] === kind)[1];
  let pick, chips = '';
  if (kind === 'sigwx') {
    const ORDER = ['MED LON', 'HIG LON', 'MED WAS'];
    const rk = (k) => (ORDER.includes(k) ? ORDER.indexOf(k) : 9);
    const kinds = [...new Set(list.map((x) => `${x.level} ${x.center}`))].sort((a, b) => rk(a) - rk(b) || a.localeCompare(b));
    if (!kinds.includes(P.swKind)) P.swKind = kinds[0];
    pick = nearest(list.filter((x) => `${x.level} ${x.center}` === P.swKind));
    chips = `<div class="chips">${kinds.map((k) => `<button data-sw="${k}" class="${k === P.swKind ? 'active' : ''}">${SW_LABEL[k] || k}</button>`).join('')}
      <label class="chipbtn">📷 Importer une carte<input type="file" accept="image/*" hidden class="sw-file"></label></div>`;
  } else pick = nearest(list);
  if (!pick) {
    const msg = kind === 'vprof' ? 'Pas de profil vertical dans ce dossier' : kind === 'euroc' ? 'Pas de carte EUROC dans les dossiers chargés' : 'Aucune carte SIGWX dans ce dossier';
    if (box.dataset.shown !== 'none|' + P.swKind) { box.dataset.shown = 'none|' + P.swKind; box.innerHTML = `<div class="legh">${title}</div>${chips}<p class="muted">${msg} (recharge le dossier pour extraire les cartes).</p>`; }
    return;
  }
  const key = calKey(P, pick);
  const man = !!cals()[key];
  const auto = kind !== 'sigwx' || !!pick.center;
  const shownKey = `${key}|${pick.valid}|${pick.img.length}|${man}`;
  if (box.dataset.shown !== shownKey || S.cal) {
    box.dataset.shown = shownKey;
    box.innerHTML = `<div class="legh">${title}</div>${chips}${ctrlHtml()}
      <div class="if-bar"><span class="sw-cap muted"></span>${kind !== 'vprof' ? `<button class="small ghost sw-calbtn">${man || auto ? 'Recaler à la main' : 'Caler'}</button>` : ''}${man && auto ? '<button class="small ghost sw-auto">Calage auto</button>' : ''}${pick.level === 'CAPTURE' ? '<button class="small ghost sw-del">Supprimer</button>' : ''}<span class="sw-zb"><button class="small ghost" data-z="in" title="Zoomer">＋</button><button class="small ghost" data-z="out" title="Dézoomer">－</button><button class="small ghost" data-z="fit" title="Carte entière">⟲</button></span></div>
      <div class="sw-vp"><div class="sw-wrap"><img class="sw-img" alt="${title}" src="${pick.img}"><svg class="sw-ov"></svg></div></div>`;
    syncCtl(P);
    S.z = zoomable(box.querySelector('.sw-vp'), box.querySelector('.sw-wrap'), () => !S.cal);
    box.querySelector('.sw-zb').onclick = (e) => { const z = e.target.closest('[data-z]')?.dataset.z; if (z) S.z[z](); };
    box.querySelector('.sw-img').onload = () => chartOverlay(P, kind, pick, key);
    const cb = box.querySelector('.sw-calbtn');
    if (cb) cb.onclick = () => { S.cal = { key, pts: calPoints(P), taps: [] }; chartOverlay(P, kind, pick, key); };
    const au = box.querySelector('.sw-auto');
    if (au) au.onclick = () => { const c = cals(); delete c[key]; localStorage.setItem('swCal', JSON.stringify(c)); box.dataset.shown = ''; drawChart(P, kind); };
    const del = box.querySelector('.sw-del');
    if (del) del.onclick = async () => { brief.sigwx[P.leg.flight] = (brief.sigwx[P.leg.flight] || []).filter((x) => x.img !== pick.img); await saveBrief?.(brief); box.dataset.shown = ''; drawChart(P, kind); };
    box.querySelector('.sw-wrap').onclick = (e) => {
      if (!S.cal) return;
      const im = box.querySelector('.sw-img'), rc = im.getBoundingClientRect();
      S.cal.taps.push([(e.clientX - rc.left) * im.naturalWidth / rc.width, (e.clientY - rc.top) * im.naturalHeight / rc.height]);
      if (S.cal.taps.length >= S.cal.pts.length) {
        const g = S.cal.pts.map((p) => [mercX(p.lon), mercY(p.lat), 1]);
        const ax = solve3(g, S.cal.taps.map((q) => q[0])), ay = solve3(g, S.cal.taps.map((q) => q[1]));
        if (ax && ay) { const c = cals(); c[key] = { ax, ay }; localStorage.setItem('swCal', JSON.stringify(c)); }
        S.cal = null; box.dataset.shown = ''; drawChart(P, kind); return;
      }
      chartOverlay(P, kind, pick, key);
    };
  }
  let cap;
  if (kind === 'vprof') { const [d, D] = distAt(P, P.offset); cap = `Position estimée : FL${String(flAt(P.leg, P.times, P.offset)).padStart(3, '0')} · ${Math.round(d)} / ${Math.round(D)} NM`; }
  else if (kind === 'euroc') cap = `EUROC Météo-France${pick.d != null && list.length > 1 ? ' la plus proche de ' + Z(t) : ''} · ${man ? 'calage manuel' : 'calage automatique'}`;
  else cap = `${/^\d{4}$/.test(pick.valid) ? `Valide ${pick.valid.slice(0, 2)}/${pick.valid.slice(2)}00Z, la plus proche de ${Z(t)}` : 'Capture importée'} · ${man ? 'calage manuel' : auto ? 'calage automatique' : 'non calée : touche « Caler » pour poser l\'avion'}`;
  box.querySelector('.sw-cap').textContent = cap;
  chartOverlay(P, kind, pick, key);
}
// Zoom de la carte SIGWX : pincer / glisser au doigt, molette, double-tap, boutons ＋ － ⟲.
function zoomable(vp, inner, dblOk) {
  let s = 1, tx = 0, ty = 0, st = null, moved = false;
  const pts = new Map();
  const loc = (e) => { const r = vp.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const apply = () => {
    const w = vp.clientWidth, h = vp.clientHeight;
    tx = Math.min(0, Math.max(w - w * s, tx)); ty = Math.min(0, Math.max(h - h * s, ty));
    inner.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
    vp.style.touchAction = s > 1.01 ? 'none' : 'pan-y';
    vp.classList.toggle('zoomed', s > 1.01);
  };
  const zoomAt = (ns, cx = vp.clientWidth / 2, cy = vp.clientHeight / 2) => { ns = Math.max(1, Math.min(8, ns)); tx = cx - (cx - tx) * ns / s; ty = cy - (cy - ty) * ns / s; s = ns; apply(); };
  const begin = () => {
    const p = [...pts.values()];
    if (p.length >= 2) { const m = [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2]; st = { d: Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) || 1, s, c: [(m[0] - tx) / s, (m[1] - ty) / s] }; }
    else if (p.length === 1) st = { x: p[0][0], y: p[0][1], tx, ty };
  };
  vp.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, loc(e)); if (pts.size === 1) moved = false; begin(); });
  vp.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, loc(e));
    const p = [...pts.values()];
    if (p.length >= 2 && st?.d) {
      const m = [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2];
      s = Math.max(1, Math.min(8, st.s * Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]) / st.d));
      tx = m[0] - st.c[0] * s; ty = m[1] - st.c[1] * s; moved = true; apply(); e.preventDefault();
    } else if (p.length === 1 && st && !st.d && s > 1.01) {
      const dx = p[0][0] - st.x, dy = p[0][1] - st.y;
      if (Math.abs(dx) + Math.abs(dy) > 6) moved = true;
      tx = st.tx + dx; ty = st.ty + dy; apply(); e.preventDefault();
    }
  });
  const end = (e) => { pts.delete(e.pointerId); begin(); };
  vp.addEventListener('pointerup', end); vp.addEventListener('pointercancel', end); vp.addEventListener('pointerleave', end);
  vp.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(s * Math.exp(-e.deltaY / 300), ...loc(e)); }, { passive: false });
  vp.addEventListener('dblclick', (e) => { if (dblOk()) zoomAt(s > 1.01 ? 1 : 2.5, ...loc(e)); });
  // Un glisser ou un pincement ne compte pas comme un toucher de calage.
  vp.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); moved = false; } }, true);
  apply();
  return { in: () => zoomAt(s * 1.6), out: () => zoomAt(s / 1.6), fit: () => { s = 1; tx = ty = 0; apply(); } };
}
function chartOverlay(P, kind, pick, key) {
  const box = P.el.querySelector(`.if-chart[data-kind="${kind}"]`);
  const S = P.ch[kind];
  const img = box.querySelector('.sw-img'), svg = box.querySelector('.sw-ov');
  if (!img?.naturalWidth) return;
  const W = img.naturalWidth, H = img.naturalHeight;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const k = W / 700;
  if (S.cal) {
    const p = S.cal.pts[S.cal.taps.length];
    svg.innerHTML = S.cal.taps.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${6 * k}" fill="#ffd400" stroke="#000" stroke-width="${2 * k}"/>`).join('');
    box.querySelector('.sw-cap').textContent = `Calage ${S.cal.taps.length + 1}/${S.cal.pts.length} : touche ${p.id} sur la carte`;
    return;
  }
  const s = 0.8 * k;
  if (kind === 'vprof') {
    let [d, D] = distAt(P, P.offset);
    const pts = P.leg.navPts;
    let fl = flAt(P.leg, P.times, P.offset), col = '#ffd400';
    if (gpsFix) { // position réelle : distance projetée sur la route, niveau GPS (sinon niveau prévu à cet endroit)
      d = gpsAlong(P, gpsFix.lat, gpsFix.lon); col = '#00e5ff';
      fl = gpsFix.alt != null ? Math.max(0, Math.round(gpsFix.alt / 100)) : flAtDist(P, d);
    }
    let f = D ? d / D : 0;
    if (pts[pts.length - 1].lon < pts[0].lon) f = 1 - f; // le profil Lido est tracé d'ouest en est
    const ax = vprofAxis(img);
    const x = W * (VPROF.x0 + f * (VPROF.x1 - VPROF.x0)), y = ax.y0 - ax.k * fl;
    svg.innerHTML = `<line x1="${x}" y1="${H * 0.06}" x2="${x}" y2="${H * VPROF.y0}" stroke="#000" stroke-width="${3 * k}" opacity=".35"/><line x1="${x}" y1="${H * 0.06}" x2="${x}" y2="${H * VPROF.y0}" stroke="${col}" stroke-width="${1.4 * k}" stroke-dasharray="${6 * k} ${4 * k}"/>
      <g transform="translate(${x} ${y}) scale(${s})">${PLANE_PATHS(col)}</g>
      <text x="${x + 16 * k}" y="${y - 10 * k}" font-size="${13 * k}" font-weight="700" fill="#000" stroke="${col}" stroke-width="${3 * k}" paint-order="stroke">FL${String(fl).padStart(3, '0')}</text>`;
    return;
  }
  const px = pxFn(P, kind, pick, W);
  if (!px) { svg.innerHTML = ''; return; }
  const [x, y] = px(...posAt(P.leg, P.times, P.offset));
  const total = P.times[P.times.length - 1];
  const m0 = Math.min(P.offset, Math.max(0, total - 1));
  const [xa, ya] = px(...posAt(P.leg, P.times, m0)), [xb, yb] = px(...posAt(P.leg, P.times, m0 + 1));
  const rot = Math.atan2(xb - xa, -(yb - ya)) * 180 / Math.PI;
  // Route dessinée sur l'EUROC (les SIGWX Lido l'ont déjà).
  let route = '';
  if (kind === 'euroc') {
    const pl = P.leg.navPts.map((p) => px(p.lat, p.lon).map((v) => v.toFixed(1)).join(',')).join(' ');
    route = `<polyline points="${pl}" fill="none" stroke="#fff" stroke-width="${5 * k}" stroke-linejoin="round" opacity=".9"/><polyline points="${pl}" fill="none" stroke="#c000a0" stroke-width="${2.2 * k}" stroke-linejoin="round"/>`
      + P.leg.navPts.map((p) => { const [a, b] = px(p.lat, p.lon); return `<circle cx="${a}" cy="${b}" r="${2.2 * k}" fill="#fff" stroke="#c000a0" stroke-width="${1.2 * k}"/>`; }).join('');
  }
  // Soit l'un, soit l'autre : croix bleue GPS si active, sinon croix jaune estimée.
  let plane = `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})">${PLANE_PATHS('#ffd400')}</g>`;
  if (gpsFix) { const [gx, gy] = px(gpsFix.lat, gpsFix.lon); plane = `<g transform="translate(${gx} ${gy}) rotate(${gpsFix.hdg ?? 0}) scale(${s})">${PLANE_PATHS('#00e5ff')}</g>`; }
  svg.innerHTML = `${route}${plane}`;
}
const PLANE_PATHS = (color) => `<g fill="none" stroke-linecap="round"><path stroke="#000" stroke-width="5" d="M0 -15 V14 M-14 -2 H14 M-6 12 H6"/><path stroke="${color}" stroke-width="2.4" d="M0 -15 V14 M-14 -2 H14 M-6 12 H6"/></g>`;

let shown = null;
export async function openInflight(getBriefing, getAdDocs, save) {
  saveBrief = save || saveBrief;
  const box = document.getElementById('inflight');
  brief = await getBriefing();
  const nd = getAdDocs ? await getAdDocs().catch(() => ({})) : {};
  const docsChanged = JSON.stringify(nd) !== JSON.stringify(docsByAd);
  docsByAd = nd;
  if (brief?.version === 4) await loadData();
  if (!brief || brief.version !== 4 || !legs().length) {
    document.getElementById('ifEmpty').hidden = false; document.getElementById('ifMain').hidden = true; return;
  }
  document.getElementById('ifEmpty').hidden = true; document.getElementById('ifMain').hidden = false;
  const key = brief.createdAt + Object.keys(liveWx).length + (localStorage.getItem('cpdlcLogons') || '');
  if (shown !== key || docsChanged) {
    for (const P of panels) P.map.remove();
    document.getElementById('ifPanels').innerHTML = '';
    const L0 = legs();
    legTabs(L0);
    panels = L0.map((l, i) => buildPanel(l, i, L0.length));
    shown = key;
  } else panels.forEach((P) => setTimeout(() => P.map.invalidateSize(), 50));
  if (!box.dataset.bound) {
    box.dataset.bound = '1';
    document.getElementById('ifOffline').addEventListener('click', downloadTiles);
    document.getElementById('ifWx').addEventListener('click', () => fetchLiveWx(getBriefing, getAdDocs));
  }
}

// Météo en ligne (aviationweather.gov) pour les terrains à moins de 100 NM des routes ; sans réseau, on garde celle du dossier.
async function fetchLiveWx(getBriefing, getAdDocs) {
  const state = document.getElementById('ifWxState');
  const ids = [...new Set(panels.flatMap((P) => [P.leg.dep, P.leg.dest, P.leg.altn, ...P.near]).filter(Boolean))];
  if (!navigator.onLine) { state.textContent = 'Pas de réseau : météo du dossier.'; return; }
  state.textContent = `Météo en ligne pour ${ids.length} terrains…`;
  try {
    const get = async (kind) => {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 12000);
      const r = await fetch(`https://aviationweather.gov/api/data/${kind}?ids=${ids.join(',')}&format=raw`, { signal: ctl.signal });
      clearTimeout(t);
      if (!r.ok) throw new Error(`${kind} ${r.status}`);
      return r.text();
    };
    const [m, t] = await Promise.all([get('metar'), get('taf')]);
    for (const line of m.split('\n').map((x) => x.trim()).filter(Boolean)) { const id = /^(?:METAR |SPECI )?([A-Z]{4}) /.exec(line)?.[1]; if (id) (liveWx[id] ||= {}).metar = line; }
    for (const blk of t.split(/\n(?=TAF )/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean)) { const id = /^TAF (?:AMD |COR )?([A-Z]{4}) /.exec(blk)?.[1]; if (id) (liveWx[id] ||= {}).taf = blk; }
    state.textContent = `Météo en ligne : ${Object.keys(liveWx).length} terrains, ${new Date().toISOString().slice(11, 16)}Z.`;
    shown = null;
    await openInflight(getBriefing, getAdDocs);
  } catch (err) {
    state.textContent = `Météo en ligne indisponible (${err.message}) : météo du dossier.`;
  }
}

// Met toutes les tuiles en cache pour le hors ligne (≈ 14 Mo).
async function downloadTiles() {
  const btn = document.getElementById('ifOffline');
  const list = await fetch('data/tiles.json').then((r) => r.json());
  const cache = await caches.open('to2go-tiles');
  let n = 0;
  for (let i = 0; i < list.length; i += 12) {
    await Promise.all(list.slice(i, i + 12).map(async (u) => { if (!(await cache.match(u))) { const r = await fetch(u); if (r.ok) await cache.put(u, r); } n++; }));
    btn.textContent = `Téléchargement de la carte… ${Math.round(n / list.length * 100)} %`;
  }
  btn.textContent = 'Carte disponible hors ligne ✓';
  localStorage.setItem('tilesOffline', '1');
}
