package com.knownuniverse.astro;

import com.fasterxml.jackson.annotation.JsonInclude;

/** A planet that has actually been observed. Values derived from others are flagged as estimates; nothing is invented. */
@JsonInclude(JsonInclude.Include.NON_DEFAULT)
public class Planet {
    @JsonInclude(JsonInclude.Include.ALWAYS)
    public int idx;
    /** Solar System key ("mars") or full archive name ("TRAPPIST-1 e") */
    public String realName;
    public String letter;
    /** rocky, super_earth, ice_giant, gas_giant, belt — a size class only */
    public String type;
    /** solar = Solar System, observed = NASA Exoplanet Archive */
    public String source;
    public Double a;        // semi-major axis, AU
    public Double ecc;
    public Double period;   // days
    public Double mass;     // Earth masses
    public Double radius;   // Earth radii
    public Double teq;      // K: equilibrium temperature (Solar System: mean surface / 1-bar temperature)
    public Double flux;     // stellar flux, Earth = 1
    /** a from Kepler's third law; radius / mass from a mass–radius relation; temperature computed rather than published */
    public boolean aEst, radiusEst, massEst, teqEst;
    /** mass is the minimum mass M sin i */
    public boolean massMin;
    /** the archive flags this planet's existence as disputed */
    public boolean controversial;
    /** radius < 1.8 Earth and 0.25–1.5 times Earth's flux */
    public boolean temperate;
    public Integer discYear;
    public String discMethod, facility;
    /** Solar System only: texture key, rings */
    public String texture;
    public boolean rings;
    /** stable seed for the client renderer (orbit phase and texture noise are illustrative) */
    @JsonInclude(JsonInclude.Include.ALWAYS)
    public int seed;
}
