// Schematic star-system view: distances compressed (display = k·√a), sizes not to scale.
import * as THREE from 'three';
import { OrbitControls } from '../lib/OrbitControls.js';
import { specClass, isWhiteDwarf, starTeff, starRadius, starMass, luminosity, habitableZone, keplerPeriod, planetLook, solarPosition, rng } from './astro.js';
import { makeStar, makePlanet, glowTexture } from './render.js';
import { sharpen } from './textures.js';

const LY_AU = 63241.077;

export function createSystemView(container, opts) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(0x020308);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);
  const labels = document.createElement('div');
  labels.className = 'labels';
  container.appendChild(labels);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.01, 5000);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.zoomSpeed = 2.5;

  let scene = new THREE.Scene();
  let ctx = null;           // current content
  let running = false;
  const clickables = [];    // {obj, kind, data}
  const labelItems = [];    // {obj, el}
  let last = performance.now();

  function backdrop(sc) {
    // faint generic starfield purely as backdrop (not catalog positions)
    const n = 1500, pos = new Float32Array(n * 3), r = rng(42);
    for (let i = 0; i < n; i++) {
      const u = r() * 2 - 1, th = r() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      pos.set([s * Math.cos(th) * 1500, u * 1500, s * Math.sin(th) * 1500], i * 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    sc.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0x8890a0, size: 1.2, sizeAttenuation: false })));
  }

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);

  function clear() {
    scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    scene = new THREE.Scene();
    clickables.length = 0;
    labelItems.forEach((l) => l.el.remove());
    labelItems.length = 0;
  }
  function label(obj, text, cls = '') {
    const el = document.createElement('div');
    el.className = 'lbl ' + cls;
    el.textContent = text;
    labels.appendChild(el);
    labelItems.push({ obj, el });
  }

  // ------------------------------------------------------------------ system view
  /** distance compression: display = k·√a, documented to the visitor */
  function showSystem(star, detail, systemStars, nowYears) {
    clear(); backdrop(scene);
    scene.add(new THREE.AmbientLight(0xffffff, 0.15));
    const teff = starTeff(star).t, R = starRadius(star).r;
    const starR = Math.max(0.6, Math.min(4.5, 1.4 * Math.pow(R, 0.35)));
    const isWD = isWhiteDwarf(star);
    const sMesh = makeStar(teff, { seed: star.i || 1, whiteDwarf: isWD, cls: specClass(star.sp), radius: R, mass: starMass(star), name: star.n });
    sMesh.scale.setScalar(starR);
    scene.add(sMesh);
    clickables.push({ obj: sMesh, kind: 'star', data: star });
    const light = new THREE.PointLight(0xffffff, 2.2, 0, 0);
    scene.add(light);

    const planets = (detail.planets || []).filter((p) => p.a);   // a few planets have no published orbit size
    const aMax = Math.max(1, ...planets.map((p) => p.a || 0));
    const k = 40 / Math.sqrt(aMax);
    const disp = (a) => starR * 1.8 + k * Math.sqrt(a);
    const L = luminosity(star), mStar = starMass(star);

    // habitable zone (computed from luminosity — physics, not data)
    const [hz0, hz1] = habitableZone(L);
    if (disp(hz0) < 60) {
      const hz = new THREE.Mesh(new THREE.RingGeometry(disp(hz0), disp(Math.min(hz1, aMax * 3)), 128),
        new THREE.MeshBasicMaterial({ color: 0x30ff90, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }));
      hz.rotation.x = -Math.PI / 2;
      scene.add(hz);
    }

    const solar = star.i === 0;
    const items = [];
    planets.forEach((p) => {
      const look = planetLook(p);
      const e = Math.min(0.9, p.ecc || 0);
      const aD = disp(p.a);
      const bD = aD * Math.sqrt(1 - e * e);
      // orbit line
      const pts = [];
      const rot = solar ? 0 : rng(p.seed || p.idx + 3)() * Math.PI * 2;   // periapsis direction unknown → illustrative
      for (let i = 0; i <= 160; i++) {
        const th = i / 160 * Math.PI * 2;
        const x = aD * Math.cos(th) - aD * e, z = bD * Math.sin(th);
        pts.push(new THREE.Vector3(x * Math.cos(rot) - z * Math.sin(rot), 0, x * Math.sin(rot) + z * Math.cos(rot)));
      }
      const orbit = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: 0x5a8fd0, transparent: true, opacity: look.kind === 'unresolved' ? 0.25 : 0.45 }));
      scene.add(orbit);
      let obj;
      if (look.kind === 'belt') {
        obj = new THREE.Group();
        const r = rng(p.seed || 9), n = 500, pos = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          const th = r() * Math.PI * 2, rr = aD * (0.93 + r() * 0.14);
          pos.set([Math.cos(th) * rr, (r() - 0.5) * 0.6, Math.sin(th) * rr], i * 3);
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        obj.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0x9a9088, size: 2, sizeAttenuation: false })));
        const hit = new THREE.Mesh(new THREE.TorusGeometry(aD, 0.9, 6, 64), new THREE.MeshBasicMaterial({ visible: false }));
        hit.rotation.x = Math.PI / 2;
        obj.add(hit);
        scene.add(obj);
        clickables.push({ obj: hit, kind: 'planet', data: p });
        label(new THREE.Object3D().translateX(aD), opts.planetName(p));
        return;
      }
      const size = Math.max(0.28, Math.min(1.6, 0.3 + 0.32 * Math.log(1 + (p.radius || 1))));
      if (look.kind === 'unresolved') {
        obj = new THREE.Mesh(new THREE.SphereGeometry(size * 0.6, 12, 8), new THREE.MeshBasicMaterial({ color: 0x777788 }));
        const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0x8899bb, transparent: true, opacity: 0.5, depthWrite: false }));
        halo.scale.setScalar(size * 2.2);
        obj.add(halo);
      } else {
        obj = makePlanet(p, look, 1);
        obj.scale.setScalar(size);
      }
      scene.add(obj);
      clickables.push({ obj, kind: 'planet', data: p });
      label(obj, opts.planetName(p));
      // phase: real ephemeris for the Solar System, unknown (seeded) for exoplanets
      const P = p.period ? p.period / 365.25 : keplerPeriod(p.a, mStar);
      const phase0 = rng((p.seed || p.idx) + 101)() * Math.PI * 2;
      items.push({ p, obj, aD, bD, e, rot, P, phase0, look });
    });

    // companions in the same multiple-star system, placed from catalog coordinates
    (systemStars || []).filter((s) => s.i !== star.i).forEach((c) => {
      const dx = c.x - star.x, dy = c.y - star.y, dz = c.z - star.z;
      const au = Math.hypot(dx, dy, dz) * LY_AU;
      const dir = new THREE.Vector3(dx, dz, -dy).normalize();
      const dd = Math.min(70, disp(Math.max(au, 1)) + 6);
      const cm = makeStar(starTeff(c).t, { seed: c.i, whiteDwarf: isWhiteDwarf(c), cls: specClass(c.sp), radius: starRadius(c).r, mass: starMass(c), name: c.n });
      cm.scale.setScalar(Math.max(0.4, Math.min(3, 1.2 * Math.pow(starRadius(c).r, 0.35))));
      cm.position.copy(dir.multiplyScalar(dd));
      scene.add(cm);
      clickables.push({ obj: cm, kind: 'companion', data: c });
      label(cm, `${opts.starName(c)} · ~${au < 1000 ? Math.round(au) : (au / 1000).toFixed(1) + 'k'} AU`, 'comp');
    });
    label(sMesh, opts.starName(star), 'sel');

    const t0 = nowYears();
    const loadDate = Date.now();
    ctx = {
      star, items, sMesh, light,
      update(t) {
        const gy = nowYears();
        items.forEach((it) => {
          let x, z;
          if (solar && it.p.texture) {
            // real heliocentric position for today, advanced at the view's time scale
            const date = new Date(loadDate + (gy - t0) * 365.25 * 86400000);
            const pos = solarPosition(it.p.texture, date);
            const rAU = Math.hypot(pos.x, pos.y), ang = Math.atan2(pos.y, pos.x);
            const rd = disp(rAU);
            x = Math.cos(ang) * rd; z = -Math.sin(ang) * rd;
          } else {
            const M = it.phase0 + (gy / it.P) * Math.PI * 2;
            let E = M; for (let i = 0; i < 5; i++) E -= (E - it.e * Math.sin(E) - M) / (1 - it.e * Math.cos(E));
            const xo = it.aD * (Math.cos(E) - it.e), zo = it.bD * Math.sin(E);
            x = xo * Math.cos(it.rot) - zo * Math.sin(it.rot); z = xo * Math.sin(it.rot) + zo * Math.cos(it.rot);
          }
          it.obj.position.set(x, 0, z);
          if (it.obj.userData.setLight) it.obj.userData.setLight(new THREE.Vector3(-x, 0, -z));
          if (it.obj.userData.update) it.obj.userData.update(t, 0.016);
          if (it.obj.userData.maps && camera.position.distanceTo(it.obj.position) < it.obj.scale.x * 14) sharpen(it.obj.userData.maps);
        });
        sMesh.userData.update(t);
        scene.children.forEach((o) => { if (o !== sMesh && o.userData.update && o.userData.flareStar !== undefined) o.userData.update(t); });
      },
    };
    camera.position.set(0, 38, 62);
    controls.target.set(0, 0, 0);
    controls.minDistance = 3; controls.maxDistance = 400;
    controls.enablePan = true;
    resize();
  }

  // ------------------------------------------------------------------ interaction
  let down = null;
  renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
  renderer.domElement.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
    const rect = renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(v, camera);
    const objs = clickables.map((c) => c.obj);
    const hits = ray.intersectObjects(objs, true);
    if (hits.length) {
      let o = hits[0].object;
      while (o && !clickables.find((c) => c.obj === o)) o = o.parent;
      const c = clickables.find((x) => x.obj === o);
      if (c && c.kind === 'star') flyToStar();
      if (c) { opts.onPick(c.kind, c.data); return; }
    }
    // generous screen-space fallback for small planets in the system view
    {
      let best = null, bd = 28;
      const w = new THREE.Vector3();
      clickables.forEach((c) => {
        if (c.kind !== 'planet') return;
        c.obj.getWorldPosition(w); w.project(camera);
        const sx = (w.x + 1) / 2 * rect.width, sy = (1 - w.y) / 2 * rect.height;
        const d = Math.hypot(sx - (e.clientX - rect.left), sy - (e.clientY - rect.top));
        if (d < bd) { bd = d; best = c; }
      });
      if (best) opts.onPick(best.kind, best.data);
    }
  });

  // close-up of the star surface
  let fly = null;
  function flyToStar() {
    if (!ctx?.sMesh) return;
    const r = ctx.sMesh.scale.x;
    controls.minDistance = r * 1.3;
    const dir = camera.position.clone().normalize();
    fly = { t: 0, from: camera.position.clone(), to: dir.multiplyScalar(r * 3.2) };
  }

  function loop() {
    if (!running) return;
    requestAnimationFrame(loop);
    tick();
  }
  function tick() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    const t = now / 1000;
    if (fly) {
      fly.t = Math.min(1, fly.t + dt * 1.2);
      camera.position.lerpVectors(fly.from, fly.to, 1 - Math.pow(1 - fly.t, 3));
      if (fly.t >= 1) fly = null;
    }
    controls.update();
    if (ctx) ctx.update(t, dt);
    renderer.render(scene, camera);
    const w = container.clientWidth, h = container.clientHeight;
    const v = new THREE.Vector3();
    labelItems.forEach(({ obj, el }) => {
      obj.getWorldPosition(v);
      v.project(camera);
      if (v.z > 1) { el.style.display = 'none'; return; }
      el.style.display = 'block';
      el.style.transform = `translate(${((v.x + 1) / 2 * w + 10) | 0}px, ${((1 - v.y) / 2 * h - 6) | 0}px)`;
    });
  }

  return {
    showSystem,
    start() { if (!running) { running = true; last = performance.now(); resize(); loop(); } },
    stop() { running = false; },
    _debug: () => ({ scene, camera, dist: camera.position.distanceTo(controls.target), max: controls.maxDistance }),
    _tick(n = 1) { for (let k = 0; k < n; k++) tick(); },
  };
}
