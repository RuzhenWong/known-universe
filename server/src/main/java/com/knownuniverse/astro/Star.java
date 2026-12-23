package com.knownuniverse.astro;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;

import java.util.List;

/** One catalogue star. Coordinates in light years, Sun at the origin, equatorial J2000 axes. */
@JsonIgnoreProperties(ignoreUnknown = true)
public class Star {
    public int i;
    public String n;
    public List<String> alt;
    public String hip, hd, gl;
    public double x, y, z, d, ra, dec;
    public String sp;
    public Double m, M, ci, lum;
    public String con;
    /** id of the primary of a multiple system (own id for single stars) */
    public int sys;
    /** origin of the entry: HYG, Gaia, NASA */
    public String src;
    /** distance source when it is not the entry's own catalogue: "G4" = Gaia DR4 parallax */
    public String ds;
    /** Gaia DR4 source_id of Gaia-only entries (part of the public payload) */
    public String gaia;
    /** Gaia DR3 / DR4 ids used only to match exoplanet hosts on the server */
    public String g3, g4;
    /** BP−RP colour, temperature estimated from colour / absolute magnitude */
    public Double bprp;
    public Integer tg;
    /** sector: IAU constellation (seen from the Sun) × distance shell, e.g. "Ori-2"; "LOCAL" within 20 ly */
    public String sec;
    /** number of confirmed exoplanets; 1 when one of them is small and temperate (both filled from the NASA archive) */
    public int ex;
    public int lg;
    /** measured effective temperature (K) / radius (R_sun) of exoplanet hosts, from the NASA archive */
    public Integer teff;
    public Double rad;

    /** Luminosity in solar units; estimated from absolute magnitude when the catalogue lacks it. */
    public double luminosity() {
        if (lum != null && lum > 0) return lum;
        if (M != null) return Math.pow(10, (4.83 - M) / 2.5);
        return 0.05;
    }
}
