#!/usr/bin/env python3
"""
Famous deep-sky objects beyond Known Space: observable, never reachable.

Writes static/data/deepsky.json and (with --images) fetches one survey cut-out per object into
static/tex/dso/<id>.jpg via the CDS hips2fits service (north up, east left, true field of view):
  * Pan-STARRS1 DR1 colour (STScI/MAST: royalty-free licence, acknowledgment requested) for dec > -29.5°
  * SkyMapper colour i/r/g (ANU, CC BY 4.0) further south — a false-colour band mapping, labelled in game
  * Gaia DR3 flux map (ESA/Gaia/DPAC, CC BY-SA 3.0 IGO) for the Magellanic Clouds, Coalsack and the brightest clusters.

Positions: J2000 (SIMBAD). Distances: the cited modern measurement; `de` is the rough 1-sigma uncertainty (ly).
Usage: python3 tools/prep_deepsky.py [--images]
"""
import json, os, sys, time, urllib.parse, urllib.request

ROOT = os.path.join(os.path.dirname(__file__), '..', 'server', 'src', 'main', 'resources', 'static')

# id, type, ra°, dec°, dist ly, ±ly, major′, minor′, PA°, V mag, distance source, image field (′, None = 1.6×major)
# types: snr supernova remnant · emission/reflection nebula (neb) · dark nebula (dark) · planetary nebula (pn)
#        open cluster (oc) · globular cluster (gc) · galaxy (gal) · galactic centre (gc0) · black hole (bh) · star
O = [
    ('m1', 'snr', 83.6331, 22.0145, 6500, 1600, 7, 5, 135, 8.4, 'Kaplan et al. 2008 (proper motion & expansion)', 10),
    ('horsehead', 'dark', 85.2458, -2.4583, 1375, 50, 8, 6, 0, None, 'Orion B cloud, Gaia DR2 (Zucker 2019)', 40),
    ('m42', 'neb', 83.8221, -5.3911, 1344, 20, 65, 60, 0, 4.0, 'VLBA parallax (Menten et al. 2007)', None),
    ('m78', 'neb', 86.6910, 0.0790, 1350, 50, 8, 6, 0, 8.3, 'Orion B cloud', 16),
    ('m45', 'oc', 56.7500, 24.1167, 444, 3, 110, 110, 0, 1.6, 'Gaia DR2 (Lodieu et al. 2019, 135.6 pc)', 150),
    ('hyades', 'oc', 66.7250, 15.8700, 153, 1, 330, 330, 0, 0.5, 'Gaia DR2 (47.0 pc)', 420),
    ('m44', 'oc', 130.1000, 19.6700, 577, 5, 95, 95, 0, 3.7, 'Gaia DR2 (186 pc)', 130),
    ('chi_per', 'oc', 35.0000, 57.1400, 7500, 400, 60, 30, 90, 3.7, 'Gaia DR2 (Zhong 2019, ~2.3 kpc)', 90),
    ('m57', 'pn', 283.3963, 33.0292, 2570, 100, 1.4, 1.0, 60, 8.8, 'Gaia EDR3 parallax of the central star', 3),
    ('m27', 'pn', 299.9016, 22.7210, 1360, 50, 8, 5.6, 0, 7.5, 'Gaia EDR3 parallax of the central star', 13),
    ('helix', 'pn', 337.4108, -20.8372, 650, 10, 25, 25, 0, 7.6, 'Gaia EDR3 parallax of the central star', 34),
    ('cats_eye', 'pn', 269.6392, 66.6331, 3300, 300, 0.4, 0.4, 0, 8.1, 'expansion parallax (Reed et al. 1999)', 2),
    ('m16', 'neb', 274.7000, -13.8070, 5700, 400, 35, 28, 0, 6.0, 'cluster NGC 6611 distance', None),
    ('m8', 'neb', 270.9042, -24.3867, 4100, 300, 90, 40, 0, 6.0, 'NGC 6530 cluster, Gaia DR2', None),
    ('m20', 'neb', 270.6750, -23.0300, 4100, 400, 28, 28, 0, 6.3, 'Gaia DR2 (Kuhn 2019)', None),
    ('rosette', 'neb', 97.9800, 4.9500, 5200, 300, 80, 80, 0, 4.8, 'NGC 2244 cluster, Gaia DR2', 110),
    ('ngc7000', 'neb', 314.7500, 44.3300, 2590, 100, 120, 100, 0, 4.0, 'Gaia DR2 (Kuhn 2020, 795 pc)', 160),
    ('veil', 'snr', 312.7500, 30.6700, 2400, 100, 180, 180, 0, 7.0, 'Gaia DR2 (Fesen et al. 2021, 725 pc)', 220),
    ('cas_a', 'snr', 350.8500, 58.8150, 11000, 600, 5, 5, 0, None, 'Reed et al. 1995 (3.4 kpc)', 9),
    ('carina', 'neb', 161.2650, -59.8670, 7500, 400, 120, 120, 0, 1.0, 'Eta Car / Trumpler 16, Gaia EDR3 (2.3 kpc)', 150),
    ('coalsack', 'dark', 192.5000, -62.5000, 600, 50, 420, 300, 0, None, 'Gaia DR2 extinction (Seidensticker & Schmidt-Kaler)', 480),
    ('m13', 'gc', 250.4233, 36.4613, 22200, 500, 20, 20, 0, 5.8, 'Baumgardt & Vasiliev 2021 (6.8 kpc)', 24),
    ('omega_cen', 'gc', 201.6970, -47.4795, 17100, 300, 36, 36, 0, 3.9, 'Baumgardt & Vasiliev 2021 (5.43 kpc)', 50),
    ('47tuc', 'gc', 6.0240, -72.0810, 14700, 200, 50, 50, 0, 4.1, 'Baumgardt & Vasiliev 2021 (4.52 kpc)', 60),
    ('sgr_a', 'gc0', 266.4168, -29.0078, 26670, 100, 60, 60, 0, None, 'GRAVITY Collaboration 2019 (8.178 kpc)', 120),
    ('cyg_x1', 'bh', 299.5903, 35.2016, 7200, 400, 0.5, 0.5, 0, 8.9, 'VLBA parallax (Miller-Jones et al. 2021, 2.22 kpc)', 6),
    ('lmc', 'gal', 80.8942, -69.7561, 162000, 2000, 645, 550, 170, 0.9, 'eclipsing binaries (Pietrzyński et al. 2019, 49.6 kpc)', 780),
    ('tarantula', 'neb', 84.6760, -69.1010, 162000, 2000, 40, 25, 0, 8.0, 'in the LMC (49.6 kpc)', 60),
    ('smc', 'gal', 13.1867, -72.8286, 203000, 5000, 320, 205, 45, 2.7, 'eclipsing binaries (Graczyk et al. 2020, 62.4 kpc)', 400),
    ('m31', 'gal', 10.6847, 41.2688, 2540000, 60000, 190, 60, 35, 3.4, 'Cepheids & TRGB (765 kpc)', 220),
    ('m33', 'gal', 23.4621, 30.6599, 2730000, 100000, 70, 40, 23, 5.7, 'Cepheids (Breuval et al. 2023, 840 kpc)', 80),
    ('m81', 'gal', 148.8882, 69.0653, 11800000, 400000, 27, 14, 157, 6.9, 'Cepheids (3.6 Mpc)', 40),
    ('m101', 'gal', 210.8023, 54.3489, 21000000, 1000000, 29, 27, 0, 7.9, 'Cepheids (6.4 Mpc)', 36),
    ('m51', 'gal', 202.4696, 47.1952, 27000000, 2000000, 11, 7, 163, 8.4, 'TRGB (McQuinn 2016, 8.6 Mpc)', 16),
    ('cen_a', 'gal', 201.3651, -43.0191, 12000000, 1000000, 26, 20, 35, 6.8, 'TRGB (3.7 Mpc)', 32),
    ('m104', 'gal', 189.9976, -11.6231, 31000000, 2000000, 9, 4, 90, 8.0, 'TRGB (9.6 Mpc)', 13),
    ('m87', 'gal', 187.7059, 12.3911, 53500000, 2000000, 7, 6, 0, 8.6, 'Event Horizon Telescope 2019 (16.8 Mpc)', 12),
    # stars beyond Known Space that everyone knows (positions from HYG/SIMBAD, Hipparcos or interferometric distances)
    ('betelgeuse', 'star', 88.7929, 7.4071, 548, 90, 0, 0, 0, 0.5, 'Joyce et al. 2020 (168 pc)', None),
    ('rigel', 'star', 78.6345, -8.2016, 860, 80, 0, 0, 0, 0.13, 'Hipparcos (van Leeuwen 2007)', None),
    ('deneb', 'star', 310.3580, 45.2803, 2600, 700, 0, 0, 0, 1.25, 'Schiller & Przybilla 2008 (~800 pc)', None),
    ('antares', 'star', 247.3519, -26.4320, 550, 70, 0, 0, 0, 1.06, 'Hipparcos (van Leeuwen 2007)', None),
    ('polaris', 'star', 37.9546, 89.2641, 433, 6, 0, 0, 0, 1.98, 'Hipparcos (van Leeuwen 2007)', None),
    ('canopus', 'star', 95.9880, -52.6957, 310, 20, 0, 0, 0, -0.74, 'Hipparcos (van Leeuwen 2007)', None),
    ('eta_car', 'star', 161.2648, -59.6844, 7500, 400, 0, 0, 0, 4.3, 'Trumpler 16, Gaia EDR3', None),
]

HIPS_N = 'CDS/P/PanSTARRS/DR1/color-z-zg-g'
HIPS_S = 'CDS/P/Skymapper-color-IRG'
HIPS_GAIA = 'CDS/P/DM/flux-color-Rp-G-Bp/I/355/gaiadr3'   # Gaia DR3 flux map (ESA/Gaia/DPAC, CC BY-SA 3.0 IGO)
# where the default survey has saturation blocks or mosaic seams, use another real survey
# None = no image: bright open clusters are drawn from the real star catalog instead
OVERRIDE = {'m42': 'skymapper', 'm45': None, 'hyades': None, 'lmc': 'gaia', 'smc': 'gaia', 'coalsack': 'gaia'}
HIPS = {'ps1': HIPS_N, 'skymapper': HIPS_S, 'gaia': HIPS_GAIA}
survey = lambda oid, dec: OVERRIDE[oid] if oid in OVERRIDE else ('ps1' if dec > -29.5 else 'skymapper')


def fetch(o, out):
    oid, typ, ra, dec, *_ = o
    field = o[11] or max(o[6], 1) * 1.6
    if typ == 'star':
        return None
    hips = HIPS[survey(oid, dec)]
    q = urllib.parse.urlencode({'hips': hips, 'width': 512, 'height': 512, 'fov': field / 60, 'projection': 'TAN',
                                'ra': ra, 'dec': dec, 'format': 'jpg'})
    path = os.path.join(out, oid + '.jpg')
    if not os.path.exists(path):
        for attempt in range(3):
            try:
                with urllib.request.urlopen('https://alasky.cds.unistra.fr/hips-image-services/hips2fits?' + q, timeout=180) as r:
                    data = r.read()
                if len(data) > 2000:
                    open(path, 'wb').write(data)
                    break
            except Exception as e:  # noqa: BLE001
                print('retry', oid, e)
                time.sleep(3)
        print(oid, os.path.getsize(path) if os.path.exists(path) else 'FAILED')
    return survey(oid, dec)


def main():
    images = '--images' in sys.argv
    out = os.path.join(ROOT, 'tex', 'dso')
    os.makedirs(out, exist_ok=True)
    rows = []
    for o in O:
        oid, typ, ra, dec, d, de, a, b, pa, mag, src, field = o
        img = None
        if typ != 'star' and survey(oid, dec):
            img = survey(oid, dec)
            if images:
                fetch(o, out)
        rows.append({'id': oid, 't': typ, 'ra': ra, 'dec': dec, 'd': d, 'de': de, 'a': a, 'b': b, 'pa': pa, 'm': mag,
                     'src': src, 'img': img, 'fov': field or (max(a, 1) * 1.6 if typ != 'star' else None)})
    with open(os.path.join(ROOT, 'data', 'deepsky.json'), 'w', encoding='utf-8') as f:
        json.dump(rows, f, ensure_ascii=False, separators=(',', ':'))
    print('objects', len(rows))


if __name__ == '__main__':
    main()
