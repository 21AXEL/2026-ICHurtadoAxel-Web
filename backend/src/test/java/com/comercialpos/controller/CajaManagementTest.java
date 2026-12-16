package com.comercialpos.controller;

import com.comercialpos.domain.entity.EstadoSesionCaja;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.SesionCaja;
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
import com.comercialpos.service.CajaService;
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
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = {CajaController.class})
@Import({
        SecurityConfig.class,
        AuthCookieService.class,
        CsrfCookieFilter.class,
        OriginValidationFilter.class,
        JwtService.class,
        JwtAuthenticationFilter.class,
        CajaService.class,
        GlobalExceptionHandler.class,
        CajaManagementTest.JwtPropsConfig.class
})
@TestPropertySource(properties = {
        "app.security.jwt.secret=Test_JWT_Secret_Key_32_Bytes_Minimum_Length_12345!",
        "app.security.jwt.expiration-seconds=3600",
        "app.security.jwt.cookie-name=COMERCIALPOS_AUTH",
        "app.security.jwt.cookie-secure=false",
        "app.security.jwt.cookie-same-site=Lax"
})
class CajaManagementTest {

    private static final String CSRF_TOKEN = "test-csrf-caja-123456";
    private static final String TAB_ADMIN = "a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1";
    private static final String TAB_INV = "b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2";
    private static final String TAB_CAJERO_1 = "c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3";
    private static final String TAB_CAJERO_2 = "d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4d4";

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

    private Usuario admin;
    private Usuario encargado;
    private Usuario cajero1;
    private Usuario cajero2;
    private Cookie adminCookie;
    private Cookie encargadoCookie;
    private Cookie cajero1Cookie;
    private Cookie cajero2Cookie;

    @BeforeEach
    void setUp() {
        admin = new Usuario("admin", passwordEncoder.encode("ClaveAdmin123!"), "Gerente Principal", RolUsuario.ADMINISTRADOR, true);
        admin.setId(1L);
        encargado = new Usuario("inv1", passwordEncoder.encode("ClaveInv123!"), "Encargado Inventario", RolUsuario.ENCARGADO_INVENTARIO, true);
        encargado.setId(2L);
        cajero1 = new Usuario("cajero1", passwordEncoder.encode("ClaveCajero1!"), "Esmeralda Cajera", RolUsuario.CAJERO, true);
        cajero1.setId(3L);
        cajero2 = new Usuario("cajero2", passwordEncoder.encode("ClaveCajero2!"), "Carlos Cajero", RolUsuario.CAJERO, true);
        cajero2.setId(4L);

        adminCookie = new Cookie("COMERCIALPOS_AUTH_" + TAB_ADMIN, jwtService.generateToken(admin));
        encargadoCookie = new Cookie("COMERCIALPOS_AUTH_" + TAB_INV, jwtService.generateToken(encargado));
        cajero1Cookie = new Cookie("COMERCIALPOS_AUTH_" + TAB_CAJERO_1, jwtService.generateToken(cajero1));
        cajero2Cookie = new Cookie("COMERCIALPOS_AUTH_" + TAB_CAJERO_2, jwtService.generateToken(cajero2));

        when(usuarioRepository.findByUsername("admin")).thenReturn(Optional.of(admin));
        when(usuarioRepository.findByUsername("inv1")).thenReturn(Optional.of(encargado));
        when(usuarioRepository.findByUsername("cajero1")).thenReturn(Optional.of(cajero1));
        when(usuarioRepository.findByUsername("cajero2")).thenReturn(Optional.of(cajero2));

        when(usuarioRepository.findById(1L)).thenReturn(Optional.of(admin));
        when(usuarioRepository.findById(2L)).thenReturn(Optional.of(encargado));
        when(usuarioRepository.findById(3L)).thenReturn(Optional.of(cajero1));
        when(usuarioRepository.findById(4L)).thenReturn(Optional.of(cajero2));

        when(usuarioRepository.findByIdForUpdate(1L)).thenReturn(Optional.of(admin));
        when(usuarioRepository.findByIdForUpdate(3L)).thenReturn(Optional.of(cajero1));
        when(usuarioRepository.findByIdForUpdate(4L)).thenReturn(Optional.of(cajero2));
    }

    private MockHttpServletRequestBuilder withCsrf(MockHttpServletRequestBuilder builder) {
        return builder
                .cookie(new Cookie("XSRF-TOKEN", CSRF_TOKEN))
                .header("X-XSRF-TOKEN", CSRF_TOKEN)
                .header(HttpHeaders.HOST, "127.0.0.1:3000")
                .header(HttpHeaders.ORIGIN, "http://127.0.0.1:3000");
    }

    @Test
    void aperturaValidaAsociaResponsableDesdeSpringSecurityYPermiteMontoCero() throws Exception {
        when(sesionCajaRepository.existsByUsuarioIdAndEstado(3L, EstadoSesionCaja.ABIERTA)).thenReturn(false);
        when(sesionCajaRepository.existsByUsuarioIdAndEstado(4L, EstadoSesionCaja.ABIERTA)).thenReturn(false);
        when(sesionCajaRepository.saveAndFlush(any(SesionCaja.class))).thenAnswer(inv -> {
            SesionCaja s = inv.getArgument(0);
            s.setId(s.getUsuario().getId() == 3L ? 101L : 102L);
            if (s.getFechaApertura() == null) {
                s.setFechaApertura(OffsetDateTime.now());
            }
            return s;
        });

        // 1. cajero1 abre con $50.00 e intenta falsificar usuarioId=999 (debe ignorarse)
        mockMvc.perform(withCsrf(post("/api/caja/abrir"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .cookie(adminCookie, cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "montoInicial": 50.00,
                                  "usuarioId": 999
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(101))
                .andExpect(jsonPath("$.usuarioId").value(3))
                .andExpect(jsonPath("$.usuarioUsername").value("cajero1"))
                .andExpect(jsonPath("$.usuarioNombre").value("Esmeralda Cajera"))
                .andExpect(jsonPath("$.montoInicial").value(50.00))
                .andExpect(jsonPath("$.estado").value("ABIERTA"))
                .andExpect(jsonPath("$.fechaApertura").isNotEmpty())
                .andExpect(jsonPath("$.fechaCierre").doesNotExist())
                .andExpect(jsonPath("$.totalEfectivoEsperado").doesNotExist());

        // 2. cajero2 abre independientemente con monto inicial $0 (permitido por CHECK >= 0)
        mockMvc.perform(withCsrf(post("/api/caja/abrir"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_2)
                        .cookie(cajero1Cookie, cajero2Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"montoInicial\": 0}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(102))
                .andExpect(jsonPath("$.usuarioId").value(4))
                .andExpect(jsonPath("$.usuarioUsername").value("cajero2"))
                .andExpect(jsonPath("$.montoInicial").value(0.00))
                .andExpect(jsonPath("$.estado").value("ABIERTA"));

        ArgumentCaptor<SesionCaja> captor = ArgumentCaptor.forClass(SesionCaja.class);
        verify(sesionCajaRepository, org.mockito.Mockito.times(2)).saveAndFlush(captor.capture());
        assertThat(captor.getAllValues().get(0).getUsuario().getId()).isEqualTo(3L);
        assertThat(captor.getAllValues().get(0).getMontoInicial()).isEqualByComparingTo("50.00");
        assertThat(captor.getAllValues().get(1).getUsuario().getId()).isEqualTo(4L);
        assertThat(captor.getAllValues().get(1).getMontoInicial()).isEqualByComparingTo("0.00");
    }

    @Test
    void rechazaMontoNegativoMasDeDosDecimalesNuloOFormatoInvalido() throws Exception {
        for (String payload : List.of(
                "{\"montoInicial\": -0.01}",
                "{\"montoInicial\": -25}",
                "{\"montoInicial\": 10.123}",
                "{\"montoInicial\": 10.500}",
                "{\"montoInicial\": null}",
                "{}",
                "{\"montoInicial\": \"no-numerico\"}",
                "{\"montoInicial\": 10000000000.00}"
        )) {
            mockMvc.perform(withCsrf(post("/api/caja/abrir"))
                            .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                            .cookie(cajero1Cookie)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(payload))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.status").value(400));
        }

        verify(sesionCajaRepository, never()).saveAndFlush(any());
    }

    @Test
    void rechazaAperturaDuplicadaDelMismoCajeroCon409() throws Exception {
        when(sesionCajaRepository.existsByUsuarioIdAndEstado(3L, EstadoSesionCaja.ABIERTA)).thenReturn(true);

        mockMvc.perform(withCsrf(post("/api/caja/abrir"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"montoInicial\": 20.00}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.status").value(409))
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("sesión de caja abierta")));

        verify(sesionCajaRepository, never()).saveAndFlush(any());
    }

    @Test
    void dosCajerosConsultanSoloSuPropiaCajaYGerenteSupervisaSesiones() throws Exception {
        SesionCaja sesionCajero1 = new SesionCaja(cajero1, new BigDecimal("75.50"));
        sesionCajero1.setId(201L);

        when(sesionCajaRepository.findFirstByUsuarioIdAndEstadoOrderByFechaAperturaDescIdDesc(3L, EstadoSesionCaja.ABIERTA))
                .thenReturn(Optional.of(sesionCajero1));
        when(sesionCajaRepository.findFirstByUsuarioIdAndEstadoOrderByFechaAperturaDescIdDesc(4L, EstadoSesionCaja.ABIERTA))
                .thenReturn(Optional.empty());
        when(sesionCajaRepository.findByEstadoOrderByFechaAperturaDescIdDesc(EstadoSesionCaja.ABIERTA))
                .thenReturn(List.of(sesionCajero1));
        when(sesionCajaRepository.findWithUsuarioById(201L))
                .thenReturn(Optional.of(sesionCajero1));

        Cookie[] sharedJar = {adminCookie, encargadoCookie, cajero1Cookie, cajero2Cookie};

        // cajero1 ve su propia caja abierta
        mockMvc.perform(get("/api/caja/actual")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .cookie(sharedJar))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.tieneCajaAbierta").value(true))
                .andExpect(jsonPath("$.sesion.id").value(201))
                .andExpect(jsonPath("$.sesion.usuarioUsername").value("cajero1"))
                .andExpect(jsonPath("$.sesion.montoInicial").value(75.50));

        // cajero2 (sin caja abierta) recibe tieneCajaAbierta=false, nunca la caja de cajero1
        mockMvc.perform(get("/api/caja/actual")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_2)
                        .cookie(sharedJar))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.tieneCajaAbierta").value(false))
                .andExpect(jsonPath("$.sesion").doesNotExist());

        // ADMINISTRADOR supervisa todas las cajas abiertas -> 200 OK
        mockMvc.perform(get("/api/caja/sesiones")
                        .param("estado", "ABIERTA")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .cookie(sharedJar))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].id").value(201))
                .andExpect(jsonPath("$[0].usuarioUsername").value("cajero1"))
                .andExpect(jsonPath("$[0].estado").value("ABIERTA"));

        mockMvc.perform(get("/api/caja/sesiones/201")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .cookie(sharedJar))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.id").value(201))
                .andExpect(jsonPath("$.usuarioId").value(3));
    }

    @Test
    void aplicaRbac401Y403BloqueandoInventarioYCajeroEnSupervisionAdemasDeCsrfYOrigin() throws Exception {
        Cookie[] sharedJar = {adminCookie, encargadoCookie, cajero1Cookie};

        // Sin autenticacion -> 401
        mockMvc.perform(get("/api/caja/actual")).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/caja/sesiones")).andExpect(status().isUnauthorized());
        mockMvc.perform(withCsrf(post("/api/caja/abrir"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"montoInicial\": 10.00}"))
                .andExpect(status().isUnauthorized());

        // ENCARGADO_INVENTARIO sin acceso a ninguna operacion financiera -> 403
        mockMvc.perform(get("/api/caja/actual")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(sharedJar))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/caja/mis-sesiones")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(sharedJar))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/caja/sesiones")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(sharedJar))
                .andExpect(status().isForbidden());
        mockMvc.perform(withCsrf(post("/api/caja/abrir"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(sharedJar)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"montoInicial\": 10.00}"))
                .andExpect(status().isForbidden());

        // CAJERO no puede consultar supervision ni caja de otro cajero -> 403
        mockMvc.perform(get("/api/caja/sesiones")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .cookie(sharedJar))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/caja/sesiones/201")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .cookie(sharedJar))
                .andExpect(status().isForbidden());

        // Sin CSRF -> 403
        mockMvc.perform(post("/api/caja/abrir")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(HttpHeaders.HOST, "127.0.0.1:3000")
                        .header(HttpHeaders.ORIGIN, "http://127.0.0.1:3000")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"montoInicial\": 10.00}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.message").value("Token CSRF faltante o inválido"));

        // Origin cruzado -> 403
        mockMvc.perform(post("/api/caja/abrir")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(HttpHeaders.HOST, "127.0.0.1:3000")
                        .header(HttpHeaders.ORIGIN, "https://atacante.example")
                        .cookie(cajero1Cookie, new Cookie("XSRF-TOKEN", CSRF_TOKEN))
                        .header("X-XSRF-TOKEN", CSRF_TOKEN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"montoInicial\": 10.00}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.message").value("Origen de solicitud no permitido"));

        verify(sesionCajaRepository, never()).saveAndFlush(any());
    }
}

