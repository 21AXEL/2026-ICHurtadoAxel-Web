package com.comercialpos.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.util.Set;

/**
 * Valida la cabecera Origin (y Referer como respaldo) en operaciones de escritura y autenticacion
 * (POST, PUT, PATCH, DELETE) para impedir solicitudes cross-origin maliciosas.
 */
@Component
public class OriginValidationFilter extends OncePerRequestFilter {

    private static final Set<String> SAFE_METHODS = Set.of("GET", "HEAD", "OPTIONS", "TRACE");

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        if (SAFE_METHODS.contains(request.getMethod())) {
            filterChain.doFilter(request, response);
            return;
        }

        String originHeader = request.getHeader(HttpHeaders.ORIGIN);
        String refererHeader = request.getHeader(HttpHeaders.REFERER);

        if (originHeader != null && !originHeader.isBlank()) {
            if (!isSameOrigin(originHeader.trim(), request)) {
                rejectForbiddenOrigin(response, request.getRequestURI());
                return;
            }
        } else if (refererHeader != null && !refererHeader.isBlank()) {
            if (!isSameOrigin(refererHeader.trim(), request)) {
                rejectForbiddenOrigin(response, request.getRequestURI());
                return;
            }
        }

        filterChain.doFilter(request, response);
    }

    private boolean isSameOrigin(String candidateUrl, HttpServletRequest request) {
        if ("null".equalsIgnoreCase(candidateUrl)) {
            return false;
        }
        try {
            URI candidate = URI.create(candidateUrl);
            String candidateScheme = candidate.getScheme();
            String candidateHost = candidate.getHost();
            if (candidateScheme == null || candidateHost == null) {
                return false;
            }
            int candidatePort = effectivePort(candidateScheme, candidate.getPort());

            String expectedScheme = resolveExpectedScheme(request);
            HostAndPort expectedHostPort = resolveExpectedHostPort(request, expectedScheme);

            return candidateScheme.equalsIgnoreCase(expectedScheme)
                    && candidateHost.equalsIgnoreCase(expectedHostPort.host())
                    && candidatePort == expectedHostPort.port();
        } catch (IllegalArgumentException ex) {
            return false;
        }
    }

    private String resolveExpectedScheme(HttpServletRequest request) {
        String forwardedProto = request.getHeader("X-Forwarded-Proto");
        if (forwardedProto != null && !forwardedProto.isBlank()) {
            return forwardedProto.split(",")[0].trim();
        }
        return request.getScheme();
    }

    private HostAndPort resolveExpectedHostPort(HttpServletRequest request, String scheme) {
        String hostHeader = request.getHeader(HttpHeaders.HOST);
        if (hostHeader != null && !hostHeader.isBlank()) {
            String trimmed = hostHeader.trim();
            URI parsed = URI.create(scheme + "://" + trimmed);
            if (parsed.getHost() != null) {
                return new HostAndPort(parsed.getHost(), effectivePort(scheme, parsed.getPort()));
            }
        }
        return new HostAndPort(request.getServerName(), effectivePort(scheme, request.getServerPort()));
    }

    private int effectivePort(String scheme, int port) {
        if (port > 0) {
            return port;
        }
        return "https".equalsIgnoreCase(scheme) ? 443 : 80;
    }

    private void rejectForbiddenOrigin(HttpServletResponse response, String path) throws IOException {
        response.setStatus(HttpServletResponse.SC_FORBIDDEN);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        String escapedPath = path == null ? "" : path.replace("\\", "\\\\").replace("\"", "\\\"");
        String json = String.format(
                "{\"timestamp\":\"%s\",\"status\":403,\"error\":\"FORBIDDEN\",\"message\":\"Origen de solicitud no permitido\",\"path\":\"%s\"}",
                OffsetDateTime.now(),
                escapedPath
        );
        response.getWriter().write(json);
    }

    private record HostAndPort(String host, int port) {
    }
}

