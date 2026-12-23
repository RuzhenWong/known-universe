package com.knownuniverse.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.knownuniverse.astro.Planet;
import com.knownuniverse.astro.Sky;
import com.knownuniverse.astro.Star;
import com.knownuniverse.mapper.SkyEventMapper;
import com.knownuniverse.model.SkyEvent;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.util.*;

/** Calendar of real sky events: eclipses, oppositions and meteor showers computed from ephemerides, plus newly confirmed exoplanets. */
@Service
public class EventService {
    private static final Logger log = LoggerFactory.getLogger(EventService.class);
    static final long H = 3_600_000L, D = 86_400_000L;
    private final SkyEventMapper events;
    private final ObjectMapper om = new ObjectMapper();

    public EventService(SkyEventMapper events) { this.events = events; }

    @Scheduled(initialDelay = 5_000L, fixedDelay = 12 * H)
    public synchronized int generate() {
        long now = System.currentTimeMillis(), from = now - 30 * D, to = now + 400 * D;
        List<Sky.Event> list = new ArrayList<>();
        list.addAll(Sky.eclipses(from, to)); list.addAll(Sky.oppositions(from, to)); list.addAll(Sky.meteorShowers(from, to));
        int added = 0;
        for (Sky.Event e : list) {
            long half = "opposition".equals(e.kind) ? 3 * D : "meteor".equals(e.kind) ? D : 3 * H;     // eclipses last a few hours
            if (events.selectCount(new QueryWrapper<SkyEvent>().eq("kind", e.kind).eq("sub", e.sub).between("at", e.at - 12 * H, e.at + 12 * H)) > 0) continue;
            insert(e.kind, e.sub, e.at, e.at - half, e.at + half, e.value, "{}");
            added++;
        }
        if (added > 0) log.info("Sky calendar: {} new events", added);
        return added;
    }

    /** A planet that appeared in the NASA archive since the previous update. */
    void discovered(Planet p, Star host) {
        if (events.selectCount(new QueryWrapper<SkyEvent>().eq("kind", "exoplanet").eq("sub", p.realName)) > 0) return;
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("host", host.n); m.put("starId", host.i); m.put("year", p.discYear); m.put("method", p.discMethod);
        long now = System.currentTimeMillis();
        try { insert("exoplanet", p.realName, now, now, now + 14 * D, host.d, om.writeValueAsString(m)); }
        catch (com.fasterxml.jackson.core.JsonProcessingException e) { throw new IllegalStateException(e); }
    }
    private void insert(String kind, String sub, long at, long start, long end, double val, String params) {
        SkyEvent s = new SkyEvent();
        s.kind = kind; s.sub = sub; s.at = at; s.winStart = start; s.winEnd = end; s.val = val; s.params = params; s.createdAt = System.currentTimeMillis();
        events.insert(s);
    }

    public Map<String, Object> list() {
        long now = System.currentTimeMillis();
        List<Object> out = new ArrayList<>();
        for (SkyEvent e : events.selectList(new QueryWrapper<SkyEvent>().ge("win_end", now - 30 * D).le("at", now + 400 * D).orderByAsc("at"))) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", e.id); m.put("kind", e.kind); m.put("sub", e.sub); m.put("at", e.at);
            m.put("winStart", e.winStart); m.put("winEnd", e.winEnd); m.put("value", e.val);
            try { m.put("params", om.readValue(e.params == null ? "{}" : e.params, Map.class)); } catch (Exception x) { m.put("params", Collections.emptyMap()); }
            out.add(m);
        }
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("now", now); r.put("events", out);
        return r;
    }
}
