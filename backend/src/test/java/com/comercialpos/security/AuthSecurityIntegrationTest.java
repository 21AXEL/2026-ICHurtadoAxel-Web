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
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Date;
import java.util.Optional;

import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = {AuthController.class, AuthSecurityIntegrationTest.TestRbacProbeController.class})
@Import({
        SecurityConfig.class,
        JwtService.class,
        JwtAuthenticationFilter.class,
        AuthService.class,
        GlobalExceptionHandler.class,
        AuthSecurityIntegrationTest.JwtPropsConfig.class,
        AuthSecurityIntegrationTest.TestRbacProbeController.class
})
@TestPropertySource(properties = {
        "app.security.jwt.secret=Test_JWT_Secret_Key_32_Bytes_Minimum_Length_12345!",
        "app.security.jwt.expiration-seconds=3600"
})
class AuthSecurityIntegrationTest {

    private static final String TEST_SECRET = "Test_JWT_Secret_Key_32_Bytes_Minimum_Length_12345!";

    @EnableConfigurationProperties(JwtProperties.class)
    static class JwtPropsConfig {
    }

    /**
     * Arnés exclusivo de pruebas de autorizacion RBAC (SecurityConfig).
     * No representa pruebas funcionales de modulos comerciales aun no implementados.
     */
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

    @Test
    void loginExitosoYConsultaPerfilMeParaAdministrador() throws Exception {
        when(usuarioRepository.findByUsername("admin")).thenReturn(Optional.of(adminActivo));

        MvcResult loginResult = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"admin\",\"password\":\"ClaveAdmin123!\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.tokenType").value("Bearer"))
                .andExpect(jsonPath("$.token").isNotEmpty())
                .andExpect(jsonPath("$.usuario.username").value("admin"))
                .andExpect(jsonPath("$.usuario.rol").value("ADMINISTRADOR"))
                .andReturn();

        String token = extractJsonField(loginResult.getResponse().getContentAsString(), "token");

        mockMvc.perform(get("/api/auth/me")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value("admin"))
                .andExpect(jsonPath("$.rol").value("ADMINISTRADOR"))
                .andExpect(jsonPath("$.activo").value(true));
    }

    @Test
    void loginExitosoYConsultaPerfilMeParaEncargadoInventario() throws Exception {
        when(usuarioRepository.findByUsername("inventario1")).thenReturn(Optional.of(encargadoInventarioActivo));

        MvcResult loginResult = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"inventario1\",\"password\":\"ClaveInv123!\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.tokenType").value("Bearer"))
                .andExpect(jsonPath("$.token").isNotEmpty())
                .andExpect(jsonPath("$.usuario.username").value("inventario1"))
                .andExpect(jsonPath("$.usuario.rol").value("ENCARGADO_INVENTARIO"))
                .andReturn();

        String token = extractJsonField(loginResult.getResponse().getContentAsString(), "token");

        mockMvc.perform(get("/api/auth/me")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value("inventario1"))
                .andExpect(jsonPath("$.rol").value("ENCARGADO_INVENTARIO"))
                .andExpect(jsonPath("$.activo").value(true));
    }

    @Test
    void loginConContrasenaIncorrectaRetorna401() throws Exception {
        when(usuarioRepository.findByUsername("admin")).thenReturn(Optional.of(adminActivo));

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"admin\",\"password\":\"Incorrecta\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.status").value(401));
    }

    @Test
    void loginConUsuarioDesactivadoRetorna401() throws Exception {
        cajeroActivo.setActivo(false);
        when(usuarioRepository.findByUsername("cajero1")).thenReturn(Optional.of(cajeroActivo));

        mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"cajero1\",\"password\":\"ClaveCajero123!\"}"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void meSinTokenRetorna401() throws Exception {
        mockMvc.perform(get("/api/auth/me"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void meConJwtInvalidoRetorna401() throws Exception {
        mockMvc.perform(get("/api/auth/me")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer token.invalido.manipulado"))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void meConJwtExpiradoRetorna401() throws Exception {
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
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + expiredJwt.serialize()))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void usuarioDesactivadoEnBdEsRechazadoAunqueSuJwtNoHayaExpirado() throws Exception {
        String validUnexpiredToken = jwtService.generateToken(cajeroActivo);

        cajeroActivo.setActivo(false);
        when(usuarioRepository.findByUsername("cajero1")).thenReturn(Optional.of(cajeroActivo));

        mockMvc.perform(get("/api/auth/me")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + validUnexpiredToken))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void encargadoInventarioDesactivadoEnBdEsRechazadoConJwtVigente() throws Exception {
        String validUnexpiredToken = jwtService.generateToken(encargadoInventarioActivo);

        encargadoInventarioActivo.setActivo(false);
        when(usuarioRepository.findByUsername("inventario1")).thenReturn(Optional.of(encargadoInventarioActivo));

        mockMvc.perform(get("/api/auth/me")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + validUnexpiredToken))
                .andExpect(status().isUnauthorized());
    }

    @Test
    void rbacEncargadoInventarioSoloConsultaCatalogoYOperaInventario() throws Exception {
        String invToken = jwtService.generateToken(encargadoInventarioActivo);
        when(usuarioRepository.findByUsername("inventario1")).thenReturn(Optional.of(encargadoInventarioActivo));

        // Permitido: consulta de catalogo/precios y operaciones de inventario (entradas, correcciones, bajas por danos)
        mockMvc.perform(get("/api/productos/probe")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + invToken))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/inventario/probe")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + invToken))
                .andExpect(status().isOk());

        // Denegado (403): crear productos o modificar precios (exclusivo ADMINISTRADOR)
        mockMvc.perform(post("/api/productos/probe")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + invToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.status").value(403));

        // Denegado (403): operaciones exclusivas de Gerente / Dueno
        mockMvc.perform(get("/api/admin/probe")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + invToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/analiticas/probe")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + invToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/metas/probe")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + invToken))
                .andExpect(status().isForbidden());

        // Denegado (403): operaciones comerciales de Cajero (ventas, caja, Plan Separe)
        mockMvc.perform(post("/api/ventas/probe")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + invToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/caja/probe")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + invToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/planes-separe/probe")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + invToken))
                .andExpect(status().isForbidden());
    }

    @Test
    void rbacPermisosDefinitivosGerenteYCajero() throws Exception {
        String cajeroToken = jwtService.generateToken(cajeroActivo);
        String adminToken = jwtService.generateToken(adminActivo);

        when(usuarioRepository.findByUsername("cajero1")).thenReturn(Optional.of(cajeroActivo));
        when(usuarioRepository.findByUsername("admin")).thenReturn(Optional.of(adminActivo));

        // Cajero: permitido consultar catalogo/stock y ejecutar ventas/caja/Plan Separe
        mockMvc.perform(get("/api/productos/probe")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + cajeroToken))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/ventas/probe")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + cajeroToken))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/caja/probe")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + cajeroToken))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/planes-separe/probe")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + cajeroToken))
                .andExpect(status().isOk());

        // Cajero: denegado (403) en gestion gerencial, edicion de productos/precios y ajustes manuales de inventario
        mockMvc.perform(get("/api/admin/probe")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + cajeroToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/productos/probe")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + cajeroToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/inventario/probe")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + cajeroToken))
                .andExpect(status().isForbidden());

        // Gerente/Dueno (ADMINISTRADOR): permitido en gestion gerencial, catalogo/precios, inventario y operaciones comerciales
        mockMvc.perform(get("/api/admin/probe")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/analiticas/probe")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/metas/probe")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/productos/probe")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/inventario/probe")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/ventas/probe")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk());
    }

    private String extractJsonField(String json, String field) {
        String pattern = "\"" + field + "\":\"";
        int start = json.indexOf(pattern) + pattern.length();
        int end = json.indexOf("\"", start);
        return json.substring(start, end);
    }
}
