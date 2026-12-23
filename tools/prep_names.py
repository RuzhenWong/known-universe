#!/usr/bin/env python3
"""
Build static/data/names/<body>.json from the USGS Gazetteer of Planetary Nomenclature (IAU-approved names).

Download the per-body "center points" shapefiles first (public domain, USGS Astrogeology):
  https://planetarynames.wr.usgs.gov/GIS_Downloads
  e.g. https://asc-planetarynames-data.s3.us-west-2.amazonaws.com/MOON_nomenclature_center_pts.zip

Usage: python3 tools/prep_names.py <dir with BODY.zip files> <out dir>

Each output row: [name, lat, lonEast(-180..180), diameter_km, type, origin]
"""
import io, json, os, struct, sys, zipfile

BODIES = {  # game key -> USGS target, max features kept (largest first)
    'moon': ('MOON', 700), 'mercury': ('MERCURY', 400), 'venus': ('VENUS', 400), 'mars': ('MARS', 700),
    'phobos': ('PHOBOS', 60), 'deimos': ('DEIMOS', 20),
    'io': ('IO', 250), 'europa': ('EUROPA', 200), 'ganymede': ('GANYMEDE', 250), 'callisto': ('CALLISTO', 250),
    'mimas': ('MIMAS', 60), 'enceladus': ('ENCELADUS', 120), 'tethys': ('TETHYS', 80), 'dione': ('DIONE', 120),
    'rhea': ('RHEA', 150), 'titan': ('TITAN', 200), 'iapetus': ('IAPETUS', 120),
    'miranda': ('MIRANDA', 40), 'ariel': ('ARIEL', 40), 'umbriel': ('UMBRIEL', 30), 'titania': ('TITANIA', 40), 'oberon': ('OBERON', 30),
    'triton': ('TRITON', 120), 'pluto': ('PLUTO', 120), 'charon': ('CHARON', 60), 'ceres': ('CERES', 200), 'vesta': ('VESTA', 150),
}


FAMOUS = {'mars': ('Jezero', 'Gusev', 'Endeavour', 'Victoria'), 'moon': ('Shackleton', 'Von Kármán')}


def read_dbf(buf):
    n, hl, rl = struct.unpack('<xxxxIHH', buf[:12])
    fields, o = [], 32
    while buf[o] != 0x0D:
        fields.append((buf[o:o + 11].split(b'\0')[0].decode(), buf[o + 16]))
        o += 32
    for r in range(n):
        p = hl + r * rl
        if buf[p:p + 1] == b'*':
            continue
        p += 1
        row = {}
        for name, ln in fields:
            row[name] = buf[p:p + ln].decode('utf-8', 'replace').strip()
            p += ln
        yield row


def num(s):
    try:
        return float(s)
    except ValueError:
        return None


def east_lon(row):
    """center_lon may be in an east- or west-positive system; min/max_lon are always east-positive."""
    c = num(row['center_lon'])
    lo, hi = num(row.get('min_lon', '')), num(row.get('max_lon', ''))
    if c is None:
        return None
    if lo is not None and hi is not None:
        if hi < lo:
            hi += 360
        mid = ((lo + hi) / 2) % 360
        d = lambda a, b: abs((a - b + 180) % 360 - 180)
        if d(360 - c, mid) + 1 < d(c, mid):
            c = 360 - c
    return ((c + 180) % 360) - 180


def main(src, out):
    os.makedirs(out, exist_ok=True)
    for key, (target, limit) in BODIES.items():
        path = next((os.path.join(src, f) for f in (target + '.zip', target + '_nomenclature_center_pts.zip') if os.path.exists(os.path.join(src, f))), None)
        if not path:
            print('missing', target)
            continue
        z = zipfile.ZipFile(path)
        dbf = next(n for n in z.namelist() if n.endswith('.dbf'))
        rows = []
        for r in read_dbf(z.read(dbf)):
            if 'Adopted' not in r['approval']:
                continue
            ty = r['type'].split(',')[0].strip()
            if ty in ('Satellite Feature',):
                continue
            lat, lon = num(r['center_lat']), east_lon(r)
            if lat is None or lon is None:
                continue
            diam = num(r['diameter']) or 0
            # landing sites (Mars "Landing site name", the Apollo "Statio" names) and famous rover craters are always kept
            landing = ty.startswith('Landing site') or ty == 'Statio' or (r['name'] or r['clean_name']) in FAMOUS.get(key, ())
            origin = r['origin'].replace('\n', ' ').strip()
            if len(origin) > 140:
                origin = origin[:137].rstrip() + '…'
            rows.append((landing, diam, [r['name'] or r['clean_name'], round(lat, 2), round(lon, 2), round(diam, 1), ty, origin]))
        rows.sort(key=lambda x: (not x[0], -x[1]))  # landing sites always kept, then largest first
        feats = [x[2] for x in rows[:limit]]
        with open(os.path.join(out, key + '.json'), 'w', encoding='utf-8') as f:
            json.dump({'src': 'USGS Gazetteer of Planetary Nomenclature (IAU WGPSN)', 'f': feats}, f, ensure_ascii=False, separators=(',', ':'))
        print(key, len(feats))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
