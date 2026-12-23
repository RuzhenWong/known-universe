package com.knownuniverse.web;

import com.fasterxml.jackson.databind.JsonNode;
import com.knownuniverse.astro.Catalog;
import com.knownuniverse.astro.Planet;
import com.knownuniverse.astro.Star;
import com.knownuniverse.model.Announcement;
import com.knownuniverse.service.*;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;

import javax.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.util.*;

/** Everything a visitor needs is public and read-only; only /admin and the account calls require the administrator's token. */
@RestController
public class ApiController {
    private static final String TOKEN = "X-Token";
    private final DatasetService data;
    private final EventService events;
    private final AuthService auth;
    private final AdminService admin;

    public ApiController(DatasetService data, EventService events, AuthService auth, AdminService admin) {
        this.data = data; this.events = events; this.auth = auth; this.admin = admin;
    }

    // ------------------------------------------------------------- public
    @GetMapping("/api/catalog/stars")
    public ResponseEntity<byte[]> stars(@RequestHeader(value = "If-None-Match", required = false) String match) {
        Catalog c = data.catalog();
        ResponseEntity.BodyBuilder b = (c.etag().equals(match) ? ResponseEntity.status(HttpStatus.NOT_MODIFIED) : ResponseEntity.ok()).eTag(c.etag()).cacheControl(CacheControl.noCache());
        return c.etag().equals(match) ? b.build() : b.contentType(MediaType.APPLICATION_JSON).header("Content-Encoding", "gzip").body(c.gzip());
    }

    @GetMapping("/api/star/{id}")
    public Map<String, Object> star(@PathVariable int id) {
        Catalog c = data.catalog();
        Star s = c.get(id);
        if (s == null) throw new ApiException("err.no_star");
        List<Integer> system = new ArrayList<>();
        for (Star o : c.systemOf(s.sys)) if (o.i != s.i) system.add(o.i);
        return map("id", s.i, "planets", c.planets(s.i), "systemStars", system);
    }

    /** Every confirmed planet in one list, for the exoplanet browser. */
    @GetMapping("/api/exoplanets")
    public List<Object> exoplanets() {
        List<Object> out = new ArrayList<>();
        data.catalog().allPlanets().forEach((id, l) -> { if (id != 0) for (Planet p : l) out.add(map("star", id, "p", p)); });
        return out;
    }

    /** Files the browser loads directly; an updated dataset takes precedence over the bundled static file of the same name. */
    @GetMapping({"/data/moons.json", "/data/smallbodies.json"})
    public ResponseEntity<JsonNode> dataFile(HttpServletRequest rq) {
        String p = rq.getServletPath();
        return ResponseEntity.ok().cacheControl(CacheControl.noCache()).body(data.publicFile(p.substring(p.lastIndexOf('/') + 1)));
    }

    @GetMapping("/api/datasets")
    public Map<String, Object> datasets() { return data.summary(); }
    @GetMapping("/api/events")
    public Map<String, Object> events() { return events.list(); }
    @GetMapping("/api/announcements")
    public List<Announcement> announcements() { return admin.announcements(true); }

    // ------------------------------------------------------------- administrator
    @PostMapping("/api/auth/login")
    public Map<String, Object> login(@RequestBody JsonNode b) { return map("token", auth.login(b.path("username").asText(), b.path("password").asText())); }
    @PostMapping("/api/auth/logout")
    public Map<String, Object> logout(@RequestHeader(value = TOKEN, required = false) String t) { auth.logout(t); return OK; }
    @PostMapping("/api/auth/password")
    public Map<String, Object> password(@RequestHeader(value = TOKEN, required = false) String t, @RequestBody JsonNode b) {
        auth.changePassword(t, b.path("old").asText(), b.path("password").asText()); return OK;
    }

    @GetMapping("/api/admin/overview")
    public Map<String, Object> overview(@RequestHeader(value = TOKEN, required = false) String t) {
        auth.require(t);
        return map("datasets", data.adminView(), "server", admin.server(), "announcements", admin.announcements(false));
    }
    @PostMapping("/api/admin/datasets/{id}/refresh")
    public Object refresh(@RequestHeader(value = TOKEN, required = false) String t, @PathVariable String id) { auth.require(t); return data.refresh(id, "admin"); }
    @PutMapping("/api/admin/datasets/{id}")
    public Object upload(@RequestHeader(value = TOKEN, required = false) String t, @PathVariable String id, HttpServletRequest rq) throws IOException {
        auth.require(t);      // before the body is read
        return data.upload(id, rq.getInputStream());
    }
    @PostMapping("/api/admin/datasets/{id}/rollback")
    public Object rollback(@RequestHeader(value = TOKEN, required = false) String t, @PathVariable String id) { auth.require(t); return data.rollback(id); }
    @PostMapping("/api/admin/sky")
    public Map<String, Object> sky(@RequestHeader(value = TOKEN, required = false) String t) { auth.require(t); return map("ok", true, "added", events.generate()); }
    @PostMapping("/api/admin/backup")
    public Map<String, Object> backup(@RequestHeader(value = TOKEN, required = false) String t) { auth.require(t); return map("ok", true, "file", admin.backup()); }
    @PostMapping("/api/admin/announce")
    public Announcement announce(@RequestHeader(value = TOKEN, required = false) String t, @RequestBody JsonNode b) {
        auth.require(t); return admin.announce(b.path("body").asText(), b.path("days").asInt(7));
    }
    @DeleteMapping("/api/admin/announce/{id}")
    public Map<String, Object> retract(@RequestHeader(value = TOKEN, required = false) String t, @PathVariable long id) { auth.require(t); admin.retract(id); return OK; }

    // ------------------------------------------------------------- helpers
    private static final Map<String, Object> OK = Collections.singletonMap("ok", true);
    private static Map<String, Object> map(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int k = 0; k < kv.length; k += 2) m.put((String) kv[k], kv[k + 1]);
        return m;
    }
    @ExceptionHandler(ApiException.class)
    public ResponseEntity<Map<String, Object>> onError(ApiException e) {
        Map<String, Object> m = map("error", e.code);
        if (e.detail != null) m.put("detail", e.detail);
        return ResponseEntity.status(e.code.startsWith("auth.") ? HttpStatus.UNAUTHORIZED : HttpStatus.BAD_REQUEST).body(m);
    }
}
