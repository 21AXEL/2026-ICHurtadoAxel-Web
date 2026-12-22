package com.comercialpos.service;

import com.comercialpos.domain.entity.ArqueoDenominacion;
import com.comercialpos.domain.entity.EstadoCuadreCaja;
import com.comercialpos.domain.entity.EstadoSesionCaja;
import com.comercialpos.domain.entity.MedioPago;
import com.comercialpos.domain.entity.MovimientoCaja;
import com.comercialpos.domain.entity.OrigenMovimientoCaja;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.SesionCaja;
import com.comercialpos.domain.entity.TipoMonedaArqueo;
import com.comercialpos.domain.entity.TipoMovimientoCaja;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.dto.caja.AbrirCajaRequest;
import com.comercialpos.dto.caja.CerrarCajaRequest;
import com.comercialpos.dto.caja.DenominacionArqueoRequest;
import com.comercialpos.dto.caja.DetalleSesionCajaResponse;
import com.comercialpos.dto.caja.SesionCajaResponse;
import com.comercialpos.exception.BusinessConflictException;
import com.comercialpos.repository.ArqueoDenominacionRepository;
import com.comercialpos.repository.MovimientoCajaRepository;
import com.comercialpos.repository.SesionCajaRepository;
import com.comercialpos.repository.UsuarioRepository;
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
import java.util.Map;
import java.util.Optional;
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
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class CajaConcurrencyAndTransactionTest {

    @Mock
    private SesionCajaRepository sesionCajaRepository;

    @Mock
    private UsuarioRepository usuarioRepository;

    @Mock
    private MovimientoCajaRepository movimientoCajaRepository;

    @Mock
    private ArqueoDenominacionRepository arqueoDenominacionRepository;

    private CajaService createService() {
        return new CajaService(
                sesionCajaRepository,
                usuarioRepository,
                movimientoCajaRepository,
                arqueoDenominacionRepository
        );
    }

    @Test
    void abrirCajaEsTransaccionalYBloqueaUsuarioConPessimisticWrite() throws NoSuchMethodException {
        Method abrirMethod = CajaService.class.getMethod(
                "abrirCaja",
                AbrirCajaRequest.class,
                AuthenticatedUser.class
        );
        Transactional txAbrir = abrirMethod.getAnnotation(Transactional.class);
        assertThat(txAbrir).isNotNull();
        assertThat(txAbrir.readOnly()).isFalse();

        Method actualMethod = CajaService.class.getMethod(
                "obtenerCajaActual",
                AuthenticatedUser.class
        );
        Transactional txActual = actualMethod.getAnnotation(Transactional.class);
        assertThat(txActual).isNotNull();
        assertThat(txActual.readOnly()).isTrue();

        Method lockMethod = UsuarioRepository.class.getMethod("findByIdForUpdate", Long.class);
        Lock lock = lockMethod.getAnnotation(Lock.class);
        assertThat(lock).isNotNull();
        assertThat(lock.value()).isEqualTo(LockModeType.PESSIMISTIC_WRITE);

        Method cerrarMethod = CajaService.class.getMethod(
                "cerrarCaja",
                CerrarCajaRequest.class,
                AuthenticatedUser.class
        );
        Transactional txCerrar = cerrarMethod.getAnnotation(Transactional.class);
        assertThat(txCerrar).isNotNull();
        assertThat(txCerrar.readOnly()).isFalse();

        Method lockSesion = SesionCajaRepository.class.getMethod("findOpenByUsuarioIdForUpdate", Long.class);
        Lock sesionLock = lockSesion.getAnnotation(Lock.class);
        assertThat(sesionLock).isNotNull();
        assertThat(sesionLock.value()).isEqualTo(LockModeType.PESSIMISTIC_WRITE);
    }

    @Test
    void falloDePersistenciaPropagaExcepcionParaRollbackYViolacionDeIndiceUnicoTraduceA409() {
        Usuario cajero = new Usuario("cajero1", "$2a$10$hash", "Esmeralda Cajera", RolUsuario.CAJERO, true);
        cajero.setId(3L);
        AuthenticatedUser principal = new AuthenticatedUser(3L, "cajero1", "Esmeralda Cajera", RolUsuario.CAJERO, true);

        when(usuarioRepository.findByIdForUpdate(3L)).thenReturn(Optional.of(cajero));
        when(sesionCajaRepository.existsByUsuarioIdAndEstado(3L, EstadoSesionCaja.ABIERTA)).thenReturn(false);

        // 1. Fallo generico de persistencia -> propaga excepcion para rollback atomico
        when(sesionCajaRepository.saveAndFlush(any(SesionCaja.class)))
                .thenThrow(new DataIntegrityViolationException("Error genérico de persistencia simulado"));

        CajaService service = createService();
        assertThatThrownBy(() -> service.abrirCaja(new AbrirCajaRequest(new BigDecimal("25.00")), principal))
                .isInstanceOf(DataIntegrityViolationException.class);

        // 2. Colision del indice unico parcial uq_sesion_caja_abierta_usuario -> BusinessConflictException (409)
        when(sesionCajaRepository.saveAndFlush(any(SesionCaja.class)))
                .thenThrow(new DataIntegrityViolationException(
                        "duplicate key value violates unique constraint \"uq_sesion_caja_abierta_usuario\""
                ));

        assertThatThrownBy(() -> service.abrirCaja(new AbrirCajaRequest(new BigDecimal("25.00")), principal))
                .isInstanceOf(BusinessConflictException.class)
                .hasMessageContaining("sesión de caja abierta");
    }

    @Test
    void aperturasConcurrentesDelMismoCajeroSoloPermitenUnaSesionAbierta() throws Exception {
        Usuario cajero = new Usuario("cajero1", "$2a$10$hash", "Esmeralda Cajera", RolUsuario.CAJERO, true);
        cajero.setId(3L);
        AuthenticatedUser principal = new AuthenticatedUser(3L, "cajero1", "Esmeralda Cajera", RolUsuario.CAJERO, true);

        ReentrantLock userRowLock = new ReentrantLock(true);
        AtomicLong idSeq = new AtomicLong(1L);
        List<SesionCaja> sesionesAbiertas = Collections.synchronizedList(new ArrayList<>());

        when(usuarioRepository.findByIdForUpdate(3L)).thenAnswer(inv -> {
            userRowLock.lock();
            return Optional.of(cajero);
        });
        when(sesionCajaRepository.existsByUsuarioIdAndEstado(3L, EstadoSesionCaja.ABIERTA))
                .thenAnswer(inv -> !sesionesAbiertas.isEmpty());
        when(sesionCajaRepository.saveAndFlush(any(SesionCaja.class))).thenAnswer(inv -> {
            SesionCaja s = inv.getArgument(0);
            s.setId(idSeq.getAndIncrement());
            s.setFechaApertura(OffsetDateTime.now());
            sesionesAbiertas.add(s);
            return s;
        });

        CajaService service = createService();

        int threads = 8;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch startGate = new CountDownLatch(1);
        AtomicInteger exitosas = new AtomicInteger(0);
        AtomicInteger conflictos = new AtomicInteger(0);
        List<Future<?>> futures = new ArrayList<>();

        for (int i = 0; i < threads; i++) {
            int idx = i;
            futures.add(pool.submit(() -> {
                startGate.await();
                try {
                    SesionCajaResponse res = service.abrirCaja(
                            new AbrirCajaRequest(new BigDecimal("30.00").add(BigDecimal.valueOf(idx))),
                            principal
                    );
                    assertThat(res.estado()).isEqualTo(EstadoSesionCaja.ABIERTA);
                    assertThat(res.usuarioId()).isEqualTo(3L);
                    exitosas.incrementAndGet();
                } catch (BusinessConflictException ex) {
                    conflictos.incrementAndGet();
                } finally {
                    if (userRowLock.isHeldByCurrentThread()) {
                        userRowLock.unlock();
                    }
                }
                return null;
            }));
        }

        startGate.countDown();
        for (Future<?> f : futures) {
            f.get();
        }
        pool.shutdown();

        assertThat(exitosas.get()).isEqualTo(1);
        assertThat(conflictos.get()).isEqualTo(7);
        assertThat(sesionesAbiertas).hasSize(1);
    }

    @Test
    void dosCajerosAbrenSusTurnosSimultaneamenteSinBloqueoMutuo() throws Exception {
        Usuario cajero1 = new Usuario("cajero1", "$2a$10$hash", "Esmeralda Cajera", RolUsuario.CAJERO, true);
        cajero1.setId(3L);
        Usuario cajero2 = new Usuario("cajero2", "$2a$10$hash", "Carlos Cajero", RolUsuario.CAJERO, true);
        cajero2.setId(4L);

        Map<Long, ReentrantLock> locksByUser = new ConcurrentHashMap<>();
        locksByUser.put(3L, new ReentrantLock(true));
        locksByUser.put(4L, new ReentrantLock(true));
        Map<Long, SesionCaja> openByUser = new ConcurrentHashMap<>();
        AtomicLong idSeq = new AtomicLong(10L);

        when(usuarioRepository.findByIdForUpdate(3L)).thenAnswer(inv -> {
            locksByUser.get(3L).lock();
            return Optional.of(cajero1);
        });
        when(usuarioRepository.findByIdForUpdate(4L)).thenAnswer(inv -> {
            locksByUser.get(4L).lock();
            return Optional.of(cajero2);
        });
        when(sesionCajaRepository.existsByUsuarioIdAndEstado(3L, EstadoSesionCaja.ABIERTA))
                .thenAnswer(inv -> openByUser.containsKey(3L));
        when(sesionCajaRepository.existsByUsuarioIdAndEstado(4L, EstadoSesionCaja.ABIERTA))
                .thenAnswer(inv -> openByUser.containsKey(4L));
        when(sesionCajaRepository.saveAndFlush(any(SesionCaja.class))).thenAnswer(inv -> {
            SesionCaja s = inv.getArgument(0);
            s.setId(idSeq.getAndIncrement());
            s.setFechaApertura(OffsetDateTime.now());
            openByUser.put(s.getUsuario().getId(), s);
            return s;
        });

        CajaService service = createService();
        AuthenticatedUser p1 = new AuthenticatedUser(3L, "cajero1", "Esmeralda Cajera", RolUsuario.CAJERO, true);
        AuthenticatedUser p2 = new AuthenticatedUser(4L, "cajero2", "Carlos Cajero", RolUsuario.CAJERO, true);

        ExecutorService pool = Executors.newFixedThreadPool(2);
        CountDownLatch gate = new CountDownLatch(1);

        Future<SesionCajaResponse> f1 = pool.submit(() -> {
            gate.await();
            try {
                return service.abrirCaja(new AbrirCajaRequest(new BigDecimal("40.00")), p1);
            } finally {
                if (locksByUser.get(3L).isHeldByCurrentThread()) locksByUser.get(3L).unlock();
            }
        });
        Future<SesionCajaResponse> f2 = pool.submit(() -> {
            gate.await();
            try {
                return service.abrirCaja(new AbrirCajaRequest(new BigDecimal("60.00")), p2);
            } finally {
                if (locksByUser.get(4L).isHeldByCurrentThread()) locksByUser.get(4L).unlock();
            }
        });

        gate.countDown();
        SesionCajaResponse r1 = f1.get();
        SesionCajaResponse r2 = f2.get();
        pool.shutdown();

        assertThat(r1.usuarioId()).isEqualTo(3L);
        assertThat(r1.montoInicial()).isEqualByComparingTo("40.00");
        assertThat(r2.usuarioId()).isEqualTo(4L);
        assertThat(r2.montoInicial()).isEqualByComparingTo("60.00");
        assertThat(openByUser).hasSize(2);
    }

    @Test
    void falloAlPersistirArqueoPropagaExcepcionParaRollbackAtomico() {
        Usuario cajero = new Usuario("cajero1", "$2a$10$hash", "Esmeralda Cajera", RolUsuario.CAJERO, true);
        cajero.setId(3L);
        AuthenticatedUser principal = new AuthenticatedUser(3L, "cajero1", "Esmeralda Cajera", RolUsuario.CAJERO, true);

        SesionCaja sesion = new SesionCaja(cajero, new BigDecimal("50.00"));
        sesion.setId(1L);
        sesion.setEstado(EstadoSesionCaja.ABIERTA);

        when(usuarioRepository.findById(3L)).thenReturn(Optional.of(cajero));
        when(sesionCajaRepository.findOpenByUsuarioIdForUpdate(3L)).thenReturn(Optional.of(sesion));
        when(arqueoDenominacionRepository.existsBySesionCajaId(1L)).thenReturn(false);
        when(movimientoCajaRepository.findBySesionCajaIdOrderByFechaAscIdAsc(1L)).thenReturn(Collections.emptyList());
        when(arqueoDenominacionRepository.saveAllAndFlush(any()))
                .thenThrow(new DataIntegrityViolationException("Error simulado al persistir arqueo"));

        CajaService service = createService();
        CerrarCajaRequest req = new CerrarCajaRequest(
                List.of(new DenominacionArqueoRequest(TipoMonedaArqueo.BILLETE, new BigDecimal("50.00"), 1)),
                "Cierre prueba rollback"
        );
        assertThatThrownBy(() -> service.cerrarCaja(req, principal))
                .isInstanceOf(DataIntegrityViolationException.class);
        assertThat(sesion.getEstado()).isEqualTo(EstadoSesionCaja.ABIERTA);
    }

    @Test
    void cierresConcurrentesDuplicadosSoloPermitenUnCierre() throws Exception {
        Usuario cajero = new Usuario("cajero1", "$2a$10$hash", "Esmeralda Cajera", RolUsuario.CAJERO, true);
        cajero.setId(3L);
        AuthenticatedUser principal = new AuthenticatedUser(3L, "cajero1", "Esmeralda Cajera", RolUsuario.CAJERO, true);

        SesionCaja sesion = new SesionCaja(cajero, new BigDecimal("50.00"));
        sesion.setId(1L);
        sesion.setEstado(EstadoSesionCaja.ABIERTA);

        ReentrantLock sessionRowLock = new ReentrantLock(true);
        MovimientoCaja venta50 = new MovimientoCaja();
        venta50.setId(1L);
        venta50.setSesionCaja(sesion);
        venta50.setUsuario(cajero);
        venta50.setTipoMovimiento(TipoMovimientoCaja.INGRESO);
        venta50.setOrigen(OrigenMovimientoCaja.VENTA);
        venta50.setMedioPago(MedioPago.EFECTIVO);
        venta50.setMonto(new BigDecimal("50.00"));
        venta50.setDescripcion("Venta VTA-000001");
        venta50.setFecha(OffsetDateTime.now());

        when(usuarioRepository.findById(3L)).thenReturn(Optional.of(cajero));
        when(arqueoDenominacionRepository.existsBySesionCajaId(1L)).thenReturn(false);
        when(sesionCajaRepository.findOpenByUsuarioIdForUpdate(3L)).thenAnswer(inv -> {
            sessionRowLock.lock();
            return sesion.getEstado() == EstadoSesionCaja.ABIERTA ? Optional.of(sesion) : Optional.empty();
        });
        when(movimientoCajaRepository.findBySesionCajaIdOrderByFechaAscIdAsc(1L)).thenReturn(List.of(venta50));
        when(arqueoDenominacionRepository.saveAllAndFlush(any())).thenAnswer(inv -> {
            List<ArqueoDenominacion> items = inv.getArgument(0);
            long id = 1L;
            for (ArqueoDenominacion item : items) {
                item.setId(id++);
            }
            return items;
        });
        when(sesionCajaRepository.saveAndFlush(any(SesionCaja.class))).thenAnswer(inv -> inv.getArgument(0));

        CajaService service = createService();
        CerrarCajaRequest reqCierre100 = new CerrarCajaRequest(
                List.of(new DenominacionArqueoRequest(TipoMonedaArqueo.BILLETE, new BigDecimal("100.00"), 1)),
                "Cierre concurrente"
        );

        int threads = 6;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch gate = new CountDownLatch(1);
        AtomicInteger cerradas = new AtomicInteger(0);
        AtomicInteger conflictos = new AtomicInteger(0);
        List<Future<?>> futures = new ArrayList<>();

        for (int i = 0; i < threads; i++) {
            futures.add(pool.submit(() -> {
                gate.await();
                try {
                    DetalleSesionCajaResponse res = service.cerrarCaja(reqCierre100, principal);
                    assertThat(res.sesion().estado()).isEqualTo(EstadoSesionCaja.CERRADA);
                    assertThat(res.resultadoCuadre()).isEqualTo(EstadoCuadreCaja.CUADRADA);
                    cerradas.incrementAndGet();
                } catch (BusinessConflictException ex) {
                    conflictos.incrementAndGet();
                } finally {
                    if (sessionRowLock.isHeldByCurrentThread()) {
                        sessionRowLock.unlock();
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

        assertThat(cerradas.get()).isEqualTo(1);
        assertThat(conflictos.get()).isEqualTo(5);
        assertThat(sesion.getEstado()).isEqualTo(EstadoSesionCaja.CERRADA);
        assertThat(sesion.getTotalEfectivoEsperado()).isEqualByComparingTo("100.00");
        assertThat(sesion.getDiferenciaEfectivo()).isEqualByComparingTo("0.00");
    }
}

