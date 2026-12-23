package com.knownuniverse.astro;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/** IAU constellation of a J2000 position (Delporte 1930 boundaries, B1875): Roman (1987), PASP 99, 695; CDS VI/42. */
final class Constellation {
    private Constellation() {}
    private static final List<Object[]> TABLE = new ArrayList<>();
    static {
        try (BufferedReader r = new BufferedReader(new InputStreamReader(Constellation.class.getResourceAsStream("/data/constellation_bounds_VI42.dat"), StandardCharsets.US_ASCII))) {
            for (String l; (l = r.readLine()) != null; ) if (!l.trim().isEmpty())
                TABLE.add(new Object[]{Double.parseDouble(l.substring(0, 8).trim()), Double.parseDouble(l.substring(8, 16).trim()), Double.parseDouble(l.substring(16, 25).trim()), l.substring(26, 29).trim()});
        } catch (IOException e) { throw new UncheckedIOException(e); }
    }
    static String of(double raDeg, double decDeg) {
        double t = -1.25, as = Math.PI / 180 / 3600;     // rigorous precession, IAU 1976 angles, J2000 → B1875
        double zeta = (2306.2181 * t + 0.30188 * t * t + 0.017998 * t * t * t) * as, z = (2306.2181 * t + 1.09468 * t * t + 0.018203 * t * t * t) * as;
        double th = (2004.3109 * t - 0.42665 * t * t - 0.041833 * t * t * t) * as, a = Math.toRadians(raDeg), d = Math.toRadians(decDeg);
        double x = Math.cos(d) * Math.sin(a + zeta), y = Math.cos(th) * Math.cos(d) * Math.cos(a + zeta) - Math.sin(th) * Math.sin(d);
        double s = Math.sin(th) * Math.cos(d) * Math.cos(a + zeta) + Math.cos(th) * Math.sin(d);
        double ra = Math.toDegrees(((Math.atan2(x, y) + z) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI)) / 15, dec = Math.toDegrees(Math.asin(Math.max(-1, Math.min(1, s))));
        for (Object[] c : TABLE) if (dec >= (Double) c[2] && ra >= (Double) c[0] && ra < (Double) c[1]) return (String) c[3];
        return "Oct";
    }
}
