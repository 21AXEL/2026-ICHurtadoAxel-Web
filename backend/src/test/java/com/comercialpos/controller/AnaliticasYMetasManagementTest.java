package com.comercialpos.controller;

import com.comercialpos.domain.entity.AbonoPlanSepare;
import com.comercialpos.domain.entity.AjusteInventario;
import com.comercialpos.domain.entity.Categoria;
import com.comercialpos.domain.entity.Cliente;
import com.comercialpos.domain.entity.DetallePlanSepare;
import com.comercialpos.domain.entity.DetalleVenta;
import com.comercialpos.domain.entity.EstadoPlanSepare;
import com.comercialpos.domain.entity.MedioPago;
import com.comercialpos.domain.entity.MetaMensual;
import com.comercialpos.domain.entity.MovimientoCaja;
import com.comercialpos.domain.entity.PlanSepare;
import com.comercialpos.domain.entity.Producto;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.SesionCaja;
import com.comercialpos.domain.entity.TarifaAplicada;
import com.comercialpos.domain.entity.TipoAjusteInventario;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.domain.entity.VarianteProducto;
import com.comercialpos.domain.entity.Venta;
import com.comercialpos.exception.GlobalExceptionHandler;
import com.comercialpos.repository.AbonoPlanSepareRepository;
import com.comercialpos.repository.AjusteInventarioRepository;
import com.comercialpos.repository.DetallePlanSepareRepository;
import com.comercialpos.repository.DetalleVentaRepository;
import com.comercialpos.repository.MetaMensualRepository;
import com.comercialpos.repository.MovimientoCajaRepository;
import com.comercialpos.repository.PlanSepareRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.repository.VarianteProductoRepository;
import com.comercialpos.repository.VentaRepository;
import com.comercialpos.security.AuthCookieService;
import com.comercialpos.security.CsrfCookieFilter;
import com.comercialpos.security.JwtAuthenticationFilter;
import com.comercialpos.security.JwtProperties;
import com.comercialpos.security.JwtService;
import com.comercialpos.security.OriginValidationFilter;
import com.comercialpos.security.SecurityConfig;
import com.comercialpos.service.AnaliticasService;
import com.comercialpos.service.MetaMensualService;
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
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = {AnaliticasController.class, MetaMensualController.class})
@Import({
        SecurityConfig.class,
        AuthCookieService.class,
        CsrfCookieFilter.class,
        OriginValidationFilter.class,
        JwtService.class,
        JwtAuthenticationFilter.class,
        MetaMensualService.class,
        AnaliticasService.class,
        GlobalExceptionHandler.class,
        AnaliticasYMetasManagementTest.JwtPropsConfig.class
})
@TestPropertySource(properties = {
        "app.security.jwt.secret=Test_JWT_Secret_Key_32_Bytes_Minimum_Length_12345!",
        "app.security.jwt.expiration-seconds=3600",
        "app.security.jwt.cookie-name=COMERCIALPOS_AUTH",
        "app.security.jwt.cookie-secure=false",
        "app.security.jwt.cookie-same-site=Lax"
})
class AnaliticasYMetasManagementTest {

    private static final String CSRF_TOKEN = "test-csrf-analiticas-123";
    private static final String TAB_ADMIN = "a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1";
    private static final String TAB_CAJERO = "b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2";
    private static final String TAB_INV = "c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3";
    private static final ZoneOffset EC = ZoneOffset.ofHours(-5);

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
    private AjusteInventarioRepository ajusteInventarioRepository;

    @MockitoBean
    private VarianteProductoRepository varianteRepository;

    @MockitoBean
    private MetaMensualRepository metaMensualRepository;

    private Usuario admin;
    private Usuario cajeroA;
    private Usuario cajeroB;
    private Usuario invUser;
    private VarianteProducto varZapato;
    private VarianteProducto varBolso;

    @BeforeEach
    void setUp() {
        admin = buildUser(1L, "admin", "Gerente", RolUsuario.ADMINISTRADOR, true);
        cajeroA = buildUser(2L, "esme", "Esmeralda", RolUsuario.CAJERO, true);
        cajeroB = buildUser(3L, "carlos", "Carlos", RolUsuario.CAJERO, true);
        invUser = buildUser(4L, "inv", "Encargado", RolUsuario.ENCARGADO_INVENTARIO, true);

        for (Usuario u : List.of(admin, cajeroA, cajeroB, invUser)) {
            when(usuarioRepository.findById(u.getId())).thenReturn(Optional.of(u));
            when(usuarioRepository.findByUsername(u.getUsername())).thenReturn(Optional.of(u));
        }

        Categoria cat = new Categoria("Calzado", true);
        cat.setId(1L);
        Producto prodZap = new Producto(cat, "Zapatos Deportivos", null, true);
        prodZap.setId(10L);
        varZapato = new VarianteProducto(prodZap, "ZAP-39", "Talla 39", new BigDecimal("25.00"), new BigDecimal("20.00"), true);
        varZapato.setId(101L);

        Producto prodBolso = new Producto(cat, "Bolso Urbano", null, true);
        prodBolso.setId(11L);
        varBolso = new VarianteProducto(prodBolso, "BOL-01", "Estándar", new BigDecimal("50.00"), new BigDecimal("40.00"), true);
        varBolso.setId(102L);

        when(ventaRepository.findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(any(), any()))
                .thenReturn(List.of());
        when(planSepareRepository.findByFechaCreacionGreaterThanEqualAndFechaCreacionLessThanOrderByFechaCreacionAscIdAsc(any(), any()))
                .thenReturn(List.of());
        when(planSepareRepository.findByEstadoAndFechaEntregaGreaterThanEqualAndFechaEntregaLessThanOrderByFechaEntregaAscIdAsc(any(), any(), any()))
                .thenReturn(List.of());
        when(planSepareRepository.findByEstadoOrderByFechaCreacionAscIdAsc(any()))
                .thenReturn(List.of());
        when(abonoPlanSepareRepository.findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(any(), any()))
                .thenReturn(List.of());
        when(movimientoCajaRepository.findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(any(), any()))
                .thenReturn(List.of());
        when(ajusteInventarioRepository.findByTipoAjusteAndFechaGreaterThanEqualAndFechaLessThanOrderByFechaDescIdDesc(any(), any(), any()))
                .thenReturn(List.of());
        when(detalleVentaRepository.findByVentaIdInOrderByVentaIdAscIdAsc(anyCollection()))
                .thenReturn(List.of());
        when(detallePlanSepareRepository.findByPlanSepareIdInOrderByPlanSepareIdAscIdAsc(anyCollection()))
                .thenReturn(List.of());
        when(varianteRepository.sumStockReservadoTotal()).thenReturn(0L);
        when(metaMensualRepository.findByAnioAndMes(any(), any())).thenReturn(Optional.empty());
    }

    @Test
    void seguridadExclusivaAdministradorEnAnaliticasYMetas() throws Exception {
        mockMvc.perform(get("/api/analiticas/dashboard"))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(withSession(get("/api/analiticas/dashboard"), cajeroA, TAB_CAJERO))
                .andExpect(status().isForbidden());

        mockMvc.perform(withSession(get("/api/analiticas/dashboard"), invUser, TAB_INV))
                .andExpect(status().isForbidden());

        mockMvc.perform(withSession(get("/api/metas/2026/12"), cajeroA, TAB_CAJERO))
                .andExpect(status().isForbidden());

        // Sin CSRF en PUT /api/metas -> 403
        mockMvc.perform(withSession(
                        put("/api/metas/2026/12")
                                .header(HttpHeaders.ORIGIN, "http://localhost")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"montoObjetivo\":500.00}"),
                        admin, TAB_ADMIN))
                .andExpect(status().isForbidden());
    }

    @Test
    void metaSinConfigurarDevuelveNullSinCeroFicticioYGuardarMetaCalculaCumplimiento() throws Exception {
        // Sin meta configurada -> porcentajeCumplimiento = null y estadoTexto = "Sin meta configurada"
        mockMvc.perform(withSession(get("/api/metas/2026/11"), admin, TAB_ADMIN))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.metaConfigurada").value(false))
                .andExpect(jsonPath("$.montoObjetivo").doesNotExist())
                .andExpect(jsonPath("$.porcentajeCumplimiento").doesNotExist())
                .andExpect(jsonPath("$.estadoTexto").value("Sin meta configurada"));

        // Guardar meta mensual de $200.00 -> 200 OK
        when(metaMensualRepository.saveAndFlush(any(MetaMensual.class))).thenAnswer(inv -> {
            MetaMensual m = inv.getArgument(0);
            m.setId(5L);
            return m;
        });

        mockMvc.perform(withWriteSecurity(
                        put("/api/metas/2026/12")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"montoObjetivo\":200.00}"),
                        admin, TAB_ADMIN))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.metaConfigurada").value(true))
                .andExpect(jsonPath("$.montoObjetivo").value(200.00))
                .andExpect(jsonPath("$.estadoTexto").value("En progreso"));
    }

    @Test
    void dashboardSeparaActividadCompletadaRecaudacionCajerosYDanosPd07SinDobleConteo() throws Exception {
        OffsetDateTime decDesde = OffsetDateTime.of(2026, 12, 1, 0, 0, 0, 0, EC);
        OffsetDateTime decHasta = OffsetDateTime.of(2027, 1, 1, 0, 0, 0, 0, EC);

        Cliente cliente = new Cliente("0801234567", "Ana Paredes", "0998877665", false);
        cliente.setId(21L);
        SesionCaja sesionA = new SesionCaja(cajeroA, new BigDecimal("50.00"));
        sesionA.setId(1L);
        SesionCaja sesionB = new SesionCaja(cajeroB, new BigDecimal("50.00"));
        sesionB.setId(2L);

        // Venta presencial de $50 (2x ZAP-39) registrada por cajeroA el 10-dic (EFECTIVO)
        Venta venta1 = new Venta("VTA-000001", sesionA, cajeroA, cliente, new BigDecimal("50.00"),
                MedioPago.EFECTIVO, new BigDecimal("50.00"), BigDecimal.ZERO.setScale(2), null, "k1", "h1");
        venta1.setId(1L);
        venta1.setFecha(OffsetDateTime.of(2026, 12, 10, 10, 0, 0, 0, EC));
        DetalleVenta dv1 = new DetalleVenta(venta1, varZapato, 2, TarifaAplicada.MINORISTA, new BigDecimal("25.00"), new BigDecimal("50.00"));
        dv1.setId(11L);

        // Plan Separe ENTREGADO en diciembre ($100, 2x BOL-01), creado por cajeroA en noviembre y entregado por cajeroB en diciembre
        PlanSepare planEntregado = new PlanSepare("PS-000001", cliente, cajeroA, new BigDecimal("100.00"), null, "kp1", "hp1");
        planEntregado.setId(10L);
        planEntregado.setFechaCreacion(OffsetDateTime.of(2026, 11, 20, 11, 0, 0, 0, EC));
        planEntregado.setSaldoPendiente(new BigDecimal("0.00"));
        planEntregado.setEstado(EstadoPlanSepare.ENTREGADO);
        planEntregado.setUsuarioEntrega(cajeroB);
        planEntregado.setFechaEntrega(OffsetDateTime.of(2026, 12, 12, 15, 0, 0, 0, EC));
        DetallePlanSepare dp1 = new DetallePlanSepare(planEntregado, varBolso, 2, TarifaAplicada.MINORISTA, new BigDecimal("50.00"), new BigDecimal("100.00"));
        dp1.setId(21L);

        // Nuevo Plan Separe ACTIVO creado en diciembre ($75, saldo $45) por cajeroA, con abono de $30 cobrado por cajeroB (TRANSFERENCIA)
        PlanSepare planActivo = new PlanSepare("PS-000002", cliente, cajeroA, new BigDecimal("75.00"), null, "kp2", "hp2");
        planActivo.setId(11L);
        planActivo.setFechaCreacion(OffsetDateTime.of(2026, 12, 15, 9, 0, 0, 0, EC));
        planActivo.setSaldoPendiente(new BigDecimal("45.00"));
        planActivo.setEstado(EstadoPlanSepare.ACTIVO);

        AbonoPlanSepare abonoDec = new AbonoPlanSepare("ABN-000003", planActivo, sesionB, cajeroB,
                new BigDecimal("30.00"), MedioPago.TRANSFERENCIA, null, null, "PICHINCHA-112233", "ka3", "ha3");
        abonoDec.setId(31L);
        abonoDec.setFecha(OffsetDateTime.of(2026, 12, 15, 9, 5, 0, 0, EC));

        MovimientoCaja movVenta = MovimientoCaja.ingresoPorVenta(sesionA, cajeroA, venta1, MedioPago.EFECTIVO, new BigDecimal("50.00"), "Venta VTA-000001");
        movVenta.setId(101L);
        movVenta.setFecha(venta1.getFecha());
        MovimientoCaja movAbono = MovimientoCaja.ingresoPorAbonoPlanSepare(sesionB, cajeroB, 31L, MedioPago.TRANSFERENCIA, new BigDecimal("30.00"), "Abono ABN-000003");
        movAbono.setId(102L);
        movAbono.setFecha(abonoDec.getFecha());

        AjusteInventario dano = new AjusteInventario(varZapato, invUser, TipoAjusteInventario.BAJA_DANO, -1, 10, 9, "Defecto de fábrica");
        dano.setId(501L);
        dano.setFecha(OffsetDateTime.of(2026, 12, 18, 12, 0, 0, 0, EC));

        MetaMensual metaDec = new MetaMensual((short) 2026, (short) 12, new BigDecimal("200.00"), admin);
        metaDec.setId(1L);

        when(ventaRepository.findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(eq(decDesde), eq(decHasta)))
                .thenReturn(List.of(venta1));
        when(detalleVentaRepository.findByVentaIdInOrderByVentaIdAscIdAsc(List.of(1L)))
                .thenReturn(List.of(dv1));
        when(planSepareRepository.findByFechaCreacionGreaterThanEqualAndFechaCreacionLessThanOrderByFechaCreacionAscIdAsc(eq(decDesde), eq(decHasta)))
                .thenReturn(List.of(planActivo));
        when(planSepareRepository.findByEstadoAndFechaEntregaGreaterThanEqualAndFechaEntregaLessThanOrderByFechaEntregaAscIdAsc(
                eq(EstadoPlanSepare.ENTREGADO), eq(decDesde), eq(decHasta)))
                .thenReturn(List.of(planEntregado));
        when(detallePlanSepareRepository.findByPlanSepareIdInOrderByPlanSepareIdAscIdAsc(List.of(10L)))
                .thenReturn(List.of(dp1));
        when(abonoPlanSepareRepository.findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(eq(decDesde), eq(decHasta)))
                .thenReturn(List.of(abonoDec));
        when(movimientoCajaRepository.findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(eq(decDesde), eq(decHasta)))
                .thenReturn(List.of(movVenta, movAbono));
        when(ajusteInventarioRepository.findByTipoAjusteAndFechaGreaterThanEqualAndFechaLessThanOrderByFechaDescIdDesc(
                eq(TipoAjusteInventario.BAJA_DANO), eq(decDesde), eq(decHasta)))
                .thenReturn(List.of(dano));
        when(planSepareRepository.findByEstadoOrderByFechaCreacionAscIdAsc(EstadoPlanSepare.ACTIVO))
                .thenReturn(List.of(planActivo));
        when(planSepareRepository.findByEstadoOrderByFechaCreacionAscIdAsc(EstadoPlanSepare.ENTREGADO))
                .thenReturn(List.of(planEntregado));
        when(varianteRepository.sumStockReservadoTotal()).thenReturn(3L);
        when(metaMensualRepository.findByAnioAndMes((short) 2026, (short) 12)).thenReturn(Optional.of(metaDec));

        mockMvc.perform(withSession(get("/api/analiticas/dashboard?anio=2026&mes=12"), admin, TAB_ADMIN))
                .andExpect(status().isOk())
                // Actividad comercial completada = $50 venta + $100 entregado = $150 (NO incluye $75 activo ni $30 abono)
                .andExpect(jsonPath("$.actividadComercial.ventasPresencialesTotal").value(50.00))
                .andExpect(jsonPath("$.actividadComercial.planSepareEntregadosTotal").value(100.00))
                .andExpect(jsonPath("$.actividadComercial.actividadComercialCompletada").value(150.00))
                // Recaudacion real = $50 efectivo + $30 transferencia = $80 (NO suma $100 de entrega ni fondo inicial)
                .andExpect(jsonPath("$.recaudacion.cobrosVentasPresenciales").value(50.00))
                .andExpect(jsonPath("$.recaudacion.abonosPlanSepare").value(30.00))
                .andExpect(jsonPath("$.recaudacion.totalCobrado").value(80.00))
                .andExpect(jsonPath("$.recaudacion.totalEfectivo").value(50.00))
                .andExpect(jsonPath("$.recaudacion.totalTransferencias").value(30.00))
                .andExpect(jsonPath("$.recaudacion.totalTarjetas").value(0.00))
                // Meta mensual = $150 / $200 = 75.00%
                .andExpect(jsonPath("$.metaMensual.porcentajeCumplimiento").value(75.00))
                .andExpect(jsonPath("$.metaMensual.montoRestante").value(50.00))
                // Plan Separe snapshot actual claramente etiquetado
                .andExpect(jsonPath("$.planSepare.snapshotActual.esEstadoActual").value(true))
                .andExpect(jsonPath("$.planSepare.snapshotActual.apartadosActivosActuales").value(1))
                .andExpect(jsonPath("$.planSepare.snapshotActual.saldoPendienteActivoActual").value(45.00))
                .andExpect(jsonPath("$.planSepare.snapshotActual.unidadesReservadasActuales").value(3))
                // Ranking productos: 2 venta directa + 2 plan entregado = 4 unidades (no cuenta el plan ACTIVO)
                .andExpect(jsonPath("$.rankingProductos.unidadesVentaDirectaTotal").value(2))
                .andExpect(jsonPath("$.rankingProductos.unidadesPlanSepareEntregadoTotal").value(2))
                .andExpect(jsonPath("$.rankingProductos.unidadesComercializadasTotal").value(4))
                // Danos PD-07: solo unidades fisicas
                .andExpect(jsonPath("$.perdidasDanos.totalUnidadesDanadas").value(1));
    }

    private Usuario buildUser(Long id, String username, String nombre, RolUsuario rol, boolean activo) {
        Usuario u = new Usuario(username, passwordEncoder.encode("Pass123!"), nombre, rol, activo);
        u.setId(id);
        return u;
    }

    private MockHttpServletRequestBuilder withSession(
            MockHttpServletRequestBuilder req,
            Usuario user,
            String tabId
    ) {
        return req
                .header("X-Tab-Id", tabId)
                .cookie(new Cookie("COMERCIALPOS_AUTH_" + tabId, jwtService.generateToken(user)));
    }

    private MockHttpServletRequestBuilder withWriteSecurity(
            MockHttpServletRequestBuilder req,
            Usuario user,
            String tabId
    ) {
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

