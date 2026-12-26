package com.comercialpos.controller;

import com.comercialpos.domain.entity.ArqueoDenominacion;
import com.comercialpos.domain.entity.EstadoSesionCaja;
import com.comercialpos.domain.entity.MedioPago;
import com.comercialpos.domain.entity.MovimientoCaja;
import com.comercialpos.domain.entity.OrigenMovimientoCaja;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.SesionCaja;
import com.comercialpos.domain.entity.TipoMonedaArqueo;
import com.comercialpos.domain.entity.TipoMovimientoCaja;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.exception.GlobalExceptionHandler;
import com.comercialpos.repository.ArqueoDenominacionRepository;
import com.comercialpos.repository.MovimientoCajaRepository;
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

    @MockitoBean
    private MovimientoCajaRepository movimientoCajaRepository;

    @MockitoBean
    private ArqueoDenominacionRepository arqueoDenominacionRepository;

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

        // Permisos en nuevos endpoints de arqueo, resumen y cierre
        mockMvc.perform(get("/api/caja/actual/resumen")).andExpect(status().isUnauthorized());
        mockMvc.perform(withCsrf(post("/api/caja/cerrar"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"denominaciones\":[{\"tipoMoneda\":\"BILLETE\",\"valorDenominacion\":10.00,\"cantidad\":1}]}"))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/caja/actual/resumen")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(sharedJar))
                .andExpect(status().isForbidden());
        mockMvc.perform(withCsrf(post("/api/caja/cerrar"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(sharedJar)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"denominaciones\":[{\"tipoMoneda\":\"BILLETE\",\"valorDenominacion\":10.00,\"cantidad\":1}]}"))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/caja/mis-sesiones/201/detalle")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(sharedJar))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/caja/sesiones/201/detalle")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(sharedJar))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/caja/sesiones/201/detalle")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .cookie(sharedJar))
                .andExpect(status().isForbidden());

        verify(sesionCajaRepository, never()).saveAndFlush(any());
    }

    @Test
    void resumenFinancieroYCierreCuadradoSinDobleConteoYSupervisionGerencial() throws Exception {
        SesionCaja sesion = new SesionCaja(cajero1, new BigDecimal("50.00"));
        sesion.setId(301L);
        sesion.setFechaApertura(OffsetDateTime.now().minusHours(2));

        MovimientoCaja m1 = crearMovimiento(1L, sesion, cajero1, TipoMovimientoCaja.INGRESO, OrigenMovimientoCaja.VENTA, MedioPago.EFECTIVO, "50.00");
        MovimientoCaja m2 = crearMovimiento(2L, sesion, cajero1, TipoMovimientoCaja.INGRESO, OrigenMovimientoCaja.VENTA, MedioPago.EFECTIVO, "25.00");
        MovimientoCaja m3 = crearMovimiento(3L, sesion, cajero1, TipoMovimientoCaja.INGRESO, OrigenMovimientoCaja.VENTA, MedioPago.TRANSFERENCIA, "30.00");
        MovimientoCaja m4 = crearMovimiento(4L, sesion, cajero1, TipoMovimientoCaja.INGRESO, OrigenMovimientoCaja.ABONO_PLAN_SEPARE, MedioPago.EFECTIVO, "10.00");
        MovimientoCaja m5 = crearMovimiento(5L, sesion, cajero1, TipoMovimientoCaja.EGRESO, OrigenMovimientoCaja.EGRESO_MANUAL, MedioPago.EFECTIVO, "10.00");
        MovimientoCaja m6 = crearMovimiento(6L, sesion, cajero1, TipoMovimientoCaja.INGRESO, OrigenMovimientoCaja.VENTA, MedioPago.TARJETA, "45.00");
        MovimientoCaja m7 = crearMovimiento(7L, sesion, cajero1, TipoMovimientoCaja.INGRESO, OrigenMovimientoCaja.ABONO_PLAN_SEPARE, MedioPago.TARJETA, "15.00");

        when(sesionCajaRepository.findFirstByUsuarioIdAndEstadoOrderByFechaAperturaDescIdDesc(3L, EstadoSesionCaja.ABIERTA))
                .thenReturn(Optional.of(sesion));
        when(sesionCajaRepository.findOpenByUsuarioIdForUpdate(3L)).thenReturn(Optional.of(sesion));
        when(sesionCajaRepository.findWithUsuarioById(301L)).thenReturn(Optional.of(sesion));
        when(movimientoCajaRepository.findBySesionCajaIdOrderByFechaAscIdAsc(301L))
                .thenReturn(List.of(m1, m2, m3, m4, m5, m6, m7));
        when(arqueoDenominacionRepository.existsBySesionCajaId(301L)).thenReturn(false);
        when(arqueoDenominacionRepository.saveAllAndFlush(any())).thenAnswer(inv -> {
            List<ArqueoDenominacion> list = inv.getArgument(0);
            long seq = 1L;
            for (ArqueoDenominacion a : list) {
                a.setId(seq++);
            }
            return list;
        });
        when(sesionCajaRepository.saveAndFlush(any(SesionCaja.class))).thenAnswer(inv -> inv.getArgument(0));

        // 1. Consultar resumen de caja abierta:
        //    efectivo esperado = 50 + (50 + 25 + 10) - 10 = 125.00 (ni transferencias ni tarjetas alteran efectivo fisico)
        //    transferencias = 30.00; tarjetas = 45.00 + 15.00 = 60.00
        mockMvc.perform(get("/api/caja/actual/resumen")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .cookie(cajero1Cookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sesion.id").value(301))
                .andExpect(jsonPath("$.resumenFinanciero.montoInicial").value(50.00))
                .andExpect(jsonPath("$.resumenFinanciero.totalVentasEfectivo").value(75.00))
                .andExpect(jsonPath("$.resumenFinanciero.cantidadVentasEfectivo").value(2))
                .andExpect(jsonPath("$.resumenFinanciero.totalVentasTransferencia").value(30.00))
                .andExpect(jsonPath("$.resumenFinanciero.totalVentasTarjeta").value(45.00))
                .andExpect(jsonPath("$.resumenFinanciero.cantidadVentasTarjeta").value(1))
                .andExpect(jsonPath("$.resumenFinanciero.totalAbonosEfectivo").value(10.00))
                .andExpect(jsonPath("$.resumenFinanciero.totalAbonosTarjeta").value(15.00))
                .andExpect(jsonPath("$.resumenFinanciero.cantidadAbonosTarjeta").value(1))
                .andExpect(jsonPath("$.resumenFinanciero.totalEgresosEfectivo").value(10.00))
                .andExpect(jsonPath("$.resumenFinanciero.totalIngresosEfectivo").value(85.00))
                .andExpect(jsonPath("$.resumenFinanciero.totalEfectivoEsperado").value(125.00))
                .andExpect(jsonPath("$.resumenFinanciero.totalTransferencias").value(30.00))
                .andExpect(jsonPath("$.resumenFinanciero.totalTarjetas").value(60.00))
                .andExpect(jsonPath("$.resumenFinanciero.cantidadMovimientos").value(7))
                .andExpect(jsonPath("$.resultadoCuadre").isEmpty());

        // 2. Cierre exacto ($125.00 = 2x50 + 1x20 + 4x1 billete + 1x1 moneda) -> CUADRADA
        mockMvc.perform(withCsrf(post("/api/caja/cerrar"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "denominaciones": [
                                    { "tipoMoneda": "BILLETE", "valorDenominacion": 50.00, "cantidad": 2 },
                                    { "tipoMoneda": "BILLETE", "valorDenominacion": 20.00, "cantidad": 1 },
                                    { "tipoMoneda": "BILLETE", "valorDenominacion": 1.00,  "cantidad": 4 },
                                    { "tipoMoneda": "MONEDA",  "valorDenominacion": 1.00,  "cantidad": 1 }
                                  ],
                                  "observacionCierre": "Turno vespertino cuadrado sin novedades"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sesion.estado").value("CERRADA"))
                .andExpect(jsonPath("$.sesion.fechaCierre").isNotEmpty())
                .andExpect(jsonPath("$.sesion.totalEfectivoEsperado").value(125.00))
                .andExpect(jsonPath("$.sesion.totalContadoEfectivo").value(125.00))
                .andExpect(jsonPath("$.sesion.diferenciaEfectivo").value(0.00))
                .andExpect(jsonPath("$.sesion.resultadoCuadre").value("CUADRADA"))
                .andExpect(jsonPath("$.sesion.totalTransferencias").value(30.00))
                .andExpect(jsonPath("$.sesion.totalTarjetas").value(60.00))
                .andExpect(jsonPath("$.resultadoCuadre").value("CUADRADA"))
                .andExpect(jsonPath("$.arqueoDenominaciones.length()").value(4));

        // 3. Otro cajero NO puede consultar detalle de la sesion 301 -> 403
        mockMvc.perform(get("/api/caja/mis-sesiones/301/detalle")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_2)
                        .cookie(cajero2Cookie))
                .andExpect(status().isForbidden());

        // 4. Gerente supervisa detalle completo de la sesion 301 -> 200 OK
        when(arqueoDenominacionRepository.findBySesionCajaIdOrderByTipoMonedaAscValorDenominacionDesc(301L))
                .thenReturn(List.of(
                        new ArqueoDenominacion(sesion, TipoMonedaArqueo.BILLETE, new BigDecimal("50.00"), 2, new BigDecimal("100.00")),
                        new ArqueoDenominacion(sesion, TipoMonedaArqueo.BILLETE, new BigDecimal("20.00"), 1, new BigDecimal("20.00")),
                        new ArqueoDenominacion(sesion, TipoMonedaArqueo.BILLETE, new BigDecimal("1.00"), 4, new BigDecimal("4.00")),
                        new ArqueoDenominacion(sesion, TipoMonedaArqueo.MONEDA, new BigDecimal("1.00"), 1, new BigDecimal("1.00"))
                ));

        mockMvc.perform(get("/api/caja/sesiones/301/detalle")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .cookie(adminCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sesion.estado").value("CERRADA"))
                .andExpect(jsonPath("$.resultadoCuadre").value("CUADRADA"))
                .andExpect(jsonPath("$.arqueoDenominaciones.length()").value(4));
    }

    @Test
    void cierreDetectaFaltanteSobranteValidacionesDenominacionYCierreDuplicado() throws Exception {
        // 1. FALTANTE ($120.00 contados vs $125.00 esperados -> -5.00)
        SesionCaja sesionFaltante = new SesionCaja(cajero1, new BigDecimal("50.00"));
        sesionFaltante.setId(302L);
        MovimientoCaja venta75 = crearMovimiento(10L, sesionFaltante, cajero1, TipoMovimientoCaja.INGRESO, OrigenMovimientoCaja.VENTA, MedioPago.EFECTIVO, "75.00");

        when(sesionCajaRepository.findOpenByUsuarioIdForUpdate(3L)).thenReturn(Optional.of(sesionFaltante));
        when(movimientoCajaRepository.findBySesionCajaIdOrderByFechaAscIdAsc(302L)).thenReturn(List.of(venta75));
        when(arqueoDenominacionRepository.existsBySesionCajaId(302L)).thenReturn(false);
        when(arqueoDenominacionRepository.saveAllAndFlush(any())).thenAnswer(inv -> inv.getArgument(0));
        when(sesionCajaRepository.saveAndFlush(any(SesionCaja.class))).thenAnswer(inv -> inv.getArgument(0));

        mockMvc.perform(withCsrf(post("/api/caja/cerrar"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "denominaciones": [
                                    { "tipoMoneda": "BILLETE", "valorDenominacion": 20.00, "cantidad": 6 }
                                  ],
                                  "observacionCierre": "Faltante de $5.00 reportado"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sesion.diferenciaEfectivo").value(-5.00))
                .andExpect(jsonPath("$.resultadoCuadre").value("FALTANTE"));

        // 2. SOBRANTE ($125.50 contados vs $125.00 esperados -> +0.50)
        SesionCaja sesionSobrante = new SesionCaja(cajero2, new BigDecimal("50.00"));
        sesionSobrante.setId(303L);
        MovimientoCaja venta75C2 = crearMovimiento(11L, sesionSobrante, cajero2, TipoMovimientoCaja.INGRESO, OrigenMovimientoCaja.VENTA, MedioPago.EFECTIVO, "75.00");

        when(sesionCajaRepository.findOpenByUsuarioIdForUpdate(4L)).thenReturn(Optional.of(sesionSobrante));
        when(movimientoCajaRepository.findBySesionCajaIdOrderByFechaAscIdAsc(303L)).thenReturn(List.of(venta75C2));
        when(arqueoDenominacionRepository.existsBySesionCajaId(303L)).thenReturn(false);

        mockMvc.perform(withCsrf(post("/api/caja/cerrar"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_2)
                        .cookie(cajero2Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "denominaciones": [
                                    { "tipoMoneda": "BILLETE", "valorDenominacion": 100.00, "cantidad": 1 },
                                    { "tipoMoneda": "BILLETE", "valorDenominacion": 20.00,  "cantidad": 1 },
                                    { "tipoMoneda": "BILLETE", "valorDenominacion": 5.00,   "cantidad": 1 },
                                    { "tipoMoneda": "MONEDA",  "valorDenominacion": 0.25,   "cantidad": 2 }
                                  ]
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.sesion.totalContadoEfectivo").value(125.50))
                .andExpect(jsonPath("$.sesion.diferenciaEfectivo").value(0.50))
                .andExpect(jsonPath("$.resultadoCuadre").value("SOBRANTE"));

        // 3. Cierre duplicado / sin caja abierta -> 409 Conflict
        when(sesionCajaRepository.findOpenByUsuarioIdForUpdate(3L)).thenReturn(Optional.empty());
        mockMvc.perform(withCsrf(post("/api/caja/cerrar"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "denominaciones": [
                                    { "tipoMoneda": "BILLETE", "valorDenominacion": 10.00, "cantidad": 1 }
                                  ]
                                }
                                """))
                .andExpect(status().isConflict());

        // 4. Validaciones 400: combinacion USD invalida, denominacion duplicada, cantidad negativa, lista vacia
        mockMvc.perform(withCsrf(post("/api/caja/cerrar"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "denominaciones": [
                                    { "tipoMoneda": "BILLETE", "valorDenominacion": 0.25, "cantidad": 2 }
                                  ]
                                }
                                """))
                .andExpect(status().isBadRequest());

        mockMvc.perform(withCsrf(post("/api/caja/cerrar"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "denominaciones": [
                                    { "tipoMoneda": "MONEDA", "valorDenominacion": 20.00, "cantidad": 1 }
                                  ]
                                }
                                """))
                .andExpect(status().isBadRequest());

        mockMvc.perform(withCsrf(post("/api/caja/cerrar"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "denominaciones": [
                                    { "tipoMoneda": "BILLETE", "valorDenominacion": 10.00, "cantidad": 1 },
                                    { "tipoMoneda": "BILLETE", "valorDenominacion": 10.00, "cantidad": 2 }
                                  ]
                                }
                                """))
                .andExpect(status().isBadRequest());

        mockMvc.perform(withCsrf(post("/api/caja/cerrar"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "denominaciones": [
                                    { "tipoMoneda": "BILLETE", "valorDenominacion": 10.00, "cantidad": -1 }
                                  ]
                                }
                                """))
                .andExpect(status().isBadRequest());

        mockMvc.perform(withCsrf(post("/api/caja/cerrar"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"denominaciones\": []}"))
                .andExpect(status().isBadRequest());
    }

    private MovimientoCaja crearMovimiento(
            Long id,
            SesionCaja sesion,
            Usuario usuario,
            TipoMovimientoCaja tipo,
            OrigenMovimientoCaja origen,
            MedioPago medio,
            String monto
    ) {
        MovimientoCaja m = new MovimientoCaja();
        m.setId(id);
        m.setSesionCaja(sesion);
        m.setUsuario(usuario);
        m.setTipoMovimiento(tipo);
        m.setOrigen(origen);
        m.setMedioPago(medio);
        m.setMonto(new BigDecimal(monto));
        m.setDescripcion(origen.name());
        m.setFecha(OffsetDateTime.now());
        return m;
    }
}

