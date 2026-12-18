// Onglet In-Flight : carte hors ligne (relief NASA Blue Marble retouché, côtes et frontières Natural Earth,
// limites de FIR VATSpy), tracé du dossier, ombre jour / nuit et crépuscules à l'heure choisie,
// terrains cliquables (météo, piste probable, approche), entrées de FIR.
import * as L from './vendor/leaflet/leaflet-src.esm.js?v=0.9.1';
import { subsolar, altitude, crossings, phase } from './sun.js?v=0.9.1';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const Z = (ts) => (ts == null ? '—' : new Date(ts).toISOString().slice(11, 16) + 'Z');
const MIN = 60e3;
const BOUNDS = [[10, -35], [75, 65]];

let map, layers = {}, data = null, brief = null, legIdx = 0, takeoff = null, offset = 0;

async function loadData() {
  if (data) return data;
  const get = (u) => fetch(u).then((r) => r.json());
  const [fir, ap, borders] = await Promise.all([get('data/fir.json'), get('data/ap.json'), get('data/borders.json')]);
  data = { fir, ap, borders };
  return data;
}

function initMap() {
  map = L.map('ifMap', { zoomControl: true, attributionControl: true, minZoom: 3, maxZoom: 9, maxBounds: [[0, -50], [80, 80]], worldCopyJump: false }).setView([45, 8], 4);
  L.tileLayer('tiles/{z}/{x}/{y}.jpg', { maxNativeZoom: 7, maxZoom: 9, bounds: BOUNDS, errorTileUrl: '',
    attribution: 'Relief NASA Blue Marble · côtes Natural Earth · FIR VATSpy (CC BY-SA 4.0), indicatif, pas pour la navigation' }).addTo(map);
  map.createPane('night'); map.getPane('night').style.zIndex = 350; map.getPane('night').style.pointerEvents = 'none';
  L.geoJSON(data.borders, { style: { color: '#ffffff', weight: 0.8, opacity: 0.55 }, interactive: false }).addTo(map);
  layers.fir = L.geoJSON(data.fir, {
    style: (f) => ({ color: '#ffffff', weight: 1, opacity: 0.85, dashArray: '2 4', fill: false }),
    onEachFeature: (f, l) => l.bindTooltip(`${f.properties.id}${f.properties.name ? ' · ' + f.properties.name : ''}`, { sticky: true, className: 'fir-tip' }),
  }).addTo(map);
  layers.route = L.layerGroup().addTo(map);
  layers.ads = L.layerGroup().addTo(map);
  layers.firIn = L.layerGroup().addTo(map);
  layers.plane = L.layerGroup().addTo(map);
}

// --------------------------------------------------------------- route et temps
function legs() { return (brief?.legs || []).filter((l) => l.navPts?.length > 1); }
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
function nightOverlay(ts) {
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
  if (layers.night) layers.night.setUrl(c.toDataURL());
  else layers.night = L.imageOverlay(c.toDataURL(), BOUNDS, { pane: 'night', opacity: 1, className: 'night' }).addTo(map);
}

// --------------------------------------------------------------- terrains
function windOf(s) {
  const all = [...String(s || '').matchAll(/\b(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?KT\b/g)];
  const m = all[all.length - 1];
  return m ? { dir: m[1] === 'VRB' ? null : +m[1], spd: +m[2], gust: m[3] ? +m[3] : null, txt: m[0] } : null;
}
function probableRwy(icao, wind) {
  const a = data.ap[icao];
  if (!a || !wind) return null;
  if (wind.dir == null || wind.spd < 5) return { txt: `vent faible (${wind.txt}) : piste préférentielle, à confirmer à l'ATIS` };
  const best = a[5].filter((r) => r[1] != null).map((r) => ({ id: r[0], hw: Math.round(wind.spd * Math.cos((wind.dir - r[1]) * Math.PI / 180)), xw: Math.round(Math.abs(wind.spd * Math.sin((wind.dir - r[1]) * Math.PI / 180))) }))
    .sort((x, y) => y.hw - x.hw)[0];
  return best ? { id: best.id, txt: `RWY ${best.id} probable (${wind.txt} : face ${best.hw} kt, travers ${best.xw} kt)` } : null;
}
function adPopup(ad, role, w, extra = {}) {
  const a = data.ap[ad];
  const st = brief.station?.[ad];
  const wind = windOf(extra.tafWin || w?.tafWin) || windOf(w?.metar);
  const pr = probableRwy(ad, wind);
  const cat = (w?.cat || extra.cat || []).join(' · ');
  const ilsRwy = pr?.id && cat && new RegExp(`\\b${pr.id}\\b`).test(cat);
  return `<div class="adpop"><b>${esc(ad)}</b> ${esc(a?.[2] || '')} <small>${esc(role)}</small>
    ${w?.metar ? `<div class="mono"><b>METAR</b> ${esc(w.metar)}</div>` : ''}
    <div class="mono"><b>TAF utile</b> ${esc(extra.tafWin || w?.tafWin || 'non trouvé')}</div>
    <div><b>Piste</b> : ${w?.rwy ? `OFP RWY ${esc(w.rwy)}${w.proc ? ' · ' + esc(w.proc) : ''} · ` : ''}${pr ? esc(pr.txt) : 'non trouvé'}</div>
    <div><b>Approche</b> : ${ilsRwy ? `ILS probable sur la ${esc(pr.id)} (${esc(cat)})` : cat ? esc(cat) : 'non trouvé'} <small>(station info ; IAC du jour à vérifier)</small></div>
    ${a ? `<div><small>Altitude ${a[4]} ft · pistes ${a[5].filter((r, i) => i % 2 === 0).map((r) => esc(r[0])).join(', ')}</small></div>` : ''}
    ${st?.cpdlc ? `<div><small>CPDLC ${esc(st.cpdlc)} · NADP ${esc(st.nadp || '—')}</small></div>` : ''}</div>`;
}
function adMarker(ad, role, html, color) {
  const a = data.ap[ad];
  if (!a) return;
  L.circleMarker([a[0], a[1]], { radius: role === 'en route' ? 5 : 7, color: '#fff', weight: 2, fillColor: color, fillOpacity: 1 })
    .bindPopup(html, { maxWidth: 320 }).bindTooltip(ad, { permanent: role !== 'en route', direction: 'right', className: 'ad-tip' }).addTo(layers.ads);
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

// --------------------------------------------------------------- rendu
function draw() {
  const L0 = legs();
  if (!L0.length) return;
  const leg = L0[Math.min(legIdx, L0.length - 1)];
  const times = routeTimes(leg);
  const total = times[times.length - 1];
  const t0 = takeoff ?? leg.etot ?? leg.std;
  for (const k of ['route', 'ads', 'firIn', 'plane']) layers[k].clearLayers();

  const ll = leg.navPts.map((p) => [p.lat, p.lon]);
  L.polyline(ll, { color: '#ffffff', weight: 3, dashArray: '6 5' }).addTo(layers.route);
  leg.navPts.forEach((p, i) => {
    if (/^[A-Z]{4}$/.test(p.id) && (i === 0 || i === ll.length - 1)) return;
    L.circleMarker([p.lat, p.lon], { radius: 3, color: '#fff', weight: 1, fillColor: '#fff', fillOpacity: 1 })
      .bindTooltip(`${p.id} · ≈ ${Z(t0 + times[i] * MIN)}`, { permanent: map.getZoom() >= 6, direction: 'right', className: 'wp-tip' }).addTo(layers.route);
  });

  // Terrains du dossier
  const W = brief.wxByLeg?.[leg.flight] || {};
  adMarker(leg.dep, 'départ', adPopup(leg.dep, 'départ', W.dep), '#1fa84f');
  adMarker(leg.dest, 'arrivée', adPopup(leg.dest, 'arrivée', W.dest), '#1fa84f');
  if (W.altn) adMarker(W.altn.ad, 'ALTN', adPopup(W.altn.ad, 'ALTN', W.altn), '#f29900');
  if (W.era) adMarker(W.era.ad, 'ERA', adPopup(W.era.ad, 'ERA', W.era), '#f29900');
  for (const r of brief.enroute?.[leg.flight]?.rows || []) if (!r.role) adMarker(r.ad, 'en route', adPopup(r.ad, `en route · ≈ ${Z(r.pass)}`, null, r), '#28a8ff');

  // Entrées de FIR
  const logons = new Set(Object.values(brief.station || {}).map((s) => s?.cpdlc).filter((x) => /^[A-Z]{4}$/.test(x || '')));
  const entries = firEntries(leg, times);
  entries.slice(1).forEach((e) => {
    if (!e.id) return;
    L.marker([e.lat, e.lon], { icon: L.divIcon({ className: 'fir-bubble', html: `<span>${esc(e.id)}<br>${Z(t0 + e.min * MIN)}</span>`, iconSize: null }) })
      .bindPopup(`<b>Entrée FIR ${esc(e.id)}</b> ${esc(e.name)}<br>≈ ${Z(t0 + e.min * MIN)}<br>${logons.has(e.id) ? `CPDLC : logon <b>${esc(e.id)}</b> (station info)` : 'CPDLC / fréquence : manuel de route (Bibliothèque)'}`).addTo(layers.firIn);
  });

  // Avion et ombre à l'heure choisie
  const now = t0 + offset * MIN;
  const [plat, plon] = posAt(leg, times, offset);
  L.marker([plat, plon], { zIndexOffset: 2000, icon: L.divIcon({ className: 'plane', html: '✈', iconSize: [32, 32] }) }).addTo(layers.plane);
  nightOverlay(now);

  // Soleil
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
  document.getElementById('ifInfo').innerHTML = `
    <table class="pt"><tbody>
      <tr><td class="lab"><b>Soleil ${esc(leg.dep)}</b></td><td>lever ${Z(cd?.rise)} · coucher ${Z(cd?.set)} · au décollage (${Z(t0)}) : ${phase(altitude(lat0, lon0, t0))}</td></tr>
      <tr><td class="lab"><b>Soleil ${esc(leg.dest)}</b></td><td>lever ${Z(ca?.rise)} · coucher ${Z(ca?.set)} · à l'arrivée (${Z(t0 + total * MIN)}) : ${phase(altitude(lat1, lon1, t0 + total * MIN))}</td></tr>
      <tr><td class="lab"><b>En vol</b></td><td>${events.length ? events.map(esc).join('<br>') : 'pas de changement jour / nuit pendant le vol'}</td></tr>
      <tr><td class="lab"><b>FIR traversées</b></td><td>${entries.filter((e) => e.id).map((e) => `${esc(e.id)} ${esc(e.name)} ≈ ${Z(t0 + e.min * MIN)}${logons.has(e.id) ? ' · CPDLC ' + esc(e.id) : ''}`).join('<br>')}</td></tr>
    </tbody></table>
    <p class="note">Heures = décollage + temps du log de nav. Limites de FIR indicatives (VATSpy, CC BY-SA 4.0), pas pour la navigation. Piste probable = meilleur vent de face sur le dernier vent du TAF utile ou du METAR.</p>`;
  document.getElementById('ifNow').textContent = `${Z(now)} · ${Math.round(offset)} min après le décollage`;
  return { leg, total };
}

function fitLeg() {
  const leg = legs()[legIdx];
  if (leg) map.fitBounds(L.latLngBounds(leg.navPts.map((p) => [p.lat, p.lon])).pad(0.25));
}

export async function openInflight(getBriefing) {
  const box = document.getElementById('inflight');
  brief = await getBriefing();
  if (!brief || brief.version !== 4 || !legs().length) {
    document.getElementById('ifEmpty').hidden = false; document.getElementById('ifMain').hidden = true; return;
  }
  document.getElementById('ifEmpty').hidden = true; document.getElementById('ifMain').hidden = false;
  await loadData();
  if (!map) { initMap(); map.on('zoomend', () => draw()); }
  const sel = document.getElementById('ifLeg');
  sel.innerHTML = legs().map((l, i) => `<option value="${i}">${esc(l.flight)} · ${esc(l.dep)} → ${esc(l.dest)}</option>`).join('');
  sel.value = String(Math.min(legIdx, legs().length - 1));
  const setTakeoff = () => {
    const leg = legs()[legIdx];
    const t = leg.etot ?? leg.std;
    takeoff = t; offset = 0;
    document.getElementById('ifTakeoff').value = new Date(t).toISOString().slice(11, 16);
  };
  if (takeoff == null) setTakeoff();
  const r = draw();
  const slider = document.getElementById('ifSlider');
  slider.max = Math.ceil(r.total); slider.value = offset;
  if (!box.dataset.bound) {
    box.dataset.bound = '1';
    sel.addEventListener('change', () => { legIdx = +sel.value; setTakeoff(); const x = draw(); slider.max = Math.ceil(x.total); slider.value = 0; fitLeg(); });
    document.getElementById('ifTakeoff').addEventListener('change', (e) => {
      const leg = legs()[legIdx]; const [h, m] = e.target.value.split(':').map(Number);
      const d = new Date(leg.etot ?? leg.std); d.setUTCHours(h, m, 0, 0); takeoff = d.getTime(); draw();
    });
    let raf = 0;
    slider.addEventListener('input', () => { offset = +slider.value; cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); });
    document.getElementById('ifOffline').addEventListener('click', downloadTiles);
  }
  setTimeout(() => { map.invalidateSize(); fitLeg(); }, 50);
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
