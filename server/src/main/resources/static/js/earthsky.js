// Observing from Earth's surface: sidereal time, precession, the local horizon frame, planet magnitudes, meteor radiants.
import { eqToEcl, eclToScene, j2000 } from './astro.js';

const RAD = Math.PI / 180;
const OBL = 23.4392911 * RAD;
const E2 = 0.00669438;          // WGS84 first eccentricity squared
export const R_EQ_KM = 6378.137;

/** Greenwich mean sidereal time, degrees (IAU 1982; UT1 ≈ UTC, < 1 s). */
export function gmst(ms) {
  const { d, T } = j2000(ms);
  return ((280.46061837 + 360.98564736629 * d + 0.000387933 * T * T - T * T * T / 38710000) % 360 + 360) % 360;
}

/** Precession matrix J2000 → mean equator of date (IAU 1976, Lieske). r_date = P · r_J2000 */
export function precession(ms) {
  const { T } = j2000(ms);
  const as = RAD / 3600;
  const zeta = (2306.2181 * T + 0.30188 * T * T + 0.017998 * T ** 3) * as;
  const z = (2306.2181 * T + 1.09468 * T * T + 0.018203 * T ** 3) * as;
  const th = (2004.3109 * T - 0.42665 * T * T - 0.041833 * T ** 3) * as;
  const cz = Math.cos(zeta), sz = Math.sin(zeta), cZ = Math.cos(z), sZ = Math.sin(z), ct = Math.cos(th), st = Math.sin(th);
  return [
    [cz * cZ * ct - sz * sZ, -sz * cZ * ct - cz * sZ, -st * cZ],
    [cz * sZ * ct + sz * cZ, -sz * sZ * ct + cz * cZ, -st * sZ],
    [cz * st, -sz * st, ct],
  ];
}
const mulT = (P, v) => [P[0][0] * v[0] + P[1][0] * v[1] + P[2][0] * v[2], P[0][1] * v[0] + P[1][1] * v[1] + P[2][1] * v[2], P[0][2] * v[0] + P[1][2] * v[1] + P[2][2] * v[2]];
const mul = (P, v) => [P[0][0] * v[0] + P[0][1] * v[1] + P[0][2] * v[2], P[1][0] * v[0] + P[1][1] * v[1] + P[1][2] * v[2], P[2][0] * v[0] + P[2][1] * v[1] + P[2][2] * v[2]];
/** J2000 equatorial → scene axes of the true-scale view (ecliptic J2000, y = ecliptic north). */
export const eqToScene = (v) => eclToScene(eqToEcl(v));
/** scene → J2000 equatorial */
export function sceneToEq(s) {
  const x = s[0], y = -s[2], z = s[1];                      // scene → ecliptic
  return [x, y * Math.cos(OBL) - z * Math.sin(OBL), y * Math.sin(OBL) + z * Math.cos(OBL)];
}

/**
 * Local horizon frame of a point on the WGS84 ellipsoid at a moment, in scene axes:
 * pos = geocentric position (km), up = local vertical (geodetic zenith), north, east.
 */
export function horizonFrame(ms, latDeg, lonDeg) {
  const P = precession(ms);
  const th = (gmst(ms) + lonDeg) * RAD, ph = latDeg * RAD;
  const sp = Math.sin(ph), cp = Math.cos(ph);
  const N = R_EQ_KM / Math.sqrt(1 - E2 * sp * sp);
  const posDate = [N * cp * Math.cos(th), N * cp * Math.sin(th), N * (1 - E2) * sp];
  const upDate = [cp * Math.cos(th), cp * Math.sin(th), sp];
  const northDate = [-sp * Math.cos(th), -sp * Math.sin(th), cp];
  const eastDate = [-Math.sin(th), Math.cos(th), 0];
  const f = (v) => eqToScene(mulT(P, v));
  return { pos: f(posDate), up: f(upDate), north: f(northDate), east: f(eastDate) };
}

/**
 * Latitude/longitude under a geocentric scene-axes vector at a moment.
 * Direction (default): the place where it stands at the geodetic zenith. surface = true: the vector is a point on the ellipsoid.
 */
export function subPoint(ms, vScene, surface = false) {
  const v = mul(precession(ms), sceneToEq(vScene));
  const r = Math.hypot(v[0], v[1], v[2]);
  const psi = Math.asin(v[2] / r);
  const lat = (surface ? Math.atan(Math.tan(psi) / (1 - E2)) : psi) / RAD;
  let lon = (Math.atan2(v[1], v[0]) / RAD - gmst(ms)) % 360;
  if (lon > 180) lon -= 360; if (lon < -180) lon += 360;
  return { lat, lon };
}

/** Altitude/azimuth (degrees, azimuth from north through east) of a scene direction in a horizon frame. */
export function altAz(frame, dir) {
  const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  const d = [dir[0] / l, dir[1] / l, dir[2] / l];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const alt = Math.asin(Math.max(-1, Math.min(1, dot(d, frame.up)))) / RAD;
  const az = (Math.atan2(dot(d, frame.east), dot(d, frame.north)) / RAD + 360) % 360;
  return { alt, az };
}
/** RA (h) / Dec (°) J2000 of a scene direction. */
export function raDec(dir) {
  const v = sceneToEq(dir), r = Math.hypot(v[0], v[1], v[2]) || 1;
  return { ra: ((Math.atan2(v[1], v[0]) / RAD + 360) % 360) / 15, dec: Math.asin(v[2] / r) / RAD };
}

/** Atmospheric refraction (Bennett 1982), degrees to add to the true altitude. */
export const refraction = (alt) => (alt < -1.5 ? 0 : 1.02 / Math.tan((alt + 10.3 / (alt + 5.11)) * RAD) / 60);

/**
 * Apparent visual magnitude. Planets: Astronomical Almanac / Mallama & Hilton 2018 (simplified);
 * moons and dwarfs from size and geometric albedo. r, delta in AU, phase angle i in degrees.
 */
const ALBEDO = { moon: 0.12, io: 0.63, europa: 0.67, ganymede: 0.43, callisto: 0.22, titan: 0.22, triton: 0.72, ceres: 0.09, vesta: 0.42, pluto: 0.52, charon: 0.41, enceladus: 1.0, rhea: 0.95, iapetus: 0.6, dione: 1.0, tethys: 1.2, mimas: 0.96, titania: 0.35, oberon: 0.31, umbriel: 0.2, ariel: 0.53, miranda: 0.32, phobos: 0.07, deimos: 0.07 };
export function magnitude(key, radiusKm, r, delta, i, saturnB = 0) {
  const g = 5 * Math.log10(r * delta);
  switch (key) {
    case 'mercury': return -0.42 + g + 0.038 * i - 0.000273 * i * i + 0.000002 * i ** 3;
    case 'venus': return -4.40 + g + 0.0009 * i + 0.000239 * i * i - 0.00000065 * i ** 3;
    case 'mars': return -1.52 + g + 0.016 * i;
    case 'jupiter': return -9.40 + g + 0.005 * i;
    case 'saturn': { const sb = Math.sin(Math.abs(saturnB)); return -8.88 + g + 0.044 * i - 2.60 * sb + 1.25 * sb * sb; }
    case 'uranus': return -7.19 + g;
    case 'neptune': return -6.87 + g;
    case 'moon': return -12.73 + 0.026 * i + 4e-9 * i ** 4 + 5 * Math.log10(delta / 0.00257);
    default: {
      const p = ALBEDO[key] || 0.3;
      const H = 5 * Math.log10(1329 / (2 * radiusKm * Math.sqrt(p)));
      return H + g + 0.03 * i;
    }
  }
}

/**
 * IMO major showers: radiant at maximum (J2000), entry speed km/s, peak ZHR, activity slope B
 * (ZHR = ZHRmax · 10^(−B·|λ☉ − λmax|)), population index r. Codes match the server's event list.
 */
export const SHOWERS = {
  QUA: { ra: 230, dec: 49, v: 41, zhr: 80, B: 2.5, r: 2.1, lam: 283.15 },
  LYR: { ra: 272, dec: 33, v: 49, zhr: 18, B: 0.4, r: 2.1, lam: 32.32 },
  ETA: { ra: 338, dec: -1, v: 66, zhr: 50, B: 0.08, r: 2.4, lam: 45.5 },
  PER: { ra: 48, dec: 58, v: 59, zhr: 100, B: 0.2, r: 2.2, lam: 140.0 },
  ORI: { ra: 95, dec: 16, v: 66, zhr: 20, B: 0.12, r: 2.5, lam: 208.0 },
  LEO: { ra: 152, dec: 22, v: 71, zhr: 15, B: 0.4, r: 2.5, lam: 235.27 },
  GEM: { ra: 112, dec: 33, v: 35, zhr: 150, B: 0.4, r: 2.6, lam: 262.2 },
};

/** Famous places to stand: cities, and observatories chosen for their skies. [key, lat, lon] */
export const PLACES = [
  ['beijing', 39.9042, 116.4074], ['shanghai', 31.2304, 121.4737], ['lhasa', 29.6500, 91.1000], ['lenghu', 38.6068, 93.8961],
  ['xinglong', 40.3958, 117.5775], ['hongkong', 22.3193, 114.1694], ['madrid', 40.4168, -3.7038], ['mexico', 19.4326, -99.1332],
  ['buenosaires', -34.6037, -58.3816], ['newyork', 40.7128, -74.0060], ['greenwich', 51.4769, -0.0005], ['reykjavik', 64.1466, -21.9426],
  ['maunakea', 19.8207, -155.4681], ['paranal', -24.6272, -70.4044], ['lapalma', 28.7606, -17.8816], ['sydney', -33.8688, 151.2093],
  ['capetown', -33.9249, 18.4241], ['quito', -0.1807, -78.4678], ['southpole', -89.99, 0], ['northpole', 89.99, 0],
];
