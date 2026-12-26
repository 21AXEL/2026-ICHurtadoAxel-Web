package com.comercialpos.controller;

import com.comercialpos.domain.entity.EstadoSesionCaja;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.exception.GlobalExceptionHandler;
import com.comercialpos.repository.SesionCajaRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.security.AuthCookieService;
import com.comercialpos.security.CsrfCookieFilter;
import com.comercialpos.security.JwtAuthenticationFilter;
import com.comercialpos.security.JwtProperties;
import com.comercialpos.security.JwtService;
import com.comercialpos.security.OriginValidationFilter;
import com.comercialpos.security.SecurityConfig;
import com.comercialpos.service.AuthService;
import com.comercialpos.service.UsuarioService;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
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

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = {UsuarioController.class, AuthController.class})
@Import({
        SecurityConfig.class,
        AuthCookieService.class,
        CsrfCookieFilter.class,
        OriginValidationFilter.class,
        JwtService.class,
        JwtAuthenticationFilter.class,
        UsuarioService.class,
        AuthService.class,
        GlobalExceptionHandler.class,
        UsuarioManagementTest.JwtPropsConfig.class
})
@TestPropertySource(properties = {
        "app.security.jwt.secret=Test_JWT_Secret_Key_32_Bytes_Minimum_Length_12345!",
        "app.security.jwt.expiration-seconds=3600",
        "app.security.jwt.cookie-name=COMERCIALPOS_AUTH",
        "app.security.jwt.cookie-secure=false",
        "app.security.jwt.cookie-same-site=Lax"
})
class UsuarioManagementTest {

    private static final String CSRF_TOKEN = "test-csrf-usuarios-123456";
    private static final String TAB_ADMIN = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    private static final String TAB_CAJERO = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    private static final String TAB_INV = "cccccccccccccccccccccccccccccccc";
    private static final String TAB_NEW_EMP = "dddddddddddddddddddddddddddddddd";

    @EnableConfigurationProperties(JwtProperties.class)
    static class JwtPropsConfig {
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private JwtService jwtService;

    @MockitoBean
    private UsuarioRepository usuarioRepository;

    @MockitoBean
    private SesionCajaRepository sesionCajaRepository;

    private Usuario adminActivo;
    private Usuario cajeroActivo;
    private Usuario encargadoActivo;
    private Cookie adminCookie;
    private Cookie cajeroCookie;
    private Cookie encargadoCookie;

    @BeforeEach
    void setUp() {
        adminActivo = new Usuario("admin", passwordEncoder.encode("ClaveAdmin123!"), "Gerente Principal", RolUsuario.ADMINISTRADOR, true);
        adminActivo.setId(1L);
        adminActivo.setCreadoEn(OffsetDateTime.now());

        cajeroActivo = new Usuario("cajero1", passwordEncoder.encode("ClaveCajero123!"), "Cajero Turno", RolUsuario.CAJERO, true);
        cajeroActivo.setId(2L);
        cajeroActivo.setCreadoEn(OffsetDateTime.now());

        encargadoActivo = new Usuario("inv1", passwordEncoder.encode("ClaveInv123!"), "Encargado Stock", RolUsuario.ENCARGADO_INVENTARIO, true);
        encargadoActivo.setId(3L);
        encargadoActivo.setCreadoEn(OffsetDateTime.now());

        adminCookie = new Cookie("COMERCIALPOS_AUTH_" + TAB_ADMIN, jwtService.generateToken(adminActivo));
        cajeroCookie = new Cookie("COMERCIALPOS_AUTH_" + TAB_CAJERO, jwtService.generateToken(cajeroActivo));
        encargadoCookie = new Cookie("COMERCIALPOS_AUTH_" + TAB_INV, jwtService.generateToken(encargadoActivo));

        when(usuarioRepository.findByUsername("admin")).thenReturn(Optional.of(adminActivo));
        when(usuarioRepository.findByUsername("cajero1")).thenReturn(Optional.of(cajeroActivo));
        when(usuarioRepository.findByUsername("inv1")).thenReturn(Optional.of(encargadoActivo));

        when(usuarioRepository.findById(1L)).thenReturn(Optional.of(adminActivo));
        when(usuarioRepository.findById(2L)).thenReturn(Optional.of(cajeroActivo));
        when(usuarioRepository.findById(3L)).thenReturn(Optional.of(encargadoActivo));

        when(usuarioRepository.findByIdForUpdate(1L)).thenReturn(Optional.of(adminActivo));
        when(usuarioRepository.findByIdForUpdate(2L)).thenReturn(Optional.of(cajeroActivo));
        when(usuarioRepository.findByIdForUpdate(3L)).thenReturn(Optional.of(encargadoActivo));
    }

    private MockHttpServletRequestBuilder withTab(MockHttpServletRequestBuilder builder, String tabId, Cookie authCookie) {
        return builder
                .header(AuthCookieService.TAB_ID_HEADER, tabId)
                .cookie(authCookie);
    }

    private MockHttpServletRequestBuilder withCsrf(MockHttpServletRequestBuilder builder) {
        return builder
                .cookie(new Cookie("XSRF-TOKEN", CSRF_TOKEN))
                .header("X-XSRF-TOKEN", CSRF_TOKEN);
    }

    @Test
    void crearEmpleadoExitosoGuardaBCryptYNoExponeContrasenaEnRespuesta() throws Exception {
        when(usuarioRepository.existsByUsernameIgnoreCase("maria.cajera")).thenReturn(false);
        when(usuarioRepository.save(any(Usuario.class))).thenAnswer(inv -> {
            Usuario u = inv.getArgument(0);
            u.setId(10L);
            u.setCreadoEn(OffsetDateTime.now());
            return u;
        });

        MvcResult result = mockMvc.perform(withCsrf(withTab(post("/api/usuarios"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "nombreCompleto": "María López",
                                  "username": "maria.cajera",
                                  "password": "ClaveInicial2026!",
                                  "rol": "CAJERO"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(10))
                .andExpect(jsonPath("$.username").value("maria.cajera"))
                .andExpect(jsonPath("$.rol").value("CAJERO"))
                .andExpect(jsonPath("$.password").doesNotExist())
                .andExpect(jsonPath("$.passwordHash").doesNotExist())
                .andReturn();

        String responseBody = result.getResponse().getContentAsString();
        assertThat(responseBody).doesNotContain("ClaveInicial2026!");
        assertThat(responseBody).doesNotContain("$2a$");

        ArgumentCaptor<Usuario> captor = ArgumentCaptor.forClass(Usuario.class);
        verify(usuarioRepository).save(captor.capture());
        assertThat(passwordEncoder.matches("ClaveInicial2026!", captor.getValue().getPasswordHash())).isTrue();
    }

    @Test
    void listarUsuariosPorAdministradorNoExponeContrasenasNiHashes() throws Exception {
        when(usuarioRepository.findAllByOrderByIdAsc()).thenReturn(List.of(adminActivo, cajeroActivo, encargadoActivo));

        MvcResult result = mockMvc.perform(withTab(get("/api/usuarios"), TAB_ADMIN, adminCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(3))
                .andExpect(jsonPath("$[0].username").value("admin"))
                .andExpect(jsonPath("$[1].rol").value("CAJERO"))
                .andExpect(jsonPath("$[2].rol").value("ENCARGADO_INVENTARIO"))
                .andReturn();

        String body = result.getResponse().getContentAsString();
        assertThat(body).doesNotContain("passwordHash");
        assertThat(body).doesNotContain("$2a$");
    }

    @Test
    void crearEmpleadoConUsernameDuplicadoRetorna409() throws Exception {
        when(usuarioRepository.existsByUsernameIgnoreCase("cajero1")).thenReturn(true);

        mockMvc.perform(withCsrf(withTab(post("/api/usuarios"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "nombreCompleto": "Otro Cajero",
                                  "username": "cajero1",
                                  "password": "ClaveInicial2026!",
                                  "rol": "CAJERO"
                                }
                                """))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.status").value(409));

        verify(usuarioRepository, never()).save(any());
    }

    @Test
    void noPermiteCrearNuevosAdministradoresNiRolInvalido() throws Exception {
        mockMvc.perform(withCsrf(withTab(post("/api/usuarios"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "nombreCompleto": "Segundo Gerente",
                                  "username": "admin2",
                                  "password": "ClaveInicial2026!",
                                  "rol": "ADMINISTRADOR"
                                }
                                """))
                .andExpect(status().isBadRequest());

        mockMvc.perform(withCsrf(withTab(post("/api/usuarios"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "nombreCompleto": "Usuario Raro",
                                  "username": "raro1",
                                  "password": "ClaveInicial2026!",
                                  "rol": "SUPER_ADMIN"
                                }
                                """))
                .andExpect(status().isBadRequest());

        verify(usuarioRepository, never()).save(any());
    }

    @Test
    void accesoProhibidoParaCajeroEncargadoYSinAutenticacion() throws Exception {
        String payload = """
                {
                  "nombreCompleto": "Nuevo Empleado",
                  "username": "nuevo.emp",
                  "password": "ClaveInicial2026!",
                  "rol": "CAJERO"
                }
                """;

        mockMvc.perform(withCsrf(post("/api/usuarios"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/usuarios").header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(withCsrf(withTab(post("/api/usuarios"), TAB_CAJERO, cajeroCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isForbidden());

        mockMvc.perform(withTab(get("/api/usuarios"), TAB_CAJERO, cajeroCookie))
                .andExpect(status().isForbidden());

        mockMvc.perform(withCsrf(withTab(post("/api/usuarios"), TAB_INV, encargadoCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isForbidden());

        mockMvc.perform(withTab(get("/api/usuarios"), TAB_INV, encargadoCookie))
                .andExpect(status().isForbidden());
    }

    @Test
    void empleadoCreadoPuedeAutenticarseEnSuPropiaPestanaYConsultarMeConRolCorrecto() throws Exception {
        AtomicReference<Usuario> persisted = new AtomicReference<>();

        when(usuarioRepository.existsByUsernameIgnoreCase("luis.inventario")).thenReturn(false);
        when(usuarioRepository.save(any(Usuario.class))).thenAnswer(inv -> {
            Usuario u = inv.getArgument(0);
            u.setId(25L);
            u.setCreadoEn(OffsetDateTime.now());
            persisted.set(u);
            return u;
        });
        when(usuarioRepository.findByUsername("luis.inventario")).thenAnswer(inv -> Optional.ofNullable(persisted.get()));

        mockMvc.perform(withCsrf(withTab(post("/api/usuarios"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "nombreCompleto": "Luis Paredes",
                                  "username": "luis.inventario",
                                  "password": "ClaveInventario2026!",
                                  "rol": "ENCARGADO_INVENTARIO"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.rol").value("ENCARGADO_INVENTARIO"));

        MvcResult loginResult = mockMvc.perform(withCsrf(post("/api/auth/login"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_NEW_EMP)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "username": "luis.inventario",
                                  "password": "ClaveInventario2026!"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.tokenType").value("HttpOnlyCookie"))
                .andExpect(jsonPath("$.usuario.rol").value("ENCARGADO_INVENTARIO"))
                .andReturn();

        String expectedCookieName = "COMERCIALPOS_AUTH_" + TAB_NEW_EMP;
        String setCookie = loginResult.getResponse().getHeaders(HttpHeaders.SET_COOKIE).stream()
                .filter(h -> h.startsWith(expectedCookieName + "="))
                .findFirst()
                .orElseThrow();
        String jwtFromCookie = setCookie.substring((expectedCookieName + "=").length(), setCookie.indexOf(';'));

        mockMvc.perform(get("/api/auth/me")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_NEW_EMP)
                        .cookie(adminCookie, new Cookie(expectedCookieName, jwtFromCookie)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(25))
                .andExpect(jsonPath("$.username").value("luis.inventario"))
                .andExpect(jsonPath("$.rol").value("ENCARGADO_INVENTARIO"));
    }

    @Test
    void editarEmpleadoActualizaNombreConservaUsernameYRolYIgnoraEscaladaDePrivilegios() throws Exception {
        when(usuarioRepository.saveAndFlush(any(Usuario.class))).thenAnswer(inv -> inv.getArgument(0));
        when(usuarioRepository.findById(999L)).thenReturn(Optional.empty());

        // 1. Consulta individual por ID -> 200 OK sin exponer hash
        MvcResult getResult = mockMvc.perform(withTab(get("/api/usuarios/2"), TAB_ADMIN, adminCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(2))
                .andExpect(jsonPath("$.username").value("cajero1"))
                .andExpect(jsonPath("$.rol").value("CAJERO"))
                .andExpect(jsonPath("$.activo").value(true))
                .andReturn();
        assertThat(getResult.getResponse().getContentAsString()).doesNotContain("$2a$");

        // 2. Edicion valida + intento de inyectar campos privilegiados (rol, username, activo)
        mockMvc.perform(withCsrf(withTab(put("/api/usuarios/2"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "nombreCompleto": "  Esmeralda   Cajera  Actualizada ",
                                  "rol": "ADMINISTRADOR",
                                  "username": "hack_admin",
                                  "activo": false
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(2))
                .andExpect(jsonPath("$.username").value("cajero1"))
                .andExpect(jsonPath("$.nombreCompleto").value("Esmeralda Cajera Actualizada"))
                .andExpect(jsonPath("$.rol").value("CAJERO"))
                .andExpect(jsonPath("$.activo").value(true))
                .andExpect(jsonPath("$.passwordHash").doesNotExist());

        assertThat(cajeroActivo.getUsername()).isEqualTo("cajero1");
        assertThat(cajeroActivo.getRol()).isEqualTo(RolUsuario.CAJERO);
        assertThat(cajeroActivo.isActivo()).isTrue();

        // 3. Usuario inexistente -> 404 y ID invalido -> 400
        mockMvc.perform(withCsrf(withTab(put("/api/usuarios/999"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nombreCompleto\": \"Nombre Valido\"}"))
                .andExpect(status().isNotFound());

        mockMvc.perform(withTab(get("/api/usuarios/0"), TAB_ADMIN, adminCookie))
                .andExpect(status().isBadRequest());
    }

    @Test
    void desactivarYReactivarEmpleadoBloqueaLoginYSesionActivaYProtegeCajaAbierta() throws Exception {
        when(usuarioRepository.saveAndFlush(any(Usuario.class))).thenAnswer(inv -> inv.getArgument(0));

        // 1. Si el cajero tiene caja ABIERTA -> 409 Conflict y sigue activo
        when(sesionCajaRepository.existsByUsuarioIdAndEstado(2L, EstadoSesionCaja.ABIERTA)).thenReturn(true);
        mockMvc.perform(withCsrf(withTab(patch("/api/usuarios/2/estado"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"activo\": false}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("caja ABIERTA")));
        assertThat(cajeroActivo.isActivo()).isTrue();

        // 2. Sin caja abierta -> desactivacion exitosa
        when(sesionCajaRepository.existsByUsuarioIdAndEstado(2L, EstadoSesionCaja.ABIERTA)).thenReturn(false);
        mockMvc.perform(withCsrf(withTab(patch("/api/usuarios/2/estado"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"activo\": false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(2))
                .andExpect(jsonPath("$.activo").value(false));
        assertThat(cajeroActivo.isActivo()).isFalse();

        // 3. Sesion ya abierta con JWT vigente es rechazada de inmediato -> 401
        mockMvc.perform(withTab(get("/api/auth/me"), TAB_CAJERO, cajeroCookie))
                .andExpect(status().isUnauthorized());

        // 4. Intento de login de cuenta inactiva -> 401
        mockMvc.perform(withCsrf(post("/api/auth/login"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\": \"cajero1\", \"password\": \"ClaveCajero123!\"}"))
                .andExpect(status().isUnauthorized());

        // 5. Reactivacion exitosa -> login y /api/auth/me vuelven a funcionar
        mockMvc.perform(withCsrf(withTab(patch("/api/usuarios/2/estado"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"activo\": true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.activo").value(true));

        mockMvc.perform(withTab(get("/api/auth/me"), TAB_CAJERO, cajeroCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.username").value("cajero1"));
    }

    @Test
    void protegeAdministradorPrincipalYRestablecePasswordConBCryptYLimite72BytesUtf8() throws Exception {
        String hashOriginalAdmin = adminActivo.getPasswordHash();
        String hashOriginalInv = encargadoActivo.getPasswordHash();
        when(usuarioRepository.saveAndFlush(any(Usuario.class))).thenAnswer(inv -> inv.getArgument(0));

        // 1. Proteccion del administrador principal en edicion, estado y password -> 409
        mockMvc.perform(withCsrf(withTab(put("/api/usuarios/1"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nombreCompleto\": \"Otro Nombre\"}"))
                .andExpect(status().isConflict());

        mockMvc.perform(withCsrf(withTab(patch("/api/usuarios/1/estado"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"activo\": false}"))
                .andExpect(status().isConflict());

        mockMvc.perform(withCsrf(withTab(patch("/api/usuarios/1/password"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nuevaPassword\": \"NuevaClaveAdmin99!\"}"))
                .andExpect(status().isConflict());

        assertThat(adminActivo.isActivo()).isTrue();
        assertThat(adminActivo.getPasswordHash()).isEqualTo(hashOriginalAdmin);

        // 2. Validaciones de password: corta (<8) y >72 bytes UTF-8 (37x 'ñ' = 74 bytes UTF-8) -> 400
        mockMvc.perform(withCsrf(withTab(patch("/api/usuarios/3/password"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nuevaPassword\": \"1234567\"}"))
                .andExpect(status().isBadRequest());

        String passwordOver72Utf8Bytes = "ñ".repeat(37); // 37 chars, pero 74 bytes UTF-8
        mockMvc.perform(withCsrf(withTab(patch("/api/usuarios/3/password"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nuevaPassword\": \"" + passwordOver72Utf8Bytes + "\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("72 bytes UTF-8")));

        assertThat(encargadoActivo.getPasswordHash()).isEqualTo(hashOriginalInv);

        // 3. Restablecimiento valido aplica BCrypt y no expone clave ni hash en respuesta
        MvcResult resetResult = mockMvc.perform(withCsrf(withTab(patch("/api/usuarios/3/password"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nuevaPassword\": \"TemporalInv2026!\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(3))
                .andExpect(jsonPath("$.username").value("inv1"))
                .andExpect(jsonPath("$.password").doesNotExist())
                .andExpect(jsonPath("$.passwordHash").doesNotExist())
                .andReturn();

        String body = resetResult.getResponse().getContentAsString();
        assertThat(body).doesNotContain("TemporalInv2026!");
        assertThat(body).doesNotContain("$2a$");
        assertThat(encargadoActivo.getPasswordHash()).isNotEqualTo(hashOriginalInv);
        assertThat(passwordEncoder.matches("TemporalInv2026!", encargadoActivo.getPasswordHash())).isTrue();

        // 4. Clave anterior falla login (401) y nueva clave temporal autentica correctamente (200)
        mockMvc.perform(withCsrf(post("/api/auth/login"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\": \"inv1\", \"password\": \"ClaveInv123!\"}"))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(withCsrf(post("/api/auth/login"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\": \"inv1\", \"password\": \"TemporalInv2026!\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.usuario.username").value("inv1"));
    }

    @Test
    void aplicaPermisos401Y403CsrfYOriginEnEndpointsDeAdministracionDeEmpleados() throws Exception {
        // 1. Sin autenticacion -> 401
        mockMvc.perform(get("/api/usuarios/2").header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(withCsrf(put("/api/usuarios/2"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nombreCompleto\": \"Sin Auth\"}"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(withCsrf(patch("/api/usuarios/2/estado"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"activo\": false}"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(withCsrf(patch("/api/usuarios/2/password"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nuevaPassword\": \"ClaveValida123!\"}"))
                .andExpect(status().isUnauthorized());

        // 2. CAJERO e INVENTARIO bloqueados -> 403
        for (Object[] roleTab : new Object[][]{{TAB_CAJERO, cajeroCookie}, {TAB_INV, encargadoCookie}}) {
            String tab = (String) roleTab[0];
            Cookie cookie = (Cookie) roleTab[1];

            mockMvc.perform(withTab(get("/api/usuarios/2"), tab, cookie))
                    .andExpect(status().isForbidden());
            mockMvc.perform(withCsrf(withTab(put("/api/usuarios/2"), tab, cookie))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"nombreCompleto\": \"No Permitido\"}"))
                    .andExpect(status().isForbidden());
            mockMvc.perform(withCsrf(withTab(patch("/api/usuarios/2/estado"), tab, cookie))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"activo\": false}"))
                    .andExpect(status().isForbidden());
            mockMvc.perform(withCsrf(withTab(patch("/api/usuarios/2/password"), tab, cookie))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"nuevaPassword\": \"ClaveValida123!\"}"))
                    .andExpect(status().isForbidden());
        }

        // 3. Sin token CSRF -> 403
        mockMvc.perform(withTab(put("/api/usuarios/2"), TAB_ADMIN, adminCookie)
                        .header(HttpHeaders.HOST, "127.0.0.1:3000")
                        .header(HttpHeaders.ORIGIN, "http://127.0.0.1:3000")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nombreCompleto\": \"Sin CSRF\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.message").value("Token CSRF faltante o inválido"));

        mockMvc.perform(withTab(patch("/api/usuarios/2/estado"), TAB_ADMIN, adminCookie)
                        .header(HttpHeaders.HOST, "127.0.0.1:3000")
                        .header(HttpHeaders.ORIGIN, "http://127.0.0.1:3000")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"activo\": false}"))
                .andExpect(status().isForbidden());

        // 4. Origin cruzado -> 403
        mockMvc.perform(withCsrf(withTab(patch("/api/usuarios/2/password"), TAB_ADMIN, adminCookie))
                        .header(HttpHeaders.HOST, "127.0.0.1:3000")
                        .header(HttpHeaders.ORIGIN, "https://atacante.example")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nuevaPassword\": \"ClaveValida123!\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.message").value("Origen de solicitud no permitido"));

        verify(usuarioRepository, never()).saveAndFlush(any());
    }
}
