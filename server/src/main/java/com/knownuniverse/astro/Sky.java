package com.knownuniverse.astro;

import java.util.ArrayList;
import java.util.List;

/**
 * Solar-System astronomy used to generate the real-sky event calendar. Same models as the client (astro.js):
 * JPL "Approximate Positions of the Planets" (valid 1800–2050), the Moon from the truncated ELP-2000/82 series
 * (Meeus ch. 47), Danjon's shadow cone for eclipses. Validated against NASA's eclipse canon 2026–2028 (≤ 3 min).
 */
public final class Sky {
    private Sky() {}

    static final double RAD = Math.PI / 180, AU = 149597870.7, R_EARTH = 6371.0, R_SUN = 695700, R_MOON = 1737.4, MOON_EARTH = 0.0123000371;

    static final double[][][] EL = {
        // a, e, I, L, varpi, Omega ; rates per century   (mercury..neptune; index 2 = Earth–Moon barycentre)
        {{0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593}, {0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081}},
        {{0.72333566, 0.00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255}, {0.00000390, -0.00004107, -0.00078890, 58517.81538729, 0.00268329, -0.27769418}},
        {{1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0.0}, {0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0.0}},
        {{1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891}, {0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343}},
        {{5.20288700, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909}, {-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106}},
        {{9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448}, {-0.00125060, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794}},
        {{19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.95427630, 74.01692503}, {-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589}},
        {{30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574}, {0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664}},
    };
    public static final String[] PLANETS = {"mercury", "venus", "earth", "mars", "jupiter", "saturn", "uranus", "neptune"};

    static double centuries(long ms) { return (ms / 86400000.0 + 2440587.5 - 2451545.0) / 36525; }

    /** Heliocentric ecliptic J2000 position in AU. */
    public static double[] helio(int planet, long ms) {
        double T = centuries(ms);
        double[] e = new double[6];
        for (int k = 0; k < 6; k++) e[k] = EL[planet][0][k] + EL[planet][1][k] * T;
        double a = e[0], ec = e[1], I = e[2] * RAD, L = e[3], w = e[4], O = e[5];
        double omega = (w - O) * RAD;
        double M = ((L - w) % 360 + 540) % 360 - 180;
        M *= RAD;
        double E = M + ec * Math.sin(M);
        for (int k = 0; k < 8; k++) E -= (E - ec * Math.sin(E) - M) / (1 - ec * Math.cos(E));
        double xp = a * (Math.cos(E) - ec), yp = a * Math.sqrt(1 - ec * ec) * Math.sin(E);
        double co = Math.cos(omega), so = Math.sin(omega), cO = Math.cos(O * RAD), sO = Math.sin(O * RAD), cI = Math.cos(I), sI = Math.sin(I);
        return new double[]{(co * cO - so * sO * cI) * xp + (-so * cO - co * sO * cI) * yp,
                (co * sO + so * cO * cI) * xp + (-so * sO + co * cO * cI) * yp, (so * sI) * xp + (co * sI) * yp};
    }

    /** Geocentric Moon, ecliptic J2000 km (truncated ELP, ~0.05°). */
    public static double[] moon(long ms) {
        double T = centuries(ms);
        double D = (297.8501921 + 445267.1114034 * T) * RAD, M = (357.5291092 + 35999.0502909 * T) * RAD;
        double Mp = (134.9633964 + 477198.8675055 * T) * RAD, F = (93.2720950 + 483202.0175233 * T) * RAD;
        double Lp = 218.3164477 + 481267.88123421 * T;
        double l = 6.288774 * Math.sin(Mp) + 1.274027 * Math.sin(2 * D - Mp) + 0.658314 * Math.sin(2 * D) + 0.213618 * Math.sin(2 * Mp) - 0.185116 * Math.sin(M)
                - 0.114332 * Math.sin(2 * F) + 0.058793 * Math.sin(2 * D - 2 * Mp) + 0.057066 * Math.sin(2 * D - M - Mp) + 0.053322 * Math.sin(2 * D + Mp)
                + 0.045758 * Math.sin(2 * D - M) - 0.040923 * Math.sin(M - Mp) - 0.034720 * Math.sin(D) - 0.030383 * Math.sin(M + Mp) + 0.015327 * Math.sin(2 * D - 2 * F)
                - 0.012528 * Math.sin(Mp + 2 * F) + 0.010980 * Math.sin(Mp - 2 * F) + 0.010675 * Math.sin(4 * D - Mp) + 0.010034 * Math.sin(3 * Mp);
        double b = 5.128122 * Math.sin(F) + 0.280602 * Math.sin(Mp + F) + 0.277693 * Math.sin(Mp - F) + 0.173237 * Math.sin(2 * D - F)
                + 0.055413 * Math.sin(2 * D - Mp + F) + 0.046271 * Math.sin(2 * D - Mp - F) + 0.032573 * Math.sin(2 * D + F) + 0.017198 * Math.sin(2 * Mp + F);
        double r = 385000.56 - 20905.355 * Math.cos(Mp) - 3699.111 * Math.cos(2 * D - Mp) - 2955.968 * Math.cos(2 * D) - 569.925 * Math.cos(2 * Mp)
                + 48.888 * Math.cos(M) - 3.149 * Math.cos(2 * F) + 246.158 * Math.cos(2 * D - 2 * Mp) - 152.138 * Math.cos(2 * D - M - Mp) - 170.733 * Math.cos(2 * D + Mp);
        double lam = (Lp + l - 1.396971 * T) * RAD, bet = b * RAD;
        return new double[]{r * Math.cos(bet) * Math.cos(lam), r * Math.cos(bet) * Math.sin(lam), r * Math.sin(bet)};
    }

    /** Geocentric Sun vector, km. */
    public static double[] sun(long ms) {
        double[] b = helio(2, ms), m = moon(ms);
        double f = MOON_EARTH / (1 + MOON_EARTH);
        return new double[]{-(b[0] * AU - m[0] * f), -(b[1] * AU - m[1] * f), -(b[2] * AU - m[2] * f)};
    }

    static double ang(double[] a, double[] b) {
        double d = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (len(a) * len(b));
        return Math.acos(Math.max(-1, Math.min(1, d)));
    }
    static double len(double[] a) { return Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]); }

    public static class Event {
        public String kind, sub;
        public long at;
        public double value;
        Event(String kind, String sub, long at, double value) { this.kind = kind; this.sub = sub; this.at = at; this.value = value; }
    }

    interface Fn { double f(long t); }
    static long refineMin(Fn fn, long a, long b) {
        double g = 0.381966;
        double x1 = a + g * (b - a), x2 = b - g * (b - a), f1 = fn.f((long) x1), f2 = fn.f((long) x2);
        double lo = a, hi = b;
        for (int k = 0; k < 40; k++) {
            if (f1 < f2) { hi = x2; x2 = x1; f2 = f1; x1 = lo + g * (hi - lo); f1 = fn.f((long) x1); }
            else { lo = x1; x1 = x2; f1 = f2; x2 = hi - g * (hi - lo); f2 = fn.f((long) x2); }
        }
        return Math.round((lo + hi) / 2 / 60000) * 60000;
    }

    /** Solar & lunar eclipses with type (total / annular / partial / penumbral). */
    public static List<Event> eclipses(long from, long to) {
        List<Event> out = new ArrayList<>();
        long H = 3_600_000L;
        for (String which : new String[]{"lunar", "solar"}) {
            boolean lunar = which.equals("lunar");
            Fn sep = t -> { double[] s = sun(t), m = moon(t); return lunar ? ang(m, new double[]{-s[0], -s[1], -s[2]}) : ang(m, s); };
            double prev = sep.f(from - H), cur = sep.f(from);
            for (long t = from; t < to; t += H) {
                double next = sep.f(t + H);
                if (cur < prev && cur <= next && cur < 0.03) {
                    long at = refineMin(sep, t - H, t + H);
                    double[] s = sun(at), m = moon(at);
                    double dS = len(s), dM = len(m);
                    double piM = Math.asin(R_EARTH / dM), piS = Math.asin(R_EARTH / dS), sS = Math.asin(R_SUN / dS), sM = Math.asin(R_MOON / dM);
                    String kind = null;
                    double mag;
                    if (lunar) {
                        double x = sep.f(at), um = 1.02 * (piM + piS - sS), pen = 1.02 * (piM + piS + sS);
                        if (x < um - sM) kind = "total"; else if (x < um + sM) kind = "partial"; else if (x < pen + sM) kind = "penumbral";
                        mag = (um + sM - x) / (2 * sM);
                    } else {
                        double x = sep.f(at);
                        if (x < piM - piS + sS + sM) kind = x < piM - piS ? (sM > sS ? "total" : "annular") : "partial";
                        mag = sM / sS;
                    }
                    if (kind != null) out.add(new Event(lunar ? "eclipse_lunar" : "eclipse_solar", kind, at, Math.round(mag * 1000) / 1000.0));
                }
                prev = cur; cur = next;
            }
        }
        return out;
    }

    /** Oppositions of the superior planets (geocentric elongation 180°). */
    public static List<Event> oppositions(long from, long to) {
        List<Event> out = new ArrayList<>();
        long D = 86_400_000L;
        for (int p = 3; p <= 7; p++) {
            final int pl = p;
            Fn elong = t -> {
                double[] e = helio(2, t), x = helio(pl, t);
                double[] g = {x[0] - e[0], x[1] - e[1], x[2] - e[2]};
                return ang(g, new double[]{-e[0], -e[1], -e[2]}); // angle from the Sun as seen from Earth
            };
            Fn neg = t -> -elong.f(t);
            double prev = neg.f(from - D), cur = neg.f(from);
            for (long t = from; t < to; t += D) {
                double next = neg.f(t + D);
                if (cur < prev && cur <= next && -cur > 170 * RAD) {
                    long at = refineMin(neg, t - D, t + D);
                    double[] e = helio(2, at), x = helio(pl, at);
                    double dist = Math.sqrt(Math.pow(x[0] - e[0], 2) + Math.pow(x[1] - e[1], 2) + Math.pow(x[2] - e[2], 2));
                    out.add(new Event("opposition", PLANETS[pl], at, Math.round(dist * 1000) / 1000.0));
                }
                prev = cur; cur = next;
            }
        }
        return out;
    }

    /** IMO major showers: peak defined by solar longitude (J2000). value = typical ZHR. */
    static final Object[][] SHOWERS = {
        {"QUA", 283.15, 80}, {"LYR", 32.32, 18}, {"ETA", 45.5, 50}, {"PER", 140.0, 100},
        {"ORI", 208.0, 20}, {"LEO", 235.27, 15}, {"GEM", 262.2, 150},
    };

    static double solarLongitude(long ms) {
        double[] s = sun(ms);
        return ((Math.atan2(s[1], s[0]) / RAD) % 360 + 360) % 360;
    }

    public static List<Event> meteorShowers(long from, long to) {
        List<Event> out = new ArrayList<>();
        long H = 3_600_000L;
        for (Object[] sh : SHOWERS) {
            double target = (Double) sh[1];
            double prev = solarLongitude(from);
            for (long t = from + 6 * H; t < to; t += 6 * H) {
                double cur = solarLongitude(t);
                double a = ((prev - target) + 540) % 360 - 180, b = ((cur - target) + 540) % 360 - 180;
                if (a < 0 && b >= 0) {
                    long lo = t - 6 * H, hi = t;
                    for (int k = 0; k < 30; k++) {
                        long mid = (lo + hi) / 2;
                        double m = ((solarLongitude(mid) - target) + 540) % 360 - 180;
                        if (m < 0) lo = mid; else hi = mid;
                    }
                    out.add(new Event("meteor", (String) sh[0], Math.round(hi / 60000.0) * 60000, ((Integer) sh[2])));
                }
                prev = cur;
            }
        }
        return out;
    }
}
