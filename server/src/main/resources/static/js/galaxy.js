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
/** Galactocentric (R kpc, β°, z ly) → heliocentric galactic light years (X → GC, Y → l = 90°, Z → NGP). */
function gcToHelioGal(Rk, beta, z) {
  const r = Rk * KPC, b = beta * RAD;
  return [R0_LY - r * Math.cos(b), r * Math.sin(b), z - Z_SUN_LY];
}
const gauss = (r) => { let u = 0; for (let k = 0; k < 4; k++) u += r(); return (u - 2) * 1.7320508; };

/** Where to put each arm's label: a measured point well away from the Sun. */
export function armAnchors() {
  return ARMS.map((a) => {
    const beta = a[1] + (a[2] - a[1]) * 0.55;
    return { key: a[0], eq: galToEq(gcToHelioGal(armR(a, beta), beta, 0)) };
  }).concat([
    { key: 'bar', eq: galToEq(gcToHelioGal(2.6, 20, 0)) },
  ]);
}

let mwCache = null;
/**
 * Point model of the Milky Way. It is a model, not an image: nobody has seen our galaxy from outside.
 * Thin exponential disk (scale length 2.6 kpc, Bland-Hawthorn & Gerhard 2016) + log-spiral arms (Reid 2019;
 * measured spans bright, extrapolations fainter) + long bar (half-length 5 kpc, 28° to the Sun–centre line,
 * Wegg et al. 2015) + boxy bulge. Returns equatorial ly, colour and an extinction weight for the sky band.
 */
export function milkyWay(n = 70000) {
  if (mwCache && mwCache.n === n) return mwCache;
  const r = rng(424242);
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), lum = new Float32Array(n);
  let k = 0;
  const put = (g, c, l) => { const e = galToEq(g); pos.set(e, k * 3); col.set(c, k * 3); lum[k] = l; k++; };
  while (k < n) {
    const u = r();
    if (u < 0.5) {                                     // spiral arms
      const a = ARMS[(r() * ARMS.length) | 0];
      const ext = 70;                                  // extrapolate each arm ±70° beyond its measured span
      const beta = a[1] - ext + r() * (a[2] - a[1] + 2 * ext);
      const measured = beta >= a[1] && beta <= a[2];
      const Rk = armR(a, beta);
      if (Rk < 3 || Rk > 17) continue;
      const w = a[7] + 0.036 * Math.max(0, Rk - a[4]);
      const dr = gauss(r) * w, z = gauss(r) * 0.06 * KPC;
      const hii = r() < 0.07;
      put(gcToHelioGal(Rk + dr, beta + gauss(r) * 1.5, z), hii ? [1.0, 0.45, 0.55] : [0.72, 0.82, 1.0], (measured ? 1 : 0.55) * (hii ? 1.6 : 1));
    } else if (u < 0.82) {                             // smooth disk
      const Rk = -2.6 * Math.log(1 - r() * 0.995);
      if (Rk < 2.5 || Rk > 18) continue;
      const b = r() * 360, z = gauss(r) * 0.3 * KPC * 0.6;
      put(gcToHelioGal(Rk, b, z), [1.0, 0.9, 0.76], 0.7);
    } else if (u < 0.93) {                             // bar
      const along = (r() * 2 - 1) * 5.0, across = gauss(r) * 0.6, z = gauss(r) * 0.25 * KPC;
      const ang = 28 * RAD;                            // near end at positive galactic longitude
      const x = along * Math.cos(ang) - across * Math.sin(ang), y = along * Math.sin(ang) + across * Math.cos(ang);
      put([R0_LY - x * KPC, y * KPC, z - Z_SUN_LY], [1.0, 0.82, 0.58], 0.9);
    } else {                                           // boxy bulge
      const x = gauss(r) * 0.7, y = gauss(r) * 0.45, z = gauss(r) * 0.4;
      put([R0_LY - x * KPC, y * KPC, z * KPC - Z_SUN_LY], [1.0, 0.78, 0.5], 1.1);
    }
  }
  mwCache = { n, pos, col, lum };
  return mwCache;
}

let dsoCache = null;
export async function loadDeepSky() {
  if (!dsoCache) dsoCache = fetch('data/deepsky.json').then((r) => r.json()).then((rows) => rows.map((o) => ({ ...o, eq: raDecToEq(o.ra, o.dec, o.d) })));
  return dsoCache;
}
/** True physical size (light years) of the object's catalog major axis. */
export const dsoSizeLy = (o) => (o.a ? o.d * Math.tan(o.a / 60 * RAD) : 0);
