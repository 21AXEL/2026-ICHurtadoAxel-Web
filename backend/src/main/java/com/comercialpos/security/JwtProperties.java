package com.comercialpos.security;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app.security.jwt")
public record JwtProperties(
        String secret,
        long expirationSeconds,
        String cookieName,
        Boolean cookieSecure,
        String cookieSameSite
) {
    public String resolvedCookieName() {
        return (cookieName == null || cookieName.isBlank()) ? "COMERCIALPOS_AUTH" : cookieName.trim();
    }

    public boolean resolvedCookieSecure() {
        // Por defecto true (obligatorio en HTTPS de produccion); en HTTP local se configura explicitamente false.
        return cookieSecure == null || cookieSecure;
    }

    public String resolvedCookieSameSite() {
        return (cookieSameSite == null || cookieSameSite.isBlank()) ? "Lax" : cookieSameSite.trim();
    }
}
