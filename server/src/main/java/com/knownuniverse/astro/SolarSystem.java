package com.knownuniverse.astro;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** The Solar System's planets (NASA planetary fact sheets). Appearance comes from spacecraft maps on the client. */
final class SolarSystem {
    private SolarSystem() {}

    private static Planet p(String key, String type, double a, double ecc, double periodDays, double mass, double radius, double temp, boolean rings) {
        Planet x = new Planet();
        x.source = "solar"; x.realName = key; x.letter = key; x.type = type;
        x.a = a; x.ecc = ecc; x.period = periodDays; x.mass = mass; x.radius = radius; x.teq = temp;
        x.flux = 1 / (a * a);
        x.texture = "belt".equals(type) ? null : key; x.rings = rings;
        return x;
    }

    static List<Planet> planets() {
        List<Planet> l = new ArrayList<>();
        // mass / radius in Earth units; temperature = mean surface temperature (1-bar level for giants), K
        l.add(p("mercury", "rocky", 0.387, 0.2056, 87.97, 0.0553, 0.383, 440, false));
        l.add(p("venus", "rocky", 0.723, 0.0068, 224.70, 0.815, 0.949, 737, false));
        l.add(p("earth", "rocky", 1.000, 0.0167, 365.26, 1.0, 1.0, 288, false));
        l.add(p("mars", "rocky", 1.524, 0.0934, 686.98, 0.107, 0.532, 210, false));
        Planet belt = p("belt", "belt", 2.7, 0.0, 1680, 0.0004, 0, 165, false);
        belt.radius = null; belt.period = null; belt.ecc = null;
        l.add(belt);
        l.add(p("jupiter", "gas_giant", 5.203, 0.0484, 4332.6, 317.8, 11.21, 165, true));
        l.add(p("saturn", "gas_giant", 9.537, 0.0539, 10759, 95.2, 9.45, 134, true));
        l.add(p("uranus", "ice_giant", 19.19, 0.0473, 30689, 14.5, 4.01, 76, true));
        l.add(p("neptune", "ice_giant", 30.07, 0.0086, 60182, 17.1, 3.88, 72, true));
        for (int i = 0; i < l.size(); i++) { l.get(i).idx = i; l.get(i).seed = 1000 + i; }
        return Collections.unmodifiableList(l);
    }
}
