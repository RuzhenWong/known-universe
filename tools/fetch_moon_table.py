#!/usr/bin/env python3
"""
Geocentric Moon and Sun state vectors from JPL Horizons (DE441), ecliptic J2000 (ICRF), every 12 h.
The client interpolates them (cubic Hermite, error < 1 km) so eclipse paths and the Earth-observatory sky match reality;
outside the table it falls back to the truncated ELP series.

Run on a machine that can reach ssd.jpl.nasa.gov (the game server cannot):
  python3 tools/fetch_moon_table.py [start=2024-01-01] [stop=2033-01-01]
Output: server/src/main/resources/static/data/moonsun.json
  {t0: JD(TDB) of first row, step: days, moon: [x,y,z,vx,vy,vz, ...] km & km/day, sun: [...]}
"""
import json, os, sys, urllib.parse, urllib.request

START = sys.argv[1] if len(sys.argv) > 1 else '2024-01-01'
STOP = sys.argv[2] if len(sys.argv) > 2 else '2033-01-01'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'server', 'src', 'main', 'resources', 'static', 'data', 'moonsun.json')


def vectors(target):
    q = dict(format='json', COMMAND=f"'{target}'", OBJ_DATA="'NO'", MAKE_EPHEM="'YES'", EPHEM_TYPE="'VECTORS'", VEC_TABLE="'2'",
             CENTER="'500@399'", START_TIME=f"'{START}'", STOP_TIME=f"'{STOP}'", STEP_SIZE="'12 h'",
             REF_PLANE="'ECLIPTIC'", REF_SYSTEM="'ICRF'", OUT_UNITS="'KM-D'", CSV_FORMAT="'YES'", VEC_LABELS="'NO'")
    url = 'https://ssd.jpl.nasa.gov/api/horizons.api?' + urllib.parse.urlencode(q)
    res = json.load(urllib.request.urlopen(url, timeout=300))['result']
    rows = res.split('$$SOE')[1].split('$$EOE')[0].strip().splitlines()
    jd, flat = [], []
    for line in rows:
        f = [x.strip() for x in line.split(',')]
        jd.append(float(f[0]))
        flat += [round(float(f[2]), 2), round(float(f[3]), 2), round(float(f[4]), 2), round(float(f[5]), 3), round(float(f[6]), 3), round(float(f[7]), 3)]
    return jd, flat


jm, moon = vectors('301')
js, sun = vectors('10')
assert jm == js and abs(jm[1] - jm[0] - 0.5) < 1e-9
with open(OUT, 'w') as f:
    json.dump({'src': 'JPL Horizons (DE441), geocentric, ecliptic J2000', 't0': jm[0], 'step': 0.5, 'moon': moon, 'sun': sun}, f, separators=(',', ':'))
print('rows', len(jm), 'from', jm[0], 'to', jm[-1], os.path.getsize(OUT), 'bytes')
