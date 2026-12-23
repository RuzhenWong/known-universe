package com.knownuniverse.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.knownuniverse.astro.ExoArchive;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Downloads each dataset from its public archive, in the file format the site uses. */
@Component
public class Sources {
    private final ObjectMapper om = new ObjectMapper();

    static String today() { return LocalDate.now(ZoneOffset.UTC).toString(); }

    /** NASA Exoplanet Archive: every confirmed planet within 120 ly, rows kept as published. */
    public JsonNode exoplanets() throws IOException {
        JsonNode rows = om.readTree(Http.get("https://exoplanetarchive.ipac.caltech.edu/TAP/sync?format=json&query=" + Http.enc(ExoArchive.QUERY), 90_000));
        ObjectNode doc = om.createObjectNode();
        doc.put("source", "NASA Exoplanet Archive, pscomppars").put("retrieved", today()).set("rows", rows);
        return doc;
    }

    /** JPL Horizons: today's osculating elements of the moons and dwarf planets listed in the current file. */
    public JsonNode ephemeris(JsonNode current) throws Exception {
        String day = today();
        ObjectNode doc = om.createObjectNode();
        doc.put("epoch", day).put("frame", "ecliptic J2000, osculating, JPL Horizons");
        ArrayNode bodies = doc.putArray("bodies");
        for (JsonNode b : current.path("bodies")) {
            ObjectNode nb = b.deepCopy();
            double[] el = horizons(b.path("hid").asText(), b.path("center").asText(), day);
            String[] keys = {"jd", "e", "i", "node", "peri", "n", "M", "a"};
            for (int k = 0; k < keys.length; k++) nb.put(keys[k], el[k]);
            bodies.add(nb);
            Thread.sleep(300);   // be polite to JPL
        }
        return doc;
    }
    /** jd, e, i, node, peri, n (deg/day), M, a (km) */
    private double[] horizons(String hid, String center, String date) throws IOException {
        String q = "format=json&COMMAND=" + Http.enc("'" + hid + "'") + "&OBJ_DATA='NO'&MAKE_EPHEM='YES'&EPHEM_TYPE='ELEMENTS'&CENTER=" + Http.enc("'500@" + center + "'")
                + "&START_TIME=" + Http.enc("'" + date + "'") + "&STOP_TIME=" + Http.enc("'" + date + " 00:01'") + "&STEP_SIZE='1'&REF_PLANE='ECLIPTIC'&REF_SYSTEM='ICRF'&OUT_UNITS='KM-S'&CSV_FORMAT='YES'";
        String r = om.readTree(Http.get("https://ssd.jpl.nasa.gov/api/horizons.api?" + q, 60_000)).path("result").asText();
        int a = r.indexOf("$$SOE"), b = r.indexOf("$$EOE");
        if (a < 0 || b < 0) throw new IOException("Horizons returned no elements for " + hid);
        String[] f = r.substring(a + 5, b).trim().split("\n")[0].split(",");
        // JDTDB, Cal, EC, QR, IN, OM, W, Tp, N, MA, TA, A, AD, PR
        return new double[]{d(f[0]), d(f[2]), d(f[4]), d(f[5]), d(f[6]), d(f[8]) * 86400.0, d(f[9]), d(f[11])};
    }
    private static double d(String s) { return Double.parseDouble(s.trim()); }

    /** JPL Small-Body Database: asteroids, Trojans, Centaurs and Kuiper-belt objects brighter than H = 12 (same as tools/prep_smallbodies.py). */
    public JsonNode smallBodies() throws IOException {
        JsonNode d = om.readTree(Http.get("https://ssd-api.jpl.nasa.gov/sbdb_query.api?fields=full_name,a,e,i,om,w,ma,epoch,H,diameter,class&sb-kind=a&sb-cdata="
                + Http.enc("{\"AND\":[\"H|LT|12\"]}"), 180_000));
        ObjectNode doc = om.createObjectNode();
        doc.put("source", "JPL SBDB, H<12").put("retrieved", today()).put("cols", "a_AU,e,i,node,peri,M,epoch(JD-2451545),H,class");
        ArrayNode rows = doc.putArray("rows"), names = doc.putArray("names");
        Pattern named = Pattern.compile("^\\d+\\s+([^(]+?)\\s*(\\(|$)");
        for (JsonNode r : d.path("data")) {
            String full = r.get(0).asText().trim(), num = full.split(" ")[0];
            if (num.equals("1") || num.equals("4") || num.equals("134340")) continue;   // Ceres, Vesta, Pluto are drawn individually
            double[] v = new double[8];
            try { for (int k = 0; k < 8; k++) v[k] = Double.parseDouble(r.get(k + 1).asText()); } catch (NumberFormatException e) { continue; }
            if (v[1] >= 1) continue;
            String c = r.get(10).asText();
            ArrayNode row = rows.addArray();
            for (int k = 0; k < 6; k++) row.add(round(v[k], 5));
            row.add(round(v[6] - 2451545.0, 1)).add(round(v[7], 2)).add(c.equals("TJN") ? 1 : c.equals("CEN") ? 2 : c.equals("TNO") ? 3 : 0);
            Matcher m = named.matcher(full);
            if ((v[7] < 4.6 || (num.matches("\\d+") && num.length() < 3 && Integer.parseInt(num) <= 10)) && m.find()) {
                ArrayNode n = names.addArray().add(rows.size() - 1).add(m.group(1).trim());
                String diam = r.get(9).isNull() ? "" : r.get(9).asText();
                if (diam.isEmpty()) n.addNull(); else n.add(Double.parseDouble(diam));
            }
        }
        return doc;
    }
    private static double round(double v, int n) { double k = Math.pow(10, n); return Math.round(v * k) / k; }

    /** Newest published releases of the two star catalogues (the merge itself is an offline job: tools/prep_catalog.py). */
    public Map<String, String> starReleases() {
        Map<String, String> out = new LinkedHashMap<>();
        out.put("hyg", latest("https://codeberg.org/astronexus/hyg/raw/branch/main/README.md", "HYG v(\\d+\\.\\d+)", ""));
        out.put("gaia", latest("https://gea.esac.esa.int/tap-server/tap/sync?REQUEST=doQuery&LANG=ADQL&FORMAT=csv&QUERY=SELECT+schema_name+FROM+tap_schema.schemas", "gaiadr(\\d+)", "DR"));
        return out;
    }
    private static String latest(String url, String regex, String prefix) {
        try {
            Matcher m = Pattern.compile(regex).matcher(new String(Http.get(url, 60_000), "UTF-8"));
            double best = -1; String s = null;
            while (m.find()) if (Double.parseDouble(m.group(1)) > best) { best = Double.parseDouble(m.group(1)); s = m.group(1); }
            return s == null ? null : prefix + s;
        } catch (Exception e) { return null; }
    }
}
