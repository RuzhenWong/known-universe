// Physics helpers. Every visual parameter is derived here from catalog data or textbook astrophysics,
// and each function reports *where* its answer comes from so the UI can show it.

export const T_SUN = 5772;

/**
 * Spectral class letter : O B A F G K M, D = white dwarf,
 * L = brown dwarf (incl. T/Y), '?' unknown. A lowercase "d"/"sd" prefix means (sub)dwarf, e.g. dM5.5e — not D.
 */
export function specClass(sp) {
  sp = sp || '';
  if (sp.length > 1 && sp[0] === 'd' && 'OBAFGKM'.includes(sp[1].toUpperCase())) return sp[1].toUpperCase();
  if (sp.startsWith('sd') && sp.length > 2) return sp[2].toUpperCase();
  let c = (sp[0] || '?').toUpperCase();
  if (c === 'T' || c === 'Y') c = 'L';
  return 'OBAFGKMDL'.includes(c) ? c : '?';
}
export const isWhiteDwarf = (s) => specClass(s?.sp) === 'D';

/** Effective temperature (K) and its provenance. */
export function starTeff(s) {
  if (s.i === 0) return { t: T_SUN, src: 'measured' };
  if (s.teff) return { t: s.teff, src: 'measured' };            // NASA Exoplanet Archive host parameters
  if (s.tg) return { t: s.tg, src: 'gaia' };                    // Gaia DR4 colour / absolute magnitude (catalog builder)
  const sp = (s.sp || '').toUpperCase();
  const cls = specClass(s.sp);
  if (cls === 'D') {                                            // white dwarf: temperature index, T = 50400 / n
    const m = sp.match(/^D[A-Z]*([0-9.]+)/);
    if (m && +m[1] > 0) return { t: Math.round(50400 / +m[1]), src: 'spectral' };
    return { t: 10000, src: 'spectral' };
  }
  if (s.ci != null && !isNaN(s.ci)) {                           // Ballesteros (2012) B–V → T
    const bv = Math.max(-0.4, Math.min(2.0, s.ci));
    return { t: Math.round(4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62))), src: 'bv' };
  }
  const base = { O: 35000, B: 15000, A: 9000, F: 6800, G: 5600, K: 4500, M: 3200, L: 1800 }[cls];
  return { t: base || 4500, src: 'spectral' };
}

export function luminosity(s) {
  if (s.i === 0) return 1;
  if (s.lum > 0) return s.lum;
  if (s.M != null) return Math.pow(10, (4.83 - s.M) / 2.5);
  return 0.05;
}

/** Radius in solar radii: measured, or Stefan–Boltzmann R = √L / (T/T☉)². */
export function starRadius(s) {
  if (s.i === 0) return { r: 1, src: 'measured' };
  if (s.rad) return { r: s.rad, src: 'measured' };
  const t = starTeff(s).t;
  return { r: Math.sqrt(luminosity(s)) / Math.pow(t / T_SUN, 2), src: 'stefan' };
}

/** Mass (solar) from the main-sequence mass–luminosity relation (only used for orbital periods). */
export function starMass(s) {
  if (s.i === 0) return 1;
  if (isWhiteDwarf(s)) return 0.6;
  const L = luminosity(s);
  return Math.max(0.08, Math.min(20, Math.pow(L, 1 / 3.5)));
}

/** Perceived colour of a blackbody (Tanner Helland fit to CIE data), returns [r,g,b] 0..1. */
export function blackbody(k) {
  const t = Math.max(1000, Math.min(40000, k)) / 100;
  let r, g, b;
  if (t <= 66) r = 255; else r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
  if (t <= 66) g = 99.4708025861 * Math.log(t) - 161.1195681661; else g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  if (t >= 66) b = 255; else if (t <= 19) b = 0; else b = 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const c = (v) => Math.max(0, Math.min(255, v)) / 255;
  return [c(r), c(g), c(b)];
}

/** Conservative habitable zone (Kopparapu-like scaling), AU. */
export const habitableZone = (L) => [0.95 * Math.sqrt(L), 1.67 * Math.sqrt(L)];

/** Orbital period in years from Kepler's third law. */
export const keplerPeriod = (aAU, mSun) => Math.sqrt(Math.pow(aAU, 3) / mSun);

/** Sudarsky giant-planet classes by equilibrium temperature (Sudarsky, Burrows & Hubeny 2000/2003). */
export function sudarsky(teq) {
  if (teq < 150) return 1;   // ammonia clouds
  if (teq < 250) return 2;   // water clouds
  if (teq < 850) return 3;   // cloudless, deep blue (Rayleigh + absorption)
  if (teq < 1400) return 4;  // alkali metals, dark
  return 5;                  // silicate clouds, glowing
}

// ---------------------------------------------------------------- Solar System ephemeris
// JPL "Approximate Positions of the Planets" (Standish), valid 1800–2050.
// [a, e, I, L, ϖ, Ω] and their rates per Julian century.
const EL = {
  mercury: [[0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593], [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081]],
  venus: [[0.72333566, 0.00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255], [0.00000390, -0.00004107, -0.00078890, 58517.81538729, 0.00268329, -0.27769418]],
  earth: [[1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0.0], [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0.0]],
  mars: [[1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891], [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343]],
  jupiter: [[5.20288700, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909], [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106]],
  saturn: [[9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448], [-0.00125060, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794]],
  uranus: [[19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.95427630, 74.01692503], [-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589]],
  neptune: [[30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574], [0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664]],
};
const RAD = Math.PI / 180;

/** Heliocentric ecliptic position (AU) of a planet at a JS Date. Returns null for unknown keys. */
export function solarPosition(key, date) {
  const el = EL[key];
  if (!el) return null;
  const T = (date.getTime() / 86400000 + 2440587.5 - 2451545.0) / 36525;
  const [a, e, I, L, w, O] = el[0].map((v, i) => v + el[1][i] * T);
  const omega = w - O;
  let M = ((L - w) % 360 + 540) % 360 - 180;
  M *= RAD;
  let E = M + e * Math.sin(M);
  for (let k = 0; k < 8; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const xp = a * (Math.cos(E) - e), yp = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const co = Math.cos(omega * RAD), so = Math.sin(omega * RAD), cO = Math.cos(O * RAD), sO = Math.sin(O * RAD), cI = Math.cos(I * RAD), sI = Math.sin(I * RAD);
  return {
    x: (co * cO - so * sO * cI) * xp + (-so * cO - co * sO * cI) * yp,
    y: (co * sO + so * cO * cI) * xp + (-so * sO + co * cO * cI) * yp,
    z: (so * sI) * xp + (co * sI) * yp,
  };
}

/** Real physical facts for the Solar System planets used by the renderer. */
export const SOLAR = {
  mercury: { tilt: 0.03, rot: 1407.6, atm: null },
  venus: { tilt: 177.4, rot: -5832.5, atm: [0.95, 0.85, 0.6] },
  earth: { tilt: 23.44, rot: 23.93, atm: [0.35, 0.6, 1.0], clouds: true },
  mars: { tilt: 25.19, rot: 24.62, atm: [0.95, 0.6, 0.45] },
  jupiter: { tilt: 3.13, rot: 9.93, atm: [0.9, 0.8, 0.65], ring: [1.72, 1.81, 0.06] },
  saturn: { tilt: 26.73, rot: 10.66, atm: [0.95, 0.85, 0.6], ring: [1.24, 2.27, 1.0] },
  uranus: { tilt: 97.77, rot: -17.24, atm: [0.6, 0.9, 0.95], ring: [1.64, 2.0, 0.08] },
  neptune: { tilt: 28.32, rot: 16.11, atm: [0.4, 0.55, 1.0], ring: [1.69, 2.54, 0.05] },
};

// ---------------------------------------------------------------- planet appearance
/**
 * Decide how a planet may be drawn given what is actually known. Returns the render kind plus the provenance:
 * 'imaged' (spacecraft maps), 'inferred' (physics from measured parameters, surface unknown), 'unresolved' (a point).
 */
export function planetLook(p) {
  if (p.texture) return { kind: 'texture', prov: 'imaged', basis: ['imaged'] };
  if (p.type === 'belt') return { kind: 'belt', prov: 'inferred', basis: ['beltSolar'] };
  if (!p.radius || !p.teq || !p.type) return { kind: 'unresolved', prov: 'unresolved', basis: ['unresolved'] };
  const prov = 'inferred';
  if (p.type === 'gas_giant' || p.type === 'ice_giant') {
    if (p.type === 'ice_giant') return p.teq < 150 ? { kind: 'icegiant', prov, basis: ['icegiant'] } : { kind: 'subneptune', prov, basis: [p.teq > 900 ? 'subneptuneHot' : 'subneptune'] };
    const cls = sudarsky(p.teq);
    return { kind: 'gas', cls, prov, basis: ['sudarsky' + cls] };
  }
  // above about 1.6 Earth radii almost every planet measured well enough keeps a deep envelope of gas (Rogers 2015)
  if (p.type === 'super_earth') return { kind: 'subneptune', prov, basis: [p.teq > 900 ? 'subneptuneHot' : 'subneptune'] };
  if (p.teq < 150) return { kind: 'icy', prov, basis: ['icy'] };
  if (p.teq > 800) return { kind: 'lava', prov, basis: ['lava'] };
  if (p.teq >= 180 && p.teq <= 310) {
    // mild temperatures on paper; whether there is air or water is unknown, so one of the modelled possibilities is drawn
    if (p.teq > 280) return { kind: 'venusian', prov, basis: ['maybeVenus'] };
    if (p.teq < 205) return { kind: 'arid', prov, basis: ['maybeArid'] };
    return p.period && p.period < 60 ? { kind: 'eyeball', prov, basis: ['maybeEyeball'] } : { kind: 'terran', prov, basis: ['maybeTerran'] };
  }
  return { kind: 'barren', prov, basis: ['unknownSurface'] };
}

/** Deterministic PRNG for visual variety (seeded per planet so every visitor sees the same picture). */
export function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

// ---------------------------------------------------------------- true-scale support
export const AU_KM = 149597870.7;
export const R_SUN_KM = 695700;
export const R_EARTH_KM = 6371.0;
const OBL = 23.4392911 * RAD; // obliquity of the ecliptic (J2000)

/** J2000 equatorial → ecliptic (both right-handed). */
export function eqToEcl([x, y, z]) {
  return [x, y * Math.cos(OBL) + z * Math.sin(OBL), -y * Math.sin(OBL) + z * Math.cos(OBL)];
}
/** Ecliptic (x→♈, z→ecliptic north) → scene (y up). */
export const eclToScene = ([x, y, z]) => [x, z, -y];

/** Days and Julian centuries since J2000.0 (UTC≈TDB at this precision). */
export function j2000(ms) { const d = ms / 86400000 + 2440587.5 - 2451545.0; return { d, T: d / 36525 }; }

/**
 * IAU WGCCRE 2015 rotation models: pole (α0, δ0) and prime meridian W, in degrees.
 * Small periodic terms are omitted (sub-degree).
 */
export const IAU = {
  sun: (d, T) => [286.13, 63.87, 84.176 + 14.1844 * d],
  mercury: (d, T) => [281.0103 - 0.0328 * T, 61.4155 - 0.0049 * T, 329.5988 + 6.1385108 * d],
  venus: (d, T) => [272.76, 67.16, 160.20 - 1.4813688 * d],
  earth: (d, T) => [0.0 - 0.641 * T, 90.0 - 0.557 * T, 190.147 + 360.9856235 * d],
  mars: (d, T) => [317.269202 - 0.10927547 * T, 54.432516 - 0.05827105 * T, 176.049863 + 350.891982443297 * d],
  jupiter: (d, T) => [268.056595 - 0.006499 * T, 64.495303 + 0.002413 * T, 284.95 + 870.536 * d],
  saturn: (d, T) => [40.589 - 0.036 * T, 83.537 - 0.004 * T, 38.90 + 810.7939024 * d],
  uranus: (d, T) => [257.311, -15.175, 203.81 - 501.1600928 * d],
  neptune: (d, T) => [299.36, 43.46, 249.978 + 541.1397757 * d],
  pluto: (d, T) => [132.993, -6.163, 302.695 + 56.3625225 * d],
  ceres: (d, T) => [291.418, 66.764, 170.650 + 952.1532 * d],
  vesta: (d, T) => [309.031 - 0.0079 * T, 42.235 + 0.0034 * T, 285.39 + 1617.3329428 * d],
};

/** Body-fixed axes (X = prime meridian, Y = 90°E, Z = north pole) expressed in the ecliptic frame. */
export function bodyAxes(ra, dec, W) {
  const a = ra * RAD, dd = dec * RAD, w = W * RAD;
  const Z = [Math.cos(dd) * Math.cos(a), Math.cos(dd) * Math.sin(a), Math.sin(dd)];       // pole, equatorial
  const Q = [-Math.sin(a), Math.cos(a), 0];                                                 // node of body equator on ICRF equator
  const P = [Z[1] * Q[2] - Z[2] * Q[1], Z[2] * Q[0] - Z[0] * Q[2], Z[0] * Q[1] - Z[1] * Q[0]]; // Z × Q
  const X = [0, 1, 2].map((k) => Math.cos(w) * Q[k] + Math.sin(w) * P[k]);
  const Y = [Z[1] * X[2] - Z[2] * X[1], Z[2] * X[0] - Z[0] * X[2], Z[0] * X[1] - Z[1] * X[0]];
  return { X: eqToEcl(X), Y: eqToEcl(Y), Z: eqToEcl(Z) };
}

/** Propagate osculating Keplerian elements (deg, km, deg/day) to a time; returns ecliptic position (km). */
export function keplerPos(el, ms) {
  const jd = ms / 86400000 + 2440587.5;
  const M = (el.M + el.n * (jd - el.jd)) * RAD;
  const e = el.e;
  let E = M;
  for (let k = 0; k < 12; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
  const xp = el.a * (Math.cos(E) - e), yp = el.a * Math.sqrt(1 - e * e) * Math.sin(E);
  const w = el.peri * RAD, O = el.node * RAD, I = el.i * RAD;
  const co = Math.cos(w), so = Math.sin(w), cO = Math.cos(O), sO = Math.sin(O), cI = Math.cos(I), sI = Math.sin(I);
  return [
    (co * cO - so * sO * cI) * xp + (-so * cO - co * sO * cI) * yp,
    (co * sO + so * cO * cI) * xp + (-so * sO + co * cO * cI) * yp,
    (so * sI) * xp + (co * sI) * yp,
  ];
}
/** Orbit normal (angular-momentum direction) of an element set, ecliptic. */
export function orbitNormal(el) {
  const I = el.i * RAD, O = el.node * RAD;
  return [Math.sin(I) * Math.sin(O), -Math.sin(I) * Math.cos(O), Math.cos(I)];
}

/** Planet equatorial radius (km) and flattening — NASA planetary fact sheets. */
export const PLANET_SHAPE = {
  mercury: [2440.5, 0.0009], venus: [6051.8, 0], earth: [6378.137, 0.003353], mars: [3396.2, 0.00589],
  jupiter: [71492, 0.06487], saturn: [60268, 0.09796], uranus: [25559, 0.02293], neptune: [24764, 0.01708], pluto: [1188.3, 0],
};
/** Moon/Earth mass ratio for the Earth–Moon barycentre offset. */
export const MOON_EARTH_MASS = 0.0123000371;

// ---------------------------------------------------------------- long-term moon positions (no network needed)
/**
 * The Moon: truncated ELP-2000/82 series (Meeus, Astronomical Algorithms ch. 47), ~0.05° / ~100 km,
 * geocentric, precessed from the equinox of date to J2000. Returns ecliptic km.
 */
export function moonGeoMeeus(ms) {
  const { T } = j2000(ms);
  const D = (297.8501921 + 445267.1114034 * T) * RAD, M = (357.5291092 + 35999.0502909 * T) * RAD;
  const Mp = (134.9633964 + 477198.8675055 * T) * RAD, F = (93.2720950 + 483202.0175233 * T) * RAD;
  const Lp = 218.3164477 + 481267.88123421 * T;
  const s = Math.sin, c = Math.cos;
  const l = 6.288774 * s(Mp) + 1.274027 * s(2 * D - Mp) + 0.658314 * s(2 * D) + 0.213618 * s(2 * Mp) - 0.185116 * s(M)
    - 0.114332 * s(2 * F) + 0.058793 * s(2 * D - 2 * Mp) + 0.057066 * s(2 * D - M - Mp) + 0.053322 * s(2 * D + Mp)
    + 0.045758 * s(2 * D - M) - 0.040923 * s(M - Mp) - 0.034720 * s(D) - 0.030383 * s(M + Mp) + 0.015327 * s(2 * D - 2 * F)
    - 0.012528 * s(Mp + 2 * F) + 0.010980 * s(Mp - 2 * F) + 0.010675 * s(4 * D - Mp) + 0.010034 * s(3 * Mp);
  const b = 5.128122 * s(F) + 0.280602 * s(Mp + F) + 0.277693 * s(Mp - F) + 0.173237 * s(2 * D - F)
    + 0.055413 * s(2 * D - Mp + F) + 0.046271 * s(2 * D - Mp - F) + 0.032573 * s(2 * D + F) + 0.017198 * s(2 * Mp + F);
  const r = 385000.56 - 20905.355 * c(Mp) - 3699.111 * c(2 * D - Mp) - 2955.968 * c(2 * D) - 569.925 * c(2 * Mp)
    + 48.888 * c(M) - 3.149 * c(2 * F) + 246.158 * c(2 * D - 2 * Mp) - 152.138 * c(2 * D - M - Mp) - 170.733 * c(2 * D + Mp);
  const lam = (Lp + l - 1.396971 * T) * RAD, bet = b * RAD;   // −general precession → J2000 equinox
  return [r * c(bet) * c(lam), r * c(bet) * s(lam), r * s(bet)];
}
// ---------------------------------------------------------------- JPL table (Horizons DE441), when loaded
// Geocentric Moon and Sun every 12 h, cubic Hermite interpolation (< 1 km). Times: UTC → TT (TT − UTC = 69.184 s since 2017).
let msTable = null, msLoading = null;
export function loadMoonSun() {
  if (!msLoading) msLoading = fetch('data/moonsun.json').then((r) => (r.ok ? r.json() : null)).then((d) => { msTable = d; return d; }).catch(() => null);
  return msLoading;
}
function tableAt(arr, ms) {
  if (!msTable) return null;
  const jd = (ms + 69184) / 86400000 + 2440587.5;
  const u = (jd - msTable.t0) / msTable.step, i = Math.floor(u), n = arr.length / 6;
  if (i < 0 || i >= n - 1) return null;
  const s = u - i, s2 = s * s, s3 = s2 * s, h = msTable.step;
  const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
  const a = i * 6, b = a + 6;
  return [0, 1, 2].map((k) => h00 * arr[a + k] + h10 * h * arr[a + 3 + k] + h01 * arr[b + k] + h11 * h * arr[b + 3 + k]);
}
/** Geocentric Moon (ecliptic J2000, km): JPL table inside 2024–2032, truncated ELP series outside. */
export const moonGeo = (ms) => tableAt(msTable?.moon, ms) || moonGeoMeeus(ms);
/** Geocentric Sun from the JPL table, or null outside it. */
export const sunGeoTable = (ms) => tableAt(msTable?.sun, ms);

export function moonNormalMeeus(ms) {
  const { T } = j2000(ms);
  const node = (125.0445479 - 1934.1362891 * T - 1.396971 * T) * RAD, inc = 5.145 * RAD;
  return [Math.sin(inc) * Math.sin(node), -Math.sin(inc) * Math.cos(node), Math.cos(inc)];
}

// ---------------------------------------------------------------- eclipse prediction (geocentric geometry)
const R_MOON_KM = 1737.4;
/** Geocentric Sun and Moon vectors (ecliptic km) at a time. */
export function sunMoonGeo(ms) {
  const moon = moonGeo(ms);
  const tab = sunGeoTable(ms);
  if (tab) return { sun: tab, moon };
  const e = solarPosition('earth', new Date(ms));
  const bary = [e.x * AU_KM, e.y * AU_KM, e.z * AU_KM];
  const f = MOON_EARTH_MASS / (1 + MOON_EARTH_MASS);
  const earth = [bary[0] - moon[0] * f, bary[1] - moon[1] * f, bary[2] - moon[2] * f];
  return { sun: [-earth[0], -earth[1], -earth[2]], moon };
}
const _ang = (a, b) => Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(...a) * Math.hypot(...b)))));
/** Shadow geometry (radians) — Danjon's 2% enlargement of Earth's shadow by its atmosphere. */
export function eclipseGeometry(ms) {
  const { sun, moon } = sunMoonGeo(ms);
  const dS = Math.hypot(...sun), dM = Math.hypot(...moon);
  const piM = Math.asin(R_EARTH_KM / dM), piS = Math.asin(R_EARTH_KM / dS), sS = Math.asin(R_SUN_KM / dS), sM = Math.asin(R_MOON_KM / dM);
  return {
    lunarSep: _ang(moon, sun.map((v) => -v)), solarSep: _ang(moon, sun),
    umbra: 1.02 * (piM + piS - sS), penumbra: 1.02 * (piM + piS + sS), piM, piS, sS, sM,
  };
}
function _refine(fn, a, b) { // golden-section minimum
  const g = 0.381966;
  let x1 = a + g * (b - a), x2 = b - g * (b - a), f1 = fn(x1), f2 = fn(x2);
  for (let k = 0; k < 40; k++) {
    if (f1 < f2) { b = x2; x2 = x1; f2 = f1; x1 = a + g * (b - a); f1 = fn(x1); }
    else { a = x1; x1 = x2; f1 = f2; x2 = b - g * (b - a); f2 = fn(x2); }
  }
  return (a + b) / 2;
}
/** All solar and lunar eclipses between two times: [{type:'lunar'|'solar', kind, at(ms of greatest eclipse), mag}] */
export function findEclipses(fromMs, toMs) {
  const out = [], H = 3600000;
  for (const which of ['lunar', 'solar']) {
    const sep = (t) => (which === 'lunar' ? eclipseGeometry(t).lunarSep : eclipseGeometry(t).solarSep);
    let prev = sep(fromMs - H), cur = sep(fromMs);
    for (let t = fromMs; t < toMs; t += H) {
      const next = sep(t + H);
      if (cur < prev && cur <= next && cur < 0.03) {
        const at = _refine(sep, t - H, t + H);
        const g = eclipseGeometry(at);
        let kind = null, mag = 0;
        if (which === 'lunar') {
          const s = g.lunarSep;
          if (s < g.umbra - g.sM) kind = 'total';
          else if (s < g.umbra + g.sM) kind = 'partial';
          else if (s < g.penumbra + g.sM) kind = 'penumbral';
          mag = (g.umbra + g.sM - s) / (2 * g.sM);
        } else {
          const s = g.solarSep, lim = g.piM - g.piS + g.sS + g.sM;
          if (s < lim) kind = s < g.piM - g.piS ? (g.sM > g.sS ? 'total' : 'annular') : 'partial';
          mag = g.sM / g.sS;
        }
        if (kind) out.push({ type: which, kind, at: Math.round(at / 60000) * 60000, mag: Math.round(mag * 1000) / 1000 });
      }
      prev = cur; cur = next;
    }
  }
  return out.sort((a, b) => a.at - b.at);
}
