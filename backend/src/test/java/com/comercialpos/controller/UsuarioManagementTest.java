package com.comercialpos.controller;

import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.exception.GlobalExceptionHandler;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.security.JwtAuthenticationFilter;
import com.comercialpos.security.JwtProperties;
import com.comercialpos.security.JwtService;
import com.comercialpos.security.SecurityConfig;
import com.comercialpos.service.AuthService;
import com.comercialpos.service.UsuarioService;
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
        JwtService.class,
        JwtAuthenticationFilter.class,
        UsuarioService.class,
        AuthService.class,
        GlobalExceptionHandler.class,
        UsuarioManagementTest.JwtPropsConfig.class
})
@TestPropertySource(properties = {
        "app.security.jwt.secret=Test_JWT_Secret_Key_32_Bytes_Minimum_Length_12345!",
        "app.security.jwt.expiration-seconds=3600"
})
class UsuarioManagementTest {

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
    private String adminToken;
    private String cajeroToken;
    private String encargadoToken;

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

        adminToken = jwtService.generateToken(adminActivo);
        cajeroToken = jwtService.generateToken(cajeroActivo);
        encargadoToken = jwtService.generateToken(encargadoActivo);

        when(usuarioRepository.findByUsername("admin")).thenReturn(Optional.of(adminActivo));
        when(usuarioRepository.findByUsername("cajero1")).thenReturn(Optional.of(cajeroActivo));
        when(usuarioRepository.findByUsername("inv1")).thenReturn(Optional.of(encargadoActivo));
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

        MvcResult result = mockMvc.perform(post("/api/usuarios")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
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
                .andExpect(jsonPath("$.nombreCompleto").value("María López"))
                .andExpect(jsonPath("$.rol").value("CAJERO"))
                .andExpect(jsonPath("$.activo").value(true))
                .andExpect(jsonPath("$.password").doesNotExist())
                .andExpect(jsonPath("$.passwordHash").doesNotExist())
                .andReturn();

        String responseBody = result.getResponse().getContentAsString();
        assertThat(responseBody).doesNotContain("ClaveInicial2026!");
        assertThat(responseBody).doesNotContain("$2a$");
        assertThat(responseBody).doesNotContain("$2b$");

        ArgumentCaptor<Usuario> captor = ArgumentCaptor.forClass(Usuario.class);
        verify(usuarioRepository).save(captor.capture());
        Usuario saved = captor.getValue();
        assertThat(saved.getPasswordHash()).isNotEqualTo("ClaveInicial2026!");
        assertThat(passwordEncoder.matches("ClaveInicial2026!", saved.getPasswordHash())).isTrue();
    }

    @Test
    void listarUsuariosPorAdministradorNoExponeContrasenasNiHashes() throws Exception {
        when(usuarioRepository.findAllByOrderByIdAsc()).thenReturn(List.of(adminActivo, cajeroActivo, encargadoActivo));

        MvcResult result = mockMvc.perform(get("/api/usuarios")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(3))
                .andExpect(jsonPath("$[0].username").value("admin"))
                .andExpect(jsonPath("$[1].rol").value("CAJERO"))
                .andExpect(jsonPath("$[2].rol").value("ENCARGADO_INVENTARIO"))
                .andExpect(jsonPath("$[0].passwordHash").doesNotExist())
                .andExpect(jsonPath("$[1].password").doesNotExist())
                .andReturn();

        String body = result.getResponse().getContentAsString();
        assertThat(body).doesNotContain("passwordHash");
        assertThat(body).doesNotContain("$2a$");
        assertThat(body).doesNotContain("$2b$");
    }

    @Test
    void crearEmpleadoConUsernameDuplicadoRetorna409() throws Exception {
        when(usuarioRepository.existsByUsernameIgnoreCase("cajero1")).thenReturn(true);

        mockMvc.perform(post("/api/usuarios")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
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
        // Intento de crear ADMINISTRADOR -> 400 Bad Request
        mockMvc.perform(post("/api/usuarios")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "nombreCompleto": "Segundo Gerente",
                                  "username": "admin2",
                                  "password": "ClaveInicial2026!",
                                  "rol": "ADMINISTRADOR"
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400));

        // Rol inexistente -> 400 Bad Request
        mockMvc.perform(post("/api/usuarios")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "nombreCompleto": "Usuario Raro",
                                  "username": "raro1",
                                  "password": "ClaveInicial2026!",
                                  "rol": "SUPER_ADMIN"
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400));

        // Campos obligatorios vacios / clave corta -> 400 Bad Request
        mockMvc.perform(post("/api/usuarios")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "nombreCompleto": "",
                                  "username": "ab",
                                  "password": "123",
                                  "rol": "CAJERO"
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

        // Sin token (bloquea registro publico) -> 401
        mockMvc.perform(post("/api/usuarios")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/usuarios"))
                .andExpect(status().isUnauthorized());

        // CAJERO -> 403
        mockMvc.perform(post("/api/usuarios")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + cajeroToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/usuarios")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + cajeroToken))
                .andExpect(status().isForbidden());

        // ENCARGADO_INVENTARIO -> 403
        mockMvc.perform(post("/api/usuarios")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + encargadoToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(payload))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/usuarios")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + encargadoToken))
                .andExpect(status().isForbidden());
    }

    @Test
    void empleadoCreadoPuedeAutenticarseYConsultarMeConRolCorrecto() throws Exception {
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

        // 1. Gerente crea cuenta ENCARGADO_INVENTARIO
        mockMvc.perform(post("/api/usuarios")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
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

        // 2. Empleado inicia sesion en POST /api/auth/login
        MvcResult loginResult = mockMvc.perform(post("/api/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "username": "luis.inventario",
                                  "password": "ClaveInventario2026!"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.tokenType").value("Bearer"))
                .andExpect(jsonPath("$.usuario.username").value("luis.inventario"))
                .andExpect(jsonPath("$.usuario.rol").value("ENCARGADO_INVENTARIO"))
                .andReturn();

        String body = loginResult.getResponse().getContentAsString();
        String pattern = "\"token\":\"";
        int start = body.indexOf(pattern) + pattern.length();
        String newToken = body.substring(start, body.indexOf("\"", start));

        // 3. Empleado consulta GET /api/auth/me con su JWT
        mockMvc.perform(get("/api/auth/me")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + newToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(25))
                .andExpect(jsonPath("$.username").value("luis.inventario"))
                .andExpect(jsonPath("$.nombreCompleto").value("Luis Paredes"))
                .andExpect(jsonPath("$.rol").value("ENCARGADO_INVENTARIO"))
                .andExpect(jsonPath("$.activo").value(true));
    }
}

