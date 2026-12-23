"""Build the star catalogue (everything known within 120 light years) from HYG v4.4 and Gaia DR4.
Output: server/src/main/resources/data/stars.json = {meta, aliases, stars}
HYG v4.4: David Nash, CC BY-SA 4.0. Gaia DR4: ESA/Gaia/DPAC. Exoplanets are attached by the server from the NASA archive rows.

1. HYG stars out to 200 ly are matched with Gaia DR4 (Hipparcos cross-match, else sky position + distance). Matched stars take the
   Gaia parallax; one parallax, the most precise, is used for all components of a multiple system so that pairs stay together.
   Stars brighter than G = 3 keep their Hipparcos distance (Gaia is saturated there).
2. What lies within 120 ly afterwards is kept; Gaia sources without a HYG counterpart are added.
Ids stay the same between builds: HYG id, or data-raw/gaia_ids.json for Gaia additions (keyed by the first id ever seen)."""
import csv, datetime, json, math, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, '..', 'data-raw')
OUT = os.path.join(HERE, '..', 'server', 'src', 'main', 'resources', 'data', 'stars.json')
sys.path.insert(0, HERE)
from constellation import constellation, _table
PC2LY = 3.26156
LIMIT, MATCH = 120.0, 200.0
GREEK = dict(Alp='α',Bet='β',Gam='γ',Del='δ',Eps='ε',Zet='ζ',Eta='η',The='θ',Iot='ι',Kap='κ',Lam='λ',
             Mu='μ',Nu='ν',Xi='ξ',Omi='ο',Pi='π',Rho='ρ',Sig='σ',Tau='τ',Ups='υ',Phi='φ',Chi='χ',Psi='ψ',Ome='ω')

def fnum(s, default=None):
    try: return float(s)
    except (TypeError, ValueError): return default

def bayer_name(r):
    b = r['bayer']
    if b:
        g = b[:3]; rest = b[3:]
        return GREEK.get(g, g) + rest + ' ' + r['con']
    if r['flam']: return r['flam'] + ' ' + r['con']
    return None

def ang(ra1, de1, ra2, de2):
    ra1, de1, ra2, de2 = map(math.radians, (ra1, de1, ra2, de2))
    c = math.sin(de1) * math.sin(de2) + math.cos(de1) * math.cos(de2) * math.cos(ra1 - ra2)
    return math.degrees(math.acos(max(-1, min(1, c))))

class DecIndex:
    """Stars bucketed by declination, so sky-position matching is not O(N·M)."""
    def __init__(self, items, width=0.5):
        self.w = width; self.b = {}
        for it in items: self.add(it)
    def add(self, it): self.b.setdefault(int(math.floor(it['dec'] / self.w)), []).append(it)
    def near(self, dec, radius_deg):
        k0, k1 = int(math.floor((dec - radius_deg) / self.w)), int(math.floor((dec + radius_deg) / self.w))
        for k in range(k0, k1 + 1): yield from self.b.get(k, ())

# ---------------------------------------------------------------- photometry
# BP−RP → Teff for dwarfs: Mamajek, "A Modern Mean Dwarf Stellar Color and Effective Temperature Sequence" (2022)
CT = [(-0.1, 10700), (0.0, 9700), (0.15, 8600), (0.38, 7220), (0.58, 6340), (0.75, 5940), (0.82, 5770), (0.98, 5280),
      (1.2, 4800), (1.4, 4450), (1.84, 3850), (2.2, 3560), (2.5, 3400), (3.0, 3200), (3.5, 3030), (4.0, 2810), (4.5, 2600), (5.0, 2400)]
def teff_of(c):
    if c <= CT[0][0]: return CT[0][1]
    for (c0, t0), (c1, t1) in zip(CT, CT[1:]):
        if c <= c1: return t0 + (t1 - t0) * (c - c0) / (c1 - c0)
    return CT[-1][1]
def bc_g(t):  # Gaia DR2 bolometric correction (Andrae et al. 2018), valid 3300–8000 K
    if t < 3300:  # late M: extend linearly towards BC_G ≈ -3 at 2400 K (most flux leaves the G band)
        b0 = bc_g(3300); return b0 + (3300 - t) / 900 * (-3 - b0)
    t = min(8000, t); x = t - 5772
    a = [6.000e-02, 6.731e-05, -6.647e-08, 2.859e-11, -7.197e-15] if t >= 4000 else [1.749, 1.977e-03, 3.737e-07, -8.966e-11, -4.183e-14]
    return sum(k * x ** n for n, k in enumerate(a))
def sp_of(t, MG, c):
    # beyond the end of the M sequence and fainter than the coolest white dwarfs (MG ≲ 16.5): L dwarf / brown dwarf.
    # Checked first because faint BP photometry is unreliable and can make these look blue.
    if MG > 16.8: return 'L'
    # white dwarfs sit ≥ 4 mag below the main sequence (MG ≈ 2.9·(BP−RP) + 2.7) in the colour–magnitude diagram
    if c is not None and c < 2.0 and MG > 10 and MG > 2.9 * c + 6.7: return 'D'
    for lim, cls in ((30000, 'O'), (10000, 'B'), (7300, 'A'), (6000, 'F'), (5300, 'G'), (3900, 'K')):
        if t >= lim: return cls
    return 'M'

def bc_v(t):
    """V-band bolometric correction (Flower 1996, coefficients as corrected by Torres 2010)."""
    x = math.log10(t)
    k = ((-0.190537291496456e5, 0.155144866764412e5, -0.421278819301717e4, 0.381476328422343e3) if x < 3.70 else
         (-0.370510203809015e5, 0.385672629965804e5, -0.150651486316025e5, 0.261724637119416e4, -0.170623810323864e3) if x < 3.90 else
         (-0.118115450538963e6, 0.137145973583929e6, -0.636233812100225e5, 0.147412923562646e5, -0.170587278406872e4, 0.788731721804990e2))
    return sum(c * x ** n for n, c in enumerate(k))
# V-band bolometric corrections of K–M dwarfs against absolute magnitude, from stars with measured luminosities
# (ε Eri, 61 Cyg A and B, Lalande 21185, Barnard's Star, Proxima; the last point is an extrapolation)
BC_DWARF = [(6.2, -0.27), (7.48, -0.70), (8.33, -0.91), (10.46, -1.58), (13.2, -2.35), (15.5, -3.70), (17.5, -4.70)]
def bc_dwarf(M):
    M = max(BC_DWARF[0][0], min(BC_DWARF[-1][0], M))
    return next(b0 + (b1 - b0) * (M - m0) / (m1 - m0) for (m0, b0), (m1, b1) in zip(BC_DWARF, BC_DWARF[1:]) if M <= m1)
def lbol(Mbol): return float('%.4g' % 10 ** (-0.4 * (Mbol - 4.74)))
def is_wd(sp): return sp[:1] == 'D' or sp[:2] in ('wd', 'WD')

# ---------------------------------------------------------------- HYG
stars = []
for r in csv.DictReader(open(os.path.join(RAW, 'hyg.csv'))):
    d = fnum(r['dist'])
    if d is None or d >= 100000 or d * PC2LY > MATCH: continue
    names = [n for n in [r['proper'], bayer_name(r), ('Gl ' + r['gl'][3:].strip()) if r['gl'].startswith('Gl') else (r['gl'] or None),
                         ('HIP ' + r['hip']) if r['hip'] else None, ('HD ' + r['hd']) if r['hd'] else None] if n]
    stars.append(dict(i=int(r['id']), n=names[0] if names else 'HYG ' + r['id'], alt=names[1:4], hip=r['hip'] or None, hd=r['hd'] or None, gl=r['gl'] or None,
        d=d * PC2LY, ra=float(r['ra']), dec=float(r['dec']), sp=r['spect'] or '', m=fnum(r['mag']), M=fnum(r['absmag']), ci=fnum(r['ci']),
        con=r['con'] or None, sys=int(r['comp_primary']) if r['comp_primary'] else int(r['id']), src='HYG'))
hyg_by_hip = {s['hip']: s for s in stars if s['hip']}
star_idx = DecIndex(stars)

# ---------------------------------------------------------------- match with Gaia
gaia = [r for r in csv.DictReader(open(os.path.join(RAW, 'gaia.csv'))) if r['phot_g_mean_mag']]
hips = {}                                                       # source_id → row; includes HYG stars Gaia places beyond 120 ly
for r in csv.DictReader(open(os.path.join(RAW, 'gaia_hip.csv'))): hips[r['source_id']] = r
cand = []                                                       # (separation in arcsec, source_id, star)
for sid, r in hips.items():
    if r['hip'] in hyg_by_hip: cand.append((0.0, sid, hyg_by_hip[r['hip']]))
rows = {}
for r in gaia:
    sid = r['source_id']; rows[sid] = r
    plx = float(r['parallax']); r['_ly'] = ly = 1000 / plx * PC2LY
    dt = float(r['ref_epoch']) - 2000.0
    dec0 = float(r['dec'])                                      # proper motion back to J2000, the epoch of HYG
    r['_ra'] = (float(r['ra']) - fnum(r['pmra'], 0) / 3.6e6 / max(0.01, math.cos(math.radians(dec0))) * dt) % 360
    r['_de'] = dec0 - fnum(r['pmdec'], 0) / 3.6e6 * dt
    if sid in hips: continue
    for st in star_idx.near(r['_de'], 0.05):
        if st['i'] == 0: continue
        a = ang(st['ra'] * 15, st['dec'], r['_ra'], r['_de']) * 3600
        # within 10" a second star this close to us is next to impossible, so an old distance may be far off (LTT 1445: 31 → 22 ly)
        if a < 120 and (abs(st['d'] - ly) / ly < 0.3 or a < 10 and 0.4 < st['d'] / ly < 2.5): cand.append((a, sid, st))
IDS = os.path.join(RAW, 'gaia_ids.json')
gaia_ids = json.load(open(IDS)); next_gid = max(gaia_ids.values()) + 1
OLD = os.path.join(RAW, 'aliases.json')
aliases = json.load(open(OLD)) if os.path.exists(OLD) else {}
matched, best_plx = {}, {}
for a, sid, st in sorted(cand, key=lambda x: x[0]):             # one-to-one, closest pairs first
    if sid in matched or 'g4' in st: continue
    r = rows.get(sid) or hips[sid]
    # V − G lies between about −0.3 (hot stars) and 3 (late M dwarfs): anything else is the companion or a chance neighbour
    if st['m'] is not None and not -1.0 < st['m'] - float(r['phot_g_mean_mag']) < 3.5: continue
    matched[sid] = st; st['g4'] = sid
    if r['dr3_source_id']: st['g3'] = r['dr3_source_id']
    G, c = float(r['phot_g_mean_mag']), fnum(r['bp_rp'])
    if G >= 3:
        err = float(r['parallax_error'])
        if st['sys'] not in best_plx or err < best_plx[st['sys']][0]: best_plx[st['sys']] = (err, float(r['parallax']))
    if c is not None: st['_g'] = (G, c)
    # a Gaia entry that now has a HYG counterpart: its old id stays valid as an alias of the same physical star
    for k in (sid, r['dr3_source_id']):
        if k in gaia_ids and gaia_ids[k] != st['i']: aliases[str(gaia_ids[k])] = st['i']

moved = 0
for s in stars:
    if s['sys'] in best_plx and s['i'] != 0:
        ly = 1000 / best_plx[s['sys']][1] * PC2LY
        if s['d'] > 0 and abs(ly / s['d'] - 1) > 0.02: moved += 1
        s['d'] = ly; s['ds'] = 'G4'
        if s['m'] is not None: s['M'] = round(s['m'] - 5 * math.log10(ly / PC2LY / 10), 2)
# components that share a name ("61 Cyg") get their letter, taken from the Gliese number
by_name = {}
for s in stars: by_name.setdefault(s['n'], []).append(s)
for n, group in by_name.items():
    if len(group) > 1:
        for s in group:
            if s['gl'] and s['gl'][-1] in 'ABCD' and not n.endswith(s['gl'][-1]): s['n'] = n + ' ' + s['gl'][-1]
# famous companions that HYG only lists by Gliese number
for s in stars: s['n'] = {'Gl 244B': 'Sirius B', 'Gl 280B': 'Procyon B', 'Gl 194B': 'Capella B', 'Gl 166B': 'Keid B', 'Gl 166C': 'Keid C'}.get(s['n'], s['n'])
left = sum(1 for s in stars if s['d'] > LIMIT)
stars = [s for s in stars if s['d'] <= LIMIT]
for s in stars:
    if s['i'] == 0: s['lum'] = 1.0; continue
    dm = 5 * math.log10(s['d'] / PC2LY / 10)
    G, c = s.pop('_g', (None, None))
    MG = G - dm if G is not None else None
    if is_wd(s['sp']):
        k = re.match(r'D[A-Z]*([0-9.]+)', s['sp'])                # temperature index of the spectral type: T = 50400 / n
        t = 50400 / float(k[1]) if k and float(k[1]) > 0 else 10000
        if s['M'] is not None: s['lum'] = lbol(s['M'] + bc_v(max(4000, min(40000, t))))
    elif c is not None and -0.1 < c < 5 and not (c > 0.95 and MG < 4) and s['sp'][:1] not in ('L', 'T') and sp_of(teff_of(c), MG, c) not in ('D', 'L'):
        s['tg'] = int(round(teff_of(c), -1)); s['bprp'] = round(c, 3)     # dwarfs only: the colour scale does not hold for giants
        s['lum'] = lbol(MG + bc_g(s['tg'])) if s['tg'] < 8000 else lbol(s['M'] + bc_v(s['tg']))
    elif s['M'] is not None and s['M'] > 7: s['lum'] = lbol(s['M'] + bc_dwarf(s['M']))
    elif s['M'] is not None and s['ci'] is not None:
        bv = max(-0.35, min(1.9, s['ci'])); t = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62))
        s['lum'] = lbol(s['M'] + bc_v(max(3300, t)))
    elif s['M'] is not None: s['lum'] = lbol(s['M'])

# ---------------------------------------------------------------- Gaia sources HYG lacks: faint dwarfs, white dwarfs, companions
star_idx = DecIndex(stars)
new, doubtful, by_dec, used = [], 0, {}, set()
for r in rows.values(): by_dec.setdefault(int(math.floor(r['_de'] * 10)), []).append(r)
def row_near(de):
    k = int(math.floor(de * 10))
    return [q for j in (k - 1, k, k + 1) for q in by_dec.get(j, ())]
for sid, r in rows.items():
    if sid in matched: continue
    G = float(r['phot_g_mean_mag']); plx = float(r['parallax']); c = fnum(r['bp_rp']); ruwe = fnum(r['ruwe'], 1)
    if c is None and G > 19.5: continue                          # faint and colourless: too often spurious
    if ruwe > 8 and G > 18: continue
    # DR4's image-reanalysis sources ("environment", "crowded field") include many faint isolated detections whose large parallax is
    # an artefact: they must share the parallax of a neighbour (a companion) or be measured to 1 %; the others to 5 %.
    snr = plx / float(r['parallax_error'])
    if snr < (100 if r['astrometry_origin'] in ('gaia_source_environment', 'crowded_field_source') else 20) and not any(
            q is not r and abs(float(q['parallax']) / plx - 1) < 0.1 and float(q['parallax']) / float(q['parallax_error']) > 20
            and ang(q['_ra'], q['_de'], r['_ra'], r['_de']) * 3600 < 30 for q in row_near(r['_de'])): doubtful += 1; continue
    ly = r['_ly']
    MG = G + 5 * math.log10(plx / 100)
    t = teff_of(c) if c is not None else 2400
    cls = sp_of(t, MG, c)
    if cls == 'D':   # white-dwarf colour–temperature (pure-H cooling sequence, approximate)
        WT = [(-0.5, 30000), (-0.3, 17000), (0.0, 10000), (0.3, 7600), (0.6, 6100), (1.0, 4800), (1.2, 4300), (2.0, 3500)]
        t = WT[0][1] if c <= WT[0][0] else next(t0 + (t1 - t0) * (c - c0) / (c1 - c0) for (c0, t0), (c1, t1) in zip(WT, WT[1:]) if c <= c1)
        Lbol = 10 ** (-0.4 * (MG - 4.74))                    # BC_G ≈ 0 near 6000–10000 K
    elif cls == 'L':
        # BC_G ≈ -4 for L/T dwarfs; all brown dwarfs are ≈ 0.1 R_sun (electron degeneracy), so T follows from L
        Lbol = 10 ** (-0.4 * (MG - 4.0 - 4.74)); t = max(500, min(2700, 5772 * (Lbol / 0.01) ** 0.25))
    else:
        Lbol = 10 ** (-0.4 * (MG + bc_g(t) - 4.74))
    if cls == 'L': c = None if c is None or c > 5 else c
    V = G + 0.02704 - 0.01424 * c + 0.2156 * c * c - 0.01426 * c ** 3 if c is not None and c < 5 else None  # Gaia EDR3 G→V
    # Gaia sometimes splits a very bright star into two sources: same brightness within 30" of a catalog star
    if V is not None and V < 9 and any(o['m'] is not None and abs(o['m'] - V) < 0.5
                                       and ang(o['ra'] * 15, o['dec'], r['_ra'], r['_de']) * 3600 < 30 for o in star_idx.near(r['_de'], 0.01)):
        continue
    # DR4 resolves some DR3 sources into two: the first keeps the old id, the second gets its own
    # Physically impossible: far below the main sequence without being a white dwarf, or a naked-eye star no catalogue knows
    if cls not in ('D', 'L') and c is not None and MG > 2.9 * c + 6.2 or V is not None and V < 7: doubtful += 1; continue
    key = next((k for k in (r['dr3_source_id'], sid, 'DR4 ' + sid) if k in gaia_ids and gaia_ids[k] not in used), 'DR4 ' + sid if sid in gaia_ids else sid)
    if key not in gaia_ids: gaia_ids[key] = next_gid; next_gid += 1
    used.add(gaia_ids[key])
    st = dict(i=gaia_ids[key], n='Gaia DR4 ' + sid, alt=[], d=ly, ra=r['_ra'] / 15, dec=r['_de'],
              sp=cls if cls in ('D', 'L') else cls + '?', m=round(V, 2) if V is not None else None,
              M=round(V + 5 * math.log10(plx / 100), 2) if V is not None else None, lum=float('%.4g' % Lbol),
              src='Gaia', bprp=round(c, 3) if c is not None else None, gaia=sid, tg=int(round(t, -1)))
    if r['dr3_source_id']: st['g3'] = r['dr3_source_id']
    st['sys'] = st['i']
    new.append(st)
assert len({s['i'] for s in new}) == len(new), 'two Gaia sources share an id'
# resolved companions: within 20,000 AU on the sky and at the same distance (parallaxes agree within 3%)
pool_idx, companions = DecIndex(stars + new, 1.0), 0
for st in new:
    best = None
    radius = min(90, 20000 / (st['d'] / PC2LY) / 3600 + 0.01)      # 20,000 AU at this distance, in degrees
    for o in pool_idx.near(st['dec'], radius):
        if o is st or o['i'] == 0 or abs(o['d'] - st['d']) / st['d'] > 0.03: continue
        sep_au = ang(o['ra'] * 15, o['dec'], st['ra'] * 15, st['dec']) * 3600 * (st['d'] / PC2LY)
        if sep_au < 20000 and (best is None or sep_au < best[0]): best = (sep_au, o)
    if best and (best[1]['src'] != 'Gaia' or best[1]['i'] < st['i']): st['sys'] = best[1]['sys']; companions += 1
stars += new

# ---------------------------------------------------------------- constellations, sectors, output
# Sector = the IAU constellation a star lies in (seen from the Sun) × a distance shell; everything within 20 ly is "LOCAL".
CANON = {c.lower(): c for _, _, _, c in _table()}
ids = {s['i'] for s in stars}
for s in stars:
    ra, de = math.radians(s['ra'] * 15), math.radians(s['dec'])
    s['x'], s['y'], s['z'] = (round(s['d'] * v, 3) for v in (math.cos(de) * math.cos(ra), math.cos(de) * math.sin(ra), math.sin(de)))
    if s['i'] != 0: s['con'] = CANON.get((s.get('con') or '').lower()) or constellation(s['ra'], s['dec'])
    s['sec'] = 'LOCAL' if s['i'] == 0 or s['d'] <= 20 else '%s-%d' % (s['con'], 1 if s['d'] <= 50 else 2 if s['d'] <= 100 else 3)
    if s['sys'] not in ids: s['sys'] = s['i']
    s['d'], s['ra'], s['dec'] = round(s['d'], 2), round(s['ra'], 5), round(s['dec'], 5)
stars.sort(key=lambda s: s['d'])
aliases = {k: v for k, v in sorted(aliases.items()) if v in ids and int(k) not in ids}
meta = dict(built=datetime.date.today().isoformat(), hyg='v4.4', gaia='DR4', hygStars=sum(s['src'] == 'HYG' for s in stars),
            gaiaStars=len(new), gaiaDistances=sum(s.get('ds') == 'G4' for s in stars), limitLy=LIMIT)
json.dump(gaia_ids, open(IDS, 'w'), indent=0); json.dump(aliases, open(OLD, 'w'))
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(dict(meta=meta, aliases=aliases, stars=[{k: v for k, v in s.items() if v not in (None, [], '')} for s in stars]),
          open(OUT, 'w'), ensure_ascii=False, separators=(',', ':'))
print(json.dumps(meta), 'doubtful Gaia sources left out', doubtful, 'companions', companions, 'aliases', len(aliases), 'moved > 2%', moved, 'HYG 120-200 ly or now beyond', left)
