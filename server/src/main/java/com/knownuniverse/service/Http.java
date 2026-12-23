package com.knownuniverse.service;

import java.io.*;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;

/** Minimal GET client for the public archives. */
final class Http {
    private Http() {}
    static final int MAX = 64 << 20;

    static byte[] get(String url, int readTimeoutMs) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(20_000); c.setReadTimeout(readTimeoutMs);
        c.setRequestProperty("User-Agent", "astronomy-education-site");
        int code = c.getResponseCode();
        if (code != 200) throw new IOException("HTTP " + code + " from " + c.getURL().getHost());
        try (InputStream in = c.getInputStream()) { return read(in, MAX); }
    }
    static byte[] read(InputStream in, int max) throws IOException {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[1 << 16]; int n;
        while ((n = in.read(buf)) > 0) { bo.write(buf, 0, n); if (bo.size() > max) throw new IOException("larger than " + (max >> 20) + " MB"); }
        return bo.toByteArray();
    }
    static String enc(String s) { try { return URLEncoder.encode(s, "UTF-8"); } catch (UnsupportedEncodingException e) { throw new IllegalStateException(e); } }
}
