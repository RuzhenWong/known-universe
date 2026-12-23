"""Fetch osculating orbital elements (ecliptic J2000) of major moons + Pluto from JPL Horizons.
Output: server/src/main/resources/static/data/moons.json — propagated in real time on the client."""
import json, os, re, sys, urllib.parse, urllib.request
EPOCH = sys.argv[1] if len(sys.argv) > 1 else '2026-10-15'
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'server', 'src', 'main', 'resources', 'static', 'data', 'moons.json')
# key, horizons id, center (body), parent planet key, mean radius km, [triaxial km], synchronous, texture, source note
BODIES = [
    ('moon', '301', '399', 'earth', 1737.4, None, True, 'moon', 'lro'),
    ('phobos', '401', '499', 'mars', 11.08, [13.0, 11.4, 9.1], True, 'phobos', 'viking'),
    ('deimos', '402', '499', 'mars', 6.2, [7.8, 6.0, 5.1], True, 'deimos', 'viking'),
    ('io', '501', '599', 'jupiter', 1821.6, None, True, 'io', 'galileo'),
    ('europa', '502', '599', 'jupiter', 1560.8, None, True, 'europa', 'galileo'),
    ('ganymede', '503', '599', 'jupiter', 2634.1, None, True, 'ganymede', 'galileo'),
    ('callisto', '504', '599', 'jupiter', 2410.3, None, True, 'callisto', 'galileo'),
    ('mimas', '601', '699', 'saturn', 198.2, None, True, 'mimas', 'voyager'),
    ('enceladus', '602', '699', 'saturn', 252.1, None, True, 'enceladus', 'cassini'),
    ('tethys', '603', '699', 'saturn', 531.1, None, True, 'tethys', 'cassini'),
    ('dione', '604', '699', 'saturn', 561.4, None, True, 'dione', 'voyager'),
    ('rhea', '605', '699', 'saturn', 763.8, None, True, 'rhea', 'voyager'),
    ('titan', '606', '699', 'saturn', 2574.7, None, True, 'titan', 'haze'),
    ('iapetus', '608', '699', 'saturn', 734.5, None, True, 'iapetus', 'cassini'),
    ('miranda', '705', '799', 'uranus', 235.8, None, True, 'miranda', 'voyager'),
    ('ariel', '701', '799', 'uranus', 578.9, None, True, 'ariel', 'voyager'),
    ('umbriel', '702', '799', 'uranus', 584.7, None, True, 'umbriel', 'voyager'),
    ('titania', '703', '799', 'uranus', 788.9, None, True, 'titania', 'voyager'),
    ('oberon', '704', '799', 'uranus', 761.4, None, True, 'oberon', 'voyager'),
    ('triton', '801', '899', 'neptune', 1353.4, None, True, 'triton', 'voyager'),
    ('pluto', '999', '10', 'sun', 1188.3, None, False, 'pluto', 'newhorizons'),
    ('ceres', '1;', '10', 'sun', 469.7, [482.1, 482.1, 445.9], False, 'ceres', 'dawn'),
    ('vesta', '4;', '10', 'sun', 262.7, [286.3, 278.6, 223.2], False, 'vesta', 'dawn'),
    ('charon', '901', '999', 'pluto', 606.0, None, True, 'charon', 'newhorizons'),
]
def fetch(cmd, center):
    q = dict(format='json', COMMAND=f"'{cmd}'", OBJ_DATA="'NO'", MAKE_EPHEM="'YES'", EPHEM_TYPE="'ELEMENTS'",
             CENTER=f"'500@{center}'", START_TIME=f"'{EPOCH}'", STOP_TIME=f"'{EPOCH} 00:01'", STEP_SIZE="'1'",
             REF_PLANE="'ECLIPTIC'", REF_SYSTEM="'ICRF'", OUT_UNITS="'KM-S'", CSV_FORMAT="'YES'")
    url = 'https://ssd.jpl.nasa.gov/api/horizons.api?' + urllib.parse.urlencode(q)
    res = json.load(urllib.request.urlopen(url, timeout=60))['result']
    block = res.split('$$SOE')[1].split('$$EOE')[0].strip().splitlines()[0]
    f = [x.strip() for x in block.split(',')]
    # JDTDB, Cal, EC, QR, IN, OM, W, Tp, N, MA, TA, A, AD, PR
    return dict(jd=float(f[0]), e=float(f[2]), i=float(f[4]), node=float(f[5]), peri=float(f[6]),
                n=float(f[8]) * 86400.0, M=float(f[9]), a=float(f[11]))
import datetime as _dt
EPOCH2 = (_dt.date.fromisoformat(EPOCH) + _dt.timedelta(days=182)).isoformat()
def fetch_at(cmd, center, epoch):
    global EPOCH
    saved, EPOCH = EPOCH, epoch
    try: return fetch(cmd, center)
    finally: EPOCH = saved
out = []
for key, hid, center, parent, r, tri, sync, tex, src in BODIES:
    el = fetch(hid, center)
    # Measured mean-longitude rate from two JPL states 182 days apart (captures resonances / precession):
    e2 = fetch_at(hid, center, EPOCH2)
    lam1 = el['node'] + el['peri'] + el['M']; lam2 = e2['node'] + e2['peri'] + e2['M']
    dt = e2['jd'] - el['jd']
    k = round((el['n'] * dt - (lam2 - lam1)) / 360.0)
    el['nl'] = (lam2 - lam1 + 360.0 * k) / dt
    el.update(key=key, parent=parent, r=r, tri=tri, sync=sync, tex=tex, src=src, hid=hid, center=center)
    out.append(el)
    print(f"{key:10s} nl={el['nl']:.6f} n_osc={el['n']:.6f} a={el['a']:.0f} km e={el['e']:.4f} i={el['i']:.2f} n={el['n']:.4f} deg/d M={el['M']:.1f}")
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump({'epoch': EPOCH, 'frame': 'ecliptic J2000, osculating, JPL Horizons', 'bodies': out}, open(OUT, 'w'), indent=0)
