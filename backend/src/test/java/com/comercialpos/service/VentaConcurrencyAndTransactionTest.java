package com.comercialpos.service;

import com.comercialpos.domain.entity.Categoria;
import com.comercialpos.domain.entity.Cliente;
import com.comercialpos.domain.entity.DetalleVenta;
import com.comercialpos.domain.entity.EstadoSesionCaja;
import com.comercialpos.domain.entity.MedioPago;
import com.comercialpos.domain.entity.MovimientoCaja;
import com.comercialpos.domain.entity.Producto;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.SesionCaja;
import com.comercialpos.domain.entity.TarifaAplicada;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.domain.entity.VarianteProducto;
import com.comercialpos.domain.entity.Venta;
import com.comercialpos.dto.venta.CrearVentaRequest;
import com.comercialpos.dto.venta.ItemVentaRequest;
import com.comercialpos.dto.venta.VentaRegistroResultado;
import com.comercialpos.exception.BusinessConflictException;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.repository.ClienteRepository;
import com.comercialpos.repository.DetalleVentaRepository;
import com.comercialpos.repository.MovimientoCajaRepository;
import com.comercialpos.repository.SesionCajaRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.repository.VarianteProductoRepository;
import com.comercialpos.repository.VentaRepository;
import com.comercialpos.security.AuthenticatedUser;
import jakarta.persistence.LockModeType;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.transaction.annotation.Transactional;

import java.lang.reflect.Method;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.locks.ReentrantLock;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class VentaConcurrencyAndTransactionTest {

    @Mock
    private VentaRepository ventaRepository;

    @Mock
    private DetalleVentaRepository detalleVentaRepository;

    @Mock
    private MovimientoCajaRepository movimientoCajaRepository;

    @Mock
    private SesionCajaRepository sesionCajaRepository;

    @Mock
    private VarianteProductoRepository varianteRepository;

    @Mock
    private ClienteRepository clienteRepository;

    @Mock
    private UsuarioRepository usuarioRepository;

    private VentaService createService() {
        VentaTransactionExecutor executor = new VentaTransactionExecutor(
                ventaRepository, detalleVentaRepository, movimientoCajaRepository,
                sesionCajaRepository, varianteRepository, clienteRepository, usuarioRepository
        );
        return new VentaService(
                executor, ventaRepository, detalleVentaRepository,
                movimientoCajaRepository, sesionCajaRepository, varianteRepository, usuarioRepository
        );
    }

    @Test
    void separaOrquestadorNoTransaccionalDeEjecutorTransaccionalConBloqueosPesimistas() throws NoSuchMethodException {
        Method orchestratorMethod = VentaService.class.getMethod(
                "registrarVenta",
                CrearVentaRequest.class,
                String.class,
                AuthenticatedUser.class
        );
        assertThat(orchestratorMethod.getAnnotation(Transactional.class)).isNull();

        Method atomicMethod = VentaTransactionExecutor.class.getMethod(
                "ejecutarRegistroAtomico",
                AuthenticatedUser.class,
                TreeMap.class,
                BigDecimal.class,
                String.class,
                MedioPago.class,
                Long.class,
                BigDecimal.class,
                String.class,
                String.class,
                Set.class
        );
        Transactional txAtomic = atomicMethod.getAnnotation(Transactional.class);
        assertThat(txAtomic).isNotNull();
        assertThat(txAtomic.readOnly()).isFalse();

        Method lookupMethod = VentaTransactionExecutor.class.getMethod(
                "buscarVentaIdempotente",
                AuthenticatedUser.class,
                String.class,
                Set.class
        );
        Transactional txLookup = lookupMethod.getAnnotation(Transactional.class);
        assertThat(txLookup).isNotNull();
        assertThat(txLookup.readOnly()).isTrue();

        Method lockSesion = SesionCajaRepository.class.getMethod("findOpenByUsuarioIdForUpdate", Long.class);
        Lock sesionLock = lockSesion.getAnnotation(Lock.class);
        assertThat(sesionLock).isNotNull();
        assertThat(sesionLock.value()).isEqualTo(LockModeType.PESSIMISTIC_WRITE);

        Method lockVariante = VarianteProductoRepository.class.getMethod("findByIdForUpdate", Long.class);
        Lock varianteLock = lockVariante.getAnnotation(Lock.class);
        assertThat(varianteLock).isNotNull();
        assertThat(varianteLock.value()).isEqualTo(LockModeType.PESSIMISTIC_WRITE);

        // Verificar que request_hash v4 distingue clienteId, medioPago, referenciaPago y totalEsperado,
        // y que computeAcceptedRequestHashes conserva compatibilidad v3/v2/v1 cuando totalEsperado es null
        TreeMap<Long, Integer> items = new TreeMap<>();
        items.put(100L, 2);
        String hashCf = VentaService.computeRequestHashSha256(items, MedioPago.EFECTIVO, new BigDecimal("50.00"), null, null, null);
        String hashCfTot = VentaService.computeRequestHashSha256(items, MedioPago.EFECTIVO, new BigDecimal("50.00"), null, null, new BigDecimal("50.00"));
        String hashC1 = VentaService.computeRequestHashSha256(items, MedioPago.EFECTIVO, new BigDecimal("50.00"), null, 10L, null);
        String hashC2 = VentaService.computeRequestHashSha256(items, MedioPago.EFECTIVO, new BigDecimal("50.00"), null, 11L, null);
        String hashTrf1 = VentaService.computeRequestHashSha256(items, MedioPago.TRANSFERENCIA, null, "TRF-001", null, null);
        String hashTrf2 = VentaService.computeRequestHashSha256(items, MedioPago.TRANSFERENCIA, null, "TRF-002", null, null);
        String hashTarj = VentaService.computeRequestHashSha256(items, MedioPago.TARJETA, null, "TRF-001", null, null);

        assertThat(hashCf).hasSize(64).isNotEqualTo(hashC1).isNotEqualTo(hashCfTot);
        assertThat(hashC1).hasSize(64).isNotEqualTo(hashC2);
        assertThat(hashTrf1).hasSize(64).isNotEqualTo(hashTrf2).isNotEqualTo(hashTarj);

        Set<String> acceptedEfCf = VentaService.computeAcceptedRequestHashes(
                items, MedioPago.EFECTIVO, new BigDecimal("50.00"), null, null, null
        );
        assertThat(acceptedEfCf).containsExactly(
                hashCf,
                VentaService.computeLegacyRequestHashSha256V3(items, MedioPago.EFECTIVO, TarifaAplicada.MINORISTA, new BigDecimal("50.00"), null, null),
                VentaService.computeLegacyRequestHashSha256V2(items, MedioPago.EFECTIVO, TarifaAplicada.MINORISTA, new BigDecimal("50.00"), null),
                VentaService.computeLegacyRequestHashSha256V1(items, MedioPago.EFECTIVO, TarifaAplicada.MINORISTA, new BigDecimal("50.00"))
        );

        Set<String> acceptedTarjetaConTotal = VentaService.computeAcceptedRequestHashes(
                items, MedioPago.TARJETA, null, "AUTH-001", null, new BigDecimal("42.00")
        );
        assertThat(acceptedTarjetaConTotal).hasSize(1);

        Set<String> acceptedTarjetaLegacy = VentaService.computeAcceptedRequestHashes(
                items, MedioPago.TARJETA, null, "TRF-001", null, null
        );
        assertThat(acceptedTarjetaLegacy).containsExactly(
                hashTarj,
                VentaService.computeLegacyRequestHashSha256V3(items, MedioPago.TARJETA, TarifaAplicada.MINORISTA, null, "TRF-001", null)
        );
    }

    @Test
    void falloAlGuardarMovimientoCajaPropagaExcepcionParaRollbackAtomicoYColisionUnicidadRecuperaEnTransaccionLimpia() {
        Usuario cajero = new Usuario("esme", "$2a$10$hash", "Esmeralda", RolUsuario.CAJERO, true);
        cajero.setId(3L);
        AuthenticatedUser principal = new AuthenticatedUser(3L, "esme", "Esmeralda", RolUsuario.CAJERO, true);
        SesionCaja sesion = new SesionCaja(cajero, new BigDecimal("50.00"));
        sesion.setId(1L);
        Cliente cf = new Cliente(Cliente.CONSUMIDOR_FINAL_IDENTIFICACION, Cliente.CONSUMIDOR_FINAL_NOMBRE, null, true);
        cf.setId(10L);

        Categoria cat = new Categoria("Calzado", true);
        cat.setId(1L);
        Producto prod = new Producto(cat, "Zapatos deportivos negros", null, true);
        prod.setId(10L);
        VarianteProducto variante = new VarianteProducto(prod, "ZAP-NEG-39", "Negro / Talla 39", new BigDecimal("25.00"), new BigDecimal("21.00"), true);
        variante.setId(100L);
        variante.setStockFisico(20);

        when(usuarioRepository.findById(3L)).thenReturn(Optional.of(cajero));
        when(sesionCajaRepository.findOpenByUsuarioIdForUpdate(3L)).thenReturn(Optional.of(sesion));
        when(varianteRepository.findByIdForUpdate(100L)).thenReturn(Optional.of(variante));
        when(clienteRepository.findFirstByEsConsumidorFinalTrueOrderByIdAsc()).thenReturn(Optional.of(cf));
        when(varianteRepository.save(any(VarianteProducto.class))).thenAnswer(inv -> inv.getArgument(0));
        when(ventaRepository.nextComprobanteSequence()).thenReturn(1L);
        when(ventaRepository.findWithRelacionesByUsuarioIdAndIdempotencyKey(3L, "idem-rollback-0001"))
                .thenReturn(Optional.empty());
        when(ventaRepository.saveAndFlush(any(Venta.class))).thenAnswer(inv -> {
            Venta v = inv.getArgument(0);
            v.setId(500L);
            return v;
        });
        when(detalleVentaRepository.saveAll(anyList())).thenAnswer(inv -> inv.getArgument(0));
        when(movimientoCajaRepository.save(any(MovimientoCaja.class)))
                .thenThrow(new DataIntegrityViolationException("Fallo simulado al registrar ingreso en caja"));

        VentaService service = createService();
        CrearVentaRequest req = new CrearVentaRequest(
                List.of(new ItemVentaRequest(100L, 2)),
                new BigDecimal("60.00"),
                "EFECTIVO",
                "MINORISTA"
        );

        // 1. Fallo generico al guardar movimiento -> propaga excepcion para rollback atomico
        assertThatThrownBy(() -> service.registrarVenta(req, "idem-rollback-0001", principal))
                .isInstanceOf(DataIntegrityViolationException.class);

        // 2. Colision del indice unico uq_ventas_usuario_idempotency_key fuera del TX -> recupera venta existente con idempotentReplay=true
        TreeMap<Long, Integer> sorted = new TreeMap<>(Map.of(100L, 2));
        String expectedHash = VentaService.computeRequestHashSha256(
                sorted, MedioPago.EFECTIVO, TarifaAplicada.MINORISTA, new BigDecimal("60.00")
        );
        Venta ventaYaConfirmada = new Venta(
                "VTA-000077", sesion, cajero, cf,
                new BigDecimal("50.00"), MedioPago.EFECTIVO,
                new BigDecimal("60.00"), new BigDecimal("10.00"), null,
                "idem-race-0001", expectedHash
        );
        ventaYaConfirmada.setId(777L);
        DetalleVenta det = new DetalleVenta(ventaYaConfirmada, variante, 2, TarifaAplicada.MINORISTA, new BigDecimal("25.00"), new BigDecimal("50.00"));
        det.setId(888L);
        MovimientoCaja mov = MovimientoCaja.ingresoPorVenta(sesion, cajero, ventaYaConfirmada, MedioPago.EFECTIVO, new BigDecimal("50.00"), "Venta VTA-000077");
        mov.setId(999L);

        when(ventaRepository.findWithRelacionesByUsuarioIdAndIdempotencyKey(3L, "idem-race-0001"))
                .thenReturn(Optional.empty())
                .thenReturn(Optional.empty())
                .thenReturn(Optional.of(ventaYaConfirmada));
        when(ventaRepository.saveAndFlush(any(Venta.class)))
                .thenThrow(new DataIntegrityViolationException(
                        "duplicate key value violates unique constraint \"uq_ventas_usuario_idempotency_key\""
                ));
        when(detalleVentaRepository.findByVentaIdOrderByIdAsc(777L)).thenReturn(List.of(det));
        when(movimientoCajaRepository.findByVentaId(777L)).thenReturn(Optional.of(mov));

        VentaRegistroResultado recuperada = service.registrarVenta(req, "idem-race-0001", principal);
        assertThat(recuperada.idempotentReplay()).isTrue();
        assertThat(recuperada.venta().numeroComprobante()).isEqualTo("VTA-000077");

        // 3. Misma colision pero con payload distinto -> 409 Conflict
        CrearVentaRequest reqDistinto = new CrearVentaRequest(
                List.of(new ItemVentaRequest(100L, 3)),
                new BigDecimal("100.00"),
                "EFECTIVO",
                "MINORISTA"
        );
        when(ventaRepository.findWithRelacionesByUsuarioIdAndIdempotencyKey(3L, "idem-race-0001"))
                .thenReturn(Optional.of(ventaYaConfirmada));
        assertThatThrownBy(() -> service.registrarVenta(reqDistinto, "idem-race-0001", principal))
                .isInstanceOf(BusinessConflictException.class);
    }

    @Test
    void ventasConcurrentesSobreMismaVarianteEvitanSobreventaYProtegenStockReservado() throws Exception {
        Usuario cajero1 = new Usuario("esme", "$2a$10$hash", "Esmeralda", RolUsuario.CAJERO, true);
        cajero1.setId(3L);
        Usuario cajero2 = new Usuario("cajero2", "$2a$10$hash", "Carlos", RolUsuario.CAJERO, true);
        cajero2.setId(4L);

        SesionCaja sesion1 = new SesionCaja(cajero1, new BigDecimal("50.00"));
        sesion1.setId(1L);
        sesion1.setEstado(EstadoSesionCaja.ABIERTA);
        SesionCaja sesion2 = new SesionCaja(cajero2, new BigDecimal("40.00"));
        sesion2.setId(2L);
        sesion2.setEstado(EstadoSesionCaja.ABIERTA);

        Cliente cf = new Cliente(Cliente.CONSUMIDOR_FINAL_IDENTIFICACION, Cliente.CONSUMIDOR_FINAL_NOMBRE, null, true);
        cf.setId(10L);

        Categoria cat = new Categoria("Calzado", true);
        cat.setId(1L);
        Producto prod = new Producto(cat, "Zapatos deportivos negros", null, true);
        prod.setId(10L);

        // 10 fisicos, 3 reservados -> solo 7 disponibles pueden venderse
        AtomicInteger dbStockFisico = new AtomicInteger(10);
        int dbStockReservado = 3;
        ReentrantLock varianteLock = new ReentrantLock(true);
        AtomicLong seqComp = new AtomicLong(1L);
        AtomicLong seqVentaId = new AtomicLong(100L);
        AtomicLong seqMovId = new AtomicLong(500L);
        List<MovimientoCaja> movimientosPersistidos = Collections.synchronizedList(new ArrayList<>());

        when(usuarioRepository.findById(3L)).thenReturn(Optional.of(cajero1));
        when(usuarioRepository.findById(4L)).thenReturn(Optional.of(cajero2));
        when(sesionCajaRepository.findOpenByUsuarioIdForUpdate(3L)).thenReturn(Optional.of(sesion1));
        when(sesionCajaRepository.findOpenByUsuarioIdForUpdate(4L)).thenReturn(Optional.of(sesion2));
        when(clienteRepository.findFirstByEsConsumidorFinalTrueOrderByIdAsc()).thenReturn(Optional.of(cf));
        when(ventaRepository.findWithRelacionesByUsuarioIdAndIdempotencyKey(anyLong(), anyString()))
                .thenReturn(Optional.empty());

        when(varianteRepository.findByIdForUpdate(100L)).thenAnswer(inv -> {
            varianteLock.lock();
            VarianteProducto snap = new VarianteProducto(
                    prod, "ZAP-NEG-39", "Negro / Talla 39",
                    new BigDecimal("25.00"), new BigDecimal("21.00"), true
            );
            snap.setId(100L);
            snap.setStockFisico(dbStockFisico.get());
            snap.setStockReservado(dbStockReservado);
            return Optional.of(snap);
        });
        when(varianteRepository.save(any(VarianteProducto.class))).thenAnswer(inv -> {
            VarianteProducto updated = inv.getArgument(0);
            dbStockFisico.set(updated.getStockFisico());
            return updated;
        });
        when(ventaRepository.nextComprobanteSequence()).thenAnswer(inv -> seqComp.getAndIncrement());
        when(ventaRepository.saveAndFlush(any(Venta.class))).thenAnswer(inv -> {
            Venta v = inv.getArgument(0);
            v.setId(seqVentaId.getAndIncrement());
            v.setFecha(OffsetDateTime.now());
            return v;
        });
        when(detalleVentaRepository.saveAll(anyList())).thenAnswer(inv -> inv.getArgument(0));
        when(movimientoCajaRepository.save(any(MovimientoCaja.class))).thenAnswer(inv -> {
            MovimientoCaja m = inv.getArgument(0);
            m.setId(seqMovId.getAndIncrement());
            movimientosPersistidos.add(m);
            return m;
        });

        VentaService service = createService();
        AuthenticatedUser p1 = new AuthenticatedUser(3L, "esme", "Esmeralda", RolUsuario.CAJERO, true);
        AuthenticatedUser p2 = new AuthenticatedUser(4L, "cajero2", "Carlos", RolUsuario.CAJERO, true);

        int threads = 10;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch gate = new CountDownLatch(1);
        AtomicInteger exitosas = new AtomicInteger(0);
        AtomicInteger sinStock = new AtomicInteger(0);
        List<Future<?>> futures = new ArrayList<>();

        for (int i = 0; i < threads; i++) {
            int idx = i;
            AuthenticatedUser actor = (i % 2 == 0) ? p1 : p2;
            futures.add(pool.submit(() -> {
                gate.await();
                try {
                    VentaRegistroResultado res = service.registrarVenta(
                            new CrearVentaRequest(
                                    List.of(new ItemVentaRequest(100L, 1)),
                                    new BigDecimal("30.00"),
                                    "EFECTIVO",
                                    "MINORISTA"
                            ),
                            "venta-conc-stock-" + idx,
                            actor
                    );
                    assertThat(res.idempotentReplay()).isFalse();
                    assertThat(res.venta().total()).isEqualByComparingTo("25.00");
                    assertThat(res.venta().vuelto()).isEqualByComparingTo("5.00");
                    exitosas.incrementAndGet();
                } catch (BusinessValidationException ex) {
                    assertThat(ex.getMessage()).contains("Stock disponible insuficiente");
                    sinStock.incrementAndGet();
                } finally {
                    if (varianteLock.isHeldByCurrentThread()) {
                        varianteLock.unlock();
                    }
                }
                return null;
            }));
        }

        gate.countDown();
        for (Future<?> f : futures) {
            f.get();
        }
        pool.shutdown();

        assertThat(exitosas.get()).isEqualTo(7);
        assertThat(sinStock.get()).isEqualTo(3);
        assertThat(dbStockFisico.get()).isEqualTo(3);
        assertThat(movimientosPersistidos).hasSize(7);
        BigDecimal totalIngresosCaja = movimientosPersistidos.stream()
                .map(MovimientoCaja::getMonto)
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        assertThat(totalIngresosCaja).isEqualByComparingTo("175.00");
    }

    @Test
    void reintentosConcurrentesConMismaClaveBajoBloqueoDeSesionSoloRegistranUnaVenta() throws Exception {
        Usuario cajero = new Usuario("esme", "$2a$10$hash", "Esmeralda", RolUsuario.CAJERO, true);
        cajero.setId(3L);
        AuthenticatedUser principal = new AuthenticatedUser(3L, "esme", "Esmeralda", RolUsuario.CAJERO, true);
        SesionCaja sesion = new SesionCaja(cajero, new BigDecimal("50.00"));
        sesion.setId(1L);
        Cliente cf = new Cliente(Cliente.CONSUMIDOR_FINAL_IDENTIFICACION, Cliente.CONSUMIDOR_FINAL_NOMBRE, null, true);
        cf.setId(10L);

        Categoria cat = new Categoria("Calzado", true);
        cat.setId(1L);
        Producto prod = new Producto(cat, "Zapatos deportivos negros", null, true);
        prod.setId(10L);

        ReentrantLock sesionLock = new ReentrantLock(true);
        AtomicInteger dbStock = new AtomicInteger(20);
        AtomicInteger ventasGuardadas = new AtomicInteger(0);
        Map<String, Venta> dbVentasByKey = new ConcurrentHashMap<>();
        Map<Long, List<DetalleVenta>> dbDetalles = new ConcurrentHashMap<>();
        Map<Long, MovimientoCaja> dbMovs = new ConcurrentHashMap<>();

        when(usuarioRepository.findById(3L)).thenReturn(Optional.of(cajero));
        when(sesionCajaRepository.findOpenByUsuarioIdForUpdate(3L)).thenAnswer(inv -> {
            sesionLock.lock();
            return Optional.of(sesion);
        });
        when(clienteRepository.findFirstByEsConsumidorFinalTrueOrderByIdAsc()).thenReturn(Optional.of(cf));
        when(ventaRepository.findWithRelacionesByUsuarioIdAndIdempotencyKey(anyLong(), anyString()))
                .thenAnswer(inv -> Optional.ofNullable(
                        dbVentasByKey.get(inv.getArgument(0) + ":" + inv.getArgument(1))
                ));
        when(varianteRepository.findByIdForUpdate(100L)).thenAnswer(inv -> {
            VarianteProducto v = new VarianteProducto(prod, "ZAP-NEG-39", "Negro / Talla 39", new BigDecimal("25.00"), new BigDecimal("21.00"), true);
            v.setId(100L);
            v.setStockFisico(dbStock.get());
            return Optional.of(v);
        });
        when(varianteRepository.save(any(VarianteProducto.class))).thenAnswer(inv -> {
            VarianteProducto updated = inv.getArgument(0);
            dbStock.set(updated.getStockFisico());
            return updated;
        });
        when(ventaRepository.nextComprobanteSequence()).thenReturn(1L);
        when(ventaRepository.saveAndFlush(any(Venta.class))).thenAnswer(inv -> {
            Thread.sleep(25);
            Venta v = inv.getArgument(0);
            v.setId(500L);
            v.setFecha(OffsetDateTime.now());
            dbVentasByKey.put(v.getUsuario().getId() + ":" + v.getIdempotencyKey(), v);
            ventasGuardadas.incrementAndGet();
            return v;
        });
        when(detalleVentaRepository.saveAll(anyList())).thenAnswer(inv -> {
            List<DetalleVenta> list = inv.getArgument(0);
            dbDetalles.put(500L, list);
            return list;
        });
        when(detalleVentaRepository.findByVentaIdOrderByIdAsc(500L))
                .thenAnswer(inv -> dbDetalles.getOrDefault(500L, List.of()));
        when(movimientoCajaRepository.save(any(MovimientoCaja.class))).thenAnswer(inv -> {
            MovimientoCaja m = inv.getArgument(0);
            m.setId(700L);
            dbMovs.put(500L, m);
            return m;
        });
        when(movimientoCajaRepository.findByVentaId(500L))
                .thenAnswer(inv -> Optional.ofNullable(dbMovs.get(500L)));

        VentaService service = createService();
        CrearVentaRequest req = new CrearVentaRequest(
                List.of(new ItemVentaRequest(100L, 2)),
                new BigDecimal("100.00"),
                "EFECTIVO",
                "MINORISTA"
        );
        String key = "doble-clic-persistente-01";

        int threads = 6;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch gate = new CountDownLatch(1);
        AtomicInteger creadas = new AtomicInteger(0);
        AtomicInteger replays = new AtomicInteger(0);
        List<Future<?>> futures = new ArrayList<>();

        for (int i = 0; i < threads; i++) {
            futures.add(pool.submit(() -> {
                gate.await();
                try {
                    VentaRegistroResultado res = service.registrarVenta(req, key, principal);
                    assertThat(res.venta().numeroComprobante()).isEqualTo("VTA-000001");
                    if (res.idempotentReplay()) {
                        replays.incrementAndGet();
                    } else {
                        creadas.incrementAndGet();
                    }
                } finally {
                    if (sesionLock.isHeldByCurrentThread()) {
                        sesionLock.unlock();
                    }
                }
                return null;
            }));
        }

        gate.countDown();
        for (Future<?> f : futures) {
            f.get();
        }
        pool.shutdown();

        assertThat(ventasGuardadas.get()).isEqualTo(1);
        assertThat(creadas.get()).isEqualTo(1);
        assertThat(replays.get()).isEqualTo(threads - 1);
        assertThat(dbStock.get()).isEqualTo(18);
    }

    @Test
    void ventasMultivarianteOrdenanBloqueosAscendentementeParaEvitarInterbloqueos() {
        Usuario cajero = new Usuario("esme", "$2a$10$hash", "Esmeralda", RolUsuario.CAJERO, true);
        cajero.setId(3L);
        AuthenticatedUser principal = new AuthenticatedUser(3L, "esme", "Esmeralda", RolUsuario.CAJERO, true);
        SesionCaja sesion = new SesionCaja(cajero, new BigDecimal("50.00"));
        sesion.setId(1L);
        Cliente cf = new Cliente(Cliente.CONSUMIDOR_FINAL_IDENTIFICACION, Cliente.CONSUMIDOR_FINAL_NOMBRE, null, true);
        cf.setId(10L);

        Categoria cat = new Categoria("Varios", true);
        cat.setId(1L);
        Producto prod = new Producto(cat, "Artículo", null, true);
        prod.setId(10L);

        for (long id : List.of(100L, 200L, 300L)) {
            VarianteProducto v = new VarianteProducto(prod, "SKU-" + id, "Opción " + id, new BigDecimal("10.00"), new BigDecimal("8.00"), true);
            v.setId(id);
            v.setStockFisico(10);
            when(varianteRepository.findByIdForUpdate(id)).thenReturn(Optional.of(v));
        }

        when(usuarioRepository.findById(3L)).thenReturn(Optional.of(cajero));
        when(sesionCajaRepository.findOpenByUsuarioIdForUpdate(3L)).thenReturn(Optional.of(sesion));
        when(clienteRepository.findFirstByEsConsumidorFinalTrueOrderByIdAsc()).thenReturn(Optional.of(cf));
        when(ventaRepository.findWithRelacionesByUsuarioIdAndIdempotencyKey(anyLong(), anyString()))
                .thenReturn(Optional.empty());
        when(varianteRepository.save(any(VarianteProducto.class))).thenAnswer(inv -> inv.getArgument(0));
        when(ventaRepository.nextComprobanteSequence()).thenReturn(1L);
        when(ventaRepository.saveAndFlush(any(Venta.class))).thenAnswer(inv -> {
            Venta v = inv.getArgument(0);
            v.setId(500L);
            return v;
        });
        when(detalleVentaRepository.saveAll(anyList())).thenAnswer(inv -> inv.getArgument(0));
        when(movimientoCajaRepository.save(any(MovimientoCaja.class))).thenAnswer(inv -> {
            MovimientoCaja m = inv.getArgument(0);
            m.setId(700L);
            return m;
        });

        VentaService service = createService();

        VentaRegistroResultado res = service.registrarVenta(
                new CrearVentaRequest(
                        List.of(
                                new ItemVentaRequest(300L, 1),
                                new ItemVentaRequest(100L, 1),
                                new ItemVentaRequest(200L, 1),
                                new ItemVentaRequest(100L, 1)
                        ),
                        new BigDecimal("50.00"),
                        "EFECTIVO",
                        "MINORISTA"
                ),
                "venta-orden-bloqueos-01",
                principal
        );

        assertThat(res.idempotentReplay()).isFalse();
        assertThat(res.venta().total()).isEqualByComparingTo("40.00");
        assertThat(res.venta().vuelto()).isEqualByComparingTo("10.00");

        InOrder inOrder = inOrder(varianteRepository);
        inOrder.verify(varianteRepository).findByIdForUpdate(100L);
        inOrder.verify(varianteRepository).findByIdForUpdate(200L);
        inOrder.verify(varianteRepository).findByIdForUpdate(300L);
    }
}
