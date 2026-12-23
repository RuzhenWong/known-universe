package com.knownuniverse.astro;

import com.fasterxml.jackson.databind.JsonNode;

import java.nio.charset.StandardCharsets;
import java.util.zip.CRC32;

/** Interprets rows of the NASA Exoplanet Archive table "pscomppars" (stored exactly as the archive returned them). */
public final class ExoArchive {
    private ExoArchive() {}

    /** 36.8 pc = 120 light years, the radius of the star catalogue. */
    public static final String QUERY = "select pl_name,hostname,hip_name,gaia_dr3_id,gaia_dr4_id,pl_letter,pl_orbsmax,pl_rade,pl_rade_reflink,pl_bmasse,pl_bmassprov,"
            + "pl_orbper,pl_eqt,pl_eqt_reflink,pl_insol,pl_orbeccen,sy_dist,disc_year,disc_facility,discoverymethod,pl_controv_flag,"
            + "ra,dec,st_spectype,st_teff,st_lum,st_mass,st_rad,sy_vmag from pscomppars where sy_dist < 36.8";
    public static final double PC_LY = 3.26156;

    static Double num(JsonNode r, String k) { JsonNode v = r.get(k); return v == null || !v.isNumber() ? null : v.asDouble(); }
    static String str(JsonNode r, String k) { JsonNode v = r.get(k); return v == null || v.isNull() || v.asText().trim().isEmpty() ? null : v.asText().trim(); }
    private static boolean calculated(JsonNode r, String k) { String s = str(r, k); return s != null && s.toUpperCase().contains("CALCULATED"); }

    static Planet planet(JsonNode r, Star host) {
        Planet p = new Planet();
        p.source = "observed";
        p.realName = str(r, "pl_name");
        p.letter = str(r, "pl_letter");
        p.period = num(r, "pl_orbper"); p.ecc = num(r, "pl_orbeccen");
        p.a = num(r, "pl_orbsmax");
        Double mStar = num(r, "st_mass");
        if (p.a == null && p.period != null && mStar != null && mStar > 0) {
            p.a = round(Math.cbrt(mStar * Math.pow(p.period / 365.25, 2)), 4); p.aEst = true;
        }
        p.mass = num(r, "pl_bmasse");
        String prov = str(r, "pl_bmassprov");
        p.massMin = prov != null && prov.startsWith("Msin");
        p.massEst = prov != null && prov.startsWith("M-R");
        p.radius = num(r, "pl_rade"); p.radiusEst = p.radius != null && calculated(r, "pl_rade_reflink");
        if (p.radius == null && p.mass != null) { p.radius = round(radiusFromMass(p.mass), 2); p.radiusEst = true; }
        double lum = host.luminosity();
        Double stLum = num(r, "st_lum");
        if (stLum != null) lum = Math.pow(10, stLum);
        p.flux = num(r, "pl_insol");
        if (p.flux == null && p.a != null) p.flux = round(lum / (p.a * p.a), 4);
        p.teq = num(r, "pl_eqt"); p.teqEst = p.teq != null && calculated(r, "pl_eqt_reflink");
        if (p.teq == null && p.flux != null) { p.teq = (double) Math.round(255 * Math.pow(p.flux, 0.25)); p.teqEst = true; }  // albedo 0.3, like the archive
        if (p.radius != null) p.type = p.radius < 1.6 ? "rocky" : p.radius < 2.6 ? "super_earth" : p.radius < 6.5 ? "ice_giant" : "gas_giant";
        Double yr = num(r, "disc_year");
        p.discYear = yr == null ? null : yr.intValue();
        p.discMethod = str(r, "discoverymethod"); p.facility = str(r, "disc_facility");
        Double cv = num(r, "pl_controv_flag");
        p.controversial = cv != null && cv == 1;
        p.temperate = !p.controversial && p.radius != null && p.radius < 1.8 && p.flux != null && p.flux >= 0.25 && p.flux <= 1.5;
        CRC32 c = new CRC32(); c.update(p.realName.getBytes(StandardCharsets.UTF_8));
        p.seed = (int) (c.getValue() & 0x7fffffff);
        return p;
    }

    /** Chen & Kipping (2017) mean mass–radius relation, Earth units. */
    static double radiusFromMass(double m) {
        return m < 2.04 ? 1.008 * Math.pow(m, 0.279) : m < 131.6 ? 0.808 * Math.pow(m, 0.589) : 17.74 * Math.pow(m, -0.044);
    }
    static double round(double v, int n) { double k = Math.pow(10, n); return Math.round(v * k) / k; }
}
