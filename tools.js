// Onglet Tools : calculateur de vent effectif (vent de travers / face / arrière).
// La rose tourne avec le QFU (piste en haut), la flèche du vent se tire autour de la couronne.
// Limites réglables (travers gauche/droite, arrière) ; à gauche, les vents acceptables autour du vent actuel.

import * as db from './db.js?v=0.12.15';
import { windOf, windPlan, withAtis, atisFor } from './rwy.js?v=0.12.15';

const $ = (s, r = document) => r.querySelector(s);
const ls = (k, d) => { const v = localStorage.getItem(k); return v == null ? d : +v; };
const st = {
  rwy: ls('wcRwy', 256), dir: ls('wcDir', 200), spd: ls('wcSpd', 18),
  xw: ls('wcXw', 38), tw: ls('wcTw', 10),
};
const save = () => Object.entries({ wcRwy: st.rwy, wcDir: st.dir, wcSpd: st.spd, wcXw: st.xw, wcTw: st.tw }).forEach(([k, v]) => localStorage.setItem(k, v));
const norm360 = (a) => ((Math.round(a) % 360) + 360) % 360;
const rad = (d) => (d * Math.PI) / 180;
const pad3 = (n) => String(norm360(n) || 360).padStart(3, '0');

// Composantes : cross > 0 = vent venant de la droite ; head > 0 = vent de face.
export function components(rwy, dir, spd) {
  const a = rad(dir - rwy);
  return { head: spd * Math.cos(a), cross: spd * Math.sin(a) };
}
// Vent max acceptable (kt) pour une direction donnée, d'après les limites travers et arrière.
export function maxWind(rwy, dir, xw, tw) {
  const a = rad(dir - rwy), s = Math.abs(Math.sin(a)), c = Math.cos(a);
  let m = s > 1e-6 ? xw / s : Infinity;
  if (c < -1e-6) m = Math.min(m, tw / -c);
  return Math.floor(m + 1e-9);
}

const C = 200, R = 160; // centre et rayon de la couronne (SVG 400×400)
const pt = (deg, r) => [C + r * Math.sin(rad(deg)), C - r * Math.cos(rad(deg))];

function roseSvg() {
  let ticks = '', labels = '';
  for (let d = 0; d < 360; d += 5) {
    const long = d % 30 === 0, mid = d % 10 === 0;
    const [x1, y1] = pt(d, R), [x2, y2] = pt(d, R + (long ? 14 : mid ? 10 : 6));
    ticks += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" class="wc-tick${long ? ' l' : ''}"/>`;
    if (long) { const [x, y] = pt(d, R + 30); labels += `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" transform="rotate(${d} ${x.toFixed(1)} ${y.toFixed(1)})" class="wc-lab">${String(d / 10 || 36).padStart(2, '0')}</text>`; }
  }
  return `<svg viewBox="-10 -10 420 420" class="wc-svg" role="img" aria-label="Rose des vents">
    <g class="wc-rose">
      <circle cx="${C}" cy="${C}" r="${R}" class="wc-ring"/>${ticks}${labels}
      <path class="wc-arc" d=""/>
      <g class="wc-arrow"><path d="" class="wc-arr"/></g>
    </g>
    <g class="wc-box">
      <path d="M${C - 50} ${C - 110} V${C + 92} H${C + 50} V${C - 110}" class="wc-lim"/>
      <text x="${C - 60}" y="${C + 6}" text-anchor="end" class="wc-limt" data-wc="xw" data-edit="xw">0</text>
      <text x="${C + 60}" y="${C + 6}" text-anchor="start" class="wc-limt" data-wc="xw" data-edit="xw">0</text>
      <text x="${C}" y="${C + 116}" text-anchor="middle" class="wc-limt" data-wc="tw" data-edit="tw">0</text>
      <rect x="${C - 24}" y="${C - 64}" width="48" height="122" rx="2" class="wc-rwy"/>
      <path d="M${C - 15} ${C - 50} v18 M${C + 15} ${C - 50} v18 M${C} ${C - 60} v40" class="wc-rwym"/>
      <text x="${C}" y="${C - 4}" text-anchor="middle" class="wc-qfut">QFU</text><text x="${C}" y="${C + 16}" text-anchor="middle" class="wc-rwyn">26</text>
      <path d="M${C - 18} ${C + 24} v24 M${C - 12} ${C + 24} v24 M${C - 6} ${C + 24} v24 M${C} ${C + 24} v24 M${C + 6} ${C + 24} v24 M${C + 12} ${C + 24} v24 M${C + 18} ${C + 24} v24" class="wc-rwym thin"/>
    </g>
  </svg>`;
}

function shell() {
  $('#tools').innerHTML = `<div class="tl-wrap">
  <div class="tl-nav"><button data-tool="wind" class="on">Wind</button><button data-tool="hot">HOT</button><button data-tool="cold">Temp</button></div>
  <div class="tl-body">
  <div class="tl-panel" data-panel="wind">
  <div class="wc-pre" hidden><div class="wc-chips"></div><div class="wc-src"></div></div>
  <div class="wc">
    <div class="wc-top">
      <div><div class="wc-lh"></div><ol class="wc-list"></ol></div>
      <div class="wc-read"><div class="wc-wind"><input type="number" inputmode="numeric" class="wc-in wc-bigin" data-k="dir" min="0" max="360" step="10" aria-label="Direction du vent">/<input type="number" inputmode="numeric" class="wc-in wc-bigin" data-k="spd" min="0" max="99" aria-label="Force du vent"></div><div class="wc-comp"></div></div>
    </div>
    <div class="wc-dial">${roseSvg()}</div>
    <div class="wc-rwyline"><span>QFU <b class="wc-rwyv"></b>°</span></div>
    <div class="wc-limits">
      <label>XWind max <input type="number" inputmode="numeric" class="wc-in wc-lim-in" data-k="xw" min="0" max="60"></label>
      <label>TL max <input type="number" inputmode="numeric" class="wc-in wc-lim-in" data-k="tw" min="0" max="30"></label>
    </div>
  </div>
  </div>
  <div class="tl-panel" data-panel="hot" hidden><div class="hot">
    <div class="hot-h">Fluide <span class="hot-doc"></span></div>
    <div class="hot-fl"></div>
    <div class="hot-h">Chrono</div>
    <div class="hot-ch">
      <label>Début (Z) <input type="time" class="hot-in" data-h="start"></label>
      <label>HOT <input type="text" inputmode="numeric" placeholder="h:mm" class="hot-in" data-h="max"></label>
      <button class="hot-now">Maintenant</button>
    </div>
    <div class="hot-out"></div>
  </div></div>
  <div class="tl-panel" data-panel="cold" hidden><div class="hot-soon"><h2>Temp</h2><p>Correction d'altitude par temps froid : à venir, sur le modèle de Lido.</p></div></div>
  </div></div>`;
  const root = $('#tools');
  root.addEventListener('input', (e) => {
    const k = e.target.dataset.k;
    if (!k || e.target.value === '') return;
    let v = +e.target.value;
    if (k === 'dir' || k === 'rwy') v = norm360(v);
    if (k === 'spd') v = Math.min(99, v);
    st[k] = Math.max(0, v);
    save(); draw(e.target);
  });
  root.addEventListener('click', (e) => {
    const tb = e.target.closest('[data-tool]');
    if (tb) { showTool(tb.dataset.tool); return; }
    const pc = e.target.closest('[data-pre]');
    if (pc) { applyPreset(+pc.dataset.pre); return; }
    const ed = e.target.closest('[data-edit]');
    if (ed) { const i = $(`.wc-limits [data-k="${ed.dataset.edit}"]`, root); i.focus(); i.select?.(); return; }
    const li = e.target.closest('[data-wdir]');
    if (li) { st.dir = +li.dataset.wdir; st.spd = Math.min(st.spd, +li.dataset.wmax); save(); draw(); }
  });
  // Couronne : on la tourne pour le QFU. Flèche : sa pointe suit le doigt (angle = direction du vent,
  // distance au bord vers le centre = force, de 0 au bord à 50 kt au centre).
  const svg = $('.wc-svg', root);
  let drag = null;
  const geo = (ev) => {
    const b = svg.getBoundingClientRect(), k = 420 / b.width;
    const x = (ev.clientX - (b.left + b.width / 2)) * k, y = (ev.clientY - (b.top + b.height / 2)) * k;
    return { r: Math.hypot(x, y), a: (Math.atan2(x, -y) * 180) / Math.PI };
  };
  // Position du doigt dans le repère de la flèche : « along » = rayon le long de l'axe, « perp » = écart latéral.
  const inArrow = (g) => {
    const d = rad(g.a - (st.dir - st.rwy));
    return { along: g.r * Math.cos(d), perp: Math.abs(g.r * Math.sin(d)) };
  };
  svg.addEventListener('pointerdown', (ev) => {
    const g = geo(ev), q = inArrow(g), t = tipR();
    const onArrow = q.perp < 30 && q.along > t - 14 && q.along < R + 60;
    if (onArrow) drag = { head: q.along < t + 42, x0: ev.clientX, y0: ev.clientY, live: false };
    else if (g.r > R - 26 && g.r < R + 60) drag = { ring: true, a0: g.a, rwy0: st.rwy };
    else return; // ailleurs dans le cercle : rien ne bouge
    svg.setPointerCapture(ev.pointerId); ev.preventDefault();
  });
  const move = (ev) => {
    if (!drag) return;
    const g = geo(ev);
    if (drag.ring) { st.rwy = norm360(drag.rwy0 - (g.a - drag.a0)); save(); draw(); return; }
    // Petite zone morte : un simple toucher ne déplace pas la flèche.
    if (!drag.live && Math.hypot(ev.clientX - drag.x0, ev.clientY - drag.y0) < 8) return;
    drag.live = true;
    st.dir = norm360(Math.round((g.a + st.rwy) / 10) * 10);
    if (drag.head) st.spd = Math.max(0, Math.min(MAXK, Math.round(((R - g.r) / R) * MAXK)));
    save(); draw();
  };
  svg.addEventListener('pointermove', move);
  svg.addEventListener('pointerup', () => { drag = null; });
  svg.addEventListener('pointercancel', () => { drag = null; });
}
const MAXK = 65;
const tipR = () => R - (Math.min(st.spd, MAXK) / MAXK) * R;

function draw(except) {
  const root = $('#tools');
  root.querySelectorAll('.wc-in, .wc-range').forEach((i) => { if (i !== except) i.value = st[i.dataset.k] === 0 && i.dataset.k === 'dir' ? 360 : st[i.dataset.k]; });
  $('.wc-rose', root).setAttribute('transform', `rotate(${-st.rwy} ${C} ${C})`);
  $('.wc-arrow', root).setAttribute('transform', `rotate(${st.dir} ${C} ${C})`);
  { const t = C - tipR(), tail = C - R - 46, w = 11, hw = 22, hl = 30;
    const neck = t - hl; // tête de 30 vers l'extérieur
    $('.wc-arr', root).setAttribute('d', `M${C} ${t} L${C - hw} ${t - hl} H${C - w} V${tail} H${C + w} V${t - hl} H${C + hw} Z`.replace(`V${t - hl} H${C + hw}`, `V${neck} H${C + hw}`)); }
  $('.wc-rwyv', root).textContent = pad3(st.rwy);
  $('.wc-rwyn', root).textContent = String(Math.round(st.rwy / 10) % 36 || 36).padStart(2, '0');
  root.querySelectorAll('[data-wc=xw]').forEach((t) => { t.textContent = st.xw; });
  $('[data-wc=tw]', root).textContent = st.tw;

  const { head, cross } = components(st.rwy, st.dir, st.spd);
  const over = Math.abs(cross) > st.xw + 1e-9 || -head > st.tw + 1e-9;
  const calm = st.spd === 0;
  const xc = Math.round(Math.abs(cross)), hc = Math.round(Math.abs(head));
  $('.wc-comp', root).innerHTML = calm ? '<span>X : 00</span><span>H : 00</span>'
    : `<span class="${Math.abs(cross) > st.xw ? 'bad' : ''}">${cross < -0.5 ? 'L' : cross > 0.5 ? 'R' : 'X'} : ${String(xc).padStart(2, '0')}</span>`
    + `<span class="${-head > st.tw ? 'bad' : ''}">${head < -0.5 ? 'T' : 'H'} : ${String(hc).padStart(2, '0')}</span>`;
  root.querySelector('.wc').classList.toggle('over', over);

  // Arc rouge : directions où la force actuelle dépasse les limites.
  let d = '';
  if (st.spd > 0) {
    let start = null;
    for (let a = 0; a <= 360; a++) {
      const bad = a < 360 && maxWind(st.rwy, st.rwy + a, st.xw, st.tw) < st.spd;
      if (bad && start == null) start = a;
      if (!bad && start != null) {
        const [x1, y1] = pt(st.rwy + start, R - 12), [x2, y2] = pt(st.rwy + a - 1, R - 12);
        d += `M${x1.toFixed(1)} ${y1.toFixed(1)} A${R - 12} ${R - 12} 0 ${a - 1 - start > 180 ? 1 : 0} 1 ${x2.toFixed(1)} ${y2.toFixed(1)} `;
        start = null;
      }
    }
  }
  $('.wc-arc', root).setAttribute('d', d);

  // Vents acceptables : la direction actuelle ±30° par pas de 10°, avec la force max dans les limites.
  const base = Math.round(st.dir / 10) * 10;
  $('.wc-list', root).innerHTML = [30, 20, 10, 0, -10, -20, -30].map((o) => {
    const dir = norm360(base + o), m = maxWind(st.rwy, dir, st.xw, st.tw);
    const mm = Math.min(m, MAXK); // vent max autorisé : 65 kt dans tous les cas
    return `<li data-wdir="${dir || 360}" data-wmax="${mm}" class="${o === 0 ? (st.spd > mm ? 'cur bad' : 'cur') : ''}">${pad3(dir)}/${String(mm).padStart(2, '0')}</li>`;
  }).join('');
  $('.wc-lh', root).textContent = `Vent max autorisé (${st.xw}/${st.tw} kt)`;
}

// ---------------------------------------------------------------- HOT
// Les valeurs restent celles du document officiel « Tableaux HOT » importé dans la Bibliothèque (jamais dans le dépôt) :
// on ouvre la page du fluide choisi, puis le chrono décompte à partir du début du traitement et du HOT lu.
export const FLUIDS = [
  ['Givre actif', /TABLE HOT EN CONDITION DE GIVRE ACTIF/],
  ['Type I', /^\s*TYPE 1\s*$/m],
  ['Type II', /TYPE 2\s*:\s*G[ÉE]N[ÉE]RALIT[ÉE]/],
  ['Kilfrost ABC-K Plus', /TYPE 2\s*:\s*KILFROST ABC-K PLUS/],
  ['Polar Guard II', /TYPE 2\s*:\s*CRYOTECH POLAR GUARD II/],
  ['Ecowing AD-2', /TYPE 2\s*:\s*ABAX ECOWING AD-2/],
  ['Safewing MP II Flight', /TYPE 2\s*:\s*CLARIANT SAFEWING MP II FLIGHT/],
  ['Type IV', /TYPE 4\s*:\s*G[ÉE]N[ÉE]RALIT[ÉE]/],
  ['Ecowing AD-49', /TYPE 4\s*:\s*ABAX ECOWING AD-49/],
  ['MP IV Launch', /TYPE 4\s*:\s*CLARIANT SAFEWING MP IV LAUNCH\s*$/m],
  ['MP IV Launch Plus', /TYPE 4\s*:\s*CLARIANT SAFEWING MP IV LAUNCH PLUS/],
  ['Kilfrost ABC-S Plus', /TYPE 4\s*:\s*KILFROST ABC-S PLUS/],
];
async function hotDoc() {
  const docs = await db.listDocs().catch(() => []);
  return docs.find((d) => /tableaux\s*hot|holdover|hold\s*over/i.test(d.name)) || null;
}
export async function hotPage(doc, re) {
  // Page de la table : celle où le titre est suivi de « Ident: » (les sommaires n'en ont pas).
  for (let n = 1; n <= (doc.pages || 80); n++) {
    const t = (await db.pageText(doc.id, n)).toUpperCase();
    if (!t && n > (doc.pages || 0)) break;
    const m = re.exec(t);
    if (m && /IDENT\s*:/.test(t.slice(m.index, m.index + m[0].length + 40))) return n;
  }
  return 1;
}
const parseHm = (v) => { const m = /^(\d{1,2})[:h.]?(\d{2})$/.exec(String(v || '').trim()); return m ? (+m[1] * 60 + +m[2]) : null; };
let hotTimer = null;
function hotTick() {
  const out = $('#tools .hot-out');
  if (!out) return;
  const start = localStorage.getItem('hotStart'), max = parseHm(localStorage.getItem('hotMax'));
  if (!start || max == null) { out.innerHTML = ''; return; }
  const [h, m] = start.split(':').map(Number);
  const now = new Date();
  let t0 = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), h, m);
  if (t0 - now > 12 * 3600e3) t0 -= 86400e3;
  const end = t0 + max * 60e3, left = Math.round((end - now) / 1000);
  const a = Math.abs(left), txt = `${left < 0 ? '−' : ''}${Math.floor(a / 3600)}:${String(Math.floor(a / 60) % 60).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
  out.className = 'hot-out' + (left < 0 ? ' bad' : left < 300 ? ' warn' : '');
  out.innerHTML = `<div class="hot-left">${txt}</div><div>Fin du HOT <b>${new Date(end).toISOString().slice(11, 16)}Z</b></div>`;
}
async function hotInit() {
  const root = $('#tools .hot');
  $('.hot-fl', root).innerHTML = FLUIDS.map(([n], i) => `<button data-fluid="${i}">${n}</button>`).join('');
  const doc = await hotDoc();
  $('.hot-doc', root).textContent = doc ? '· ' + doc.name.replace(/\.pdf$/i, '').replace(/^.*?Tableaux/i, 'Tableaux') : '· importer « Tableaux HOT » dans la Bibliothèque';
  $('.hot-doc', root).classList.toggle('ok', !!doc);
  root.querySelectorAll('.hot-in').forEach((i) => { i.value = localStorage.getItem(i.dataset.h === 'start' ? 'hotStart' : 'hotMax') || ''; });
  root.addEventListener('click', async (e) => {
    const f = e.target.closest('[data-fluid]');
    if (f) {
      const d = await hotDoc();
      if (!d) return;
      const page = await hotPage(d, FLUIDS[+f.dataset.fluid][1]);
      const { openViewer } = await import('./viewer.js?v=0.12.15');
      openViewer(await db.getBlob(d.id), d.name, { page });
      return;
    }
    if (e.target.closest('.hot-now')) {
      const v = new Date().toISOString().slice(11, 16);
      $('[data-h=start]', root).value = v; localStorage.setItem('hotStart', v); hotTick();
    }
  });
  root.addEventListener('input', (e) => {
    const k = e.target.dataset.h;
    if (k) { localStorage.setItem(k === 'start' ? 'hotStart' : 'hotMax', e.target.value); hotTick(); }
  });
  hotTick();
  hotTimer ||= setInterval(hotTick, 1000);
}

function showTool(t) {
  localStorage.setItem('toolTab', t);
  document.querySelectorAll('#tools [data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
  document.querySelectorAll('#tools [data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== t; });
}

// ---------------------------------------------------------------- Pré-réglage depuis le dernier briefing
// Pour chaque terrain du vol (départ, arrivée) : piste prévue (ATIS collé > piste calculée) et vent attendu
// (ATIS collé < 3 h, sinon METAR si on est dans la fenêtre, sinon vent prévu du TAF sur la fenêtre).
let presets = [], cur = -1;
const MIN = 60e3, hm = (t) => new Date(t).toISOString().slice(11, 16);
export function atisWind(txt) {
  const t = String(txt || '').toUpperCase();
  const w = windOf(t);
  if (w) return w;
  const m = /\bWIND\s*:?\s*(\d{3}|VRB|VARIABLE)\s*(?:DEG(?:REES?)?)?\s*[\/,]?\s*(\d{1,2})\s*(?:KT|KTS|KNOTS?)(?:[^.]{0,20}?(?:GUSTS?|MAX(?:IMUM)?)\s*(\d{2})\s*(?:KT|KTS|KNOTS?))?/.exec(t);
  return m ? { dir: /^\d/.test(m[1]) ? +m[1] : null, kt: +m[2], gust: m[3] ? +m[3] : null } : null;
}
const wTxt = (w) => (w.dir == null ? 'VRB' : String(w.dir).padStart(3, '0')) + '/' + String(w.kt).padStart(2, '0') + (w.gust ? 'G' + w.gust : '');

let apData = null;
async function buildPresets() {
  const b = await db.kvGet('lastBriefing').catch(() => null);
  if (!b || b.version !== 4 || !b.wxByLeg) return [];
  apData ||= await fetch('data/ap.json').then((r) => r.json()).catch(() => null);
  const now = Date.now(), out = [];
  for (const l of b.legs || []) {
    const W = b.wxByLeg[l.flight] || {};
    for (const [w, dep] of [[W.dep, true], [W.dest, false]]) {
      if (!w?.ad) continue;
      const plan = withAtis(w.ad, w.plan || (dep && l.depRwy ? { rwy: l.depRwy } : null), dep);
      const id = plan?.rwy;
      if (!id) continue;
      const r = (apData?.[w.ad]?.[5] || []).find(([x]) => x === id);
      const hdg = r ? r[1] : (+id.slice(0, 2) * 10);
      const at = atisFor(w.ad), aw = at && atisWind(at.txt);
      let wind = null, src = '';
      if (aw) { wind = aw; src = 'ATIS'; }
      else if (w.metar && w.from && now > w.from - 60 * MIN && now < (w.to || w.from) + 30 * MIN) { wind = windOf(w.metar); src = 'METAR'; }
      if (!wind) { wind = windPlan(w.tafWin) || windOf(w.taf); src = wind ? `TAF [${hm(w.from)}–${hm(w.to)}Z]` : ''; }
      if (!wind && w.metar) { wind = windOf(w.metar); src = 'METAR'; }
      out.push({ key: `${b.createdAt}|${l.flight}|${dep ? 'D' : 'A'}`, ad: w.ad, dep, rwy: id, hdg, wind, src, end: w.to || w.from || 0 });
    }
  }
  return out;
}
function applyPreset(i, quiet) {
  const p = presets[i];
  if (!p) return;
  cur = i;
  st.rwy = norm360(p.hdg) || 360;
  if (p.wind) {
    if (p.wind.dir != null) st.dir = norm360(Math.round(p.wind.dir / 10) * 10) || 360;
    st.spd = Math.min(99, p.wind.gust || p.wind.kt); // rafale prise en compte pour les limites
  }
  if (!quiet) localStorage.setItem('wcAuto', p.key);
  save(); renderPresets(); draw();
}
function renderPresets() {
  const box = $('#tools .wc-pre');
  if (!box) return;
  box.hidden = !presets.length;
  $('.wc-chips', box).innerHTML = presets.map((p, i) => `<button data-pre="${i}" class="${i === cur ? 'on' : ''}"><b>${p.ad}</b> ${p.rwy}<small>${p.dep ? 'DEP' : 'ARR'}</small></button>`).join('');
  const p = presets[cur];
  $('.wc-src', box).textContent = p ? (p.wind ? `Vent ${p.src} : ${wTxt(p.wind)}` : 'Vent non trouvé') : '';
}

let ready = false;
export async function openTools() {
  if (!ready) { shell(); ready = true; showTool(localStorage.getItem('toolTab') || 'wind'); hotInit(); }
  draw();
  presets = await buildPresets();
  cur = -1;
  if (!presets.length) { renderPresets(); return; }
  // Terrain par défaut : le prochain dont la fenêtre n'est pas passée, sinon la première arrivée.
  const now = Date.now();
  let def = presets.findIndex((p) => p.end > now - 30 * MIN);
  if (def < 0) def = Math.max(0, presets.findIndex((p) => !p.dep));
  // On applique automatiquement une seule fois par terrain et par briefing ; les réglages à la main restent.
  if (localStorage.getItem('wcAuto') !== presets[def].key) applyPreset(def);
  else { cur = def; renderPresets(); }
}
