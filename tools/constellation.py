"""IAU constellation of a sky position (Delporte 1930 boundaries, B1875) — Roman (1987), PASP 99, 695; CDS VI/42.
Boundary table: data-raw/constellation_bounds_VI42.dat (RA low/high in hours, Dec low in degrees, B1875)."""
import math, os

_TABLE = None


def _table():
    global _TABLE
    if _TABLE is None:
        p = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data-raw', 'constellation_bounds_VI42.dat')
        _TABLE = [(float(l[0:8]), float(l[8:16]), float(l[16:25]), l[26:29].strip()) for l in open(p) if l.strip()]
    return _TABLE


def precess_j2000_to_b1875(ra_h, dec_d):
    """Rigorous precession (IAU 1976 angles) from J2000.0 to epoch 1875.0."""
    T = (1875.0 - 2000.0) / 100.0
    as2r = math.pi / 180 / 3600
    zeta = (2306.2181 * T + 0.30188 * T * T + 0.017998 * T ** 3) * as2r
    z = (2306.2181 * T + 1.09468 * T * T + 0.018203 * T ** 3) * as2r
    th = (2004.3109 * T - 0.42665 * T * T - 0.041833 * T ** 3) * as2r
    a, d = math.radians(ra_h * 15), math.radians(dec_d)
    A = math.cos(d) * math.sin(a + zeta)
    B = math.cos(th) * math.cos(d) * math.cos(a + zeta) - math.sin(th) * math.sin(d)
    C = math.sin(th) * math.cos(d) * math.cos(a + zeta) + math.cos(th) * math.sin(d)
    ra = (math.atan2(A, B) + z) % (2 * math.pi)
    return math.degrees(ra) / 15, math.degrees(math.asin(max(-1, min(1, C))))


def constellation(ra_h, dec_d):
    """IAU three-letter abbreviation for a J2000 position."""
    ra, dec = precess_j2000_to_b1875(ra_h, dec_d)
    for lo, hi, dlo, con in _table():
        if dec >= dlo and lo <= ra < hi:
            return con
    return 'Oct'
