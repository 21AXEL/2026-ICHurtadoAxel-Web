package com.comercialpos.controller;

import com.comercialpos.domain.entity.Categoria;
import com.comercialpos.domain.entity.Cliente;
import com.comercialpos.domain.entity.DetalleVenta;
import com.comercialpos.domain.entity.EstadoSesionCaja;
import com.comercialpos.domain.entity.MedioPago;
import com.comercialpos.domain.entity.MovimientoCaja;
import com.comercialpos.domain.entity.OrigenMovimientoCaja;
import com.comercialpos.domain.entity.Producto;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.SesionCaja;
import com.comercialpos.domain.entity.TarifaAplicada;
import com.comercialpos.domain.entity.TipoMovimientoCaja;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.domain.entity.VarianteProducto;
import com.comercialpos.domain.entity.Venta;
import com.comercialpos.exception.GlobalExceptionHandler;
import com.comercialpos.repository.ClienteRepository;
import com.comercialpos.repository.DetalleVentaRepository;
import com.comercialpos.repository.MovimientoCajaRepository;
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
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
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

@WebMvcTest(controllers = {VentaController.class})
@Import({
        SecurityConfig.class,
        AuthCookieService.class,
        CsrfCookieFilter.class,
        OriginValidationFilter.class,
        JwtService.class,
        JwtAuthenticationFilter.class,
        VentaTransactionExecutor.class,
        VentaService.class,
        GlobalExceptionHandler.class,
        VentaManagementTest.JwtPropsConfig.class
})
@TestPropertySource(properties = {
        "app.security.jwt.secret=Test_JWT_Secret_Key_32_Bytes_Minimum_Length_12345!",
        "app.security.jwt.expiration-seconds=3600",
        "app.security.jwt.cookie-name=COMERCIALPOS_AUTH",
        "app.security.jwt.cookie-secure=false",
        "app.security.jwt.cookie-same-site=Lax"
})
class VentaManagementTest {

    private static final String CSRF_TOKEN = "test-csrf-venta-123456";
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
    private VarianteProductoRepository varianteRepository;

    @MockitoBean
    private ClienteRepository clienteRepository;

    @MockitoBean
    private VentaRepository ventaRepository;

    @MockitoBean
    private DetalleVentaRepository detalleVentaRepository;

    @MockitoBean
    private MovimientoCajaRepository movimientoCajaRepository;

    private Usuario admin;
    private Usuario encargado;
    private Usuario cajero1;
    private Usuario cajero2;
    private Cookie adminCookie;
    private Cookie encargadoCookie;
    private Cookie cajero1Cookie;
    private Cookie cajero2Cookie;

    private SesionCaja sesionCajero1;
    private SesionCaja sesionCajero2;
    private Cliente consumidorFinal;
    private Producto prodZapato;
    private VarianteProducto varianteZapato;
    private VarianteProducto varianteMedia;

    @BeforeEach
    void setUp() {
        admin = new Usuario("admin", passwordEncoder.encode("ClaveAdmin123!"), "Gerente Principal", RolUsuario.ADMINISTRADOR, true);
        admin.setId(1L);
        encargado = new Usuario("inv1", passwordEncoder.encode("ClaveInv123!"), "Encargado Inventario", RolUsuario.ENCARGADO_INVENTARIO, true);
        encargado.setId(2L);
        cajero1 = new Usuario("esme", passwordEncoder.encode("ClaveEsme123!"), "Esmeralda Cajera", RolUsuario.CAJERO, true);
        cajero1.setId(3L);
        cajero2 = new Usuario("cajero2", passwordEncoder.encode("ClaveCajero2!"), "Carlos Cajero", RolUsuario.CAJERO, true);
        cajero2.setId(4L);

        adminCookie = new Cookie("COMERCIALPOS_AUTH_" + TAB_ADMIN, jwtService.generateToken(admin));
        encargadoCookie = new Cookie("COMERCIALPOS_AUTH_" + TAB_INV, jwtService.generateToken(encargado));
        cajero1Cookie = new Cookie("COMERCIALPOS_AUTH_" + TAB_CAJERO_1, jwtService.generateToken(cajero1));
        cajero2Cookie = new Cookie("COMERCIALPOS_AUTH_" + TAB_CAJERO_2, jwtService.generateToken(cajero2));

        when(usuarioRepository.findByUsername("admin")).thenReturn(Optional.of(admin));
        when(usuarioRepository.findByUsername("inv1")).thenReturn(Optional.of(encargado));
        when(usuarioRepository.findByUsername("esme")).thenReturn(Optional.of(cajero1));
        when(usuarioRepository.findByUsername("cajero2")).thenReturn(Optional.of(cajero2));

        when(usuarioRepository.findById(1L)).thenReturn(Optional.of(admin));
        when(usuarioRepository.findById(2L)).thenReturn(Optional.of(encargado));
        when(usuarioRepository.findById(3L)).thenReturn(Optional.of(cajero1));
        when(usuarioRepository.findById(4L)).thenReturn(Optional.of(cajero2));

        sesionCajero1 = new SesionCaja(cajero1, new BigDecimal("50.00"));
        sesionCajero1.setId(1L);
        sesionCajero1.setEstado(EstadoSesionCaja.ABIERTA);

        sesionCajero2 = new SesionCaja(cajero2, new BigDecimal("40.00"));
        sesionCajero2.setId(2L);
        sesionCajero2.setEstado(EstadoSesionCaja.ABIERTA);

        consumidorFinal = new Cliente(
                Cliente.CONSUMIDOR_FINAL_IDENTIFICACION,
                Cliente.CONSUMIDOR_FINAL_NOMBRE,
                null,
                true
        );
        consumidorFinal.setId(10L);

        Categoria calzado = new Categoria("Calzado", true);
        calzado.setId(1L);
        prodZapato = new Producto(calzado, "Zapatos deportivos negros", "Uso diario", true);
        prodZapato.setId(10L);
        varianteZapato = new VarianteProducto(
                prodZapato, "ZAP-NEG-39", "Negro / Talla 39",
                new BigDecimal("25.00"), new BigDecimal("21.00"), true
        );
        varianteZapato.setId(100L);
        varianteZapato.setStockFisico(20);
        varianteZapato.setStockReservado(3); // disponible = 17

        Producto prodMedias = new Producto(calzado, "Medias deportivas", null, true);
        prodMedias.setId(11L);
        varianteMedia = new VarianteProducto(
                prodMedias, "MED-BLA-UNI", "Estándar",
                new BigDecimal("4.75"), new BigDecimal("3.50"), true
        );
        varianteMedia.setId(200L);
        varianteMedia.setStockFisico(15);
        varianteMedia.setStockReservado(0);
    }

    private MockHttpServletRequestBuilder withCsrf(MockHttpServletRequestBuilder builder) {
        return builder
                .cookie(new Cookie("XSRF-TOKEN", CSRF_TOKEN))
                .header("X-XSRF-TOKEN", CSRF_TOKEN)
                .header(HttpHeaders.HOST, "127.0.0.1:3000")
                .header(HttpHeaders.ORIGIN, "http://127.0.0.1:3000");
    }

    private void stubSuccessfulPersistence() {
        AtomicLong ventaIdSeq = new AtomicLong(500L);
        AtomicLong comprobanteSeq = new AtomicLong(1L);
        AtomicLong detalleIdSeq = new AtomicLong(900L);
        AtomicLong movIdSeq = new AtomicLong(700L);

        Map<String, Venta> persistedByUserAndKey = new ConcurrentHashMap<>();
        Map<Long, List<DetalleVenta>> detallesByVenta = new ConcurrentHashMap<>();
        Map<Long, MovimientoCaja> movByVenta = new ConcurrentHashMap<>();

        when(sesionCajaRepository.findOpenByUsuarioIdForUpdate(3L)).thenReturn(Optional.of(sesionCajero1));
        when(sesionCajaRepository.findOpenByUsuarioIdForUpdate(4L)).thenReturn(Optional.of(sesionCajero2));
        when(varianteRepository.findByIdForUpdate(100L)).thenReturn(Optional.of(varianteZapato));
        when(varianteRepository.findByIdForUpdate(200L)).thenReturn(Optional.of(varianteMedia));
        when(clienteRepository.findFirstByEsConsumidorFinalTrueOrderByIdAsc()).thenReturn(Optional.of(consumidorFinal));
        when(varianteRepository.save(any(VarianteProducto.class))).thenAnswer(inv -> inv.getArgument(0));
        when(ventaRepository.nextComprobanteSequence()).thenAnswer(inv -> comprobanteSeq.getAndIncrement());
        when(ventaRepository.findWithRelacionesByUsuarioIdAndIdempotencyKey(anyLong(), anyString()))
                .thenAnswer(inv -> Optional.ofNullable(
                        persistedByUserAndKey.get(inv.getArgument(0) + ":" + inv.getArgument(1))
                ));
        when(ventaRepository.saveAndFlush(any(Venta.class))).thenAnswer(inv -> {
            Venta v = inv.getArgument(0);
            v.setId(ventaIdSeq.getAndIncrement());
            if (v.getFecha() == null) v.setFecha(OffsetDateTime.now());
            if (v.getIdempotencyKey() != null) {
                persistedByUserAndKey.put(v.getUsuario().getId() + ":" + v.getIdempotencyKey(), v);
            }
            return v;
        });
        when(detalleVentaRepository.saveAll(anyList())).thenAnswer(inv -> {
            List<DetalleVenta> list = inv.getArgument(0);
            for (DetalleVenta d : list) {
                d.setId(detalleIdSeq.getAndIncrement());
            }
            if (!list.isEmpty()) {
                detallesByVenta.put(list.get(0).getVenta().getId(), list);
            }
            return list;
        });
        when(detalleVentaRepository.findByVentaIdOrderByIdAsc(anyLong()))
                .thenAnswer(inv -> detallesByVenta.getOrDefault(inv.getArgument(0), List.of()));
        when(movimientoCajaRepository.save(any(MovimientoCaja.class))).thenAnswer(inv -> {
            MovimientoCaja m = inv.getArgument(0);
            m.setId(movIdSeq.getAndIncrement());
            if (m.getVenta() != null) {
                movByVenta.put(m.getVenta().getId(), m);
            }
            return m;
        });
        when(movimientoCajaRepository.findByVentaId(anyLong()))
                .thenAnswer(inv -> Optional.ofNullable(movByVenta.get(inv.getArgument(0))));
    }

    @Test
    void ventaValidaEnEfectivoUnaYVariasVariantesCalculaTotalVueltoDescuentaStockYRegistraUnSoloIngresoReal() throws Exception {
        stubSuccessfulPersistence();

        // 1. Ejemplo del negocio: 2 zapatos x $25 = $50, cliente entrega $100, vuelto = $50, ingreso real en caja = $50
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-esme-test-0001")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [
                                    { "varianteId": 100, "cantidad": 2 }
                                  ],
                                  "montoRecibido": 100.00
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(header().doesNotExist(VentaController.IDEMPOTENT_REPLAY_HEADER))
                .andExpect(jsonPath("$.numeroComprobante").value("VTA-000001"))
                .andExpect(jsonPath("$.sesionCajaId").value(1))
                .andExpect(jsonPath("$.usuarioId").value(3))
                .andExpect(jsonPath("$.usuarioUsername").value("esme"))
                .andExpect(jsonPath("$.clienteNombre").value("Consumidor Final"))
                .andExpect(jsonPath("$.total").value(50.00))
                .andExpect(jsonPath("$.medioPago").value("EFECTIVO"))
                .andExpect(jsonPath("$.montoRecibido").value(100.00))
                .andExpect(jsonPath("$.vuelto").value(50.00))
                .andExpect(jsonPath("$.movimientoCajaId").value(700))
                .andExpect(jsonPath("$.detalles.length()").value(1))
                .andExpect(jsonPath("$.detalles[0].tarifaAplicada").value("MINORISTA"))
                .andExpect(jsonPath("$.detalles[0].precioUnitario").value(25.00))
                .andExpect(jsonPath("$.detalles[0].subtotal").value(50.00));

        assertThat(varianteZapato.getStockFisico()).isEqualTo(18);
        assertThat(varianteZapato.getStockReservado()).isEqualTo(3);
        assertThat(varianteZapato.getStockDisponible()).isEqualTo(15);

        ArgumentCaptor<Venta> ventaCaptor = ArgumentCaptor.forClass(Venta.class);
        verify(ventaRepository).saveAndFlush(ventaCaptor.capture());
        assertThat(ventaCaptor.getValue().getIdempotencyKey()).isEqualTo("venta-esme-test-0001");
        assertThat(ventaCaptor.getValue().getRequestHash()).hasSize(64).matches("^[0-9a-f]{64}$");

        ArgumentCaptor<MovimientoCaja> movCaptor = ArgumentCaptor.forClass(MovimientoCaja.class);
        verify(movimientoCajaRepository).save(movCaptor.capture());
        MovimientoCaja movGuardado = movCaptor.getValue();
        assertThat(movGuardado.getTipoMovimiento()).isEqualTo(TipoMovimientoCaja.INGRESO);
        assertThat(movGuardado.getOrigen()).isEqualTo(OrigenMovimientoCaja.VENTA);
        assertThat(movGuardado.getMedioPago()).isEqualTo(MedioPago.EFECTIVO);
        assertThat(movGuardado.getMonto()).isEqualByComparingTo("50.00");

        // 2. Venta con varias variantes enviadas en orden inverso [200, 100]: 1 x $25 + 2 x $4.75 = $34.50, recibido $40, vuelto $5.50
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-esme-test-0002")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [
                                    { "varianteId": 200, "cantidad": 2 },
                                    { "varianteId": 100, "cantidad": 1 }
                                  ],
                                  "montoRecibido": 40.00
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.numeroComprobante").value("VTA-000002"))
                .andExpect(jsonPath("$.total").value(34.50))
                .andExpect(jsonPath("$.montoRecibido").value(40.00))
                .andExpect(jsonPath("$.vuelto").value(5.50))
                .andExpect(jsonPath("$.detalles.length()").value(2));

        assertThat(varianteZapato.getStockFisico()).isEqualTo(17);
        assertThat(varianteMedia.getStockFisico()).isEqualTo(13);

        // Verificar orden consistente de bloqueo: 100 antes que 200
        InOrder order = inOrder(varianteRepository);
        order.verify(varianteRepository).findByIdForUpdate(100L);
        order.verify(varianteRepository).findByIdForUpdate(100L);
        order.verify(varianteRepository).findByIdForUpdate(200L);
    }

    @Test
    void ignoraPreciosTotalesUsuarioYSesionManipuladosDesdeClienteYRechazaMayoristaOTransferencia() throws Exception {
        stubSuccessfulPersistence();

        // Cliente intenta manipular precioUnitario=0.01, total=0.01, usuarioId=1, sesionCajaId=999
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-manipulada-0001")
                        .cookie(adminCookie, cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "usuarioId": 1,
                                  "sesionCajaId": 999,
                                  "total": 0.01,
                                  "items": [
                                    { "varianteId": 100, "cantidad": 2, "precioUnitario": 0.01, "subtotal": 0.02 }
                                  ],
                                  "montoRecibido": 50.00
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.usuarioId").value(3))
                .andExpect(jsonPath("$.sesionCajaId").value(1))
                .andExpect(jsonPath("$.total").value(50.00))
                .andExpect(jsonPath("$.vuelto").value(0.00))
                .andExpect(jsonPath("$.detalles[0].precioUnitario").value(25.00))
                .andExpect(jsonPath("$.detalles[0].tarifaAplicada").value("MINORISTA"));

        // Rechaza tarifa MAYORISTA forzada manualmente -> 400
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-mayorista-0001")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [{ "varianteId": 100, "cantidad": 2 }],
                                  "montoRecibido": 50.00,
                                  "tarifa": "MAYORISTA"
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("automáticamente")));

        // Rechaza medios de pago no admitidos -> 400
        for (String medio : List.of("CHEQUE", "MIXTO", "CRIPTO")) {
            mockMvc.perform(withCsrf(post("/api/ventas"))
                            .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                            .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-medio-" + medio)
                            .cookie(cajero1Cookie)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("""
                                    {
                                      "items": [{ "varianteId": 100, "cantidad": 1 }],
                                      "referenciaPago": "REF-INVALIDA-01",
                                      "medioPago": "%s"
                                    }
                                    """.formatted(medio)))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("EFECTIVO, TRANSFERENCIA y TARJETA")));
        }

        verify(ventaRepository, times(1)).saveAndFlush(any(Venta.class));
    }

    @Test
    void ventasPorTransferenciaYTarjetaValidanReferenciaNoCalculanVueltoYRegistranMedioExacto() throws Exception {
        stubSuccessfulPersistence();

        // 1. Venta valida por TRANSFERENCIA: sin montoRecibido ni vuelto, referencia obligatoria (trim aplicado)
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-transf-val-0001")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [
                                    { "varianteId": 100, "cantidad": 2 }
                                  ],
                                  "medioPago": "TRANSFERENCIA",
                                  "referenciaPago": "  TRF-PICHINCHA-004512  "
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.numeroComprobante").value("VTA-000001"))
                .andExpect(jsonPath("$.medioPago").value("TRANSFERENCIA"))
                .andExpect(jsonPath("$.total").value(50.00))
                .andExpect(jsonPath("$.montoRecibido").doesNotExist())
                .andExpect(jsonPath("$.vuelto").doesNotExist())
                .andExpect(jsonPath("$.referenciaPago").value("TRF-PICHINCHA-004512"));

        assertThat(varianteZapato.getStockFisico()).isEqualTo(18);

        // 2. Venta valida por TARJETA: sin montoRecibido ni vuelto, referencia obligatoria
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-tarjeta-val-0002")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [
                                    { "varianteId": 100, "cantidad": 1 }
                                  ],
                                  "medioPago": "TARJETA",
                                  "referenciaPago": "AUTH-884921-LOTE04"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.numeroComprobante").value("VTA-000002"))
                .andExpect(jsonPath("$.medioPago").value("TARJETA"))
                .andExpect(jsonPath("$.total").value(25.00))
                .andExpect(jsonPath("$.montoRecibido").doesNotExist())
                .andExpect(jsonPath("$.vuelto").doesNotExist())
                .andExpect(jsonPath("$.referenciaPago").value("AUTH-884921-LOTE04"));

        assertThat(varianteZapato.getStockFisico()).isEqualTo(17);

        ArgumentCaptor<MovimientoCaja> movCaptor = ArgumentCaptor.forClass(MovimientoCaja.class);
        verify(movimientoCajaRepository, times(2)).save(movCaptor.capture());
        assertThat(movCaptor.getAllValues().get(0).getMedioPago()).isEqualTo(MedioPago.TRANSFERENCIA);
        assertThat(movCaptor.getAllValues().get(0).getMonto()).isEqualByComparingTo("50.00");
        assertThat(movCaptor.getAllValues().get(1).getMedioPago()).isEqualTo(MedioPago.TARJETA);
        assertThat(movCaptor.getAllValues().get(1).getMonto()).isEqualByComparingTo("25.00");

        // 3. Validaciones 400: referencia faltante/corta/larga/control, montoRecibido en no-efectivo, referencia en efectivo
        String ref81 = "R".repeat(81);
        for (String badPayload : List.of(
                "{\"items\":[{\"varianteId\":100,\"cantidad\":1}],\"medioPago\":\"TRANSFERENCIA\"}",
                "{\"items\":[{\"varianteId\":100,\"cantidad\":1}],\"medioPago\":\"TARJETA\",\"referenciaPago\":\"   \"}",
                "{\"items\":[{\"varianteId\":100,\"cantidad\":1}],\"medioPago\":\"TRANSFERENCIA\",\"referenciaPago\":\"AB\"}",
                "{\"items\":[{\"varianteId\":100,\"cantidad\":1}],\"medioPago\":\"TARJETA\",\"referenciaPago\":\"" + ref81 + "\"}",
                "{\"items\":[{\"varianteId\":100,\"cantidad\":1}],\"medioPago\":\"TARJETA\",\"referenciaPago\":\"AUTH\\n1234\"}",
                "{\"items\":[{\"varianteId\":100,\"cantidad\":1}],\"medioPago\":\"TRANSFERENCIA\",\"referenciaPago\":\"TRF-0001\",\"montoRecibido\":25.00}",
                "{\"items\":[{\"varianteId\":100,\"cantidad\":1}],\"medioPago\":\"TARJETA\",\"referenciaPago\":\"AUTH-001\",\"montoRecibido\":25.00}",
                "{\"items\":[{\"varianteId\":100,\"cantidad\":1}],\"medioPago\":\"EFECTIVO\",\"montoRecibido\":25.00,\"referenciaPago\":\"REF-NO-PERMITIDA\"}",
                "{\"items\":[{\"varianteId\":100,\"cantidad\":1}],\"medioPago\":\"EFECTIVO\"}"
        )) {
            mockMvc.perform(withCsrf(post("/api/ventas"))
                            .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                            .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-pago-bad-0001")
                            .cookie(cajero1Cookie)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(badPayload))
                    .andExpect(status().isBadRequest());
        }

        // Ninguna validacion fallida debe crear ventas ni descontar stock
        verify(ventaRepository, times(2)).saveAndFlush(any(Venta.class));
        assertThat(varianteZapato.getStockFisico()).isEqualTo(17);
    }

    @Test
    void idempotenciaMultiMedioYRetrocompatibilidadConHashesHistoricosV1YV2() throws Exception {
        stubSuccessfulPersistence();

        // 1. Replay y conflicto 409 en venta por TRANSFERENCIA (cambio de referencia o de medioPago -> 409)
        String keyTrf = "venta-idem-trf-0001";
        String bodyTrf = """
                {
                  "items": [{ "varianteId": 100, "cantidad": 1 }],
                  "medioPago": "TRANSFERENCIA",
                  "referenciaPago": "TRF-001234"
                }
                """;
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, keyTrf)
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(bodyTrf))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.medioPago").value("TRANSFERENCIA"))
                .andExpect(jsonPath("$.referenciaPago").value("TRF-001234"));

        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, keyTrf)
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(bodyTrf))
                .andExpect(status().isOk())
                .andExpect(header().string(VentaController.IDEMPOTENT_REPLAY_HEADER, "true"))
                .andExpect(jsonPath("$.referenciaPago").value("TRF-001234"));

        // Misma clave con otra referencia -> 409 Conflict
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, keyTrf)
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [{ "varianteId": 100, "cantidad": 1 }],
                                  "medioPago": "TRANSFERENCIA",
                                  "referenciaPago": "TRF-999999"
                                }
                                """))
                .andExpect(status().isConflict());

        // Misma clave cambiando medioPago a TARJETA -> 409 Conflict
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, keyTrf)
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [{ "varianteId": 100, "cantidad": 1 }],
                                  "medioPago": "TARJETA",
                                  "referenciaPago": "TRF-001234"
                                }
                                """))
                .andExpect(status().isConflict());

        // 2. Retrocompatibilidad con venta historica persistida con formato v1 (Consumidor Final, caja ya cerrada)
        TreeMap<Long, Integer> itemsV1 = new TreeMap<>(Map.of(100L, 2));
        String hashLegacyV1 = VentaService.computeLegacyRequestHashSha256V1(
                itemsV1, MedioPago.EFECTIVO, TarifaAplicada.MINORISTA, new BigDecimal("100.00")
        );
        Venta ventaHistoricaV1 = new Venta(
                "VTA-000001", sesionCajero1, cajero1, consumidorFinal,
                new BigDecimal("50.00"), MedioPago.EFECTIVO,
                new BigDecimal("100.00"), new BigDecimal("50.00"), null,
                "legacy-key-v1-0001", hashLegacyV1
        );
        ventaHistoricaV1.setId(801L);
        DetalleVenta detV1 = new DetalleVenta(ventaHistoricaV1, varianteZapato, 2, TarifaAplicada.MINORISTA, new BigDecimal("25.00"), new BigDecimal("50.00"));
        detV1.setId(951L);
        MovimientoCaja movV1 = MovimientoCaja.ingresoPorVenta(sesionCajero1, cajero1, ventaHistoricaV1, MedioPago.EFECTIVO, new BigDecimal("50.00"), "Venta VTA-000001");
        movV1.setId(751L);

        // 3. Retrocompatibilidad con venta historica persistida con formato v2 (con clienteId=21, caja ya cerrada)
        Cliente clienteAna = new Cliente("0801234567", "Ana Lucía Paredes", "0998877665", false);
        clienteAna.setId(21L);
        TreeMap<Long, Integer> itemsV2 = new TreeMap<>(Map.of(100L, 1));
        String hashLegacyV2 = VentaService.computeLegacyRequestHashSha256V2(
                itemsV2, MedioPago.EFECTIVO, TarifaAplicada.MINORISTA, new BigDecimal("50.00"), 21L
        );
        Venta ventaHistoricaV2 = new Venta(
                "VTA-000002", sesionCajero1, cajero1, clienteAna,
                new BigDecimal("25.00"), MedioPago.EFECTIVO,
                new BigDecimal("50.00"), new BigDecimal("25.00"), null,
                "legacy-key-v2-0002", hashLegacyV2
        );
        ventaHistoricaV2.setId(802L);
        DetalleVenta detV2 = new DetalleVenta(ventaHistoricaV2, varianteZapato, 1, TarifaAplicada.MINORISTA, new BigDecimal("25.00"), new BigDecimal("25.00"));
        detV2.setId(952L);
        MovimientoCaja movV2 = MovimientoCaja.ingresoPorVenta(sesionCajero1, cajero1, ventaHistoricaV2, MedioPago.EFECTIVO, new BigDecimal("25.00"), "Venta VTA-000002");
        movV2.setId(752L);

        // Simular caja cerrada para comprobar recuperacion historica aun tras cierre
        when(sesionCajaRepository.findOpenByUsuarioIdForUpdate(3L)).thenReturn(Optional.empty());
        when(ventaRepository.findWithRelacionesByUsuarioIdAndIdempotencyKey(3L, "legacy-key-v1-0001"))
                .thenReturn(Optional.of(ventaHistoricaV1));
        when(detalleVentaRepository.findByVentaIdOrderByIdAsc(801L)).thenReturn(List.of(detV1));
        when(movimientoCajaRepository.findByVentaId(801L)).thenReturn(Optional.of(movV1));

        when(ventaRepository.findWithRelacionesByUsuarioIdAndIdempotencyKey(3L, "legacy-key-v2-0002"))
                .thenReturn(Optional.of(ventaHistoricaV2));
        when(detalleVentaRepository.findByVentaIdOrderByIdAsc(802L)).thenReturn(List.of(detV2));
        when(movimientoCajaRepository.findByVentaId(802L)).thenReturn(Optional.of(movV2));

        // Replay exacto de venta historica v1 -> 200 OK + X-Idempotent-Replay: true
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "legacy-key-v1-0001")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [{ "varianteId": 100, "cantidad": 2 }],
                                  "montoRecibido": 100.00,
                                  "medioPago": "EFECTIVO",
                                  "tarifa": "MINORISTA"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(header().string(VentaController.IDEMPOTENT_REPLAY_HEADER, "true"))
                .andExpect(jsonPath("$.numeroComprobante").value("VTA-000001"))
                .andExpect(jsonPath("$.vuelto").value(50.00));

        // Alterar payload sobre clave historica v1 (agregar clienteId o cambiar medioPago) -> 409 Conflict
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "legacy-key-v1-0001")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [{ "varianteId": 100, "cantidad": 2 }],
                                  "montoRecibido": 100.00,
                                  "medioPago": "EFECTIVO",
                                  "tarifa": "MINORISTA",
                                  "clienteId": 21
                                }
                                """))
                .andExpect(status().isConflict());

        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "legacy-key-v1-0001")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [{ "varianteId": 100, "cantidad": 2 }],
                                  "medioPago": "TRANSFERENCIA",
                                  "referenciaPago": "TRF-001122"
                                }
                                """))
                .andExpect(status().isConflict());

        // Replay exacto de venta historica v2 (clienteId=21) -> 200 OK + X-Idempotent-Replay: true
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "legacy-key-v2-0002")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [{ "varianteId": 100, "cantidad": 1 }],
                                  "montoRecibido": 50.00,
                                  "medioPago": "EFECTIVO",
                                  "tarifa": "MINORISTA",
                                  "clienteId": 21
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(header().string(VentaController.IDEMPOTENT_REPLAY_HEADER, "true"))
                .andExpect(jsonPath("$.numeroComprobante").value("VTA-000002"))
                .andExpect(jsonPath("$.clienteId").value(21));

        // Alterar payload sobre clave historica v2 (quitar clienteId o cambiar monto) -> 409 Conflict
        // 4. Retrocompatibilidad con venta historica persistida con formato v3 (TRANSFERENCIA sin totalEsperado, caja ya cerrada)
        TreeMap<Long, Integer> itemsV3 = new TreeMap<>(Map.of(100L, 1));
        String hashLegacyV3 = VentaService.computeLegacyRequestHashSha256V3(
                itemsV3, MedioPago.TRANSFERENCIA, TarifaAplicada.MINORISTA, null, "001234567", null
        );
        Venta ventaHistoricaV3 = new Venta(
                "VTA-000004", sesionCajero1, cajero1, consumidorFinal,
                new BigDecimal("25.00"), MedioPago.TRANSFERENCIA,
                null, null, "001234567",
                "legacy-key-v3-0004", hashLegacyV3
        );
        ventaHistoricaV3.setId(804L);
        DetalleVenta detV3 = new DetalleVenta(ventaHistoricaV3, varianteZapato, 1, TarifaAplicada.MINORISTA, new BigDecimal("25.00"), new BigDecimal("25.00"));
        detV3.setId(954L);
        MovimientoCaja movV3 = MovimientoCaja.ingresoPorVenta(sesionCajero1, cajero1, ventaHistoricaV3, MedioPago.TRANSFERENCIA, new BigDecimal("25.00"), "Venta VTA-000004");
        movV3.setId(754L);

        when(ventaRepository.findWithRelacionesByUsuarioIdAndIdempotencyKey(3L, "legacy-key-v3-0004"))
                .thenReturn(Optional.of(ventaHistoricaV3));
        when(detalleVentaRepository.findByVentaIdOrderByIdAsc(804L)).thenReturn(List.of(detV3));
        when(movimientoCajaRepository.findByVentaId(804L)).thenReturn(Optional.of(movV3));

        // Replay exacto de venta historica v3 (TRANSFERENCIA) -> 200 OK + X-Idempotent-Replay: true
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "legacy-key-v3-0004")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [{ "varianteId": 100, "cantidad": 1 }],
                                  "medioPago": "TRANSFERENCIA",
                                  "tarifa": "MINORISTA",
                                  "referenciaPago": "001234567"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(header().string(VentaController.IDEMPOTENT_REPLAY_HEADER, "true"))
                .andExpect(jsonPath("$.numeroComprobante").value("VTA-000004"))
                .andExpect(jsonPath("$.referenciaPago").value("001234567"));

        // Alterar payload sobre clave historica v3 (cambiar referenciaPago) -> 409 Conflict
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "legacy-key-v3-0004")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [{ "varianteId": 100, "cantidad": 1 }],
                                  "medioPago": "TRANSFERENCIA",
                                  "tarifa": "MINORISTA",
                                  "referenciaPago": "009999999"
                                }
                                """))
                .andExpect(status().isConflict());
    }

    @Test
    void evaluacionMayoristaAutomaticaPorProductoAgrupandoVariantesYCarritosMixtos() throws Exception {
        stubSuccessfulPersistence();

        // Segunda variante del MISMO producto prodZapato (talla 40, minorista $26, mayorista $22)
        VarianteProducto varianteZapato40 = new VarianteProducto(
                prodZapato, "ZAP-NEG-40", "Negro / Talla 40",
                new BigDecimal("26.00"), new BigDecimal("22.00"), true
        );
        varianteZapato40.setId(101L);
        varianteZapato40.setStockFisico(15);
        varianteZapato40.setStockReservado(0);
        when(varianteRepository.findByIdForUpdate(101L)).thenReturn(Optional.of(varianteZapato40));
        when(varianteRepository.findWithProductoById(100L)).thenReturn(Optional.of(varianteZapato));
        when(varianteRepository.findWithProductoById(101L)).thenReturn(Optional.of(varianteZapato40));
        when(varianteRepository.findWithProductoById(200L)).thenReturn(Optional.of(varianteMedia));

        // 1. Producto SIN minimo (null) con 5 unidades -> siempre MINORISTA (5 x $25 = $125)
        prodZapato.setCantidadMinimaMayorista(null);
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "vta-may-sinmin-01")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"varianteId\":100,\"cantidad\":5}],\"montoRecibido\":130.00}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.total").value(125.00))
                .andExpect(jsonPath("$.vuelto").value(5.00))
                .andExpect(jsonPath("$.detalles[0].tarifaAplicada").value("MINORISTA"))
                .andExpect(jsonPath("$.detalles[0].precioUnitario").value(25.00));

        // 2. Configurar minimo mayorista = 3 en prodZapato y minimo = 6 en prodMedias
        prodZapato.setCantidadMinimaMayorista(3);
        varianteMedia.getProducto().setCantidadMinimaMayorista(6);

        // 2a. Cantidad inferior al minimo (2 zapatos) -> MINORISTA (2 x $25 = $50)
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "vta-may-menor-02")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"varianteId\":100,\"cantidad\":2}],\"montoRecibido\":50.00}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.total").value(50.00))
                .andExpect(jsonPath("$.detalles[0].tarifaAplicada").value("MINORISTA"));

        // 2b. Carrito mixto agrupando 2 tallas distintas del mismo producto (1x T39 + 2x T40 = 3 zapatos >= 3 -> MAYORISTA)
        //     + 2 medias (2 < 6 -> MINORISTA) enviando incluso tarifa="MINORISTA" (no elude regla automatica)
        //     Total = 1*$21.00 + 2*$22.00 + 2*$4.75 = $21.00 + $44.00 + $9.50 = $74.50; recibido $80.00 -> vuelto $5.50
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "vta-may-mixto-03")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [
                                    { "varianteId": 100, "cantidad": 1 },
                                    { "varianteId": 101, "cantidad": 2 },
                                    { "varianteId": 200, "cantidad": 2 }
                                  ],
                                  "montoRecibido": 80.00,
                                  "medioPago": "EFECTIVO",
                                  "tarifa": "MINORISTA",
                                  "totalEsperado": 74.50
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.total").value(74.50))
                .andExpect(jsonPath("$.vuelto").value(5.50))
                .andExpect(jsonPath("$.detalles[0].sku").value("ZAP-NEG-39"))
                .andExpect(jsonPath("$.detalles[0].tarifaAplicada").value("MAYORISTA"))
                .andExpect(jsonPath("$.detalles[0].precioUnitario").value(21.00))
                .andExpect(jsonPath("$.detalles[1].sku").value("ZAP-NEG-40"))
                .andExpect(jsonPath("$.detalles[1].tarifaAplicada").value("MAYORISTA"))
                .andExpect(jsonPath("$.detalles[1].precioUnitario").value(22.00))
                .andExpect(jsonPath("$.detalles[2].sku").value("MED-BLA-UNI"))
                .andExpect(jsonPath("$.detalles[2].tarifaAplicada").value("MINORISTA"))
                .andExpect(jsonPath("$.detalles[2].precioUnitario").value(4.75));

        // 2c. Cantidad superior al minimo (4 zapatos) por TRANSFERENCIA con totalEsperado exacto ($84.00) -> 201
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "vta-may-transf-04")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [{ "varianteId": 100, "cantidad": 4 }],
                                  "medioPago": "TRANSFERENCIA",
                                  "tarifa": "AUTO",
                                  "referenciaPago": "001234567",
                                  "totalEsperado": 84.00
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.total").value(84.00))
                .andExpect(jsonPath("$.medioPago").value("TRANSFERENCIA"))
                .andExpect(jsonPath("$.montoRecibido").doesNotExist())
                .andExpect(jsonPath("$.vuelto").doesNotExist())
                .andExpect(jsonPath("$.detalles[0].tarifaAplicada").value("MAYORISTA"));
    }

    @Test
    void cotizacionNoEscribeEnBdYRechaza409SiCambiaPrecioOReglaAntesDeConfirmar() throws Exception {
        VarianteProducto varianteZapato40 = new VarianteProducto(
                prodZapato, "ZAP-NEG-40", "Negro / Talla 40",
                new BigDecimal("26.00"), new BigDecimal("22.00"), true
        );
        varianteZapato40.setId(101L);
        varianteZapato40.setStockFisico(10);

        prodZapato.setCantidadMinimaMayorista(3);
        varianteMedia.getProducto().setCantidadMinimaMayorista(6);

        when(varianteRepository.findWithProductoById(100L)).thenReturn(Optional.of(varianteZapato));
        when(varianteRepository.findWithProductoById(101L)).thenReturn(Optional.of(varianteZapato40));
        when(varianteRepository.findWithProductoById(200L)).thenReturn(Optional.of(varianteMedia));
        when(varianteRepository.findByIdForUpdate(100L)).thenReturn(Optional.of(varianteZapato));
        when(varianteRepository.findByIdForUpdate(101L)).thenReturn(Optional.of(varianteZapato40));
        when(sesionCajaRepository.findOpenByUsuarioIdForUpdate(3L)).thenReturn(Optional.of(sesionCajero1));
        when(ventaRepository.findWithRelacionesByUsuarioIdAndIdempotencyKey(anyLong(), anyString()))
                .thenReturn(Optional.empty());

        // 1. Cotizacion protegida: 1x T39 ($21) + 2x T40 ($44) + 1x Medias ($4.75) = $69.75 vs minorista $81.75 (ahorro $12.00)
        mockMvc.perform(withCsrf(post("/api/ventas/cotizar"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [
                                    { "varianteId": 100, "cantidad": 1 },
                                    { "varianteId": 101, "cantidad": 2 },
                                    { "varianteId": 200, "cantidad": 1 }
                                  ]
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(69.75))
                .andExpect(jsonPath("$.totalMinorista").value(81.75))
                .andExpect(jsonPath("$.ahorroMayoristaTotal").value(12.00))
                .andExpect(jsonPath("$.contieneTarifaMayorista").value(true))
                .andExpect(jsonPath("$.lineas.length()").value(3))
                .andExpect(jsonPath("$.lineas[0].tarifaAplicada").value("MAYORISTA"))
                .andExpect(jsonPath("$.lineas[0].cantidadTotalProducto").value(3))
                .andExpect(jsonPath("$.lineas[2].tarifaAplicada").value("MINORISTA"))
                .andExpect(jsonPath("$.lineas[2].ahorroMayorista").value(0.00));

        // Sin sesion -> 401; ENCARGADO_INVENTARIO -> 403
        mockMvc.perform(withCsrf(post("/api/ventas/cotizar"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"varianteId\":100,\"cantidad\":1}]}"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(withCsrf(post("/api/ventas/cotizar"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(encargadoCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"varianteId\":100,\"cantidad\":1}]}"))
                .andExpect(status().isForbidden());

        // 2. El Gerente cambia la regla mayorista a 6 (ahora 3 zapatos valen $75.00 en lugar de $63.00 cotizados)
        //    Intentar confirmar por TARJETA o TRANSFERENCIA con totalEsperado=63.00 -> 409 Conflict sin escribir nada!
        prodZapato.setCantidadMinimaMayorista(6);
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "vta-precio-desact-01")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [{ "varianteId": 100, "cantidad": 3 }],
                                  "medioPago": "TARJETA",
                                  "referenciaPago": "AUTH-778899",
                                  "totalEsperado": 63.00
                                }
                                """))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("cotizado: $63.00")))
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("vigente: $75.00")));

        // 3. Ni cotizacion ni rechazo 409 deben descontar stock, consumir secuencia ni guardar ventas/movimientos
        assertThat(varianteZapato.getStockFisico()).isEqualTo(20);
        verify(ventaRepository, never()).nextComprobanteSequence();
        verify(ventaRepository, never()).saveAndFlush(any());
        verify(movimientoCajaRepository, never()).save(any());
        verify(varianteRepository, never()).save(any());
    }

    @Test
    void rechazaStockInsuficienteEfectivoInsuficienteCajaCerradaYVarianteOProductoInactivos() throws Exception {
        when(ventaRepository.findWithRelacionesByUsuarioIdAndIdempotencyKey(anyLong(), anyString()))
                .thenReturn(Optional.empty());
        when(sesionCajaRepository.findOpenByUsuarioIdForUpdate(3L)).thenReturn(Optional.of(sesionCajero1));
        when(varianteRepository.findByIdForUpdate(100L)).thenReturn(Optional.of(varianteZapato));
        when(varianteRepository.findByIdForUpdate(999L)).thenReturn(Optional.empty());

        // 0. Sin cabecera Idempotency-Key -> 400
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"varianteId\":100,\"cantidad\":1}],\"montoRecibido\":30.00}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("Idempotency-Key")));

        // 1. Stock disponible insuficiente (fisico=20, reservado=3 -> disponible=17; solicita 18) -> 400
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-err-stock-01")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"varianteId\":100,\"cantidad\":18}],\"montoRecibido\":500.00}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("Stock disponible insuficiente")));

        // 2. Efectivo recibido insuficiente ($49.99 para $50.00) -> 400
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-err-monto-01")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"varianteId\":100,\"cantidad\":2}],\"montoRecibido\":49.99}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("insuficiente")));

        // 3. Monto negativo, mas de 2 decimales y cantidad <= 0 -> 400
        for (String badJson : List.of(
                "{\"items\":[{\"varianteId\":100,\"cantidad\":1}],\"montoRecibido\":-25.00}",
                "{\"items\":[{\"varianteId\":100,\"cantidad\":1}],\"montoRecibido\":25.123}",
                "{\"items\":[{\"varianteId\":100,\"cantidad\":0}],\"montoRecibido\":25.00}",
                "{\"items\":[],\"montoRecibido\":25.00}"
        )) {
            mockMvc.perform(withCsrf(post("/api/ventas"))
                            .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                            .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-err-formato-01")
                            .cookie(cajero1Cookie)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(badJson))
                    .andExpect(status().isBadRequest());
        }

        // 4. Variante inexistente -> 404
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-err-notfound-1")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"varianteId\":999,\"cantidad\":1}],\"montoRecibido\":30.00}"))
                .andExpect(status().isNotFound());

        // 5. Variante inactiva -> 400
        varianteZapato.setActivo(false);
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-err-inactiva-1")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"varianteId\":100,\"cantidad\":1}],\"montoRecibido\":30.00}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("inactiva")));
        varianteZapato.setActivo(true);

        // 6. Producto inactivo -> 400
        prodZapato.setActivo(false);
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-err-prodinac-1")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"varianteId\":100,\"cantidad\":1}],\"montoRecibido\":30.00}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("inactivo")));
        prodZapato.setActivo(true);

        // 7. Caja inexistente o cerrada para cajero2 -> 400
        when(sesionCajaRepository.findOpenByUsuarioIdForUpdate(4L)).thenReturn(Optional.empty());
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_2)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-err-sincaja-01")
                        .cookie(cajero2Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"varianteId\":100,\"cantidad\":1}],\"montoRecibido\":30.00}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("caja abierta")));

        verify(ventaRepository, never()).saveAndFlush(any());
        verify(movimientoCajaRepository, never()).save(any());
    }

    @Test
    void idempotenciaPersistenteDevuelve200ConHeaderInclusoConCajaCerradaRechaza409ConPayloadDistintoYPermiteMismaClaveEnOtroCajero() throws Exception {
        stubSuccessfulPersistence();

        String idemKey = "venta-esme-20261216-0001";
        String body = "{\"items\":[{\"varianteId\":100,\"cantidad\":2}],\"montoRecibido\":60.00}";

        // 1. Primera creacion por esme -> 201 Created, stock 20 -> 18
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, idemKey)
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isCreated())
                .andExpect(header().doesNotExist(VentaController.IDEMPOTENT_REPLAY_HEADER))
                .andExpect(jsonPath("$.numeroComprobante").value("VTA-000001"))
                .andExpect(jsonPath("$.vuelto").value(10.00));

        // 2. Simulamos que la caja #1 de esme se cerro posteriormente: el reintento legitimo igual recupera la venta original con 200 OK + X-Idempotent-Replay: true
        when(sesionCajaRepository.findOpenByUsuarioIdForUpdate(3L)).thenReturn(Optional.empty());

        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, idemKey)
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isOk())
                .andExpect(header().string(VentaController.IDEMPOTENT_REPLAY_HEADER, "true"))
                .andExpect(jsonPath("$.numeroComprobante").value("VTA-000001"))
                .andExpect(jsonPath("$.vuelto").value(10.00));

        assertThat(varianteZapato.getStockFisico()).isEqualTo(18);
        verify(ventaRepository, times(1)).saveAndFlush(any(Venta.class));
        verify(movimientoCajaRepository, times(1)).save(any(MovimientoCaja.class));

        // 3. Misma clave de esme con payload distinto -> 409 Conflict
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, idemKey)
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"varianteId\":100,\"cantidad\":3}],\"montoRecibido\":100.00}"))
                .andExpect(status().isConflict());

        // 4. Otro cajero (cajero2) usando la MISMA Idempotency-Key -> 201 Created independiente (unicidad por usuario)
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_2)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, idemKey)
                        .cookie(cajero2Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"varianteId\":100,\"cantidad\":1}],\"montoRecibido\":25.00}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.numeroComprobante").value("VTA-000002"))
                .andExpect(jsonPath("$.usuarioId").value(4));

        assertThat(varianteZapato.getStockFisico()).isEqualTo(17);

        // 5. Clave con formato invalido -> 400
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "x")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isBadRequest());
    }

    @Test
    void aplicaPermisos401Y403CsrfOriginConsultasYAislamientoEntreCajeros() throws Exception {
        Cookie[] sharedJar = {adminCookie, encargadoCookie, cajero1Cookie, cajero2Cookie};

        Venta ventaEsme = new Venta(
                "VTA-000001", sesionCajero1, cajero1, consumidorFinal,
                new BigDecimal("50.00"), MedioPago.EFECTIVO,
                new BigDecimal("100.00"), new BigDecimal("50.00"), null
        );
        ventaEsme.setId(501L);
        DetalleVenta det = new DetalleVenta(
                ventaEsme, varianteZapato, 2, TarifaAplicada.MINORISTA,
                new BigDecimal("25.00"), new BigDecimal("50.00")
        );
        det.setId(901L);
        MovimientoCaja mov = MovimientoCaja.ingresoPorVenta(
                sesionCajero1, cajero1, ventaEsme, MedioPago.EFECTIVO,
                new BigDecimal("50.00"), "Venta VTA-000001"
        );
        mov.setId(701L);

        when(sesionCajaRepository.findWithUsuarioById(1L)).thenReturn(Optional.of(sesionCajero1));
        when(sesionCajaRepository.findFirstByUsuarioIdAndEstadoOrderByFechaAperturaDescIdDesc(3L, EstadoSesionCaja.ABIERTA))
                .thenReturn(Optional.of(sesionCajero1));
        when(ventaRepository.findByUsuarioIdOrderByFechaDescIdDesc(3L)).thenReturn(List.of(ventaEsme));
        when(ventaRepository.findBySesionCajaIdOrderByFechaDescIdDesc(1L)).thenReturn(List.of(ventaEsme));
        when(ventaRepository.findAllByOrderByFechaDescIdDesc()).thenReturn(List.of(ventaEsme));
        when(ventaRepository.findWithRelacionesById(501L)).thenReturn(Optional.of(ventaEsme));
        when(detalleVentaRepository.findByVentaIdOrderByIdAsc(501L)).thenReturn(List.of(det));
        when(detalleVentaRepository.findByVentaIdInOrderByVentaIdAscIdAsc(List.of(501L))).thenReturn(List.of(det));
        when(movimientoCajaRepository.findByVentaId(501L)).thenReturn(Optional.of(mov));
        when(movimientoCajaRepository.findByVentaIdIn(List.of(501L))).thenReturn(List.of(mov));

        // 1. Sin autenticacion -> 401
        mockMvc.perform(get("/api/ventas/mias")).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/ventas")).andExpect(status().isUnauthorized());
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-unauth-0001")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"varianteId\":100,\"cantidad\":1}],\"montoRecibido\":25.00}"))
                .andExpect(status().isUnauthorized());

        // 2. ENCARGADO_INVENTARIO bloqueado en ventas -> 403
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-inv-forbid-1")
                        .cookie(sharedJar)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"varianteId\":100,\"cantidad\":1}],\"montoRecibido\":25.00}"))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/ventas/mias")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(sharedJar))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/ventas")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(sharedJar))
                .andExpect(status().isForbidden());

        // 3. CAJERO no accede a supervision general ni a ventas/caja de otro cajero -> 403
        mockMvc.perform(get("/api/ventas")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .cookie(sharedJar))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/ventas/501")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_2)
                        .cookie(sharedJar))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/ventas/sesion/1")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_2)
                        .cookie(sharedJar))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/ventas/mias")
                        .param("sesionCajaId", "1")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_2)
                        .cookie(sharedJar))
                .andExpect(status().isForbidden());

        // 4. Sin CSRF y Origin cruzado -> 403
        mockMvc.perform(post("/api/ventas")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-nocsrf-0001")
                        .header(HttpHeaders.HOST, "127.0.0.1:3000")
                        .header(HttpHeaders.ORIGIN, "http://127.0.0.1:3000")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"varianteId\":100,\"cantidad\":1}],\"montoRecibido\":25.00}"))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/ventas")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-badorg-0001")
                        .header(HttpHeaders.HOST, "127.0.0.1:3000")
                        .header(HttpHeaders.ORIGIN, "https://atacante.example")
                        .cookie(cajero1Cookie, new Cookie("XSRF-TOKEN", CSRF_TOKEN))
                        .header("X-XSRF-TOKEN", CSRF_TOKEN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"items\":[{\"varianteId\":100,\"cantidad\":1}],\"montoRecibido\":25.00}"))
                .andExpect(status().isForbidden());

        // 5. cajero1 consulta sus propias ventas y su caja actual -> 200 OK
        mockMvc.perform(get("/api/ventas/mias")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .cookie(sharedJar))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].numeroComprobante").value("VTA-000001"))
                .andExpect(jsonPath("$[0].detalles[0].sku").value("ZAP-NEG-39"));

        mockMvc.perform(get("/api/ventas/mi-caja-actual")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .cookie(sharedJar))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1));

        mockMvc.perform(get("/api/ventas/501")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .cookie(sharedJar))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.vuelto").value(50.00));

        // 6. ADMINISTRADOR supervisa ventas generales, por sesion y detalle -> 200 OK
        mockMvc.perform(get("/api/ventas")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .cookie(sharedJar))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].usuarioUsername").value("esme"));

        mockMvc.perform(get("/api/ventas/sesion/1")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .cookie(sharedJar))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1));

        mockMvc.perform(get("/api/ventas/501")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .cookie(sharedJar))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.movimientoCajaId").value(701));
    }

    @Test
    void ventaConClienteRegistradoConsumidorFinalClienteInexistenteEIdempotenciaPorClienteId() throws Exception {
        stubSuccessfulPersistence();

        Cliente clienteAna = new Cliente("0801234567", "Ana Lucía Paredes", "0998877665", false);
        clienteAna.setId(21L);
        Cliente clienteLuis = new Cliente("0807654321", "Luis Fernando Vera", "0981122334", false);
        clienteLuis.setId(22L);

        when(clienteRepository.findById(21L)).thenReturn(Optional.of(clienteAna));
        when(clienteRepository.findById(22L)).thenReturn(Optional.of(clienteLuis));
        when(clienteRepository.findById(999L)).thenReturn(Optional.empty());

        // 1. Venta asociada a cliente registrado (clienteId = 21) -> 201 Created con datos del comprador
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-cliente-21-0001")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [
                                    { "varianteId": 100, "cantidad": 1 }
                                  ],
                                  "montoRecibido": 30.00,
                                  "medioPago": "EFECTIVO",
                                  "tarifa": "MINORISTA",
                                  "clienteId": 21
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(header().doesNotExist(VentaController.IDEMPOTENT_REPLAY_HEADER))
                .andExpect(jsonPath("$.clienteId").value(21))
                .andExpect(jsonPath("$.clienteIdentificacion").value("0801234567"))
                .andExpect(jsonPath("$.clienteNombre").value("Ana Lucía Paredes"))
                .andExpect(jsonPath("$.clienteTelefono").value("0998877665"))
                .andExpect(jsonPath("$.clienteEsConsumidorFinal").value(false))
                .andExpect(jsonPath("$.total").value(25.00))
                .andExpect(jsonPath("$.vuelto").value(5.00));

        assertThat(varianteZapato.getStockFisico()).isEqualTo(19);

        // 2. Reintento identico con misma clave y mismo clienteId=21 -> 200 OK replay sin nuevo descuento
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-cliente-21-0001")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [
                                    { "varianteId": 100, "cantidad": 1 }
                                  ],
                                  "montoRecibido": 30.00,
                                  "medioPago": "EFECTIVO",
                                  "tarifa": "MINORISTA",
                                  "clienteId": 21
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(header().string(VentaController.IDEMPOTENT_REPLAY_HEADER, "true"))
                .andExpect(jsonPath("$.clienteId").value(21))
                .andExpect(jsonPath("$.clienteIdentificacion").value("0801234567"));

        assertThat(varianteZapato.getStockFisico()).isEqualTo(19);

        // 3. Misma Idempotency-Key pero con otro clienteId (22) -> 409 Conflict
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-cliente-21-0001")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [
                                    { "varianteId": 100, "cantidad": 1 }
                                  ],
                                  "montoRecibido": 30.00,
                                  "medioPago": "EFECTIVO",
                                  "tarifa": "MINORISTA",
                                  "clienteId": 22
                                }
                                """))
                .andExpect(status().isConflict());

        // 4. Misma Idempotency-Key omitiendo clienteId (Consumidor Final) -> 409 Conflict
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-cliente-21-0001")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [
                                    { "varianteId": 100, "cantidad": 1 }
                                  ],
                                  "montoRecibido": 30.00,
                                  "medioPago": "EFECTIVO",
                                  "tarifa": "MINORISTA"
                                }
                                """))
                .andExpect(status().isConflict());

        // 5. Venta sin clienteId conserva Consumidor Final -> 201 Created
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-cf-default-0002")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [
                                    { "varianteId": 100, "cantidad": 1 }
                                  ],
                                  "montoRecibido": 25.00,
                                  "medioPago": "EFECTIVO",
                                  "tarifa": "MINORISTA"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.clienteId").value(10))
                .andExpect(jsonPath("$.clienteIdentificacion").value(Cliente.CONSUMIDOR_FINAL_IDENTIFICACION))
                .andExpect(jsonPath("$.clienteNombre").value(Cliente.CONSUMIDOR_FINAL_NOMBRE))
                .andExpect(jsonPath("$.clienteEsConsumidorFinal").value(true));

        assertThat(varianteZapato.getStockFisico()).isEqualTo(18);

        // 6. Reutilizar clave de Consumidor Final indicando clienteId=21 -> 409 Conflict
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-cf-default-0002")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [
                                    { "varianteId": 100, "cantidad": 1 }
                                  ],
                                  "montoRecibido": 25.00,
                                  "medioPago": "EFECTIVO",
                                  "tarifa": "MINORISTA",
                                  "clienteId": 21
                                }
                                """))
                .andExpect(status().isConflict());

        // 7. Cliente inexistente -> 404 Not Found y stock sin descontar
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-cliente-404-0003")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [
                                    { "varianteId": 100, "cantidad": 1 }
                                  ],
                                  "montoRecibido": 25.00,
                                  "medioPago": "EFECTIVO",
                                  "tarifa": "MINORISTA",
                                  "clienteId": 999
                                }
                                """))
                .andExpect(status().isNotFound());

        assertThat(varianteZapato.getStockFisico()).isEqualTo(18);

        // 8. clienteId <= 0 -> 400 Bad Request
        mockMvc.perform(withCsrf(post("/api/ventas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO_1)
                        .header(VentaController.IDEMPOTENCY_KEY_HEADER, "venta-cliente-bad-0004")
                        .cookie(cajero1Cookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "items": [
                                    { "varianteId": 100, "cantidad": 1 }
                                  ],
                                  "montoRecibido": 25.00,
                                  "medioPago": "EFECTIVO",
                                  "tarifa": "MINORISTA",
                                  "clienteId": 0
                                }
                                """))
                .andExpect(status().isBadRequest());
    }
}
