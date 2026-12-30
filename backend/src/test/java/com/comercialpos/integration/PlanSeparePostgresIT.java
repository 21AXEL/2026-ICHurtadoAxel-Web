package com.comercialpos.integration;

import com.comercialpos.ComercialPosApplication;
import com.comercialpos.domain.entity.Categoria;
import com.comercialpos.domain.entity.EstadoPlanSepare;
import com.comercialpos.domain.entity.Producto;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.TarifaAplicada;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.domain.entity.VarianteProducto;
import com.comercialpos.dto.caja.AbrirCajaRequest;
import com.comercialpos.dto.caja.CerrarCajaRequest;
import com.comercialpos.dto.caja.DenominacionArqueoRequest;
import com.comercialpos.dto.caja.DetalleSesionCajaResponse;
import com.comercialpos.dto.cliente.ClienteResponse;
import com.comercialpos.dto.cliente.CrearClienteRequest;
import com.comercialpos.dto.plansepare.AbonoRegistroResultado;
import com.comercialpos.dto.plansepare.CrearPlanSepareRequest;
import com.comercialpos.dto.plansepare.PlanSepareRegistroResultado;
import com.comercialpos.dto.plansepare.PlanSepareResponse;
import com.comercialpos.dto.plansepare.RegistrarAbonoPlanSepareRequest;
import com.comercialpos.dto.venta.ItemVentaRequest;
import com.comercialpos.exception.BusinessConflictException;
import com.comercialpos.repository.AbonoPlanSepareRepository;
import com.comercialpos.repository.CategoriaRepository;
import com.comercialpos.repository.MovimientoCajaRepository;
import com.comercialpos.repository.PlanSepareRepository;
import com.comercialpos.repository.ProductoRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.repository.VarianteProductoRepository;
import com.comercialpos.security.AuthenticatedUser;
import com.comercialpos.service.CajaService;
import com.comercialpos.service.ClienteService;
import com.comercialpos.service.PlanSepareService;
import com.comercialpos.domain.entity.TipoMonedaArqueo;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.math.BigDecimal;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Prueba de integracion real de Plan Separe contra una instancia PostgreSQL 17 aislada.
 * Verifica Flyway V1-V6, Hibernate ddl-auto=validate, reserva/entrega de stock,
 * concurrencia real con bloqueos FOR UPDATE, idempotencia persistente tras reinicio,
 * cuadre separado de caja (EFECTIVO vs TRANSFERENCIA vs TARJETA) y cero doble contabilizacion.
 */
@EnabledIfEnvironmentVariable(named = "TEST_PG_URL", matches = ".+")
class PlanSeparePostgresIT {

    private ConfigurableApplicationContext startContext() {
        String url = System.getenv("TEST_PG_URL");
        String user = System.getenv("TEST_PG_USER");
        String pass = System.getenv("TEST_PG_PASSWORD");

        return new SpringApplicationBuilder(ComercialPosApplication.class)
                .web(WebApplicationType.SERVLET)
                .run(
                        "--server.port=0",
                        "--server.address=127.0.0.1",
                        "--spring.datasource.url=" + url,
                        "--spring.datasource.username=" + user,
                        "--spring.datasource.password=" + pass,
                        "--spring.jpa.hibernate.ddl-auto=validate",
                        "--spring.flyway.enabled=true",
                        "--app.security.jwt.secret=Isolated_PG_IT_PlanSepare_Secret_Key_32B_9999!",
                        "--app.security.jwt.expiration-seconds=3600",
                        "--app.security.jwt.cookie-secure=false",
                        "--app.bootstrap.admin.username=",
                        "--app.bootstrap.admin.password="
                );
    }

    @Test
    void cicloCompletoConcurrenciaIdempotenciaCajaYReinicioEnPostgresReal() throws Exception {
        Long cajeroId;
        Long adminId;
        Long clienteId;
        Long var1Id;
        Long var2Id;
        Long planId;
        String keyCrearPlan = "pg-it-ps-create-0001";
        String keyAbonoEfectivo = "pg-it-ps-abono-ef-0001";
        String keyAbonoTransf = "pg-it-ps-abono-trf-0002";

        try (ConfigurableApplicationContext ctx1 = startContext()) {
            UsuarioRepository usuarioRepo = ctx1.getBean(UsuarioRepository.class);
            PasswordEncoder encoder = ctx1.getBean(PasswordEncoder.class);
            CategoriaRepository catRepo = ctx1.getBean(CategoriaRepository.class);
            ProductoRepository prodRepo = ctx1.getBean(ProductoRepository.class);
            VarianteProductoRepository varRepo = ctx1.getBean(VarianteProductoRepository.class);
            PlanSepareRepository planRepo = ctx1.getBean(PlanSepareRepository.class);
            AbonoPlanSepareRepository abonoRepo = ctx1.getBean(AbonoPlanSepareRepository.class);
            MovimientoCajaRepository movRepo = ctx1.getBean(MovimientoCajaRepository.class);
            ClienteService clienteService = ctx1.getBean(ClienteService.class);
            CajaService cajaService = ctx1.getBean(CajaService.class);
            PlanSepareService planService = ctx1.getBean(PlanSepareService.class);

            Usuario cajero = usuarioRepo.save(new Usuario("cajero_ps_it", encoder.encode("PassPs123!"), "Cajero PS", RolUsuario.CAJERO, true));
            Usuario admin = usuarioRepo.save(new Usuario("admin_ps_it", encoder.encode("PassPs123!"), "Admin PS", RolUsuario.ADMINISTRADOR, true));
            cajeroId = cajero.getId();
            adminId = admin.getId();

            AuthenticatedUser authCajero = new AuthenticatedUser(cajero.getId(), cajero.getUsername(), cajero.getNombreCompleto(), RolUsuario.CAJERO, true);
            AuthenticatedUser authAdmin = new AuthenticatedUser(admin.getId(), admin.getUsername(), admin.getNombreCompleto(), RolUsuario.ADMINISTRADOR, true);

            ClienteResponse cliente = clienteService.registrarCliente(
                    new CrearClienteRequest("0802223334", "María Elena Torres", "0994445556"),
                    authCajero
            );
            clienteId = cliente.id();

            Categoria cat = catRepo.save(new Categoria("Calzado PS", true));
            Producto prod = new Producto(cat, "Botín Urbano", "Producto de prueba PS", true);
            prod.setCantidadMinimaMayorista(3);
            prod = prodRepo.save(prod);

            VarianteProducto v1 = new VarianteProducto(prod, "BOT-NEG-39", "Talla 39", new BigDecimal("30.00"), new BigDecimal("25.00"), true);
            v1.setStockFisico(5);
            v1 = varRepo.save(v1);
            var1Id = v1.getId();

            VarianteProducto v2 = new VarianteProducto(prod, "BOT-NEG-40", "Talla 40", new BigDecimal("30.00"), new BigDecimal("25.00"), true);
            v2.setStockFisico(4);
            v2 = varRepo.save(v2);
            var2Id = v2.getId();

            // 1. Crear Plan Separe con 2x v1 + 1x v2 = 3 unidades -> MAYORISTA $25.00 => total $75.00
            CrearPlanSepareRequest createReq = new CrearPlanSepareRequest(
                    clienteId,
                    List.of(new ItemVentaRequest(var1Id, 2), new ItemVentaRequest(var2Id, 1)),
                    "AUTO",
                    new BigDecimal("75.00"),
                    "Reserva con regla mayorista"
            );
            PlanSepareRegistroResultado creado = planService.crearPlanSepare(createReq, keyCrearPlan, authCajero);
            assertThat(creado.idempotentReplay()).isFalse();
            assertThat(creado.plan().estado()).isEqualTo(EstadoPlanSepare.ACTIVO);
            assertThat(creado.plan().total()).isEqualByComparingTo("75.00");
            assertThat(creado.plan().saldoPendiente()).isEqualByComparingTo("75.00");
            assertThat(creado.plan().detalles()).allSatisfy(d -> assertThat(d.tarifaAplicada()).isEqualTo(TarifaAplicada.MAYORISTA));
            planId = creado.plan().id();

            // Stock fisico intacto, stock reservado incrementado
            VarianteProducto v1AfterReserve = varRepo.findById(var1Id).orElseThrow();
            VarianteProducto v2AfterReserve = varRepo.findById(var2Id).orElseThrow();
            assertThat(v1AfterReserve.getStockFisico()).isEqualTo(5);
            assertThat(v1AfterReserve.getStockReservado()).isEqualTo(2);
            assertThat(v1AfterReserve.getStockDisponible()).isEqualTo(3);
            assertThat(v2AfterReserve.getStockFisico()).isEqualTo(4);
            assertThat(v2AfterReserve.getStockReservado()).isEqualTo(1);
            assertThat(v2AfterReserve.getStockDisponible()).isEqualTo(3);

            // 2. Carrera concurrente sobre el stock restante de v1 (quedan 3 disponibles; 2 hilos piden 2 c/u)
            ExecutorService pool = Executors.newFixedThreadPool(2);
            try {
                CountDownLatch startReserveRace = new CountDownLatch(1);
                Future<Boolean> r1 = pool.submit(() -> {
                    startReserveRace.await();
                    try {
                        planService.crearPlanSepare(
                                new CrearPlanSepareRequest(clienteId, List.of(new ItemVentaRequest(var1Id, 2)), "AUTO", null, null),
                                "pg-it-ps-race-1",
                                authCajero
                        );
                        return true;
                    } catch (BusinessConflictException ex) {
                        return false;
                    }
                });
                Future<Boolean> r2 = pool.submit(() -> {
                    startReserveRace.await();
                    try {
                        planService.crearPlanSepare(
                                new CrearPlanSepareRequest(clienteId, List.of(new ItemVentaRequest(var1Id, 2)), "AUTO", null, null),
                                "pg-it-ps-race-2",
                                authAdmin
                        );
                        return true;
                    } catch (BusinessConflictException ex) {
                        return false;
                    }
                });
                startReserveRace.countDown();
                boolean res1 = r1.get();
                boolean res2 = r2.get();
                assertThat(res1 ^ res2).as("Exactamente una reserva concurrente debe ganar y la otra hacer rollback").isTrue();
                assertThat(varRepo.findById(var1Id).orElseThrow().getStockReservado()).isEqualTo(4); // 2 + 2
                assertThat(varRepo.findById(var1Id).orElseThrow().getStockDisponible()).isEqualTo(1);

                // 3. Abrir caja del cajero ($50.00) y ejecutar doble clic concurrente en abono EFECTIVO ($25.00)
                cajaService.abrirCaja(new AbrirCajaRequest(new BigDecimal("50.00")), authCajero);

                RegistrarAbonoPlanSepareRequest abonoEfReq = new RegistrarAbonoPlanSepareRequest(
                        new BigDecimal("25.00"), "EFECTIVO", new BigDecimal("30.00"), null
                );
                CountDownLatch startIdempAbono = new CountDownLatch(1);
                Future<AbonoRegistroResultado> a1 = pool.submit(() -> {
                    startIdempAbono.await();
                    return planService.registrarAbono(planId, abonoEfReq, keyAbonoEfectivo, authCajero);
                });
                Future<AbonoRegistroResultado> a2 = pool.submit(() -> {
                    startIdempAbono.await();
                    return planService.registrarAbono(planId, abonoEfReq, keyAbonoEfectivo, authCajero);
                });
                startIdempAbono.countDown();
                AbonoRegistroResultado ar1 = a1.get();
                AbonoRegistroResultado ar2 = a2.get();
                assertThat(ar1.resultado().abono().id()).isEqualTo(ar2.resultado().abono().id());
                assertThat(ar1.idempotentReplay() ^ ar2.idempotentReplay()).isTrue();
                assertThat(abonoRepo.findByPlanSepareIdOrderByFechaAscIdAsc(planId)).hasSize(1);
                assertThat(planRepo.findById(planId).orElseThrow().getSaldoPendiente()).isEqualByComparingTo("50.00");

                // 4. Abono por TRANSFERENCIA ($20.00) -> saldo $30.00
                AbonoRegistroResultado trfRes = planService.registrarAbono(
                        planId,
                        new RegistrarAbonoPlanSepareRequest(new BigDecimal("20.00"), "TRANSFERENCIA", null, "PICHINCHA-778899"),
                        keyAbonoTransf,
                        authCajero
                );
                assertThat(trfRes.resultado().plan().saldoPendiente()).isEqualByComparingTo("30.00");
                assertThat(trfRes.resultado().plan().estado()).isEqualTo(EstadoPlanSepare.ACTIVO);

                // Entrega rechazada mientras saldo > 0
                assertThatThrownBy(() -> planService.entregarPlanSepare(planId, authCajero))
                        .isInstanceOf(BusinessConflictException.class);

                // 5. Dos hilos con claves DISTINTAS intentando pagar el saldo final ($30.00) con TARJETA simultaneamente
                RegistrarAbonoPlanSepareRequest abonoFinalReq = new RegistrarAbonoPlanSepareRequest(
                        new BigDecimal("30.00"), "TARJETA", null, "POS-AUTH-5544"
                );
                CountDownLatch startOverpayRace = new CountDownLatch(1);
                Future<Boolean> p1 = pool.submit(() -> {
                    startOverpayRace.await();
                    try {
                        planService.registrarAbono(planId, abonoFinalReq, "pg-it-ps-final-1", authCajero);
                        return true;
                    } catch (BusinessConflictException ex) {
                        return false;
                    }
                });
                Future<Boolean> p2 = pool.submit(() -> {
                    startOverpayRace.await();
                    try {
                        planService.registrarAbono(planId, abonoFinalReq, "pg-it-ps-final-2", authCajero);
                        return true;
                    } catch (BusinessConflictException ex) {
                        return false;
                    }
                });
                startOverpayRace.countDown();
                assertThat(p1.get() ^ p2.get()).as("Solo un abono final debe completar el plan").isTrue();

                PlanSepareResponse planPagado = planService.obtenerPlanPorId(planId, authCajero);
                assertThat(planPagado.estado()).isEqualTo(EstadoPlanSepare.PAGADO);
                assertThat(planPagado.saldoPendiente()).isEqualByComparingTo("0.00");
                assertThat(planPagado.totalAbonado()).isEqualByComparingTo("75.00");
                assertThat(planPagado.completamentePagado()).isTrue();
                assertThat(planPagado.listoParaEntrega()).isTrue();
                assertThat(planPagado.abonos()).hasSize(3);

                // 6. Verificar resumen financiero de caja: $50 inicial + $25 abono EFECTIVO = $75 efectivo esperado;
                //    $20 transferencia y $30 tarjeta separados (NO contaminan efectivo esperado)
                DetalleSesionCajaResponse resumenCaja = cajaService.obtenerResumenCajaActual(authCajero);
                assertThat(resumenCaja.resumenFinanciero().totalAbonosEfectivo()).isEqualByComparingTo("25.00");
                assertThat(resumenCaja.resumenFinanciero().totalAbonosTransferencia()).isEqualByComparingTo("20.00");
                assertThat(resumenCaja.resumenFinanciero().totalAbonosTarjeta()).isEqualByComparingTo("30.00");
                assertThat(resumenCaja.resumenFinanciero().totalEfectivoEsperado()).isEqualByComparingTo("75.00");
                assertThat(resumenCaja.resumenFinanciero().totalTransferencias()).isEqualByComparingTo("20.00");
                assertThat(resumenCaja.resumenFinanciero().totalTarjetas()).isEqualByComparingTo("30.00");

                long movsAntesEntrega = movRepo.count();

                // 7. Dos hilos simultaneos intentando entregar la mercancia -> exactamente uno entrega
                CountDownLatch startDeliveryRace = new CountDownLatch(1);
                Future<Boolean> d1 = pool.submit(() -> {
                    startDeliveryRace.await();
                    try {
                        planService.entregarPlanSepare(planId, authCajero);
                        return true;
                    } catch (BusinessConflictException ex) {
                        return false;
                    }
                });
                Future<Boolean> d2 = pool.submit(() -> {
                    startDeliveryRace.await();
                    try {
                        planService.entregarPlanSepare(planId, authAdmin);
                        return true;
                    } catch (BusinessConflictException ex) {
                        return false;
                    }
                });
                startDeliveryRace.countDown();
                assertThat(d1.get() ^ d2.get()).as("Exactamente una entrega concurrente debe completarse").isTrue();

                // Verificar stock fisico y reservado descontados exactamente una vez y cero movimientos financieros nuevos
                VarianteProducto v1AfterDeliv = varRepo.findById(var1Id).orElseThrow();
                VarianteProducto v2AfterDeliv = varRepo.findById(var2Id).orElseThrow();
                assertThat(v1AfterDeliv.getStockFisico()).isEqualTo(3);   // 5 - 2 (2 siguen reservados del otro plan)
                assertThat(v1AfterDeliv.getStockReservado()).isEqualTo(2); // 4 - 2
                assertThat(v1AfterDeliv.getStockDisponible()).isEqualTo(1);
                assertThat(v2AfterDeliv.getStockFisico()).isEqualTo(3);   // 4 - 1
                assertThat(v2AfterDeliv.getStockReservado()).isEqualTo(0); // 1 - 1
                assertThat(v2AfterDeliv.getStockDisponible()).isEqualTo(3);
                assertThat(movRepo.count()).isEqualTo(movsAntesEntrega);

                // Cerrar caja cuadrada con $75.00 en efectivo (1x50 + 1x20 + 1x5)
                cajaService.cerrarCaja(
                        new CerrarCajaRequest(
                                List.of(
                                        new DenominacionArqueoRequest(TipoMonedaArqueo.BILLETE, new BigDecimal("50.00"), 1),
                                        new DenominacionArqueoRequest(TipoMonedaArqueo.BILLETE, new BigDecimal("20.00"), 1),
                                        new DenominacionArqueoRequest(TipoMonedaArqueo.BILLETE, new BigDecimal("5.00"), 1)
                                ),
                                "Cierre IT Plan Separe"
                        ),
                        authCajero
                );
            } finally {
                pool.shutdownNow();
            }
        }

        // =====================================================================
        // CONTEXTO SPRING #2 (REINICIO COMPLETO CON CAJA CERRADA Y PLAN ENTREGADO)
        // =====================================================================
        try (ConfigurableApplicationContext ctx2 = startContext()) {
            PlanSepareService planService2 = ctx2.getBean(PlanSepareService.class);
            AuthenticatedUser authCajero2 = new AuthenticatedUser(cajeroId, "cajero_ps_it", "Cajero PS", RolUsuario.CAJERO, true);

            // Reintento de creacion tras reinicio -> replay sin nueva reserva
            PlanSepareRegistroResultado replayCreate = planService2.crearPlanSepare(
                    new CrearPlanSepareRequest(
                            clienteId,
                            List.of(new ItemVentaRequest(var1Id, 2), new ItemVentaRequest(var2Id, 1)),
                            "AUTO",
                            new BigDecimal("75.00"),
                            "Reserva con regla mayorista"
                    ),
                    keyCrearPlan,
                    authCajero2
            );
            assertThat(replayCreate.idempotentReplay()).isTrue();
            assertThat(replayCreate.plan().id()).isEqualTo(planId);
            assertThat(replayCreate.plan().estado()).isEqualTo(EstadoPlanSepare.ENTREGADO);

            // Reintento de abono tras reinicio (con caja cerrada y plan ya ENTREGADO) -> replay limpio
            AbonoRegistroResultado replayAbono = planService2.registrarAbono(
                    planId,
                    new RegistrarAbonoPlanSepareRequest(new BigDecimal("20.00"), "TRANSFERENCIA", null, "PICHINCHA-778899"),
                    keyAbonoTransf,
                    authCajero2
            );
            assertThat(replayAbono.idempotentReplay()).isTrue();
            assertThat(replayAbono.resultado().abono().referenciaPago()).isEqualTo("PICHINCHA-778899");

            // Busqueda por identificacion y nombre del cliente
            assertThat(planService2.listarPlanes("0802223334", null, null, null, authCajero2)).hasSize(2);
            assertThat(planService2.listarPlanes("Torres", "ENTREGADO", null, null, authCajero2)).hasSize(1);
        }
    }
}

