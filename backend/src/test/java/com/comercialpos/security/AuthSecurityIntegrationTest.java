package com.comercialpos.security;

import com.comercialpos.controller.AuthController;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.exception.GlobalExceptionHandler;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.service.AuthService;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.MACSigner;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = {AuthController.class, AuthSecurityIntegrationTest.TestRbacProbeController.class})
@Import({
        SecurityConfig.class,
        AuthCookieService.class,
        CsrfCookieFilter.class,
        OriginValidationFilter.class,
        JwtService.class,
        JwtAuthenticationFilter.class,
        AuthService.class,
        GlobalExceptionHandler.class,
        AuthSecurityIntegrationTest.JwtPropsConfig.class,
        AuthSecurityIntegrationTest.TestRbacProbeController.class
})
@TestPropertySource(properties = {
        "app.security.jwt.secret=Test_JWT_Secret_Key_32_Bytes_Minimum_Length_12345!",
        "app.security.jwt.expiration-seconds=28800",
        "app.security.jwt.cookie-name=COMERCIALPOS_AUTH",
        "app.security.jwt.cookie-secure=false",
        "app.security.jwt.cookie-same-site=Lax"
})
class AuthSecurityIntegrationTest {

    private static final String TEST_SECRET = "Test_JWT_Secret_Key_32_Bytes_Minimum_Length_12345!";
    private static final String LEGACY_COOKIE = "COMERCIALPOS_AUTH";
    private static final String CSRF_TOKEN = "test-csrf-token-value-123456";

    private static final String TAB_ADMIN = "11111111111111111111111111111111";
    private static final String TAB_CAJERO = "22222222222222222222222222222222";
    private static final String TAB_INV = "33333333333333333333333333333333";
    private static final String TAB_DUPLICATED = "44444444444444444444444444444444";
    private static final String TAB_EXPIRED = "55555555555555555555555555555555";

    @EnableConfigurationProperties(JwtProperties.class)
    static class JwtPropsConfig {
    }

    @RestController
    static class TestRbacProbeController {
        @GetMapping("/api/admin/probe")
        public String adminProbe() {
            return "ok-admin";
        }

        @GetMapping("/api/analiticas/probe")
        public String analiticasProbe() {
            return "ok-analiticas";
        }

        @PostMapping("/api/metas/probe")
        public String metasProbe() {
            return "ok-metas";
        }

        @GetMapping("/api/productos/probe")
        public String productosReadProbe() {
            return "ok-productos-read";
        }

        @PostMapping("/api/productos/probe")
        public String productosWriteProbe() {
            return "ok-productos-write";
        }

        @PostMapping("/api/inventario/probe")
        public String inventarioWriteProbe() {
            return "ok-inventario-write";
        }

        @PostMapping("/api/ventas/probe")
        public String ventasWriteProbe() {
            return "ok-ventas-write";
        }

        @PostMapping("/api/caja/probe")
        public String cajaWriteProbe() {
            return "ok-caja-write";
        }

        @PostMapping("/api/planes-separe/probe")
        public String planSepareWriteProbe() {
            return "ok-plan-separe-write";
        }
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private JwtService jwtService;

    @MockitoBean
    private UsuarioRepository usuarioRepository;

    private Usuario adminActivo;
    private Usuario encargadoInventarioActivo;
    private Usuario cajeroActivo;

    @BeforeEach
    void setUp() {
        adminActivo = new Usuario("admin", passwordEncoder.encode("ClaveAdmin123!"), "Gerente Prueba", RolUsuario.ADMINISTRADOR, true);
        adminActivo.setId(1L);

        encargadoInventarioActivo = new Usuario("inventario1", passwordEncoder.encode("ClaveInv123!"), "Encargado Inventario", RolUsuario.ENCARGADO_INVENTARIO, true);
        encargadoInventarioActivo.setId(2L);

        cajeroActivo = new Usuario("cajero1", passwordEncoder.encode("ClaveCajero123!"), "Cajero Prueba", RolUsuario.CAJERO, true);
        cajeroActivo.setId(3L);
    }

    private Cookie tabCookie(String tabId, String jwt) {
        return new Cookie(LEGACY_COOKIE + "_" + tabId, jwt);
    }

    private MockHttpServletRequestBuilder withCsrf(MockHttpServletRequestBuilder builder) {
        return builder
                .cookie(new Cookie("XSRF-TOKEN", CSRF_TOKEN))
                .header("X-XSRF-TOKEN", CSRF_TOKEN);
    }

    private Cookie extractTabAuthCookie(MvcResult result, String tabId) {
        String expectedName = LEGACY_COOKIE + "_" + tabId;
        List<String> setCookies = result.getResponse().getHeaders(HttpHeaders.SET_COOKIE);
        String authHeader = setCookies.stream()
                .filter(h -> h.startsWith(expectedName + "="))
                .findFirst()
                .orElseThrow(() -> new AssertionError("No se emitió la cookie HttpOnly " + expectedName));
        assertThat(authHeader).contains("HttpOnly");
        assertThat(authHeader).contains("SameSite=Lax");
        assertThat(authHeader).contains("Path=/api");
        assertThat(authHeader).contains("Max-Age=28800");
        String value = authHeader.substring((expectedName + "=").length(), authHeader.indexOf(';'));
        return new Cookie(expectedName, value);
    }

    @Test
    void tresSesionesSimultaneasEnUnMismoNavegadorMantienenIdentidadRolYF5Independientes() throws Exception {
        when(usuarioRepository.findByUsername("admin")).thenReturn(Optional.of(adminActivo));
        when(usuarioRepository.findByUsername("cajero1")).thenReturn(Optional.of(cajeroActivo));
        when(usuarioRepository.findByUsername("inventario1")).thenReturn(Optional.of(encargadoInventarioActivo));

        // 1. Login de las 3 pestañas con distintos X-Tab-Id
        MvcResult adminLogin = mockMvc.perform(withCsrf(post("/api/auth/login"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .header(HttpHeaders.HOST, "127.0.0.1:3000")
                        .header(HttpHeaders.ORIGIN, "http://127.0.0.1:3000")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"admin\",\"password\":\"ClaveAdmin123!\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.token").doesNotExist())
                .andExpect(jsonPath("$.tokenType").value("HttpOnlyCookie"))
                .andExpect(jsonPath("$.usuario.rol").value("ADMINISTRADOR"))
                .andReturn();
        Cookie adminCookie = extractTabAuthCookie(adminLogin, TAB_ADMIN);

        MvcResult cajeroLogin = mockMvc.perform(withCsrf(post("/api/auth/login"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO)
                        .header(HttpHeaders.HOST, "127.0.0.1:3000")
                        .header(HttpHeaders.ORIGIN, "http://127.0.0.1:3000")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"cajero1\",\"password\":\"ClaveCajero123!\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.usuario.rol").value("CAJERO"))
                .andReturn();
        Cookie cajeroCookie = extractTabAuthCookie(cajeroLogin, TAB_CAJERO);

        MvcResult invLogin = mockMvc.perform(withCsrf(post("/api/auth/login"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .header(HttpHeaders.HOST, "127.0.0.1:3000")
                        .header(HttpHeaders.ORIGIN, "http://127.0.0.1:3000")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"inventario1\",\"password\":\"ClaveInv123!\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.usuario.rol").value("ENCARGADO_INVENTARIO"))
                .andReturn();
        Cookie invCookie = extractTabAuthCookie(invLogin, TAB_INV);

        // Simulacion de un mismo perfil Chrome: todas las cookies se envian juntas en el jar
        Cookie[] sharedBrowserJar = {adminCookie, cajeroCookie, invCookie};

        // 2. Simulacion de F5 en cada pestaña: cada una recupera exclusivamente su propia identidad
        mockMvc.perform(get("/api/auth/me").header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN).cookie(sharedBrowserJar))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value("admin"))
                .andExpect(jsonPath("$.rol").value("ADMINISTRADOR"));

        mockMvc.perform(get("/api/auth/me").header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO).cookie(sharedBrowserJar))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value("cajero1"))
                .andExpect(jsonPath("$.rol").value("CAJERO"));

        mockMvc.perform(get("/api/auth/me").header(AuthCookieService.TAB_ID_HEADER, TAB_INV).cookie(sharedBrowserJar))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value("inventario1"))
                .andExpect(jsonPath("$.rol").value("ENCARGADO_INVENTARIO"));

        // 3. Roles cruzados: aunque la cookie de admin este en el mismo navegador, cajero e inventario siguen bloqueados
        mockMvc.perform(get("/api/admin/probe").header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO).cookie(sharedBrowserJar))
                .andExpect(status().isForbidden());
        mockMvc.perform(withCsrf(post("/api/productos/probe")).header(AuthCookieService.TAB_ID_HEADER, TAB_INV).cookie(sharedBrowserJar))
                .andExpect(status().isForbidden());
        mockMvc.perform(withCsrf(post("/api/ventas/probe")).header(AuthCookieService.TAB_ID_HEADER, TAB_INV).cookie(sharedBrowserJar))
                .andExpect(status().isForbidden());

        // 4. Pestaña duplicada que obtuvo un nuevo tabId no hereda la sesion original (401), mientras la original sigue viva
        mockMvc.perform(get("/api/auth/me").header(AuthCookieService.TAB_ID_HEADER, TAB_DUPLICATED).cookie(sharedBrowserJar))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/auth/me").header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN).cookie(sharedBrowserJar))
                .andExpect(status().isOk());

        // 5. Logout independiente de Cajero: limpia SOLO su cookie sin afectar a Admin ni a Inventario
        MvcResult logoutCajero = mockMvc.perform(withCsrf(post("/api/auth/logout"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO)
                        .cookie(sharedBrowserJar))
                .andExpect(status().isOk())
                .andReturn();

        List<String> logoutCookies = logoutCajero.getResponse().getHeaders(HttpHeaders.SET_COOKIE);
        assertThat(logoutCookies).anySatisfy(h -> {
            assertThat(h).startsWith(LEGACY_COOKIE + "_" + TAB_CAJERO + "=");
            assertThat(h).contains("Path=/api");
            assertThat(h).contains("Max-Age=0");
        });
        assertThat(logoutCookies).noneMatch(h -> h.startsWith(LEGACY_COOKIE + "_" + TAB_ADMIN + "="));
        assertThat(logoutCookies).noneMatch(h -> h.startsWith(LEGACY_COOKIE + "_" + TAB_INV + "="));

        // Sin la cookie de Cajero en el jar, Cajero recibe 401 pero Admin e Inventario siguen 200 OK
        Cookie[] jarAfterCajeroLogout = {adminCookie, invCookie};
        mockMvc.perform(get("/api/auth/me").header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO).cookie(jarAfterCajeroLogout))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/auth/me").header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN).cookie(jarAfterCajeroLogout))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.rol").value("ADMINISTRADOR"));
        mockMvc.perform(get("/api/auth/me").header(AuthCookieService.TAB_ID_HEADER, TAB_INV).cookie(jarAfterCajeroLogout))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.rol").value("ENCARGADO_INVENTARIO"));
    }

    @Test
    void tabIdInvalidoOAusenteNoHaceFallbackAOtraCookieNiABearer() throws Exception {
        when(usuarioRepository.findByUsername("admin")).thenReturn(Optional.of(adminActivo));
        String validAdminJwt = jwtService.generateToken(adminActivo);
        Cookie adminTabCookie = tabCookie(TAB_ADMIN, validAdminJwt);
        Cookie legacyCookie = new Cookie(LEGACY_COOKIE, validAdminJwt);

        // Login sin X-Tab-Id o con X-Tab-Id invalido -> 400
        mockMvc.perform(withCsrf(post("/api/auth/login"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"admin\",\"password\":\"ClaveAdmin123!\"}"))
                .andExpect(status().isBadRequest());

        mockMvc.perform(withCsrf(post("/api/auth/login"))
                        .header(AuthCookieService.TAB_ID_HEADER, "invalido-no-128bits")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"admin\",\"password\":\"ClaveAdmin123!\"}"))
                .andExpect(status().isBadRequest());

        // GET /api/auth/me sin X-Tab-Id (aunque se envie Bearer, legacy cookie y cookie de otra pestaña) -> 401
        mockMvc.perform(get("/api/auth/me")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + validAdminJwt)
                        .cookie(adminTabCookie, legacyCookie))
                .andExpect(status().isUnauthorized());

        // GET /api/auth/me con X-Tab-Id valido pero sin su propia cookie (aun enviando Bearer + otra cookie) -> 401
        mockMvc.perform(get("/api/auth/me")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_DUPLICATED)
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + validAdminJwt)
                        .cookie(adminTabCookie, legacyCookie))
                .andExpect(status().isUnauthorized());

        // GET /api/auth/me con X-Tab-Id invalido -> 401
        mockMvc.perform(get("/api/auth/me")
                        .header(AuthCookieService.TAB_ID_HEADER, "ABCDEF1234567890ABCDEF1234567890")
                        .cookie(adminTabCookie))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void loginLimpiaCookieLegadaYCookiesCaducadasSinAfectarSesionesVigentesDeOtrasPestanas() throws Exception {
        when(usuarioRepository.findByUsername("admin")).thenReturn(Optional.of(adminActivo));

        String validCajeroJwt = jwtService.generateToken(cajeroActivo);
        JWTClaimsSet expiredClaims = new JWTClaimsSet.Builder()
                .subject("admin")
                .claim("rol", "ADMINISTRADOR")
                .issueTime(Date.from(Instant.now().minusSeconds(7200)))
                .expirationTime(Date.from(Instant.now().minusSeconds(60)))
                .build();
        SignedJWT expiredJwt = new SignedJWT(new JWSHeader(JWSAlgorithm.HS256), expiredClaims);
        expiredJwt.sign(new MACSigner(TEST_SECRET.getBytes(StandardCharsets.UTF_8)));

        Cookie legacyCookie = new Cookie(LEGACY_COOKIE, validCajeroJwt);
        Cookie expiredOtherTabCookie = tabCookie(TAB_EXPIRED, expiredJwt.serialize());
        Cookie validOtherTabCookie = tabCookie(TAB_CAJERO, validCajeroJwt);

        MvcResult result = mockMvc.perform(withCsrf(post("/api/auth/login"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .cookie(legacyCookie, expiredOtherTabCookie, validOtherTabCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"admin\",\"password\":\"ClaveAdmin123!\"}"))
                .andExpect(status().isOk())
                .andReturn();

        List<String> setCookies = result.getResponse().getHeaders(HttpHeaders.SET_COOKIE);
        // Cookie legada limpiada en / y /api
        assertThat(setCookies).anySatisfy(h -> {
            assertThat(h).startsWith(LEGACY_COOKIE + "=;");
            assertThat(h).contains("Path=/;");
            assertThat(h).contains("Max-Age=0");
        });
        assertThat(setCookies).anySatisfy(h -> {
            assertThat(h).startsWith(LEGACY_COOKIE + "=;");
            assertThat(h).contains("Path=/api");
            assertThat(h).contains("Max-Age=0");
        });
        // Cookie caducada de otra pestaña purgada
        assertThat(setCookies).anySatisfy(h -> {
            assertThat(h).startsWith(LEGACY_COOKIE + "_" + TAB_EXPIRED + "=");
            assertThat(h).contains("Max-Age=0");
        });
        // Cookie vigente de Cajero intacta (NO se emite Set-Cookie de expiracion para ella)
        assertThat(setCookies).noneMatch(h -> h.startsWith(LEGACY_COOKIE + "_" + TAB_CAJERO + "="));
    }

    @Test
    void originCruzadoYCsrfFaltanteSonRechazadosEnLoginYEscrituras() throws Exception {
        when(usuarioRepository.findByUsername("admin")).thenReturn(Optional.of(adminActivo));
        Cookie adminCookie = tabCookie(TAB_ADMIN, jwtService.generateToken(adminActivo));

        // 1. Origin malicioso en login -> 403
        mockMvc.perform(withCsrf(post("/api/auth/login"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .header(HttpHeaders.HOST, "127.0.0.1:3000")
                        .header(HttpHeaders.ORIGIN, "https://atacante.example")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"admin\",\"password\":\"ClaveAdmin123!\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.message").value("Origen de solicitud no permitido"));

        // 2. Origin: null en escritura -> 403
        mockMvc.perform(withCsrf(post("/api/productos/probe"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .header(HttpHeaders.HOST, "127.0.0.1:3000")
                        .header(HttpHeaders.ORIGIN, "null")
                        .cookie(adminCookie))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.message").value("Origen de solicitud no permitido"));

        // 3. Login sin CSRF -> 403
        mockMvc.perform(post("/api/auth/login")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"admin\",\"password\":\"ClaveAdmin123!\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.message").value("Token CSRF faltante o inválido"));

        // 4. Escritura sin cabecera X-XSRF-TOKEN -> 403
        mockMvc.perform(post("/api/productos/probe")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .cookie(adminCookie))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.message").value("Token CSRF faltante o inválido"));

        // 5. Escritura con Origin valido + CSRF valido + cookie de pestaña -> 200 OK
        mockMvc.perform(withCsrf(post("/api/productos/probe"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .header(HttpHeaders.HOST, "127.0.0.1:3000")
                        .header(HttpHeaders.ORIGIN, "http://127.0.0.1:3000")
                        .cookie(adminCookie))
                .andExpect(status().isOk());
    }

    @Test
    void endpointCsrfEmiteCookieXsrfTokenParaSpa() throws Exception {
        MvcResult result = mockMvc.perform(get("/api/auth/csrf"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.headerName").value("X-XSRF-TOKEN"))
                .andReturn();

        List<String> setCookies = result.getResponse().getHeaders(HttpHeaders.SET_COOKIE);
        assertThat(setCookies).anySatisfy(h -> assertThat(h).startsWith("XSRF-TOKEN="));
    }

    @Test
    void loginConContrasenaIncorrectaOUsuarioDesactivadoRetorna401() throws Exception {
        when(usuarioRepository.findByUsername("admin")).thenReturn(Optional.of(adminActivo));
        mockMvc.perform(withCsrf(post("/api/auth/login"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"admin\",\"password\":\"Incorrecta\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.status").value(401));

        cajeroActivo.setActivo(false);
        when(usuarioRepository.findByUsername("cajero1")).thenReturn(Optional.of(cajeroActivo));
        mockMvc.perform(withCsrf(post("/api/auth/login"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"cajero1\",\"password\":\"ClaveCajero123!\"}"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void meConJwtInvalidoExpiradoODesactivadoEnBdRetorna401() throws Exception {
        mockMvc.perform(get("/api/auth/me")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .cookie(tabCookie(TAB_ADMIN, "token.invalido.manipulado")))
                .andExpect(status().isUnauthorized());

        JWTClaimsSet expiredClaims = new JWTClaimsSet.Builder()
                .subject("admin")
                .claim("rol", "ADMINISTRADOR")
                .issueTime(Date.from(Instant.now().minusSeconds(7200)))
                .expirationTime(Date.from(Instant.now().minusSeconds(60)))
                .build();
        SignedJWT expiredJwt = new SignedJWT(new JWSHeader(JWSAlgorithm.HS256), expiredClaims);
        expiredJwt.sign(new MACSigner(TEST_SECRET.getBytes(StandardCharsets.UTF_8)));

        when(usuarioRepository.findByUsername("admin")).thenReturn(Optional.of(adminActivo));
        mockMvc.perform(get("/api/auth/me")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .cookie(tabCookie(TAB_ADMIN, expiredJwt.serialize())))
                .andExpect(status().isUnauthorized());

        Cookie validUnexpiredCookie = tabCookie(TAB_CAJERO, jwtService.generateToken(cajeroActivo));
        cajeroActivo.setActivo(false);
        when(usuarioRepository.findByUsername("cajero1")).thenReturn(Optional.of(cajeroActivo));
        mockMvc.perform(get("/api/auth/me")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO)
                        .cookie(validUnexpiredCookie))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void rbacPermisosDefinitivosPorPestana() throws Exception {
        Cookie adminCookie = tabCookie(TAB_ADMIN, jwtService.generateToken(adminActivo));
        Cookie cajeroCookie = tabCookie(TAB_CAJERO, jwtService.generateToken(cajeroActivo));
        Cookie invCookie = tabCookie(TAB_INV, jwtService.generateToken(encargadoInventarioActivo));

        when(usuarioRepository.findByUsername("admin")).thenReturn(Optional.of(adminActivo));
        when(usuarioRepository.findByUsername("cajero1")).thenReturn(Optional.of(cajeroActivo));
        when(usuarioRepository.findByUsername("inventario1")).thenReturn(Optional.of(encargadoInventarioActivo));

        // Encargado de inventario
        mockMvc.perform(get("/api/productos/probe").header(AuthCookieService.TAB_ID_HEADER, TAB_INV).cookie(invCookie)).andExpect(status().isOk());
        mockMvc.perform(withCsrf(post("/api/inventario/probe")).header(AuthCookieService.TAB_ID_HEADER, TAB_INV).cookie(invCookie)).andExpect(status().isOk());
        mockMvc.perform(withCsrf(post("/api/productos/probe")).header(AuthCookieService.TAB_ID_HEADER, TAB_INV).cookie(invCookie)).andExpect(status().isForbidden());
        mockMvc.perform(withCsrf(post("/api/metas/probe")).header(AuthCookieService.TAB_ID_HEADER, TAB_INV).cookie(invCookie)).andExpect(status().isForbidden());

        // Cajero
        mockMvc.perform(get("/api/productos/probe").header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO).cookie(cajeroCookie)).andExpect(status().isOk());
        mockMvc.perform(withCsrf(post("/api/ventas/probe")).header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO).cookie(cajeroCookie)).andExpect(status().isOk());
        mockMvc.perform(withCsrf(post("/api/caja/probe")).header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO).cookie(cajeroCookie)).andExpect(status().isOk());
        mockMvc.perform(withCsrf(post("/api/planes-separe/probe")).header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO).cookie(cajeroCookie)).andExpect(status().isOk());
        mockMvc.perform(withCsrf(post("/api/inventario/probe")).header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO).cookie(cajeroCookie)).andExpect(status().isForbidden());

        // Gerente / Dueno
        mockMvc.perform(get("/api/admin/probe").header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN).cookie(adminCookie)).andExpect(status().isOk());
        mockMvc.perform(get("/api/analiticas/probe").header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN).cookie(adminCookie)).andExpect(status().isOk());
        mockMvc.perform(withCsrf(post("/api/metas/probe")).header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN).cookie(adminCookie)).andExpect(status().isOk());
        mockMvc.perform(withCsrf(post("/api/productos/probe")).header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN).cookie(adminCookie)).andExpect(status().isOk());
        mockMvc.perform(withCsrf(post("/api/inventario/probe")).header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN).cookie(adminCookie)).andExpect(status().isOk());
        mockMvc.perform(withCsrf(post("/api/ventas/probe")).header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN).cookie(adminCookie)).andExpect(status().isOk());
    }
}
