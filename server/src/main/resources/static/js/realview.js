// True-scale system view: every size and distance in real kilometres.
// Floating origin (positions computed in double precision, rendered relative to the focused body) +
// logarithmic depth buffer let a 10 km moon and a 6-billion-km orbit share one scene.
import * as THREE from 'three';
import { OrbitControls } from '../lib/OrbitControls.js';
import {
  AU_KM, R_SUN_KM, R_EARTH_KM, IAU, PLANET_SHAPE, MOON_EARTH_MASS, SOLAR, j2000, bodyAxes, eclToScene, eqToEcl,
  keplerPos, orbitNormal, isWhiteDwarf, solarPosition, moonGeo, sunGeoTable, loadMoonSun, moonNormalMeeus, specClass, starTeff, starRadius, starMass, keplerPeriod, planetLook, rng,
} from './astro.js';
import { makeStar, makePlanet, makeMoon, makeAsteroids, glowTexture } from './render.js';
import { bvToRgb } from './map.js';
import { loadPreviews, sharpen, photo } from './textures.js';
import { horizonFrame, altAz, raDec, magnitude, SHOWERS, eqToScene } from './earthsky.js';
import { milkyWay, loadDeepSky, eqToGal, Z_SUN_LY } from './galaxy.js';

const LY_KM = 9.4607304725808e12;
const C_KM_S = 299792.458;
let skyData = null, moonData = null, smallData = null, dsoData = null;
/** fetch JSON, retrying once: a slow or flaky link should not leave a system unopenable */
const getJson = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); })
  .catch(() => new Promise((ok) => setTimeout(ok, 800)).then(() => fetch(url)).then((r) => { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); }));
let skyP = null, dsoP = null, solP = null;
function loadSky() {
  if (!skyP) skyP = getJson('data/sky.json').then((d) => { skyData = d; }).catch((e) => { skyP = null; throw e; });
  if (!dsoP) dsoP = loadDeepSky().catch(() => []).then((d) => { dsoData = d; });
  return Promise.all([skyP, dsoP]);
}
/** Solar-System-only data (Moon/Sun table, satellite ephemeris, asteroids): not needed for other stars */
function loadSol() {
  if (!solP) solP = Promise.all([
    loadMoonSun(),
    getJson('data/moons.json').then((d) => { moonData = d; }),
    getJson('data/smallbodies.json').then((d) => { smallData = d; }).catch(() => { smallData = null; }),
  ]).catch((e) => { solP = null; throw e; });
  return solP;
}
async function loadData(sol) { await Promise.all([loadSky(), sol ? loadSol() : null]); }
/** Warm the caches in the background so the first system opens at once. */
export function prefetchViewData() { loadSky().then(() => loadSol()).then(loadPreviews).catch(() => {}); }

const V3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sceneOfEcl = (v) => eclToScene(v);
/** Galaxy-map axes (equatorial, y = celestial north) ↔ this view's scene axes (ecliptic, y = ecliptic north). */
const OBL = 23.4392911 * Math.PI / 180;
export const mapToRv = (m) => sceneOfEcl(eqToEcl([m[0], -m[2], m[1]]));
export const rvToMap = (r) => {
  const ex = r[0], ey = -r[2], ez = r[1];                                  // scene → ecliptic
  const y = ey * Math.cos(OBL) - ez * Math.sin(OBL), z = ey * Math.sin(OBL) + ez * Math.cos(OBL); // ecliptic → equatorial
  return [ex, z, -y];                                                      // equatorial → map
};
/** beyond this distance from the system the camera hands back to the galaxy map (≈ 670 AU) */
export const HANDOFF_OUT_KM = 1.0e11;

const SKY_VS = `attribute float size; attribute vec3 color; attribute float alpha; uniform float pr; uniform float boost; varying vec3 vC; varying float vA;
void main(){ vC=color; vA=min(1.0, alpha*boost); vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=size*pr*boost; gl_Position=projectionMatrix*mv; }`;
const SKY_FS = `varying vec3 vC; varying float vA; void main(){ float d=length(gl_PointCoord-0.5)*2.0; if(d>1.0) discard; float c=exp(-d*d*5.0)+0.25*exp(-d*3.5); gl_FragColor=vec4(vC*c, c*vA); }`;


const SB_VS = `#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 el1; attribute vec3 el2; attribute vec3 el3;
uniform float uDays; uniform vec3 uOrigin; uniform float pr;
varying vec3 vC;
const float AU = 149597870.7;
void main(){
  float a=el1.x, e=el1.y, inc=radians(el1.z), node=radians(el2.x), w=radians(el2.y);
  float n=0.9856076686/(a*sqrt(a));                     // Gauss: mean motion, deg/day
  float M=radians(mod(el2.z + n*(uDays-el3.x), 360.0));
  float E=M; for(int k=0;k<8;k++){ E=E-(E-e*sin(E)-M)/(1.0-e*cos(E)); }
  float xp=a*(cos(E)-e), yp=a*sqrt(1.0-e*e)*sin(E);
  float co=cos(w), so=sin(w), cO=cos(node), sO=sin(node), cI=cos(inc), sI=sin(inc);
  vec3 ecl=vec3((co*cO-so*sO*cI)*xp+(-so*cO-co*sO*cI)*yp, (co*sO+so*cO*cI)*xp+(-so*sO+co*cO*cI)*yp, (so*sI)*xp+(co*sI)*yp);
  vec3 p=vec3(ecl.x, ecl.z, -ecl.y)*AU - uOrigin;
  int cls=int(el3.z+0.5);
  vC = cls==1 ? vec3(0.85,0.75,0.45) : cls==2 ? vec3(0.75,0.6,0.55) : cls==3 ? vec3(0.55,0.65,0.8) : vec3(0.62,0.58,0.52);
  gl_PointSize=pr*(clamp(3.4-0.22*el3.y, 1.1, 3.4) + (cls==1 ? 0.8 : 0.0));
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);
  #include <logdepthbuf_vertex>
}`;
const SB_FS = `#include <logdepthbuf_pars_fragment>
varying vec3 vC; uniform float uAlpha;
void main(){
#include <logdepthbuf_fragment>

  float d=length(gl_PointCoord-0.5)*2.0; if(d>1.0) discard; gl_FragColor=vec4(vC, (1.0-d*d)*uAlpha); }`;

// deep-sky survey cut-out on the sky sphere (TAN projection = a flat quad tangent to the sphere)
const DSO_VS = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;
const DSO_FS = `uniform sampler2D map; uniform float uAlpha; varying vec2 vUv;
void main(){ vec3 c=texture2D(map,vUv).rgb; c=max(c-0.045,0.0)*1.25; float r=length(vUv-0.5)*2.0; float m=smoothstep(1.0,0.62,r);
  gl_FragColor=vec4(c*m*uAlpha,1.0); }`;

// sky seen from the ground: simple single-scattering-like colour model (sky, ground, in-scattered airlight)
const ATMO_VS = `varying vec3 vDir; void main(){ vDir=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;
const ATMO_COMMON = `uniform vec3 uUp; uniform vec3 uSun; uniform float uSunAlt; uniform float uLum; varying vec3 vDir;
vec3 skyCol(vec3 d){
  float h=dot(d,uUp), hs=dot(uSun,uUp);
  vec3 c=mix(vec3(0.58,0.70,0.88), vec3(0.15,0.33,0.74), pow(clamp(h,0.0,1.0),0.45));
  float ct=dot(d,uSun);
  c+=vec3(1.0,0.9,0.72)*(0.22*pow(max(ct,0.0),6.0)+0.9*pow(max(ct,0.0),400.0));
  vec3 dh=normalize(d-uUp*h+vec3(1e-5)), sh=normalize(uSun-uUp*hs+vec3(1e-5));
  float az=pow(max(dot(dh,sh),0.0),2.0), tw=exp(-pow((uSunAlt+1.5)/5.0,2.0));
  return mix(c, vec3(1.0,0.42,0.16), clamp(tw*az*exp(-max(h,0.0)*7.0)*0.9,0.0,1.0));
}`;
const ATMO_SKY_FS = ATMO_COMMON + `
void main(){ vec3 d=normalize(vDir); if(dot(d,uUp)<-0.003) discard;
  float a=clamp(uLum*2.5,0.0,0.985); gl_FragColor=vec4(min(skyCol(d)*uLum/max(a,1e-3),vec3(1.0)), a); }`;
const GROUND_FS = ATMO_COMMON + `
void main(){ vec3 d=normalize(vDir); float h=dot(d,uUp); if(h>0.0) discard;
  vec3 g=vec3(0.018,0.021,0.026)+vec3(0.10,0.11,0.09)*uLum;
  g=mix(g, skyCol(d)*max(uLum,0.02)*0.7, exp(h*90.0)*0.8);
  gl_FragColor=vec4(g,1.0); }`;
const AIR_FS = ATMO_COMMON + `
void main(){ vec3 d=normalize(vDir); if(dot(d,uUp)<0.0) discard; gl_FragColor=vec4(skyCol(d)*uLum*0.32,1.0); }`;

// unresolved bodies seen by an observer: points sized by apparent magnitude, depth-tested (occultations work)
const PTS_VS = `#include <common>
#include <logdepthbuf_pars_vertex>
attribute float size; attribute vec3 color; attribute float alpha; uniform float pr; varying vec3 vC; varying float vA;
void main(){ vC=color; vA=alpha; gl_PointSize=size*pr; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
#include <logdepthbuf_vertex>
}`;
const PTS_FS = `#include <logdepthbuf_pars_fragment>
varying vec3 vC; varying float vA;
void main(){
#include <logdepthbuf_fragment>
  float d=length(gl_PointCoord-0.5)*2.0; if(d>1.0) discard; float c=exp(-d*d*6.0)+0.3*exp(-d*3.0); gl_FragColor=vec4((vC*c+vec3(exp(-d*d*16.0)*0.6))*vA, c*vA); }`;

/** Fraction of the Sun's disk covered by the Moon (angular radii rs, rm, centre separation s, radians). */
function diskCover(rs, rm, s) {
  if (s >= rs + rm) return 0;
  if (s <= Math.abs(rm - rs)) return rm >= rs ? 1 : (rm * rm) / (rs * rs);
  const a = Math.acos((s * s + rs * rs - rm * rm) / (2 * s * rs)), b = Math.acos((s * s + rm * rm - rs * rs) / (2 * s * rm));
  return (rs * rs * (a - Math.sin(2 * a) / 2) + rm * rm * (b - Math.sin(2 * b) / 2)) / (Math.PI * rs * rs);
}
const PT_COLOR = { venus: [1, 0.97, 0.88], mars: [1, 0.68, 0.48], jupiter: [1, 0.94, 0.84], saturn: [1, 0.9, 0.72], uranus: [0.78, 0.95, 1], neptune: [0.65, 0.78, 1], mercury: [0.95, 0.9, 0.85] };

export function createRealView(container, opts) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const PR = { value: renderer.getPixelRatio() };
  renderer.autoClear = false;
  renderer.setClearColor(0x000000);
  container.appendChild(renderer.domElement);
  const hud = document.createElement('div'); hud.className = 'labels'; container.appendChild(hud);
  const scaleEl = document.createElement('div'); scaleEl.className = 'rv-scale'; container.appendChild(scaleEl);
  const timeEl = document.createElement('div'); timeEl.className = 'rv-time'; container.appendChild(timeEl);

  const camera = new THREE.PerspectiveCamera(50, 1, 1e-3, 1e13);
  const bgCam = new THREE.PerspectiveCamera(50, 1, 1, 5000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.dampingFactor = 0.08; controls.enablePan = false; controls.zoomSpeed = 7;   // ~10 orders of magnitude from the system edge to a moon's surface
  controls.target.set(0, 0, 0);

  let scene, bgScene, bodies = [], orbits = [], focus = null, flight = null, running = false;
  let bandPts = null, dsoQuads = [], meteorGroup = null, meteors = [];
  const skyBoost = { value: 1 };   // observers see stars as sharper, brighter points
  let handing = false, upBlend = null;
  // zoom intent (wheel / pinch): decides whether hitting the closest distance means "land" or the farthest means "leave"
  // ---------------------------------------------------------------- IAU feature names (USGS Gazetteer)
  const featData = {};            // key -> {f:[[name, lat, lonE, diamKm, type, origin]]} | 'loading' | null
  const featPool = [];
  function loadFeatures(key) {
    if (key in featData) return;
    featData[key] = 'loading';
    fetch(`data/names/${key}.json`).then((r) => (r.ok ? r.json() : null)).then((d) => { featData[key] = d; }).catch(() => { featData[key] = null; });
  }
  function featLabel(i) {
    if (!featPool[i]) {
      const el = document.createElement('div');
      el.className = 'rv-feat';
      el.addEventListener('click', (e) => { e.stopPropagation(); if (el._f && opts.onFeature) opts.onFeature(el._b, el._f); });
      hud.appendChild(el);
      featPool[i] = el;
    }
    return featPool[i];
  }
  const fv = new THREE.Vector3(), fp = new THREE.Vector3(), fc = new THREE.Vector3();
  /** Labels on the camera-facing hemisphere of the focused body, biggest features first, decluttered on screen. */
  function updateFeatures(w, h) {
    let n = 0;
    const b = focus, d = b && featData[b.key];
    const camD = camera.position.length();
    if (b && b.obj && d && d !== 'loading' && camD < b.r * 12 && !flight) {
      const pxPerRad = (h / 2) / Math.tan(camera.fov * Math.PI / 360);
      const placed = [];
      const q = b.obj.quaternion, bp = b.obj.position;
      for (const f of d.f) {
        if (n >= 36) break;
        const a = f[1] * Math.PI / 180, o = f[2] * Math.PI / 180;
        fv.set(Math.cos(a) * Math.cos(o), Math.sin(a), -Math.cos(a) * Math.sin(o)).applyQuaternion(q);
        fp.copy(fv).multiplyScalar(b.r).add(bp);
        fc.copy(camera.position).sub(fp);
        const dist = fc.length();
        if (fv.dot(fc.normalize()) < 0.25) continue;                 // far side or too close to the limb
        const px = Math.max(f[3], 1) / dist * pxPerRad;
        const site = f[4] === 'Statio' || f[3] < 1;                   // landing sites: always once the body is big on screen
        if (site ? b.r / camD * pxPerRad < 150 : px < 28) continue;
        fc.copy(fp).project(camera);
        if (fc.z > 1 || Math.abs(fc.x) > 0.95 || Math.abs(fc.y) > 0.95) continue;
        const sx = (fc.x + 1) / 2 * w, sy = (1 - fc.y) / 2 * h;
        if (placed.some((p) => Math.abs(p[0] - sx) < 70 && Math.abs(p[1] - sy) < 16)) continue;
        placed.push([sx, sy]);
        const el = featLabel(n++);
        if (el._f !== f) { el._f = f; el.textContent = opts.featureName ? opts.featureName(b.key, f) : f[0]; el.classList.toggle('site', site); }
        el._b = b;
        el.style.display = 'block';
        el.style.transform = `translate(-50%, -50%) translate(${sx | 0}px, ${sy | 0}px)`;
      }
    }
    for (let i = n; i < featPool.length; i++) featPool[i].style.display = 'none';
  }
  let simMs = Date.now(), rate = 1, lastPerf = performance.now();
  let origin = [0, 0, 0];

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = bgCam.aspect = w / h;
    camera.updateProjectionMatrix(); bgCam.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);

  // ---------------------------------------------------------------- real sky from this star's position
  function buildSky(viewerLy) {
    bgScene = new THREE.Scene();
    const n = skyData.length;
    const pos = [], col = [], size = [], alpha = [];
    for (let k = 0; k < n; k++) {
      const [x, y, z, M, ci] = skyData[k];
      const v = [x - viewerLy[0], y - viewerLy[1], z - viewerLy[2]];
      const d = len(v);
      if (d < 0.05) continue;                 // the star itself / close companions are drawn as objects
      const m = M + 5 * Math.log10(d / 3.26156) - 5;
      if (m > 7) continue;
      const dir = norm(sceneOfEcl(eqToEcl(v)));
      pos.push(dir[0] * 1000, dir[1] * 1000, dir[2] * 1000);
      col.push(...bvToRgb(ci));
      size.push(Math.max(1.2, Math.min(9, 6.2 - 0.85 * m)));
      alpha.push(Math.max(0.18, Math.min(1, 1.15 - 0.13 * m)));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('size', new THREE.Float32BufferAttribute(size, 1));
    g.setAttribute('alpha', new THREE.Float32BufferAttribute(alpha, 1));
    bgScene.add(new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: SKY_VS, fragmentShader: SKY_FS, uniforms: { pr: PR, boost: skyBoost }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
    buildBand(viewerLy);
    buildDso(viewerLy);
    meteorGroup = new THREE.Group(); meteors = [];
    bgScene.add(meteorGroup);
  }

  // Milky Way band: the galaxy model seen from here, dimmed by a crude dust layer (≈0.7 mag/kpc within 100 pc of the plane)
  function buildBand(viewerLy) {
    const mw = milkyWay();
    const n = mw.lum.length, pos = [], col = [], size = [], alpha = [];
    const zv = eqToGal(viewerLy)[2] + Z_SUN_LY;
    for (let k = 0; k < n; k++) {
      const v = [mw.pos[k * 3] - viewerLy[0], mw.pos[k * 3 + 1] - viewerLy[1], mw.pos[k * 3 + 2] - viewerLy[2]];
      const d = len(v);
      if (d < 2500) continue;                                  // near the viewer the real catalog stars take over
      const zp = eqToGal([mw.pos[k * 3], mw.pos[k * 3 + 1], mw.pos[k * 3 + 2]])[2] + Z_SUN_LY;
      const dz = Math.abs(zp - zv), h = 326;
      const inDust = dz < 1 ? d : Math.min(d, d * h / dz);
      const ext = Math.pow(10, -0.4 * 0.7 * inDust / 3261.56);
      const a = 0.14 * mw.lum[k] * ext;
      if (a < 0.006) continue;
      const dir = norm(sceneOfEcl(eqToEcl(v)));
      pos.push(dir[0] * 1000, dir[1] * 1000, dir[2] * 1000);
      col.push(mw.col[k * 3], mw.col[k * 3 + 1], mw.col[k * 3 + 2]);
      size.push(3.2); alpha.push(Math.min(0.2, a));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('size', new THREE.Float32BufferAttribute(size, 1));
    g.setAttribute('alpha', new THREE.Float32BufferAttribute(alpha, 1));
    bandPts = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: SKY_VS, fragmentShader: SKY_FS, uniforms: { pr: PR, boost: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    bgScene.add(bandPts);
  }

  // famous deep-sky objects: real survey cut-outs placed at their true direction and angular size from this viewer
  function buildDso(viewerLy) {
    dsoQuads = [];
    const north = eqToScene([0, 0, 1]);
    for (const o of dsoData || []) {
      const v = [o.eq[0] - viewerLy[0], o.eq[1] - viewerLy[1], o.eq[2] - viewerLy[2]];
      const dist = len(v), dir = norm(sceneOfEcl(eqToEcl(v))), k = o.d / dist;
      const q = { o, dir, dist, k, mesh: null };
      dsoQuads.push(q);
      if (!o.img) continue;
      const half = 1000 * Math.tan(o.fov / 120 * Math.PI / 180 * k);
      let N = sub(north, mul(dir, dot(north, dir)));
      if (len(N) < 1e-6) N = [1, 0, 0];
      N = norm(N);
      const E = cross(N, dir);                                   // east is to the left when looking out with north up
      const c = mul(dir, 1000);
      const corner = (e, n) => add(c, add(mul(E, e * half), mul(N, n * half)));
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute([...corner(1, 1), ...corner(-1, 1), ...corner(-1, -1), ...corner(1, -1)], 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0], 2));
      g.setIndex([0, 2, 1, 0, 3, 2]);
      q.pic = photo(`tex/dso/${o.id}.jpg`);
      const mat = new THREE.ShaderMaterial({ vertexShader: DSO_VS, fragmentShader: DSO_FS, uniforms: { map: { value: q.pic.tex }, uAlpha: { value: 0 } },
        transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      q.mesh = new THREE.Mesh(g, mat);
      bgScene.add(q.mesh);
    }
  }
  /** Survey images are long exposures: faint to the naked eye, full strength once a telescope field frames them. */
  function updateDso(fov) {
    for (const q of dsoQuads) {
      if (!q.mesh) continue;
      const o = q.o, fieldDeg = o.fov / 60 * q.k;
      const base = o.m != null && o.m < 4.5 ? 0.35 : 0.05;
      if (!q.pic.asked && fieldDeg / fov * (container.clientHeight || 1) > (obs ? 14 : 45)) q.pic.ask(fieldDeg * 3 > fov);     // only once it would be more than a smudge
      const tel = Math.min(1, Math.max(0, (fieldDeg * 5 - fov) / (fieldDeg * 4)));
      // a long exposure is not what the eye sees through twilight: fade survey images out as the sky brightens
      const dark = obs?.ground ? Math.max(0, Math.min(1, 1 - (lastLight?.lum || 0) * 40)) : 1;
      q.mesh.material.uniforms.uAlpha.value = (base + (0.85 - base) * tel) * dark;
    }
  }

  // ---------------------------------------------------------------- bodies
  function clearScene() {
    if (scene) scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    scene = new THREE.Scene();
    scene.add(new THREE.AmbientLight(0xffffff, 0.04));
    bodies.forEach((b) => b.label?.remove());
    bodies = []; orbits = []; sbPoints = null;
    focus = null; flight = null;
  }
  function addLabel(b, cls) {
    const el = document.createElement('div');
    el.className = 'rv-lbl ' + cls.split(' ').map((c) => 'k-' + c).join(' ');
    el.innerHTML = `<i></i><span>${b.name}</span>`;
    el.addEventListener('click', (e) => { e.stopPropagation(); centerOn(b); });
    el.addEventListener('dblclick', (e) => { e.stopPropagation(); flyTo(b); });
    hud.appendChild(el);
    b.label = el;
  }
  function addBody(b, cls) { bodies.push(b); if (b.obj) scene.add(b.obj); addLabel(b, cls); return b; }

  function orbitLine(pointsEcl, color, opacity, centerFn, kind) {
    const pts = pointsEcl.map((p) => V3(sceneOfEcl(p)));
    const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
    scene.add(line);
    orbits.push({ line, centerFn, kind, base: opacity, r: Math.max(...pointsEcl.map(len)) });
  }

  function starBody(star, key, center) {
    const teff = starTeff(star).t, R = starRadius(star).r * R_SUN_KM;
    const mesh = makeStar(teff, { seed: star.i || 1, whiteDwarf: isWhiteDwarf(star), cls: specClass(star.sp), radius: R / R_SUN_KM, mass: starMass(star), name: star.n });
    mesh.scale.setScalar(R);
    const grp = new THREE.Group();
    grp.add(mesh);
    // screen-space glow so a star stays visible as a bright point from far away (its disk is sub-pixel)
    const pt = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: mesh.userData.color, sizeAttenuation: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    pt.scale.setScalar(0.12);
    grp.add(pt);
    return { key, kind: 'star', name: opts.starName(star), r: R, obj: grp, data: star, star: mesh, pos: () => center, update: (t) => mesh.userData.update(t) };
  }

  // ---------------------------------------------------------------- Solar System (real data)
  function buildSol(detail) {
    const sun = opts.byId(0);
    addBody(starBody(sun, 'sun', [0, 0, 0]), 'star');
    const planets = detail.planets.filter((p) => p.texture);
    const moonEls = moonData.bodies;
    const moonsOf = (k) => moonEls.filter((m) => m.parent === k);
    let earthMoonGeo = [0, 0, 0];
    const helio = (key, ms) => {
      if (key === 'pluto') return keplerPos(moonEls.find((m) => m.key === 'pluto'), ms);
      const p = solarPosition(key, new Date(ms));
      return [p.x * AU_KM, p.y * AU_KM, p.z * AU_KM];
    };
    const planetKeys = planets.map((p) => p.texture).concat(['pluto']);
    planetKeys.forEach((key) => {
      const p = planets.find((x) => x.texture === key) || { texture: 'pluto', realName: 'pluto', source: 'solar', type: 'rocky', seed: 9 };
      const [Req, f] = PLANET_SHAPE[key];
      let obj;
      if (key === 'pluto') obj = makeMoon(moonEls.find((m) => m.key === 'pluto'));
      else obj = makePlanet(p, planetLook(p), 1);
      obj.scale.set(Req, Req * (1 - f), Req);  // oblate spheroid (local y = spin axis); rings lie in the equatorial plane
      if (obj.userData.body) { obj.userData.spin = 0; obj.rotation.set(0, 0, 0); }
      const b = {
        key, kind: key === 'pluto' ? 'dwarf' : 'planet', name: key === 'pluto' ? opts.t('moon.pluto') : opts.t('sol.' + key),
        r: Req, obj, data: p,
        posAt(ms) {
          if (key === 'earth') { const sg = sunGeoTable(ms); if (sg) return sceneOfEcl(mul(sg, -1)); }   // JPL: Earth = −(geocentric Sun)
          let v = helio(key, ms);
          if (key === 'earth') v = sub(v, mul(earthMoonGeo, MOON_EARTH_MASS / (1 + MOON_EARTH_MASS))); // EM barycentre → Earth
          return sceneOfEcl(v);
        },
        orient(ms) {
          const { d, T } = j2000(ms);
          const [ra, dec, W] = IAU[key](d, T);
          return bodyAxes(ra, dec, W);
        },
      };
      addBody(b, 'planet');
      // orbit path
      const P = (p.period || 360 / moonEls.find((m) => m.key === 'pluto').n) * 86400000;
      const pts = [];
      for (let k = 0; k < 256; k++) pts.push(helio(key, simMs + (k / 256) * P));
      orbitLine(pts, 0x4a7fc0, 0.5, () => [0, 0, 0], 'planet');
      // moons
      moonsOf(key).forEach((m) => {
        const mo = makeMoon(m);
        mo.scale.setScalar(m.r);
        const mb = {
          key: m.key, kind: 'moon', name: opts.t('moon.' + m.key), r: m.r, obj: mo, data: m, parent: b,
          // Moon: ELP series; others: JPL state + mean-longitude rate measured from two JPL epochs
          geoAt(ms) { return m.key === 'moon' ? moonGeo(ms) : keplerPos({ ...m, n: m.nl || m.n }, ms); },
          sync: true,
        };
        addBody(mb, 'moon');
        const Pm = 360 / (m.nl || m.n) * 86400000, mpts = [];
        for (let k = 0; k < 160; k++) mpts.push(mb.geoAt(simMs + (k / 160) * Pm));
        orbitLine(mpts, 0x7a8fa8, 0.45, () => b.world, 'moon:' + key);
      });
    });
    // Dwarf planets / large asteroids with spacecraft maps (Dawn): precise Horizons elements + IAU rotation
    moonEls.filter((m) => m.parent === 'sun' && m.key !== 'pluto').forEach((m) => {
      const obj = makeMoon(m);
      obj.scale.setScalar(m.r);
      addBody({
        key: m.key, kind: 'dwarf', name: opts.t('moon.' + m.key), r: m.r, obj, data: m,
        posAt: (ms) => sceneOfEcl(keplerPos(m, ms)),
        orient(ms) { const { d, T } = j2000(ms); const [ra, dec, W] = IAU[m.key](d, T); return bodyAxes(ra, dec, W); },
      }, 'dwarf');
      const Pm = 360 / m.n * 86400000, mpts = [];
      for (let k = 0; k < 200; k++) mpts.push(keplerPos(m, simMs + (k / 200) * Pm));
      orbitLine(mpts, 0x8a7f6a, 0.3, () => [0, 0, 0], 'planet');
    });
    // ~10,000 real asteroids, Jupiter Trojans, Centaurs and Kuiper-belt objects (JPL SBDB), Kepler-propagated on the GPU
    buildSmallBodies();
    // Earth needs the Moon's geocentric position for the barycentre correction
    bodies.find((x) => x.key === 'earth').pre = (ms) => { earthMoonGeo = moonGeo(ms); };
  }


  // ---------------------------------------------------------------- real small bodies
  let sbPoints = null;
  function buildSmallBodies() {
    sbPoints = null;
    if (!smallData) return;
    const rows = smallData.rows, n = rows.length;
    const e1 = new Float32Array(n * 3), e2 = new Float32Array(n * 3), e3 = new Float32Array(n * 3);
    rows.forEach((r, k) => { e1.set([r[0], r[1], r[2]], k * 3); e2.set([r[3], r[4], r[5]], k * 3); e3.set([r[6], r[7], r[8]], k * 3); });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); // computed in the shader
    g.setAttribute('el1', new THREE.BufferAttribute(e1, 3));
    g.setAttribute('el2', new THREE.BufferAttribute(e2, 3));
    g.setAttribute('el3', new THREE.BufferAttribute(e3, 3));
    const mat = new THREE.ShaderMaterial({ vertexShader: SB_VS, fragmentShader: SB_FS, transparent: true, depthWrite: false,
      uniforms: { uDays: { value: 0 }, uOrigin: { value: new THREE.Vector3() }, pr: PR, uAlpha: { value: 0.75 } } });
    sbPoints = new THREE.Points(g, mat);
    sbPoints.frustumCulled = false;
    scene.add(sbPoints);
    // named large bodies get labels (positions on the CPU, same elements)
    smallData.names.forEach(([idx, name, diam]) => {
      const r = rows[idx];
      const el = { a: r[0] * AU_KM, e: r[1], i: r[2], node: r[3], peri: r[4], M: r[5], jd: r[6] + 2451545.0, n: 0.9856076686 / Math.pow(r[0], 1.5) };
      addBody({ key: 'sb' + idx, kind: 'minor', name: opts.t('sb.' + name) !== 'sb.' + name ? opts.t('sb.' + name) : name, r: (diam || 100) / 2, obj: null,
        data: { name, diam, a: r[0], e: r[1], i: r[2], H: r[7], cls: r[8] }, posAt: (ms) => sceneOfEcl(keplerPos(el, ms)) }, 'minor');
    });
  }

  // ---------------------------------------------------------------- exoplanet systems
  function buildExo(star, detail, systemStars) {
    const sb = addBody(starBody(star, 'star', [0, 0, 0]), 'star');
    const mStar = starMass(star);
    detail.planets.filter((p) => p.a).forEach((p) => {       // a few planets have no published orbit size
      const look = planetLook(p);
      const a = p.a * AU_KM, e = Math.min(0.9, p.ecc || 0);
      const R = p.radius ? p.radius * R_EARTH_KM : null;
      const seedR = rng((p.seed || p.idx) + 101);
      const phase0 = seedR() * Math.PI * 2, rot = seedR() * Math.PI * 2;
      const Pms = (p.period ? p.period : keplerPeriod(p.a, mStar) * 365.25) * 86400000;
      const el = { a, e, i: 0, node: 0, peri: rot * 180 / Math.PI, n: 360 / (Pms / 86400000), M: phase0 * 180 / Math.PI, jd: 2451545.0 };
      let obj = null;
      if (look.kind !== 'unresolved' && R) {
        obj = makePlanet(p, look, 1);
        obj.scale.setScalar(R);
        obj.userData.spin = 0;
      }
      addBody({ key: 'p' + p.idx, kind: 'planet', name: opts.planetName(p), r: R || 1000, obj, data: p, unresolved: !obj, posAt: (ms) => sceneOfEcl(keplerPos(el, ms)) },
        'planet');
      const pts = [];
      for (let k = 0; k < 200; k++) pts.push(keplerPos(el, simMs + (k / 200) * Pms));
      orbitLine(pts, 0x4a7fc0, look.kind === 'unresolved' ? 0.25 : 0.5, () => [0, 0, 0], 'planet');
    });
    // companions at their catalog separation
    (systemStars || []).filter((c) => c.i !== star.i).forEach((c) => {
      const off = sceneOfEcl(eqToEcl([(c.x - star.x) * LY_KM, (c.y - star.y) * LY_KM, (c.z - star.z) * LY_KM]));
      addBody(starBody(c, 'c' + c.i, off), 'star comp');
    });
    void sb;
  }

  // ---------------------------------------------------------------- per-frame state
  function computeWorld(ms) {
    bodies.forEach((b) => { if (b.pre) b.pre(ms); });
    bodies.forEach((b) => {
      if (b.posAt) b.world = b.posAt(ms);
      else if (b.pos) b.world = b.pos();
    });
    bodies.forEach((b) => { if (b.kind === 'moon') b.world = add(b.parent.world, sceneOfEcl(b.geoAt(ms))); });
  }
  function orientBodies(ms) {
    const star = bodies[0];
    bodies.forEach((b) => {
      if (!b.obj) return;
      const lightDir = V3(norm(sub(star.world, b.world)));
      if (b.obj.userData.setLight && b.kind !== 'star') b.obj.userData.setLight(lightDir);
      let X, Y, Z;
      if (b.orient) {
        const ax = b.orient(ms);
        X = sceneOfEcl(ax.X); Y = sceneOfEcl(ax.Y); Z = sceneOfEcl(ax.Z);
      } else if (b.sync) {
        // tidally locked: prime meridian faces the parent, pole along the orbit normal
        X = norm(sub(b.parent.world, b.world));
        let N = sceneOfEcl(b.key === 'moon' ? moonNormalMeeus(ms) : orbitNormal(b.data));
        N = norm(sub(N, mul(X, dot(N, X))));
        Z = N; Y = cross(Z, X);
      } else return;
      const m = new THREE.Matrix4().makeBasis(V3(X), V3(Z), V3(mul(Y, -1)));
      b.obj.quaternion.setFromRotationMatrix(m);
    });
  }


  // ---------------------------------------------------------------- eclipses & shadows
  function updateShadows() {
    const star = bodies[0];
    if (!star) return;
    const rel = (b) => [b.world[0] - origin[0], b.world[1] - origin[1], b.world[2] - origin[2]];
    const sp = rel(star);
    bodies.forEach((b) => {
      const sh = b.obj?.userData.shadow;
      if (!sh) return;
      sh.uSun.value.set(sp[0], sp[1], sp[2], star.r);
      let cands;
      if (b.kind === 'moon') cands = bodies.filter((o) => o !== b && o.obj && (o === b.parent || o.parent === b.parent));
      else cands = bodies.filter((o) => o.obj && o.parent === b);
      if (cands.length > 8) {
        const me = b.world;
        cands = cands.map((o) => [o, o.r / len(sub(o.world, me))]).sort((x, y) => y[1] - x[1]).slice(0, 8).map((x) => x[0]);
      }
      cands.forEach((o, k) => {
        const p = rel(o);
        sh.uOcc.value[k].set(p[0], p[1], p[2], o.r);
        sh.uOccAtm.value[k] = o.key === 'earth' ? 1 : 0;
      });
      sh.uOccN.value = cands.length;
    });
  }

  // ---------------------------------------------------------------- navigation
  function viewDist(b) {
    if (b.kind === 'star' && b === bodies[0]) return overviewDist();
    if (b.kind === 'belt') return b.data.a * AU_KM * 0.6;
    return Math.max(b.r * 4, 30);
  }
  function overviewDist() {
    const maxR = Math.max(...orbits.filter((o) => o.kind === 'planet' || o.kind === 'belt').map((o) => o.r), bodies[0].r * 20);
    return Math.min(maxR * 2.6, HANDOFF_OUT_KM * 0.8);
  }
  /** Select = centre the body in the view, keeping the current viewing distance (then zoom in with the wheel). */
  function centerOn(b) {
    if (obs) { if (b) opts.onFocus?.(b); return; }
    if (!b || b === focus) return;
    const camWorld = add(origin, camera.position.toArray());
    const d = Math.max(len(sub(camWorld, b.world)), viewDist(b) * 0.5);
    flyTo(b, Math.min(d, HANDOFF_OUT_KM * 0.8), true);
  }
  function flyTo(b, dist, center = false) {
    if (!b) return;
    if (obs) { aim({ key: b.key }); return; }
    const from = origin.slice();
    const fromD = camera.position.length();
    const toD = dist || viewDist(b);
    const travel = len(sub(b.world, from));
    const mid = center ? Math.max(fromD, toD) : Math.max(fromD, toD, travel * 1.2);
    controls.stopZoom();
    flight = { b, from, fromD, toD, mid, t: 0, dur: travel > 0 ? 2.2 : 1.2 };
    focus = b;
    controls.enabled = false;
    opts.onFocus?.(b);
  }

  // ---------------------------------------------------------------- HUD
  function niceLen(km) {
    const p = Math.pow(10, Math.floor(Math.log10(km)));
    const m = km / p;
    return (m >= 5 ? 5 : m >= 2 ? 2 : 1) * p;
  }
  function fmtKm(km) {
    if (km >= 0.1 * AU_KM) return `${+(km / AU_KM).toPrecision(3)} AU`;
    if (km >= 1e6) return `${+(km / 1e6).toPrecision(3)} ${opts.t('rv.mkm')}`;
    if (km >= 1) return `${Math.round(km).toLocaleString()} km`;
    return `${Math.round(km * 1000)} m`;
  }
  function fmtLight(km) {
    const s = km / C_KM_S;
    if (s < 1) return `${(s * 1000).toFixed(0)} ms`;
    if (s < 120) return `${s.toFixed(1)} ${opts.t('rv.sec')}`;
    if (s < 7200) return `${(s / 60).toFixed(1)} ${opts.t('rv.min')}`;
    return `${(s / 3600).toFixed(1)} ${opts.t('rv.hour')}`;
  }
  function updateScale() {
    const d = camera.position.length();
    const H = container.clientHeight || 1;
    const kmPerPx = 2 * d * Math.tan(camera.fov * Math.PI / 360) / H;
    const L = niceLen(kmPerPx * 140);
    const px = L / kmPerPx;
    const earths = L / (2 * R_EARTH_KM);
    const extra = earths < 2e4 ? ` ≈ ${earths >= 10 ? Math.round(earths).toLocaleString() : earths.toPrecision(2)} ${opts.t('rv.earthD')}` : '';
    scaleEl.innerHTML = `<div class="bar" style="width:${px.toFixed(0)}px"></div><div>${fmtKm(L)}${extra} · ${opts.t('rv.light')} ${fmtLight(L)}</div>` +
      (focus ? `<div class="sub">${focus.name}: ${opts.t('rv.toSurface')} ${fmtKm(Math.max(0, d - focus.r))}${focus !== bodies[0] && bodies[0] ? ` · ${opts.t('rv.fromStar')} ${fmtKm(len(sub(focus.world, bodies[0].world)))} (${opts.t('rv.light')} ${fmtLight(len(sub(focus.world, bodies[0].world)))})` : ''}</div>` : '');
  }
  const RATES = [[0, '⏸'], [1, '1×'], [60, '1m/s'], [3600, '1h/s'], [86400, '1d/s'], [2592000, '30d/s']];
  function renderTime() {
    const dt = new Date(simMs);
    timeEl.innerHTML = `<span class="d">${dt.toLocaleString()}</span>` +
      RATES.map(([r, l]) => `<button data-rate="${r}" class="${r === rate ? 'on' : ''}">${l}</button>`).join('') +
      `<button data-now="1">${opts.t('rv.now')}</button>`;
  }
  timeEl.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.now) { simMs = Date.now(); rate = 1; } else rate = +b.dataset.rate;
    renderTime();
  });

  // ---------------------------------------------------------------- picking
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
    const rect = renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), camera);
    const hit = ray.intersectObjects(bodies.filter((b) => b.obj).map((b) => b.obj), true)[0];
    if (!hit) return;
    let o = hit.object;
    while (o && !bodies.find((b) => b.obj === o)) o = o.parent;
    const b = bodies.find((x) => x.obj === o);
    if (b && b !== focus) centerOn(b);
  });
  renderer.domElement.addEventListener('dblclick', (e) => {
    // double click: fly close to whatever is under the cursor (or the current focus)
    const rect = renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1), camera);
    const hit = ray.intersectObjects(bodies.filter((b) => b.obj).map((b) => b.obj), true)[0];
    let o = hit?.object;
    while (o && !bodies.find((b) => b.obj === o)) o = o.parent;
    flyTo(bodies.find((x) => x.obj === o) || focus);
  });

  // ---------------------------------------------------------------- observer mode (Earth's surface, or a territory's orbit)
  // The camera stands still at a real place; the sky turns overhead. Field of view runs from naked eye to telescope.
  let obs = null;   // { key, ground, lat, lon, az, alt, fov, track, slew, frame, world }
  const sphere = new THREE.SphereGeometry(500, 64, 32);
  const atmoU = { uUp: { value: new THREE.Vector3(0, 1, 0) }, uSun: { value: new THREE.Vector3(1, 0, 0) }, uSunAlt: { value: 0 }, uLum: { value: 0 } };
  const atmoScene = new THREE.Scene(), postScene = new THREE.Scene();
  atmoScene.add(new THREE.Mesh(sphere, new THREE.ShaderMaterial({ vertexShader: ATMO_VS, fragmentShader: ATMO_SKY_FS, uniforms: atmoU, side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: false })));
  const groundMesh = new THREE.Mesh(sphere, new THREE.ShaderMaterial({ vertexShader: ATMO_VS, fragmentShader: GROUND_FS, uniforms: atmoU, side: THREE.BackSide, depthWrite: false, depthTest: false }));
  const airMesh = new THREE.Mesh(sphere, new THREE.ShaderMaterial({ vertexShader: ATMO_VS, fragmentShader: AIR_FS, uniforms: atmoU, side: THREE.BackSide, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending }));
  airMesh.renderOrder = 1;
  postScene.add(groundMesh, airMesh);
  // point images of unresolved bodies (planets, moons, asteroids) for the observer
  const PT_MAX = 256;
  const ptGeo = new THREE.BufferGeometry();
  ptGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PT_MAX * 3), 3));
  ptGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(PT_MAX * 3), 3));
  ptGeo.setAttribute('size', new THREE.BufferAttribute(new Float32Array(PT_MAX), 1));
  ptGeo.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(PT_MAX), 1));
  const ptPoints = new THREE.Points(ptGeo, new THREE.ShaderMaterial({ vertexShader: PTS_VS, fragmentShader: PTS_FS, uniforms: { pr: PR }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  ptPoints.frustumCulled = false;
  const corona = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xfff4e0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 }));
  const cardinalEls = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].map((k, i) => {
    const el = document.createElement('div'); el.className = 'rv-card' + (i % 2 ? ' minor' : ''); el.dataset.k = k; hud.appendChild(el); el._az = i * 45; return el;
  });
  const dsoLblPool = [];
  function dsoLabel(i) {
    if (!dsoLblPool[i]) {
      const el = document.createElement('div'); el.className = 'rv-dso';
      el.addEventListener('click', (e) => { e.stopPropagation(); if (el._q) opts.onDso?.(el._q.o); });
      el.addEventListener('dblclick', (e) => { e.stopPropagation(); if (el._q) aim({ dso: el._q.o.id }); });
      hud.appendChild(el); dsoLblPool[i] = el;
    }
    return dsoLblPool[i];
  }
  // names of the layers inside a star that has been cut open
  const layerPool = [];
  const lp = new THREE.Vector3(), ln = new THREE.Vector3();
  function updateLayers(w, h) {
    let n = 0;
    for (const b of bodies) {
      if (!b.star || obs) continue;
      const camD = camera.position.distanceTo(b.obj.position);
      if (camD > b.r * 9 || camD < b.r * 1.15) continue;
      for (const l of b.star.userData.cutLabels()) {
        lp.copy(l.p).multiplyScalar(b.r).add(b.obj.position);
        if (ln.copy(camera.position).sub(lp).dot(l.n) < 0) continue;       // that face is turned away
        lp.project(camera);
        if (lp.z > 1 || Math.abs(lp.x) > 1 || Math.abs(lp.y) > 1) continue;
        if (!layerPool[n]) { layerPool[n] = document.createElement('div'); layerPool[n].className = 'rv-layer'; hud.appendChild(layerPool[n]); }
        const el = layerPool[n++], txt = opts.layerName?.(l.key) || l.key;
        if (el.textContent !== txt) el.textContent = txt;
        el.style.display = 'block';
        el.style.transform = `translate(-50%, -50%) translate(${((lp.x + 1) / 2 * w) | 0}px, ${((1 - lp.y) / 2 * h) | 0}px)`;
      }
    }
    for (let i = n; i < layerPool.length; i++) layerPool[i].style.display = 'none';
  }
  const D2R = Math.PI / 180;
  const dirOf = (az, alt, f) => {
    const ca = Math.cos(alt * D2R), sa = Math.sin(alt * D2R), cz = Math.cos(az * D2R), sz = Math.sin(az * D2R);
    return [0, 1, 2].map((k) => ca * (cz * f.north[k] + sz * f.east[k]) + sa * f.up[k]);
  };
  /** Local frame of the observer: Earth = WGS84 horizon frame; elsewhere = orbit on the planet's night side. */
  function obsFrame(ms) {
    const b = bodies.find((x) => x.key === obs.key);
    if (!b) return null;
    if (obs.ground) {
      const f = horizonFrame(ms, obs.lat, obs.lon);
      return { ...f, world: add(b.world, f.pos), body: b };
    }
    const star = bodies[0];
    let u = b === star ? [0, 1, 0] : norm(sub(b.world, star.world));
    const world = b === star ? [0, b.r * 40, 0] : add(b.world, mul(u, b.r * 5));   // high orbit: the planet hides only ~12° around the nadir
    let north = sub([0, 1, 0], mul(u, u[1]));
    if (len(north) < 1e-6) north = [1, 0, 0];
    north = norm(north);
    return { up: u, north, east: cross(north, u), world, body: b };
  }
  function targetDir(tg, f) {
    if (!tg || !f) return null;
    if (tg.dso) { const q = dsoQuads.find((x) => x.o.id === tg.dso); return q ? q.dir : null; }
    const b = bodies.find((x) => x.key === tg.key);
    return b ? norm(sub(b.world, f.world)) : null;
  }
  /** Point the telescope at a body ({key}) or deep-sky object ({dso}); it then tracks the target as the sky turns. */
  function aim(tg, fov) {
    if (!obs) return;
    const f = obsFrame(simMs); const d = targetDir(tg, f);
    if (!d) return;
    const { alt, az } = altAz(f, d);
    let to = az; if (to - obs.az > 180) to -= 360; if (obs.az - to > 180) to += 360;
    obs.slew = { a0: obs.az, h0: obs.alt, f0: obs.fov, a1: to, h1: Math.max(-89.9, Math.min(89.9, alt)), f1: fov || obs.fov, t: 0 };
    obs.track = tg;
  }
  // drag = turn the view (grab the sky), wheel / pinch = field of view
  let drag = null, pinchO = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { if (obs) { drag = { x: e.clientX, y: e.clientY }; renderer.domElement.setPointerCapture?.(e.pointerId); } });
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (!obs || !drag || pinchO) return;
    const k = obs.fov / (container.clientHeight || 1);
    obs.az = (obs.az - (e.clientX - drag.x) * k / Math.max(0.2, Math.cos(obs.alt * D2R)) + 360) % 360;
    obs.alt = Math.max(-89.9, Math.min(89.9, obs.alt + (e.clientY - drag.y) * k));
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 0) { obs.track = null; obs.slew = null; }
    drag = { x: e.clientX, y: e.clientY };
  });
  renderer.domElement.addEventListener('pointerup', () => { drag = null; });
  renderer.domElement.addEventListener('wheel', (e) => {
    if (!obs) return;
    e.preventDefault();
    obs.fov = Math.max(0.004, Math.min(120, obs.fov * Math.exp(e.deltaY * 0.0012)));
    obs.slew = null;
  }, { passive: false });
  renderer.domElement.addEventListener('touchmove', (e) => {
    if (!obs || e.touches.length !== 2) { pinchO = null; return; }
    const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    if (pinchO) obs.fov = Math.max(0.004, Math.min(120, obs.fov * pinchO / d));
    pinchO = d;
  }, { passive: true });
  renderer.domElement.addEventListener('touchend', () => { pinchO = null; });

  /** Sun altitude (°) and the sky brightness factor, including the Moon covering the Sun. */
  function skyLight(f) {
    const sun = bodies[0];
    const toSun = sub(sun.world, f.world), dS = len(toSun);
    const sAlt = Math.asin(Math.max(-1, Math.min(1, dot(norm(toSun), f.up)))) / D2R;
    let lum = sAlt >= 0 ? 0.6 + 0.4 * Math.min(1, sAlt / 20) : 0.6 * Math.exp(sAlt / 2.6);
    let cover = 0;
    const moon = bodies.find((x) => x.key === 'moon');
    if (moon && f.body.key === 'earth') {
      const toMoon = sub(moon.world, f.world), dM = len(toMoon);
      const s = Math.acos(Math.max(-1, Math.min(1, dot(toSun, toMoon) / (dS * dM))));
      cover = diskCover(Math.asin(sun.r / dS), Math.asin(moon.r / dM), s);
      lum *= Math.max(0.002, Math.pow(1 - cover, 1.6));
    }
    return { sAlt, lum, cover, toSun: norm(toSun) };
  }
  /** Limiting magnitude: aperture grows as the field narrows; daylight washes the faint end away. */
  const limitMag = (fov, lum) => 6.3 + 4.5 * Math.log10(Math.max(1, 60 / fov)) - 10 * Math.pow(Math.min(1, lum), 0.3);

  // meteors: shower radiants and ZHR from the IMO; individual meteors are random draws from those rates
  function solarLon(ms) {
    const e = bodies.find((x) => x.key === 'earth');
    if (!e) return 0;
    const ec = [e.world[0], -e.world[2], e.world[1]];
    return ((Math.atan2(-ec[1], -ec[0]) / D2R) % 360 + 360) % 360;
  }
  function spawnMeteors(f, dtSim, lim) {
    if (!obs.ground || !meteorGroup || rate <= 0 || rate > 3600) return;   // above 1 m/s it reads as a time-lapse
    const lam = solarLon(simMs);
    for (const [code, sh] of Object.entries(SHOWERS)) {
      const dl = Math.abs(((lam - sh.lam) + 540) % 360 - 180);
      const zhr = sh.zhr * Math.pow(10, -sh.B * dl);
      if (zhr < 1) continue;
      const rad = eqToScene([Math.cos(sh.dec * D2R) * Math.cos(sh.ra * D2R), Math.cos(sh.dec * D2R) * Math.sin(sh.ra * D2R), Math.sin(sh.dec * D2R)]);
      const h = dot(rad, f.up);
      if (h <= 0) continue;
      const perHour = zhr * h * Math.pow(sh.r, Math.min(0, lim - 6.5));
      let n = perHour / 3600 * dtSim;
      for (; n > 0 && meteors.length < 40; n -= 1) {
        if (n < 1 && Math.random() > n) break;
        // a start point 15–80° from the radiant, moving away from it along a great circle
        const away = (15 + Math.random() * 65) * D2R, th = Math.random() * Math.PI * 2;
        let p1 = sub([0, 0, 1], mul(rad, rad[2])); if (len(p1) < 1e-6) p1 = [1, 0, 0]; p1 = norm(p1);
        const p2 = cross(rad, p1);
        const t = add(mul(p1, Math.cos(th)), mul(p2, Math.sin(th)));
        const start = add(mul(rad, Math.cos(away)), mul(t, Math.sin(away)));
        if (dot(start, f.up) < 0.05) continue;
        const m = lim - (-Math.log(Math.random() + 1e-9)) / Math.log(sh.r);
        const length = (4 + Math.random() * 14) * D2R * Math.sin(away);
        // a thin quad (WebGL lines are one pixel wide): tail transparent, head bright
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
        g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12), 3));
        g.setIndex([0, 1, 2, 0, 2, 3]);
        const line = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, side: THREE.DoubleSide }));
        line.frustumCulled = false;
        meteorGroup.add(line);
        meteors.push({ line, start, rad, t, length, life: 0, dur: (0.25 + Math.random() * 0.5) * 40 / sh.v, bright: Math.min(1, Math.max(0.25, (lim - m) / 4)), code });
      }
    }
  }
  function updateMeteors(dtReal) {
    for (let i = meteors.length - 1; i >= 0; i--) {
      const m = meteors[i];
      m.life += dtReal;
      const u = m.life / m.dur;
      if (u >= 1.3) { meteorGroup.remove(m.line); m.line.geometry.dispose(); meteors.splice(i, 1); continue; }
      const along = (s) => { const a = Math.acos(Math.max(-1, Math.min(1, dot(m.start, m.rad)))) + m.length * s; return add(mul(m.rad, Math.cos(a)), mul(m.t, Math.sin(a))); };
      const head = along(Math.min(1, u)), tail = along(Math.max(0, Math.min(1, u) - 0.35));
      const P = m.line.geometry.attributes.position, C = m.line.geometry.attributes.color;
      const px = 2 * Math.tan(camera.fov * Math.PI / 360) / (container.clientHeight || 1);   // one pixel, in radians
      const side = norm(cross(sub(head, tail), head)), wH = px * (1.2 + 2.2 * m.bright), wT = px * 0.4;
      const pt = (v, sgn, w) => mul(add(v, mul(side, sgn * w)), 900);
      P.setXYZ(0, ...pt(tail, -1, wT)); P.setXYZ(1, ...pt(tail, 1, wT)); P.setXYZ(2, ...pt(head, 1, wH)); P.setXYZ(3, ...pt(head, -1, wH));
      const fade = u > 1 ? Math.max(0, 1 - (u - 1) / 0.3) : 1, b = m.bright * fade;
      C.setXYZ(0, 0, 0, 0); C.setXYZ(1, 0, 0, 0); C.setXYZ(2, b, b * 0.97, b * 0.9); C.setXYZ(3, b, b * 0.97, b * 0.9);
      P.needsUpdate = true; C.needsUpdate = true;
    }
  }

  let lastLight = null;
  /** One observer frame: place the camera, light the sky, size the point images. */
  function observerStep(dt, dtSim) {
    const f = obsFrame(simMs);
    if (!f) return;
    obs.frame = f;
    origin = f.world.slice();
    if (obs.slew) {
      const s = obs.slew; s.t = Math.min(1, s.t + dt / 1.4);
      const e = s.t * s.t * (3 - 2 * s.t);
      obs.az = ((s.a0 + (s.a1 - s.a0) * e) % 360 + 360) % 360; obs.alt = s.h0 + (s.h1 - s.h0) * e;
      obs.fov = Math.exp(Math.log(s.f0) + (Math.log(s.f1) - Math.log(s.f0)) * e);
      if (s.t >= 1) obs.slew = null;
    } else if (obs.track) {
      const d = targetDir(obs.track, f);
      if (d) { const aa = altAz(f, d); obs.az = aa.az; obs.alt = Math.max(-89.9, Math.min(89.9, aa.alt)); }
    }
    camera.position.set(0, 0, 0);
    camera.up.set(...f.up);
    const look = dirOf(obs.az, obs.alt, f);
    camera.lookAt(look[0], look[1], look[2]);
    camera.fov = bgCam.fov = obs.fov;
    camera.near = 1; camera.updateProjectionMatrix(); bgCam.updateProjectionMatrix();
    skyBoost.value = 1.45;
    const L = obs.ground ? skyLight(f) : { sAlt: -90, lum: 0, cover: 0, toSun: [1, 0, 0] };
    lastLight = L;
    atmoU.uUp.value.set(...f.up); atmoU.uSun.value.set(...L.toSun); atmoU.uSunAlt.value = L.sAlt; atmoU.uLum.value = L.lum;
    // totality: the corona becomes visible around the covered Sun (shape illustrative)
    const sun = bodies[0];
    const total = obs.ground ? Math.max(0, Math.min(1, (L.cover - 0.985) / 0.015)) : 0;
    corona.material.opacity = total * 0.4;
    // from the ground prominences and corona only show while the Moon hides the disk
    if (sun.star) for (const m of sun.star.userData.fx) m.visible = !obs.ground || total > 0;
    corona.position.set(sun.world[0] - origin[0], sun.world[1] - origin[1], sun.world[2] - origin[2]);
    corona.scale.setScalar(sun.r * 7);
    const lim = limitMag(obs.fov, L.lum);
    // point images
    const H = container.clientHeight || 1, pxPerRad = (H / 2) / Math.tan(obs.fov * Math.PI / 360);
    const P = ptGeo.attributes.position, C = ptGeo.attributes.color, Z = ptGeo.attributes.size, A = ptGeo.attributes.alpha;
    let n = 0;
    obs.mags = new Map();
    for (const b of bodies) {
      if (b === f.body || b.kind === 'star' || b.kind === 'belt' || n >= PT_MAX) continue;
      const rel = sub(b.world, origin), dl = len(rel);
      const toSunB = sub(sun.world, b.world), r = len(toSunB);
      const i = Math.acos(Math.max(-1, Math.min(1, dot(toSunB, mul(rel, -1)) / (r * dl)))) / D2R;
      let B = 0;
      if (b.key === 'saturn' && b.orient) { const ax = b.orient(simMs); B = Math.asin(Math.max(-1, Math.min(1, dot(norm(sceneOfEcl(ax.Z)), norm(rel))))); }
      const m = magnitude(b.key, b.r, r / AU_KM, dl / AU_KM, i, B);
      obs.mags.set(b, m);
      const disk = b.r / dl * pxPerRad;
      let a = Math.max(0, Math.min(1, (lim - m) / 2)) * (1 - Math.max(0, Math.min(1, (disk - 1.5) / 2.5)));
      if (b.obj && b.kind !== 'minor' && disk > 4) a = 0;
      if (a <= 0.01) continue;
      P.setXYZ(n, rel[0], rel[1], rel[2]);
      const c = PT_COLOR[b.key] || [0.92, 0.93, 1];
      C.setXYZ(n, c[0], c[1], c[2]);
      Z.setX(n, Math.max(3, Math.min(24, 3 + (lim - m) * 1.5)));
      A.setX(n, a);
      n++;
    }
    ptGeo.setDrawRange(0, n);
    P.needsUpdate = C.needsUpdate = Z.needsUpdate = A.needsUpdate = true;
    updateDso(obs.fov);
    if (obs.ground) spawnMeteors(f, dtSim, Math.min(6.5, lim));
    updateMeteors(dt);
  }
  /** Observer HUD: horizon compass, deep-sky labels, pointing read-out. */
  function observerHud(w, h) {
    const f = obs.frame; if (!f) return;
    for (const el of cardinalEls) {
      const d = dirOf(el._az, 0, f);
      tmp.set(d[0] * 1e6, d[1] * 1e6, d[2] * 1e6).project(camera);
      const vis = tmp.z < 1 && Math.abs(tmp.x) < 1.05 && Math.abs(tmp.y) < 1.05 && (obs.ground || !el.classList.contains('minor'));
      el.style.display = vis ? 'block' : 'none';
      if (vis) { el.textContent = opts.t('obs.dir.' + el.dataset.k); el.style.transform = `translate(-50%, -50%) translate(${((tmp.x + 1) / 2 * w) | 0}px, ${((1 - tmp.y) / 2 * h) | 0}px)`; }
    }
    let n = 0;
    const placed = [];
    for (const q of dsoQuads) {
      const o = q.o;
      if (obs.fov > 70 && !(o.m != null && o.m < 3.5) && o.t !== 'gc0') continue;
      if (obs.ground && (lastLight?.lum || 0) > 0.15) continue;
      if (obs.ground && dot(q.dir, f.up) < 0) continue;
      tmp.set(q.dir[0] * 1e6, q.dir[1] * 1e6, q.dir[2] * 1e6).project(camera);
      if (tmp.z > 1 || Math.abs(tmp.x) > 0.97 || Math.abs(tmp.y) > 0.97) continue;
      const sx = (tmp.x + 1) / 2 * w, sy = (1 - tmp.y) / 2 * h;
      if (placed.some((p) => Math.abs(p[0] - sx) < 60 && Math.abs(p[1] - sy) < 14)) continue;
      placed.push([sx, sy]);
      const el = dsoLabel(n++);
      if (el._q !== q) { el._q = q; el.textContent = opts.dsoName ? opts.dsoName(o) : o.id; el.className = 'rv-dso t-' + o.t; }
      el.style.display = 'block';
      el.style.transform = `translate(${(sx + 6) | 0}px, ${(sy - 8) | 0}px)`;
    }
    for (let i = n; i < dsoLblPool.length; i++) dsoLblPool[i].style.display = 'none';
    const look = dirOf(obs.az, obs.alt, f), rd = raDec(look);
    const fovTxt = obs.fov >= 1 ? `${obs.fov.toFixed(obs.fov < 10 ? 1 : 0)}°` : obs.fov * 60 >= 1 ? `${(obs.fov * 60).toFixed(1)}′` : `${(obs.fov * 3600).toFixed(0)}″`;
    scaleEl.innerHTML = `<div>${opts.t('obs.az')} ${obs.az.toFixed(1)}° · ${opts.t('obs.alt')} ${obs.alt.toFixed(1)}° · ${opts.t('obs.fov')} ${fovTxt}</div>` +
      `<div class="sub">RA ${Math.floor(rd.ra)}h${String(Math.floor((rd.ra % 1) * 60)).padStart(2, '0')}m · Dec ${rd.dec >= 0 ? '+' : ''}${rd.dec.toFixed(1)}° (J2000)` +
      (lastLight && obs.ground ? ` · ${opts.t('obs.sunAlt')} ${lastLight.sAlt.toFixed(1)}°${lastLight.cover > 0.001 ? ` · ${opts.t('obs.cover')} ${(lastLight.cover * 100).toFixed(1)}%` : ''}` : '') + `</div>`;
  }
  function observe(cfg) {
    if (!bodies.length) return;
    const prev = obs;
    obs = { key: cfg.key || 'earth', ground: (cfg.key || 'earth') === 'earth', lat: cfg.lat ?? 0, lon: cfg.lon ?? 0,
      az: cfg.az ?? prev?.az ?? 180, alt: cfg.alt ?? prev?.alt ?? 30, fov: cfg.fov ?? prev?.fov ?? 80, track: null, slew: null };
    flight = null; upBlend = null; controls.enabled = false;
    const b = bodies.find((x) => x.key === obs.key);
    focus = b || bodies[0];
    bodies.forEach((x) => { if (x.obj) x.obj.visible = !(obs.ground && x === b); });
    if (sbPoints) sbPoints.visible = false;
    if (ptPoints.parent !== scene) scene.add(ptPoints);
    if (corona.parent !== scene) scene.add(corona);
    computeWorld(simMs);
    if (cfg.target) aim(cfg.target, cfg.fov);
  }
  function unobserve() {
    if (!obs) return;
    const b = bodies.find((x) => x.key === obs.key);
    obs = null;
    bodies.forEach((x) => { if (x.obj) x.obj.visible = true; if (x.star) for (const m of x.star.userData.fx) m.visible = true; });
    if (sbPoints) sbPoints.visible = true;
    scene.remove(ptPoints); scene.remove(corona);
    cardinalEls.forEach((el) => { el.style.display = 'none'; });
    dsoLblPool.forEach((el) => { el.style.display = 'none'; });
    meteors.forEach((m) => meteorGroup?.remove(m.line)); meteors = [];
    camera.fov = bgCam.fov = 50; camera.updateProjectionMatrix(); bgCam.updateProjectionMatrix();
    skyBoost.value = 1;
    camera.up.set(0, 1, 0);
    controls.enabled = true;
    focus = b || bodies[0]; origin = focus.world.slice();
    camera.position.set(0, 0.4, 1).normalize().multiplyScalar(viewDist(focus) * 1.5);
    controls.target.set(0, 0, 0);
    controls.update();
    updateDso(50);
    opts.onFocus?.(focus);
  }

  /** Observer sees each body where it was when its light left (Jupiter: 35–52 min ago). */
  function lightTime() {
    const f = obsFrame(simMs); if (!f) return;
    for (const b of bodies) {
      if (!b.posAt || b.key === obs.key || b.kind === 'minor' || b.kind === 'belt') continue;
      b._lt = len(sub(b.world, f.world)) / C_KM_S * 1000;
      b.world = b.posAt(simMs - b._lt);
    }
    for (const b of bodies) if (b.kind === 'moon' && b.parent && b.parent._lt) b.world = add(b.parent.world, sceneOfEcl(b.geoAt(simMs - b.parent._lt)));
  }
  function obsLabel(b) {
    const f = obs.frame;
    if (!f || b === f.body) return false;
    if (obs.ground && dot(norm(sub(b.world, f.world)), f.up) < -0.005) return false;
    if (b.kind === 'planet' || b.kind === 'star' || b.key === 'moon') return true;
    const m = obs.mags?.get(b);
    const lim = limitMag(obs.fov, lastLight?.lum || 0);
    if (b.kind === 'moon') return obs.fov < 12 && m != null && m < lim;
    return obs.fov < 5 && m != null && m < lim;
  }
  function targetInfo(tg) {
    const f = obs?.frame; const d = targetDir(tg, f);
    if (!d) return null;
    const out = { ...altAz(f, d), ...raDec(d) };
    if (tg.key) {
      const b = bodies.find((x) => x.key === tg.key);
      const dist = len(sub(b.world, f.world));
      Object.assign(out, { dist, lt: dist / C_KM_S, ang: 2 * Math.asin(Math.min(1, b.r / dist)) / D2R, mag: obs.mags?.get(b) ?? null, name: b.name });
    }
    return out;
  }

  // ---------------------------------------------------------------- loop
  const tmp = new THREE.Vector3();
  // full surface maps only for bodies big enough on screen to need them; meanwhile say that a better picture is coming
  const loadEl = document.createElement('div'); loadEl.className = 'rv-load'; container.appendChild(loadEl);
  function updateMaps(w, h) {
    const perRad = (h / 2) / Math.tan(camera.fov * Math.PI / 360);
    let wait = null;
    for (const b of bodies) {
      const maps = b.obj?.userData.maps; if (!maps) continue;
      const px = b.r / Math.max(b.r, camera.position.distanceTo(b.obj.position)) * perRad;       // radius in pixels
      if ((px > 45 || (b === focus && !obs && (flight || px > 12))) && !sharpen(maps) && px > 30 && (b === focus || !wait)) wait = b;
    }
    loadEl.style.display = wait ? 'block' : 'none';
    if (!wait) return;
    tmp.copy(wait.obj.position).project(camera);
    if (tmp.z > 1) { loadEl.style.display = 'none'; return; }
    const txt = opts.t('rv.sharpening'); if (loadEl.textContent !== txt) loadEl.textContent = txt;
    loadEl.style.transform = `translate(-50%, -50%) translate(${((tmp.x + 1) / 2 * w) | 0}px, ${((1 - tmp.y) / 2 * h) | 0}px)`;
  }
  let insetX = 0, insetY = 0;
  // close-ups of stars and planets are heavy: on a slow device give up sharpness before smoothness
  let slowSum = 0, slowN = 0;
  function adapt(ms) {
    if (opts.fixedQuality || ms > 400) return;                      // a pause, not a slow frame
    slowSum += ms;
    if (++slowN < 45) return;
    const avg = slowSum / slowN; slowSum = slowN = 0;
    if (avg > 36 && PR.value > 0.8) { PR.value = Math.max(0.75, PR.value * 0.75); renderer.setPixelRatio(PR.value); resize(); }
  }
  function frame() {
    if (!running) return;
    requestAnimationFrame(frame);
    const now = performance.now();
    adapt(now - lastPerf);
    const dt = Math.min(0.1, (now - lastPerf) / 1000); lastPerf = now;
    step(dt, now);
  }

  function step(dt, now) {
    if (!scene || !bgScene || !bodies.length) return;
    simMs += dt * 1000 * rate;
    computeWorld(simMs);
    if (obs) lightTime();
    orientBodies(simMs);

    if (obs) observerStep(dt, dt * rate);
    else if (flight) {
      flight.t = Math.min(1, flight.t + dt / flight.dur);
      const e = flight.t < 0.5 ? 2 * flight.t * flight.t : 1 - Math.pow(-2 * flight.t + 2, 2) / 2;
      const eo = Math.min(1, Math.max(0, (e - 0.12) / 0.76));
      const target = flight.b.world;
      origin = [0, 1, 2].map((k) => flight.from[k] + (target[k] - flight.from[k]) * (eo * eo * (3 - 2 * eo)));
      const l0 = Math.log(flight.fromD), l1 = Math.log(flight.mid), l2 = Math.log(flight.toD);
      const ld = (1 - e) * (1 - e) * l0 + 2 * e * (1 - e) * l1 + e * e * l2;
      const dir = camera.position.clone().normalize();
      if (flight.dir) dir.lerp(flight.dir, Math.min(1, dt * 3 + flight.t * flight.t * 0.2)).normalize();   // swing round to the sunlit side on the way
      camera.position.copy(dir.multiplyScalar(Math.exp(ld)));
      if (flight.t >= 1) { flight = null; controls.enabled = true; }
    } else if (focus) {
      origin = focus.world.slice();
    }
    if (!obs) {
    controls.minDistance = focus ? Math.max(focus.r * 1.02, 0.5) : 1;
    controls.maxDistance = 2e11;
    if (upBlend) {
      upBlend.t = Math.min(1, upBlend.t + dt / 1.2);
      camera.up.copy(upBlend.from).lerp(new THREE.Vector3(0, 1, 0), upBlend.t * upBlend.t * (3 - 2 * upBlend.t)).normalize();
      if (upBlend.t >= 1) { camera.up.set(0, 1, 0); upBlend = null; }
    }
    camera.near = Math.max(1e-3, (camera.position.length() - (focus?.r || 0)) * 0.01);
    camera.updateProjectionMatrix();
    controls.update();
    if (!flight && !handing && focus) {
      const camD = camera.position.length();
      // zoomed far out: hand back to the galaxy map, measured from the star this system belongs to
      if (camD > HANDOFF_OUT_KM && opts.onZoomOut) {
        const star = focus.kind === 'star' ? focus : bodies[0];
        const off = add(sub(origin, star.world), camera.position.toArray());
        handing = true;
        opts.onZoomOut({ starId: star.data.i, dir: rvToMap(norm(off)), ly: len(off) / LY_KM, up: rvToMap(camera.up.toArray()) });
      }
    }
    }

    bodies.forEach((b) => {
      if (b.obj) { b.obj.position.set(b.world[0] - origin[0], b.world[1] - origin[1], b.world[2] - origin[2]); b.update?.(now / 1000); if (b.obj.userData.update && b.kind !== 'star') b.obj.userData.update(now / 1000, 0); }
    });
    if (sbPoints) {
      sbPoints.material.uniforms.uDays.value = simMs / 86400000 + 2440587.5 - 2451545.0;
      sbPoints.material.uniforms.uOrigin.value.set(origin[0], origin[1], origin[2]);
    }
    updateShadows();
    const camD = camera.position.length();
    orbits.forEach((o) => {
      if (obs) { o.line.visible = false; return; }
      const c = o.centerFn();
      o.line.position.set(c[0] - origin[0], c[1] - origin[1], c[2] - origin[2]);
      // planet orbits fade when zoomed close to a body (avoid float32 jitter); moon orbits only near their planet
      let op = o.base;
      if (o.kind.startsWith('moon:')) op = camD < o.r * 60 ? o.base : camD < o.r * 300 ? o.base * 0.4 : 0;
      else if (camD < o.r * 0.001) op = o.base * 0.15;
      o.line.material.opacity = op;
      o.line.visible = op > 0.01;
    });

    // keep the subject in the part of the screen the side panel leaves free
    const room = (!obs && opts.sidePanel?.()) || [0, 0], vw = container.clientWidth, vh = container.clientHeight, ease = Math.min(1, dt * 6);
    insetX += (room[0] / 2 - insetX) * ease; insetY += (room[1] / 2 - insetY) * ease;
    for (const c of [camera, bgCam]) { if (Math.abs(insetX) + Math.abs(insetY) > 0.5) c.setViewOffset(vw, vh, insetX, insetY, vw, vh); else if (c.view?.enabled) c.clearViewOffset(); }
    bgCam.quaternion.copy(camera.quaternion);
    renderer.clear();
    renderer.render(bgScene, bgCam);
    if (obs?.ground) renderer.render(atmoScene, bgCam);
    renderer.clearDepth();
    renderer.render(scene, camera);
    if (obs?.ground) renderer.render(postScene, bgCam);

    // labels (declutter: moons hidden when they collapse onto their planet)
    const w = container.clientWidth, h = container.clientHeight;
    const screen = new Map();
    bodies.forEach((b) => {
      tmp.set(b.world[0] - origin[0], b.world[1] - origin[1], b.world[2] - origin[2]).project(camera);
      const vis = tmp.z < 1 && Math.abs(tmp.x) < 1.2 && Math.abs(tmp.y) < 1.2;
      screen.set(b, vis ? [(tmp.x + 1) / 2 * w, (1 - tmp.y) / 2 * h] : null);
    });
    const shown = [];
    bodies.forEach((b) => {
      const s = screen.get(b);
      let show = !!s;
      if (obs && show) show = obsLabel(b);
      else if (show && b.kind === 'minor' && b !== focus && (camD < 0.4 * AU_KM || shown.some((p) => Math.hypot(p[0] - s[0], p[1] - s[1]) < 26))) show = false;
      if (show && b.parent) { const ps = screen.get(b.parent); if (ps && Math.hypot(s[0] - ps[0], s[1] - ps[1]) < 16) show = false; }
      if (show && b.kind === 'planet' && b !== focus && bodies[0] !== focus && focus) {
        const fs = screen.get(focus); if (fs && Math.hypot(s[0] - fs[0], s[1] - fs[1]) < 10) show = false;
      }
      // once a body fills a good part of the view its name is in the panel; the label would only cover it
      if (show && !obs && b === focus && b.r / camD * h > 0.1 * h * Math.tan(camera.fov * Math.PI / 360) * 2) show = false;
      if (show) shown.push(s);
      b.label.style.display = show ? 'flex' : 'none';
      if (show) b.label.style.transform = `translate(${(s[0] - 5) | 0}px, ${(s[1] - 5) | 0}px)`;
      b.label.classList.toggle('focus', b === focus);
    });
    updateLayers(w, h);
    updateMaps(w, h);
    if (obs) { updateFeatures(0, 0); observerHud(w, h); } else {
      if (focus && focus.kind !== 'star' && focus.kind !== 'minor') loadFeatures(focus.key);
      updateFeatures(w, h);
      updateScale();
    }
    if ((now | 0) % 1000 < 20) timeEl.querySelector('.d') && (timeEl.querySelector('.d').textContent = new Date(simMs).toLocaleString());
  }

  return {
    /** Load what show() needs for this star (cached; parallel). */
    prepare: (star) => loadData(star.i === 0),
    async show(star, detail, systemStars, cam) {
      await loadData(star.i === 0);
      if (obs) { obs = null; skyBoost.value = 1; controls.enabled = true; camera.fov = bgCam.fov = 50; camera.updateProjectionMatrix(); bgCam.updateProjectionMatrix(); cardinalEls.forEach((el) => { el.style.display = 'none'; }); dsoLblPool.forEach((el) => { el.style.display = 'none'; }); }
      clearScene(); controls.stopZoom();
      buildSky([star.x, star.y, star.z]);
      if (star.i === 0) buildSol(detail); else buildExo(star, detail, systemStars);
      simMs = Date.now(); rate = 1; renderTime();
      computeWorld(simMs);
      focus = bodies[0]; origin = focus.world.slice();
      handing = false; flight = null;
      if (cam) {
        // continue the galaxy-map camera: same direction and distance, celestial north rolled to ecliptic north
        camera.position.set(...mapToRv(cam.dir)).normalize().multiplyScalar(Math.min(cam.ly * LY_KM, HANDOFF_OUT_KM * 0.95));
        if (cam.up) { camera.up.set(...mapToRv(cam.up)).normalize(); upBlend = { from: camera.up.clone(), t: 0 }; }
      } else {
        camera.up.set(0, 1, 0); upBlend = null;
        camera.position.set(0, 0.5, 1).normalize().multiplyScalar(overviewDist());
      }
      controls.update();
      resize();
      opts.onFocus?.(focus);
    },
    _debug: () => ({ flight, camD: camera.position.length(), focus: focus?.key, origin }),
    _flyDist(key, km) { const b = bodies.find((x) => x.key === key); if (b) flyTo(b, km); },
    _body: (key) => bodies.find((x) => x.key === key),
    _look(dirScene, km) { camera.position.set(dirScene[0], dirScene[1], dirScene[2]).normalize().multiplyScalar(km); },
    _top() { camera.position.set(0, camera.position.length(), 1); },
    _advance(sec, n = 40) { for (let k = 0; k < n; k++) step(sec / n, performance.now()); },
    /** Jump the simulation clock to a moment (paused) and frame a body, optionally from its sunward side. */
    jumpTo(ms, key, dist, fromSun = true) {
      simMs = ms; rate = 0; renderTime();
      computeWorld(simMs);
      const b = bodies.find((x) => x.key === key);
      if (!b) return;
      if (fromSun === 'shadow') {
        // look straight down the Moon's shadow axis where it meets the body (solar eclipse)
        const moon = bodies.find((x) => x.key === 'moon'), sun = bodies[0];
        const d = norm(sub(moon.world, sun.world)), o = sub(moon.world, b.world);
        const bb = 2 * dot(o, d), cc = dot(o, o) - b.r * b.r, disc = bb * bb - 4 * cc;
        const dir = disc > 0 ? norm(add(o, mul(d, (-bb - Math.sqrt(disc)) / 2))) : norm(sub(sun.world, b.world));
        camera.position.copy(V3(dir).multiplyScalar(camera.position.length()));
      } else if (fromSun) {
        const toSun = norm(sub(bodies[0].world, b.world));
        camera.position.copy(V3(toSun).multiplyScalar(camera.position.length()));
      }
      flyTo(b, dist);
    },
    /** Fly right up to a body, arriving on its sunlit side with a slice of night in view. */
    visit(key) {
      const b = bodies.find((x) => x.key === key); if (!b || obs) return false;
      // a planet of unknown size is only a point: stay far enough back to see it beside its star
      const wide = Math.min(1.9, Math.max(1, 0.95 / camera.aspect));       // on a narrow screen step back until the whole disk fits
      const near = b.unresolved ? Math.max(len(sub(b.world, bodies[0].world)) * 1.6, bodies[0].r * 8) : b.r * (b.data?.rings ? 7 : 4.5) * wide;
      flyTo(b, b.kind === 'star' ? b.r * 3.7 * wide : Math.max(near, 30));
      if (b.kind === 'star') return true;
      const u = norm(sub(bodies[0].world, b.world)), side = norm(cross([0, 1, 0], u));
      flight.dir = V3(norm(add(add(u, mul(side, 0.7)), [0, 0.35, 0])));
      return true;
    },
    /** Same, for a planet of the system on screen: Solar System bodies go by name, exoplanets by index. */
    visitPlanet(p) {
      if (this.visit(p.texture || 'p' + p.idx)) return true;
      if (p.type !== 'belt' || obs) return false;
      // the main belt has no body of its own: step back until the whole ring of real asteroids is in view, seen from above
      flyTo(bodies[0], p.a * AU_KM * 3.2);
      flight.dir = V3(norm([0.2, 1, 0.55]));
      return true;
    },
    /** Look at the star of this system from close up. */
    visitStar() { return bodies[0] ? this.visit(bodies[0].key) : false; },
    /** Cut an octant out of the star, open towards the camera (or close it again); returns the layers shown. */
    cutStar(on) {
      const b = bodies[0]; if (!b?.star || obs) return null;
      if (on) {
        const from = add(origin, camera.position.toArray());
        b.star.userData.setCut(true, norm(sub(from, b.world)));
        if (focus !== b || camera.position.length() > b.r * 8) flyTo(b, b.r * 3.7 * Math.min(1.9, Math.max(1, 0.95 / camera.aspect)));
      } else b.star.userData.setCut(false);
      return b.star.userData.layers;
    },
    starInfo: () => (bodies[0]?.star ? { kind: bodies[0].star.userData.kind, layers: bodies[0].star.userData.layers } : null),
    focusKey(key) { const b = bodies.find((x) => x.key === key); if (b) centerOn(b); },
    focusPlanetIdx(idx) { const b = bodies.find((x) => x.data && x.data.idx === idx && (x.kind === 'planet' || x.kind === 'belt')); if (b) centerOn(b); },
    releaseHandoff() { handing = false; },
    observe, unobserve, aim,
    observing: () => !!obs,
    setLocation(lat, lon) { if (obs) { obs.lat = lat; obs.lon = lon; } },
    setFov(fov) { if (obs) { obs.slew = { a0: obs.az, h0: obs.alt, f0: obs.fov, a1: obs.az, h1: obs.alt, f1: fov, t: 0 }; } },
    look(az, alt) { if (obs) { obs.track = null; obs.slew = { a0: obs.az, h0: obs.alt, f0: obs.fov, a1: az, h1: alt, f1: obs.fov, t: 0 }; } },
    setTime(ms, r) { simMs = ms; if (r != null) rate = r; renderTime(); },
    obsState: () => (obs ? { key: obs.key, ground: obs.ground, lat: obs.lat, lon: obs.lon, az: obs.az, alt: obs.alt, fov: obs.fov, track: obs.track,
      simMs, rate, sunAlt: lastLight?.sAlt, lum: lastLight?.lum, cover: lastLight?.cover } : null),
    targetInfo: (tg) => (obs ? targetInfo(tg) : null),
    /** Next moment (after fromMs, within maxH hours) the target stands above the horizon; null if it doesn't rise. */
    findRise(tg, fromMs, maxH = 48) {
      if (!obs) return null;
      const altAt = (ms) => { computeWorld(ms); const f = obsFrame(ms); const d = targetDir(tg, f); return d ? altAz(f, d).alt : -90; };
      let found = null, prev = altAt(fromMs);
      for (let t = fromMs + 600000; t <= fromMs + maxH * 3600000; t += 600000) {
        const a = altAt(t);
        if (a >= 3 && prev < 3) { let lo = t - 600000, hi = t; for (let k = 0; k < 12; k++) { const mid = (lo + hi) / 2; if (altAt(mid) >= 3) hi = mid; else lo = mid; } found = hi; break; }
        prev = a;
      }
      computeWorld(simMs);
      return found;
    },
    dsoList: () => dsoQuads.map((q) => q.o),
    _meteors: () => meteors.length,
    overview() { flyTo(bodies[0]); },
    bodies: () => bodies,
    epoch: () => moonData?.epoch,
    start() { if (!running) { running = true; lastPerf = performance.now(); resize(); frame(); } },
    stop() { running = false; },
  };
}
