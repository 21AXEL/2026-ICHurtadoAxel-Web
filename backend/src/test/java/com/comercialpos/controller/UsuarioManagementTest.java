package com.comercialpos.controller;

import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.exception.GlobalExceptionHandler;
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
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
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
}
