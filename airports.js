// Coordonnées approchées (degrés décimaux) des terrains du réseau et des terrains en route courants.
// Sert à estimer l'heure de passage par le travers d'un terrain en route (précision : quelques minutes).
export const AP = {
  LFPO: [48.72, 2.38], LFPG: [49.01, 2.55], LFOB: [49.45, 2.11], LFQQ: [50.56, 3.09], LFRS: [47.16, -1.61], LFRN: [48.07, -1.73],
  LFBD: [44.83, -0.72], LFBO: [43.63, 1.37], LFML: [43.44, 5.22], LFMN: [43.66, 7.22], LFLL: [45.73, 5.08], LFSB: [47.59, 7.53],
  LFST: [48.54, 7.63], LFLX: [46.86, 1.72], LFMT: [43.58, 3.96], LFMP: [42.74, 2.87], LFBZ: [43.47, -1.52], LFBP: [43.38, -0.42],
  LFKJ: [41.92, 8.80], LFKB: [42.55, 9.48], LFKF: [41.50, 9.10], LFKC: [42.53, 8.79], LFLB: [45.64, 5.88], LFLS: [45.36, 5.33],
  LFRB: [48.45, -4.42], LFOK: [48.78, 4.18], LFJL: [48.98, 6.25], LFGJ: [47.04, 5.43], LFLC: [45.79, 3.17], LFBH: [46.18, -1.20],
  LFRK: [49.17, -0.45], LFOH: [49.53, 0.09], LFRG: [49.37, 0.15], LFMK: [43.22, 2.31], LFTW: [43.76, 4.42], LFTH: [43.10, 6.15],
  LSGG: [46.24, 6.11], LSZH: [47.46, 8.55], LSZB: [46.91, 7.50], LSZA: [46.00, 8.91],
  EBBR: [50.90, 4.48], EBLG: [50.64, 5.44], EBCI: [50.46, 4.45], EHAM: [52.31, 4.76], EHRD: [51.96, 4.44], EHEH: [51.45, 5.37], ELLX: [49.63, 6.21],
  EDDF: [50.03, 8.57], EDDM: [48.35, 11.79], EDDS: [48.69, 9.22], EDDK: [50.87, 7.14], EDDL: [51.29, 6.77], EDDB: [52.36, 13.50], EDDH: [53.63, 9.99],
  EGLL: [51.47, -0.46], EGKK: [51.15, -0.19], EGSS: [51.89, 0.24], EGJJ: [49.21, -2.20], EIDW: [53.42, -6.27],
  LIMC: [45.63, 8.72], LIML: [45.45, 9.28], LIME: [45.67, 9.70], LIMF: [45.20, 7.65], LIMJ: [44.41, 8.84], LIPZ: [45.51, 12.35],
  LIPE: [44.53, 11.30], LIPX: [45.40, 10.89], LIPQ: [45.83, 13.47], LIPH: [45.65, 12.19], LIRP: [43.68, 10.39], LIRQ: [43.81, 11.20],
  LIRF: [41.80, 12.25], LIRA: [41.80, 12.59], LIRN: [40.88, 14.29], LIBD: [41.14, 16.76], LIBR: [40.66, 17.95], LIBP: [42.43, 14.18],
  LICC: [37.47, 15.07], LICB: [36.99, 14.61], LICJ: [38.18, 13.10], LICT: [37.91, 12.49], LICA: [38.91, 16.24], LICR: [38.07, 15.65],
  LIEA: [40.63, 8.29], LIEE: [39.25, 9.06], LIEO: [40.90, 9.52], LMML: [35.86, 14.48],
  LEMD: [40.47, -3.56], LEBL: [41.30, 2.08], LEPA: [39.55, 2.74], LEIB: [38.87, 1.37], LEMH: [39.86, 4.22], LEVC: [39.49, -0.48],
  LEAL: [38.28, -0.56], LEMG: [36.67, -4.50], LEZL: [37.42, -5.89], LEGR: [37.19, -3.78], LEBB: [43.30, -2.91], LEGE: [41.90, 2.76],
  LERS: [41.15, 1.17], LEZG: [41.67, -1.04], LEST: [42.90, -8.42], LEVX: [42.23, -8.63], LEAM: [36.84, -2.37], LEMI: [37.80, -1.13],
  GCLP: [27.93, -15.39], GCTS: [28.04, -16.57], GCXO: [28.48, -16.34], GCRR: [28.95, -13.61], GCFV: [28.45, -13.86], GCLA: [28.63, -17.76],
  LPPT: [38.77, -9.13], LPPR: [41.24, -8.68], LPFR: [37.01, -7.97], LPMA: [32.70, -16.77], LPPD: [37.74, -25.70],
  GMMN: [33.37, -7.59], GMMX: [31.61, -8.04], GMAD: [30.33, -9.41], GMFF: [33.93, -4.98], GMTT: [35.73, -5.92], GMME: [34.05, -6.75],
  GMFO: [34.79, -1.92], GMMW: [34.99, -3.03], GMTA: [35.18, -3.84], GMMZ: [30.94, -6.91], GMML: [27.15, -13.22],
  DTTA: [36.85, 10.23], DTMB: [35.76, 10.75], DTTJ: [33.88, 10.78], DTNH: [36.08, 10.44], DTTX: [34.72, 10.69], DTTZ: [33.94, 8.11],
  DAAG: [36.69, 3.22], DAON: [35.62, -0.62], DABC: [36.28, 6.62], DABB: [36.82, 7.81],
  HEGN: [27.18, 33.80], HESH: [27.98, 34.39], HECA: [30.12, 31.41], HEMA: [25.56, 34.58], HELX: [25.67, 32.71],
  LGAV: [37.94, 23.94], LGTS: [40.52, 22.97], LGIR: [35.34, 25.18], LGKR: [39.60, 19.91], LGRP: [36.41, 28.09], LGSR: [36.40, 25.48],
  LGMK: [37.44, 25.35], LGKO: [36.79, 27.09], LGZA: [37.75, 20.88], LGCH: [35.53, 24.15], LGKF: [38.12, 20.50], LGPZ: [38.93, 20.77],
  LTFM: [41.26, 28.74], LTBA: [40.98, 28.82], LTAI: [36.90, 30.80], LTBJ: [38.29, 27.16], LTFE: [37.25, 27.66], LTBS: [36.71, 28.79],
  LCLK: [34.88, 33.62], LCPH: [34.72, 32.49], OLBA: [33.82, 35.49], OJAI: [31.72, 35.99], OJAQ: [29.61, 35.02], LLBG: [32.01, 34.89],
  LDDU: [42.56, 18.27], LDSP: [43.54, 16.30], LDZA: [45.74, 16.07], LDPL: [44.89, 13.92], LDZD: [44.11, 15.35], LYTV: [42.40, 18.72], LYPG: [42.36, 19.25],
  LWSK: [41.96, 21.62], LATI: [41.41, 19.72], LQSA: [43.82, 18.33], LJLJ: [46.22, 14.46], LOWW: [48.11, 16.57], LKPR: [50.10, 14.26],
  LHBP: [47.44, 19.26], LBSF: [42.70, 23.41], LBBG: [42.57, 27.52], LBWN: [43.23, 27.83], LROP: [44.57, 26.09], EPWA: [52.17, 20.97], EPKK: [50.08, 19.78],
  EKCH: [55.62, 12.66], ENGM: [60.20, 11.08], ESSA: [59.65, 17.92], EFHK: [60.32, 24.96], BIKF: [63.99, -22.61],
  GVAC: [16.74, -22.95], GVBA: [16.14, -22.89], OMDB: [25.25, 55.36], OTHH: [25.27, 51.61], HEBA: [30.92, 29.70],
};

const R = 3440.065; // NM
const rad = (d) => d * Math.PI / 180;
export function distNm(a, b) {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Point de la route le plus proche du terrain : segment, fraction, distance, temps cumulé interpolé.
export function abeam(icao, pts, tte, known = {}) {
  const c = known[icao] || (AP[icao] ? { lat: AP[icao][0], lon: AP[icao][1] } : null);
  if (!c || pts.length < 2) return null;
  let best = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    // Projection plane locale (suffisant pour quelques centaines de NM).
    const k = Math.cos(rad((a.lat + b.lat) / 2));
    const ax = a.lon * k, ay = a.lat, bx = b.lon * k, by = b.lat, px = c.lon * k, py = c.lat;
    const L2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1e-9;
    const f = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / L2));
    const q = { lat: a.lat + f * (b.lat - a.lat), lon: a.lon + f * (b.lon - a.lon) };
    const d = distNm(q, c);
    if (!best || d < best.d) best = { i, f, d };
  }
  const t = (id, i) => (i === 0 ? 0 : tte[id] ?? null);
  const ta = t(pts[best.i].id, best.i), tb = t(pts[best.i + 1].id, best.i + 1);
  const min = ta != null && tb != null ? ta + best.f * (tb - ta) : null;
  const atStart = best.i === 0 && best.f === 0;
  const atEnd = best.i === pts.length - 2 && best.f === 1;
  return { distNm: Math.round(best.d), min, atStart, atEnd };
}
