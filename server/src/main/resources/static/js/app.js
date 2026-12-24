import { LANGS, D, CON, STAR_NAMES } from './i18n.js';
import { createMap, HANDOFF_IN_LY, LIMIT_LY } from './map.js';
import { createSystemView } from './sysview.js';
import { createRealView, prefetchViewData } from './realview.js';
import { starTeff, starRadius, planetLook, luminosity, specClass, habitableZone, sunMoonGeo, eclToScene, solarPosition, loadMoonSun } from './astro.js';
import { PLACES, subPoint, SHOWERS, horizonFrame, altAz, eqToScene } from './earthsky.js';
import { loadDeepSky, dsoSizeLy, raDecToEq, armLine } from './galaxy.js';
import { STAGES } from './cosmos.js';
import { LAYERS, SURFACE, ARM_INFO, UI } from './structure.js';
import { featureName, featureType } from './featnames.js';
import { TOURS, CARDS } from './learn.js';

// =====================================================================================
// state & helpers
// =====================================================================================
const S = {
  lang: 'en', token: null, stars: [], byId: new Map(), selected: null, detail: null, tab: null,
  view: 'galaxy', viewStarId: null, viewPlanetIdx: null, viewDetail: null, data: null, exo: null, tour: null,
};
// Set only while running inside Ultra Study's iframe (lib/ultra-study-bridge.js); null on the standalone site.
const host = window.UltraStudy?.state.embedded ? window.UltraStudy : null;
const hostLang = (l) => { const k = String(l || '').slice(0, 2).toLowerCase(); return LANGS[k] ? k : 'en'; };   // 'zh-CN' → 'zh'
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } },
};

function t(key, p) {
  let s = D[S.lang]?.[key] ?? D.en[key] ?? key;
  if (p) s = s.replace(/\{(\w+)\}/g, (_, k) => (p[k] ?? `{${k}}`));
  return s;
}
const now = () => Date.now();

function fmtNum(v) {
  if (v == null || isNaN(v)) return '–';
  const a = Math.abs(v);
  if (a >= 1e6) return (v / 1e6).toFixed(2) + 'M';
  if (a >= 1e4) return (v / 1e3).toFixed(1) + 'k';
  if (a >= 100) return Math.round(v).toLocaleString();
  return (Math.round(v * 10) / 10).toLocaleString();
}
function fmtDur(ms) {
  ms = Math.max(0, ms);
  const s = ms / 1000;
  if (s < 60) return t('time.s', { n: Math.ceil(s) });
  if (s < 3600) return t('time.m', { n: Math.ceil(s / 60) });
  if (s < 48 * 3600) return t('time.h', { n: Math.round(s / 360) / 10 });
  return t('time.d', { n: Math.round(s / 8640) / 10 });
}
function starName(s) {
  if (!s) return '?';
  const loc = STAR_NAMES[s.n];
  if (loc && S.lang === 'zh') return loc[0];
  if (loc && S.lang === 'es') return loc[1];
  return s.n;
}
const starLabel = (s) => starName(s);
const conName = (abbr) => (CON[abbr] ? CON[abbr][{ zh: 0, en: 1, es: 2 }[S.lang]] : abbr || '–');

function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), kind === 'err' ? 5200 : 3600);
}

// =====================================================================================
// API
// =====================================================================================
async function api(path, body, method) {
  let res;
  const raw = body instanceof Blob;
  try {
    res = await fetch(`api/${path}`, {
      method: method || (body !== undefined ? 'POST' : 'GET'),
      headers: { 'Content-Type': 'application/json', ...(S.token ? { 'X-Token': S.token } : {}) },
      body: raw ? body : body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw { code: 'err.network' };
  }
  let data = null;
  try { data = await res.json(); } catch { /* empty */ }
  if (res.status === 401) { signOut(); throw { code: 'auth.required' }; }
  if (!res.ok) throw { code: data?.error || 'err.network', detail: data?.detail };
  return data;
}
function showErr(e) { toast(t(e.code || 'err.network') + (e.detail ? ` (${e.detail})` : ''), 'err'); }
function signOut() {
  S.token = null; S.admin = null; store.set('ku.token', null);
  if (S.tab === 'admin') openTab('about'); else renderDock();
}

// =====================================================================================
// top bar & dock
// =====================================================================================
function renderTop() {
  const d = S.data; if (!d) return;
  const box = (k, v, tab) => `<button class="res" data-tabgo="${tab}"><span class="k">${t(k)}</span><span class="v">${v}</span></button>`;
  const n = (x) => x.toLocaleString();
  $('#resources').innerHTML = [
    box('stat.stars', `★ ${n(d.datasets.stars.records)}`, 'about'), box('stat.planets', `🪐 ${n(d.datasets.exoplanets.records)}`, 'explore'),
    box('stat.hosts', n(d.hosts), 'explore'), box('stat.small', `☄ ${n(d.datasets.smallbodies.records)}`, 'about'),
    box('stat.updated', d.datasets.exoplanets.date, 'about'),
  ].join('');
}
const TABS = [['explore', '🪐'], ['sky', '📅'], ['learn', '📖'], ['about', 'ℹ️']];
function renderDock() {
  const tabs = S.token ? TABS.concat([['admin', '🛡']]) : TABS;
  $('#dock').innerHTML = tabs.map(([id, icon]) =>
    `<button data-tab="${id}" aria-label="${t('tab.' + id)}" class="${S.tab === id ? 'on' : ''}">${icon}<span class="tip">${t('tab.' + id)}</span>${id === 'sky' && skyBadge() ? `<span class="badge">${skyBadge()}</span>` : ''}</button>`).join('');
}
$('#dock').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-tab]'); if (!b) return;
  openTab(S.tab === b.dataset.tab ? null : b.dataset.tab);
});
$('#resources').addEventListener('click', (e) => { const b = e.target.closest('[data-tabgo]'); if (b) openTab(b.dataset.tabgo); });
function openTab(tab) {
  S.tab = tab;
  if (tab !== 'learn') S.tour = null;
  $('#panel-left').classList.toggle('hidden', !tab);
  document.body.classList.toggle('leftopen', !!tab);
  if (tab && window.innerWidth <= 760) $('#panel-star').classList.add('hidden');
  renderDock();
  renderLeft(true);
  if (tab === 'explore') loadExo();
  if (tab === 'sky') loadSky();
  if (tab === 'about') loadDatasets();
  if (tab === 'admin') loadAdmin();
}
function renderLeft(top) {
  const body = $('#panel-left .body');
  $('#panel-left').classList.toggle('fit', !!S.tour);
  if (!S.tab) return;
  const keep = body.scrollTop;
  body.innerHTML = { explore: renderExplore, sky: renderSky, learn: renderLearn, about: renderAbout, admin: renderAdmin }[S.tab]();
  body.scrollTop = top ? 0 : keep;
  if (S.tab === 'explore') renderExoList();
}

// =====================================================================================
// exoplanet browser
// =====================================================================================
async function loadExo() {
  if (S.exo) return S.exo;
  try { S.exo = await api('exoplanets'); if (S.tab === 'explore') renderLeft(); } catch (e) { showErr(e); }
  return S.exo;
}
S.exoF = { q: '', type: '', method: '', temperate: false, sort: 'd' };
function renderExplore() {
  let h = `<h2>🪐 ${t('exo.title')}</h2><p class="sub">${t('exo.intro', { ly: LIMIT_LY })}</p>`;
  if (!S.exo) return h + `<p class="sub">${t('common.loading')}</p>`;
  const F = S.exoF, methods = {};
  for (const x of S.exo) methods[x.p.discMethod] = (methods[x.p.discMethod] || 0) + 1;
  const ms = Object.entries(methods).sort((a, b) => b[1] - a[1]), max = ms[0]?.[1] || 1;
  h += `<h3>${t('exo.methods')}</h3>` + ms.map(([m, n]) => `<div class="stat-bar"><span>${esc(methodName(m))}</span><i style="width:${n / max * 100}%"></i><b>${n}</b></div>`).join('');
  const opt = (v, l, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`;
  h += `<h3>${t('exo.browse')}</h3><input id="exo-q" value="${esc(F.q)}" placeholder="${t('exo.search')}" autocomplete="off">
    <div class="exo-filters"><select id="exo-type" aria-label="${t('exo.anyType')}">${opt('', t('exo.anyType'), F.type)}${['rocky', 'super_earth', 'ice_giant', 'gas_giant'].map((k) => opt(k, t('pl.type.' + k), F.type)).join('')}</select>
    <select id="exo-method" aria-label="${t('exo.anyMethod')}">${opt('', t('exo.anyMethod'), F.method)}${ms.map(([m]) => opt(m, methodName(m), F.method)).join('')}</select>
    <select id="exo-sort" aria-label="${t('exo.sort')}">${['d', 'year', 'radius', 'teq'].map((k) => opt(k, t('exo.sort.' + k), F.sort)).join('')}</select></div>
    <label class="sub"><input type="checkbox" id="exo-temp" ${F.temperate ? 'checked' : ''}> ★ ${t('exo.temperate')}</label>
    <div id="exo-list"></div><p class="sub">${t('exo.temperate.d')}</p>`;
  return h;
}
const methodName = (m) => { const k = 'exo.m.' + (m || '').toLowerCase().replace(/ /g, '_'); return D.en[k] ? t(k) : m; };
function renderExoList() {
  const el = $('#exo-list'); if (!el || !S.exo) return;
  const F = S.exoF, q = F.q.trim().toLowerCase();
  const key = { d: (x) => S.byId.get(x.star)?.d ?? 999, year: (x) => -(x.p.discYear || 0), radius: (x) => x.p.radius ?? 999, teq: (x) => x.p.teq ?? 9999 }[F.sort];
  const list = S.exo.filter((x) => (!F.type || x.p.type === F.type) && (!F.method || x.p.discMethod === F.method) && (!F.temperate || x.p.temperate)
    && (!q || x.p.realName.toLowerCase().includes(q) || starName(S.byId.get(x.star)).toLowerCase().includes(q))).sort((a, b) => key(a) - key(b));
  const N = 80;
  el.innerHTML = `<div class="sub">${t('exo.count', { n: list.length })}</div>` + list.slice(0, N).map((x) => {
    const p = x.p, s = S.byId.get(x.star);
    return `<button class="exo-row" data-act="viewplanet" data-star="${x.star}" data-idx="${p.idx}"><span class="orb" style="${orbStyle(p)}"></span><span class="nm">${p.temperate ? '★ ' : ''}${esc(p.realName)}</span>
      <span class="sub">${s ? s.d.toFixed(1) + ' ' + t('star.ly') : ''} · ${p.radius ? (p.radiusEst ? '≈' : '') + fmtNum(p.radius) + ' R⊕' : '–'} · ${p.discYear || '–'}</span></button>`;
  }).join('') + (list.length > N ? `<div class="sub">${t('exo.more', { n: list.length - N })}</div>` : '');
}

// =====================================================================================
// guided tours & knowledge cards (texts in learn.js)
// =====================================================================================
const L3 = (a) => a[{ zh: 0, en: 1, es: 2 }[S.lang]];
function renderLearn() {
  let h = `<h2>📖 ${t('learn.title')}</h2>`;
  if (S.tour) {
    const tr = TOURS.find((x) => x.id === S.tour.id), st = tr.steps[S.tour.k];
    h += `<button class="btn small ghost" data-act="tourend">← ${t('learn.all')}</button><h3>${esc(L3(tr.title))} · ${S.tour.k + 1} / ${tr.steps.length}</h3>
      <div class="callout info"><b>${esc(L3(st.title))}</b><br>${esc(L3(st.text))}</div>
      <div class="actions"><button class="btn ghost" data-act="tourgo" data-k="${S.tour.k - 1}" ${S.tour.k ? '' : 'disabled'}>← ${t('learn.prev')}</button>
      ${S.tour.k < tr.steps.length - 1 ? `<button class="btn" data-act="tourgo" data-k="${S.tour.k + 1}">${t('learn.next')} →</button>` : `<button class="btn" data-act="tourend">${t('learn.done')}</button>`}</div>`;
    return h;
  }
  h += `<h3>🧭 ${t('learn.tours')}</h3>` + TOURS.map((x) => `<div class="action"><div class="row"><b>${x.icon} ${esc(L3(x.title))}</b><button class="btn small" data-act="tour" data-id="${x.id}">${t('learn.start')}</button></div><div class="meta">${esc(L3(x.intro))} · ${t('learn.steps', { n: x.steps.length })}</div></div>`).join('');
  h += `<h3>💡 ${t('learn.cards')}</h3>` + CARDS.map((c) => `<details class="card"><summary>${c.icon} ${esc(L3(c.title))}</summary><p>${esc(L3(c.text))}</p>${c.link ? `<a href="${c.link}" target="_blank" rel="noopener">${t('learn.source')} ↗</a>` : ''}</details>`).join('');
  return h;
}
async function goTour(k) {
  const tr = TOURS.find((x) => x.id === S.tour.id), st = tr.steps[k]; if (!st) return;
  S.tour.k = k; renderLeft(true);
  if (k === tr.steps.length - 1) host?.award('tour-' + tr.id, tr.icon);
  if (st.dso) {
    if (S.view !== 'galaxy') exitToGalaxy();
    const o = dsoList.find((x) => x.id === st.dso);
    map.viewDso(o); $('#panel-star').classList.add('hidden');
    return;
  }
  const s = st.star ? S.stars.find((x) => x.n === st.star || (x.alt || []).includes(st.star)) : S.byId.get(0);
  if (!s) return;
  if (st.enter || st.body) {
    if (S.scale !== 'real') { S.scale = 'real'; store.set('ku.scale', 'real'); }
    if (S.view !== 'system' || S.viewStarId !== s.i || S.rvStarId !== s.i) await enterSystem(s.i);
    if (st.body) rv.visit(st.body);
    else if (!st.planet) rv.overview();
    if (st.planet) { const p = S.viewDetail?.planets.find((x) => x.letter === st.planet); if (p) rv.visitPlanet(p); }
  } else { if (S.view !== 'galaxy') exitToGalaxy(); S.selected = s.i; map.setSelected(s.i); map.flyTo(s.i, 6); }
  $('#panel-star').classList.add('hidden');   // the tour text says it all; keep the view clear
}

// =====================================================================================
// about: data sources, versions, credits, administrator sign-in
// =====================================================================================
async function loadDatasets() {
  try { S.data = await api('datasets'); renderTop(); if (S.tab === 'about') renderLeft(); } catch (e) { console.warn(e); }
}
const DATASETS = {
  stars: ['HYG', 'https://codeberg.org/astronexus/hyg'], gaia: ['Gaia', 'https://www.cosmos.esa.int/web/gaia/data-release-4'], exoplanets: ['NASA Exoplanet Archive', 'https://exoplanetarchive.ipac.caltech.edu/'],
  smallbodies: ['JPL SBDB', 'https://ssd.jpl.nasa.gov/tools/sbdb_query.html'], ephemeris: ['JPL Horizons', 'https://ssd.jpl.nasa.gov/horizons/'],
};
const srcLink = (k) => `<a href="${DATASETS[k][1]}" target="_blank" rel="noopener">${DATASETS[k][0]} ↗</a>`;
function renderAbout() {
  let h = `<h2>ℹ️ ${t('about.title')}</h2><p>${t('about.intro')}</p>`;
  const d = S.data;
  if (d) {
    const m = d.starMeta, D1 = d.datasets;
    h += `<h3>${t('about.data')}</h3><div class="kv">
      <span class="k">${t('ds.stars')}</span><span>${D1.stars.records.toLocaleString()} · ${esc(D1.stars.date)}<div class="sub">${srcLink('stars')} ${esc(m.hyg)}: ${m.hygStars.toLocaleString()} · ${srcLink('gaia')} ${esc(m.gaia)}: ${m.gaiaStars.toLocaleString()}</div></span>
      <span class="k">${t('ds.exoplanets')}</span><span>${D1.exoplanets.records.toLocaleString()} · ${esc(D1.exoplanets.date)}<div class="sub">${srcLink('exoplanets')}</div></span>
      <span class="k">${t('ds.smallbodies')}</span><span>${D1.smallbodies.records.toLocaleString()} · ${esc(D1.smallbodies.date)}<div class="sub">${srcLink('smallbodies')}</div></span>
      <span class="k">${t('ds.ephemeris')}</span><span>${D1.ephemeris.records} · ${esc(D1.ephemeris.date)}<div class="sub">${srcLink('ephemeris')}</div></span></div>`;
  }
  h += `<h3>${t('about.honest')}</h3><p class="sub">${t('about.honest.d')}</p>
    <div class="field">${t('about.lang')}<select id="lang2">${Object.entries(LANGS).map(([k, v]) => `<option value="${k}" ${k === S.lang ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <button class="btn small ghost" data-act="prologue">✦ ${t('copy.replay')}</button>
    <h3>${t('about.credits')}</h3><p class="sub">${t('credits')}</p>`;
  if (!S.token) h += `<details class="card"><summary>🛡 ${t('adm.signin')}</summary><form id="login-form"><div class="field">${t('acc.username')}<input id="log-u" maxlength="64" autocomplete="username"></div>
    <div class="field">${t('acc.password')}<input id="log-p" type="password" maxlength="72" autocomplete="current-password"></div><button class="btn small">${t('acc.loginBtn')}</button></form></details>`;
  return h;
}
document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'login-form') return;
  e.preventDefault();
  try {
    const r = await api('auth/login', { username: $('#log-u').value.trim(), password: $('#log-p').value });
    S.token = r.token; store.set('ku.token', r.token); openTab('admin');
  } catch (err) { showErr(err); }
});

// =====================================================================================
// planets
// =====================================================================================
const ORB = { rocky: '#b08a6a', super_earth: '#8fa37a', gas_giant: '#d7b27a', ice_giant: '#7ab8d7', belt: '#8a8a8a' };
const orbStyle = (p) => `background:radial-gradient(circle at 35% 35%, #fff8 0, ${ORB[p.type] || '#999'} 40%, #0008 100%)${p.type === 'belt' ? ';border-radius:2px;transform:scale(.7) rotate(45deg)' : ''}`;
function planetName(star, p) {
  if (p.source === 'solar') return t('sol.' + p.realName);
  return `${starName(star)} ${p.letter || ''}`.trim();
}
/** Position relative to the habitable zone, from the stellar flux the planet receives. */
function hzOf(p) {
  if (p.flux == null || p.type === 'belt') return null;
  const [a, b] = habitableZone(1), hi = 1 / (a * a), lo = 1 / (b * b);
  return p.flux <= hi && p.flux >= lo ? 'in' : p.flux <= 1.5 && p.flux >= 0.25 ? 'edge' : 'out';
}
function planetCard(star, p) {
  const solar = p.source === 'solar', facts = [], notes = [];
  const est = (flag, v) => (flag ? '≈ ' : '') + v;
  if (p.a) facts.push(`${t('pl.a')} ${est(p.aEst, +p.a.toPrecision(4))} ${t('pl.au')}`); else notes.push(t('pl.noOrbit'));
  if (p.period) facts.push(`${t('pl.period')} ${p.period < 100 ? +p.period.toPrecision(4) : fmtNum(p.period)} ${t('pl.days')}`);
  if (p.ecc) facts.push(`${t('pl.ecc')} ${+p.ecc.toPrecision(2)}`);
  if (p.mass != null && p.type !== 'belt') facts.push(`${t('pl.mass')} ${p.massMin ? '≥ ' : p.massEst ? '≈ ' : ''}${fmtNum(p.mass)} M⊕`);
  if (p.radius) facts.push(`${t('pl.radius')} ${est(p.radiusEst, p.radius)} R⊕`);
  if (p.teq) facts.push(`${solar ? t('pl.tempSolar') : t('pl.teq')} ${est(p.teqEst, Math.round(p.teq))} K`);
  if (p.flux != null) facts.push(`${t('pl.flux')} ${p.flux < 0.01 ? p.flux.toExponential(1) : p.flux < 10 ? +p.flux.toPrecision(2) : fmtNum(p.flux)} ${t('pl.fluxUnit')}`);
  const hz = hzOf(p);
  let tags = solar ? `<span class="tag img">${t('pl.imaged')}</span>` : `<span class="tag obs">🔭 ${t('pl.observed')}</span>`;
  if (p.temperate) tags += `<span class="tag gold">★ ${t('pl.temperate')}</span>`;
  else if (hz) tags += `<span class="tag ${hz === 'in' ? 'green' : hz === 'edge' ? 'warn' : 'grey'}">${t('pl.hz.' + hz)}</span>`;
  if (p.controversial) tags += `<span class="tag warn">⚠ ${t('pl.controversial')}</span>`;
  if (p.aEst) notes.push(t('pl.aEst'));
  if (p.massMin) notes.push(t('pl.massMin'));
  if (p.radiusEst) notes.push(t('pl.radiusEst'));
  if (p.massEst) notes.push(t('pl.massEst'));
  if (p.teqEst) notes.push(t('pl.teqEst'));
  let extra = '';
  if (!solar) extra += `<div class="sub">${esc(p.realName)}${p.discYear ? ' · ' + t('pl.disc', { y: p.discYear, m: esc(methodName(p.discMethod)) }) : ''}${p.facility ? ' · ' + esc(p.facility) : ''}</div>`;
  if (notes.length) extra += `<div class="sub">ⓘ ${notes.join(' · ')}</div>`;
  if (!solar) extra += `<div class="sub"><a href="https://exoplanetarchive.ipac.caltech.edu/overview/${encodeURIComponent(p.realName)}" target="_blank" rel="noopener">NASA Exoplanet Archive ↗</a></div>`;
  if (p.texture === 'earth') extra += `<div class="callout accent">${t('pl.lifeEarth')}</div>`;
  return `<div class="planet" data-pidx="${p.idx}"><div class="hd"><span class="orb" style="${orbStyle(p)}"></span><span class="nm">${esc(planetName(star, p))}</span>
    <span class="sub">${p.type ? t('pl.type.' + p.type) : ''}</span>
    ${p.a ? `<button class="btn small ghost" style="margin-left:auto" data-act="viewplanet" data-star="${star.i}" data-idx="${p.idx}">${t('view.planet')}</button>` : ''}</div>
    <div>${tags}</div><div class="facts">${facts.join(' · ')}</div>${extra}</div>`;
}

// =====================================================================================
// star panel
// =====================================================================================
/** Planets and companions of a star; only stars with planets need the server. */
async function starDetail(id) {
  const s = S.byId.get(id);
  if (s && s.i !== 0 && !s.ex) return { id: s.i, planets: [], systemStars: (S.bySys.get(s.sys) || []).filter((i) => i !== s.i) };
  return api(`star/${s ? s.i : id}`);
}
async function selectStar(id, fly = true) {
  S.side = null; if (S.arm != null) { S.arm = null; map.setArm(null); }
  if (S.view !== 'galaxy') exitToGalaxy();
  S.selected = id;
  map.setSelected(id);
  if (fly) map.centerOn(id);
  $('#panel-star').classList.remove('hidden');
  if (window.innerWidth <= 760) openTab(null);
  renderStarPanel(null);
  await loadStar(id, true);
}
async function loadStar(id, scrollTop) {
  try {
    const d = await starDetail(id);
    if (S.selected !== id) return;
    S.detail = d;
    const body = $('#panel-star .body'), keep = body.scrollTop;
    renderStarPanel(d);
    body.scrollTop = scrollTop ? 0 : keep;
  } catch (e) { showErr(e); }
}

// ---- sectors: IAU constellation (seen from the Sun) × distance shell
function sectorName(sec) {
  if (!sec || sec === 'LOCAL') return t('sec.LOCAL');
  const [con, k] = sec.split('-');
  return `${conName(con)} · ${t('sec.shell.' + k)}`;
}
function sectorHtml(s) {
  const on = S.sectorShown === s.sec;
  return `<h3>🧭 ${t('sec.title')}</h3><div><b>${esc(sectorName(s.sec))}</b></div>
    <div class="sub">${t('sec.info', { n: (S.sectorIndex.get(s.sec) || []).length })}</div>
    <button class="btn small ghost" style="margin-top:6px" data-act="sector" data-sec="${esc(s.sec)}">${on ? t('sec.unhighlight') : t('sec.highlight')}</button>
    <div class="sub" style="margin-top:4px">${t('sec.explain')}</div>`;
}

function renderStarPanel(d) {
  const s = S.byId.get(S.selected); if (!s) return;
  const body = $('#panel-star .body');
  const ids = [s.n !== starName(s) ? s.n : null, ...(s.alt || [])].filter(Boolean);
  let html = `<h2>${esc(starName(s))}</h2><div class="sub">${t('star.catalog')}: ${esc(ids.join(' · ') || s.n)}</div><div style="margin-top:6px">`;
  html += `<span class="tag obs">🔭 ${t('star.source.' + (s.src || 'HYG'))}</span>`;
  if (s.ex) html += `<span class="tag obs">🪐 ${t('star.exo')}: ${s.ex}</span>`;
  if (s.lg) html += `<span class="tag gold">★ ${t('star.temperate')}</span>`;
  const here = S.view === 'system' && S.scale === 'real' && S.viewStarId === s.i;
  html += here ? `</div><div class="star-tools"><button class="btn" data-act="starclose">🔆 ${L3(UI.closeStar)}</button><button class="btn ${S.starCut ? '' : 'ghost'}" data-act="starcut">◔ ${L3(S.starCut ? UI.uncut : UI.cut)}</button></div>`
    : `</div><button class="btn block" style="margin-top:10px" data-act="entersys" data-star="${s.i}">${t('view.enter')}</button>`;
  html += s.i === 0 ? `<button class="btn block ghost" style="margin-top:6px" data-act="obsearth">🌍 ${t('obs.earth')}</button>`
    : `<button class="btn block ghost" style="margin-top:6px" data-act="obsstar" data-star="${s.i}">🌌 ${t('obs.fromStar')}</button>`;

  const cls = specClass(s.sp), naked = s.m != null && s.m < 6, T = starTeff(s), R = starRadius(s);
  html += `<h3>${t('star.facts')}</h3><div class="kv">
    <span class="k">${t('star.spectral')}</span><span>${esc(s.sp || '?')} · ${t('sp.' + (/I(II|I|a|b)/.test(s.sp || '') || (R.r > 6 && 'FGKM'.includes(cls)) ? 'giant' : 'OBAFGKMDL'.includes(cls) ? cls : '?'))}</span>`;
  if (s.i !== 0) html += `<span class="k">${t('star.distSun')}</span><span>${s.d.toFixed(2)} ${t('star.ly')}${s.ds === 'G4' ? ` <span class="sub">(${t('star.distGaia')})</span>` : ''}</span>
    <span class="k">${t('star.appMag')}</span><span>${s.m != null ? s.m.toFixed(2) : '–'} <span class="tag ${naked ? 'green' : 'grey'}">${naked ? '👁 ' + t('star.naked') : t('star.notNaked')}</span></span>
    <span class="k">${t('star.con')}</span><span>${esc(conName(s.con))}</span>
    <span class="k">${t('star.radec')}</span><span>${raStr(s.ra)} / ${s.dec.toFixed(2)}°</span>`;
  html += `<span class="k">${t('star.teff')}</span><span>${T.t} K <span class="sub">(${t('src.' + T.src)})</span></span>
    <span class="k">${t('star.radius')}</span><span>${fmtNum2(R.r)} ${t('star.radiusUnit')} <span class="sub">(${t('src.' + R.src)})</span></span>
    ${s.lum ? `<span class="k">${t('star.lum')}</span><span>${s.lum < 0.01 ? s.lum.toExponential(1) : s.lum < 10 ? +s.lum.toPrecision(2) : fmtNum(s.lum)} ${t('star.lumUnit')}</span>` : ''}
  </div>`;
  if (s.i !== 0) html += `<div class="sub">💫 ${t('star.lightLeft', { y: Math.round(new Date().getFullYear() + 0.5 - s.d) })}</div>`;
  if (s.src === 'Gaia') html += `<div class="sub">🛰 ${t('star.gaiaNote', { id: esc(s.gaia) })}</div>`;
  if (cls === 'D' || cls === 'L') html += `<div class="callout info" style="margin-top:8px">${t('star.kind.' + cls)}</div>`;
  if (cls === 'D' && /^D[A-Z]*Z/.test(s.sp || '')) html += `<div class="callout info">${t('star.polluted')}</div>`;
  if (S.view === 'system' && S.scale === 'real' && S.viewStarId === s.i) html += starInsideHtml();
  html += `<h3>${t('star.planets')}</h3>`;
  if (!d) html += `<p class="sub">${t('common.loading')}</p>`;
  else if (!d.planets.length) html += `<div class="sub">${t('star.noPlanets')}</div>`;
  else html += d.planets.map((p) => planetCard(s, p)).join('');
  const comps = (d?.systemStars || []).map((i) => S.byId.get(i)).filter(Boolean);
  if (comps.length) html += `<h3>${t('star.companions')}</h3>` + comps.map((c) => `<button class="btn small ghost" data-act="picks" data-star="${c.i}">★ ${esc(starName(c))} <span class="sub">${esc(c.sp || '')}</span></button>`).join(' ');
  if (s.sec) html += sectorHtml(s);
  body.innerHTML = html;
}
/** What the star on screen looks like and is made of; the list of layers opens with the cut-away. */
function starInsideHtml() {
  const info = rv.starInfo(); if (!info) return '';
  let h = '';
  if (S.starCut) {
    let r0 = 0;
    h += `<h3>◔ ${L3(UI.inside)}</h3>` + info.layers.map(([k, r1]) => { const s = `<div class="layer l-${k}"><b>${L3(LAYERS[k].name)}</b> <span class="sub">${Math.round(r0 * 100)}–${Math.round(r1 * 100)}% R</span><div class="sub">${L3(LAYERS[k].text)}</div></div>`; r0 = r1; return s; }).join('') + `<div class="sub">ⓘ ${L3(UI.insideNote)}</div>`;
  }
  return h + `<h3>🔆 ${L3(UI.surface)}</h3>` + SURFACE[info.kind].map(([n, x]) => `<div class="layer"><b>${L3(n)}</b><div class="sub">${L3(x)}</div></div>`).join('');
}
const fmtNum2 = (v) => (v < 10 ? String(+v.toPrecision(2)) : fmtNum(v));
function raStr(h) { const hh = Math.floor(h); const mm = Math.round((h - hh) * 60); return `${hh}h${String(mm).padStart(2, '0')}m`; }

// =====================================================================================
// click actions (event delegation)
// =====================================================================================
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const d = b.dataset;
  const star = d.star != null ? +d.star : null;
  switch (d.act) {
    case 'sector': {
      S.sectorShown = S.sectorShown === d.sec ? null : d.sec;
      map.setSector(S.sectorShown);
      renderStarPanel(S.view === 'galaxy' ? S.detail : S.viewDetail);
      break;
    }
    case 'picks': if (S.view === 'galaxy') selectStar(star); else enterSystem(star); break;
    case 'entersys': if (S.view === 'galaxy' && S.scale === 'real') map.zoomInto(star); else enterSystem(star); break;
    case 'viewplanet': {
      if (window.innerWidth <= 760) openTab(null);
      if (S.view !== 'system' || S.viewStarId !== star) await enterSystem(star);
      const p = S.viewDetail?.planets.find((x) => x.idx === +d.idx); if (!p || S.viewStarId !== star) break;
      if (S.scale === 'real' && p.a && rv.visitPlanet(p)) { if (p.type === 'belt') { S.viewPlanetIdx = p.idx; renderPlanetPanel(); } }
      else { S.focusBody = { kind: 'planet', data: p }; S.viewPlanetIdx = p.idx; renderPlanetPanel(); }
      break;
    }
    case 'scale': setScale(d.mode); break;
    case 'skygo': watchSky(+d.id); break;
    case 'earthsky': watchFromEarth(+d.id); break;
    case 'obsearth': enterObservatory(); break;
    case 'obsstar': enterObservatory({ starId: star, key: 'star' }); break;
    case 'obsleave': leaveObservatory(); break;
    case 'prologue': playPrologue(); break;
    case 'tour': S.tour = { id: d.id, k: 0 }; if (S.tab !== 'learn') openTab('learn'); goTour(0); break;
    case 'tourgo': goTour(+d.k); break;
    case 'tourend': S.tour = null; renderLeft(true); break;
    case 'introgo': closeModal(); if (d.to === 'earth') enterObservatory(); else if (d.to === 'tour') { S.tour = { id: TOURS[0].id, k: 0 }; openTab('learn'); goTour(0); } else if (d.to) openTab(d.to); break;
    case 'logout': try { await api('auth/logout', {}); } catch { /* the session is dropped either way */ } signOut(); openTab('about'); break;
    case 'pwchange':
      try { await api('auth/password', { old: $('#pw-old').value, password: $('#pw-new').value }); toast(t('acc.pwOk'), 'ok'); signOut(); } catch (err) { showErr(err); }
      break;
    case 'admtask': await adminJob(b, () => api('admin/' + d.task, {}), (r) => r.file || ''); break;
    case 'dsrefresh': await adminJob(b, () => api(`admin/datasets/${d.id}/refresh`, {}), (r) => r.detail); await afterData(d.id); break;
    case 'dsupload': $('#ds-file').dataset.id = d.id; $('#ds-file').click(); break;
    case 'dsrollback': if (confirm(t('ds.rollbackConfirm', { n: t('ds.' + d.id) }))) { await adminJob(b, () => api(`admin/datasets/${d.id}/rollback`, {}), (r) => r.detail); await afterData(d.id); } break;
    case 'admannounce': {
      const body = $('#adm-ann').value.trim(); if (!body) break;
      try { await api('admin/announce', { body, days: +$('#adm-days').value || 7 }); $('#adm-ann').value = ''; toast(t('adm.annOk'), 'ok'); loadAdmin(); loadAnnouncements(); } catch (err) { showErr(err); }
      break;
    }
    case 'admretract': try { await api('admin/announce/' + d.id, undefined, 'DELETE'); loadAdmin(); loadAnnouncements(); } catch (err) { showErr(err); } break;
    case 'anndismiss': store.set('ku.annSeen', d.id); $('#announce').classList.add('hidden'); break;
    case 'obspanel': { const p = $('#panel-star'); if (p.classList.contains('hidden')) { p.classList.remove('hidden'); renderObsPanel(); } else p.classList.add('hidden'); break; }
    case 'obsfov': rv.setFov(+d.fov); break;
    case 'obsnow': rv.setTime(Date.now(), 1); updateObsLive(true); break;
    case 'obsdt': { const v = $('#obs-dt').value; if (v) { rv.setTime(new Date(v).getTime(), 0); updateObsLive(true); } break; }
    case 'obsloc': {
      const lat = Math.max(-89.99, Math.min(89.99, +$('#obs-lat').value)), lon = ((+$('#obs-lon').value + 540) % 360) - 180;
      if (isNaN(lat) || isNaN(lon)) break;
      S.obsLoc = { lat, lon, place: null }; saveLoc(); rv.setLocation(lat, lon); renderObsPanel(); break;
    }
    case 'obsgeo':
      if (!navigator.geolocation) { toast(t('obs.noGeo'), 'err'); break; }
      navigator.geolocation.getCurrentPosition((pos) => {
        S.obsLoc = { lat: pos.coords.latitude, lon: pos.coords.longitude, place: null }; saveLoc();
        rv.setLocation(S.obsLoc.lat, S.obsLoc.lon); renderObsPanel();
      }, () => toast(t('obs.noGeo'), 'err'), { timeout: 10000 });
      break;
    case 'obsaim': {
      const tg = { key: d.key };
      S.obsTarget = tg;
      const info = rv.targetInfo(tg);
      const fov = d.key === 'sun' || d.key === 'moon' ? 1.6 : PLANET_FOV[d.key] || (info ? Math.min(60, Math.max(0.004, info.ang * 6)) : null);
      rv.aim(tg, fov);
      updateObsLive(true);
      break;
    }
    case 'obsrise': {
      const st = rv.obsState(); if (!st || !S.obsTarget) break;
      const at = rv.findRise(S.obsTarget, st.simMs);
      if (at) { rv.setTime(at, 0); rv.aim(S.obsTarget); toast(t('obs.risesAt', { t: fmtDate(at) }), 'ok'); } else toast(t('obs.noRise'), 'err');
      updateObsLive(true);
      break;
    }
    case 'dsoinfo': e.preventDefault(); openDsoPanel(dsoList.find((o) => o.id === d.dso)); break;
    case 'dsoearth': observeDsoFromEarth(dsoList.find((o) => o.id === d.dso)); break;
    case 'dsomap': map.viewDso(dsoList.find((o) => o.id === d.dso)); break;
    case 'starclose': if (window.innerWidth <= 760) $('#panel-star').classList.add('hidden'); rv.visitStar(); break;
    case 'starcut':
      if (!rv.starInfo()) break;
      S.starCut = !S.starCut;
      rv.cutStar(S.starCut);
      if (S.selected != null) renderStarPanel(S.viewDetail);
      break;
    case 'scalego': goScale(d.id); break;
    case 'scaleinfo': openStagePanel(d.id); break;
    case 'armoff': S.arm = null; map.setArm(null); $('#panel-star').classList.add('hidden'); break;
    case 'cosmosgo': { const it = cosmosItem(d.id); if (it) { map.viewCosmos(it); if (window.innerWidth <= 760) $('#panel-star').classList.add('hidden'); } break; }
    case 'rvoverview': rv.overview(); break;
    case 'featback': if (S.focusBody) onRealFocus(S.focusBody); break;
    case 'crumb': if (d.to === 'galaxy') exitToGalaxy(); else if (d.to === 'system') enterSystem(S.viewStarId); break;
    case 'close-modal': closeModal(); break;
    default:
  }
});
$('#panel-star .close').addEventListener('click', () => { $('#panel-star').classList.add('hidden'); if (S.view === 'galaxy') { S.selected = null; map.setSelected(null); } });
$('#panel-left .close').addEventListener('click', () => openTab(null));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !/INPUT|TEXTAREA/.test(e.target.tagName)) {
    if (S.view === 'observe') leaveObservatory(); else if (S.view === 'system') exitToGalaxy();
  }
});
document.addEventListener('input', (e) => { if (e.target.id === 'exo-q') { S.exoF.q = e.target.value; renderExoList(); } });
document.addEventListener('change', (e) => {
  const F = { 'exo-type': 'type', 'exo-method': 'method', 'exo-sort': 'sort' }[e.target.id];
  if (F) { S.exoF[F] = e.target.value; renderExoList(); }
  if (e.target.id === 'exo-temp') { S.exoF.temperate = e.target.checked; renderExoList(); }
  if (['lang', 'lang2', 'lang-top'].includes(e.target.id)) setLang(e.target.value);
  if (e.target.id === 'obs-place' && e.target.value) {
    const p = PLACES.find((x) => x[0] === e.target.value);
    S.obsLoc = { lat: p[1], lon: p[2], place: p[0] }; saveLoc(); rv.setLocation(p[1], p[2]); renderObsPanel();
  }
  if (e.target.id === 'obs-dso' && e.target.value) {
    const o = dsoList.find((x) => x.id === e.target.value);
    S.obsTarget = { dso: o.id };
    rv.aim(S.obsTarget, o.fov ? Math.min(60, o.fov / 60 * 1.4) : 2);
    updateObsLive(true);
  }
});
document.addEventListener('click', (e) => {
  if (e.target.id !== 'obs-mini') return;
  const r = e.target.getBoundingClientRect();
  const lon = (e.clientX - r.left) / r.width * 360 - 180, lat = 90 - (e.clientY - r.top) / r.height * 180;
  S.obsLoc = { lat: Math.max(-89.99, Math.min(89.99, lat)), lon, place: null }; saveLoc();
  rv.setLocation(S.obsLoc.lat, S.obsLoc.lon); renderObsPanel();
});

// =====================================================================================
// opening & one-time lines
// =====================================================================================
const copyHtml = (key, p) => t(key, p).split('\n').map(esc).join('<br>');
function moment(key, p, once = true) {
  if (once && store.get('ku.seen.' + key)) return;
  if (once) store.set('ku.seen.' + key, '1');
  const el = $('#moment');
  el.querySelector('.moment-text').innerHTML = copyHtml(key, p);
  el.classList.remove('hidden', 'out');
  clearTimeout(moment._t);
  const close = () => { el.classList.add('out'); setTimeout(() => el.classList.add('hidden'), 900); };
  el.onclick = close;
  moment._t = setTimeout(close, 4500 + t(key, p).length * 60);
}
/** Opening crawl for first-time visitors; also replayable from the About page. */
function playPrologue(then) {
  const el = $('#prologue');
  el.querySelector('.pro-text').innerHTML = t('copy.prologue').split('\n\n')
    .map((st) => `<p>${st.split('\n').map(esc).join('<br>')}</p>`).join('') + `<button class="btn pro-start">${t('copy.start')} →</button>`;
  const skip = el.querySelector('.pro-skip');
  skip.textContent = t('copy.skip');
  const sc = el.querySelector('.pro-scroll');
  sc.scrollTop = 0;
  el.classList.remove('hidden', 'out');
  let raf, last = performance.now(), hold = 0;
  const step = (now) => {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (hold > 0) hold -= dt; else sc.scrollTop += dt * 26;   // ~26 px/s; a touch or wheel pauses it briefly
    raf = requestAnimationFrame(step);
  };
  const pause = () => { hold = 4; };
  sc.addEventListener('wheel', pause, { passive: true }); sc.addEventListener('touchstart', pause, { passive: true });
  const done = () => {
    cancelAnimationFrame(raf); store.set('ku.prologue', '1');
    el.classList.add('out'); setTimeout(() => el.classList.add('hidden'), 900);
    then?.();
  };
  skip.onclick = done;
  el.querySelector('.pro-start').onclick = done;
  raf = requestAnimationFrame(step);
}

function openModal(html) { $('#modal .modal-card').innerHTML = html; $('#modal').classList.remove('hidden'); }
function closeModal() { $('#modal').classList.add('hidden'); }
function openWelcome() {
  const go = (to, icon, k) => `<button class="intro-go" data-act="introgo" data-to="${to}"><b>${icon} ${t('intro.' + k)}</b><span>${t('intro.' + k + '.d')}</span></button>`;
  openModal(`<h1>${t('app.fullTitle')}</h1><div class="tagline">✦ ${t('app.tagline')}</div><p>${t('intro.text')}</p>
    <div class="intro">${go('earth', '🌍', 'earth')}${go('tour', '🧭', 'tour')}${go('explore', '🪐', 'exo')}${go('', '✨', 'map')}</div>
    <div class="actions"><select id="lang">${Object.entries(LANGS).map(([k, v]) => `<option value="${k}" ${k === S.lang ? 'selected' : ''}>${v}</option>`).join('')}</select></div>`);
}

// =====================================================================================
// map bar, search, language
// =====================================================================================
$('#btn-earth').addEventListener('click', () => enterObservatory());
$('#btn-home').addEventListener('click', () => map.flyTo(0, 60));
$('#chk-labels').addEventListener('change', (e) => map.setLabels(e.target.checked));
$('#chk-marks').addEventListener('change', (e) => map.setMarkers(e.target.checked));
$('#search').addEventListener('input', (e) => {
  const q = e.target.value.trim().toLowerCase();
  const box = $('#search-results');
  if (!q) { box.innerHTML = ''; return; }
  const hits = [];
  for (const s of S.stars) {
    const names = [s.n, starName(s), ...(s.alt || [])];
    if (names.some((n) => n && n.toLowerCase().includes(q))) hits.push(s);
    if (hits.length >= 12) break;
  }
  const dh = dsoList.filter((o) => [dsoName(o), o.id].some((n) => n.toLowerCase().includes(q))).slice(0, 6);
  box.innerHTML = dh.map((o) => `<div data-pickdso="${o.id}">✦ ${esc(dsoName(o))} <span class="sub">${t('dsot.' + o.t)} · ${fmtNum(o.d)} ${t('star.ly')}</span></div>`).join('') +
    hits.map((s) => `<div data-pick="${s.i}">${esc(starName(s))} <span class="sub">${esc(s.sp || '')} · ${s.d.toFixed(1)} ${t('star.ly')}</span></div>`).join('');
});
$('#search-results').addEventListener('click', (e) => {
  const ds = e.target.closest('[data-pickdso]');
  if (ds) { $('#search-results').innerHTML = ''; $('#search').value = ''; openDsoPanel(dsoList.find((o) => o.id === ds.dataset.pickdso)); return; }
  const d = e.target.closest('[data-pick]'); if (!d) return;
  $('#search-results').innerHTML = ''; $('#search').value = '';
  selectStar(+d.dataset.pick);
});

function setLang(l) {
  S.lang = LANGS[l] ? l : 'en';
  if (!host) store.set('ku.lang', S.lang);   // inside Ultra Study the host decides; keep the visitor's own choice untouched
  document.documentElement.lang = S.lang;
  document.title = t('app.fullTitle');
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  $('#search').placeholder = t('map.search');
  $('#lang-top').innerHTML = Object.entries(LANGS).map(([k, v]) => `<option value="${k}" ${k === S.lang ? 'selected' : ''}>${v}</option>`).join('');
  $('#legend').innerHTML = `<span class="gold">${t('map.legend.temperate')}</span><span class="blue">${t('map.legend.exo')}</span>`;
  map?.relabel();
  renderTop(); renderDock(); renderLeft();
  if (!$('#modal').classList.contains('hidden')) openWelcome();
  renderScales();
  if (S.view === 'observe') renderObsPanel();
  else if (S.view === 'galaxy' && S.side && !$('#panel-star').classList.contains('hidden')) S.side();
  else if (S.view === 'system' && S.focusBody) onRealFocus(S.focusBody);
  else if (S.selected != null) renderStarPanel(S.detail);
  if (S.view !== 'galaxy') { renderCrumbs(); renderBasis(); }
}
setInterval(() => document.querySelectorAll('.cd').forEach((el) => { el.textContent = fmtDur(+el.dataset.at - now()); }), 1000);

// =====================================================================================
// system view (true scale or schematic)
// =====================================================================================
let map, sys, rv;
const viewYears = () => now() / 300000;    // the schematic view runs at one year per five minutes
S.scale = store.get('ku.scale') || 'real';
S.focusBody = null;

function showLayer(which) {
  $('#sysview').classList.toggle('hidden', which !== 'sys');
  $('#realview').classList.toggle('hidden', which !== 'real');
  document.body.classList.toggle('realmode', which === 'real');
  if (which === 'sys') { rv.stop(); sys.start(); } else if (which === 'real') { sys.stop(); rv.start(); } else { sys.stop(); rv.stop(); }
}

/** Fade a layer in so scale changes read as one continuous move. */
function fadeIn(el) { el.classList.remove('fadein'); void el.offsetWidth; el.classList.add('fadein'); }

let entering = 0;
async function enterSystem(starId, cam = null) {
  const s = S.byId.get(starId);
  const my = ++entering;
  // slow links: say that something is happening instead of looking frozen
  const slow = setTimeout(() => { if (my === entering) toast(t('sys.loading', { name: s ? starName(s) : '' })); }, 600);
  let d;
  try {
    [d] = await Promise.all([starDetail(starId), S.scale === 'real' && s ? rv.prepare(s) : null]);
  } catch (e) {
    clearTimeout(slow);
    if (my !== entering) return;
    toast(t('sys.loadFail'), 'err');
    // zoomed in from the map: step back out a little and unlock the hand-off so the next zoom retries
    if (S.view === 'galaxy' && cam) map.placeCamera(starId, cam.dir, HANDOFF_IN_LY * 3, cam.up);
    else map.releaseHandoff();
    return;
  }
  clearTimeout(slow);
  if (my !== entering) return;     // a newer request superseded this one
  S.starCut = false;
  S.view = 'system'; S.viewStarId = starId; S.viewPlanetIdx = null; S.viewMoonIdx = null; S.viewDetail = d; S.focusBody = null;
  S.selected = starId; S.detail = d;
  document.body.classList.add('inview');
  map.setPaused(true);
  const comps = (d.systemStars || []).map((i) => S.byId.get(i)).filter(Boolean);
  if (S.scale === 'real') {
    showLayer('real');
    try { await rv.show(s, d, comps, cam); } catch (e) { console.error(e); toast(t('sys.loadFail'), 'err'); exitToGalaxy(); return; }
    S.rvStarId = starId; if (cam) fadeIn($('#realview'));
  }
  else { showLayer('sys'); sys.showSystem(s, d, comps, viewYears); }
  S.selected = starId; S.detail = d;
  map.setSelected(starId);
  $('#panel-star').classList.remove('hidden');
  renderStarPanel(d);
  renderCrumbs(); renderBasis();
}

function setScale(mode) {
  S.scale = mode;
  store.set('ku.scale', mode);
  if (S.view !== 'galaxy') enterSystem(S.viewStarId);
}

function exitToGalaxy(cam = null) {
  const from = S.viewStarId;
  S.view = 'galaxy';
  showLayer(null);
  document.body.classList.remove('inview');
  map.setPaused(false);
  if (cam) map.placeCamera(cam.starId, cam.dir, cam.ly, cam.up);       // zoomed out of the system: same camera, map scale
  else if (from != null) { map.releaseHandoff(); map.flyTo(from, 14); } // crumb / button: step back to a neighbourhood view
  if (cam) { S.selected = cam.starId; map.setSelected(cam.starId); }
  renderCrumbs(); renderBasis();
  if (S.selected != null) loadStar(S.selected, false);
}

function onViewPick(kind, data) {
  if (kind === 'companion') { enterSystem(data.i); return; }
  S.focusBody = { kind, data };
  $('#panel-star').classList.remove('hidden');
  if (kind === 'planet') { S.viewPlanetIdx = data.idx; renderPlanetPanel(); } else renderStarPanel(S.viewDetail);
}

/** Focus changes inside the true-scale view. */
function onRealFocus(b) {
  if (S.view === 'observe') { S.obsTarget = { key: b.key }; updateObsLive(true); return; }
  S.focusBody = b;
  if (!S.tour) $('#panel-star').classList.remove('hidden');
  if (b.kind === 'star' && b.data.i === S.viewStarId) { S.viewPlanetIdx = null; renderStarPanel(S.viewDetail); }
  else if ((b.kind === 'planet' || b.kind === 'belt') && b.data.idx != null) { S.viewPlanetIdx = b.data.idx; renderPlanetPanel(); }
  else if (b.kind === 'star') renderCompanionPanel(b.data);
  else if (b.kind === 'minor') renderMinorPanel(b);
  else renderMoonPanel(b);
  renderCrumbs();
}

function renderCompanionPanel(c) {
  $('#panel-star .body').innerHTML = `<h2>★ ${esc(starName(c))}</h2><div class="sub">${esc(c.sp || '?')} · ${starTeff(c).t} K</div>
    <div class="callout info">${t('rv.companion')}</div><button class="btn block" data-act="entersys" data-star="${c.i}">${t('view.enter')}</button>`;
}

/** An IAU-named surface feature (USGS Gazetteer of Planetary Nomenclature). */
function renderFeaturePanel(b, f) {
  const [name, lat, lon, diam, type, origin] = f;
  const local = featureName(S.lang, b.key, f);
  let html = `<button class="btn small ghost" data-act="featback">← ${esc(b.name)}</button>
    <h2>📍 ${esc(local)}</h2>${local !== name ? `<div class="sub">IAU: ${esc(name)}</div>` : ''}
    <div class="sub">${esc(featureType(S.lang, type))} · ${esc(b.name)}</div><div class="kv" style="margin-top:8px">
    <span class="k">${t('feat.coord')}</span><span>${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}</span>`;
  if (diam >= 1) html += `<span class="k">${t('feat.size')}</span><span>${fmtNum(diam)} km</span>`;
  html += `</div>`;
  if (origin) html += `<div class="callout" style="margin-top:8px"><b>${t('feat.origin')}</b><br>${esc(origin)}</div>`;
  if (b.key === 'venus' || b.key === 'titan') html += `<div class="sub">${t('feat.hidden.' + b.key)}</div>`;
  html += `<div class="sub" style="margin-top:6px">${t('feat.src')}</div>`;
  $('#panel-star').classList.remove('hidden');
  $('#panel-star .body').innerHTML = html;
}

function renderMinorPanel(b) {
  const m = b.data;
  let html = `<h2>${esc(b.name)}</h2><div class="sub">${t('minor.cls.' + m.cls)}</div>`;
  html += `<div class="callout">${t('minor.unimaged')}</div><div class="kv">`;
  if (m.diam) html += `<span class="k">${t('minor.diam')}</span><span>${fmtNum(m.diam)} km</span>`;
  html += `<span class="k">${t('moon.orbit')}</span><span>${m.a.toFixed(2)} AU</span>`;
  html += `<span class="k">${t('moon.period')}</span><span>${fmtNum(Math.pow(m.a, 1.5))} ${t('minor.years')}</span>`;
  html += `<span class="k">${t('minor.H')}</span><span>${m.H}</span></div><div class="sub" style="margin-top:6px">JPL Small-Body Database</div>`;
  $('#panel-star .body').innerHTML = html;
}

function renderMoonPanel(b) {
  const m = b.data;
  const parentName = b.parent ? b.parent.name : starName(S.byId.get(0));
  let html = `<h2>${esc(b.name)}</h2><div class="sub">${t('moon.parent')} ${esc(parentName)}</div>`;
  html += `<div class="callout info"><b>${t('prov.imaged')}</b><br>${t('moonsrc.' + m.src)}</div>`;
  if (['ariel', 'miranda', 'oberon', 'titania', 'triton', 'umbriel', 'io'].includes(m.tex)) html += `<div class="sub">▨ ${t('moon.nodata')}</div>`;
  html += `<div class="kv" style="margin-top:8px">`;
  html += m.tri ? `<span class="k">${t('moon.axes')}</span><span>${m.tri.join(' × ')} km</span>` : `<span class="k">${t('moon.radius')}</span><span>${fmtNum(m.r)} km</span>`;
  html += `<span class="k">${t('moon.orbit')}</span><span>${m.a > 1e8 ? (m.a / 149597870.7).toFixed(2) + ' AU' : Math.round(m.a).toLocaleString() + ' km'}</span>`;
  html += `<span class="k">${t('moon.period')}</span><span>${fmtNum(360 / (m.nl || m.n))} ${t('pl.days')}</span></div>`;
  if (m.sync && b.parent) html += `<div class="sub" style="margin-top:6px">${t('moon.sync', { p: esc(parentName) })}</div>`;
  html += `<div class="sub" style="margin-top:6px">${t(m.key === 'moon' ? 'moon.ephemMoon' : 'moon.ephem', { epoch: rv.epoch() })}</div>`;
  $('#panel-star .body').innerHTML = html;
}

function renderPlanetPanel() {
  const d = S.viewDetail, s = S.byId.get(S.viewStarId);
  const p = d?.planets.find((x) => x.idx === S.viewPlanetIdx); if (!p) return;
  const look = planetLook(p);
  $('#panel-star .body').innerHTML = `<button class="btn small ghost" data-act="picks" data-star="${s.i}">← ★ ${esc(starName(s))}</button><h2>${esc(planetName(s, p))}</h2>
    <div class="callout ${look.prov === 'imaged' ? 'info' : look.prov === 'inferred' ? 'gold' : ''}"><b>${t('prov.' + look.prov)}</b><br>${look.basis.map((b) => t('basis.' + b)).join('<br>')}</div>${planetCard(s, p)}`;
}

function renderCrumbs() {
  const el = $('#crumbs');
  if (S.view === 'galaxy') { el.classList.add('hidden'); return; }
  const s = S.byId.get(S.viewStarId);
  let html = `<button data-act="crumb" data-to="galaxy">${t('crumb.galaxy')}</button><span class="sep">›</span>`;
  if (S.view === 'observe') html += `<button data-act="obsleave">★ ${esc(starName(s))}</button><span class="sep">›</span><button class="cur" data-act="obspanel">${S.obsStar === 0 ? '🌍 ' + t('obs.earth') : '🌌 ' + t('obs.fromStar')} ⚙</button>`;
  else {
    html += `<span class="cur">★ ${esc(starName(s))}</span>`;
    html += `<span class="seg" style="margin-left:8px"><button data-act="scale" data-mode="real" class="${S.scale === 'real' ? 'on' : ''}">${t('scale.real')}</button><button data-act="scale" data-mode="schem" class="${S.scale === 'schem' ? 'on' : ''}">${t('scale.schem')}</button></span>`;
    if (S.scale === 'real') html += `<button data-act="rvoverview">${t('rv.overview')}</button>`;
  }
  el.innerHTML = html;
  el.classList.remove('hidden');
}

function renderBasis() {
  renderBasisInner();
  foldBasis();
}
function foldBasis() {
  const el = $('#basis'), h = el.querySelector('b');
  if (!h) return;
  const pref = store.get('ku.basisOpen');
  const open = pref == null ? window.innerWidth > 760 : pref === '1';
  h.classList.add('basis-h');
  if (!h.querySelector('.caret')) h.insertAdjacentHTML('beforeend', ` <span class="caret">${open ? '▾' : '▸'}</span>`);
  el.classList.toggle('folded', !open);
}
$('#basis').addEventListener('click', (e) => {
  if (!e.target.closest('.basis-h')) return;
  const open = $('#basis').classList.contains('folded');
  store.set('ku.basisOpen', open ? '1' : '0');
  $('#basis .caret')?.remove();
  foldBasis();
});
function renderBasisInner() {
  const el = $('#basis');
  if (S.view === 'galaxy') { el.classList.add('hidden'); return; }
  const s = S.byId.get(S.viewStarId);
  let html = `<b>${t('look.title')}</b><ul>`;
  if (S.view === 'observe') {
    if (window.innerWidth <= 760) { el.classList.add('hidden'); return; }
    el.innerHTML = html + [...(S.obsStar === 0 ? ['pos', 'stars', 'earth', 'atmo', 'meteor'] : ['stars', 'orbit']), 'band', 'dso', 'mag', 'lt'].map((k) => `<li>${t('obs.basis.' + k)}</li>`).join('') + '</ul>';
    el.classList.remove('hidden'); return;
  }
  if (S.view === 'system') {
    const T = starTeff(s), R = starRadius(s);
    html += `<li>${t('star.teff')} ${T.t} K（${t('src.' + T.src)}）· ${t('star.color', { t: T.t })}</li>`;
    html += `<li>${t('star.radius')} ${fmtNum(R.r)} ${t('star.radiusUnit')}（${t('src.' + R.src)}）</li>`;
    if (S.scale === 'real') {
      html += `<li>${t('look.realScale')}</li>`;
      html += `<li>${S.viewStarId === 0 ? t('look.realSol', { epoch: rv.epoch() || '' }) : t('look.realExo')}</li>`;
      if (S.viewStarId === 0) html += `<li>${t('look.small', { n: (S.data?.datasets.smallbodies.records ?? 0).toLocaleString() })}</li>`;
      html += `<li>${t(S.viewStarId === 0 ? 'look.sunFace' : 'look.starFace')}</li><li>${t('look.sky')}</li><li>${t('look.time')}</li>`;
    } else {
      html += `<li>${t('star.gran')}</li><li>${t('look.scale')}</li><li>${t('look.hz')}</li>`;
      html += `<li>${S.viewStarId === 0 ? t('look.solarPhase') : t('look.phase')}</li>`;
    }
  }
  el.innerHTML = html + '</ul>';
  el.classList.remove('hidden');
}

// =====================================================================================
// real-sky events
// =====================================================================================
S.sky = null;
async function loadSky() {
  try { S.sky = await api('events'); renderDock(); if (S.tab === 'sky') renderLeft(); } catch (e) { console.warn(e); }
}
function skyBadge() {
  const n = now();
  return S.sky ? S.sky.events.filter((e) => e.kind !== 'exoplanet' && n >= e.winStart && n <= e.winEnd).length : 0;
}
const SKY_ICON = { eclipse_lunar: '🌕', eclipse_solar: '🌑', opposition: '🪐', meteor: '☄️', exoplanet: '🆕' };
function skyTitle(e) {
  if (e.kind === 'eclipse_lunar' || e.kind === 'eclipse_solar') return t(`sky.${e.kind}.${e.sub}`);
  if (e.kind === 'opposition') return t('sky.opposition', { p: t('sol.' + e.sub) });
  if (e.kind === 'meteor') return t('sky.meteor.' + e.sub);
  return t('sky.exoplanet', { name: e.sub });
}
function skyDetail(e) {
  if (e.kind === 'eclipse_lunar') return e.sub === 'penumbral' ? t('sky.d.penumbral') : t('sky.d.lunar', { m: e.value });
  if (e.kind === 'eclipse_solar') return t('sky.d.solar', { m: e.value });
  if (e.kind === 'opposition') return t('sky.d.opposition', { d: e.value });
  if (e.kind === 'meteor') return t('sky.d.meteor', { z: e.value });
  return t('sky.d.exoplanet', { host: esc(e.params.host || '?'), d: fmtNum(e.value), m: esc(methodName(e.params.method)), y: esc(e.params.year || '') });
}
const fmtDate = (ms) => new Date(ms).toLocaleString(S.lang === 'zh' ? 'zh-CN' : S.lang === 'es' ? 'es-ES' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
function hostStarOf(e) {
  if (e.params.starId != null && S.byId.get(e.params.starId)) return S.byId.get(e.params.starId);
  const h = (e.params.host || '').toLowerCase();
  return S.stars.find((s) => s.n.toLowerCase() === h || (s.alt || []).some((a) => a.toLowerCase() === h));
}
function renderSky() {
  let html = `<h2>📅 ${t('sky.title')}</h2><p class="sub">${t('sky.intro')}</p>`;
  if (!S.sky) return html + `<p class="sub">${t('common.loading')}</p>`;
  const n = now(), ground = ['eclipse_lunar', 'eclipse_solar', 'opposition', 'meteor'];
  const active = S.sky.events.filter((e) => n >= e.winStart && n <= e.winEnd);
  const upcoming = S.sky.events.filter((e) => n < e.winStart).slice(0, 20);
  const card = (e) => `<div class="action"><div class="row"><b>${SKY_ICON[e.kind] || '✦'} ${esc(skyTitle(e))}</b></div>
      <div class="meta">${fmtDate(e.at)} · ${n < e.at ? t('common.in', { t: `<span class="cd" data-at="${e.at}">${fmtDur(e.at - n)}</span>` }) : t('sky.now')}<br>${skyDetail(e)}</div>
      ${ground.includes(e.kind) ? `<button class="btn small" style="margin-top:6px" data-act="earthsky" data-id="${e.id}">🌍 ${t('obs.goWatch')}</button>` : ''}
      ${ground.slice(0, 3).includes(e.kind) || (e.kind === 'exoplanet' && hostStarOf(e)) ? `<button class="btn small ghost" style="margin-top:6px" data-act="skygo" data-id="${e.id}">🎬 ${t('sky.watch')}</button>` : ''}</div>`;
  html += `<h3>${t('sky.active')}</h3>` + (active.length ? active.map(card).join('') : `<div class="sub">${t('sky.none')}</div>`);
  return html + `<h3>${t('sky.upcoming')}</h3>` + upcoming.map(card).join('') + `<p class="sub" style="margin-top:14px">${t('sky.note')}</p>`;
}

async function watchSky(id) {
  const e = S.sky.events.find((x) => x.id === id);
  if (!e) return;
  if (e.kind === 'exoplanet') { const h = hostStarOf(e); if (h) enterSystem(h.i); return; }
  if (S.view === 'galaxy' || S.viewStarId !== 0 || S.scale !== 'real') { S.scale = 'real'; store.set('ku.scale', 'real'); await enterSystem(0); }
  if (window.innerWidth <= 760) openTab(null);
  if (e.kind === 'eclipse_lunar') rv.jumpTo(e.at, 'moon', 9000);
  else if (e.kind === 'eclipse_solar') rv.jumpTo(e.at, 'earth', 26000, 'shadow');
  else if (e.kind === 'opposition') { const r = { mars: 3396, jupiter: 71492, saturn: 60268, uranus: 25559, neptune: 24764 }[e.sub] || 30000; rv.jumpTo(e.at, e.sub, r * 5); }
  toast(t('sky.jumped', { t: fmtDate(e.at) }), 'ok');
}

// =====================================================================================
// observatories: anywhere on Earth, or the sky as seen from another star
// =====================================================================================
S.obsLoc = (() => { try { return JSON.parse(store.get('ku.obsLoc')); } catch { return null; } })() || { lat: 39.9042, lon: 116.4074, place: 'beijing' };
S.obsTarget = null;
let dsoList = [];
loadDeepSky().then((l) => { dsoList = l; }).catch(() => {});
loadMoonSun();
const dsoName = (o) => t('dso.' + o.id);
const OBS_TARGETS = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
const PLANET_FOV = { mercury: 0.01, venus: 0.03, mars: 0.02, jupiter: 0.08, saturn: 0.08, uranus: 0.006, neptune: 0.004, pluto: 0.003 };
const saveLoc = () => store.set('ku.obsLoc', JSON.stringify(S.obsLoc));
const sceneDir = (raDeg, decDeg) => eqToScene(raDecToEq(raDeg, decDeg));
const fmtLatLon = (lat, lon) => `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`;

async function enterObservatory(cfg = {}) {
  if (!map || !rv) { toast(t('common.loading')); return; }   // still booting (the catalog is large)
  const starId = cfg.starId ?? 0;
  if (S.view === 'galaxy' || S.viewStarId !== starId || S.scale !== 'real' || S.rvStarId !== starId) {
    S.scale = 'real'; store.set('ku.scale', 'real');
    await enterSystem(starId);
  }
  if (window.innerWidth <= 1500) openTab(null);
  if (starId === 0) {
    if (cfg.lat != null) { S.obsLoc = { lat: cfg.lat, lon: cfg.lon, place: cfg.place || null }; saveLoc(); }
    rv.observe({ key: 'earth', lat: S.obsLoc.lat, lon: S.obsLoc.lon, fov: cfg.fov, az: cfg.az, alt: cfg.alt });
  } else rv.observe({ key: cfg.key, fov: cfg.fov ?? 90, az: cfg.az, alt: cfg.alt });
  if (cfg.ms != null) rv.setTime(cfg.ms, cfg.rate ?? 0);
  S.obsTarget = cfg.target || null;
  if (cfg.target) rv.aim(cfg.target, cfg.fov);
  S.view = 'observe'; S.obsStar = starId;
  if (starId === 0) moment('copy.earth');
  // phones: open on the sky itself; the crumb brings the control panel back
  $('#panel-star').classList.toggle('hidden', window.innerWidth <= 760);
  renderObsPanel(); renderCrumbs(); renderBasis();
}
function leaveObservatory() {
  rv.unobserve();
  S.view = 'system'; S.selected = S.viewStarId;
  renderStarPanel(S.viewDetail); renderCrumbs(); renderBasis();
}

/** Geodetic point on the Moon's shadow axis (or nearest to it) at a moment: greatest eclipse. */
function eclipsePoint(ms) {
  const g = sunMoonGeo(ms), s = eclToScene(g.sun), m = eclToScene(g.moon);
  const d = vnorm(vsub(m, s));
  let R = 6371, pt = null;
  for (let k = 0; k < 2; k++) {               // intersect a sphere of the local ellipsoid radius (WGS84), refined once
    const b = 2 * vdot(m, d), c = vdot(m, m) - R * R, disc = b * b - 4 * c;
    const p = disc > 0 ? vadd(m, vmul(d, (-b - Math.sqrt(disc)) / 2)) : vmul(vnorm(vsub(m, vmul(d, vdot(m, d)))), R);
    pt = subPoint(ms, p, true);
    const sl = Math.sin(pt.lat * Math.PI / 180);
    R = 6378.137 * (1 - 0.0033528 * sl * sl);
  }
  return pt;
}
/** Best place on Earth to see a sky direction at a moment: target high, Sun well below the horizon. */
function bestPlace(ms, dir, needDark = true) {
  const sunDir = vnorm(eclToScene(sunMoonGeo(ms).sun));
  let best = null;
  for (let lat = -60; lat <= 70; lat += 5) for (let lon = -180; lon < 180; lon += 10) {
    const f = horizonFrame(ms, lat, lon);
    const h = vdot(dir, f.up), hs = vdot(sunDir, f.up);
    if (needDark && hs > -0.26) continue;
    const score = h - Math.abs(lat) * 0.002;
    if (!best || score > best.score) best = { lat, lon, score, h };
  }
  return best;
}
const vsub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vadd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vmul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const vdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vnorm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Sky events seen from the ground: go to the best spot on Earth at the right moment. */
async function watchFromEarth(id) {
  const e = S.sky.events.find((x) => x.id === id);
  if (!e) return;
  await loadMoonSun();
  if (e.kind === 'eclipse_solar') {
    const p = eclipsePoint(e.at);
    await enterObservatory({ lat: p.lat, lon: p.lon, ms: e.at, rate: 0, target: { key: 'sun' }, fov: 2.5 });
    toast(t('obs.went.solar', { p: fmtLatLon(p.lat, p.lon) }), 'ok');
  } else if (e.kind === 'eclipse_lunar') {
    const p = subPoint(e.at, eclToScene(sunMoonGeo(e.at).moon));
    const lat = Math.max(-60, Math.min(65, p.lat - 25 * Math.sign(p.lat || 1)));
    await enterObservatory({ lat, lon: p.lon, ms: e.at, rate: 0, target: { key: 'moon' }, fov: 1.6 });
    toast(t('obs.went.lunar', { p: fmtLatLon(lat, p.lon) }), 'ok');
  } else if (e.kind === 'opposition') {
    const P = solarPosition(e.sub, new Date(e.at)), E = solarPosition('earth', new Date(e.at));
    const dir = eclToScene([P.x - E.x, P.y - E.y, P.z - E.z]);
    const p = bestPlace(e.at, vnorm(dir)) || subPoint(e.at, dir);
    await enterObservatory({ lat: p.lat, lon: p.lon, ms: e.at, rate: 0, target: { key: e.sub }, fov: PLANET_FOV[e.sub] || 0.05 });
    toast(t('obs.went.planet', { p: fmtLatLon(p.lat, p.lon) }), 'ok');
  } else if (e.kind === 'meteor') {
    const sh = SHOWERS[e.sub]; if (!sh) return;
    const rad = sceneDir(sh.ra, sh.dec);
    const p = bestPlace(e.at, rad) || { lat: 40, lon: 0 };
    const aa = altAz(horizonFrame(e.at, p.lat, p.lon), rad);
    await enterObservatory({ lat: p.lat, lon: p.lon, ms: e.at, rate: 60, fov: 100, az: aa.az, alt: Math.min(aa.alt, 50) });
    toast(t('obs.went.meteor', { p: fmtLatLon(p.lat, p.lon) }), 'ok');
  }
}

/** Look at a deep-sky object from Earth: from here if it is up in a dark sky, otherwise from a place where it is. */
async function observeDsoFromEarth(o) {
  const ms = S.view === 'observe' && S.obsStar === 0 ? rv.obsState().simMs : Date.now();
  const dir = sceneDir(o.ra, o.dec);
  const here = horizonFrame(ms, S.obsLoc.lat, S.obsLoc.lon);
  const sunDir = vnorm(eclToScene(sunMoonGeo(ms).sun));
  const fov = o.fov ? Math.min(60, o.fov / 60 * 1.4) : 2;
  if (vdot(dir, here.up) > 0.17 && vdot(sunDir, here.up) < -0.2) { await enterObservatory({ target: { dso: o.id }, fov }); return; }
  const p = bestPlace(ms, dir);
  if (p) { await enterObservatory({ lat: p.lat, lon: p.lon, place: null, target: { dso: o.id }, fov }); toast(t('obs.movedFor', { p: fmtLatLon(p.lat, p.lon) }), 'ok'); }
  else await enterObservatory({ target: { dso: o.id }, fov });
}

function lightAgo(ly) {
  const y = new Date().getFullYear() - ly;
  if (ly > 20000) return t('dso.lightAgo', { n: fmtNum(Math.round(ly / (ly > 1e6 ? 1e4 : 100)) * (ly > 1e6 ? 1e4 : 100)) });
  return y < 0 ? t('dso.lightBC', { y: fmtNum(Math.round(-y / 10) * 10) }) : t('dso.lightAD', { y: Math.round(y) });
}
function fmtAng(deg) { return deg >= 1 ? `${deg.toFixed(1)}°` : deg * 60 >= 1 ? `${(deg * 60).toFixed(1)}′` : `${(deg * 3600).toFixed(1)}″`; }

function openDsoPanel(o) {
  if (!o) return;
  S.side = () => openDsoPanel(o);
  moment('copy.dso');
  S.dsoOpen = o.id;
  const sizeLy = dsoSizeLy(o);
  const credit = o.img ? t('dso.credit.' + ({ ps1: 'ps1', skymapper: 'sm', gaia: 'gaia' }[o.img])) : '';
  let html = `<h2>✦ ${esc(dsoName(o))}</h2><div class="sub">${t('dsot.' + o.t)}</div>`;
  if (o.img) html += `<img class="dso-img" src="tex/dso/${o.id}.jpg" alt=""><div class="sub">${credit} · ${t('dso.field', { f: fmtAng(o.fov / 60) })}</div>`;
  html += `<div class="callout">${t('dso.unreachable', { d: fmtNum(o.d), k: fmtNum(Math.round(o.d / LIMIT_LY)) })}</div>`;
  html += `<div class="kv"><span class="k">${t('dso.dist')}</span><span>${fmtNum(o.d)} ${t('star.ly')} <span class="sub">± ${fmtNum(o.de)}</span></span>`;
  if (o.a) html += `<span class="k">${t('dso.ang')}</span><span>${fmtAng(o.a / 60)}${o.b && o.b !== o.a ? ' × ' + fmtAng(o.b / 60) : ''}</span><span class="k">${t('dso.phys')}</span><span>≈ ${fmtNum(sizeLy < 10 ? +sizeLy.toPrecision(2) : Math.round(sizeLy))} ${t('star.ly')}</span>`;
  if (o.m != null) html += `<span class="k">${t('star.appMag')}</span><span>${o.m} <span class="tag ${o.m < 6 ? 'green' : 'grey'}">${o.m < 6 ? '👁 ' + t('star.naked') : t('star.notNaked')}</span></span>`;
  html += `<span class="k">${t('star.radec')}</span><span>${raStr(o.ra / 15)} / ${o.dec >= 0 ? '+' : ''}${o.dec.toFixed(2)}°</span>`;
  html += `<span class="k">${t('dso.light')}</span><span>${lightAgo(o.d)}</span></div>`;
  html += `<p>${t('dso.' + o.id + '.d')}</p><div class="sub">${t('dso.distSrc')}: ${esc(o.src)}</div>`;
  html += `<div class="action"><button class="btn block" data-act="dsoearth" data-dso="${o.id}">🌍 ${t('dso.fromEarth')}</button>`;
  if (S.view === 'galaxy') html += `<button class="btn block ghost" style="margin-top:6px" data-act="dsomap" data-dso="${o.id}">🗺 ${t('dso.onMap')}</button>`;
  if (S.view === 'galaxy' && o.t === 'gal' && o.d > 1e6) html += `<button class="btn block ghost" style="margin-top:6px" data-act="scalego" data-id="${o.d < 4e6 ? 'lg' : 'virgo'}">🔭 ${L3(STAGES.find((x) => x.id === (o.d < 4e6 ? 'lg' : 'virgo')).name)}</button>`;
  html += `</div>`;
  $('#panel-star').classList.remove('hidden');
  $('#panel-star .body').innerHTML = html;
  $('#panel-star .body').scrollTop = 0;
}

// =====================================================================================
// scales beyond the stars: ladder, arms of the Milky Way, galaxies and clusters
// =====================================================================================
const fmtLy = (ly) => {
  const big = (v) => (v < 10 ? +v.toPrecision(2) : Math.round(v)).toLocaleString();
  if (S.lang === 'zh') return ly >= 1e8 ? `${big(ly / 1e8)} 亿光年` : ly >= 1e4 ? `${big(ly / 1e4)} 万光年` : `${big(ly)} 光年`;
  const u = S.lang === 'es' ? ['años luz', 'millones de años luz', 'mil millones de años luz'] : ['light years', 'million light years', 'billion light years'];
  return ly >= 1e9 ? `${big(ly / 1e9)} ${u[2]}` : ly >= 1e6 ? `${big(ly / 1e6)} ${u[1]}` : `${big(ly >= 1e4 ? Math.round(ly / 100) * 100 : ly)} ${u[0]}`;
};
const panelStar = $('#panel-star');
/** Pixels the open panel takes from the right (wide screens) or from the bottom (phones). */
let roomAt = 0, room = [0, 0];
function panelRoom() {
  const n = performance.now();
  if (n - roomAt > 250) { roomAt = n; room = panelStar.classList.contains('hidden') ? [0, 0] : window.innerWidth > 760 ? [400, 0] : [0, panelStar.offsetHeight]; }   // measured now and then, not every frame
  return room;
}
let cosmosItems = null;
const cosmosItem = (id) => (cosmosItems || (cosmosItems = map.cosmosItems())).find((x) => x.id === id);
function renderScales() {
  const el = $('#scales'); if (!el) return;
  el.querySelector('.steps').innerHTML = `<button data-act="entersys" data-star="0" class="sun">☀ ${L3(UI.solar)}</button>` +
    STAGES.map((s) => `<button data-act="scalego" data-id="${s.id}" class="${s.id === S.stage ? 'on' : ''}">${L3(s.name)}</button>`).join('');
  el.querySelector('.steps').setAttribute('aria-label', L3(UI.ladder));
  S.scaleTxt = null;
}
/** Called by the map on every frame: which step of the ladder is on screen, and how long the bar is. */
function onScale(stage, camD, pxPerRad) {
  const el = $('#scales'); if (!el) return;
  if (stage !== S.stage) {
    S.stage = stage;
    document.body.classList.toggle('farout', stage !== 'near');
    el.querySelectorAll('.steps button').forEach((b) => b.classList.toggle('on', b.dataset.id === stage));
    const on = el.querySelector('.steps .on'), box = el.querySelector('.steps');
    if (on) box.scrollTo({ left: on.offsetLeft - box.clientWidth / 2 + on.clientWidth / 2, behavior: 'smooth' });
  }
  const per = camD / pxPerRad, raw = per * 110, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p, L = (m >= 5 ? 5 : m >= 2 ? 2 : 1) * p;
  const txt = L >= 1 ? fmtLy(L) : `${+L.toPrecision(1)} ${t('star.ly')}`, w = Math.round(L / per);
  if (S.scaleTxt !== txt + w) { S.scaleTxt = txt + w; el.querySelector('.bar i').style.width = w + 'px'; el.querySelector('.bar span').textContent = txt; }
}
function goScale(id) {
  const again = S.stage === id && S.stagePanel === id;
  if (S.view !== 'galaxy') exitToGalaxy();
  map.flyScale(id);
  if (S.arm != null && id !== 'mw') { S.arm = null; map.setArm(null); }
  if (window.innerWidth > 760 || again || S.stage === id) openStagePanel(id); else $('#panel-star').classList.add('hidden');
}
function showSide(html) { $('#panel-star').classList.remove('hidden'); $('#panel-star .body').innerHTML = html; $('#panel-star .body').scrollTop = 0; }
function openStagePanel(id) {
  const s = STAGES.find((x) => x.id === id); if (!s) return;
  S.stagePanel = id; S.side = () => openStagePanel(id);
  const k = STAGES.indexOf(s), next = STAGES[k + 1], prev = STAGES[k - 1];
  let h = `<h2>🔭 ${esc(L3(s.name))}</h2><div class="sub">${esc(L3(s.size))}</div><p>${esc(L3(s.text))}</p>`;
  if (id === 'mw') h += '<h3>' + L3(UI.arm) + '</h3>' + ['perseus', 'sagittariusCarina', 'scutumCentaurus', 'normaOuter', 'local', 'bar'].map((a) => `<button class="btn small ghost arm-chip" data-arm="${a}" style="--c:rgb(${ARM_INFO[a].color.map((x) => Math.round(x * 255)).join(',')})">${esc(t('gal.' + a).split('·')[0])}</button>`).join(' ');
  if (['lg', 'virgo'].includes(id)) h += `<div class="sub">ⓘ ${esc(L3(UI.icon))}</div>`;
  h += `<div class="action">${next ? `<button class="btn block" data-act="scalego" data-id="${next.id}">＋ ${esc(L3(next.name))}</button>` : ''}${prev ? `<button class="btn block ghost" style="margin-top:6px" data-act="scalego" data-id="${prev.id}">－ ${esc(L3(prev.name))}</button>` : ''}</div>`;
  showSide(h);
}
function openArmPanel(key) {
  const a = ARM_INFO[key]; if (!a) return;
  S.arm = key; S.side = () => openArmPanel(key); map.setArm(a.path);
  let h = `<h2 style="color:rgb(${a.color.map((x) => Math.round(x * 255)).join(',')})">🌀 ${esc(t('gal.' + key))}</h2><div class="sub">${L3(key === 'bar' ? UI.armBar : UI.arm)}</div><p>${esc(L3(a.text))}</p>`;
  if (a.path >= 0) {
    const l = armLine(a.path), near = Math.min(...l.pts.map((p) => Math.hypot(...p))), kly = (v) => fmtLy(Math.round(v / 1000) * 1000);
    h += `<div class="kv"><span class="k">${L3(UI.armR)}</span><span>${kly(l.rMin)} – ${kly(l.rMax)}</span><span class="k">${L3(UI.armSun)}</span><span>≈ ${fmtLy(Math.max(500, Math.round(near / 500) * 500))}</span>
      <span class="k">${L3(UI.armLen)}</span><span>≈ ${fmtLy(Math.round(l.len / 1e4) * 1e4)}</span><span class="k">${L3(UI.armPitch)}</span><span>${a.pitch}</span><span class="k">${L3(UI.armSeen)}</span><span>${Math.round(l.seen * 100)}%</span></div>`;
  }
  const obj = a.dso.map((id) => dsoList.find((o) => o.id === id)).filter(Boolean);
  if (obj.length) h += `<h3>✦ ${L3(UI.armObjects)}</h3>` + obj.map((o) => `<button class="btn small ghost" data-act="dsoinfo" data-dso="${o.id}">${esc(dsoName(o))}</button>`).join(' ');
  h += `<div class="sub" style="margin-top:8px">ⓘ ${esc(L3(UI.armSrc))}</div><div class="action"><button class="btn block ghost" data-act="armoff">${L3(UI.armAll)}</button></div>`;
  showSide(h);
}
function openCosmosPanel(it) {
  if (it.kind === 'home' || it.id === 'laniakea') { openStagePanel(it.id === 'laniakea' ? 'laniakea' : it.id === 'home_mw' ? 'mw' : it.id === 'home_lg' ? 'lg' : 'universe'); return; }
  S.side = () => openCosmosPanel(it);
  let h = `<h2>✦ ${esc(L3(it.name))}</h2><div class="sub">${esc(L3(it.kind === 'galaxy' ? (it.group ? UI.group[it.group] : UI.gtype[it.gtype]) : UI.kind[it.kind]))}</div>`;
  if (it.text) h += `<p>${esc(L3(it.text))}</p>`;
  h += '<div class="kv">';
  if (it.kind === 'galaxy' && it.group) h += `<span class="k">${L3(UI.type)}</span><span>${L3(UI.gtype[it.gtype])}</span><span class="k">${L3(UI.diam)}</span><span>≈ ${fmtLy(it.size)}</span>`;
  h += `<span class="k">${L3(it.z ? UI.distNow : UI.dist)}</span><span>${it.z && it.z > 1000 ? '≈' : '≈'} ${fmtLy(it.d)}</span>`;
  if (it.z) h += `<span class="k">${L3(UI.z)}</span><span>${it.z}</span><span class="k">${L3(UI.look)}</span><span>${S.lang === 'zh' ? Math.round(it.look * 10) + ' ' : it.look.toFixed(1) + ' '}${L3(UI.ago)}</span>`;
  h += '</div>';
  if (it.kind === 'galaxy') h += `<div class="sub" style="margin-top:8px">ⓘ ${esc(L3(UI.icon))}</div>`;
  if (it.kind !== 'cmb') h += `<div class="action"><button class="btn block" data-act="cosmosgo" data-id="${it.id}">🚀 ${L3(UI.goto)}</button></div>`;
  showSide(h);
}
document.addEventListener('click', (e) => { const b = e.target.closest('.arm-chip'); if (b) openArmPanel(b.dataset.arm); });

function renderObsPanel() {
  const earth = S.obsStar === 0;
  const st = rv.obsState(); if (!st) return;
  let html = earth ? `<h2>🌍 ${t('obs.earth')}</h2><div class="callout info">${t('obs.intro')}</div>`
    : `<h2>🌌 ${t('obs.fromStar')}</h2><div class="sub">★ ${esc(starName(S.byId.get(S.obsStar)))}</div><div class="callout info">${t('obs.introT')}</div>`;
  if (earth) {
    html += `<h3>📍 ${t('obs.place')}</h3><select id="obs-place"><option value="">${t('obs.custom')}</option>${PLACES.map(([k]) => `<option value="${k}" ${S.obsLoc.place === k ? 'selected' : ''}>${t('place.' + k)}</option>`).join('')}</select>
      <div class="obs-ll"><label>${t('obs.lat')}<input id="obs-lat" type="number" step="0.01" min="-90" max="90" value="${S.obsLoc.lat.toFixed(4)}"></label>
      <label>${t('obs.lon')}<input id="obs-lon" type="number" step="0.01" min="-180" max="180" value="${S.obsLoc.lon.toFixed(4)}"></label>
      <button class="btn small" data-act="obsloc">${t('obs.go')}</button></div>
      <canvas id="obs-mini" width="360" height="180"></canvas>
      <div class="sub">${t('obs.miniHint')} <button class="btn small ghost" data-act="obsgeo">📍 ${t('obs.mine')}</button></div>`;
  }
  html += `<h3>🕐 ${t('obs.time')}</h3><div id="obs-time" class="obs-time"></div>
    <div class="obs-ll"><input id="obs-dt" type="datetime-local" step="60"><button class="btn small" data-act="obsdt">${t('obs.jump')}</button><button class="btn small ghost" data-act="obsnow">${t('rv.now')}</button></div>
    <div class="sub">${t(earth ? 'obs.timeHint' : 'obs.timeHintStar')}</div>`;
  html += `<h3>🔭 ${t('obs.fovT')}</h3><div class="obs-fov">${[[100, 'eye'], [7, 'bino'], [1, 'scope'], [0.15, 'high'], [0.02, 'max']].map(([f, k]) => `<button class="btn small ghost" data-act="obsfov" data-fov="${f}">${t('obs.fov.' + k)}</button>`).join('')}</div>
    <div class="sub">${t('obs.fovHint')}</div>`;
  html += `<h3>🎯 ${t('obs.targets')}</h3><div id="obs-targets" class="obs-targets"></div>
    <select id="obs-dso"><option value="">✦ ${t('obs.dsoPick')}</option>${dsoList.map((o) => `<option value="${o.id}">${esc(dsoName(o))} · ${t('dsot.' + o.t)}</option>`).join('')}</select>
    <div id="obs-tinfo"></div>`;
  if (earth) {
    const n = now();
    const evs = (S.sky?.events || []).filter((e) => ['eclipse_solar', 'eclipse_lunar', 'opposition', 'meteor'].includes(e.kind) && e.winEnd > n).slice(0, 8);
    html += `<h3>📅 ${t('obs.events')}</h3>` + (evs.length ? evs.map((e) => `<div class="action"><div class="row"><b>${SKY_ICON[e.kind]} ${esc(skyTitle(e))}</b><button class="btn small" data-act="earthsky" data-id="${e.id}">🌍 ${t('obs.goWatch')}</button></div><div class="meta">${fmtDate(e.at)}</div></div>`).join('') : `<div class="sub">${t('common.loading')}</div>`);
    html += `<div class="sub">${t('obs.eventsHint')}</div>`;
  }
  html += `<button class="btn block ghost" style="margin-top:12px" data-act="obsleave">${t('obs.leave')}</button>`;
  $('#panel-star .body').innerHTML = html;
  const dt = new Date(st.simMs - new Date(st.simMs).getTimezoneOffset() * 60000);
  $('#obs-dt').value = dt.toISOString().slice(0, 16);
  miniMapImg = null;
  updateObsLive(true);
}

let miniMapImg = null, miniDrawn = 0;
function drawMiniMap(ms) {
  const cv = $('#obs-mini'); if (!cv) return;
  const g = cv.getContext('2d'), W = cv.width, H = cv.height;
  if (!miniMapImg) { miniMapImg = new Image(); miniMapImg.onload = () => { miniDrawn = 0; drawMiniMap(rv.obsState()?.simMs || Date.now()); }; miniMapImg.src = 'tex/2k_earth_daymap.jpg'; }
  if (miniMapImg.complete && miniMapImg.naturalWidth) g.drawImage(miniMapImg, 0, 0, W, H); else { g.fillStyle = '#0b1a2e'; g.fillRect(0, 0, W, H); }
  // night side from the real sub-solar point (civil / nautical / astronomical twilight bands)
  const sp = subPoint(ms, eclToScene(sunMoonGeo(ms).sun));
  const R = Math.PI / 180, sd = Math.sin(sp.lat * R), cd = Math.cos(sp.lat * R);
  for (let y = 0; y < H; y += 3) {
    const lat = 90 - (y + 1.5) / H * 180, sl = Math.sin(lat * R), cl = Math.cos(lat * R);
    for (let x = 0; x < W; x += 3) {
      const lon = (x + 1.5) / W * 360 - 180;
      const h = Math.asin(sl * sd + cl * cd * Math.cos((lon - sp.lon) * R)) / R;
      const a = h > 0 ? 0 : h > -6 ? 0.3 : h > -12 ? 0.45 : h > -18 ? 0.58 : 0.68;
      if (a) { g.fillStyle = `rgba(2,4,16,${a})`; g.fillRect(x, y, 3, 3); }
    }
  }
  const mx = (S.obsLoc.lon + 180) / 360 * W, my = (90 - S.obsLoc.lat) / 180 * H;
  g.strokeStyle = '#30ffb0'; g.lineWidth = 2; g.beginPath(); g.arc(mx, my, 6, 0, 7); g.stroke();
  g.fillStyle = '#ffd88a'; g.beginPath(); g.arc((sp.lon + 180) / 360 * W, (90 - sp.lat) / 180 * H, 4, 0, 7); g.fill();
  miniDrawn = ms;
}

function updateObsLive(force) {
  if (S.view !== 'observe') return;
  const st = rv.obsState(); if (!st) return;
  const tm = $('#obs-time');
  if (tm) {
    const d = new Date(st.simMs);
    const lmt = new Date(st.simMs + (S.obsStar === 0 ? st.lon / 15 * 3600000 : 0));
    tm.innerHTML = `<b>${d.toISOString().replace('T', ' ').slice(0, 19)} UTC</b>` + (S.obsStar === 0
      ? `<div class="sub">${t('obs.lmt')} ${lmt.toISOString().slice(11, 16)} · ${st.sunAlt != null ? `${t('obs.sunAlt')} ${st.sunAlt.toFixed(1)}° · ${t('obs.sky.' + (st.sunAlt > 0 ? 'day' : st.sunAlt > -6 ? 'civil' : st.sunAlt > -12 ? 'naut' : st.sunAlt > -18 ? 'astro' : 'night'))}` : ''}</div>` : '');
  }
  if (S.obsStar === 0 && (force || Math.abs(st.simMs - miniDrawn) > 600000)) drawMiniMap(st.simMs);
  const tg = $('#obs-targets');
  if (tg) {
    const keys = S.obsStar === 0 ? OBS_TARGETS : rv.bodies().filter((b) => (b.kind === 'planet' || b.kind === 'star') && b.key !== st.key).map((b) => b.key);
    tg.innerHTML = keys.map((k) => {
      const info = rv.targetInfo({ key: k }); if (!info) return '';
      const below = st.ground && info.alt < 0;
      const name = S.obsStar === 0 ? (k === 'sun' ? t('map.sun') : k === 'moon' ? t('moon.moon') : k === 'pluto' ? t('moon.pluto') : t('sol.' + k)) : info.name;
      return `<button class="btn small ${below ? 'ghost dim' : ''} ${S.obsTarget?.key === k ? 'on' : ''}" data-act="obsaim" data-key="${k}">${esc(name)} <span class="sub">${info.alt.toFixed(0)}°</span></button>`;
    }).join('');
  }
  const ti = $('#obs-tinfo');
  if (ti && S.obsTarget) {
    const info = rv.targetInfo(S.obsTarget);
    if (!info) { ti.innerHTML = ''; return; }
    let h = `<div class="callout">`;
    if (S.obsTarget.dso) {
      const o = dsoList.find((x) => x.id === S.obsTarget.dso);
      h += `<b>✦ ${esc(dsoName(o))}</b> <a href="#" data-act="dsoinfo" data-dso="${o.id}">${t('obs.more')}</a><div class="kv">`;
      h += `<span class="k">${t('obs.alt')} / ${t('obs.az')}</span><span>${info.alt.toFixed(1)}° / ${info.az.toFixed(1)}°</span>`;
      h += `<span class="k">${t('dso.dist')}</span><span>${fmtNum(o.d)} ${t('star.ly')}</span><span class="k">${t('dso.light')}</span><span>${lightAgo(o.d)}</span></div>`;
    } else {
      const AU = 149597870.7, dist = info.dist;
      h += `<b>${esc(info.name)}</b><div class="kv">`;
      h += `<span class="k">${t('obs.alt')} / ${t('obs.az')}</span><span>${info.alt.toFixed(1)}° / ${info.az.toFixed(1)}°</span>`;
      h += `<span class="k">RA / Dec</span><span>${raStr(info.ra)} / ${info.dec >= 0 ? '+' : ''}${info.dec.toFixed(2)}°</span>`;
      h += `<span class="k">${t('obs.dist')}</span><span>${dist > 0.05 * AU ? (dist / AU).toFixed(3) + ' AU' : fmtNum(Math.round(dist)) + ' km'}</span>`;
      h += `<span class="k">${t('obs.lightTime')}</span><span>${info.lt < 120 ? info.lt.toFixed(1) + ' s' : (info.lt / 60).toFixed(1) + ' min'}</span>`;
      h += `<span class="k">${t('obs.angSize')}</span><span>${fmtAng(info.ang)}</span>`;
      if (info.mag != null) h += `<span class="k">${t('star.appMag')}</span><span>${info.mag.toFixed(1)}</span>`;
      h += `</div>`;
      if (S.obsTarget.key === 'sun' && S.obsStar === 0) h += `<div class="sub" style="color:var(--danger)">⚠ ${t('obs.sunWarn')}</div>`;
    }
    if (st.ground && info.alt < 0) h += `<div class="sub">⬇ ${t('obs.below')}</div><button class="btn small" data-act="obsrise">⏩ ${t('obs.rise')}</button>`;
    ti.innerHTML = h + `</div>`;
  } else if (ti) ti.innerHTML = '';
}
setInterval(() => updateObsLive(false), 800);

// =====================================================================================
// administrator console: public datasets, announcements, server
// =====================================================================================
S.admin = null;
async function loadAdmin() {
  try { S.admin = await api('admin/overview'); if (S.tab === 'admin') renderLeft(); } catch (e) { showErr(e); }
}
async function adminJob(btn, job, detail) {
  btn.disabled = true; btn.classList.add('busy');
  try { const r = await job(); toast(`${t('adm.taskOk')}${detail(r) ? ' · ' + detail(r) : ''}`, 'ok'); } catch (err) { showErr(err); }
  btn.disabled = false; btn.classList.remove('busy');
  if (S.token) await loadAdmin();
}
/** New data on the server: refresh what this page already loaded (star and orbit files are read once per page). */
async function afterData(id) {
  await loadDatasets();
  if (id === 'exoplanets') { S.exo = null; loadSky(); }
  if (id === 'exoplanets' || id === 'stars') toast(t('ds.reload'));
}
function renderAdmin() {
  const A = S.admin;
  if (!A) return `<h2>🛡 ${t('adm.title')}</h2><p class="sub">${t('common.loading')}</p>`;
  const jplNote = (id) => (id === 'smallbodies' || id === 'ephemeris' ? `<div class="sub">${t('ds.jpl')}</div>` : id === 'stars' ? `<div class="sub">${t('ds.starsHow')}</div>` : '');
  let h = `<h2>🛡 ${t('adm.title')}</h2><p class="sub">${t('ds.intro')}</p><input id="ds-file" type="file" accept=".json,application/json" hidden>`;
  h += A.datasets.map((d) => {
    const rel = d.releases || {};
    return `<div class="action ds"><div class="row"><b>${t('ds.' + d.id)}</b><span class="tag ${d.stored ? 'green' : 'grey'}">${d.stored ? t('ds.updated') : t('ds.bundled')}</span></div>
      <div class="meta">${d.records.toLocaleString()} ${t('ds.records')} · ${esc(d.date)}${d.meta ? `<br>HYG ${esc(d.meta.hyg)} · Gaia ${esc(d.meta.gaia)}${rel.hyg || rel.gaia ? ` → ${t('ds.newest')}: HYG v${esc(rel.hyg || '?')} · Gaia ${esc(rel.gaia || '?')}` : ''}` : ''}</div>${jplNote(d.id)}
      <div class="adm-tasks"><button class="btn small" data-act="dsrefresh" data-id="${d.id}">⟳ ${d.online ? t('ds.refresh') : t('ds.check')}</button>
      <button class="btn small ghost" data-act="dsupload" data-id="${d.id}">⬆ ${t('ds.upload')}</button>
      ${d.stored ? `<button class="btn small ghost" data-act="dsrollback" data-id="${d.id}">↩ ${t('ds.rollback')}</button>` : ''}</div>
      ${d.log.length ? `<details><summary class="sub">${t('ds.history')}</summary>${d.log.map((l) => `<div class="sub">${l.ok ? '✓' : '✗'} ${fmtDate(l.at)} · ${t('ds.a.' + l.action)} · ${t('ds.by.' + l.actor)}${l.detail ? ' · ' + esc(l.detail) : ''}</div>`).join('')}</details>` : ''}</div>`;
  }).join('');
  const sv = A.server;
  h += `<h3>${t('adm.server')}</h3><div class="kv"><span class="k">${t('adm.uptime')}</span><span>${fmtDur(sv.uptimeMs)}</span>
    <span class="k">${t('adm.heap')}</span><span>${sv.heapUsedMb} / ${sv.heapMaxMb} MB</span><span class="k">${t('adm.db')}</span><span>${esc(sv.db)}</span>
    <span class="k">Java · CPU</span><span>${esc(sv.java)} · ${sv.cpus} · load ${sv.load >= 0 ? sv.load.toFixed(2) : '–'}</span>
    <span class="k">${t('adm.backups')}</span><span>${sv.backups.length ? sv.backups.map(esc).join('<br>') : '–'}</span></div><div class="sub">${t('adm.backupNote')}</div>
    <div class="adm-tasks">${['backup', 'sky'].map((k) => `<button class="btn small ghost" data-act="admtask" data-task="${k}">${t('adm.task.' + k)}</button>`).join('')}</div>`;
  h += `<h3>📢 ${t('adm.announce')}</h3><textarea id="adm-ann" maxlength="1000" placeholder="${t('adm.annPh')}"></textarea>
    <div class="obs-ll"><label>${t('adm.days')}<input id="adm-days" type="number" min="1" max="30" value="7"></label><button class="btn small" data-act="admannounce">${t('adm.publish')}</button></div>`;
  h += A.announcements.map((a) => `<div class="action"><div class="row"><span>${esc(a.body)}</span><button class="btn small ghost" data-act="admretract" data-id="${a.id}">${t('adm.retract')}</button></div><div class="meta">${fmtDate(a.at)} → ${fmtDate(a.until)}${a.until < now() ? ' · ' + t('adm.expired') : ''}</div></div>`).join('');
  h += `<details class="card"><summary>🔑 ${t('acc.pw')}</summary><div class="field">${t('acc.pwOld')}<input id="pw-old" type="password" autocomplete="current-password"></div>
    <div class="field">${t('acc.pwNew')}<input id="pw-new" type="password" autocomplete="new-password" minlength="12"></div><button class="btn small" data-act="pwchange">${t('acc.pwSave')}</button></details>
    <button class="btn ghost block" data-act="logout">${t('acc.logout')}</button>`;
  return h;
}
document.addEventListener('change', async (e) => {
  if (e.target.id !== 'ds-file' || !e.target.files[0]) return;
  const id = e.target.dataset.id, file = e.target.files[0], btn = document.querySelector(`[data-act="dsupload"][data-id="${id}"]`);
  e.target.value = '';
  if (!confirm(t('ds.uploadConfirm', { f: file.name, n: t('ds.' + id) }))) return;
  await adminJob(btn, () => api(`admin/datasets/${id}`, file, 'PUT'), (r) => r.detail);
  await afterData(id);
});

// ---- announcements (shown to everyone until dismissed)
async function loadAnnouncements() {
  try {
    const list = await fetch('api/announcements').then((r) => r.json());
    const a = list[0];
    const el = $('#announce');
    if (!a || store.get('ku.annSeen') === String(a.id)) { el.classList.add('hidden'); return; }
    el.innerHTML = `<span>📢 ${esc(a.body)}</span><button data-act="anndismiss" data-id="${a.id}">×</button>`;
    el.classList.remove('hidden');
  } catch { /* offline */ }
}

// =====================================================================================
// boot
// =====================================================================================
/** Column-major payload → star objects; d / ra / dec, default Gaia names and sys = own id are rebuilt here. */
function unpackCatalog({ n, data }) {
  const keys = Object.keys(data), out = new Array(n);
  for (let j = 0; j < n; j++) {
    const o = {};
    for (const k of keys) { const v = data[k][j]; if (v != null) o[k] = v; }
    const d = Math.hypot(o.x, o.y, o.z);
    o.d = Math.round(d * 100) / 100;
    o.ra = d > 0 ? (((Math.atan2(o.y, o.x) * 180 / Math.PI) + 360) % 360) / 15 : 0;
    o.dec = d > 0 ? Math.asin(o.z / d) * 180 / Math.PI : 0;
    if (o.n == null) o.n = o.gaia ? 'Gaia DR4 ' + o.gaia : '?';
    if (o.sys == null) o.sys = o.i;
    if (!o.alt) o.alt = [];
    out[j] = o;
  }
  return out;
}

async function boot() {
  const saved = store.get('ku.lang');
  const nav = (navigator.language || 'en').toLowerCase();
  S.lang = host?.state.lang ? hostLang(host.state.lang) : saved && LANGS[saved] ? saved : nav.startsWith('zh') ? 'zh' : nav.startsWith('es') ? 'es' : 'en';
  S.token = store.get('ku.token');
  if (S.token && S.token.length !== 64) { S.token = null; store.set('ku.token', null); }   // sessions of the former game
  const cat = await fetch('api/catalog/stars').then((r) => r.json());
  const stars = S.stars = unpackCatalog(cat);
  S.byId = new Map(stars.map((s) => [s.i, s]));
  S.sectorIndex = new Map(); S.bySys = new Map();
  const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
  for (const st of stars) { if (st.sec) push(S.sectorIndex, st.sec, st); push(S.bySys, st.sys, st.i); }
  // retired ids (two catalog entries found to be the same star) resolve to the surviving entry
  for (const [old, cur] of Object.entries(cat.aliases || {})) if (!S.byId.has(+old) && S.byId.has(cur)) S.byId.set(+old, S.byId.get(cur));
  map = createMap($('#map'), stars, {
    onSelect: (id) => selectStar(id, true),          // select = centre it, keep the distance
    onEnter: (id) => map.zoomInto(id),               // double click = glide in
    onZoomIn: (id, cam) => enterSystem(id, cam),     // zoomed in far enough: continue into the true-scale system
    labelText: starLabel,
    onDso: (o) => openDsoPanel(dsoList.find((x) => x.id === o.id) || o),
    dsoName,
    galaxyLabel: (k) => t('gal.' + k), onArm: openArmPanel, onCosmos: openCosmosPanel, cosmosName: (it) => L3(it.name), homeText: () => L3(UI.sunHere), onScale,
    sidePanel: panelRoom,
  });
  const pName = (p) => planetName(S.byId.get(S.viewStarId), p);
  rv = createRealView($('#realview'), {
    onFocus: onRealFocus, t, starName, byId: (i) => S.byId.get(i), onZoomOut: (cam) => exitToGalaxy(cam), planetName: pName,
    featureName: (body, f) => featureName(S.lang, body, f), onFeature: renderFeaturePanel, onDso: (o) => openDsoPanel(o), dsoName, layerName: (k) => L3(LAYERS[k].name), fixedQuality: !!store.get('ku.debug'),
    sidePanel: panelRoom,
  });
  // warm the true-scale view's data while the visitor looks at the map
  setTimeout(() => prefetchViewData(), 1500);
  if (store.get('ku.debug')) window.__ku = { S, get rv() { return rv; }, get sys() { return sys; }, get map() { return map; } };
  sys = createSystemView($('#sysview'), { onPick: onViewPick, planetName: pName, starName });
  setLang(S.lang);
  if (host) {
    host.onLocale((l) => { if (hostLang(l) !== S.lang) setLang(hostLang(l)); });
    host.ready({ title: t('app.fullTitle') });
  }
  map.flyTo(0, 60);
  loadDatasets();
  loadAnnouncements();
  setInterval(loadAnnouncements, 600000);
  loadSky();
  setInterval(loadSky, 600000);
  if (store.get('ku.intro') !== '2') { store.set('ku.intro', '2'); playPrologue(openWelcome); }
}
boot().catch((e) => { console.error(e); toast(t('err.network'), 'err'); });
