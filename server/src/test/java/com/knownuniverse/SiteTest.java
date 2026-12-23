package com.knownuniverse;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.knownuniverse.astro.*;
import com.knownuniverse.service.*;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.test.web.servlet.MockMvc;

import java.io.ByteArrayInputStream;
import java.nio.file.*;
import java.util.*;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = {"spring.datasource.url=jdbc:h2:mem:site;MODE=MySQL;DATABASE_TO_LOWER=TRUE", "KU_DATA=target/test-data", "site.auto-update=false",
        "site.admin-user=steward", "site.admin-password=correct-horse-battery"})
@AutoConfigureMockMvc
class SiteTest {
    static final ObjectMapper OM = new ObjectMapper();
    @Autowired DatasetService data;
    @Autowired AuthService auth;
    @Autowired EventService events;
    @Autowired MockMvc web;

    @BeforeAll
    static void clean() throws Exception {
        Path d = Paths.get("target/test-data/datasets");
        if (Files.exists(d)) for (Path p : Files.list(d).collect(Collectors.toList())) Files.delete(p);
    }
    private static JsonNode bundled(String f) throws Exception { return OM.readTree(new ClassPathResource(f).getInputStream()); }
    private static ByteArrayInputStream bytes(JsonNode n) throws Exception { return new ByteArrayInputStream(OM.writeValueAsBytes(n)); }
    private Planet planet(String name) {
        Star h = data.catalog().hostOf(name); assertNotNull(h, name);
        return data.catalog().planets(h.i).stream().filter(p -> name.equals(p.realName)).findFirst().get();
    }

    @Test
    void everyPlanetIsRealAndAttachedToTheRightStar() throws Exception {
        Catalog c = data.catalog();
        assertEquals(bundled("data/exoplanets.json").path("rows").size(), c.planetCount(), "each archive row appears once");
        Map<String, String> hosts = new LinkedHashMap<>();
        hosts.put("Proxima Cen b", "Proxima Centauri"); hosts.put("TRAPPIST-1 e", "TRAPPIST-1"); hosts.put("51 Peg b", "Helvetios"); hosts.put("eps Eri b", "Ran");
        hosts.forEach((p, s) -> assertEquals(s, c.hostOf(p).n, p));
        // a host may only sit on a catalogue star at a compatible distance and position
        List<String> bad = new ArrayList<>();
        for (JsonNode r : bundled("data/exoplanets.json").path("rows")) {
            Star s = c.hostOf(r.path("pl_name").asText());
            double ly = r.path("sy_dist").asDouble() * ExoArchive.PC_LY, dDec = Math.abs(s.dec - r.path("dec").asDouble());
            if (Math.abs(s.d - ly) / ly > 0.1 || dDec > 0.15) bad.add(r.path("hostname").asText() + " → " + s.n + " " + s.d + " vs " + Math.round(ly * 100) / 100.0);
        }
        System.out.println("HOSTS " + c.hostCount() + " mismatches " + new TreeSet<>(bad));
        System.out.println("NASA-only hosts " + c.all().stream().filter(s -> "NASA".equals(s.src)).map(s -> s.n + "@" + s.d + "/" + s.sec).collect(Collectors.toList()));
        System.out.println("TEMPERATE " + c.allPlanets().values().stream().flatMap(List::stream).filter(p -> p.temperate).map(p -> p.realName).collect(Collectors.toList()));
        assertTrue(bad.size() <= 8, bad.toString());
        for (List<Planet> l : c.allPlanets().values()) for (Planet p : l) assertTrue("solar".equals(p.source) || "observed".equals(p.source));
        assertEquals(9, c.planets(0).size());
        assertTrue(planet("TRAPPIST-1 e").temperate);
        assertFalse(planet("TRAPPIST-1 e").radiusEst, "transiting: measured radius");
        assertTrue(planet("Proxima Cen b").massMin && planet("Proxima Cen b").radiusEst, "radial velocity: minimum mass, estimated radius");
    }

    @Test
    void updatesAreValidatedAppliedAndReversible() throws Exception {
        int n = data.catalog().planetCount();
        ObjectNode d = (ObjectNode) bundled("data/exoplanets.json");
        ArrayNode rows = (ArrayNode) d.path("rows");
        ObjectNode extra = rows.get(0).deepCopy();
        extra.put("pl_name", rows.get(0).path("hostname").asText() + " zz").put("pl_letter", "zz");
        rows.add(extra); d.put("retrieved", "2099-01-01");
        assertTrue(data.upload("exoplanets", bytes(d)).detail.startsWith("+1 −0"));
        assertEquals(n + 1, data.catalog().planetCount());
        assertTrue(OM.writeValueAsString(events.list()).contains(" zz"), "a new planet is announced in the calendar");
        data.rollback("exoplanets");
        assertEquals(n, data.catalog().planetCount());

        ObjectNode few = OM.createObjectNode(); few.put("retrieved", "2099-01-01").putArray("rows").add(rows.get(0));
        assertEquals("err.dataset_small", assertThrows(ApiException.class, () -> data.upload("exoplanets", bytes(few))).code);
        assertEquals("err.dataset_format", assertThrows(ApiException.class, () -> data.upload("smallbodies", bytes(d))).code);
        assertEquals("err.dataset_format", assertThrows(ApiException.class, () -> data.upload("stars", new ByteArrayInputStream("<html>".getBytes()))).code);
        assertEquals("err.no_dataset", assertThrows(ApiException.class, () -> data.upload("../x", bytes(d))).code);
        assertEquals(n, data.catalog().planetCount(), "a rejected file changes nothing");
    }

    @Test
    void visitorsReadAndOnlyTheAdministratorWrites() throws Exception {
        for (String p : new String[]{"/api/catalog/stars", "/api/star/0", "/api/exoplanets", "/api/datasets", "/api/events", "/api/announcements", "/data/moons.json", "/data/smallbodies.json"})
            web.perform(get(p)).andExpect(status().isOk());
        web.perform(get("/api/admin/overview")).andExpect(status().isUnauthorized());
        web.perform(post("/api/admin/datasets/exoplanets/refresh")).andExpect(status().isUnauthorized());
        web.perform(put("/api/admin/datasets/exoplanets").content("{}")).andExpect(status().isUnauthorized());
        web.perform(post("/api/admin/backup").header("X-Token", new String(new char[64]).replace('\0', 'a'))).andExpect(status().isUnauthorized());
        for (String gone : new String[]{"/api/state", "/api/world", "/api/home", "/api/auth/guest"}) web.perform(get(gone)).andExpect(status().is4xxClientError());

        String body = web.perform(post("/api/auth/login").contentType("application/json").content("{\"username\":\"steward\",\"password\":\"correct-horse-battery\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        String token = OM.readTree(body).path("token").asText();
        web.perform(get("/api/admin/overview").header("X-Token", token)).andExpect(status().isOk()).andExpect(jsonPath("$.datasets.length()").value(4));
        web.perform(post("/api/auth/logout").header("X-Token", token)).andExpect(status().isOk());
        web.perform(get("/api/admin/overview").header("X-Token", token)).andExpect(status().isUnauthorized());

        for (int k = 0; k < 5; k++) assertEquals("err.bad_login", assertThrows(ApiException.class, () -> auth.login("steward", "wrong")).code);
        assertEquals("err.locked", assertThrows(ApiException.class, () -> auth.login("steward", "correct-horse-battery")).code, "five wrong passwords lock the account");
    }

    @Test
    void constellationsMatchTheCatalogue() throws Exception {
        java.lang.reflect.Method of = Class.forName("com.knownuniverse.astro.Constellation").getDeclaredMethod("of", double.class, double.class);
        of.setAccessible(true);
        int bad = 0;
        for (Star s : data.catalog().all()) if (s.i != 0 && "Gaia".equals(s.src) && !of.invoke(null, s.ra * 15, s.dec).equals(s.con)) bad++;
        assertEquals(0, bad);
    }
}
