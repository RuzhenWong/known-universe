// 3D star map. Catalog coordinates are equatorial light-years (x→RA 0h, z→north pole); world = (x, z, -y).
import * as THREE from 'three';
import { OrbitControls } from '../lib/OrbitControls.js';
import { specClass } from './astro.js';
import { milkyWay, loadDeepSky, armAnchors, armLine, armPaths, dsoSizeLy } from './galaxy.js';
import { createCosmos, STAGES, GC } from './cosmos.js';
import { ARM_INFO } from './structure.js';
import { NOISE } from './noise.js';
import { photo } from './textures.js';

const PC = 3.26156;
/** radius of the star catalogue, light years */
export const LIMIT_LY = 120;
/** zooming closer than this to a centred star hands the camera over to the true-scale system view (≈ 500 AU) */
export const HANDOFF_IN_LY = 0.008;

export function bvToRgb(bv, sp) {
  if (bv == null || isNaN(bv)) {
    const c = specClass(sp);
    bv = { O: -0.3, B: -0.15, A: 0.05, F: 0.4, G: 0.65, K: 1.0, M: 1.5, L: 2.0, D: 0.0 }[c] ?? 0.8;
  }
  bv = Math.max(-0.4, Math.min(2.0, bv));
  let r, g, b, t;
  if (bv < 0) { t = (bv + 0.4) / 0.4; r = 0.61 + 0.11 * t + 0.1 * t * t; } else if (bv < 0.4) { t = bv / 0.4; r = 0.83 + 0.17 * t; } else r = 1.0;
  if (bv < 0) { t = (bv + 0.4) / 0.4; g = 0.70 + 0.07 * t + 0.1 * t * t; } else if (bv < 0.4) { t = bv / 0.4; g = 0.87 + 0.11 * t; }
  else if (bv < 1.6) { t = (bv - 0.4) / 1.2; g = 0.98 - 0.16 * t; } else { t = (bv - 1.6) / 0.4; g = 0.82 - 0.5 * t * t; }
  if (bv < 0.4) b = 1.0; else if (bv < 1.5) { t = (bv - 0.4) / 1.1; b = 1.0 - 0.47 * t + 0.1 * t * t; } else { t = (bv - 1.5) / 0.5; b = 0.63 - 0.6 * t * t; }
  return [r, g, b];
}

const W = (s) => new THREE.Vector3(s.x, s.z, -s.y);

const STAR_VS = `
  attribute float size; attribute vec3 color; attribute float alpha;
  uniform float pr;
  varying vec3 vColor; varying float vAlpha;
  void main() {
    vColor = color; vAlpha = alpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float att = clamp(70.0 / -mv.z, 0.55, 2.4);
    gl_PointSize = size * pr * att;
    gl_Position = projectionMatrix * mv;
  }`;
const STAR_FS = `
  uniform float fade; varying vec3 vColor; varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    if (d > 1.0) discard;
    float core = exp(-d * d * 7.0);
    float halo = exp(-d * 3.0) * 0.35;
    gl_FragColor = vec4(vColor * (core + halo) + vec3(core * 0.5), (core + halo) * vAlpha * fade);
  }`;
const RING_VS = `
  attribute float size; attribute vec3 color;
  uniform float pr; varying vec3 vColor;
  void main() {
    vColor = color;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = size * pr * clamp(60.0 / -mv.z, 0.8, 1.8);
    gl_Position = projectionMatrix * mv;
  }`;
const RING_FS = `
  varying vec3 vColor;
  void main() {
    float d = length(gl_PointCoord - 0.5) * 2.0;
    float a = smoothstep(0.16, 0.0, abs(d - 0.78));
    if (a < 0.02) discard;
    gl_FragColor = vec4(vColor, a);
  }`;

const GAL_VS = `
  attribute float size; attribute vec3 color; attribute float alpha; attribute float arm; attribute vec3 tint;
  uniform float pr; uniform float fade; uniform float uArm; varying vec3 vColor; varying float vAlpha;
  void main() { vAlpha = alpha * fade; vColor = mix(color, tint, 0.42);
    if (uArm > -90.0) { if (abs(arm - uArm) < 0.5) { vColor = mix(color, tint, 0.75); vAlpha *= 1.7; } else vAlpha *= 0.3; } vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = size * pr; gl_Position = projectionMatrix * mv; }`;
const GAL_FS = `
  varying vec3 vColor; varying float vAlpha;
  void main() { float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard; float c = exp(-d * d * 4.0);
    gl_FragColor = vec4(vColor * c * vAlpha, c * vAlpha); }`;
const DSO_FS = `uniform sampler2D map; uniform float fade; varying vec2 vUv;
  void main() { vec3 c = max(texture2D(map, vUv).rgb - 0.045, 0.0) * 1.3; float m = smoothstep(1.0, 0.62, length(vUv - 0.5) * 2.0);
    gl_FragColor = vec4(c * m * fade, 1.0); }`;
const DSO_COLOR = { snr: [1, 0.55, 0.45], neb: [1, 0.45, 0.6], dark: [0.7, 0.6, 0.5], pn: [0.4, 0.95, 0.85], oc: [0.6, 0.8, 1], gc: [1, 0.85, 0.55],
  gal: [0.85, 0.75, 1], gc0: [1, 0.75, 0.3], bh: [0.75, 0.5, 1], star: [1, 0.95, 0.8] };

export function createMap(container, stars, opts) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x03040a);
  container.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.001, 4000);
  camera.position.set(0, 80, 160);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 0.5;
  controls.maxDistance = 1.6e11;   // the whole observable universe
  controls.zoomSpeed = 5;   // ~5 orders of magnitude between the whole map and one star system

  const labelLayer = document.createElement('div');
  labelLayer.className = 'labels';
  container.appendChild(labelLayer);

  const byId = new Map(stars.map((s) => [s.i, s]));
  const idx = new Map(stars.map((s, k) => [s.i, k]));
  const N = stars.length;
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N), alpha = new Float32Array(N);
  stars.forEach((s, k) => {
    const p = W(s); pos.set([p.x, p.y, p.z], k * 3);
    col.set(bvToRgb(s.ci, s.sp), k * 3);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('alpha', new THREE.BufferAttribute(alpha, 1));
  const uniforms = { pr: { value: renderer.getPixelRatio() }, fade: { value: 1 } };
  const points = new THREE.Points(geo, new THREE.ShaderMaterial({
    vertexShader: STAR_VS, fragmentShader: STAR_FS, uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  scene.add(points);

  // ----- reference grid: distance rings around the Sun + the catalogue limit
  const grid = new THREE.Group();
  for (let r = 20; r <= LIMIT_LY; r += 20) {
    const pts = [];
    for (let a = 0; a <= 128; a++) pts.push(new THREE.Vector3(Math.cos(a / 128 * Math.PI * 2) * r, 0, Math.sin(a / 128 * Math.PI * 2) * r));
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: r === LIMIT_LY ? 0x3d6fb0 : 0x1c2b44, transparent: true, opacity: r === LIMIT_LY ? 0.7 : 0.55 }));
    grid.add(line);
  }
  const boundary = new THREE.Mesh(new THREE.SphereGeometry(LIMIT_LY, 48, 24),
    new THREE.MeshBasicMaterial({ color: 0x2a5fa8, wireframe: true, transparent: true, opacity: 0.045, depthWrite: false }));
  grid.add(boundary);
  scene.add(grid);

  // ----- beyond the catalogue
  // stars of the naked-eye sky farther than the catalog ring (Hipparcos distances, HYG)
  const far = new THREE.Group();
  scene.add(far);
  fetch('data/sky.json').then((r) => r.json()).then((rows) => {
    const p = [], c = [], z = [], a = [];
    for (const [x, y, zz, M, ci] of rows) {
      const d = Math.hypot(x, y, zz);
      if (d <= 121) continue;
      p.push(x, zz, -y); c.push(...bvToRgb(ci)); z.push(Math.max(1.6, Math.min(5, 3 - 0.35 * M))); a.push(0.55);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    g.setAttribute('size', new THREE.Float32BufferAttribute(z, 1)); g.setAttribute('alpha', new THREE.Float32BufferAttribute(a, 1));
    farStars = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: GAL_VS, fragmentShader: GAL_FS, uniforms: { pr: uniforms.pr, fade: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    far.add(farStars);
  }).catch(() => {});
  let farStars = null;
  // the Milky Way: a model (Reid et al. 2019 arms, bar, bulge) — nobody has photographed it from outside
  const mw = milkyWay();
  const mwGeo = new THREE.BufferGeometry();
  const mwPos = new Float32Array(mw.pos.length);
  for (let k = 0; k < mw.lum.length; k++) { mwPos[k * 3] = mw.pos[k * 3]; mwPos[k * 3 + 1] = mw.pos[k * 3 + 2]; mwPos[k * 3 + 2] = -mw.pos[k * 3 + 1]; }
  mwGeo.setAttribute('position', new THREE.BufferAttribute(mwPos, 3));
  mwGeo.setAttribute('color', new THREE.BufferAttribute(mw.col, 3));
  // each arm carries a hint of the colour of its name; far away only a shuffled share of the points is drawn, so they never add up to a white blob
  const armOf = new Map(Object.values(ARM_INFO).map((a) => [a.path, a.color])), tint = new Float32Array(mw.col);
  for (let k = 0; k < mw.part.length; k++) if (mw.part[k] !== -1 && mw.col[k * 3 + 1] > 0.5) tint.set(armOf.get(mw.part[k]), k * 3);
  mwGeo.setAttribute('arm', new THREE.BufferAttribute(mw.part, 1)); mwGeo.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
  const order = new Uint32Array(mw.lum.length); for (let k = 0; k < order.length; k++) order[k] = k;
  { let s = 7; for (let k = order.length - 1; k > 0; k--) { s = (s * 1103515245 + 12345) % 2147483648; const j = s % (k + 1), q = order[k]; order[k] = order[j]; order[j] = q; } }
  mwGeo.setIndex(new THREE.BufferAttribute(order, 1));
  const uArm = { value: -99 };
  mwGeo.setAttribute('size', new THREE.BufferAttribute(new Float32Array(mw.lum.length).fill(2.6), 1));
  mwGeo.setAttribute('alpha', new THREE.BufferAttribute(mw.lum.map((l) => Math.min(1, l * 0.75)), 1));
  const mwFade = { value: 0 };
  const mwPoints = new THREE.Points(mwGeo, new THREE.ShaderMaterial({ vertexShader: GAL_VS, fragmentShader: GAL_FS, uniforms: { pr: uniforms.pr, fade: mwFade, uArm }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  mwPoints.frustumCulled = false;
  far.add(mwPoints);
  const css = (c) => `rgb(${c.map((x) => Math.round(x * 255)).join(',')})`;
  const armLabels = armAnchors().map((a) => {
    const el = document.createElement('div'); el.className = 'lbl arm'; el.dataset.key = a.key;
    el.style.color = css(ARM_INFO[a.key].color);
    el.addEventListener('click', (e) => { e.stopPropagation(); opts.onArm?.(a.key); });
    labelLayer.appendChild(el);
    return { el, arm: a.arm, p: new THREE.Vector3(a.eq[0], a.eq[2], -a.eq[1]) };
  });
  // centre lines of the arms: solid where masers have been measured, dashed where the arm is extrapolated
  const armLines = new THREE.Group(); far.add(armLines);
  armPaths().forEach((a, i) => {
    const col = new THREE.Color(...armOf.get(i)), { pts } = armLine(i, 2), hi = a.path[0][0];
    let run = [], was = null;
    const flush = () => {
      if (run.length > 1) {
        const o = { color: col, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
        const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(run), was ? new THREE.LineBasicMaterial(o) : new THREE.LineDashedMaterial({ ...o, dashSize: 900, gapSize: 900 }));
        if (!was) l.computeLineDistances();
        l.frustumCulled = false; l.userData = { arm: i, base: was ? 0.75 : 0.5 }; armLines.add(l);
      }
    };
    pts.forEach((e, k) => {
      const b = hi - k * 2, seen = a.seen.some(([x, y]) => b >= x && b <= y), p = new THREE.Vector3(e[0], e[2], -e[1]);
      if (was !== null && seen !== was) { run.push(p); flush(); run = []; }
      was = seen; run.push(p);
    });
    flush();
  });
  const cosmos = createCosmos(scene, uniforms.pr, NOISE);
  const cosEl = (it) => {                      // some structures are only built once the view is wide enough
    const el = it.el = document.createElement('div'); el.className = 'lbl cos k-' + it.kind; labelLayer.appendChild(el);
    if (it.kind !== 'ring') el.addEventListener('click', (e) => { e.stopPropagation(); opts.onCosmos?.(it); });
    return el;
  };
  cosmos.items.sort((a, b) => a.pri - b.pri);
  const homeEl = document.createElement('div'); homeEl.className = 'lbl cos k-home'; labelLayer.appendChild(homeEl);
  // famous deep-sky objects: survey cut-outs at true position and physical size, plus markers
  let dsos = [];
  const dsoGroup = new THREE.Group(); far.add(dsoGroup);
  const dsoFade = { value: 1 };
  const dsoLbl = new Map();
  let dsoMarks = null;
  loadDeepSky().then((list) => {
    dsos = list;
    const sets = [[[], [], []], [[], [], []]];      // markers: inside the Milky Way, other galaxies
    for (const o of list) {
      const [mp, mc, ms] = sets[o.t === 'gal' ? 1 : 0];
      const w = new THREE.Vector3(o.eq[0], o.eq[2], -o.eq[1]);
      o.w = w;
      mp.push(w.x, w.y, w.z); mc.push(...(DSO_COLOR[o.t] || [1, 1, 1])); ms.push(13);
      if (o.img) {
        const side = 2 * o.d * Math.tan(o.fov / 120 * Math.PI / 180);
        const pic = photo(`tex/dso/${o.id}.jpg`), tex = pic.tex;
        const m = new THREE.Mesh(new THREE.PlaneGeometry(side, side), new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
          fragmentShader: DSO_FS, uniforms: { map: { value: tex }, fade: dsoFade }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
        m.position.copy(w); m.userData.dso = o; m.userData.side = side; m.userData.pic = pic;
        dsoGroup.add(m);
      }
      const el = document.createElement('div'); el.className = 'lbl dso t-' + o.t; labelLayer.appendChild(el); dsoLbl.set(o.id, el);
      el.addEventListener('click', (e) => { e.stopPropagation(); opts.onDso?.(o); });
    }
    dsoMarks = sets.map(([mp, mc, ms]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(mp, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(mc, 3));
      g.setAttribute('size', new THREE.Float32BufferAttribute(ms, 1));
      const m = new THREE.Points(g, ringMatFar()); m.frustumCulled = false; far.add(m); return m;
    });
  }).catch(() => {});
  function ringMatFar() {
    return new THREE.ShaderMaterial({ vertexShader: `attribute float size; attribute vec3 color; uniform float pr; varying vec3 vColor;
      void main() { vColor = color; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * pr; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: RING_FS, uniforms: { pr: uniforms.pr }, transparent: true, depthWrite: false });
  }

  // ----- markers (rings): exoplanet hosts, temperate-planet hosts, selection
  const ringGeo = new THREE.BufferGeometry();
  const ringMat = new THREE.ShaderMaterial({ vertexShader: RING_VS, fragmentShader: RING_FS, uniforms: { pr: uniforms.pr }, transparent: true, depthWrite: false });
  const rings = new THREE.Points(ringGeo, ringMat);
  scene.add(rings);

  const state = { selected: null, labels: true };

  function refreshSizes() {
    stars.forEach((s, k) => {
      const M = s.M ?? 12;
      size[k] = Math.max(2.6, Math.min(13, 7.8 - 0.45 * M));
      alpha[k] = 0.95;
      if (state.sector) {           // highlighted sector: its members stand out, everything else recedes
        if (s.sec === state.sector) { size[k] *= 1.35; alpha[k] = 1; } else alpha[k] *= 0.22;
      }
      if (s.i === 0) size[k] = Math.max(size[k], 6.5);
    });
    geo.attributes.size.needsUpdate = true; geo.attributes.alpha.needsUpdate = true;
  }

  function refreshRings() {
    const list = [];
    const add = (s, c, sz) => list.push({ s, c, sz });
    if (state.markers !== false) for (const s of stars) {
      if (s.i === 0 || !s.ex) continue;
      if (s.lg) add(s, [0.95, 0.75, 0.3], 16); else add(s, [0.32, 0.62, 0.95], 11);
    }
    if (state.selected != null && byId.get(state.selected)) add(byId.get(state.selected), [1, 1, 1], 30);
    const p = new Float32Array(list.length * 3), c = new Float32Array(list.length * 3), z = new Float32Array(list.length);
    list.forEach((e, k) => { const w = W(e.s); p.set([w.x, w.y, w.z], k * 3); c.set(e.c, k * 3); z[k] = e.sz; });
    ringGeo.setAttribute('position', new THREE.BufferAttribute(p, 3));
    ringGeo.setAttribute('color', new THREE.BufferAttribute(c, 3));
    ringGeo.setAttribute('size', new THREE.BufferAttribute(z, 1));
    ringGeo.computeBoundingSphere();
  }

  // ----- labels
  const labelEls = new Map();
  function labelFor(id) {
    let el = labelEls.get(id);
    if (!el) { el = document.createElement('div'); el.className = 'lbl'; labelLayer.appendChild(el); labelEls.set(id, el); }
    return el;
  }
  function labelSet() {
    const ids = new Set();
    for (const s of stars) if (s.i === 0 || (s.src === 'HYG' && /^[A-Z][a-z]/.test(s.n) && !/^(Gl|GJ|HIP|HD|HYG|LHS|Wolf|Ross|LP|G |Gaia )/.test(s.n))) ids.add(s.i);
    if (state.selected != null) ids.add(state.selected);
    return ids;
  }
  let currentLabels = new Set();
  function refreshLabels() {
    currentLabels = state.labels ? labelSet() : new Set(state.selected != null ? [state.selected] : []);
    for (const [id, el] of labelEls) if (!currentLabels.has(id)) el.style.display = 'none';
  }

  // ----- resize
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  resize();

  // ----- picking (screen-space nearest)
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
  function pick(e) {
    const rect = renderer.domElement.getBoundingClientRect();
    const mx = e.clientX - rect.left, my = e.clientY - rect.top;
    let best = null, bestD = e.pointerType === 'touch' ? 26 : 16;
    const v = new THREE.Vector3();
    stars.forEach((s, k) => {
      if (alpha[k] <= 0.01) return;
      v.set(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]).project(camera);
      if (v.z > 1) return;
      const sx = (v.x + 1) / 2 * rect.width, sy = (1 - v.y) / 2 * rect.height;
      const d = Math.hypot(sx - mx, sy - my) - size[k] * 0.15;
      if (d < bestD) { bestD = d; best = s; }
    });
    const near = camera.position.distanceTo(controls.target);
    if (near > 2e5) best = null;                      // from out there the catalogue stars are one dot
    if (near > 2e5) bestD = e.pointerType === 'touch' ? 26 : 16;
    for (const o of dsos) {
      if (!dsoShown(o, near)) continue;
      v.copy(o.w).project(camera);
      if (v.z > 1) continue;
      const d = Math.hypot((v.x + 1) / 2 * rect.width - mx, (1 - v.y) / 2 * rect.height - my) - 2;
      if (d < bestD) { bestD = d; best = { dso: o }; }
    }
    for (const it of cosmos.items) {
      if (near < it.lo || near > it.hi || it.kind === 'ring' || it.kind === 'void' || it.kind === 'home') continue;
      v.copy(it.w).project(camera);
      if (v.z > 1) continue;
      const d = Math.hypot((v.x + 1) / 2 * rect.width - mx, (1 - v.y) / 2 * rect.height - my) - 2;
      if (d < bestD) { bestD = d; best = { cosmos: it }; }
    }
    return best;
  }
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
    const best = pick(e);
    if (best?.dso) opts.onDso?.(best.dso);
    else if (best?.cosmos) opts.onCosmos?.(best.cosmos);
    else if (best) opts.onSelect(best.i);
  });
  renderer.domElement.addEventListener('dblclick', (e) => {
    const best = pick(e);
    if (best && !best.dso && !best.cosmos && opts.onEnter) opts.onEnter(best.i);
  });

  // ----- camera flights: the target moves linearly, the distance changes logarithmically (smooth across scales)
  let flight = null;
  function flyTo(id, dist, opt = {}) {
    anchor = null;
    const s = byId.get(id); if (!s) return;
    const target = W(s);
    const dir = camera.position.clone().sub(controls.target).normalize();
    const fromD = camera.position.distanceTo(controls.target);
    controls.stopZoom();
    flight = { t: 0, fromT: controls.target.clone(), toT: target, dir, fromD, toD: dist ?? fromD, speed: opt.speed || 0.03, id, then: opt.then };
    state.centerId = id;
  }
  /** Select = put the star at the centre of the view without changing the viewing distance. */
  function centerOn(id) { flyTo(id); }
  /** Glide into a star until the true-scale view takes over. */
  function zoomInto(id) { flyTo(id, HANDOFF_IN_LY * 0.8, { speed: 0.012 }); }
  /** Which deep-sky objects make sense at this viewing distance. */
  const dsoShown = (o, d) => (o.t !== 'gal' ? d < 3e5 : o.d < 1e6 ? d < 5e6 : d >= 1e5 && d < Math.max(1.6e7, o.d * 14));
  // a scale of the ladder is framed around its own centre; zooming back in slides the view home to the Sun
  let anchor = null;
  const m31 = new THREE.Vector3(...[2.54e6].flatMap((d) => { const a = 10.685 * Math.PI / 180, b = 41.269 * Math.PI / 180; return [d * Math.cos(b) * Math.cos(a), d * Math.sin(b), -d * Math.cos(b) * Math.sin(a)]; }));
  const FRAME = {
    near: [new THREE.Vector3(), new THREE.Vector3(0, 0.45, 0.9)],
    mw: [GC.clone().multiplyScalar(0.92), cosmos.NGP.clone().add(new THREE.Vector3(0.25, 0.1, 0.35))],
    lg: [m31.clone().multiplyScalar(0.45), cosmos.SGZ.clone().add(new THREE.Vector3(0.3, 0.25, 0.2))],
    virgo: [cosmos.items.find((x) => x.id === 'virgo').w.clone().multiplyScalar(0.55), cosmos.SGZ.clone().add(new THREE.Vector3(0.2, 0.2, 0.25))],
    laniakea: [cosmos.items.find((x) => x.id === 'norma').w.clone().multiplyScalar(0.5), cosmos.SGZ.clone().add(new THREE.Vector3(0.12, 0.1, 0.12))],
    web: [new THREE.Vector3(), cosmos.SGZ.clone().add(new THREE.Vector3(0.35, 0.4, 0.2))],
    universe: [new THREE.Vector3(), cosmos.SGZ.clone().multiplyScalar(0.75).add(new THREE.Vector3(0.45, 0.55, 0.3))],
  };
  const widen = () => Math.max(1, 1.12 / Math.max(0.4, camera.aspect));         // narrow screens step further back
  function flyScale(id) {
    const s = STAGES.find((x) => x.id === id), f = FRAME[id]; if (!s) return;
    const wide = widen();
    const fromD = camera.position.distanceTo(controls.target), toD = Math.min(controls.maxDistance * 0.98, s.d * wide);
    controls.stopZoom(); state.centerId = null; state.handing = false; anchor = null;
    flight = { t: 0, fromT: controls.target.clone(), toT: f[0].clone(), dir: camera.position.clone().sub(controls.target).normalize(), dir2: f[1].clone().normalize(), fromD, toD,
      speed: 0.011 / Math.max(1, Math.abs(Math.log10(toD / fromD)) * 0.28), then: () => { anchor = f[0].lengthSq() ? { at: f[0].clone(), d: toD, last: f[0].clone() } : null; if (!anchor) state.centerId = 0; } };
  }
  const stageAt = (d) => (d < 3000 ? 'near' : d < 5e5 ? 'mw' : d < 2.4e7 ? 'lg' : d < 3.5e8 ? 'virgo' : d < 1.9e9 ? 'laniakea' : d < 2e10 ? 'web' : 'universe');
  let upBlend = null;  // roll correction after a hand-back from the true-scale view

  // ----- render loop
  const v = new THREE.Vector3();
  function frame() {
    requestAnimationFrame(frame);
    tick();
  }
  let lastTick = performance.now(), insetX = 0, insetY = 0;
  function tick() {
    const nowT = performance.now(), dtF = Math.min(4, (nowT - lastTick) / (1000 / 60));   // frames at 60 fps: same speed on 30/120 Hz screens
    lastTick = nowT;
    if (state.paused) return;
    if (flight) {
      flight.t = Math.min(1, flight.t + flight.speed * dtF);
      const e = flight.t < 0.5 ? 4 * flight.t ** 3 : 1 - Math.pow(-2 * flight.t + 2, 3) / 2;
      const d = flight.fromD * Math.pow(flight.toD / flight.fromD, e);
      // arrive over the star first, then finish the zoom; going out, the centre may only move as fast as the view widens
      const ep = flight.dir2 && flight.toD > flight.fromD ? Math.min(1, d / flight.toD * 1.02) : Math.min(1, e * 1.6);
      controls.target.lerpVectors(flight.fromT, flight.toT, ep);
      if (flight.dir2) { flight.dir0 = flight.dir0 || flight.dir.clone(); flight.dir.copy(flight.dir0).lerp(flight.dir2, Math.min(1, e * 1.1)); if (flight.dir.lengthSq() < 1e-4) flight.dir.copy(flight.dir2); flight.dir.normalize(); }
      camera.position.copy(controls.target).addScaledVector(flight.dir, d);
      if (flight.t >= 1) { const f = flight; flight = null; f.then?.(); }
    }
    if (upBlend) {
      upBlend.t = Math.min(1, upBlend.t + 0.025);
      camera.up.copy(upBlend.from).lerp(new THREE.Vector3(0, 1, 0), upBlend.t * upBlend.t * (3 - 2 * upBlend.t)).normalize();
      if (upBlend.t >= 1) { camera.up.set(0, 1, 0); upBlend = null; }
    }
    if (anchor && !flight) {
      if (controls.target.distanceTo(anchor.last) > anchor.d * 1e-3) anchor = null;                      // the visitor has moved the view: leave it alone
      else {
        const x = Math.max(0, Math.min(1, (camera.position.distanceTo(controls.target) / anchor.d - 0.06) / 0.5)), k = x * x * (3 - 2 * x);
        const to = anchor.at.clone().multiplyScalar(k), by = to.clone().sub(controls.target);
        controls.target.copy(to); camera.position.add(by); anchor.last.copy(to);
        if (k <= 0) { anchor = null; state.centerId = 0; controls.target.set(0, 0, 0); }
      }
    }
    // a centred star can be approached all the way down to its planetary system; panning away releases it
    if (state.centerId != null && !flight) {
      const c = byId.get(state.centerId);
      if (!c || controls.target.distanceTo(W(c)) > 1e-3) state.centerId = null;
    }
    controls.minDistance = state.centerId != null ? HANDOFF_IN_LY * 0.5 : 0.5;
    controls.update();
    const camD = camera.position.distanceTo(controls.target);
    const camR = camera.position.length();
    camera.near = Math.max(1e-6, camD * 1e-3);
    camera.far = Math.max(4000, (camR + camD) * 30 + 3e6 * (camD > 2e4 ? 1 : 0));
    // the side panel covers part of the screen: slide the picture into the free part
    const room = (camD > 2e4 && opts.sidePanel?.()) || [0, 0], ease = Math.min(1, 0.12 * dtF);
    insetX += (room[0] / 2 - insetX) * ease; insetY += (room[1] / 2 - insetY) * ease;
    if (Math.abs(insetX) + Math.abs(insetY) > 0.5) camera.setViewOffset(container.clientWidth, container.clientHeight, insetX, insetY, container.clientWidth, container.clientHeight); else if (camera.view?.enabled) camera.clearViewOffset();
    camera.updateProjectionMatrix();
    const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const w = container.clientWidth, h = container.clientHeight, pxPerRad = (h / 2) / Math.tan(camera.fov * Math.PI / 360);
    mwFade.value = sm(1500, 20000, camD);
    // the galaxy shrinks on screen: draw fewer of its points, then a single small picture
    mwGeo.setDrawRange(0, Math.round(order.length * Math.min(1, Math.pow(1.7e5 / camD, 1.55))));
    mwPoints.visible = camD < 3.2e6;
    if (farStars) { farStars.material.uniforms.fade.value = (1 - 0.7 * sm(30000, 150000, camD)) * (1 - sm(1.5e5, 4e5, camD)); farStars.visible = camD < 4e5; }
    uniforms.fade.value = 1 - 0.93 * sm(8000, 60000, camD); points.visible = camD < 3e5;
    grid.visible = camD < 2e4; rings.visible = camD < 8000;
    armLines.visible = camD > 9000 && camD < 6e5 && state.labels;
    if (armLines.visible) { const f = sm(9000, 40000, camD) * (1 - sm(3e5, 6e5, camD)); for (const l of armLines.children) l.material.opacity = f * l.userData.base * (uArm.value < -90 ? 1 : l.userData.arm === uArm.value ? 1.35 : 0.25); }
    if (dsoMarks) { dsoMarks[0].visible = camD < 3e5; dsoMarks[1].visible = camD < 5e6; }
    cosmos.update(camD, pxPerRad);
    if (state.centerId != null && !state.handing && camera.position.distanceTo(controls.target) < HANDOFF_IN_LY && opts.onZoomIn) {
      state.handing = true;
      const off = camera.position.clone().sub(controls.target);
      opts.onZoomIn(state.centerId, { dir: off.clone().normalize().toArray(), ly: off.length(), up: camera.up.toArray() });
    }
    for (const m of dsoGroup.children) {
      m.quaternion.copy(camera.quaternion);
      const o = m.userData.dso; m.visible = dsoShown(o, camD) || (o.t === 'gal' && camD < 1e5);
      if (m.visible && !m.userData.pic.asked && (camD > 1500 || flight?.dso === o) && m.userData.side / camera.position.distanceTo(m.position) * pxPerRad * m.scale.x > 7) m.userData.pic.ask(flight?.dso === o);
      // from far off a galaxy would be a speck: keep its picture large enough to recognise
      m.scale.setScalar(o.t === 'gal' && camD > 1e5 ? Math.max(1, 62 * camera.position.distanceTo(m.position) / pxPerRad / m.userData.side) : 1);
    }
    renderer.render(scene, camera);
    // labels
    const showCat = camD < 4000, placed = [];
    const wide = (s) => { let n = 0; for (const c of s) n += c > '⺀' ? 12 : 6.6; return n; };
    /** Reserve the box of a label starting at x; false if it would cover one already there. */
    const free = (x, y, txt) => { const x1 = x + wide(txt); if (placed.some((p) => x < p[1] && x1 > p[0] && Math.abs(p[2] - y) < 14)) return false; placed.push([x, x1, y]); return true; };
    v.set(0, 0, 0).project(camera);
    const homeOn = camD > 6000 && camD < 5e5 && v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1;
    homeEl.style.display = homeOn ? 'block' : 'none';
    if (homeOn) { const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h; const txt = opts.homeText?.() || ''; free(x, y - 4, '◉ ' + txt); if (homeEl.textContent !== txt) homeEl.textContent = txt; homeEl.style.transform = `translate(${(x + 8) | 0}px, ${(y - 8) | 0}px)`; }
    for (const a of armLabels) {
      const vis = state.labels && camD > 9000 && camD < 5e5;
      if (!vis) { a.el.style.display = 'none'; continue; }
      v.copy(a.p).project(camera);
      if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) { a.el.style.display = 'none'; continue; }
      const txt = opts.galaxyLabel ? opts.galaxyLabel(a.el.dataset.key) : a.el.dataset.key;
      if (!free((v.x + 1) / 2 * w - wide(txt) / 2, (1 - v.y) / 2 * h, txt)) { a.el.style.display = 'none'; continue; }
      a.el.style.display = 'block';
      a.el.classList.toggle('on', a.arm === uArm.value);
      if (a.el.textContent !== txt) a.el.textContent = txt;
      a.el.style.transform = `translate(-50%, -50%) translate(${((v.x + 1) / 2 * w) | 0}px, ${((1 - v.y) / 2 * h) | 0}px)`;
    }
    const cosLabel = (it) => {
      if (!it.el && (camD < it.lo || camD > it.hi)) return;
      const el = it.el || cosEl(it);
      if (!state.labels || camD < it.lo || camD > it.hi) { if (it._on) { el.style.display = 'none'; it._on = false; } return; }
      v.copy(it.w).project(camera);
      const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h;
      if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) { el.style.display = 'none'; it._on = false; return; }
      const txt = opts.cosmosName ? opts.cosmosName(it) : it.name[1];
      if (!free(x + 8, y, txt)) { el.style.display = 'none'; it._on = false; return; }
      el.style.display = 'block'; it._on = true;
      if (el._t !== txt) { el.textContent = txt; el._t = txt; }
      el.style.transform = `translate(${(x + 8) | 0}px, ${(y - 8) | 0}px)`;
    };
    for (const it of cosmos.items) if (it.pri < 2) cosLabel(it);
    for (const o of dsos) {
      const el = dsoLbl.get(o.id);
      if (!state.labels || !dsoShown(o, camD)) { el.style.display = 'none'; continue; }
      v.copy(o.w).project(camera);
      const sx = (v.x + 1) / 2 * w, sy = (1 - v.y) / 2 * h;
      // distant galaxies only once zoomed out far enough to make sense of them
      if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1 ) { el.style.display = 'none'; continue; }
      const txt = opts.dsoName ? opts.dsoName(o) : o.id;
      if (!free(sx + 8, sy, '✦ ' + txt)) { el.style.display = 'none'; continue; }
      el.style.display = 'block';
      if (el._t !== txt) { el.textContent = txt; el._t = txt; }
      el.style.transform = `translate(${(sx + 8) | 0}px, ${(sy - 8) | 0}px)`;
    }
    for (const it of cosmos.items) if (it.pri >= 2) cosLabel(it);
    opts.onScale?.(stageAt(camD > 2e4 ? camD / widen() : camD), camD, pxPerRad);
    for (const id of currentLabels) {
      if (!showCat && id !== state.selected) { labelFor(id).style.display = 'none'; continue; }
      const s = byId.get(id); const el = labelFor(id);
      v.copy(W(s)).project(camera);
      if (v.z > 1 || v.x < -1.1 || v.x > 1.1 || v.y < -1.1 || v.y > 1.1) { el.style.display = 'none'; continue; }
      el.style.display = 'block';
      el.style.transform = `translate(${((v.x + 1) / 2 * w + 8) | 0}px, ${((1 - v.y) / 2 * h - 8) | 0}px)`;
      const txt = opts.labelText(s);
      if (el._t !== txt) { el.textContent = txt; el._t = txt; }
      const cls = 'lbl' + (id === state.selected ? ' sel' : '');
      if (el.className !== cls) el.className = cls;
    }
  }
  refreshSizes(); refreshRings(); refreshLabels();
  frame();

  return {
    byId,
    flyTo,
    centerOn,
    zoomInto,
    /** Put the camera back next to a star after the true-scale view hands control back (dir in map axes). */
    placeCamera(id, dir, ly, up) {
      const s = byId.get(id); if (!s) return;
      flight = null; anchor = null;
      const t = W(s);
      controls.target.copy(t);
      camera.position.copy(t).addScaledVector(new THREE.Vector3(...dir).normalize(), ly);
      if (up) { camera.up.set(...up).normalize(); upBlend = { from: camera.up.clone(), t: 0 }; }
      state.centerId = id; state.handing = false;
      controls.stopZoom();
      controls.update();
    },
    releaseHandoff() { state.handing = false; },
    flyScale,
    cosmosItems: () => cosmos.items,
    /** Light up one arm (index in armPaths(), −2 the bar, null none). */
    setArm(i) { uArm.value = i == null ? -99 : i; },
    /** Frame a named structure beyond the Milky Way. */
    viewCosmos(it) {
      const d = it.kind === 'galaxy' ? Math.max(it.size * 9, 60000) : Math.max(it.lo * 0.45, 3e7), dir = camera.position.clone().sub(controls.target).normalize();
      controls.stopZoom(); state.centerId = null; anchor = null;
      flight = { t: 0, fromT: controls.target.clone(), toT: it.w.clone(), dir, fromD: camera.position.distanceTo(controls.target), toD: Math.min(d, 6e10), speed: 0.012 };
    },
    _debug: () => ({ camD: camera.position.distanceTo(controls.target), centerId: state.centerId, handing: !!state.handing, flight: !!flight }),
    _advance(n = 1) { for (let k = 0; k < n; k++) tick(); },
    setSelected(id) { state.selected = id; refreshRings(); refreshLabels(); },
    /** Fly out to look at a deep-sky object from a distance that frames it . */
    viewDso(o) {
      if (!o?.w) return;
      flight = null; anchor = null;
      const size = Math.max(dsoSizeLy(o) * 3, 25);
      const dir = o.w.clone().normalize();
      const fromD = camera.position.distanceTo(controls.target);
      controls.stopZoom();
      flight = { t: 0, fromT: controls.target.clone(), toT: o.w.clone(), dir: camera.position.clone().sub(controls.target).normalize().lerp(dir.negate(), 0.5).normalize(), fromD, toD: size, speed: 0.012, dso: o };
      state.centerId = null;
    },
    setSector(sec) { state.sector = sec || null; refreshSizes(); },
    setMarkers(on) { state.markers = on; refreshRings(); },
    setPaused(p) { state.paused = p; labelLayer.style.display = p ? 'none' : ''; },
    setLabels(on) { state.labels = on; refreshLabels(); },
    relabel() { for (const el of labelEls.values()) el._t = null; },
  };
}
