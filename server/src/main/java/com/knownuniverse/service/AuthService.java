package com.knownuniverse.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper;
import com.knownuniverse.mapper.AdminUserMapper;
import com.knownuniverse.model.AdminUser;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/** The only accounts are administrators; visitors read the site without signing in and nothing about them is stored. */
@Service
public class AuthService {
    private static final Logger log = LoggerFactory.getLogger(AuthService.class);
    static final long SESSION_MS = 30L * 86_400_000L, LOCK_MS = 15 * 60_000L;
    static final int MAX_FAILS = 5;
    private final AdminUserMapper users;
    private final JdbcTemplate jdbc;
    private final String adminUser, adminPassword;
    private final BCryptPasswordEncoder bcrypt = new BCryptPasswordEncoder();
    private final SecureRandom rnd = new SecureRandom();
    /** username → {failures, locked until} */
    private final Map<String, long[]> fails = new ConcurrentHashMap<>();

    public AuthService(AdminUserMapper users, JdbcTemplate jdbc, @Value("${site.admin-user:}") String adminUser, @Value("${site.admin-password:}") String adminPassword) {
        this.users = users; this.jdbc = jdbc; this.adminUser = adminUser == null ? "" : adminUser.trim(); this.adminPassword = adminPassword;
    }

    /** Create the administrator on first start: keep the password of the former account, else use the environment's. */
    @EventListener(ApplicationReadyEvent.class)
    public void bootstrap() {
        if (adminUser.isEmpty() || find(adminUser) != null) return;
        String hash = formerHash();
        if (hash == null) {
            if (adminPassword == null || adminPassword.length() < 12) { log.warn("No administrator: set KU_ADMIN_PASSWORD (12+ characters)"); return; }
            hash = bcrypt.encode(adminPassword);
        }
        AdminUser u = new AdminUser();
        u.username = adminUser; u.passwordHash = hash; u.createdAt = System.currentTimeMillis();
        users.insert(u);
        log.info("Administrator account created");
    }
    private String formerHash() {
        try {
            List<String> l = jdbc.queryForList("SELECT password_hash FROM player WHERE username = ? AND guest = 0", String.class, adminUser);
            return l.isEmpty() ? null : l.get(0);
        } catch (Exception e) { return null; }   // a fresh database has no such table
    }

    private AdminUser find(String name) { return users.selectOne(new QueryWrapper<AdminUser>().eq("username", name)); }

    public String login(String username, String password) {
        String name = username == null ? "" : username.trim();
        long now = System.currentTimeMillis();
        AdminUser u = name.isEmpty() || name.length() > 64 ? null : find(name);
        if (u == null) { bcrypt.encode("same-cost-as-a-real-check"); throw new ApiException("err.bad_login"); }
        long[] f = fails.computeIfAbsent(name, k -> new long[2]);
        synchronized (f) {
            if (f[1] > now) throw new ApiException("err.locked");
            if (password == null || !bcrypt.matches(password, u.passwordHash)) {
                if (++f[0] >= MAX_FAILS) { f[0] = 0; f[1] = now + LOCK_MS; }
                throw new ApiException("err.bad_login");
            }
            f[0] = 0; f[1] = 0;
        }
        byte[] b = new byte[32]; rnd.nextBytes(b);
        String token = hex(b);
        users.update(null, new UpdateWrapper<AdminUser>().eq("id", u.id).set("token_hash", sha(token)).set("token_expires", now + SESSION_MS).set("last_login", now));
        return token;
    }

    /** The signed-in administrator, or an auth error (HTTP 401). */
    public AdminUser require(String token) {
        AdminUser u = token == null || token.length() != 64 ? null : users.selectOne(new QueryWrapper<AdminUser>().eq("token_hash", sha(token)));
        if (u == null || u.tokenExpires == null || u.tokenExpires < System.currentTimeMillis()) throw new ApiException("auth.required");
        return u;
    }
    public void logout(String token) {
        users.update(null, new UpdateWrapper<AdminUser>().eq("id", require(token).id).set("token_hash", null).set("token_expires", null));
    }
    /** Changing the password ends every session, including the current one. */
    public void changePassword(String token, String old, String next) {
        AdminUser u = require(token);
        if (old == null || !bcrypt.matches(old, u.passwordHash)) throw new ApiException("err.bad_login");
        if (next == null || next.length() < 12 || next.length() > 72) throw new ApiException("err.bad_password");
        users.update(null, new UpdateWrapper<AdminUser>().eq("id", u.id).set("password_hash", bcrypt.encode(next)).set("token_hash", null).set("token_expires", null));
    }

    private static String sha(String s) {
        try { return hex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8))); } catch (Exception e) { throw new IllegalStateException(e); }
    }
    private static String hex(byte[] b) { StringBuilder s = new StringBuilder(); for (byte x : b) s.append(String.format("%02x", x)); return s.toString(); }
}
