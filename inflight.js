// Onglet In-Flight : carte hors ligne (relief NASA Blue Marble retouché, côtes et frontières Natural Earth,
// limites de FIR VATSpy), tracé du dossier, ombre jour / nuit et crépuscules à l'heure choisie,
// terrains cliquables (météo, piste probable, approche), entrées de FIR.
import * as L from './vendor/leaflet/leaflet-src.esm.js?v=0.9.8';
import { subsolar, altitude, crossings, phase } from './sun.js?v=0.9.8';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const Z = (ts) => (ts == null ? '—' : new Date(ts).toISOString().slice(11, 16) + 'Z');
const MIN = 60e3;
const BOUNDS = [[10, -35], [75, 65]];

import { rwyPlan } from './rwy.js?v=0.9.8';

let saveBrief = null;
let data = null, brief = null, panels = [], liveWx = {}, docsByAd = {};
const NM100 = 100;

async function loadData() {
  if (data) return data;
  const get = (u) => fetch(u).then((r) => r.json());
  const [fir, ap, borders] = await Promise.all([get('data/fir.json'), get('data/ap.json'), get('data/borders.json')]);
  data = { fir, ap, borders };
  return data;
}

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
const linesOf = (ad) => (brief.notams?.[ad]?.list || []).map((n) => n.line?.txt || '');
function wxFor(ad, w, extra = {}) {
  const st = brief.station?.[ad] || brief.stationAll?.[ad];
  const live = liveWx[ad];
  const metar = live?.metar || w?.metar || brief.wxAll?.[ad]?.metar;
  const tafW = extra.tafWin || w?.tafWin;
  const taf = live?.taf || (!tafW ? brief.wxAll?.[ad]?.taf : null);
  const plan = (!live && (w?.plan || extra.plan)) || rwyPlan(ad, { ofpRwy: w?.rwy || null, wxText: tafW || (taf || '').replace(/^TAF (AMD |COR )?[A-Z]{4} \S+ \S+ /, '') || metar, cat: st?.cat || [], lines: linesOf(ad), ap: data.ap });
  return { st, live, metar, tafW, taf, plan };
}
function adPopup(ad, role, w, extra = {}) {
  const a = data.ap[ad];
  const { st, live, metar, tafW, taf, plan } = wxFor(ad, w, extra);
  return `<div class="adpop"><b>${esc(ad)}</b> ${esc(a?.[2] || '')} <small>${esc(role)}</small>
    ${metar ? `<div class="mono"><b>METAR</b> ${esc(metar)}${live?.metar ? ' <small>(en ligne)</small>' : ''}</div>` : ''}
    ${tafW ? `<div class="mono"><b>TAF utile</b> ${esc(tafW)}</div>` : taf ? `<div class="mono"><b>TAF</b> ${esc(taf)}${live?.taf ? ' <small>(en ligne)</small>' : ''}</div>` : '<div class="mono">TAF non trouvé</div>'}
    <div><b>Piste</b> : ${plan?.rwy ? `<b class="qfu">${esc(plan.rwy)}</b> <small>(${plan.src === 'OFP' ? 'OFP' : plan.src === 'vent' ? 'vent ' + esc(plan.windTxt) : 'vent faible'})</small>` : 'non trouvé'}${plan?.wind ? ` · ${esc(plan.wind)} possible` : ''}</div>
    ${plan?.apch ? `<div><b>Approche</b> : ${esc(plan.apch)}</div><div><small>${plan.minima.map(esc).join('<br>')}</small></div>` : ''}
    ${a ? `<div><small>Altitude ${a[4]} ft · pistes ${a[5].filter((r, i) => i % 2 === 0).map((r) => esc(r[0])).join(', ')}</small></div>` : ''}
    ${st?.cpdlc ? `<div><small>CPDLC ${esc(st.cpdlc)} · NADP ${esc(st.nadp || '—')}</small></div>` : ''}
    ${docsByAd[ad]?.length ? `<div>${docsByAd[ad].map((x) => (x.gid ? `<button class="link" data-gopen="${esc(x.gid)}">☁ ${esc(x.type)}</button>` : `<button class="link" data-open="${esc(x.id)}">📄 ${esc(x.type)}</button>`)).join(' ')}</div>` : ''}</div>`;
}
// Terrain : code OACI au-dessus du point, piste en service en dessous.
function adMarker(P, ad, role, html, color, w = null, extra = {}, layer = P.layers.ads, size = 12) {
  const a = data.ap[ad];
  if (!a) return;
  const rwy = wxFor(ad, w, extra).plan?.rwy;
  L.marker([a[0], a[1]], { icon: L.divIcon({ className: 'adl', iconSize: [64, 44], iconAnchor: [32, 22],
    html: `<b>${esc(ad)}</b><span class="dot" style="background:${color};width:${size}px;height:${size}px"></span><small>${rwy ? esc(rwy) : '&nbsp;'}</small>` }) })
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

  // Terrains autorisés A320 (Management Outstations) : météo seulement à moins de 100 NM de la route.
  const total = times[times.length - 1];
  const samples = [];
  for (let m = 0; m <= total; m += 2) samples.push(L.latLng(...posAt(leg, times, m)));
  const main = new Set([leg.dep, leg.dest, leg.altn, leg.era, ...(brief.enroute?.[leg.flight]?.rows || []).map((r) => r.ad)]);
  P.near = [];
  for (const o of brief.authorized || []) {
    const a = data.ap[o.icao];
    if (!a || main.has(o.icao)) continue;
    const d = distRoute(a[0], a[1], samples);
    const near = d <= NM100;
    if (near) P.near.push(o.icao);
    const popup = near ? adPopup(o.icao, `${o.dest} · ${Math.round(d)} NM de la route`, null)
      : `<div class="adpop"><b>${esc(o.icao)}</b> ${esc(o.city || a[2])} <small>${esc(o.dest)}</small><div><small>${Math.round(d)} NM de la route : météo non chargée (plus de 100 NM)</small></div>${docsByAd[o.icao]?.length ? `<div>${docsByAd[o.icao].map((x) => (x.gid ? `<button class="link" data-gopen="${esc(x.gid)}">☁ ${esc(x.type)}</button>` : `<button class="link" data-open="${esc(x.id)}">📄 ${esc(x.type)}</button>`)).join(' ')}</div>` : ''}</div>`;
    if (near) adMarker(P, o.icao, 'A320', popup, '#9be7a1', null, {}, layers.auth, 8);
    else L.circleMarker([a[0], a[1]], { radius: 3, color: '#cfd8dc', weight: 1, fillColor: '#90a4ae', fillOpacity: 0.7 })
      .bindPopup(popup, { maxWidth: 320 }).bindTooltip(o.icao, { direction: 'right', className: 'ad-tip' }).addTo(layers.auth);
  }

  // Terrains du dossier
  const W = brief.wxByLeg?.[leg.flight] || {};
  adMarker(P, leg.dep, 'départ', adPopup(leg.dep, 'départ', W.dep), '#1fa84f', W.dep);
  adMarker(P, leg.dest, 'arrivée', adPopup(leg.dest, 'arrivée', W.dest), '#1fa84f', W.dest);
  if (W.altn) adMarker(P, W.altn.ad, 'ALTN', adPopup(W.altn.ad, 'ALTN', W.altn), '#f29900', W.altn);
  if (W.era) adMarker(P, W.era.ad, 'ERA', adPopup(W.era.ad, 'ERA', W.era), '#f29900', W.era);
  for (const r of brief.enroute?.[leg.flight]?.rows || []) if (!r.role) adMarker(P, r.ad, 'en route', adPopup(r.ad, `en route · ≈ ${Z(r.pass)}`, null, r), '#28a8ff', null, r, P.layers.ads, 10);

  // Entrées de FIR
  const logons = cpdlcTable();
  P.entries = firEntries(leg, times);
  P.logons = logons;
  P.entries.slice(1).forEach((e) => {
    if (!e.id) return;
    L.marker([e.lat, e.lon], { icon: L.divIcon({ className: 'fir-bubble', html: `<span>${esc(e.id)}<br>${logons[e.id] ? 'CPDLC <b>' + esc(logons[e.id]) + '</b>' : 'CPDLC ?'}</span>`, iconSize: null }) })
      .bindPopup(`<b>Entrée FIR ${esc(e.id)}</b> ${esc(e.name)}<br>≈ ${Z(t0 + e.min * MIN)}<br>${logons[e.id] ? `CPDLC : logon <b>${esc(logons[e.id])}</b>` : 'CPDLC : à renseigner dans Réglages > Logons CPDLC (manuel de route)'}`).addTo(layers.firIn);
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

  const dep = data.ap[leg.dep], dest = data.ap[leg.dest];
  const cd = dep && crossings(dep[0], dep[1], t0), ca = dest && crossings(dest[0], dest[1], t0 + total * MIN);
  const events = [];
  let prev = null;
  for (let m = 0; m <= total; m += 1) {
    const [la, lo] = posAt(leg, times, m);
    const ph = phase(altitude(la, lo, t0 + m * MIN));
    if (prev && ph !== prev) events.push(`${Z(t0 + m * MIN)} : ${prev} → ${ph}`);
    prev = ph;
  }
  const [lat0, lon0] = posAt(leg, times, 0);
  const [lat1, lon1] = posAt(leg, times, total);
  P.el.querySelector('.if-info').innerHTML = `
    <table class="pt"><tbody>
      <tr><td class="lab"><b>Soleil ${esc(leg.dep)}</b></td><td>lever ${Z(cd?.rise)} · coucher ${Z(cd?.set)} · au décollage (${Z(t0)}) : ${phase(altitude(lat0, lon0, t0))}</td></tr>
      <tr><td class="lab"><b>Soleil ${esc(leg.dest)}</b></td><td>lever ${Z(ca?.rise)} · coucher ${Z(ca?.set)} · à l'arrivée (${Z(t0 + total * MIN)}) : ${phase(altitude(lat1, lon1, t0 + total * MIN))}</td></tr>
      <tr><td class="lab"><b>En vol</b></td><td>${events.length ? events.map(esc).join('<br>') : 'pas de changement jour / nuit pendant le vol'}</td></tr>
      <tr><td class="lab"><b>FIR traversées</b></td><td>${P.entries.filter((e) => e.id).map((e) => `${esc(e.id)} ${esc(e.name)} ≈ ${Z(t0 + e.min * MIN)}${P.logons[e.id] ? ' · CPDLC <b>' + esc(P.logons[e.id]) + '</b>' : ' · CPDLC ?'}`).join('<br>')}</td></tr>
      <tr><td class="lab"><b>Terrains A320</b></td><td>${P.near.length} à moins de 100 NM de la route (points verts, météo dans la bulle) : ${esc(P.near.join(', '))}</td></tr>
    </tbody></table>
    ${leg.direct ? '<p class="note">Dossier de ce vol non chargé : tracé direct départ → arrivée, durée d\'après les horaires.</p>' : ''}`;
  P.el.querySelector('.if-now').textContent = `${Z(now)} · ${Math.round(P.offset)} min après le décollage`;
}

function buildPanel(leg, i, n) {
  const el = document.createElement('div');
  el.className = 'if-panel';
  el.innerHTML = `<div class="legh">${n > 1 ? (i === 0 ? 'ALLER' : i === n - 1 ? 'RETOUR' : 'LEG ' + (i + 1)) + ' · ' : ''}${esc(leg.flight)} · ${esc(leg.dep)} → ${esc(leg.dest)}</div>
    <div class="if-bar"><label>Décollage (Z) <input class="if-to" type="time"></label>
      <button class="small if-live" title="Position estimée à l'heure actuelle (décollage + temps du log de nav)">⏱ Maintenant</button>
      <button class="small if-gps" title="Position réelle par le GPS de l'iPad">📡 GPS</button></div>
    <div class="if-bar"><input class="if-slider" type="range" min="0" step="1" value="0"><span class="if-now"></span></div>
    <div class="if-map"></div>
    <div class="if-sigwx"></div>
    <div class="if-info ppv"></div>`;
  document.getElementById('ifPanels').appendChild(el);
  const { map, layers } = initMap(el.querySelector('.if-map'));
  const P = { el, map, layers, leg, times: routeTimes(leg), takeoff: leg.etot ?? leg.std, offset: 0 };
  const total = P.times[P.times.length - 1];
  const to = el.querySelector('.if-to'), sl = el.querySelector('.if-slider');
  to.value = new Date(P.takeoff).toISOString().slice(11, 16);
  sl.max = Math.ceil(total);
  to.addEventListener('change', () => {
    const [h, m] = to.value.split(':').map(Number);
    const d = new Date(leg.etot ?? leg.std); d.setUTCHours(h, m, 0, 0); P.takeoff = d.getTime(); drawStatic(P); drawDynamic(P);
  });
  let raf = 0;
  sl.addEventListener('input', () => { P.live = false; el.querySelector('.if-live').classList.remove('on'); P.offset = +sl.value; cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { drawDynamic(P); drawSigwx(P); }); });
  // Position estimée « maintenant » : décollage + temps écoulé, suivie chaque minute.
  el.querySelector('.if-live').addEventListener('click', (e) => {
    P.live = !P.live; e.currentTarget.classList.toggle('on', P.live);
    if (P.live) followLive(P);
  });
  el.querySelector('.if-gps').addEventListener('click', (e) => toggleGps(e.currentTarget));
  el.querySelector('.if-sigwx').addEventListener('click', (e) => { const b = e.target.closest('[data-sw]'); if (b) { P.swKind = b.dataset.sw; P.swCal = null; drawSigwx(P); } });
  el.querySelector('.if-sigwx').addEventListener('change', async (e) => {
    if (!e.target.classList.contains('sw-file') || !e.target.files[0]) return;
    const img = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(e.target.files[0]); });
    (brief.sigwx ||= {})[leg.flight] = [...(brief.sigwx[leg.flight] || []), { level: 'CAPTURE', center: '', valid: new Date().toISOString().slice(8, 13).replace('T', ''), img }];
    await saveBrief?.(brief);
    P.swKind = 'CAPTURE '; el.querySelector('.if-sigwx').dataset.shown = ''; drawSigwx(P);
  });
  map.on('zoomend', () => { drawStatic(P); drawDynamic(P); });
  drawStatic(P); drawDynamic(P); drawSigwx(P);
  setTimeout(() => { map.invalidateSize(); map.fitBounds(L.latLngBounds(leg.navPts.map((p) => [p.lat, p.lon])).pad(0.25)); }, 50);
  return P;
}

function followLive(P) {
  if (!P.live) return;
  const total = P.times[P.times.length - 1];
  P.offset = Math.max(0, Math.min(total, (Date.now() - P.takeoff) / MIN));
  const sl = P.el.querySelector('.if-slider'); sl.value = P.offset;
  drawDynamic(P); drawSigwx(P);
  const now = P.el.querySelector('.if-now');
  if (Date.now() < P.takeoff) now.textContent += ' · pas encore décollé';
  else if (Date.now() > P.takeoff + total * MIN) now.textContent += ' · arrivé';
  clearTimeout(P.liveT); P.liveT = setTimeout(() => followLive(P), 60e3);
}

// GPS de l'appareil : symbole cyan à la position réelle, sur toutes les cartes.
let gpsWatch = null, gpsFix = null;
function toggleGps(btn) {
  const btns = document.querySelectorAll('.if-gps');
  if (gpsWatch != null) {
    navigator.geolocation.clearWatch(gpsWatch); gpsWatch = null; gpsFix = null;
    btns.forEach((b) => { b.classList.remove('on'); b.textContent = '📡 GPS'; });
    panels.forEach((P) => P.layers.gps?.clearLayers());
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
    panels.forEach((P) => { drawGps(P); const k = P.el.querySelector('.if-sigwx').dataset.shown; if (k) drawSigwx(P); });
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
  if (!gpsFix) return;
  const svg = planeSvg(gpsFix.hdg ?? 0, '#00e5ff');
  L.marker([gpsFix.lat, gpsFix.lon], { zIndexOffset: 2500, icon: L.divIcon({ className: 'plane', html: svg, iconSize: [40, 40], iconAnchor: [20, 20] }) })
    .bindTooltip(`GPS ${Z(gpsFix.at)}${gpsFix.gs != null ? ' · GS ' + gpsFix.gs + ' kt' : ''}${gpsFix.alt != null ? ' · ' + gpsFix.alt + ' ft' : ''} · ±${gpsFix.acc} m`, { direction: 'top', className: 'wp-tip' }).addTo(P.layers.gps);
}

// SIGWX : carte du dossier (ou capture importée) dont la validité est la plus proche de l'heure du curseur,
// calée par 3 points touchés (départ, arrivée, un point de la route) pour y poser l'avion.
const SW_LABEL = { 'HIG LON': 'SIGWX haut (Londres)', 'MED LON': 'SIGWX moyen (Londres)', 'MED WAS': 'SIGWX moyen (Washington)', 'CAPTURE ': 'Captures' };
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
function drawSigwx(P) {
  const box = P.el.querySelector('.if-sigwx');
  const list = brief.sigwx?.[P.leg.flight] || [];
  const kinds = [...new Set(list.map((x) => `${x.level} ${x.center}`))].sort((a, b) => (a === 'HIG LON' ? -1 : b === 'HIG LON' ? 1 : a.localeCompare(b)));
  if (!kinds.includes(P.swKind)) P.swKind = kinds[0];
  const t = P.takeoff + P.offset * MIN;
  const at = new Date(t);
  const mm = at.getUTCDate() * 1440 + at.getUTCHours() * 60 + at.getUTCMinutes();
  const pick = list.filter((x) => `${x.level} ${x.center}` === P.swKind)
    .map((x) => ({ ...x, d: /^\d{4}$/.test(x.valid) ? Math.abs(+x.valid.slice(0, 2) * 1440 + +x.valid.slice(2) * 60 - mm) : 0 })).sort((a, b) => a.d - b.d)[0];
  const head = `<div class="chips">${kinds.map((k) => `<button data-sw="${k}" class="${k === P.swKind ? 'active' : ''}">${SW_LABEL[k] || k}</button>`).join('')}
    <label class="chipbtn">📷 Importer une carte<input type="file" accept="image/*" hidden class="sw-file"></label></div>`;
  if (!pick) { box.innerHTML = `<div class="legh">SIGWX</div>${head}<p class="muted">Aucune carte SIGWX dans ce dossier (recharge le dossier pour les extraire) : tu peux importer une capture.</p>`; box.dataset.shown = ''; return; }
  const key = calKey(P, pick);
  const cal = cals()[key];
  const caption = `${/^\d{4}$/.test(pick.valid) ? `Valide ${pick.valid.slice(0, 2)}/${pick.valid.slice(2)}00Z, la plus proche de ${Z(t)}` : 'Capture importée'} · ${cal ? 'calée' : 'non calée : touche « Caler » pour poser l\'avion'}`;
  if (box.dataset.shown !== key || P.swCal) {
    box.dataset.shown = key;
    box.innerHTML = `<div class="legh">SIGWX</div>${head}
      <div class="if-bar"><span class="sw-cap muted"></span><button class="small sw-calbtn">${cal ? 'Recaler' : 'Caler'}</button>${cal ? `<button class="small sw-onmap ${P.swOn ? 'on' : ''}">${P.swOn ? 'Retirer de la carte' : 'Superposer sur la carte'}</button><label class="sw-op" ${P.swOn ? '' : 'hidden'}>Opacité <input type="range" min="10" max="100" value="${P.swOp ?? 70}" class="sw-opr"></label>` : ''}${pick.level === 'CAPTURE' ? '<button class="small ghost sw-del">Supprimer</button>' : ''}</div>
      <div class="sw-wrap"><img class="sw-img" alt="SIGWX" src="${pick.img}"><svg class="sw-ov"></svg></div>`;
    const img = box.querySelector('.sw-img');
    img.onload = () => drawSigwxOverlay(P, pick, key);
    box.querySelector('.sw-calbtn').onclick = () => { P.swCal = { key, step: 0, pts: calPoints(P), taps: [] }; drawSigwxOverlay(P, pick, key); };
    const on = box.querySelector('.sw-onmap');
    if (on) on.onclick = () => { P.swOn = !P.swOn; box.dataset.shown = ''; drawSigwx(P); };
    const op = box.querySelector('.sw-opr');
    if (op) op.oninput = () => { P.swOp = +op.value; P.layers.sw?.setOpacity(P.swOp / 100); };
    const del = box.querySelector('.sw-del');
    if (del) del.onclick = async () => { brief.sigwx[P.leg.flight] = list.filter((x) => x.img !== pick.img); await saveBrief?.(brief); box.dataset.shown = ''; drawSigwx(P); };
    box.querySelector('.sw-wrap').onclick = (e) => {
      if (!P.swCal) return;
      const im = box.querySelector('.sw-img'), rc = im.getBoundingClientRect();
      P.swCal.taps.push([(e.clientX - rc.left) * im.naturalWidth / rc.width, (e.clientY - rc.top) * im.naturalHeight / rc.height]);
      if (P.swCal.taps.length >= P.swCal.pts.length) {
        const g = P.swCal.pts.map((p) => [mercX(p.lon), mercY(p.lat), 1]);
        const ax = solve3(g, P.swCal.taps.map((q) => q[0])), ay = solve3(g, P.swCal.taps.map((q) => q[1]));
        if (ax && ay) { const c = cals(); c[key] = { ax, ay }; localStorage.setItem('swCal', JSON.stringify(c)); }
        P.swCal = null; box.dataset.shown = ''; drawSigwx(P); return;
      }
      drawSigwxOverlay(P, pick, key);
    };
  }
  box.querySelector('.sw-cap').textContent = caption;
  drawSigwxOverlay(P, pick, key);
  sigwxOnMap(P, pick, key);
}

// Superposition sur la carte : l'image calée est reprojetée en Mercator ; fonds de carte (terre, mer) rendus transparents.
async function sigwxOnMap(P, pick, key) {
  const cal = cals()[key];
  if (!P.swOn || !cal) { if (P.layers.sw) { P.map.removeLayer(P.layers.sw); P.layers.sw = null; P.swKey = null; } return; }
  const imgKey = key + pick.img.length;
  if (P.swKey === imgKey && P.layers.sw) return;
  const im = new Image(); im.src = pick.img; await im.decode();
  const W = im.naturalWidth, H = im.naturalHeight;
  const sc = document.createElement('canvas'); sc.width = W; sc.height = H;
  const sg = sc.getContext('2d', { willReadFrequently: true }); sg.drawImage(im, 0, 0);
  const src = sg.getImageData(0, 0, W, H).data;
  // On ne garde que les symboles (traits et textes sombres), avec un liseré blanc : les fonds terre / mer disparaissent.
  const mask = new Uint8Array(W * H);
  for (let i = 0, k = 0; k < W * H; i += 4, k++) mask[k] = 0.3 * src[i] + 0.59 * src[i + 1] + 0.11 * src[i + 2] < 110 ? 1 : 0;
  const near = (x, y) => { for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < W && yy < H && mask[yy * W + xx]) return true; } return false; };
  // Inverse de l'affine : pixel -> Mercator, pour connaître l'emprise de la carte.
  const [a, b2, c] = cal.ax, [d, e, f] = cal.ay, det = a * e - b2 * d;
  const inv = (x, y) => [(e * (x - c) - b2 * (y - f)) / det, (a * (y - f) - d * (x - c)) / det];
  const cs = [[0, 0], [W, 0], [0, H], [W, H]].map(([x, y]) => inv(x, y));
  const X0 = Math.min(...cs.map((q) => q[0])), X1 = Math.max(...cs.map((q) => q[0])), Y0 = Math.min(...cs.map((q) => q[1])), Y1 = Math.max(...cs.map((q) => q[1]));
  const OW = 1600, OH = Math.round(OW * (Y1 - Y0) / (X1 - X0));
  const oc = document.createElement('canvas'); oc.width = OW; oc.height = OH;
  const og = oc.getContext('2d'); const out = og.createImageData(OW, OH);
  for (let j = 0; j < OH; j++) {
    const Y = Y1 - (j + 0.5) / OH * (Y1 - Y0);
    for (let i = 0; i < OW; i++) {
      const X = X0 + (i + 0.5) / OW * (X1 - X0);
      const x = Math.round(a * X + b2 * Y + c), y = Math.round(d * X + e * Y + f);
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const o = (j * OW + i) * 4;
      if (mask[y * W + x]) { out.data[o] = 15; out.data[o + 1] = 15; out.data[o + 2] = 30; out.data[o + 3] = 255; }
      else if (near(x, y)) { out.data[o] = out.data[o + 1] = out.data[o + 2] = 255; out.data[o + 3] = 190; }
    }
  }
  og.putImageData(out, 0, 0);
  const lat = (Y) => (2 * Math.atan(Math.exp(Y)) - Math.PI / 2) * 180 / Math.PI, lon = (X) => X * 180 / Math.PI;
  const bounds = [[lat(Y0), lon(X0)], [lat(Y1), lon(X1)]];
  if (P.layers.sw) P.map.removeLayer(P.layers.sw);
  P.layers.sw = L.imageOverlay(oc.toDataURL(), bounds, { opacity: (P.swOp ?? 70) / 100, interactive: false }).addTo(P.map);
  P.swKey = imgKey;
}
function drawSigwxOverlay(P, pick, key) {
  const box = P.el.querySelector('.if-sigwx');
  const img = box.querySelector('.sw-img'), svg = box.querySelector('.sw-ov');
  if (!img?.naturalWidth) return;
  svg.setAttribute('viewBox', `0 0 ${img.naturalWidth} ${img.naturalHeight}`);
  const k = img.naturalWidth / 700;
  if (P.swCal) {
    const p = P.swCal.pts[P.swCal.taps.length];
    svg.innerHTML = P.swCal.taps.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${6 * k}" fill="#ffd400" stroke="#000" stroke-width="${2 * k}"/>`).join('');
    box.querySelector('.sw-cap').textContent = `Calage ${P.swCal.taps.length + 1}/${P.swCal.pts.length} : touche ${p.id} sur la carte`;
    return;
  }
  const cal = cals()[key];
  if (!cal) { svg.innerHTML = ''; return; }
  const px = (lat, lon) => { const X = mercX(lon), Y = mercY(lat); return [cal.ax[0] * X + cal.ax[1] * Y + cal.ax[2], cal.ay[0] * X + cal.ay[1] * Y + cal.ay[2]]; };
  const [x, y] = px(...posAt(P.leg, P.times, P.offset));
  const total = P.times[P.times.length - 1];
  const m0 = Math.min(P.offset, Math.max(0, total - 1));
  const [xa, ya] = px(...posAt(P.leg, P.times, m0)), [xb, yb] = px(...posAt(P.leg, P.times, m0 + 1));
  const rot = Math.atan2(xb - xa, -(yb - ya)) * 180 / Math.PI;
  const s = 0.8 * k;
  let gps = '';
  if (gpsFix) { const [gx, gy] = px(gpsFix.lat, gpsFix.lon); gps = `<g transform="translate(${gx} ${gy}) rotate(${gpsFix.hdg ?? 0}) scale(${s})">${PLANE_PATHS('#00e5ff')}</g>`; }
  svg.innerHTML = `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})">${PLANE_PATHS('#ffd400')}</g>${gps}`;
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
