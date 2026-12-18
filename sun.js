// Position du soleil (formules NOAA simplifiées, précision ≈ 1 min) : hauteur, lever, coucher, crépuscules.
const rad = Math.PI / 180;

export function subsolar(ts) {
  const d = ts / 864e5 + 2440587.5 - 2451545.0; // jours depuis J2000
  const g = (357.529 + 0.98560028 * d) * rad;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad;
  const e = (23.439 - 0.00000036 * d) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const decl = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  let lon = (ra / rad - gmst * 15) % 360;
  if (lon < -180) lon += 360; if (lon > 180) lon -= 360;
  return { lat: decl / rad, lon };
}

// Hauteur du soleil (degrés) vue d'un point à l'instant ts.
export function altitude(lat, lon, ts, s = subsolar(ts)) {
  const p = lat * rad, d = s.lat * rad, h = (lon - s.lon) * rad;
  return Math.asin(Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(h)) / rad;
}

// Heures (UTC ms) où la hauteur franchit `h` le jour donné, au pas d'une minute.
export function crossings(lat, lon, dayTs, h = -0.833) {
  const t0 = Date.UTC(new Date(dayTs).getUTCFullYear(), new Date(dayTs).getUTCMonth(), new Date(dayTs).getUTCDate());
  const out = { rise: null, set: null };
  let prev = altitude(lat, lon, t0) - h;
  for (let m = 1; m <= 1440; m++) {
    const t = t0 + m * 60e3, cur = altitude(lat, lon, t) - h;
    if (prev < 0 && cur >= 0 && !out.rise) out.rise = t;
    if (prev >= 0 && cur < 0 && !out.set) out.set = t;
    prev = cur;
  }
  return out;
}

export const phase = (alt) => (alt > -0.833 ? 'jour' : alt > -6 ? 'crépuscule civil' : alt > -12 ? 'crépuscule nautique' : alt > -18 ? 'crépuscule astronomique' : 'nuit');
