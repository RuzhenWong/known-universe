"""Gaia DR4 sources within R light years (default 120) with a reliable, > 10 sigma parallax.
ESA/Gaia/DPAC, Gaia DR4 (released 2026-12-02). Output: data-raw/gaia.csv, data-raw/gaia_hip.csv
Usage: fetch_gaia.py [radius_ly [hip]] — 'hip' repeats only the Hipparcos part.

DR4 also publishes hundreds of thousands of spurious large parallaxes; ESA flags them, and only rows whose astrometry and
G photometry are not flagged unreliable are kept. The DR3 source_id (DR4 renumbered many sources) and, through it, the
Hipparcos number of the previous DR3 download are attached so that catalog ids stay stable.
Asynchronous TAP jobs are limited to 60 s and 50,000 rows, hence ids first, details by id."""
import csv, io, os, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
TAP = 'https://gea.esac.esa.int/tap-server/tap/async'
HERE = os.path.dirname(os.path.abspath(__file__)); RAW = os.path.join(HERE, '..', 'data-raw')
R = float(sys.argv[1]) if len(sys.argv) > 1 else 120.0
PLX = 1000 / (R / 3.26156)
GOOD = ("g.parallax_over_error > 10 AND g.unreliable_g_photometry = 'false' "
        "AND (g.unreliable_astrometry = 'false' OR g.unreliable_astrometry IS NULL)")

def open_(url, data=None, tries=6):
    for k in range(tries):
        try: return urllib.request.urlopen(url, data, timeout=120)
        except Exception:
            if k == tries - 1: raise
            time.sleep(4 + 4 * k)

def query(adql):
    """Rows, or None when the archive aborted the job at its execution-time limit."""
    r = open_(TAP, urllib.parse.urlencode(dict(REQUEST='doQuery', LANG='ADQL', FORMAT='csv', PHASE='RUN', QUERY=adql)).encode())
    job = r.geturl()
    while True:
        phase = open_(job + '/phase').read().decode().strip()
        if phase in ('COMPLETED', 'ERROR', 'ABORTED'): break
        time.sleep(2)
    if phase == 'ERROR':
        msg = open_(job + '/error').read().decode()
        if 'xecution time' not in msg: raise SystemExit('Gaia archive error: ' + msg[:800])
    if phase != 'COMPLETED': return None
    rows = list(csv.DictReader(io.StringIO(open_(job + '/results/result').read().decode())))
    return None if len(rows) >= 50000 else rows

def must(adql):
    for k in range(5):
        r = query(adql)
        if r is not None: return r
        print('time limit, retry', k + 1, flush=True); time.sleep(20)
    raise SystemExit('the Gaia archive is overloaded, try again later')

def main():
    # one indexed scan for the ids (≈ 40 s), then everything else by primary key, which is fast and can run in parallel
    ids = [r['source_id'] for r in must('SELECT g.source_id FROM gaiadr4.gaia_source AS g WHERE g.parallax > %.4f AND %s' % (PLX, GOOD))]
    print('sources', len(ids), flush=True)
    chunks = [','.join(ids[k:k + 1500]) for k in range(0, len(ids), 1500)]
    with ThreadPoolExecutor(4) as ex:
        det = ex.map(lambda c: must('SELECT source_id, ref_epoch, ra, dec, parallax, parallax_error, pmra, pmdec, phot_g_mean_mag, bp_rp, ruwe, '
                                    'astrometry_origin FROM gaiadr4.gaia_source WHERE source_id IN (%s)' % c), chunks)
        res = list(ex.map(lambda c: must('SELECT source_id, dr3_source_id, angular_distance, probable_match FROM gaiadr4.dr3_neighbourhood '
                                         'WHERE source_id IN (%s)' % c), chunks))
        rows = [r for part in det for r in part]
    if len(rows) != len(ids): raise SystemExit('incomplete: %d of %d' % (len(rows), len(ids)))
    link = {}
    for part in res:
        for n in part:
            if n['probable_match'].lower() != 'true': continue
            old = link.get(n['source_id'])
            if old is None or float(n['angular_distance']) < float(old['angular_distance']): link[n['source_id']] = n
    out = os.path.join(RAW, 'gaia.csv')
    hip = {}
    if os.path.exists(out):
        for r in csv.DictReader(open(out)):
            if r.get('hip'): hip[r.get('dr3_source_id') or r['source_id']] = r['hip']
    for r in rows:
        r['dr3_source_id'] = link.get(r['source_id'], {}).get('dr3_source_id', '')
        r['hip'] = hip.get(r['dr3_source_id'], '')
    if len(rows) < 10000: raise SystemExit('suspiciously few rows: %d' % len(rows))
    tmp = out + '.tmp'
    with open(tmp, 'w', newline='') as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0])); w.writeheader(); w.writerows(rows)
    os.replace(tmp, out)
    print('Gaia DR4 rows', len(rows), 'linked to DR3', sum(1 for r in rows if r['dr3_source_id']), 'with HIP', sum(1 for r in rows if r['hip']))

def hipparcos():
    """Gaia DR4 parallaxes of the Hipparcos stars HYG places within 150 ly, through the DR3 cross-match → data-raw/gaia_hip.csv"""
    hips = [r['hip'] for r in csv.DictReader(open(os.path.join(RAW, 'hyg.csv'))) if r['hip'] and 0 < float(r['dist']) < 46]
    with ThreadPoolExecutor(3) as ex:
        res = list(ex.map(lambda c: must(
            'SELECT h.original_ext_source_id AS hip, n.source_id, n.dr3_source_id, n.angular_distance, g.parallax, g.parallax_error, g.phot_g_mean_mag, g.bp_rp, g.ruwe '
            'FROM gaiadr3.hipparcos2_best_neighbour AS h JOIN gaiadr4.dr3_neighbourhood AS n ON n.dr3_source_id = h.source_id '
            'JOIN gaiadr4.gaia_source AS g ON g.source_id = n.source_id WHERE h.original_ext_source_id IN (%s) AND %s' % (','.join(c), GOOD)),
            [hips[k:k + 400] for k in range(0, len(hips), 400)]))
    best = {}
    for r in (r for part in res for r in part):                   # DR4 may list several neighbours of the DR3 source: keep the nearest
        if r['hip'] not in best or float(r['angular_distance']) < float(best[r['hip']]['angular_distance']): best[r['hip']] = r
    out = os.path.join(RAW, 'gaia_hip.csv')
    with open(out + '.tmp', 'w', newline='') as f:
        w = csv.DictWriter(f, fieldnames=list(next(iter(best.values())))); w.writeheader(); w.writerows(best.values())
    os.replace(out + '.tmp', out)
    print('Hipparcos stars', len(hips), 'with a good Gaia DR4 parallax', len(best))
if __name__ == '__main__':
    if len(sys.argv) > 2 and sys.argv[2] == 'hip': hipparcos()
    else: main(); hipparcos()
