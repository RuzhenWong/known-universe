package com.knownuniverse.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knownuniverse.astro.Catalog;
import com.knownuniverse.astro.Planet;
import com.knownuniverse.astro.Star;
import com.knownuniverse.mapper.DatasetLogMapper;
import com.knownuniverse.model.DatasetLog;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ClassPathResource;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import javax.annotation.PostConstruct;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * The public scientific datasets. Every dataset ships with the build; an update (fetched from its archive or uploaded by the
 * administrator) is validated, written atomically to {data}/datasets and used instead of the bundled file as long as it is
 * newer. The file it replaces is kept as .prev for a one-step rollback.
 */
@Service
public class DatasetService {
    private static final Logger log = LoggerFactory.getLogger(DatasetService.class);

    /** A replaceable dataset: file name, bundled location, field holding its date, field holding its records, smallest plausible size. */
    enum Kind {
        STARS("stars", "stars.json", "data/stars.json", "stars", 10_000, false),
        EXOPLANETS("exoplanets", "exoplanets.json", "data/exoplanets.json", "rows", 400, true),
        SMALLBODIES("smallbodies", "smallbodies.json", "static/data/smallbodies.json", "rows", 5_000, true),
        EPHEMERIS("ephemeris", "moons.json", "static/data/moons.json", "bodies", 20, true);
        final String id, file, bundled, records; final int min; final boolean online;
        Kind(String id, String file, String bundled, String records, int min, boolean online) {
            this.id = id; this.file = file; this.bundled = bundled; this.records = records; this.min = min; this.online = online;
        }
        static Kind of(String id) { for (Kind k : values()) if (k.id.equals(id)) return k; throw new ApiException("err.no_dataset"); }
        String date(JsonNode d) { return this == STARS ? d.path("meta").path("built").asText("") : d.path(this == EPHEMERIS ? "epoch" : "retrieved").asText(""); }
    }

    private final ObjectMapper om = new ObjectMapper();
    private final Path dir;
    private final DatasetLogMapper logs;
    private final Sources sources;
    private final EventService events;
    private final boolean auto;
    private final Map<Kind, JsonNode> docs = new ConcurrentHashMap<>();
    private volatile Catalog catalog;
    private volatile Map<String, String> releases = Collections.emptyMap();
    private final Set<Kind> busy = ConcurrentHashMap.newKeySet();

    public DatasetService(@Value("${KU_DATA:./data}") String dataDir, @Value("${site.auto-update:true}") boolean auto, DatasetLogMapper logs, Sources sources, EventService events) {
        this.dir = Paths.get(dataDir, "datasets"); this.auto = auto; this.logs = logs; this.sources = sources; this.events = events;
    }

    @PostConstruct
    void load() throws IOException {
        Files.createDirectories(dir);
        for (Kind k : Kind.values()) docs.put(k, choose(k));
        try { catalog = build(docs.get(Kind.STARS), docs.get(Kind.EXOPLANETS)); }
        catch (Exception e) {      // never let a stored update keep the site from starting
            log.error("Stored catalogue data unusable, falling back to the bundled files", e);
            docs.put(Kind.STARS, bundled(Kind.STARS)); docs.put(Kind.EXOPLANETS, bundled(Kind.EXOPLANETS));
            catalog = build(docs.get(Kind.STARS), docs.get(Kind.EXOPLANETS));
        }
        log.info("Catalogue: {} stars, {} exoplanets around {} stars", catalog.all().size(), catalog.planetCount(), catalog.hostCount());
    }

    private Catalog build(JsonNode stars, JsonNode exo) throws IOException { return new Catalog(om, stars, exo); }
    private JsonNode bundled(Kind k) throws IOException { try (InputStream in = new ClassPathResource(k.bundled).getInputStream()) { return om.readTree(in); } }
    /** The stored update when it is valid and newer than the bundled file, else the bundled file. */
    private JsonNode choose(Kind k) throws IOException {
        JsonNode b = bundled(k);
        Path f = dir.resolve(k.file);
        if (Files.exists(f)) try {
            JsonNode s = om.readTree(Files.readAllBytes(f));
            check(k, s, null);
            if (k.date(s).compareTo(k.date(b)) > 0) return s;
        } catch (Exception e) { log.warn("Stored dataset {} ignored: {}", k.id, e.toString()); }
        return b;
    }

    public Catalog catalog() { return catalog; }
    /** Current content of a dataset the browser loads directly (data/moons.json, data/smallbodies.json), or null. */
    public JsonNode publicFile(String file) {
        for (Kind k : Kind.values()) if (k.file.equals(file) && k.bundled.startsWith("static/")) return docs.get(k);
        return null;
    }

    // ---------------------------------------------------------------- validation
    /** Structure, plausible size and value ranges; an update may not lose more than a tenth of the current records. */
    static void check(Kind k, JsonNode d, JsonNode current) {
        JsonNode rec = d.path(k.records);
        if (!rec.isArray()) throw new ApiException("err.dataset_format", "missing array \"" + k.records + "\"");
        if (!k.date(d).matches("\\d{4}-\\d{2}-\\d{2}")) throw new ApiException("err.dataset_format", "missing date");
        int n = rec.size(), had = current == null ? 0 : current.path(k.records).size();
        for (JsonNode r : rec) {
            boolean ok;
            switch (k) {
                case STARS: ok = r.path("i").isInt() && r.path("n").isTextual() && r.path("x").isNumber() && r.path("y").isNumber() && r.path("z").isNumber()
                        && r.path("d").asDouble(-1) >= 0 && r.path("d").asDouble() < 200 && Math.abs(r.path("dec").asDouble(99)) <= 90; break;
                case EXOPLANETS: ok = r.path("pl_name").isTextual() && r.path("hostname").isTextual() && r.path("sy_dist").asDouble() > 0 && r.path("ra").isNumber() && r.path("dec").isNumber(); break;
                case SMALLBODIES: ok = r.isArray() && r.size() == 9 && r.get(0).asDouble() > 0 && r.get(1).asDouble(-1) >= 0 && r.get(1).asDouble() < 1; break;
                default: ok = r.path("key").isTextual() && r.path("a").asDouble() > 0 && r.path("e").asDouble(-1) >= 0 && r.path("e").asDouble() < 1 && r.path("n").asDouble() != 0 && r.path("jd").asDouble() > 2_400_000;
            }
            if (!ok) { String s = r.toString(); throw new ApiException("err.dataset_format", s.substring(0, Math.min(160, s.length()))); }
        }
        if (n < k.min || n < had * 0.9) throw new ApiException("err.dataset_small", n + " / " + Math.max(k.min, had));
    }

    // ---------------------------------------------------------------- updating
    /** Fetch from the archive. Runs in the caller's thread; the same dataset is never updated twice at once. */
    public DatasetLog refresh(String id, String actor) {
        Kind k = Kind.of(id);
        return guarded(k, k == Kind.STARS ? "check" : "refresh", actor, () -> {
            if (k == Kind.STARS) {
                releases = sources.starReleases();
                if (releases.values().stream().allMatch(Objects::isNull)) throw new ApiException("err.source_unreachable");
                return "HYG " + releases.get("hyg") + ", Gaia " + releases.get("gaia");
            }
            JsonNode d = k == Kind.EXOPLANETS ? sources.exoplanets() : k == Kind.SMALLBODIES ? sources.smallBodies() : sources.ephemeris(docs.get(k));
            return install(k, d);
        });
    }
    public DatasetLog upload(String id, InputStream in) {
        Kind k = Kind.of(id);
        return guarded(k, "upload", "admin", () -> {
            JsonNode d;
            byte[] raw = Http.read(in, Http.MAX);
            try { d = om.readTree(raw); } catch (IOException e) { throw new ApiException("err.dataset_format", "not JSON"); }
            if (d == null || !d.isObject()) throw new ApiException("err.dataset_format", "not a JSON object");
            return install(k, d);
        });
    }
    /** Back to the previous stored file, or to the bundled one when there is none. */
    public DatasetLog rollback(String id) {
        Kind k = Kind.of(id);
        return guarded(k, "rollback", "admin", () -> {
            Path f = dir.resolve(k.file), prev = dir.resolve(k.file + ".prev");
            if (!Files.exists(f)) throw new ApiException("err.no_previous");
            JsonNode d = Files.exists(prev) ? om.readTree(Files.readAllBytes(prev)) : null;
            boolean stored = d != null && k.date(d).compareTo(k.date(bundled(k))) > 0;
            JsonNode use = stored ? d : bundled(k);
            Catalog c = rebuilt(k, use);
            if (stored) Files.move(prev, f, StandardCopyOption.REPLACE_EXISTING); else { Files.delete(f); Files.deleteIfExists(prev); }
            activate(k, use, c);
            return k.date(use);
        });
    }

    private interface Job { String run() throws Exception; }
    private DatasetLog guarded(Kind k, String action, String actor, Job job) {
        if (!busy.add(k)) throw new ApiException("err.dataset_busy");
        DatasetLog l = new DatasetLog();
        l.dataset = k.id; l.at = System.currentTimeMillis(); l.action = action; l.actor = actor; l.ok = 1;
        ApiException failure = null;
        try { l.detail = job.run(); }
        catch (ApiException e) { failure = e; }
        catch (IOException e) { failure = new ApiException("err.source_unreachable", e.toString()); }
        catch (Exception e) { log.warn("Dataset {} {} failed", k.id, action, e); failure = new ApiException("err.dataset_failed", e.toString()); }
        finally { busy.remove(k); }
        if (failure != null) { l.ok = 0; l.detail = failure.getMessage(); }
        if (l.detail != null && l.detail.length() > 500) l.detail = l.detail.substring(0, 500);
        l.records = docs.get(k).path(k.records).size();
        logs.insert(l);
        log.info("Dataset {} {} by {}: {} {}", k.id, action, actor, l.ok == 1 ? "ok" : "failed", l.detail);
        if (failure != null) throw failure;
        return l;
    }

    private Catalog rebuilt(Kind k, JsonNode d) throws IOException {
        if (k == Kind.STARS) return build(d, docs.get(Kind.EXOPLANETS));
        return k == Kind.EXOPLANETS ? build(docs.get(Kind.STARS), d) : null;
    }
    private void activate(Kind k, JsonNode d, Catalog c) { docs.put(k, d); if (c != null) catalog = c; }

    /** Validate → build the new snapshot → write → swap. Any failure before the swap leaves the site as it was. */
    private synchronized String install(Kind k, JsonNode d) throws IOException {
        JsonNode cur = docs.get(k);
        check(k, d, cur);
        if (k.date(d).compareTo(k.date(bundled(k))) <= 0 && k == Kind.STARS) throw new ApiException("err.dataset_old", k.date(d));
        Catalog before = catalog, next = rebuilt(k, d);
        Path f = dir.resolve(k.file), tmp = dir.resolve(k.file + ".tmp");
        Files.write(tmp, om.writeValueAsBytes(d));
        if (Files.exists(f)) Files.copy(f, dir.resolve(k.file + ".prev"), StandardCopyOption.REPLACE_EXISTING);
        Files.move(tmp, f, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        activate(k, d, next);
        if (k != Kind.EXOPLANETS) return d.path(k.records).size() + " · " + k.date(d);
        List<String> added = new ArrayList<>(), removed = new ArrayList<>();
        Set<String> a = names(before), b = names(next);
        for (String s : b) if (!a.contains(s)) added.add(s);
        for (String s : a) if (!b.contains(s)) removed.add(s);
        for (String s : added) { Star h = next.hostOf(s); events.discovered(planet(next, h, s), h); }
        return "+" + added.size() + " −" + removed.size() + (added.isEmpty() ? "" : " · " + String.join(", ", added)) + (removed.isEmpty() ? "" : " · −: " + String.join(", ", removed));
    }
    private static Set<String> names(Catalog c) {
        Set<String> s = new TreeSet<>();
        c.allPlanets().forEach((id, l) -> { if (id != 0) for (Planet p : l) s.add(p.realName); });
        return s;
    }
    private static Planet planet(Catalog c, Star h, String name) { return c.planets(h.i).stream().filter(p -> name.equals(p.realName)).findFirst().get(); }

    /** Daily: newly confirmed planets, and today's elements for the moons. */
    @Scheduled(initialDelay = 60_000L, fixedDelay = 24 * 3_600_000L)
    public void daily() {
        if (!auto) return;
        for (Kind k : new Kind[]{Kind.EXOPLANETS, Kind.EPHEMERIS}) {
            if (Sources.today().equals(k.date(docs.get(k)))) continue;
            try { refresh(k.id, "auto"); } catch (ApiException e) { log.warn("Automatic update of {}: {}", k.id, e.getMessage()); }
        }
    }

    // ---------------------------------------------------------------- views
    /** Public summary: what the site is built from and how fresh it is. */
    public Map<String, Object> summary() {
        Map<String, Object> m = new LinkedHashMap<>();
        for (Kind k : Kind.values()) {
            Map<String, Object> e = new LinkedHashMap<>();
            e.put("date", k.date(docs.get(k)));
            e.put("records", k == Kind.STARS ? catalog.all().size() : docs.get(k).path(k.records).size());
            m.put(k.id, e);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("datasets", m); out.put("hosts", catalog.hostCount()); out.put("starMeta", catalog.meta());
        return out;
    }
    public List<Object> adminView() {
        List<Object> out = new ArrayList<>();
        for (Kind k : Kind.values()) {
            Map<String, Object> e = new LinkedHashMap<>();
            e.put("id", k.id); e.put("date", k.date(docs.get(k))); e.put("records", docs.get(k).path(k.records).size());
            e.put("online", k.online); e.put("busy", busy.contains(k));
            boolean stored = Files.exists(dir.resolve(k.file));
            e.put("stored", stored); e.put("previous", Files.exists(dir.resolve(k.file + ".prev")));
            if (k == Kind.STARS) { e.put("meta", catalog.meta()); e.put("releases", releases); }
            e.put("log", logs.selectList(new QueryWrapper<DatasetLog>().eq("dataset", k.id).orderByDesc("id").last("limit 5")));
            out.add(e);
        }
        return out;
    }
}
