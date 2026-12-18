// Onglet In-Flight : carte hors ligne (relief NASA Blue Marble retouché, côtes et frontières Natural Earth,
// limites de FIR VATSpy), tracé du dossier, ombre jour / nuit et crépuscules à l'heure choisie,
// terrains cliquables (météo, piste probable, approche), entrées de FIR.
import * as L from './vendor/leaflet/leaflet-src.esm.js?v=0.9.7';
import { subsolar, altitude, crossings, phase } from './sun.js?v=0.9.7';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const Z = (ts) => (ts == null ? '—' : new Date(ts).toISOString().slice(11, 16) + 'Z');
const MIN = 60e3;
const BOUNDS = [[10, -35], [75, 65]];

import { rwyPlan } from './rwy.js?v=0.9.7';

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
  const svg = `<svg viewBox="-20 -20 40 40" width="40" height="40" style="transform:rotate(${rot.toFixed(1)}deg)"><g fill="none" stroke-linecap="round">
    <g stroke="#000" stroke-width="5"><path d="M0 -15 V14 M-14 -2 H14 M-6 12 H6"/></g>
    <g stroke="#ffd400" stroke-width="2.4"><path d="M0 -15 V14 M-14 -2 H14 M-6 12 H6"/></g></g></svg>`;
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
    <div class="if-bar"><label>Décollage (Z) <input class="if-to" type="time"></label><input class="if-slider" type="range" min="0" step="1" value="0"><span class="if-now"></span></div>
    <div class="if-map"></div><div class="if-info ppv"></div>`;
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
  sl.addEventListener('input', () => { P.offset = +sl.value; cancelAnimationFrame(raf); raf = requestAnimationFrame(() => drawDynamic(P)); });
  map.on('zoomend', () => { drawStatic(P); drawDynamic(P); });
  drawStatic(P); drawDynamic(P);
  setTimeout(() => { map.invalidateSize(); map.fitBounds(L.latLngBounds(leg.navPts.map((p) => [p.lat, p.lon])).pad(0.25)); }, 50);
  return P;
}

let shown = null;
export async function openInflight(getBriefing, getAdDocs) {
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
