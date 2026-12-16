package com.comercialpos.service;

import com.comercialpos.domain.entity.AjusteInventario;
import com.comercialpos.domain.entity.Categoria;
import com.comercialpos.domain.entity.Producto;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.TipoAjusteInventario;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.domain.entity.VarianteProducto;
import com.comercialpos.dto.inventario.BajaDanoInventarioRequest;
import com.comercialpos.dto.inventario.CorreccionInventarioRequest;
import com.comercialpos.dto.inventario.EntradaInventarioRequest;
import com.comercialpos.dto.inventario.EntradaInventarioResponse;
import com.comercialpos.dto.inventario.MovimientoInventarioResponse;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.repository.AjusteInventarioRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.repository.VarianteProductoRepository;
import com.comercialpos.security.AuthenticatedUser;
import jakarta.persistence.LockModeType;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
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
import java.util.Optional;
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
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class InventarioConcurrencyAndTransactionTest {

    @Mock
    private VarianteProductoRepository varianteRepository;

    @Mock
    private AjusteInventarioRepository ajusteInventarioRepository;

    @Mock
    private UsuarioRepository usuarioRepository;

    @Test
    void registrarEntradaEsTransaccionalYUsaBloqueoPesimistaForUpdate() throws NoSuchMethodException {
        Method serviceMethod = InventarioService.class.getMethod(
                "registrarEntrada",
                EntradaInventarioRequest.class,
                AuthenticatedUser.class
        );
        Transactional tx = serviceMethod.getAnnotation(Transactional.class);
        assertThat(tx).isNotNull();
        assertThat(tx.readOnly()).isFalse();

        Method repoMethod = VarianteProductoRepository.class.getMethod("findByIdForUpdate", Long.class);
        Lock lock = repoMethod.getAnnotation(Lock.class);
        assertThat(lock).isNotNull();
        assertThat(lock.value()).isEqualTo(LockModeType.PESSIMISTIC_WRITE);
    }

    @Test
    void falloAlGuardarMovimientoPropagaExcepcionParaRollbackAtomico() {
        Usuario encargado = new Usuario("inv1", "$2a$10$hash", "Encargado", RolUsuario.ENCARGADO_INVENTARIO, true);
        encargado.setId(2L);
        AuthenticatedUser principal = new AuthenticatedUser(2L, "inv1", "Encargado", RolUsuario.ENCARGADO_INVENTARIO, true);

        Categoria cat = new Categoria("Calzado", true);
        cat.setId(1L);
        Producto prod = new Producto(cat, "Zapato", null, true);
        prod.setId(10L);
        VarianteProducto variante = new VarianteProducto(prod, "ZAP-01", "Talla 38", new BigDecimal("30.00"), new BigDecimal("25.00"), true);
        variante.setId(100L);
        variante.setStockFisico(5);

        when(usuarioRepository.findById(2L)).thenReturn(Optional.of(encargado));
        when(varianteRepository.findByIdForUpdate(100L)).thenReturn(Optional.of(variante));
        when(varianteRepository.save(any(VarianteProducto.class))).thenAnswer(inv -> inv.getArgument(0));
        when(ajusteInventarioRepository.save(any(AjusteInventario.class)))
                .thenThrow(new DataIntegrityViolationException("Fallo simulado al registrar movimiento"));

        InventarioService service = new InventarioService(varianteRepository, ajusteInventarioRepository, usuarioRepository);

        assertThatThrownBy(() -> service.registrarEntrada(new EntradaInventarioRequest(100L, 7, "Lote prueba"), principal))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void entradasConcurrentesBajoBloqueoDeFilaNoPierdenActualizaciones() throws Exception {
        Usuario admin = new Usuario("admin", "$2a$10$hash", "Gerente", RolUsuario.ADMINISTRADOR, true);
        admin.setId(1L);
        Usuario inv = new Usuario("inv1", "$2a$10$hash", "Encargado", RolUsuario.ENCARGADO_INVENTARIO, true);
        inv.setId(2L);

        Categoria cat = new Categoria("Maquillaje", true);
        cat.setId(1L);
        Producto prod = new Producto(cat, "Labial mate", null, true);
        prod.setId(10L);

        // Simula el estado compartido en PostgreSQL protegido por bloqueo de fila FOR UPDATE
        AtomicInteger dbStockFisico = new AtomicInteger(10);
        int dbStockReservado = 2;
        ReentrantLock rowLock = new ReentrantLock(true);
        AtomicLong movimientoSeq = new AtomicLong(1L);
        List<AjusteInventario> movimientosPersistidos = Collections.synchronizedList(new ArrayList<>());

        when(usuarioRepository.findById(1L)).thenReturn(Optional.of(admin));
        when(usuarioRepository.findById(2L)).thenReturn(Optional.of(inv));

        when(varianteRepository.findByIdForUpdate(100L)).thenAnswer(invocation -> {
            rowLock.lock();
            VarianteProducto snapshot = new VarianteProducto(
                    prod, "MAQ-01", "Tono Nude 02",
                    new BigDecimal("8.00"), new BigDecimal("6.00"), true
            );
            snapshot.setId(100L);
            snapshot.setStockFisico(dbStockFisico.get());
            snapshot.setStockReservado(dbStockReservado);
            return Optional.of(snapshot);
        });
        when(varianteRepository.save(any(VarianteProducto.class))).thenAnswer(invocation -> {
            VarianteProducto updated = invocation.getArgument(0);
            dbStockFisico.set(updated.getStockFisico());
            return updated;
        });
        when(ajusteInventarioRepository.save(any(AjusteInventario.class))).thenAnswer(invocation -> {
            AjusteInventario ajuste = invocation.getArgument(0);
            ajuste.setId(movimientoSeq.getAndIncrement());
            ajuste.setFecha(OffsetDateTime.now());
            movimientosPersistidos.add(ajuste);
            rowLock.unlock();
            return ajuste;
        });

        InventarioService service = new InventarioService(varianteRepository, ajusteInventarioRepository, usuarioRepository);
        AuthenticatedUser adminPrincipal = new AuthenticatedUser(1L, "admin", "Gerente", RolUsuario.ADMINISTRADOR, true);
        AuthenticatedUser invPrincipal = new AuthenticatedUser(2L, "inv1", "Encargado", RolUsuario.ENCARGADO_INVENTARIO, true);

        int threads = 10;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch startGate = new CountDownLatch(1);
        List<Future<EntradaInventarioResponse>> futures = new ArrayList<>();

        for (int i = 0; i < threads; i++) {
            AuthenticatedUser actor = (i % 2 == 0) ? adminPrincipal : invPrincipal;
            int idx = i;
            futures.add(pool.submit(() -> {
                startGate.await();
                return service.registrarEntrada(
                        new EntradaInventarioRequest(100L, 3, "Entrada concurrente #" + idx),
                        actor
                );
            }));
        }

        startGate.countDown();
        for (Future<EntradaInventarioResponse> future : futures) {
            EntradaInventarioResponse res = future.get();
            assertThat(res.cantidad()).isEqualTo(3);
            assertThat(res.stockDisponible()).isEqualTo(res.stockNuevo() - dbStockReservado);
        }
        pool.shutdown();

        // 10 iniciales + (10 hilos * 3) = 40 sin ninguna actualizacion perdida
        assertThat(dbStockFisico.get()).isEqualTo(40);
        assertThat(movimientosPersistidos).hasSize(10);
        for (int i = 0; i < movimientosPersistidos.size(); i++) {
            AjusteInventario m = movimientosPersistidos.get(i);
            assertThat(m.getStockAnterior()).isEqualTo(10 + i * 3);
            assertThat(m.getStockNuevo()).isEqualTo(10 + (i + 1) * 3);
        }
    }

    @Test
    void correccionesBajasYHistorialRespetanTransaccionalidadYBloqueoPesimista() throws NoSuchMethodException {
        Method correccionMethod = InventarioService.class.getMethod(
                "registrarCorreccion",
                CorreccionInventarioRequest.class,
                AuthenticatedUser.class
        );
        Transactional txCorreccion = correccionMethod.getAnnotation(Transactional.class);
        assertThat(txCorreccion).isNotNull();
        assertThat(txCorreccion.readOnly()).isFalse();

        Method bajaMethod = InventarioService.class.getMethod(
                "registrarBajaDano",
                BajaDanoInventarioRequest.class,
                AuthenticatedUser.class
        );
        Transactional txBaja = bajaMethod.getAnnotation(Transactional.class);
        assertThat(txBaja).isNotNull();
        assertThat(txBaja.readOnly()).isFalse();

        Method historialMethod = InventarioService.class.getMethod(
                "listarMovimientos",
                Long.class,
                TipoAjusteInventario.class,
                String.class,
                Integer.class
        );
        Transactional txHistorial = historialMethod.getAnnotation(Transactional.class);
        assertThat(txHistorial).isNotNull();
        assertThat(txHistorial.readOnly()).isTrue();
    }

    @Test
    void falloAlGuardarMovimientoEnCorreccionYBajaPropagaExcepcionParaRollbackAtomico() {
        Usuario encargado = new Usuario("inv1", "$2a$10$hash", "Encargado", RolUsuario.ENCARGADO_INVENTARIO, true);
        encargado.setId(2L);
        AuthenticatedUser principal = new AuthenticatedUser(2L, "inv1", "Encargado", RolUsuario.ENCARGADO_INVENTARIO, true);

        Categoria cat = new Categoria("Hogar", true);
        cat.setId(1L);
        Producto prod = new Producto(cat, "Ventilador", null, true);
        prod.setId(10L);
        VarianteProducto variante = new VarianteProducto(prod, "VENT-01", "Estándar", new BigDecimal("45.00"), new BigDecimal("38.00"), true);
        variante.setId(100L);
        variante.setStockFisico(10);
        variante.setStockReservado(2);

        when(usuarioRepository.findById(2L)).thenReturn(Optional.of(encargado));
        when(varianteRepository.findByIdForUpdate(100L)).thenReturn(Optional.of(variante));
        when(varianteRepository.save(any(VarianteProducto.class))).thenAnswer(inv -> inv.getArgument(0));
        when(ajusteInventarioRepository.save(any(AjusteInventario.class)))
                .thenThrow(new DataIntegrityViolationException("Fallo simulado al registrar ajuste"));

        InventarioService service = new InventarioService(varianteRepository, ajusteInventarioRepository, usuarioRepository);

        assertThatThrownBy(() -> service.registrarCorreccion(
                new CorreccionInventarioRequest(100L, 12, "Conteo físico con error simulado"),
                principal
        )).isInstanceOf(DataIntegrityViolationException.class);

        variante.setStockFisico(10);
        assertThatThrownBy(() -> service.registrarBajaDano(
                new BajaDanoInventarioRequest(100L, 2, "Aspas dañadas con error simulado"),
                principal
        )).isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    void bajasConcurrentesBajoBloqueoDeFilaNoPierdenActualizacionesNiInvadenStockReservado() throws Exception {
        Usuario admin = new Usuario("admin", "$2a$10$hash", "Gerente", RolUsuario.ADMINISTRADOR, true);
        admin.setId(1L);
        Usuario inv = new Usuario("inv1", "$2a$10$hash", "Encargado", RolUsuario.ENCARGADO_INVENTARIO, true);
        inv.setId(2L);

        Categoria cat = new Categoria("Calzado", true);
        cat.setId(1L);
        Producto prod = new Producto(cat, "Zapato deportivo", null, true);
        prod.setId(10L);

        // 10 fisicos, 3 reservados -> solo 7 disponibles pueden darse de baja
        AtomicInteger dbStockFisico = new AtomicInteger(10);
        int dbStockReservado = 3;
        ReentrantLock rowLock = new ReentrantLock(true);
        AtomicLong movimientoSeq = new AtomicLong(1L);
        List<AjusteInventario> movimientosPersistidos = Collections.synchronizedList(new ArrayList<>());

        when(usuarioRepository.findById(1L)).thenReturn(Optional.of(admin));
        when(usuarioRepository.findById(2L)).thenReturn(Optional.of(inv));

        when(varianteRepository.findByIdForUpdate(100L)).thenAnswer(invocation -> {
            rowLock.lock();
            VarianteProducto snapshot = new VarianteProducto(
                    prod, "ZAP-CONC-01", "Negro / Talla 39",
                    new BigDecimal("35.00"), new BigDecimal("28.00"), true
            );
            snapshot.setId(100L);
            snapshot.setStockFisico(dbStockFisico.get());
            snapshot.setStockReservado(dbStockReservado);
            return Optional.of(snapshot);
        });
        when(varianteRepository.save(any(VarianteProducto.class))).thenAnswer(invocation -> {
            VarianteProducto updated = invocation.getArgument(0);
            dbStockFisico.set(updated.getStockFisico());
            return updated;
        });
        when(ajusteInventarioRepository.save(any(AjusteInventario.class))).thenAnswer(invocation -> {
            AjusteInventario ajuste = invocation.getArgument(0);
            ajuste.setId(movimientoSeq.getAndIncrement());
            ajuste.setFecha(OffsetDateTime.now());
            movimientosPersistidos.add(ajuste);
            return ajuste;
        });

        InventarioService service = new InventarioService(varianteRepository, ajusteInventarioRepository, usuarioRepository);
        AuthenticatedUser adminPrincipal = new AuthenticatedUser(1L, "admin", "Gerente", RolUsuario.ADMINISTRADOR, true);
        AuthenticatedUser invPrincipal = new AuthenticatedUser(2L, "inv1", "Encargado", RolUsuario.ENCARGADO_INVENTARIO, true);

        int threads = 10;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch startGate = new CountDownLatch(1);
        AtomicInteger exitosas = new AtomicInteger(0);
        AtomicInteger rechazadasPorDisponible = new AtomicInteger(0);
        List<Future<?>> futures = new ArrayList<>();

        for (int i = 0; i < threads; i++) {
            AuthenticatedUser actor = (i % 2 == 0) ? adminPrincipal : invPrincipal;
            int idx = i;
            futures.add(pool.submit(() -> {
                startGate.await();
                try {
                    MovimientoInventarioResponse res = service.registrarBajaDano(
                            new BajaDanoInventarioRequest(100L, 1, "Daño concurrente #" + idx),
                            actor
                    );
                    assertThat(res.cantidadAjuste()).isEqualTo(-1);
                    assertThat(res.stockNuevo()).isGreaterThanOrEqualTo(dbStockReservado);
                    exitosas.incrementAndGet();
                } catch (BusinessValidationException ex) {
                    assertThat(ex.getMessage()).contains("stock disponible");
                    rechazadasPorDisponible.incrementAndGet();
                } finally {
                    // Simula liberacion del bloqueo de fila al finalizar la transaccion (commit o rollback)
                    if (rowLock.isHeldByCurrentThread()) {
                        rowLock.unlock();
                    }
                }
                return null;
            }));
        }

        startGate.countDown();
        for (Future<?> future : futures) {
            future.get();
        }
        pool.shutdown();

        assertThat(exitosas.get()).isEqualTo(7);
        assertThat(rechazadasPorDisponible.get()).isEqualTo(3);
        assertThat(dbStockFisico.get()).isEqualTo(3);
        assertThat(movimientosPersistidos).hasSize(7);
        for (int i = 0; i < movimientosPersistidos.size(); i++) {
            AjusteInventario m = movimientosPersistidos.get(i);
            assertThat(m.getTipoAjuste()).isEqualTo(TipoAjusteInventario.BAJA_DANO);
            assertThat(m.getCantidadAjuste()).isEqualTo(-1);
            assertThat(m.getStockAnterior()).isEqualTo(10 - i);
            assertThat(m.getStockNuevo()).isEqualTo(10 - (i + 1));
        }
    }

    @Test
    void operacionesMixtasConcurrentesEntradasYBajasMantienenIntegridadDeStock() throws Exception {
        Usuario admin = new Usuario("admin", "$2a$10$hash", "Gerente", RolUsuario.ADMINISTRADOR, true);
        admin.setId(1L);
        Usuario inv = new Usuario("inv1", "$2a$10$hash", "Encargado", RolUsuario.ENCARGADO_INVENTARIO, true);
        inv.setId(2L);

        Categoria cat = new Categoria("Accesorios", true);
        cat.setId(1L);
        Producto prod = new Producto(cat, "Mochila", null, true);
        prod.setId(10L);

        AtomicInteger dbStockFisico = new AtomicInteger(20);
        int dbStockReservado = 4;
        ReentrantLock rowLock = new ReentrantLock(true);
        AtomicLong movimientoSeq = new AtomicLong(1L);
        List<AjusteInventario> movimientosPersistidos = Collections.synchronizedList(new ArrayList<>());

        when(usuarioRepository.findById(1L)).thenReturn(Optional.of(admin));
        when(usuarioRepository.findById(2L)).thenReturn(Optional.of(inv));

        when(varianteRepository.findByIdForUpdate(100L)).thenAnswer(invocation -> {
            rowLock.lock();
            VarianteProducto snapshot = new VarianteProducto(
                    prod, "MOC-01", "Estándar",
                    new BigDecimal("25.00"), new BigDecimal("20.00"), true
            );
            snapshot.setId(100L);
            snapshot.setStockFisico(dbStockFisico.get());
            snapshot.setStockReservado(dbStockReservado);
            return Optional.of(snapshot);
        });
        when(varianteRepository.save(any(VarianteProducto.class))).thenAnswer(invocation -> {
            VarianteProducto updated = invocation.getArgument(0);
            dbStockFisico.set(updated.getStockFisico());
            return updated;
        });
        when(ajusteInventarioRepository.save(any(AjusteInventario.class))).thenAnswer(invocation -> {
            AjusteInventario ajuste = invocation.getArgument(0);
            ajuste.setId(movimientoSeq.getAndIncrement());
            ajuste.setFecha(OffsetDateTime.now());
            movimientosPersistidos.add(ajuste);
            return ajuste;
        });

        InventarioService service = new InventarioService(varianteRepository, ajusteInventarioRepository, usuarioRepository);
        AuthenticatedUser adminPrincipal = new AuthenticatedUser(1L, "admin", "Gerente", RolUsuario.ADMINISTRADOR, true);
        AuthenticatedUser invPrincipal = new AuthenticatedUser(2L, "inv1", "Encargado", RolUsuario.ENCARGADO_INVENTARIO, true);

        // 5 entradas (+2 c/u = +10) y 5 bajas (-1 c/u = -5) en paralelo -> 20 + 10 - 5 = 25
        int threads = 10;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch startGate = new CountDownLatch(1);
        List<Future<?>> futures = new ArrayList<>();

        for (int i = 0; i < threads; i++) {
            int idx = i;
            futures.add(pool.submit(() -> {
                startGate.await();
                try {
                    if (idx % 2 == 0) {
                        service.registrarEntrada(
                                new EntradaInventarioRequest(100L, 2, "Reposición #" + idx),
                                invPrincipal
                        );
                    } else {
                        service.registrarBajaDano(
                                new BajaDanoInventarioRequest(100L, 1, "Cierre dañado #" + idx),
                                adminPrincipal
                        );
                    }
                } finally {
                    if (rowLock.isHeldByCurrentThread()) {
                        rowLock.unlock();
                    }
                }
                return null;
            }));
        }

        startGate.countDown();
        for (Future<?> future : futures) {
            future.get();
        }
        pool.shutdown();

        assertThat(dbStockFisico.get()).isEqualTo(25);
        assertThat(movimientosPersistidos).hasSize(10);

        int expectedPrev = 20;
        for (AjusteInventario m : movimientosPersistidos) {
            assertThat(m.getStockAnterior()).isEqualTo(expectedPrev);
            assertThat(m.getStockNuevo()).isEqualTo(expectedPrev + m.getCantidadAjuste());
            expectedPrev = m.getStockNuevo();
        }
        assertThat(expectedPrev).isEqualTo(25);
    }
}

