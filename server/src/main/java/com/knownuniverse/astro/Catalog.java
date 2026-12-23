package com.knownuniverse.astro;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.util.*;
import java.util.zip.CRC32;

/**
 * Immutable snapshot of the star catalogue with the confirmed exoplanets attached to their host stars.
 * A data update builds a new snapshot and swaps it in, so readers never see half-updated data.
 */
public class Catalog {
    private final ObjectMapper om;
    private final List<Star> stars = new ArrayList<>();
    private final Map<Integer, Star> byId = new HashMap<>();
    private final Map<Integer, List<Star>> bySys = new HashMap<>();
    private final Map<String, Star> byGaia = new HashMap<>(), byHip = new HashMap<>(), byName = new HashMap<>();
    /** stars bucketed by whole degree of declination, for sky-position matching */
    private final Map<Integer, List<Star>> byDec = new HashMap<>();
    private final Map<Integer, List<Planet>> planets = new HashMap<>();
    private final Map<Integer, Integer> aliases = new HashMap<>();
    private final JsonNode meta;
    private int planetCount;
    private byte[] gzip;
    private String etag;

    /** @param starDoc {meta, aliases, stars}; @param exoDoc {retrieved, rows: [archive rows]} */
    public Catalog(ObjectMapper om, JsonNode starDoc, JsonNode exoDoc) throws IOException {
        this.om = om;
        this.meta = starDoc.path("meta");
        starDoc.path("aliases").fields().forEachRemaining(e -> aliases.put(Integer.parseInt(e.getKey()), e.getValue().asInt()));
        for (JsonNode n : starDoc.path("stars")) index(om.treeToValue(n, Star.class));
        attachPlanets(exoDoc.path("rows"));
        for (Star s : stars) bySys.computeIfAbsent(s.sys, k -> new ArrayList<>()).add(s);
        planets.put(0, SolarSystem.planets());
        pack();
    }

    private void index(Star s) {
        stars.add(s); byId.put(s.i, s);
        for (String g : new String[]{s.g4, s.gaia, s.g3}) if (g != null) byGaia.putIfAbsent(g, s);
        if (s.hip != null) byHip.put(s.hip, s);
        if (s.n != null) byName.putIfAbsent(s.n.toLowerCase(Locale.ROOT), s);
        if (s.alt != null) for (String a : s.alt) byName.putIfAbsent(a.toLowerCase(Locale.ROOT), s);
        byDec.computeIfAbsent((int) Math.floor(s.dec), k -> new ArrayList<>()).add(s);
    }

    private void attachPlanets(JsonNode rows) {
        Map<String, List<JsonNode>> hosts = new LinkedHashMap<>();
        for (JsonNode r : rows) hosts.computeIfAbsent(r.path("hostname").asText(), k -> new ArrayList<>()).add(r);
        for (Map.Entry<String, List<JsonNode>> h : hosts.entrySet()) {
            JsonNode r0 = h.getValue().get(0);
            Star s = match(r0);
            if (s == null) index(s = hostStar(h.getKey(), r0));
            // Gaia-only entries carry a bare source number; the archive's host name is how the star is known
            if ("Gaia".equals(s.src) && s.n.startsWith("Gaia ")) { s.alt = new ArrayList<>(Collections.singletonList(s.n)); s.n = h.getKey(); byName.putIfAbsent(s.n.toLowerCase(Locale.ROOT), s); }
            Double teff = ExoArchive.num(r0, "st_teff"), rad = ExoArchive.num(r0, "st_rad");
            if (teff != null) s.teff = (int) Math.round(teff);
            if (rad != null) s.rad = rad;
            List<Planet> list = planets.computeIfAbsent(s.i, k -> new ArrayList<>());
            for (JsonNode r : h.getValue()) list.add(ExoArchive.planet(r, s));
            list.sort(Comparator.comparingDouble(p -> p.a == null ? Double.MAX_VALUE : p.a));
            for (int k = 0; k < list.size(); k++) list.get(k).idx = k;
        }
        planets.forEach((id, list) -> {
            Star s = byId.get(id);
            s.ex = list.size(); s.lg = list.stream().anyMatch(p -> p.temperate) ? 1 : 0;
            planetCount += list.size();
        });
    }

    /** Gaia id, then HIP number, then name, then sky position (0.15°) with a compatible distance (20 %). */
    private Star match(JsonNode r) {
        for (String k : new String[]{"gaia_dr4_id", "gaia_dr3_id"}) {
            String g = ExoArchive.str(r, k);
            if (g != null) { Star s = byGaia.get(g.substring(g.lastIndexOf(' ') + 1)); if (s != null) return s; }
        }
        String hip = ExoArchive.str(r, "hip_name"), host = ExoArchive.str(r, "hostname");
        // "HIP 12345 B" names a companion, not the catalogue entry of the primary
        if (hip != null && hip.matches("HIP \\d+( A)?")) { Star s = byHip.get(hip.split(" ")[1]); if (s != null) return s; }
        if (host != null) { Star s = byName.get(host.toLowerCase(Locale.ROOT)); if (s != null) return s; }
        Double ra = ExoArchive.num(r, "ra"), dec = ExoArchive.num(r, "dec"), pc = ExoArchive.num(r, "sy_dist");
        if (ra == null || dec == null || pc == null) return null;
        double ly = pc * ExoArchive.PC_LY, best = 0.15;
        Star found = null;
        for (int b = (int) Math.floor(dec - best); b <= (int) Math.floor(dec + best); b++) for (Star s : byDec.getOrDefault(b, Collections.emptyList())) {
            if (s.i == 0 || Math.abs(s.d - ly) / ly > 0.2) continue;
            double d1 = Math.toRadians(s.dec), d2 = Math.toRadians(dec), dra = Math.toRadians(s.ra * 15 - ra);
            double h = Math.pow(Math.sin((d1 - d2) / 2), 2) + Math.cos(d1) * Math.cos(d2) * Math.pow(Math.sin(dra / 2), 2);
            double ang = Math.toDegrees(2 * Math.asin(Math.min(1, Math.sqrt(h))));
            if (ang < best) { best = ang; found = s; }
        }
        return found;
    }

    /** A host absent from HYG and Gaia (usually too faint for a Gaia parallax): placed with the archive's own values. */
    private Star hostStar(String host, JsonNode r) {
        Star s = new Star();
        CRC32 c = new CRC32(); c.update(host.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        s.i = 20_000_000 + (int) (c.getValue() % 1_000_000);
        while (byId.containsKey(s.i)) s.i++;
        double raDeg = ExoArchive.num(r, "ra"), dec = ExoArchive.num(r, "dec"), pc = ExoArchive.num(r, "sy_dist"), ly = pc * ExoArchive.PC_LY;
        double a = Math.toRadians(raDeg), b = Math.toRadians(dec);
        s.n = host; s.alt = new ArrayList<>(); s.src = "NASA"; s.sys = s.i;
        s.x = ExoArchive.round(ly * Math.cos(b) * Math.cos(a), 3); s.y = ExoArchive.round(ly * Math.cos(b) * Math.sin(a), 3); s.z = ExoArchive.round(ly * Math.sin(b), 3);
        s.d = ExoArchive.round(ly, 2); s.ra = raDeg / 15; s.dec = dec;
        s.sp = Optional.ofNullable(ExoArchive.str(r, "st_spectype")).orElse("");
        s.m = ExoArchive.num(r, "sy_vmag");
        if (s.m != null) s.M = ExoArchive.round(s.m - 5 * Math.log10(pc) + 5, 2);
        Double l = ExoArchive.num(r, "st_lum");
        if (l != null) s.lum = Math.pow(10, l);
        s.con = Constellation.of(raDeg, dec);
        s.sec = ly <= 20 ? "LOCAL" : s.con + (ly <= 50 ? "-1" : ly <= 100 ? "-2" : "-3");
        return s;
    }

    /**
     * Column-major payload: one array per field. Fields the client derives exactly are left out (d, ra, dec from x/y/z;
     * the default "Gaia DR4 <id>" name; sys when it equals the id). Pre-gzipped because the server's uplink is the bottleneck.
     */
    private void pack() throws IOException {
        List<Map<String, Object>> maps = new ArrayList<>();
        Set<String> cols = new LinkedHashSet<>();
        for (Star s : stars) {
            @SuppressWarnings("unchecked") Map<String, Object> m = om.convertValue(s, Map.class);
            for (String k : new String[]{"d", "ra", "dec", "g3", "g4"}) m.remove(k);
            if (s.gaia != null && ("Gaia DR4 " + s.gaia).equals(s.n)) m.remove("n");
            if (s.sys == s.i) m.remove("sys");
            if (s.ex == 0) m.remove("ex");
            if (s.lg == 0) m.remove("lg");
            if (s.lum != null && s.lum > 0) m.put("lum", Double.parseDouble(String.format(Locale.ROOT, "%.3g", s.lum)));
            m.values().removeIf(Objects::isNull);
            if (s.alt == null || s.alt.isEmpty()) m.remove("alt");
            cols.addAll(m.keySet());
            maps.add(m);
        }
        Map<String, Object> data = new LinkedHashMap<>();
        for (String k : cols) {
            List<Object> col = new ArrayList<>(maps.size());
            for (Map<String, Object> m : maps) col.add(m.get(k));
            data.put(k, col);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("v", 3); out.put("n", stars.size()); out.put("meta", meta); out.put("data", data); out.put("aliases", aliases);
        byte[] json = om.writeValueAsBytes(out);
        CRC32 c = new CRC32(); c.update(json);
        etag = "W/\"" + Long.toHexString(c.getValue()) + "-" + json.length + "\"";
        java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
        try (java.util.zip.GZIPOutputStream gz = new java.util.zip.GZIPOutputStream(bos) { { def.setLevel(java.util.zip.Deflater.BEST_COMPRESSION); } }) { gz.write(json); }
        gzip = bos.toByteArray();
    }

    /** Star by id; ids retired when two entries turned out to be the same star resolve to the survivor. */
    public Star get(int id) {
        Star s = byId.get(id);
        if (s == null) { Integer a = aliases.get(id); if (a != null) s = byId.get(a); }
        return s;
    }
    public Star byName(String n) { return n == null ? null : byName.get(n.toLowerCase(Locale.ROOT)); }
    public List<Star> all() { return stars; }
    public List<Star> systemOf(int sys) { return bySys.getOrDefault(sys, Collections.emptyList()); }
    public List<Planet> planets(int starId) { return planets.getOrDefault(starId, Collections.emptyList()); }
    public Map<Integer, List<Planet>> allPlanets() { return planets; }
    public Star hostOf(String planetName) {
        for (Map.Entry<Integer, List<Planet>> e : planets.entrySet()) for (Planet p : e.getValue()) if (planetName.equals(p.realName)) return byId.get(e.getKey());
        return null;
    }
    public JsonNode meta() { return meta; }
    public int planetCount() { return planetCount; }
    public int hostCount() { return planets.size() - 1; }
    public byte[] gzip() { return gzip; }
    public String etag() { return etag; }
}
