package com.comercialpos.controller;

import com.comercialpos.dto.auth.LoginRequest;
import com.comercialpos.dto.auth.LoginResponse;
import com.comercialpos.dto.auth.UsuarioProfileResponse;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.security.AuthCookieService;
import com.comercialpos.security.AuthenticatedUser;
import com.comercialpos.security.JwtService;
import com.comercialpos.service.AuthService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService authService;
    private final AuthCookieService authCookieService;
    private final JwtService jwtService;

    public AuthController(
            AuthService authService,
            AuthCookieService authCookieService,
            JwtService jwtService
    ) {
        this.authService = authService;
        this.authCookieService = authCookieService;
        this.jwtService = jwtService;
    }

    @PostMapping("/login")
    public ResponseEntity<LoginResponse> login(
            @Valid @RequestBody LoginRequest request,
            HttpServletRequest httpRequest,
            HttpServletResponse httpResponse
    ) {
        String tabId = authCookieService.extractValidTabId(httpRequest)
                .orElseThrow(() -> new BusinessValidationException(
                        "Identificador de pestaña (X-Tab-Id) ausente o inválido"
                ));

        LoginResponse loginResult = authService.login(request);
        ResponseCookie authCookie = authCookieService.createAuthCookie(
                tabId,
                loginResult.token(),
                loginResult.expiresInSeconds()
        );
        httpResponse.addHeader(HttpHeaders.SET_COOKIE, authCookie.toString());

        // Limpia la cookie legada COMERCIALPOS_AUTH y cookies de otras pestañas ya caducadas
        authCookieService.cleanupLegacyAndExpiredCookies(httpRequest, httpResponse, tabId, jwtService);

        // No exponer el JWT en el cuerpo JSON; se entrega unicamente mediante cookie HttpOnly.
        LoginResponse safeResponse = new LoginResponse(
                null,
                "HttpOnlyCookie",
                loginResult.expiresInSeconds(),
                loginResult.usuario()
        );
        return ResponseEntity.ok(safeResponse);
    }

    @PostMapping("/logout")
    public ResponseEntity<Map<String, String>> logout(
            HttpServletRequest httpRequest,
            HttpServletResponse httpResponse
    ) {
        String tabId = authCookieService.extractValidTabId(httpRequest)
                .orElseThrow(() -> new BusinessValidationException(
                        "Identificador de pestaña (X-Tab-Id) ausente o inválido"
                ));

        ResponseCookie clearCookie = authCookieService.clearAuthCookie(tabId);
        httpResponse.addHeader(HttpHeaders.SET_COOKIE, clearCookie.toString());
        authCookieService.cleanupLegacyAndExpiredCookies(httpRequest, httpResponse, tabId, jwtService);
        SecurityContextHolder.clearContext();
        return ResponseEntity.ok(Map.of("message", "Sesión cerrada correctamente"));
    }

    @GetMapping("/csrf")
    public ResponseEntity<Map<String, String>> csrf(CsrfToken csrfToken) {
        return ResponseEntity.ok(Map.of(
                "headerName", csrfToken.getHeaderName(),
                "parameterName", csrfToken.getParameterName()
        ));
    }

    @GetMapping("/me")
    public ResponseEntity<UsuarioProfileResponse> me(@AuthenticationPrincipal AuthenticatedUser authenticatedUser) {
        return ResponseEntity.ok(authService.obtenerPerfilActual(authenticatedUser));
    }
}
