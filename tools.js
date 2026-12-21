// Onglet Tools : calculateur de vent effectif (vent de travers / face / arrière).
// La rose tourne avec le QFU (piste en haut), la flèche du vent se tire autour de la couronne.
// Limites réglables (travers gauche/droite, arrière) ; à gauche, les vents acceptables autour du vent actuel.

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
      <g class="wc-arrow"><path d="M${C} ${C - R - 6} l-20 -34 h11 v-46 h18 v46 h11 z" class="wc-arr"/><circle cx="${C}" cy="${C - R - 60}" r="34" fill="transparent" class="wc-grab"/></g>
    </g>
    <g class="wc-box">
      <path d="M${C - 50} ${C - 110} V${C + 92} H${C + 50} V${C - 110}" class="wc-lim"/>
      <text x="${C - 60}" y="${C + 6}" text-anchor="end" class="wc-limt" data-wc="xw">0</text>
      <text x="${C + 60}" y="${C + 6}" text-anchor="start" class="wc-limt" data-wc="xw">0</text>
      <text x="${C}" y="${C + 116}" text-anchor="middle" class="wc-limt" data-wc="tw">0</text>
      <rect x="${C - 24}" y="${C - 64}" width="48" height="122" rx="2" class="wc-rwy"/>
      <path d="M${C - 15} ${C - 50} v18 M${C + 15} ${C - 50} v18 M${C} ${C - 60} v40" class="wc-rwym"/>
      <text x="${C}" y="${C + 12}" text-anchor="middle" class="wc-rwyn">26</text>
      <path d="M${C - 18} ${C + 24} v24 M${C - 12} ${C + 24} v24 M${C - 6} ${C + 24} v24 M${C} ${C + 24} v24 M${C + 6} ${C + 24} v24 M${C + 12} ${C + 24} v24 M${C + 18} ${C + 24} v24" class="wc-rwym thin"/>
    </g>
  </svg>`;
}

function shell() {
  $('#tools').innerHTML = `<div class="tools-head"><h2>Vent effectif</h2><span class="muted">Calculateur de vent de travers</span></div>
  <div class="wc">
    <div class="wc-top">
      <ol class="wc-list"></ol>
      <div class="wc-read"><div class="wc-wind"></div><div class="wc-comp"></div></div>
    </div>
    <div class="wc-dial">${roseSvg()}</div>
    <div class="wc-ctrl">
      <label>Vent <input type="number" inputmode="numeric" class="wc-in" data-k="dir" min="0" max="360" step="10">°</label>
      <label>/ <input type="number" inputmode="numeric" class="wc-in" data-k="spd" min="0" max="99"> kt</label>
      <input type="range" class="wc-range" data-k="spd" min="0" max="60" step="1" aria-label="Force du vent">
    </div>
    <div class="wc-rwyline"><label>Rwy : <input type="number" inputmode="numeric" class="wc-in wc-big" data-k="rwy" min="0" max="360">°</label>
      <button class="wc-set" title="Limites" aria-label="Limites">⚙</button></div>
    <div class="wc-limits" hidden>
      <label>Travers max <input type="number" inputmode="numeric" class="wc-in" data-k="xw" min="0" max="60"> kt</label>
      <label>Arrière max <input type="number" inputmode="numeric" class="wc-in" data-k="tw" min="0" max="30"> kt</label>
      <p class="muted">Rappel A320 : 38 kt de travers démontrés (gusts inclus), 10 kt arrière en standard ; à adapter aux limitations Manex et à l'état de piste.</p>
    </div>
  </div>`;
  const root = $('#tools');
  root.addEventListener('input', (e) => {
    const k = e.target.dataset.k;
    if (!k || e.target.value === '') return;
    let v = +e.target.value;
    if (k === 'dir' || k === 'rwy') v = norm360(v);
    st[k] = Math.max(0, v);
    save(); draw(e.target);
  });
  $('.wc-set', root).onclick = () => { const l = $('.wc-limits', root); l.hidden = !l.hidden; };
  root.addEventListener('click', (e) => {
    const li = e.target.closest('[data-wdir]');
    if (li) { st.dir = +li.dataset.wdir; st.spd = Math.min(st.spd, +li.dataset.wmax); save(); draw(); }
  });
  // Tirer la flèche autour de la couronne (doigt ou souris).
  const svg = $('.wc-svg', root);
  let drag = false;
  const toDir = (ev) => {
    const b = svg.getBoundingClientRect();
    const x = ev.clientX - (b.left + b.width / 2), y = ev.clientY - (b.top + b.height / 2);
    const scr = (Math.atan2(x, -y) * 180) / Math.PI; // angle écran (0 = haut)
    st.dir = norm360(Math.round((scr + st.rwy) / 10) * 10); // direction dont vient le vent, par pas de 10°
    save(); draw();
  };
  svg.addEventListener('pointerdown', (ev) => {
    const b = svg.getBoundingClientRect();
    const r = Math.hypot(ev.clientX - (b.left + b.width / 2), ev.clientY - (b.top + b.height / 2)) / (b.width / 420);
    if (r < R - 50) return; // le centre (piste) ne capte pas le doigt
    drag = true; svg.setPointerCapture(ev.pointerId); toDir(ev); ev.preventDefault();
  });
  svg.addEventListener('pointermove', (ev) => drag && toDir(ev));
  svg.addEventListener('pointerup', () => { drag = false; });
  svg.addEventListener('pointercancel', () => { drag = false; });
}

function draw(except) {
  const root = $('#tools');
  root.querySelectorAll('.wc-in, .wc-range').forEach((i) => { if (i !== except) i.value = st[i.dataset.k] === 0 && i.dataset.k === 'dir' ? 360 : st[i.dataset.k]; });
  $('.wc-rose', root).setAttribute('transform', `rotate(${-st.rwy} ${C} ${C})`);
  $('.wc-arrow', root).setAttribute('transform', `rotate(${st.dir} ${C} ${C})`);
  $('.wc-rwyn', root).textContent = String(Math.round(st.rwy / 10) % 36 || 36).padStart(2, '0');
  root.querySelectorAll('[data-wc=xw]').forEach((t) => { t.textContent = st.xw; });
  $('[data-wc=tw]', root).textContent = st.tw;

  const { head, cross } = components(st.rwy, st.dir, st.spd);
  const over = Math.abs(cross) > st.xw + 1e-9 || -head > st.tw + 1e-9;
  const calm = st.spd === 0;
  $('.wc-wind', root).textContent = calm ? 'Calme' : `${pad3(st.dir)}/${String(st.spd).padStart(2, '0')}`;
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
    return `<li data-wdir="${dir || 360}" data-wmax="${Math.min(m, 99)}" class="${o === 0 ? 'cur' : ''}">${pad3(dir)}/${m > 99 ? '∞' : String(m).padStart(2, '0')}</li>`;
  }).join('');
}

let ready = false;
export function openTools() {
  if (!ready) { shell(); ready = true; }
  draw();
}
