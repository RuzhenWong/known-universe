"""Real asteroids / Trojans / Centaurs / Kuiper-belt objects (absolute magnitude H < 12) from the
JPL Small-Body Database query API. Output: static/data/smallbodies.json (propagated on the GPU).
Ceres, Vesta and Pluto are excluded (rendered as individual bodies with precise Horizons elements)."""
import datetime, json, os, re, urllib.parse, urllib.request
HERE = os.path.dirname(os.path.abspath(__file__))
q = urllib.parse.urlencode({'fields': 'full_name,a,e,i,om,w,ma,epoch,H,diameter,class', 'sb-kind': 'a',
                            'sb-cdata': json.dumps({'AND': ['H|LT|12']})})
d = json.load(urllib.request.urlopen('https://ssd-api.jpl.nasa.gov/sbdb_query.api?' + q, timeout=180))
CLS = {'TJN': 1, 'CEN': 2, 'TNO': 3}
rows, names, epochs = [], [], set()
for r in d['data']:
    full = r[0].strip()
    num = full.split(' ')[0]
    if num in ('1', '4', '134340'): continue
    try: vals = [float(r[k]) for k in range(1, 7)]; H = float(r[8])
    except (TypeError, ValueError): continue
    if vals[1] >= 1: continue                                  # hyperbolic / parabolic
    epochs.add(r[7])
    cls = CLS.get(r[10], 0)
    rows.append([round(v, 5) for v in vals] + [round(float(r[7]) - 2451545.0, 1), round(H, 2), cls])
    m = re.match(r'^\d+\s+([^(]+?)\s*(\(|$)', full)
    if (H < 4.6 or (num.isdigit() and int(num) <= 10)) and m: names.append([len(rows) - 1, m.group(1).strip(), r[9] and float(r[9]) or None])
out = os.path.join(HERE, '..', 'server', 'src', 'main', 'resources', 'static', 'data', 'smallbodies.json')
json.dump({'source': 'JPL SBDB, H<12', 'retrieved': datetime.date.today().isoformat(), 'cols': 'a_AU,e,i,node,peri,M,epoch(JD-2451545),H,class', 'rows': rows, 'names': names},
          open(out, 'w'), separators=(',', ':'))
print(len(rows), 'bodies', os.path.getsize(out) // 1024, 'KB; named:', [n[1] for n in names], 'epochs', len(epochs))
