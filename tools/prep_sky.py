"""Background sky: every star of the catalogue (≤ 120 ly, run prep_catalog.py first) + all farther naked-eye stars (V < 6.5 from
Earth), with 3D positions, so the real sky can be re-projected from any star system. Output: static/data/sky.json
Columns: x, y, z (ly, equatorial J2000), absolute magnitude, B−V. HYG v4.4 (CC BY-SA 4.0) and Gaia DR4 distances."""
import csv, json, os
HERE = os.path.dirname(os.path.abspath(__file__))
RES = os.path.join(HERE, '..', 'server', 'src', 'main', 'resources')
rows, ids = [], set()
for s in json.load(open(os.path.join(RES, 'data', 'stars.json')))['stars']:
    ids.add(s['i'])
    if s.get('M') is None: continue
    # B−V ≈ 0.2 + 0.55·(BP−RP) for dwarfs without a measured B−V
    bv = s['ci'] if s.get('ci') is not None else min(2.0, 0.2 + 0.55 * s['bprp']) if s.get('bprp') is not None else 0.6 if s['src'] == 'HYG' else 1.8
    rows.append([s['x'], s['y'], s['z'], round(s['M'], 2), round(bv, 2)])
near = len(rows)
for r in csv.DictReader(open(os.path.join(HERE, '..', 'data-raw', 'hyg.csv'))):
    try: d = float(r['dist']); mag = float(r['mag']); M = float(r['absmag'])
    except ValueError: continue
    if d >= 100000 or mag >= 6.5 or int(r['id']) in ids: continue
    rows.append([round(float(r[k]) * 3.26156, 3) for k in 'xyz'] + [round(M, 2), round(float(r['ci']) if r['ci'] else 0.6, 2)])
out = os.path.join(RES, 'static', 'data', 'sky.json')
json.dump(rows, open(out, 'w'), separators=(',', ':'))
print(near, 'catalogue +', len(rows) - near, 'farther naked-eye stars', os.path.getsize(out) // 1024, 'KB')
