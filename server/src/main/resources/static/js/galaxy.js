// The observable universe beyond Known Space: the Milky Way model and famous deep-sky objects.
// Everything here can be looked at, never reached. Coordinates: heliocentric equatorial light years
// (x → RA 0h, y → RA 6h, z → north celestial pole), the same frame as the star catalog.
import { rng } from './astro.js';

const RAD = Math.PI / 180;
/** Sun–Galactic-centre distance (GRAVITY Collaboration 2019, 8.178 kpc) and height above the plane (Bennett & Bovy 2019). */
export const R0_LY = 26670;
export const Z_SUN_LY = 68;
const KPC = 3261.56;

// J2000 equatorial → galactic rotation (Hipparcos introduction, ESA 1997); equatorial = Rᵀ · galactic
const R = [
  [-0.0548755604, -0.8734370902, -0.4838350155],
  [0.4941094279, -0.4448296300, 0.7469822445],
  [-0.8676661490, -0.1980763734, 0.4559837762],
];
export const galToEq = ([x, y, z]) => [R[0][0] * x + R[1][0] * y + R[2][0] * z, R[0][1] * x + R[1][1] * y + R[2][1] * z, R[0][2] * x + R[1][2] * y + R[2][2] * z];
export const eqToGal = ([x, y, z]) => [R[0][0] * x + R[0][1] * y + R[0][2] * z, R[1][0] * x + R[1][1] * y + R[1][2] * z, R[2][0] * x + R[2][1] * y + R[2][2] * z];
export const raDecToEq = (raDeg, decDeg, d = 1) => [d * Math.cos(decDeg * RAD) * Math.cos(raDeg * RAD), d * Math.cos(decDeg * RAD) * Math.sin(raDeg * RAD), d * Math.sin(decDeg * RAD)];

/**
 * Spiral arms fitted to maser parallaxes — Reid et al. 2019, ApJ 885, 131, Table 2:
 * ln(R / R_kink) = −(β − β_kink) · tan ψ, β = Galactocentric azimuth (0 toward the Sun, increasing with rotation).
 * [key, β_min, β_max (measured span), β_kink, R_kink kpc, ψ< , ψ> , width kpc]
 */
export const ARMS = [
  ['normaOuter', -6, 54, 18, 4.46, -1.0, 19.5, 0.14],
  ['scutumCentaurus', 0, 104, 23, 4.91, 14.1, 12.1, 0.23],
  ['sagittariusCarina', 2, 97, 24, 6.04, 17.1, 1.0, 0.27],
  ['local', -8, 34, 9, 8.26, 11.4, 11.4, 0.31],
  ['perseus', -23, 115, 40, 8.87, 10.3, 8.7, 0.35],
  ['outer', -16, 71, 18, 12.24, 3.0, 9.4, 0.65],
];
function armR(a, beta) {
  const [, , , bk, Rk, p1, p2] = a;
  const psi = (beta < bk ? p1 : p2) * RAD;
  return Rk * Math.exp(-(beta - bk) * RAD * Math.tan(psi));
}
/**
 * The arms over their whole length. The fits above only cover our side of the Galaxy, so the rest follows what the same
 * paper says about it (sections 3.2 and 8.1, appendix A); it is an extrapolation and is drawn fainter:
 *  - Norma starts at the near end of the bar, keeps a pitch near zero up to its tangency at l ≈ 328°, then winds round the
 *    far side and becomes the Outer arm;
 *  - Scutum–Centaurus goes on at ≈ 14° through G007.47+00.05 beyond the centre (R ≈ 12.4 kpc, Sanna et al. 2017) as the
 *    Outer Scutum–Centaurus arm;
 *  - Sagittarius–Carina comes from the far end of the bar near (X, Y) = (−3, −3) kpc and leaves its tangency at 10°;
 *  - Perseus may start near (−3.5, −0.5) kpc and goes on at 9°. The point at β = 225° is ours: it keeps Perseus outside
 *    Sagittarius, as the arms must not cross. The Local arm is only a short segment.
 * path: [β, R kpc, width kpc], outward = decreasing β, log-spiral between points. seen: spans with measured parallaxes.
 */
const fit = (key, beta) => armR(ARMS.find((a) => a[0] === key), beta);
const wind = (R0, deg, psi) => R0 * Math.exp(deg * RAD * Math.tan(psi * RAD));
const PATHS = [
  { seen: [[-6, 54], [-376, -289]], path: [[54, fit('normaOuter', 54), 0.14], [18, 4.46, 0.14], [-58, fit('normaOuter', -58), 0.18], [-289, fit('outer', 71), 0.55], [-342, 12.24, 0.65], [-440, fit('outer', -80), 0.7]] },
  { seen: [[0, 104]], path: [[112, fit('scutumCentaurus', 112), 0.2], [23, 4.91, 0.23], [-36, fit('scutumCentaurus', -36), 0.29], [-192.4, 12.36, 0.49], [-267, wind(12.36, 74.6, 13.8), 0.62]] },
  { seen: [[2, 97]], path: [[225, 4.24, 0.2], [97, fit('sagittariusCarina', 97), 0.27], [24, 6.04, 0.27], [-33, fit('sagittariusCarina', -33), 0.35], [-200, wind(fit('sagittariusCarina', -33), 167, 10), 0.5]] },
  { seen: [[-23, 115]], path: [[262, 3.54, 0.2], [225, 4.9, 0.22], [115, fit('perseus', 115), 0.3], [40, 8.87, 0.35], [-23, fit('perseus', -23), 0.42], [-170, wind(fit('perseus', -23), 147, 9), 0.6]] },
  { seen: [[-8, 34]], path: [[59, fit('local', 59), 0.31], [9, 8.26, 0.31], [-33, fit('local', -33), 0.31]] },
];
/** [R kpc, width kpc] of a path at azimuth β. */
export function armAt({ path }, beta) {
  let k = 1;
  while (k < path.length - 1 && beta < path[k][0]) k++;
  const [b0, r0, w0] = path[k - 1], [b1, r1, w1] = path[k], f = (b0 - beta) / (b0 - b1);
  return [r0 * Math.pow(r1 / r0, f), w0 + (w1 - w0) * f];
}
export const armPaths = () => PATHS;
/** Galactocentric (R kpc, β°, z ly) → heliocentric galactic light years (X → GC, Y → l = 90°, Z → NGP). */
function gcToHelioGal(Rk, beta, z) {
  const r = Rk * KPC, b = beta * RAD;
  return [R0_LY - r * Math.cos(b), r * Math.sin(b), z - Z_SUN_LY];
}
const gauss = (r) => { let u = 0; for (let k = 0; k < 4; k++) u += r(); return (u - 2) * 1.7320508; };

/** Labels along the arms. key: name to show; arm: index in armPaths(), −2 for the bar; far: beyond the measured part. */
export function armAnchors() {
  const at = (key, arm, beta) => ({ key, arm, eq: galToEq(gcToHelioGal(armAt(PATHS[arm], beta)[0], beta, 0)) });
  return [
    at('normaOuter', 0, -100), at('outer', 0, -322), at('scutumCentaurus', 1, 62), at('osc', 1, -205), at('sagittariusCarina', 2, 78), at('sagittariusCarina', 2, -95),
    at('perseus', 3, 92), at('perseus', 3, -75), at('local', 4, 27), { key: 'bar', arm: -2, eq: galToEq(gcToHelioGal(2.9, -152, 0)) },
  ];
}
/** Centre line of an arm (equatorial light years), its length in light years and the part of it with measured parallaxes. */
export function armLine(i, step = 3) {
  const a = PATHS[i], hi = a.path[0][0], lo = a.path[a.path.length - 1][0], pts = [];
  let len = 0, seen = 0, prev = null, rMin = 99, rMax = 0;
  for (let b = hi; b >= lo; b -= step) {
    const [Rk] = armAt(a, b), g = gcToHelioGal(Rk, b, 0);
    if (prev) { const d = Math.hypot(g[0] - prev[0], g[1] - prev[1]); len += d; if (a.seen.some(([x, y]) => b >= x && b <= y)) seen += d; }
    prev = g; rMin = Math.min(rMin, Rk); rMax = Math.max(rMax, Rk);
    pts.push(galToEq(g));
  }
  return { pts, len, seen: seen / len, rMin: rMin * KPC, rMax: rMax * KPC };
}

let mwCache = null;
/**
 * Point model of the Milky Way. It is a model, not an image: nobody has seen our galaxy from outside.
 * Thin exponential disk (scale length 2.6 kpc, Bland-Hawthorn & Gerhard 2016) + log-spiral arms (Reid 2019;
 * measured spans bright, the far side fainter) + long bar (half-length 5 kpc, 28° to the Sun–centre line,
 * Wegg et al. 2015) + boxy bulge. Returns equatorial ly, colour and an extinction weight for the sky band.
 */
export function milkyWay(n = 86000) {
  if (mwCache && mwCache.n === n) return mwCache;
  const r = rng(424242);
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), lum = new Float32Array(n), part = new Float32Array(n).fill(-1);   // part: arm index, −2 bar, −1 the rest
  let k = 0;
  const put = (g, c, l, a = -1) => { part[k] = a; const e = galToEq(g); pos.set(e, k * 3); col.set(c, k * 3); lum[k] = l; k++; };
  // spiral arms: the same number of points per degree along every arm
  const nArms = Math.round(n * 0.64), spans = PATHS.map(({ path }) => path[0][0] - path[path.length - 1][0]);
  const total = spans.reduce((x, y) => x + y, 0);
  while (k < nArms) {
    let q = r() * total, i = 0;
    while (q > spans[i]) q -= spans[i++];
    const arm = PATHS[i], beta = arm.path[0][0] - q;
    if (r() > Math.min(1, (spans[i] - q) / 50, (q + 3) / 12)) continue;     // the ends thin out instead of breaking off
    const measured = arm.seen.some(([lo, hi]) => beta >= lo && beta <= hi);
    const [Rk, w] = armAt(arm, beta), dr = gauss(r) * w, z = gauss(r) * 0.06 * KPC;
    const hii = r() < 0.07;
    put(gcToHelioGal(Rk + dr, beta + gauss(r) * 1.5, z), hii ? [1.0, 0.45, 0.55] : [0.72, 0.82, 1.0], (measured ? 1 : 0.75) * (hii ? 1.6 : 1), i);
  }
  while (k < n) {
    const u = r();
    if (u < 0.64) {                                    // smooth disk
      const Rk = -2.6 * Math.log(1 - r() * 0.995);
      if (Rk > 18 || (Rk < 2.5 && r() > 0.3)) continue;   // thinner inside, where bar and bulge dominate
      const b = r() * 360, z = gauss(r) * 0.3 * KPC * 0.6;
      put(gcToHelioGal(Rk, b, z), [1.0, 0.9, 0.76], 0.7);
    } else if (u < 0.86) {                             // bar
      const along = (r() * 2 - 1) * 5.0, across = gauss(r) * 0.6, z = gauss(r) * 0.25 * KPC;
      const ang = 28 * RAD;                            // near end at positive galactic longitude
      const x = along * Math.cos(ang) - across * Math.sin(ang), y = along * Math.sin(ang) + across * Math.cos(ang);
      put([R0_LY - x * KPC, y * KPC, z - Z_SUN_LY], [1.0, 0.82, 0.58], 0.9, -2);
    } else {                                           // boxy bulge
      const x = gauss(r) * 0.7, y = gauss(r) * 0.45, z = gauss(r) * 0.4;
      put([R0_LY - x * KPC, y * KPC, z * KPC - Z_SUN_LY], [1.0, 0.78, 0.5], 1.1);
    }
  }
  mwCache = { n, pos, col, lum, part };
  return mwCache;
}

let dsoCache = null;
export async function loadDeepSky() {
  if (!dsoCache) dsoCache = fetch('data/deepsky.json').then((r) => r.json()).then((rows) => rows.map((o) => ({ ...o, eq: raDecToEq(o.ra, o.dec, o.d) })));
  return dsoCache;
}
/** True physical size (light years) of the object's catalog major axis. */
export const dsoSizeLy = (o) => (o.a ? o.d * Math.tan(o.a / 60 * RAD) : 0);
