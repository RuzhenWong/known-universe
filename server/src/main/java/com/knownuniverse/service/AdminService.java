package com.knownuniverse.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.knownuniverse.mapper.AnnouncementMapper;
import com.knownuniverse.model.Announcement;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.io.*;
import java.lang.management.ManagementFactory;
import java.text.SimpleDateFormat;
import java.util.*;
import java.util.zip.GZIPOutputStream;

/** Operations: announcements, database backups, server status. */
@Service
public class AdminService {
    private static final Logger log = LoggerFactory.getLogger(AdminService.class);
    private final AnnouncementMapper announcements;
    private final JdbcTemplate jdbc;
    private final String dbUrl, dataDir;
    private final long started = System.currentTimeMillis();

    public AdminService(AnnouncementMapper announcements, JdbcTemplate jdbc, @Value("${spring.datasource.url}") String dbUrl, @Value("${KU_DATA:./data}") String dataDir) {
        this.announcements = announcements; this.jdbc = jdbc; this.dbUrl = dbUrl; this.dataDir = dataDir;
    }

    public Map<String, Object> server() {
        Runtime rt = Runtime.getRuntime();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("uptimeMs", System.currentTimeMillis() - started);
        m.put("heapUsedMb", (rt.totalMemory() - rt.freeMemory()) >> 20); m.put("heapMaxMb", rt.maxMemory() >> 20);
        m.put("db", dbUrl.startsWith("jdbc:h2") ? "H2" : dbUrl.startsWith("jdbc:postgresql") ? "PostgreSQL" : "other");
        m.put("java", System.getProperty("java.version")); m.put("cpus", rt.availableProcessors());
        m.put("load", ManagementFactory.getOperatingSystemMXBean().getSystemLoadAverage());
        m.put("backups", listBackups());
        return m;
    }

    public Announcement announce(String body, int days) {
        String b = body == null ? "" : body.trim();
        if (b.isEmpty() || b.length() > 1000) throw new ApiException("err.empty");
        Announcement a = new Announcement();
        a.body = b; a.at = System.currentTimeMillis(); a.until = a.at + Math.max(1, Math.min(30, days)) * 86_400_000L;
        announcements.insert(a);
        return a;
    }
    public void retract(long id) { announcements.deleteById(id); }
    public List<Announcement> announcements(boolean activeOnly) {
        QueryWrapper<Announcement> q = new QueryWrapper<Announcement>().orderByDesc("at").last("limit 20");
        if (activeOnly) q.gt("until", System.currentTimeMillis());
        return announcements.selectList(q);
    }

    /** Online H2 backup (gzipped SQL script) into data/backups, keeping the 14 newest. Restore: gunzip, then RUNSCRIPT FROM. */
    public synchronized String backup() {
        if (!dbUrl.startsWith("jdbc:h2:file")) throw new ApiException("err.backup_external");
        File dir = new File(dataDir, "backups");
        if (!dir.isDirectory() && !dir.mkdirs()) throw new ApiException("err.backup_failed");
        String name = "ku-" + new SimpleDateFormat("yyyyMMdd-HHmmss").format(new Date()) + ".sql.gz";
        File f = new File(dir, name), tmp = new File(dir, name + ".tmp");
        // dumps contain password hashes: owner-only
        ownerOnly(dir, true);
        jdbc.execute("SCRIPT TO '" + tmp.getAbsolutePath().replace("'", "''") + "'");
        try (InputStream in = new FileInputStream(tmp); OutputStream out = new GZIPOutputStream(new FileOutputStream(f))) {
            byte[] buf = new byte[1 << 16]; int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        } catch (IOException e) { throw new ApiException("err.backup_failed", e.toString()); }
        finally { tmp.delete(); }
        ownerOnly(f, false);
        List<File> all = backupFiles();
        for (int k = 14; k < all.size(); k++) all.get(k).delete();
        return name;
    }
    private static void ownerOnly(File f, boolean dir) {
        f.setReadable(false, false); f.setWritable(false, false); f.setExecutable(false, false);
        f.setReadable(true, true); f.setWritable(true, true); if (dir) f.setExecutable(true, true);
    }
    @Scheduled(cron = "0 30 4 * * *")
    public void nightlyBackup() {
        if (!dbUrl.startsWith("jdbc:h2:file")) return;
        try { log.info("Nightly backup {}", backup()); } catch (Exception e) { log.warn("Nightly backup failed: {}", e.toString()); }
    }
    /** newest first */
    private List<File> backupFiles() {
        File[] fs = new File(dataDir, "backups").listFiles((d, n) -> n.startsWith("ku-") && n.endsWith(".sql.gz"));
        List<File> l = fs == null ? new ArrayList<>() : new ArrayList<>(Arrays.asList(fs));
        l.sort(Comparator.comparing(File::getName).reversed());
        return l;
    }
    private List<String> listBackups() {
        List<String> out = new ArrayList<>();
        for (File f : backupFiles()) { if (out.size() == 3) break; out.add(f.getName() + " · " + Math.max(1, f.length() >> 10) + " KB"); }
        return out;
    }
}
