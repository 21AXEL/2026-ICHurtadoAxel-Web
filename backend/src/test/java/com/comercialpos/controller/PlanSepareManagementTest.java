package com.comercialpos.controller;

import com.comercialpos.domain.entity.AbonoPlanSepare;
import com.comercialpos.domain.entity.Categoria;
import com.comercialpos.domain.entity.Cliente;
import com.comercialpos.domain.entity.DetallePlanSepare;
import com.comercialpos.domain.entity.EstadoPlanSepare;
import com.comercialpos.domain.entity.MedioPago;
import com.comercialpos.domain.entity.MovimientoCaja;
import com.comercialpos.domain.entity.OrigenMovimientoCaja;
import com.comercialpos.domain.entity.PlanSepare;
import com.comercialpos.domain.entity.Producto;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.SesionCaja;
import com.comercialpos.domain.entity.TarifaAplicada;
import com.comercialpos.domain.entity.TipoMovimientoCaja;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.domain.entity.VarianteProducto;
import com.comercialpos.exception.GlobalExceptionHandler;
import com.comercialpos.repository.AbonoPlanSepareRepository;
import com.comercialpos.repository.ClienteRepository;
import com.comercialpos.repository.DetallePlanSepareRepository;
import com.comercialpos.repository.DetalleVentaRepository;
import com.comercialpos.repository.MovimientoCajaRepository;
import com.comercialpos.repository.PlanSepareRepository;
import com.comercialpos.repository.SesionCajaRepository;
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
import com.comercialpos.service.PlanSepareService;
import com.comercialpos.service.PlanSepareTransactionExecutor;
import com.comercialpos.service.VentaService;
import com.comercialpos.service.VentaTransactionExecutor;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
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
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyCollection;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = {PlanSepareController.class})
@Import({
        SecurityConfig.class,
        AuthCookieService.class,
        CsrfCookieFilter.class,
        OriginValidationFilter.class,
        JwtService.class,
        JwtAuthenticationFilter.class,
        VentaTransactionExecutor.class,
        VentaService.class,
        PlanSepareTransactionExecutor.class,
        PlanSepareService.class,
        GlobalExceptionHandler.class,
        PlanSepareManagementTest.JwtPropsConfig.class
})
@TestPropertySource(properties = {
        "app.security.jwt.secret=Test_JWT_Secret_Key_32_Bytes_Minimum_Length_12345!",
        "app.security.jwt.expiration-seconds=3600",
        "app.security.jwt.cookie-name=COMERCIALPOS_AUTH",
        "app.security.jwt.cookie-secure=false",
        "app.security.jwt.cookie-same-site=Lax"
})
class PlanSepareManagementTest {

    private static final String CSRF_TOKEN = "test-csrf-plan-123456";
    private static final String TAB_ADMIN = "a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1";
    private static final String TAB_INV = "b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2";
    private static final String TAB_CAJERO = "c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3";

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
    private VarianteProductoRepository varianteRepository;

    @MockitoBean
    private ClienteRepository clienteRepository;

    @MockitoBean
    private VentaRepository ventaRepository;

    @MockitoBean
    private DetalleVentaRepository detalleVentaRepository;

    @MockitoBean
    private MovimientoCajaRepository movimientoCajaRepository;

    @MockitoBean
    private PlanSepareRepository planSepareRepository;

    @MockitoBean
    private DetallePlanSepareRepository detallePlanSepareRepository;

    @MockitoBean
    private AbonoPlanSepareRepository abonoPlanSepareRepository;

    private Usuario adminUser;
    private Usuario invUser;
    private Usuario cajeroUser;
    private Usuario cajeroInactivo;
    private Cliente clienteRegistrado;
    private Cliente consumidorFinal;
    private Producto productoCalzado;
    private VarianteProducto varTalla39;
    private VarianteProducto varTalla40;
    private SesionCaja sesionAbierta;

    @BeforeEach
    void setUp() {
        adminUser = buildUser(1L, "admin", "Gerente General", RolUsuario.ADMINISTRADOR, true);
        invUser = buildUser(2L, "inventario", "Encargado Inventario", RolUsuario.ENCARGADO_INVENTARIO, true);
        cajeroUser = buildUser(3L, "esme", "Esmeralda Cajero", RolUsuario.CAJERO, true);
        cajeroInactivo = buildUser(4L, "ex_cajero", "Ex Cajero", RolUsuario.CAJERO, false);

        when(usuarioRepository.findById(1L)).thenReturn(Optional.of(adminUser));
        when(usuarioRepository.findById(2L)).thenReturn(Optional.of(invUser));
        when(usuarioRepository.findById(3L)).thenReturn(Optional.of(cajeroUser));
        when(usuarioRepository.findById(4L)).thenReturn(Optional.of(cajeroInactivo));
        when(usuarioRepository.findByUsername("admin")).thenReturn(Optional.of(adminUser));
        when(usuarioRepository.findByUsername("inventario")).thenReturn(Optional.of(invUser));
        when(usuarioRepository.findByUsername("esme")).thenReturn(Optional.of(cajeroUser));
        when(usuarioRepository.findByUsername("ex_cajero")).thenReturn(Optional.of(cajeroInactivo));

        clienteRegistrado = new Cliente("0801234567", "Ana Lucía Paredes", "0998877665", false);
        clienteRegistrado.setId(21L);
        consumidorFinal = new Cliente(Cliente.CONSUMIDOR_FINAL_IDENTIFICACION, Cliente.CONSUMIDOR_FINAL_NOMBRE, null, true);
        consumidorFinal.setId(1L);

        when(clienteRepository.findById(21L)).thenReturn(Optional.of(clienteRegistrado));
        when(clienteRepository.findById(1L)).thenReturn(Optional.of(consumidorFinal));

        Categoria calzado = new Categoria("Calzado", true);
        calzado.setId(1L);
        productoCalzado = new Producto(calzado, "Zapatos deportivos negros", "Calzado deportivo", true);
        productoCalzado.setId(10L);
        productoCalzado.setCantidadMinimaMayorista(3);

        varTalla39 = new VarianteProducto(
                productoCalzado, "ZAP-NEG-39", "Talla 39 / Negro",
                new BigDecimal("25.00"), new BigDecimal("21.00"), true
        );
        varTalla39.setId(101L);
        varTalla39.setStockFisico(10);
        varTalla39.setStockReservado(2);

        varTalla40 = new VarianteProducto(
                productoCalzado, "ZAP-NEG-40", "Talla 40 / Negro",
                new BigDecimal("25.00"), new BigDecimal("21.00"), true
        );
        varTalla40.setId(102L);
        varTalla40.setStockFisico(8);
        varTalla40.setStockReservado(0);

        when(varianteRepository.findWithProductoById(101L)).thenReturn(Optional.of(varTalla39));
        when(varianteRepository.findWithProductoById(102L)).thenReturn(Optional.of(varTalla40));
        when(varianteRepository.findByIdForUpdate(101L)).thenReturn(Optional.of(varTalla39));
        when(varianteRepository.findByIdForUpdate(102L)).thenReturn(Optional.of(varTalla40));
        when(varianteRepository.save(any(VarianteProducto.class))).thenAnswer(inv -> inv.getArgument(0));

        sesionAbierta = new SesionCaja(cajeroUser, new BigDecimal("50.00"));
        sesionAbierta.setId(2L);
        when(sesionCajaRepository.findOpenByUsuarioIdForUpdate(3L)).thenReturn(Optional.of(sesionAbierta));

        when(planSepareRepository.findWithRelacionesByUsuarioCreacionIdAndIdempotencyKey(anyLong(), anyString()))
                .thenReturn(Optional.empty());
        when(abonoPlanSepareRepository.findWithRelacionesByUsuarioIdAndIdempotencyKey(anyLong(), anyString()))
                .thenReturn(Optional.empty());
        when(movimientoCajaRepository.findByAbonoPlanSepareIdIn(anyCollection())).thenReturn(List.of());
    }

    @Test
    void seguridadRbacCsrfOriginYUsuarioDesactivado() throws Exception {
        // Sin autenticacion -> 401
        mockMvc.perform(get("/api/planes-separe"))
                .andExpect(status().isUnauthorized());

        // ENCARGADO_INVENTARIO -> 403
        mockMvc.perform(withSession(get("/api/planes-separe"), invUser, TAB_INV))
                .andExpect(status().isForbidden());

        // Usuario desactivado -> 401
        mockMvc.perform(withSession(get("/api/planes-separe"), cajeroInactivo, TAB_CAJERO))
                .andExpect(status().isUnauthorized());

        // Sin CSRF en POST -> 403
        mockMvc.perform(withSessionNoCsrf(
                        post("/api/planes-separe")
                                .header("Origin", "http://localhost")
                                .header("Idempotency-Key", "ps-csrf-test-0001")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"clienteId\":21,\"items\":[{\"varianteId\":101,\"cantidad\":1}]}"),
                        cajeroUser, TAB_CAJERO))
                .andExpect(status().isForbidden());

        // Origin no permitido -> 403
        mockMvc.perform(withPostSecurity(
                        post("/api/planes-separe")
                                .header("Idempotency-Key", "ps-origin-test-0001")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"clienteId\":21,\"items\":[{\"varianteId\":101,\"cantidad\":1}]}"),
                        cajeroUser, TAB_CAJERO, "https://atacante.example"))
                .andExpect(status().isForbidden());
    }

    @Test
    void crearPlanSepareConMayoristaAgrupadoReservaSinDescontarFisicoYRechazaConsumidorFinal() throws Exception {
        // 1. Consumidor Final rechazado -> 400
        mockMvc.perform(withPostSecurity(
                        post("/api/planes-separe")
                                .header("Idempotency-Key", "ps-cf-reject-0001")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"clienteId\":1,\"items\":[{\"varianteId\":101,\"cantidad\":1}]}"),
                        cajeroUser, TAB_CAJERO, "http://localhost"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("Consumidor Final")));

        // 2. Forzar MAYORISTA manualmente rechazado -> 400
        mockMvc.perform(withPostSecurity(
                        post("/api/planes-separe")
                                .header("Idempotency-Key", "ps-force-may-0001")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"clienteId\":21,\"tarifa\":\"MAYORISTA\",\"items\":[{\"varianteId\":101,\"cantidad\":1}]}"),
                        cajeroUser, TAB_CAJERO, "http://localhost"))
                .andExpect(status().isBadRequest());

        // 3. Creacion valida agrupando 2 de Talla 39 + 1 de Talla 40 = 3 (>= minimo 3 -> MAYORISTA $21.00, total $63.00)
        when(planSepareRepository.nextComprobanteSequence()).thenReturn(1L);
        when(planSepareRepository.saveAndFlush(any(PlanSepare.class))).thenAnswer(inv -> {
            PlanSepare p = inv.getArgument(0);
            p.setId(50L);
            return p;
        });
        AtomicLong detSeq = new AtomicLong(100);
        when(detallePlanSepareRepository.saveAllAndFlush(anyList())).thenAnswer(inv -> {
            List<DetallePlanSepare> list = inv.getArgument(0);
            list.forEach(d -> d.setId(detSeq.incrementAndGet()));
            return list;
        });

        // Enviar items en orden inverso (102 luego 101) para verificar bloqueo ascendente 101 -> 102
        mockMvc.perform(withPostSecurity(
                        post("/api/planes-separe")
                                .header("Idempotency-Key", "ps-create-ok-0001")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("""
                                        {
                                          "clienteId": 21,
                                          "tarifa": "AUTO",
                                          "totalEsperado": 63.00,
                                          "observacion": "Apartado de prueba",
                                          "items": [
                                            {"varianteId": 102, "cantidad": 1},
                                            {"varianteId": 101, "cantidad": 2}
                                          ]
                                        }
                                        """),
                        cajeroUser, TAB_CAJERO, "http://localhost"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.numeroComprobante").value("PS-000001"))
                .andExpect(jsonPath("$.estado").value("ACTIVO"))
                .andExpect(jsonPath("$.total").value(63.00))
                .andExpect(jsonPath("$.totalAbonado").value(0.00))
                .andExpect(jsonPath("$.saldoPendiente").value(63.00))
                .andExpect(jsonPath("$.completamentePagado").value(false))
                .andExpect(jsonPath("$.listoParaEntrega").value(false))
                .andExpect(jsonPath("$.fechaVencimiento").doesNotExist())
                .andExpect(jsonPath("$.detalles[0].tarifaAplicada").value("MAYORISTA"))
                .andExpect(jsonPath("$.detalles[0].precioUnitario").value(21.00))
                .andExpect(jsonPath("$.detalles[1].tarifaAplicada").value("MAYORISTA"));

        // Verificar que stock_fisico NO se desconto y stock_reservado SI se incremento
        assertThat(varTalla39.getStockFisico()).isEqualTo(10);
        assertThat(varTalla39.getStockReservado()).isEqualTo(4); // 2 + 2
        assertThat(varTalla40.getStockFisico()).isEqualTo(8);
        assertThat(varTalla40.getStockReservado()).isEqualTo(1); // 0 + 1

        // Verificar orden de bloqueos ascendente 101 -> 102
        InOrder order = inOrder(varianteRepository);
        order.verify(varianteRepository).findByIdForUpdate(101L);
        order.verify(varianteRepository).findByIdForUpdate(102L);
    }

    @Test
    void crearPlanSepareRechazaStockInsuficienteYTotalDesactualizado() throws Exception {
        // varTalla39 tiene fisico=10, reservado=2 => disponible=8. Pedir 9 => 409 Conflict
        mockMvc.perform(withPostSecurity(
                        post("/api/planes-separe")
                                .header("Idempotency-Key", "ps-stock-fail-0001")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"clienteId\":21,\"items\":[{\"varianteId\":101,\"cantidad\":9}]}"),
                        cajeroUser, TAB_CAJERO, "http://localhost"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("Stock disponible insuficiente")));

        // totalEsperado desactualizado (2 unidades => $50.00, pero envia $42.00) => 409 Conflict
        mockMvc.perform(withPostSecurity(
                        post("/api/planes-separe")
                                .header("Idempotency-Key", "ps-price-fail-0001")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("{\"clienteId\":21,\"totalEsperado\":42.00,\"items\":[{\"varianteId\":101,\"cantidad\":2}]}"),
                        cajeroUser, TAB_CAJERO, "http://localhost"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("se actualizaron")));

        verify(planSepareRepository, never()).saveAndFlush(any());
    }

    @Test
    void registrarAbonosEfectivoYTransferenciaTransicionaAPagadoSinDescontarStockYConIdempotencia() throws Exception {
        PlanSepare plan = new PlanSepare(
                "PS-000010", clienteRegistrado, cajeroUser,
                new BigDecimal("50.00"), null, "ps-orig-key-0001", "hash-orig"
        );
        plan.setId(10L);
        DetallePlanSepare det = new DetallePlanSepare(
                plan, varTalla39, 2, TarifaAplicada.MINORISTA,
                new BigDecimal("25.00"), new BigDecimal("50.00")
        );
        det.setId(201L);

        when(planSepareRepository.findByIdForUpdate(10L)).thenReturn(Optional.of(plan));
        when(planSepareRepository.saveAndFlush(any(PlanSepare.class))).thenAnswer(inv -> inv.getArgument(0));
        when(detallePlanSepareRepository.findByPlanSepareIdOrderByIdAsc(10L)).thenReturn(List.of(det));
        when(abonoPlanSepareRepository.nextComprobanteSequence()).thenReturn(1L, 2L);
        AtomicLong abonoIdSeq = new AtomicLong(300);
        when(abonoPlanSepareRepository.saveAndFlush(any(AbonoPlanSepare.class))).thenAnswer(inv -> {
            AbonoPlanSepare a = inv.getArgument(0);
            a.setId(abonoIdSeq.incrementAndGet());
            return a;
        });
        AtomicLong movIdSeq = new AtomicLong(900);
        when(movimientoCajaRepository.saveAndFlush(any(MovimientoCaja.class))).thenAnswer(inv -> {
            MovimientoCaja m = inv.getArgument(0);
            m.setId(movIdSeq.incrementAndGet());
            return m;
        });
        when(abonoPlanSepareRepository.findByPlanSepareIdOrderByFechaAscIdAsc(10L)).thenReturn(List.of());

        // 1. Abono en EFECTIVO de $20.00 con recibido $25.00 (vuelto $5.00) -> saldo $30.00, sigue ACTIVO
        mockMvc.perform(withPostSecurity(
                        post("/api/planes-separe/10/abonos")
                                .header("Idempotency-Key", "abn-ef-key-0001")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("""
                                        {
                                          "monto": 20.00,
                                          "medioPago": "EFECTIVO",
                                          "montoRecibido": 25.00
                                        }
                                        """),
                        cajeroUser, TAB_CAJERO, "http://localhost"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.abono.numeroComprobante").value("ABN-000001"))
                .andExpect(jsonPath("$.abono.monto").value(20.00))
                .andExpect(jsonPath("$.abono.vuelto").value(5.00))
                .andExpect(jsonPath("$.abono.medioPago").value("EFECTIVO"))
                .andExpect(jsonPath("$.plan.estado").value("ACTIVO"))
                .andExpect(jsonPath("$.plan.totalAbonado").value(20.00))
                .andExpect(jsonPath("$.plan.saldoPendiente").value(30.00));

        // 2. Abono que supera el saldo restante ($35 > $30) -> 409 Conflict
        mockMvc.perform(withPostSecurity(
                        post("/api/planes-separe/10/abonos")
                                .header("Idempotency-Key", "abn-over-key-0002")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("""
                                        {
                                          "monto": 35.00,
                                          "medioPago": "TRANSFERENCIA",
                                          "referenciaPago": "PICHINCHA-009911"
                                        }
                                        """),
                        cajeroUser, TAB_CAJERO, "http://localhost"))
                .andExpect(status().isConflict());

        // 3. Abono final por TRANSFERENCIA de $30.00 -> saldo $0.00, estado PAGADO, stock intacto
        mockMvc.perform(withPostSecurity(
                        post("/api/planes-separe/10/abonos")
                                .header("Idempotency-Key", "abn-trf-key-0003")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("""
                                        {
                                          "monto": 30.00,
                                          "medioPago": "TRANSFERENCIA",
                                          "referenciaPago": "PICHINCHA-009922"
                                        }
                                        """),
                        cajeroUser, TAB_CAJERO, "http://localhost"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.abono.numeroComprobante").value("ABN-000002"))
                .andExpect(jsonPath("$.abono.medioPago").value("TRANSFERENCIA"))
                .andExpect(jsonPath("$.abono.referenciaPago").value("PICHINCHA-009922"))
                .andExpect(jsonPath("$.plan.estado").value("PAGADO"))
                .andExpect(jsonPath("$.plan.saldoPendiente").value(0.00))
                .andExpect(jsonPath("$.plan.completamentePagado").value(true))
                .andExpect(jsonPath("$.plan.listoParaEntrega").value(true));

        // Verificar movimientos de caja exactos: uno EFECTIVO ($20) y uno TRANSFERENCIA ($30)
        ArgumentCaptor<MovimientoCaja> movCaptor = ArgumentCaptor.forClass(MovimientoCaja.class);
        verify(movimientoCajaRepository, times(2)).saveAndFlush(movCaptor.capture());
        List<MovimientoCaja> movs = movCaptor.getAllValues();
        assertThat(movs.get(0).getOrigen()).isEqualTo(OrigenMovimientoCaja.ABONO_PLAN_SEPARE);
        assertThat(movs.get(0).getTipoMovimiento()).isEqualTo(TipoMovimientoCaja.INGRESO);
        assertThat(movs.get(0).getMedioPago()).isEqualTo(MedioPago.EFECTIVO);
        assertThat(movs.get(0).getMonto()).isEqualByComparingTo("20.00");
        assertThat(movs.get(1).getMedioPago()).isEqualTo(MedioPago.TRANSFERENCIA);
        assertThat(movs.get(1).getMonto()).isEqualByComparingTo("30.00");

        // Stock fisico y reservado NO deben haberse tocado al pasar a PAGADO
        assertThat(varTalla39.getStockFisico()).isEqualTo(10);
        assertThat(varTalla39.getStockReservado()).isEqualTo(2);

        // Verificar orden de bloqueos Nivel 1 (SESION_CAJA) -> Nivel 2 (PLAN_SEPARE)
        InOrder lockOrder = inOrder(sesionCajaRepository, planSepareRepository);
        lockOrder.verify(sesionCajaRepository).findOpenByUsuarioIdForUpdate(3L);
        lockOrder.verify(planSepareRepository).findByIdForUpdate(10L);
    }

    @Test
    void entregarPlanSepareBloqueaConSaldoPendienteDescuentaStockCuandoPagadoEImpideDobleEntrega() throws Exception {
        PlanSepare plan = new PlanSepare(
                "PS-000020", clienteRegistrado, cajeroUser,
                new BigDecimal("50.00"), null, "ps-deliv-key-0001", "hash-deliv"
        );
        plan.setId(20L);
        DetallePlanSepare det = new DetallePlanSepare(
                plan, varTalla39, 2, TarifaAplicada.MINORISTA,
                new BigDecimal("25.00"), new BigDecimal("50.00")
        );
        det.setId(401L);

        when(planSepareRepository.findByIdForUpdate(20L)).thenReturn(Optional.of(plan));
        when(detallePlanSepareRepository.findByPlanSepareIdOrderByIdAsc(20L)).thenReturn(List.of(det));
        when(abonoPlanSepareRepository.findByPlanSepareIdOrderByFechaAscIdAsc(20L)).thenReturn(List.of());
        when(planSepareRepository.saveAndFlush(any(PlanSepare.class))).thenAnswer(inv -> inv.getArgument(0));

        // 1. Mientras este ACTIVO (saldo $50.00) -> 409 Conflict (no venta a credito)
        mockMvc.perform(withPostSecurity(
                        post("/api/planes-separe/20/entregar"),
                        cajeroUser, TAB_CAJERO, "http://localhost"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("saldo pendiente")));

        // 2. Marcar como PAGADO (saldo $0.00) -> 200 OK ENTREGADO, descuenta fisico y reservado, SIN crear MovimientoCaja
        plan.setSaldoPendiente(new BigDecimal("0.00"));
        plan.setEstado(EstadoPlanSepare.PAGADO);

        mockMvc.perform(withPostSecurity(
                        post("/api/planes-separe/20/entregar"),
                        adminUser, TAB_ADMIN, "http://localhost"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.estado").value("ENTREGADO"))
                .andExpect(jsonPath("$.usuarioEntregaId").value(1))
                .andExpect(jsonPath("$.usuarioEntregaUsername").value("admin"))
                .andExpect(jsonPath("$.fechaEntrega").isNotEmpty())
                .andExpect(jsonPath("$.listoParaEntrega").value(false));

        assertThat(varTalla39.getStockFisico()).isEqualTo(8);   // 10 - 2
        assertThat(varTalla39.getStockReservado()).isEqualTo(0); // 2 - 2
        verify(movimientoCajaRepository, never()).saveAndFlush(any());
        verify(movimientoCajaRepository, never()).save(any());

        // 3. Segundo intento de entrega -> 409 Conflict (impide doble descuento)
        mockMvc.perform(withPostSecurity(
                        post("/api/planes-separe/20/entregar"),
                        cajeroUser, TAB_CAJERO, "http://localhost"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("ya fue entregada")));

        assertThat(varTalla39.getStockFisico()).isEqualTo(8);
        assertThat(varTalla39.getStockReservado()).isEqualTo(0);
    }

    @Test
    void reintentoIdempotenteDeAbonoDevuelve200ConHeaderReplayYRechazaConflictoDePayload() throws Exception {
        PlanSepare plan = new PlanSepare(
                "PS-000030", clienteRegistrado, cajeroUser,
                new BigDecimal("50.00"), null, "ps-key-30", "hash-30"
        );
        plan.setId(30L);
        plan.setSaldoPendiente(new BigDecimal("25.00"));

        String expectedHash = PlanSepareService.computeAbonoHashSha256(
                30L, new BigDecimal("25.00"), MedioPago.TARJETA, null, "AUTH-8844"
        );
        AbonoPlanSepare existing = new AbonoPlanSepare(
                "ABN-000030", plan, sesionAbierta, cajeroUser,
                new BigDecimal("25.00"), MedioPago.TARJETA, null, null, "AUTH-8844",
                "abn-replay-key-30", expectedHash
        );
        existing.setId(77L);
        existing.setFecha(OffsetDateTime.now());

        when(abonoPlanSepareRepository.findWithRelacionesByUsuarioIdAndIdempotencyKey(3L, "abn-replay-key-30"))
                .thenReturn(Optional.of(existing));
        when(detallePlanSepareRepository.findByPlanSepareIdOrderByIdAsc(30L)).thenReturn(List.of());
        when(abonoPlanSepareRepository.findByPlanSepareIdOrderByFechaAscIdAsc(30L)).thenReturn(List.of(existing));

        // 1. Misma clave + mismo payload -> 200 OK con X-Idempotent-Replay: true sin abrir ni bloquear caja
        mockMvc.perform(withPostSecurity(
                        post("/api/planes-separe/30/abonos")
                                .header("Idempotency-Key", "abn-replay-key-30")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("""
                                        {
                                          "monto": 25.00,
                                          "medioPago": "TARJETA",
                                          "referenciaPago": "AUTH-8844"
                                        }
                                        """),
                        cajeroUser, TAB_CAJERO, "http://localhost"))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Idempotent-Replay", "true"))
                .andExpect(jsonPath("$.abono.numeroComprobante").value("ABN-000030"));

        verify(abonoPlanSepareRepository, never()).saveAndFlush(any());

        // 2. Misma clave + monto diferente -> 409 Conflict
        mockMvc.perform(withPostSecurity(
                        post("/api/planes-separe/30/abonos")
                                .header("Idempotency-Key", "abn-replay-key-30")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("""
                                        {
                                          "monto": 10.00,
                                          "medioPago": "TARJETA",
                                          "referenciaPago": "AUTH-8844"
                                        }
                                        """),
                        cajeroUser, TAB_CAJERO, "http://localhost"))
                .andExpect(status().isConflict());
    }

    private Usuario buildUser(Long id, String username, String nombre, RolUsuario rol, boolean activo) {
        Usuario u = new Usuario(username, passwordEncoder.encode("TestPass123!"), nombre, rol, activo);
        u.setId(id);
        return u;
    }

    private MockHttpServletRequestBuilder withSession(
            MockHttpServletRequestBuilder req,
            Usuario user,
            String tabId
    ) {
        String token = jwtService.generateToken(user);
        return req
                .header("X-Tab-Id", tabId)
                .cookie(new Cookie("COMERCIALPOS_AUTH_" + tabId, token));
    }

    private MockHttpServletRequestBuilder withSessionNoCsrf(
            MockHttpServletRequestBuilder req,
            Usuario user,
            String tabId
    ) {
        return withSession(req, user, tabId);
    }

    private MockHttpServletRequestBuilder withPostSecurity(
            MockHttpServletRequestBuilder req,
            Usuario user,
            String tabId,
            String origin
    ) {
        String token = jwtService.generateToken(user);
        return req
                .header(HttpHeaders.ORIGIN, origin)
                .header("X-Tab-Id", tabId)
                .header("X-XSRF-TOKEN", CSRF_TOKEN)
                .cookie(
                        new Cookie("COMERCIALPOS_AUTH_" + tabId, token),
                        new Cookie("XSRF-TOKEN", CSRF_TOKEN)
                );
    }
}

