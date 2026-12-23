package com.knownuniverse;

import com.knownuniverse.astro.Sky;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class SkyTest {
    static long utc(String s) { return Instant.parse(s).toEpochMilli(); }

    @Test
    void calendarMatchesPublishedEvents() {
        long from = utc("2026-01-01T00:00:00Z"), to = utc("2028-01-01T00:00:00Z");
        List<Sky.Event> all = new ArrayList<>();
        all.addAll(Sky.eclipses(from, to));
        all.addAll(Sky.oppositions(from, to));
        all.addAll(Sky.meteorShowers(from, to));
        all.sort((a, b) -> Long.compare(a.at, b.at));
        for (Sky.Event e : all) System.out.println("SKY " + Instant.ofEpochMilli(e.at) + " " + e.kind + " " + e.sub + " " + e.value);
        // NASA eclipse canon: total solar eclipse 2026-08-12 17:46 UTC
        assertTrue(all.stream().anyMatch(e -> e.kind.equals("eclipse_solar") && e.sub.equals("total") && Math.abs(e.at - utc("2026-08-12T17:46:00Z")) < 10 * 60000));
        // total lunar eclipse 2026-03-03 11:33 UTC
        assertTrue(all.stream().anyMatch(e -> e.kind.equals("eclipse_lunar") && e.sub.equals("total") && Math.abs(e.at - utc("2026-03-03T11:33:00Z")) < 10 * 60000));
    }
}
