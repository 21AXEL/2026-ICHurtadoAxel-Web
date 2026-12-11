package com.comercialpos.security;

import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.repository.UsuarioRepository;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.List;
import java.util.Optional;

@Component
public class JwtAuthenticationFilter extends OncePerRequestFilter {

    private final JwtService jwtService;
    private final UsuarioRepository usuarioRepository;
    private final AuthCookieService authCookieService;

    public JwtAuthenticationFilter(
            JwtService jwtService,
            UsuarioRepository usuarioRepository,
            AuthCookieService authCookieService
    ) {
        this.jwtService = jwtService;
        this.usuarioRepository = usuarioRepository;
        this.authCookieService = authCookieService;
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        if (SecurityContextHolder.getContext().getAuthentication() == null) {
            // Seleccion estricta y exclusiva por X-Tab-Id: sin fallback a otra cookie ni a Bearer.
            Optional<String> tokenOpt = resolveTabCookieToken(request);
            if (tokenOpt.isPresent()) {
                Optional<String> usernameOpt = jwtService.extractUsernameIfValid(tokenOpt.get());

                if (usernameOpt.isPresent()) {
                    Optional<Usuario> usuarioOpt = usuarioRepository.findByUsername(usernameOpt.get());
                    if (usuarioOpt.isPresent() && usuarioOpt.get().isActivo()) {
                        Usuario usuario = usuarioOpt.get();
                        AuthenticatedUser principal = new AuthenticatedUser(
                                usuario.getId(),
                                usuario.getUsername(),
                                usuario.getNombreCompleto(),
                                usuario.getRol(),
                                usuario.isActivo()
                        );
                        List<SimpleGrantedAuthority> authorities = List.of(
                                new SimpleGrantedAuthority("ROLE_" + usuario.getRol().name())
                        );
                        UsernamePasswordAuthenticationToken authentication =
                                new UsernamePasswordAuthenticationToken(principal, null, authorities);
                        authentication.setDetails(new WebAuthenticationDetailsSource().buildDetails(request));
                        SecurityContextHolder.getContext().setAuthentication(authentication);
                    }
                }
            }
        }

        filterChain.doFilter(request, response);
    }

    private Optional<String> resolveTabCookieToken(HttpServletRequest request) {
        Optional<String> tabIdOpt = authCookieService.extractValidTabId(request);
        if (tabIdOpt.isEmpty()) {
            return Optional.empty();
        }

        Cookie[] cookies = request.getCookies();
        if (cookies == null) {
            return Optional.empty();
        }

        String expectedCookieName = authCookieService.buildCookieNameForTab(tabIdOpt.get());
        for (Cookie cookie : cookies) {
            if (expectedCookieName.equals(cookie.getName())
                    && cookie.getValue() != null
                    && !cookie.getValue().isBlank()) {
                return Optional.of(cookie.getValue().trim());
            }
        }
        return Optional.empty();
    }
}
