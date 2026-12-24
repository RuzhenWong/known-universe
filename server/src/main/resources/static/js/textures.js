// Maps of planets and moons, loaded in three steps so that nothing is ever black while the network is busy:
// average colour at once, then a small picture of every body from one shared file, then the full map of the body
// the visitor is actually looking at. The .webp files are made from the .jpg originals next to them.
import * as THREE from 'three';

// order of the 256 × 128 pictures in tex/previews.webp (4 per row), with the average colour of each map
const LIST = [['2k_earth_clouds', '474747'], ['2k_earth_daymap', '546582'], ['2k_jupiter', 'a7a196'], ['2k_mars', 'b76348'], ['2k_mercury', '848484'], ['2k_moon', '979392'], ['2k_neptune', '364fa8'], ['2k_saturn', 'd0c1a3'],
  ['2k_uranus', '9bcbd2'], ['2k_venus_atmosphere', 'e5be80'], ['moons/ariel', '333333'], ['moons/callisto', '949494'], ['moons/ceres', '686868'], ['moons/charon', '857465'], ['moons/deimos', '8c8c8c'], ['moons/dione', 'afafaf'],
  ['moons/enceladus', '686868'], ['moons/europa', '909090'], ['moons/ganymede', 'a7a7a7'], ['moons/iapetus', '7d7d7d'], ['moons/io', 'a2894e'], ['moons/mimas', 'c2c2c2'], ['moons/miranda', '363636'], ['moons/oberon', '2f2f2f'],
  ['moons/phobos', '787878'], ['moons/pluto', 'bfa289'], ['moons/rhea', 'bebebe'], ['moons/tethys', '787878'], ['moons/titania', '3d3d3d'], ['moons/triton', '181716'], ['moons/umbriel', '3e3e3e'], ['moons/vesta', '474747']];
const JPG = new Set(['moons/enceladus', 'moons/tethys', 'moons/iapetus']);   // these did not get smaller as WebP
const W = 256, H = 128, PER_ROW = 4;

const cache = new Map();          // name → { tex, state: 0 colour, 1 small picture, 2 full map, busy, retryAt }
let sheet = null, sheetState = 0; // 0 not asked for, 1 on its way, 2 here

function load(url) {
  return new Promise((ok, no) => { const i = new Image(); i.onload = () => (i.decode ? i.decode().then(() => ok(i), () => ok(i)) : ok(i)); i.onerror = no; i.src = url; });
}
function show(e, image, state) {
  if (state <= e.state && e.state) return;
  e.tex.dispose();                // the new picture has another size: let the GPU copy be made afresh
  e.tex.image = image; e.tex.needsUpdate = true; e.state = state;
}
function cutPreview(k) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  c.getContext('2d').drawImage(sheet, (k % PER_ROW) * W, Math.floor(k / PER_ROW) * H, W, H, 0, 0, W, H);
  return c;
}
// ---- photographs of nebulae and galaxies: two at a time, and only while no planet is waiting for its map
let urgent = 0, running = 0;
const queue = [], photos = new Map();
function pump() {
  while (!urgent && running < 2 && queue.length) {
    const p = queue.shift(); running++;
    load(p.url).then((i) => { p.tex.dispose(); p.tex.image = i; p.tex.needsUpdate = true; })
      .catch(() => { setTimeout(() => { p.asked = false; }, 8000); }).finally(() => { running--; pump(); });
  }
}
/** A photograph that is black (invisible when added to the sky) until ask() has fetched it; ask(true) goes to the front. */
export function photo(url) {
  let p = photos.get(url);
  if (!p) {
    const c = document.createElement('canvas'); c.width = c.height = 1; c.getContext('2d').fillRect(0, 0, 1, 1);
    const tex = new THREE.Texture(c); tex.needsUpdate = true;
    p = { url, tex, asked: false, ask(first) { if (p.asked) return; p.asked = true; if (first) queue.unshift(p); else queue.push(p); pump(); } };
    photos.set(url, p);
  }
  return p;
}

/** Fetch the sheet of small pictures (once; again after a failure). */
export function loadPreviews() {
  if (sheetState) return;
  sheetState = 1; urgent++;
  load('tex/previews.webp').then((i) => {
    sheet = i; sheetState = 2;
    LIST.forEach(([n], k) => { const e = cache.get(n); if (e && e.state < 1) show(e, cutPreview(k), 1); });
  }).catch(() => { sheetState = 0; }).finally(() => { urgent--; pump(); });
}
/** The texture of a map; usable immediately, it improves by itself. */
export function surfaceMap(name) {
  let e = cache.get(name);
  if (!e) {
    const k = LIST.findIndex((x) => x[0] === name), c = document.createElement('canvas'); c.width = c.height = 1;
    const g = c.getContext('2d'); g.fillStyle = '#' + (k < 0 ? '777777' : LIST[k][1]); g.fillRect(0, 0, 1, 1);
    const t = new THREE.Texture(c);
    t.colorSpace = THREE.NoColorSpace; // sampled raw and written raw by our shaders (no double conversion)
    t.anisotropy = 4; t.needsUpdate = true;
    e = { tex: t, state: 0, busy: false, retryAt: 0 };
    cache.set(name, e);
    if (sheetState === 2 && k >= 0) show(e, cutPreview(k), 1); else loadPreviews();
  }
  return e.tex;
}
/** Ask for the full maps; true once all of them are here. Cheap enough to call on every frame. */
export function sharpen(names) {
  let all = true;
  for (const n of names) {
    const e = cache.get(n); if (!e || e.state === 2) continue;
    all = false;
    if (e.busy || performance.now() < e.retryAt) continue;
    e.busy = true; urgent++;
    load(`tex/${n}.${JPG.has(n) ? 'jpg' : 'webp'}`).catch(() => load(`tex/${n}.jpg`))      // very old browsers do not know WebP
      .then((i) => show(e, i, 2)).catch(() => { e.retryAt = performance.now() + 5000; }).finally(() => { e.busy = false; urgent--; pump(); });
  }
  return all;
}
