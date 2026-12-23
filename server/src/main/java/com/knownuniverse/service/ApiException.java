package com.knownuniverse.service;

/** Error carrying an i18n code; the client translates it. */
public class ApiException extends RuntimeException {
    public final String code;
    /** technical detail shown to the operator (never contains secrets) */
    public final String detail;
    public ApiException(String code) { this(code, null); }
    public ApiException(String code, String detail) { super(code + (detail == null ? "" : ": " + detail)); this.code = code; this.detail = detail; }
}
