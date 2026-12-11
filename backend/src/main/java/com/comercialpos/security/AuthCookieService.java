package com.comercialpos.security;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.Optional;
import java.util.regex.Pattern;

@Component
public class AuthCookieService {

    public static final String TAB_ID_HEADER = "X-Tab-Id";
    public static final String AUTH_COOKIE_PATH = "/api";
    private static final Pattern TAB_ID_PATTERN = Pattern.compile("^[0-9a-f]{32}$");

    private final JwtProperties jwtProperties;

    public AuthCookieService(JwtProperties jwtProperties) {
        this.jwtProperties = jwtProperties;
    }

    public String getLegacyCookieName() {
        return jwtProperties.resolvedCookieName();
    }

    public String getTabCookiePrefix() {
        return getLegacyCookieName() + "_";
    }

    public boolean isCookieSecure() {
        return jwtProperties.resolvedCookieSecure();
    }

    public String getCookieSameSite() {
        return jwtProperties.resolvedCookieSameSite();
    }

    public boolean isValidTabId(String tabId) {
        return tabId != null && TAB_ID_PATTERN.matcher(tabId).matches();
    }

    public Optional<String> extractValidTabId(HttpServletRequest request) {
        String raw = request.getHeader(TAB_ID_HEADER);
        if (raw == null) {
            return Optional.empty();
        }
        String trimmed = raw.trim();
        return isValidTabId(trimmed) ? Optional.of(trimmed) : Optional.empty();
    }

    public String buildCookieNameForTab(String tabId) {
        if (!isValidTabId(tabId)) {
            throw new IllegalArgumentException("Identificador de pestaña inválido");
        }
        return getTabCookiePrefix() + tabId;
    }

    public ResponseCookie createAuthCookie(String tabId, String jwtToken, long expirationSeconds) {
        return ResponseCookie.from(buildCookieNameForTab(tabId), jwtToken)
                .httpOnly(true)
                .secure(isCookieSecure())
                .sameSite(getCookieSameSite())
                .path(AUTH_COOKIE_PATH)
                .maxAge(Duration.ofSeconds(expirationSeconds))
                .build();
    }

    public ResponseCookie clearAuthCookie(String tabId) {
        return ResponseCookie.from(buildCookieNameForTab(tabId), "")
                .httpOnly(true)
                .secure(isCookieSecure())
                .sameSite(getCookieSameSite())
                .path(AUTH_COOKIE_PATH)
                .maxAge(Duration.ZERO)
                .build();
    }

    public ResponseCookie clearCookieByExactName(String cookieName, String path) {
        return ResponseCookie.from(cookieName, "")
                .httpOnly(true)
                .secure(isCookieSecure())
                .sameSite(getCookieSameSite())
                .path(path)
                .maxAge(Duration.ZERO)
                .build();
    }

    /**
     * Limpia de forma controlada la cookie legada COMERCIALPOS_AUTH (si aun existe en el navegador)
     * y expira unicamente cookies COMERCIALPOS_AUTH_<otroTabId> cuyos JWT ya caducaron o son invalidos,
     * sin tocar sesiones vigentes de otras pestañas.
     */
    public void cleanupLegacyAndExpiredCookies(
            HttpServletRequest request,
            HttpServletResponse response,
            String activeTabId,
            JwtService jwtService
    ) {
        Cookie[] cookies = request.getCookies();
        if (cookies == null) {
            return;
        }

        String legacyName = getLegacyCookieName();
        String prefix = getTabCookiePrefix();
        String activeCookieName = activeTabId != null ? buildCookieNameForTab(activeTabId) : null;

        for (Cookie cookie : cookies) {
            String name = cookie.getName();
            if (legacyName.equals(name)) {
                response.addHeader(HttpHeaders.SET_COOKIE, clearCookieByExactName(legacyName, "/").toString());
                response.addHeader(HttpHeaders.SET_COOKIE, clearCookieByExactName(legacyName, AUTH_COOKIE_PATH).toString());
                continue;
            }

            if (name.startsWith(prefix) && !name.equals(activeCookieName)) {
                String suffix = name.substring(prefix.length());
                String value = cookie.getValue();
                boolean invalidSuffix = !isValidTabId(suffix);
                boolean invalidOrExpiredJwt = value == null
                        || value.isBlank()
                        || jwtService.extractUsernameIfValid(value.trim()).isEmpty();
                if (invalidSuffix || invalidOrExpiredJwt) {
                    response.addHeader(HttpHeaders.SET_COOKIE, clearCookieByExactName(name, AUTH_COOKIE_PATH).toString());
                }
            }
        }
    }
}
