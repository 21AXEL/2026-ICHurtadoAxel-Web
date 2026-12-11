package com.comercialpos.security;

import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;

@Configuration
@EnableMethodSecurity
public class SecurityConfig {

    private final JwtAuthenticationFilter jwtAuthenticationFilter;

    public SecurityConfig(JwtAuthenticationFilter jwtAuthenticationFilter) {
        this.jwtAuthenticationFilter = jwtAuthenticationFilter;
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        return http
                .csrf(AbstractHttpConfigurer::disable)
                .httpBasic(AbstractHttpConfigurer::disable)
                .formLogin(AbstractHttpConfigurer::disable)
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers(HttpMethod.POST, "/api/auth/login").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/auth/me")
                                .hasAnyRole("ADMINISTRADOR", "ENCARGADO_INVENTARIO", "CAJERO")

                        // Gerente / Dueno (ADMINISTRADOR): empleados, analiticas, metas y rutas administrativas
                        .requestMatchers("/api/admin/**", "/api/usuarios/**", "/api/analiticas/**", "/api/metas/**")
                                .hasRole("ADMINISTRADOR")

                        // Catalogo (productos, variantes y precios): lectura para los 3 roles; creacion/edicion exclusiva ADMINISTRADOR
                        .requestMatchers(HttpMethod.GET, "/api/categorias/**", "/api/productos/**", "/api/variantes/**")
                                .hasAnyRole("ADMINISTRADOR", "ENCARGADO_INVENTARIO", "CAJERO")
                        .requestMatchers("/api/categorias/**", "/api/productos/**", "/api/variantes/**")
                                .hasRole("ADMINISTRADOR")

                        // Inventario (entradas, correcciones y bajas por danos): ENCARGADO_INVENTARIO y ADMINISTRADOR
                        .requestMatchers("/api/inventario/**")
                                .hasAnyRole("ADMINISTRADOR", "ENCARGADO_INVENTARIO")

                        // Operaciones comerciales y caja (ventas, clientes, Plan Separe, caja): CAJERO y ADMINISTRADOR
                        .requestMatchers("/api/ventas/**", "/api/clientes/**", "/api/planes-separe/**", "/api/caja/**")
                                .hasAnyRole("ADMINISTRADOR", "CAJERO")

                        .requestMatchers("/api/**")
                                .hasAnyRole("ADMINISTRADOR", "ENCARGADO_INVENTARIO", "CAJERO")
                        .anyRequest().authenticated()
                )
                .exceptionHandling(ex -> ex
                        .authenticationEntryPoint((request, response, authException) ->
                                writeErrorResponse(
                                        response,
                                        HttpServletResponse.SC_UNAUTHORIZED,
                                        "UNAUTHORIZED",
                                        "Autenticación requerida o sesión inválida",
                                        request.getRequestURI()
                                ))
                        .accessDeniedHandler((request, response, accessDeniedException) ->
                                writeErrorResponse(
                                        response,
                                        HttpServletResponse.SC_FORBIDDEN,
                                        "FORBIDDEN",
                                        "No tiene permisos para acceder a este recurso",
                                        request.getRequestURI()
                                ))
                )
                .addFilterBefore(jwtAuthenticationFilter, UsernamePasswordAuthenticationFilter.class)
                .build();
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    private void writeErrorResponse(
            HttpServletResponse response,
            int status,
            String error,
            String message,
            String path
    ) throws IOException {
        response.setStatus(status);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        String json = String.format(
                "{\"timestamp\":\"%s\",\"status\":%d,\"error\":\"%s\",\"message\":\"%s\",\"path\":\"%s\"}",
                OffsetDateTime.now(),
                status,
                escapeJson(error),
                escapeJson(message),
                escapeJson(path)
        );
        response.getWriter().write(json);
    }

    private String escapeJson(String value) {
        if (value == null) {
            return "";
        }
        return value.replace("\\", "\\\\").replace("\"", "\\\"");
    }
}

