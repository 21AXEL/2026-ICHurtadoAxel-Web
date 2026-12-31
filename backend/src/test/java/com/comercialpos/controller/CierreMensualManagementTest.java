package com.comercialpos.controller;

import com.comercialpos.domain.entity.CierreMensual;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.SesionCaja;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.exception.GlobalExceptionHandler;
import com.comercialpos.repository.AbonoPlanSepareRepository;
import com.comercialpos.repository.AjusteInventarioRepository;
import com.comercialpos.repository.CierreMensualRepository;
import com.comercialpos.repository.DetallePlanSepareRepository;
import com.comercialpos.repository.DetalleVentaRepository;
import com.comercialpos.repository.MetaMensualRepository;
import com.comercialpos.repository.MovimientoCajaRepository;
import com.comercialpos.repository.PlanSepareRepository;
import com.comercialpos.repository.SesionCajaRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.repository.VentaRepository;
import com.comercialpos.security.AuthCookieService;
import com.comercialpos.security.CsrfCookieFilter;
import com.comercialpos.security.JwtAuthenticationFilter;
import com.comercialpos.security.JwtProperties;
import com.comercialpos.security.JwtService;
import com.comercialpos.security.OriginValidationFilter;
import com.comercialpos.security.SecurityConfig;
import com.comercialpos.service.CierreMensualService;
import com.comercialpos.service.CierreMensualTransactionExecutor;
import com.comercialpos.service.PdfInformeService;
import com.comercialpos.service.PeriodoMensualGuard;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.openpdf.text.pdf.PdfReader;
import org.openpdf.text.pdf.parser.PdfTextExtractor;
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

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = {CierreMensualController.class})
@Import({
        SecurityConfig.class,
        AuthCookieService.class,
        CsrfCookieFilter.class,
        OriginValidationFilter.class,
        JwtService.class,
        JwtAuthenticationFilter.class,
        PeriodoMensualGuard.class,
        CierreMensualTransactionExecutor.class,
        CierreMensualService.class,
        PdfInformeService.class,
        GlobalExceptionHandler.class,
        CierreMensualManagementTest.JwtPropsConfig.class
})
@TestPropertySource(properties = {
        "app.security.jwt.secret=Test_JWT_Secret_Key_32_Bytes_Minimum_Length_12345!",
        "app.security.jwt.expiration-seconds=3600",
        "app.security.jwt.cookie-name=COMERCIALPOS_AUTH",
        "app.security.jwt.cookie-secure=false",
        "app.security.jwt.cookie-same-site=Lax"
})
class CierreMensualManagementTest {

    private static final String CSRF_TOKEN = "test-csrf-cierre-123";
    private static final String TAB_ADMIN = "a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1";
    private static final String TAB_CAJERO = "b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2";
    private static final String TAB_INV = "c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3";

    @EnableConfigurationProperties(JwtProperties.class)
    static class JwtPropsConfig {
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private JwtService jwtService;

    @Autowired
    private CierreMensualTransactionExecutor executor;

    @MockitoBean
    private UsuarioRepository usuarioRepository;

    @MockitoBean
    private CierreMensualRepository cierreMensualRepository;

    @MockitoBean
    private VentaRepository ventaRepository;

    @MockitoBean
    private DetalleVentaRepository detalleVentaRepository;

    @MockitoBean
    private PlanSepareRepository planSepareRepository;

    @MockitoBean
    private DetallePlanSepareRepository detallePlanSepareRepository;

    @MockitoBean
    private AbonoPlanSepareRepository abonoPlanSepareRepository;

    @MockitoBean
    private MovimientoCajaRepository movimientoCajaRepository;

    @MockitoBean
    private SesionCajaRepository sesionCajaRepository;

    @MockitoBean
    private AjusteInventarioRepository ajusteInventarioRepository;

    @MockitoBean
    private MetaMensualRepository metaMensualRepository;

    private Usuario admin;
    private Usuario cajero;
    private Usuario invUser;

    @BeforeEach
    void setUp() {
        // Fijar reloj en 2026-12-15 12:00 Ecuador (UTC-5) para pruebas deterministas de V-01
        executor.setClockForTesting(Clock.fixed(
                Instant.parse("2026-12-15T17:00:00Z"),
                CierreMensualTransactionExecutor.ZONA_ECUADOR
        ));

        admin = buildUser(1L, "admin", "Gerente General", RolUsuario.ADMINISTRADOR, true);
        cajero = buildUser(2L, "esme", "Esmeralda", RolUsuario.CAJERO, true);
        invUser = buildUser(3L, "inv", "Encargado", RolUsuario.ENCARGADO_INVENTARIO, true);

        for (Usuario u : List.of(admin, cajero, invUser)) {
            when(usuarioRepository.findById(u.getId())).thenReturn(Optional.of(u));
            when(usuarioRepository.findByUsername(u.getUsername())).thenReturn(Optional.of(u));
        }

        when(cierreMensualRepository.findByAnioAndMes(any(), any())).thenReturn(Optional.empty());
        when(cierreMensualRepository.existsByAnioAndMes(any(), any())).thenReturn(false);
        when(sesionCajaRepository.findAbiertasQueAfectanPeriodo(any(), any())).thenReturn(List.of());
        when(sesionCajaRepository.findAbiertasQueAfectanPeriodoForUpdate(any(), any())).thenReturn(List.of());
        when(sesionCajaRepository.findByEstadoAndFechaAperturaGreaterThanEqualAndFechaAperturaLessThanOrderByFechaAperturaAscIdAsc(any(), any(), any()))
                .thenReturn(List.of());
        when(ventaRepository.findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(any(), any())).thenReturn(List.of());
        when(planSepareRepository.findByFechaCreacionGreaterThanEqualAndFechaCreacionLessThanOrderByFechaCreacionAscIdAsc(any(), any())).thenReturn(List.of());
        when(planSepareRepository.findByEstadoAndFechaEntregaGreaterThanEqualAndFechaEntregaLessThanOrderByFechaEntregaAscIdAsc(any(), any(), any())).thenReturn(List.of());
        when(abonoPlanSepareRepository.findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(any(), any())).thenReturn(List.of());
        when(movimientoCajaRepository.findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(any(), any())).thenReturn(List.of());
        when(ajusteInventarioRepository.findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaDescIdDesc(any(), any())).thenReturn(List.of());
        when(metaMensualRepository.findByAnioAndMes(any(), any())).thenReturn(Optional.empty());
    }

    @Test
    void seguridadExclusivaAdministradorYConfirmacionObligatoria() throws Exception {
        mockMvc.perform(get("/api/cierres-mensuales"))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(withSession(get("/api/cierres-mensuales"), cajero, TAB_CAJERO))
                .andExpect(status().isForbidden());

        mockMvc.perform(withSession(get("/api/cierres-mensuales"), invUser, TAB_INV))
                .andExpect(status().isForbidden());

        // Sin CSRF -> 403
        mockMvc.perform(withSession(
                        post("/api/cierres-mensuales")
                                .header(HttpHeaders.ORIGIN, "http://localhost")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"anio\":2026,\"mes\":11,\"confirmado\":true}"),
                        admin, TAB_ADMIN))
                .andExpect(status().isForbidden());

        // confirmado = false -> 400
        mockMvc.perform(withWriteSecurity(
                        post("/api/cierres-mensuales")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"anio\":2026,\"mes\":11,\"confirmado\":false}"),
                        admin, TAB_ADMIN))
                .andExpect(status().isBadRequest());
    }

    @Test
    void bloqueaMesEnCursoSesionesAbiertasYCierreDuplicado() throws Exception {
        // 1. Mes actual (Dic 2026) no cerrable -> preview BLOQUEADO y POST 400
        mockMvc.perform(withSession(get("/api/cierres-mensuales/previsualizar?anio=2026&mes=12"), admin, TAB_ADMIN))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.puedeCerrar").value(false))
                .andExpect(jsonPath("$.validaciones[0].codigo").value("V-01"))
                .andExpect(jsonPath("$.validaciones[0].estado").value("BLOQUEADO"));

        mockMvc.perform(withWriteSecurity(
                        post("/api/cierres-mensuales")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"anio\":2026,\"mes\":12,\"confirmado\":true}"),
                        admin, TAB_ADMIN))
                .andExpect(status().isBadRequest());

        // 2. Mes finalizado (Nov 2026) con caja ABIERTA -> 409 Conflict
        SesionCaja abierta = new SesionCaja(cajero, new BigDecimal("50.00"));
        abierta.setId(9L);
        abierta.setFechaApertura(OffsetDateTime.of(2026, 11, 30, 18, 0, 0, 0, ZoneOffset.ofHours(-5)));
        when(sesionCajaRepository.findAbiertasQueAfectanPeriodoForUpdate(any(), any())).thenReturn(List.of(abierta));

        mockMvc.perform(withWriteSecurity(
                        post("/api/cierres-mensuales")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"anio\":2026,\"mes\":11,\"confirmado\":true}"),
                        admin, TAB_ADMIN))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("ABIERTAS")));

        // 3. Mes ya cerrado -> 409 Conflict
        when(sesionCajaRepository.findAbiertasQueAfectanPeriodoForUpdate(any(), any())).thenReturn(List.of());
        when(cierreMensualRepository.existsByAnioAndMes((short) 2026, (short) 11)).thenReturn(true);

        mockMvc.perform(withWriteSecurity(
                        post("/api/cierres-mensuales")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"anio\":2026,\"mes\":11,\"confirmado\":true}"),
                        admin, TAB_ADMIN))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("ya fue cerrado")));

        verify(cierreMensualRepository, never()).saveAndFlush(any());
    }

    @Test
    void cierreValidoSinMetaGuardaNullYleyendaInternaSri() throws Exception {
        when(cierreMensualRepository.nextInformeSequence()).thenReturn(1L);
        when(cierreMensualRepository.saveAndFlush(any(CierreMensual.class))).thenAnswer(inv -> {
            CierreMensual c = inv.getArgument(0);
            c.setId(10L);
            return c;
        });

        mockMvc.perform(withWriteSecurity(
                        post("/api/cierres-mensuales")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"anio\":2026,\"mes\":11,\"confirmado\":true,\"observacion\":\"Cierre de prueba\"}"),
                        admin, TAB_ADMIN))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.numeroInforme").value("CM-202611-0001"))
                .andExpect(jsonPath("$.metaConfigurada").value(false))
                .andExpect(jsonPath("$.metaMensualObjetivo").doesNotExist())
                .andExpect(jsonPath("$.porcentajeCumplimientoMeta").doesNotExist())
                .andExpect(jsonPath("$.detalleSnapshot.estadoMetaTexto").value("Sin meta configurada"))
                .andExpect(jsonPath("$.detalleSnapshot.leyendaDocumentoInterno")
                        .value("INFORME INTERNO — SIN VALIDEZ TRIBUTARIA SRI"));
    }

    @Test
    void descargarPdfRespetaRbac404EncabezadosYEsSoloLecturaDesdeSnapshot() throws Exception {
        // 1. Sin autenticacion -> 401
        mockMvc.perform(get("/api/cierres-mensuales/10/pdf"))
                .andExpect(status().isUnauthorized());

        // 2. Cajero e Inventario -> 403
        mockMvc.perform(withSession(get("/api/cierres-mensuales/10/pdf"), cajero, TAB_CAJERO))
                .andExpect(status().isForbidden());
        mockMvc.perform(withSession(get("/api/cierres-mensuales/10/pdf"), invUser, TAB_INV))
                .andExpect(status().isForbidden());

        // 3. Cierre inexistente -> 404 JSON limpio
        when(cierreMensualRepository.findWithUsuarioById(999L)).thenReturn(Optional.empty());
        mockMvc.perform(withSession(
                        get("/api/cierres-mensuales/999/pdf").accept(MediaType.APPLICATION_PDF, MediaType.APPLICATION_JSON),
                        admin, TAB_ADMIN))
                .andExpect(status().isNotFound())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
                .andExpect(jsonPath("$.status").value(404));

        // 4. Cierre existente -> 200 application/pdf, headers seguros, sin consultas operativas ni escrituras
        CierreMensual cierre = buildCierreEntity(10L, "CM-202611-0001", admin);
        when(cierreMensualRepository.findWithUsuarioById(10L)).thenReturn(Optional.of(cierre));

        MvcResult res1 = mockMvc.perform(withSession(get("/api/cierres-mensuales/10/pdf"), admin, TAB_ADMIN))
                .andExpect(status().isOk())
                .andExpect(content().contentType(MediaType.APPLICATION_PDF))
                .andExpect(header().string(HttpHeaders.CONTENT_DISPOSITION,
                        org.hamcrest.Matchers.containsString("attachment")))
                .andExpect(header().string(HttpHeaders.CONTENT_DISPOSITION,
                        org.hamcrest.Matchers.containsString("ComercialPOS-CM-202611-0001.pdf")))
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL,
                        org.hamcrest.Matchers.containsString("no-store")))
                .andExpect(header().string(HttpHeaders.PRAGMA, "no-cache"))
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andReturn();

        byte[] pdfBytes1 = res1.getResponse().getContentAsByteArray();
        assertThat(res1.getResponse().getContentLength()).isEqualTo(pdfBytes1.length);
        assertThat(new String(pdfBytes1, 0, 5, StandardCharsets.US_ASCII)).isEqualTo("%PDF-");

        try (PdfReader reader = new PdfReader(pdfBytes1)) {
            String text = new PdfTextExtractor(reader).getTextFromPage(1);
            assertThat(text).contains("CM-202611-0001");
            assertThat(text).contains("Noviembre 2026");
            assertThat(text).contains("INFORME INTERNO — SIN VALIDEZ TRIBUTARIA SRI");
            assertThat(text).contains("Sin meta configurada");
        }

        // 5. Descarga repetida funciona igual y no persiste ni consulta tablas operativas
        MvcResult res2 = mockMvc.perform(withSession(get("/api/cierres-mensuales/10/pdf"), admin, TAB_ADMIN))
                .andExpect(status().isOk())
                .andExpect(content().contentType(MediaType.APPLICATION_PDF))
                .andReturn();
        assertThat(res2.getResponse().getContentAsByteArray().length).isGreaterThan(1000);

        verify(cierreMensualRepository, never()).save(any());
        verify(cierreMensualRepository, never()).saveAndFlush(any());
        verifyNoInteractions(
                ventaRepository,
                detalleVentaRepository,
                planSepareRepository,
                detallePlanSepareRepository,
                abonoPlanSepareRepository,
                movimientoCajaRepository,
                sesionCajaRepository,
                ajusteInventarioRepository,
                metaMensualRepository
        );
    }

    private CierreMensual buildCierreEntity(Long id, String numeroInforme, Usuario responsable) {
        CierreMensual c = new CierreMensual();
        c.setId(id);
        c.setNumeroInforme(numeroInforme);
        c.setAnio((short) 2026);
        c.setMes((short) 11);
        c.setZonaHoraria("America/Guayaquil");
        c.setUsuarioCierre(responsable);
        c.setFechaCierre(OffsetDateTime.of(2026, 12, 1, 10, 0, 0, 0, ZoneOffset.ofHours(-5)));
        c.setCantidadVentas(1);
        c.setTotalVentas(new BigDecimal("50.00"));
        c.setCantidadPlanesEntregados(0);
        c.setTotalPlanesEntregados(new BigDecimal("0.00"));
        c.setActividadComercialCompletada(new BigDecimal("50.00"));
        c.setTotalOperacionesCompletadas(1);
        c.setTotalVentasEfectivo(new BigDecimal("50.00"));
        c.setTotalVentasTransferencia(new BigDecimal("0.00"));
        c.setTotalVentasTarjeta(new BigDecimal("0.00"));
        c.setCantidadAbonos(0);
        c.setTotalAbonos(new BigDecimal("0.00"));
        c.setTotalAbonosEfectivo(new BigDecimal("0.00"));
        c.setTotalAbonosTransferencia(new BigDecimal("0.00"));
        c.setTotalAbonosTarjeta(new BigDecimal("0.00"));
        c.setTotalRecaudado(new BigDecimal("50.00"));
        c.setTotalRecaudadoEfectivo(new BigDecimal("50.00"));
        c.setTotalRecaudadoTransferencia(new BigDecimal("0.00"));
        c.setTotalRecaudadoTarjeta(new BigDecimal("0.00"));
        c.setTotalEgresosEfectivo(new BigDecimal("0.00"));
        c.setPlanesCreadosPeriodo(0);
        c.setValorPlanesCreadosPeriodo(new BigDecimal("0.00"));
        c.setUnidadesVentaDirecta(2);
        c.setUnidadesPlanSepareEntregado(0);
        c.setUnidadesComercializadasTotal(2);
        c.setSesionesCajaCerradas(1);
        c.setDiferenciaArqueosAcumulada(new BigDecimal("0.00"));
        c.setUnidadesEntradasInventario(10);
        c.setUnidadesCorreccionesNetas(0);
        c.setUnidadesBajasDano(0);
        c.setMetaMensualObjetivo(null);
        c.setPorcentajeCumplimientoMeta(null);
        c.setObservacion("Observación congelada del snapshot");
        c.setResumenDetalleJson("""
                {
                  "leyendaDocumentoInterno": "INFORME INTERNO — SIN VALIDEZ TRIBUTARIA SRI",
                  "notaActividadComercial": "Métrica comercial operativa.",
                  "notaRecaudacion": "Recaudación real sin doble conteo.",
                  "notaDanos": "Bajas en unidades físicas.",
                  "estadoMetaTexto": "Sin meta configurada",
                  "cajeros": [],
                  "rankingProductos": [],
                  "rankingVariantes": [],
                  "detalleBajasDanos": [],
                  "sesionesCajaCerradas": []
                }
                """);
        return c;
    }

    private Usuario buildUser(Long id, String username, String nombre, RolUsuario rol, boolean activo) {
        Usuario u = new Usuario(username, passwordEncoder.encode("Pass123!"), nombre, rol, activo);
        u.setId(id);
        return u;
    }

    private MockHttpServletRequestBuilder withSession(MockHttpServletRequestBuilder req, Usuario user, String tabId) {
        return req.header("X-Tab-Id", tabId)
                .cookie(new Cookie("COMERCIALPOS_AUTH_" + tabId, jwtService.generateToken(user)));
    }

    private MockHttpServletRequestBuilder withWriteSecurity(MockHttpServletRequestBuilder req, Usuario user, String tabId) {
        return req
                .header(HttpHeaders.ORIGIN, "http://localhost")
                .header("X-Tab-Id", tabId)
                .header("X-XSRF-TOKEN", CSRF_TOKEN)
                .cookie(
                        new Cookie("COMERCIALPOS_AUTH_" + tabId, jwtService.generateToken(user)),
                        new Cookie("XSRF-TOKEN", CSRF_TOKEN)
                );
    }
}

