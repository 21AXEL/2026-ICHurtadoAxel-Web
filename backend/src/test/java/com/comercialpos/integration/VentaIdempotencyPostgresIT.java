package com.comercialpos.integration;

import com.comercialpos.ComercialPosApplication;
import com.comercialpos.domain.entity.Categoria;
import com.comercialpos.domain.entity.EstadoSesionCaja;
import com.comercialpos.domain.entity.MedioPago;
import com.comercialpos.domain.entity.Producto;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.SesionCaja;
import com.comercialpos.domain.entity.TarifaAplicada;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.domain.entity.VarianteProducto;
import com.comercialpos.domain.entity.Venta;
import com.comercialpos.dto.caja.AbrirCajaRequest;
import com.comercialpos.dto.catalogo.ProductoRequest;
import com.comercialpos.dto.cliente.ClienteResponse;
import com.comercialpos.dto.cliente.CrearClienteRequest;
import com.comercialpos.dto.venta.CotizacionVentaResponse;
import com.comercialpos.dto.venta.CotizarVentaRequest;
import com.comercialpos.dto.venta.CrearVentaRequest;
import com.comercialpos.dto.venta.ItemVentaRequest;
import com.comercialpos.dto.venta.VentaRegistroResultado;
import com.comercialpos.exception.BusinessConflictException;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.repository.CategoriaRepository;
import com.comercialpos.repository.MovimientoCajaRepository;
import com.comercialpos.repository.ProductoRepository;
import com.comercialpos.repository.SesionCajaRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.repository.VarianteProductoRepository;
import com.comercialpos.repository.VentaRepository;
import com.comercialpos.security.AuthenticatedUser;
import com.comercialpos.service.CajaService;
import com.comercialpos.service.CatalogoService;
import com.comercialpos.service.ClienteService;
import com.comercialpos.service.VentaService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Prueba de integracion real contra una instancia PostgreSQL 17 aislada (nunca contra la base de desarrollo).
 * Verifica Flyway V1+V2+V3, Hibernate ddl-auto=validate, idempotencia persistente, concurrencia real,
 * rollback atomico y recuperacion tras reinicio completo del contexto Spring Boot (incluso con caja cerrada).
 */
@EnabledIfEnvironmentVariable(named = "TEST_PG_URL", matches = ".+")
class VentaIdempotencyPostgresIT {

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
                        "--app.security.jwt.secret=Isolated_PG_IT_JWT_Secret_Key_Min_32_Bytes_9999!",
                        "--app.security.jwt.expiration-seconds=3600",
                        "--app.security.jwt.cookie-secure=false",
                        "--app.bootstrap.admin.username=",
                        "--app.bootstrap.admin.password="
                );
    }

    @Test
    void idempotenciaPersistenteSobreviveReinicioConcurrenciaRollbackYCierreDeCajaEnPostgresReal() throws Exception {
        Long varianteId;
        Long cajero1Id;
        Long cajero2Id;
        Long sesion1Id;
        Long clienteRegistradoId;
        String keyPrincipal = "pg-it-venta-principal-0001";
        String keyClienteRegistrado = "pg-it-venta-cliente-0004";
        String keyTransferencia = "pg-it-venta-transf-0005";
        String keyTarjeta = "pg-it-venta-tarjeta-0006";
        String keyConcurrencia = "pg-it-venta-conc-0002";
        String keyRollback = "pg-it-venta-rollback-0003";
        String comprobanteOriginal;
        String comprobanteConCliente;
        String comprobanteTransferencia;
        String comprobanteTarjeta;

        // =====================================================================
        // CONTEXTO SPRING #1: Flyway V1+V2+V3, creacion, concurrencia, rollback
        // =====================================================================
        try (ConfigurableApplicationContext ctx1 = startContext()) {
            UsuarioRepository usuarioRepo = ctx1.getBean(UsuarioRepository.class);
            PasswordEncoder encoder = ctx1.getBean(PasswordEncoder.class);
            CategoriaRepository categoriaRepo = ctx1.getBean(CategoriaRepository.class);
            ProductoRepository productoRepo = ctx1.getBean(ProductoRepository.class);
            VarianteProductoRepository varianteRepo = ctx1.getBean(VarianteProductoRepository.class);
            SesionCajaRepository sesionRepo = ctx1.getBean(SesionCajaRepository.class);
            VentaRepository ventaRepo = ctx1.getBean(VentaRepository.class);
            MovimientoCajaRepository movRepo = ctx1.getBean(MovimientoCajaRepository.class);
            CajaService cajaService = ctx1.getBean(CajaService.class);
            VentaService ventaService = ctx1.getBean(VentaService.class);

            Usuario c1 = usuarioRepo.save(new Usuario("cajero_it_1", encoder.encode("PassIt123!"), "Cajero IT 1", RolUsuario.CAJERO, true));
            Usuario c2 = usuarioRepo.save(new Usuario("cajero_it_2", encoder.encode("PassIt123!"), "Cajero IT 2", RolUsuario.CAJERO, true));
            cajero1Id = c1.getId();
            cajero2Id = c2.getId();

            AuthenticatedUser auth1 = new AuthenticatedUser(c1.getId(), c1.getUsername(), c1.getNombreCompleto(), RolUsuario.CAJERO, true);
            AuthenticatedUser auth2 = new AuthenticatedUser(c2.getId(), c2.getUsername(), c2.getNombreCompleto(), RolUsuario.CAJERO, true);

            sesion1Id = cajaService.abrirCaja(new AbrirCajaRequest(new BigDecimal("50.00")), auth1).id();
            cajaService.abrirCaja(new AbrirCajaRequest(new BigDecimal("40.00")), auth2);

            Categoria cat = categoriaRepo.save(new Categoria("Calzado IT", true));
            Producto prod = productoRepo.save(new Producto(cat, "Zapatos IT", null, true));
            VarianteProducto var = new VarianteProducto(prod, "IT-ZAP-39", "Negro / 39", new BigDecimal("25.00"), new BigDecimal("21.00"), true);
            var.setStockFisico(20);
            var.setStockReservado(3); // disponible = 17
            var = varianteRepo.save(var);
            varianteId = var.getId();

            CrearVentaRequest reqPrincipal = new CrearVentaRequest(
                    List.of(new ItemVentaRequest(varianteId, 2)),
                    new BigDecimal("100.00"),
                    "EFECTIVO",
                    "MINORISTA"
            );

            // 1. Primera creacion -> nueva (idempotentReplay=false), stock 20 -> 18, 1 movimiento de $50
            VentaRegistroResultado r1 = ventaService.registrarVenta(reqPrincipal, keyPrincipal, auth1);
            assertThat(r1.idempotentReplay()).isFalse();
            assertThat(r1.venta().total()).isEqualByComparingTo("50.00");
            assertThat(r1.venta().vuelto()).isEqualByComparingTo("50.00");
            comprobanteOriginal = r1.venta().numeroComprobante();

            assertThat(varianteRepo.findById(varianteId).orElseThrow().getStockFisico()).isEqualTo(18);
            assertThat(ventaRepo.count()).isEqualTo(1);
            assertThat(movRepo.count()).isEqualTo(1);

            // 2. Repeticion identica -> idempotentReplay=true, sin nuevo movimiento ni descuento de stock
            VentaRegistroResultado r1Replay = ventaService.registrarVenta(reqPrincipal, keyPrincipal, auth1);
            assertThat(r1Replay.idempotentReplay()).isTrue();
            assertThat(r1Replay.venta().numeroComprobante()).isEqualTo(comprobanteOriginal);
            assertThat(varianteRepo.findById(varianteId).orElseThrow().getStockFisico()).isEqualTo(18);
            assertThat(ventaRepo.count()).isEqualTo(1);
            assertThat(movRepo.count()).isEqualTo(1);

            // 3. Misma clave con contenido diferente -> 409 Conflict
            CrearVentaRequest reqDistinto = new CrearVentaRequest(
                    List.of(new ItemVentaRequest(varianteId, 1)),
                    new BigDecimal("30.00"),
                    "EFECTIVO",
                    "MINORISTA"
            );
            assertThatThrownBy(() -> ventaService.registrarVenta(reqDistinto, keyPrincipal, auth1))
                    .isInstanceOf(BusinessConflictException.class);
            assertThat(varianteRepo.findById(varianteId).orElseThrow().getStockFisico()).isEqualTo(18);

            // 4. Otro cajero con la MISMA clave -> exito independiente (stock 18 -> 17)
            VentaRegistroResultado rC2 = ventaService.registrarVenta(reqDistinto, keyPrincipal, auth2);
            assertThat(rC2.idempotentReplay()).isFalse();
            assertThat(varianteRepo.findById(varianteId).orElseThrow().getStockFisico()).isEqualTo(17);
            assertThat(ventaRepo.count()).isEqualTo(2);
            assertThat(movRepo.count()).isEqualTo(2);

            // 5. Concurrencia real de 6 hilos con la MISMA clave sobre PostgreSQL real (stock 17 -> 16)
            CrearVentaRequest reqConc = new CrearVentaRequest(
                    List.of(new ItemVentaRequest(varianteId, 1)),
                    new BigDecimal("25.00"),
                    "EFECTIVO",
                    "MINORISTA"
            );
            int threads = 6;
            ExecutorService pool = Executors.newFixedThreadPool(threads);
            CountDownLatch gate = new CountDownLatch(1);
            AtomicInteger creadas = new AtomicInteger(0);
            AtomicInteger replays = new AtomicInteger(0);
            List<Future<String>> futures = new ArrayList<>();

            for (int i = 0; i < threads; i++) {
                futures.add(pool.submit(() -> {
                    gate.await();
                    VentaRegistroResultado res = ventaService.registrarVenta(reqConc, keyConcurrencia, auth1);
                    if (res.idempotentReplay()) {
                        replays.incrementAndGet();
                    } else {
                        creadas.incrementAndGet();
                    }
                    return res.venta().numeroComprobante();
                }));
            }
            gate.countDown();
            String firstComp = null;
            for (Future<String> f : futures) {
                String comp = f.get();
                if (firstComp == null) firstComp = comp;
                assertThat(comp).isEqualTo(firstComp);
            }
            pool.shutdown();

            assertThat(creadas.get()).isEqualTo(1);
            assertThat(replays.get()).isEqualTo(threads - 1);
            assertThat(varianteRepo.findById(varianteId).orElseThrow().getStockFisico()).isEqualTo(16);
            assertThat(ventaRepo.count()).isEqualTo(3);
            assertThat(movRepo.count()).isEqualTo(3);

            // 6. Rollback real por stock insuficiente -> clave NO queda bloqueada y puede usarse despues (stock 16 -> 15)
            CrearVentaRequest reqSinStock = new CrearVentaRequest(
                    List.of(new ItemVentaRequest(varianteId, 50)),
                    new BigDecimal("2000.00"),
                    "EFECTIVO",
                    "MINORISTA"
            );
            assertThatThrownBy(() -> ventaService.registrarVenta(reqSinStock, keyRollback, auth1))
                    .isInstanceOf(BusinessValidationException.class);
            assertThat(ventaRepo.findWithRelacionesByUsuarioIdAndIdempotencyKey(cajero1Id, keyRollback)).isEmpty();
            assertThat(varianteRepo.findById(varianteId).orElseThrow().getStockFisico()).isEqualTo(16);

            VentaRegistroResultado rTrasRollback = ventaService.registrarVenta(reqConc, keyRollback, auth1);
            assertThat(rTrasRollback.idempotentReplay()).isFalse();
            assertThat(varianteRepo.findById(varianteId).orElseThrow().getStockFisico()).isEqualTo(15);
            assertThat(ventaRepo.count()).isEqualTo(4);
            assertThat(movRepo.count()).isEqualTo(4);

            // 6.1 Registrar cliente real, buscarlo en PostgreSQL y asociarlo a una venta (stock 15 -> 14)
            ClienteService clienteService = ctx1.getBean(ClienteService.class);
            ClienteResponse clienteReal = clienteService.registrarCliente(
                    new CrearClienteRequest("0801234567", "Ana Lucía Paredes", "0998877665"),
                    auth1
            );
            clienteRegistradoId = clienteReal.id();
            assertThat(clienteReal.esConsumidorFinal()).isFalse();
            assertThat(clienteService.listarClientes("paredes", false, null, auth1))
                    .hasSize(1)
                    .first()
                    .extracting(ClienteResponse::identificacion)
                    .isEqualTo("0801234567");

            CrearVentaRequest reqConCliente = new CrearVentaRequest(
                    List.of(new ItemVentaRequest(varianteId, 1)),
                    new BigDecimal("30.00"),
                    "EFECTIVO",
                    "MINORISTA",
                    clienteRegistradoId
            );
            VentaRegistroResultado rCliente = ventaService.registrarVenta(reqConCliente, keyClienteRegistrado, auth1);
            assertThat(rCliente.idempotentReplay()).isFalse();
            assertThat(rCliente.venta().clienteId()).isEqualTo(clienteRegistradoId);
            assertThat(rCliente.venta().clienteIdentificacion()).isEqualTo("0801234567");
            assertThat(rCliente.venta().clienteNombre()).isEqualTo("Ana Lucía Paredes");
            assertThat(rCliente.venta().clienteEsConsumidorFinal()).isFalse();
            comprobanteConCliente = rCliente.venta().numeroComprobante();
            assertThat(varianteRepo.findById(varianteId).orElseThrow().getStockFisico()).isEqualTo(14);
            assertThat(ventaRepo.count()).isEqualTo(5);
            assertThat(movRepo.count()).isEqualTo(5);

            // Reutilizar misma clave sin clienteId (Consumidor Final) -> 409 Conflict
            CrearVentaRequest reqMismaClaveSinCliente = new CrearVentaRequest(
                    List.of(new ItemVentaRequest(varianteId, 1)),
                    new BigDecimal("30.00"),
                    "EFECTIVO",
                    "MINORISTA",
                    null
            );
            assertThatThrownBy(() -> ventaService.registrarVenta(reqMismaClaveSinCliente, keyClienteRegistrado, auth1))
                    .isInstanceOf(BusinessConflictException.class);

            // 6.2 Simular ventas historicas reales persistidas con hash v1 (principal) y hash v2 (cliente)
            // para comprobar retrocompatibilidad real tras reinicio y cierre de caja en PostgreSQL 17
            Venta ventaV1Db = ventaRepo.findWithRelacionesByUsuarioIdAndIdempotencyKey(cajero1Id, keyPrincipal).orElseThrow();
            ventaV1Db.setRequestHash(VentaService.computeLegacyRequestHashSha256V1(
                    new TreeMap<>(Map.of(varianteId, 2)), MedioPago.EFECTIVO, TarifaAplicada.MINORISTA, new BigDecimal("100.00")
            ));
            ventaRepo.saveAndFlush(ventaV1Db);

            Venta ventaV2Db = ventaRepo.findWithRelacionesByUsuarioIdAndIdempotencyKey(cajero1Id, keyClienteRegistrado).orElseThrow();
            ventaV2Db.setRequestHash(VentaService.computeLegacyRequestHashSha256V2(
                    new TreeMap<>(Map.of(varianteId, 1)), MedioPago.EFECTIVO, TarifaAplicada.MINORISTA, new BigDecimal("30.00"), clienteRegistradoId
            ));
            ventaRepo.saveAndFlush(ventaV2Db);

            // 6.3 Registrar ventas reales por TRANSFERENCIA y TARJETA (stock 14 -> 12) cumpliendo V4
            CrearVentaRequest reqTransferencia = new CrearVentaRequest(
                    List.of(new ItemVentaRequest(varianteId, 1)),
                    null,
                    "TRANSFERENCIA",
                    "MINORISTA",
                    clienteRegistradoId,
                    "TRF-PG-IT-9001"
            );
            VentaRegistroResultado rTrf = ventaService.registrarVenta(reqTransferencia, keyTransferencia, auth1);
            assertThat(rTrf.idempotentReplay()).isFalse();
            assertThat(rTrf.venta().medioPago()).isEqualTo(MedioPago.TRANSFERENCIA);
            assertThat(rTrf.venta().montoRecibido()).isNull();
            assertThat(rTrf.venta().vuelto()).isNull();
            assertThat(rTrf.venta().referenciaPago()).isEqualTo("TRF-PG-IT-9001");
            comprobanteTransferencia = rTrf.venta().numeroComprobante();

            CrearVentaRequest reqTarjeta = new CrearVentaRequest(
                    List.of(new ItemVentaRequest(varianteId, 1)),
                    null,
                    "TARJETA",
                    "MINORISTA",
                    null,
                    "AUTH-PG-IT-7712"
            );
            VentaRegistroResultado rTarj = ventaService.registrarVenta(reqTarjeta, keyTarjeta, auth1);
            assertThat(rTarj.idempotentReplay()).isFalse();
            assertThat(rTarj.venta().medioPago()).isEqualTo(MedioPago.TARJETA);
            assertThat(rTarj.venta().montoRecibido()).isNull();
            assertThat(rTarj.venta().vuelto()).isNull();
            assertThat(rTarj.venta().referenciaPago()).isEqualTo("AUTH-PG-IT-7712");
            comprobanteTarjeta = rTarj.venta().numeroComprobante();

            assertThat(varianteRepo.findById(varianteId).orElseThrow().getStockFisico()).isEqualTo(12);
            assertThat(ventaRepo.count()).isEqualTo(7);
            assertThat(movRepo.count()).isEqualTo(7);

            // 6.4 Probar V5 en PostgreSQL 17 real: regla mayorista por producto agrupando tallas,
            //     cotizacion sin escrituras y rechazo 409 si cambia el precio entre cotizacion y confirmacion
            CatalogoService catalogoService = ctx1.getBean(CatalogoService.class);
            VarianteProducto var2 = new VarianteProducto(
                    prod, "IT-ZAP-40", "Negro / 40",
                    new BigDecimal("26.00"), new BigDecimal("22.00"), true
            );
            var2.setStockFisico(10);
            var2 = varianteRepo.saveAndFlush(var2);
            Long variante2Id = var2.getId();

            Producto prodOtro = productoRepo.saveAndFlush(new Producto(cat, "Medias IT", null, true, 6));
            VarianteProducto varMedias = new VarianteProducto(
                    prodOtro, "IT-MED-01", "Estándar",
                    new BigDecimal("4.50"), new BigDecimal("3.50"), true
            );
            varMedias.setStockFisico(10);
            varMedias = varianteRepo.saveAndFlush(varMedias);
            Long varianteMediasId = varMedias.getId();

            // Habilitar minimo mayorista = 3 en prod (Zapatos IT)
            catalogoService.actualizarProducto(
                    prod.getId(),
                    new ProductoRequest(cat.getId(), "Zapatos IT", null, true, 3)
            );

            long ventasAntesCotizar = ventaRepo.count();
            int stockVar1Antes = varianteRepo.findById(varianteId).orElseThrow().getStockFisico();

            // Cotizar carrito mixto: 1x T39 ($21) + 2x T40 ($44) + 1x Medias ($4.50) = $69.50 (ahorro $12.00)
            CotizacionVentaResponse cotizacion = ventaService.cotizarVenta(
                    new CotizarVentaRequest(List.of(
                            new ItemVentaRequest(varianteId, 1),
                            new ItemVentaRequest(variante2Id, 2),
                            new ItemVentaRequest(varianteMediasId, 1)
                    )),
                    auth1
            );
            assertThat(cotizacion.total()).isEqualByComparingTo("69.50");
            assertThat(cotizacion.totalMinorista()).isEqualByComparingTo("81.50");
            assertThat(cotizacion.ahorroMayoristaTotal()).isEqualByComparingTo("12.00");
            assertThat(cotizacion.contieneTarifaMayorista()).isTrue();
            assertThat(ventaRepo.count()).isEqualTo(ventasAntesCotizar);
            assertThat(varianteRepo.findById(varianteId).orElseThrow().getStockFisico()).isEqualTo(stockVar1Antes);

            // Confirmar venta mixta con totalEsperado = 69.50 -> 201 con tarifas congeladas MAYORISTA + MINORISTA
            VentaRegistroResultado rMixta = ventaService.registrarVenta(
                    new CrearVentaRequest(
                            List.of(
                                    new ItemVentaRequest(varianteId, 1),
                                    new ItemVentaRequest(variante2Id, 2),
                                    new ItemVentaRequest(varianteMediasId, 1)
                            ),
                            null,
                            "TRANSFERENCIA",
                            "AUTO",
                            clienteRegistradoId,
                            "001234567",
                            cotizacion.total()
                    ),
                    "pg-it-venta-mayorista-07",
                    auth1
            );
            assertThat(rMixta.idempotentReplay()).isFalse();
            assertThat(rMixta.venta().total()).isEqualByComparingTo("69.50");
            assertThat(rMixta.venta().detalles())
                    .extracting(d -> d.sku() + ":" + d.tarifaAplicada() + ":" + d.precioUnitario())
                    .containsExactly(
                            "IT-ZAP-39:MAYORISTA:21.00",
                            "IT-ZAP-40:MAYORISTA:22.00",
                            "IT-MED-01:MINORISTA:4.50"
                    );

            // Cambiar minimo a 10 -> totalEsperado=69.50 ya no coincide -> 409 sin descontar stock ni crear venta
            catalogoService.actualizarProducto(
                    prod.getId(),
                    new ProductoRequest(cat.getId(), "Zapatos IT", null, true, 10)
            );
            assertThatThrownBy(() -> ventaService.registrarVenta(
                    new CrearVentaRequest(
                            List.of(
                                    new ItemVentaRequest(varianteId, 1),
                                    new ItemVentaRequest(variante2Id, 2)
                            ),
                            null,
                            "TARJETA",
                            "AUTO",
                            null,
                            "AUTH-STALE-01",
                            new BigDecimal("65.00")
                    ),
                    "pg-it-venta-stale-08",
                    auth1
            )).isInstanceOf(BusinessConflictException.class);

            // Simular venta historica v3 (TRANSFERENCIA) para comprobar compatibilidad v1/v2/v3 tras reinicio
            Venta ventaV3Db = ventaRepo.findWithRelacionesByUsuarioIdAndIdempotencyKey(cajero1Id, keyTransferencia).orElseThrow();
            ventaV3Db.setRequestHash(VentaService.computeLegacyRequestHashSha256V3(
                    new TreeMap<>(Map.of(varianteId, 1)), MedioPago.TRANSFERENCIA, TarifaAplicada.MINORISTA,
                    null, "TRF-PG-IT-9001", clienteRegistradoId
            ));
            ventaRepo.saveAndFlush(ventaV3Db);

            assertThat(varianteRepo.findById(varianteId).orElseThrow().getStockFisico()).isEqualTo(11);
            assertThat(ventaRepo.count()).isEqualTo(8);
            assertThat(movRepo.count()).isEqualTo(8);

            // 7. Cerrar la caja #1 de cajero_it_1 ANTES del reinicio del backend
            SesionCaja sesion1 = sesionRepo.findById(sesion1Id).orElseThrow();
            sesion1.setEstado(EstadoSesionCaja.CERRADA);
            sesion1.setFechaCierre(OffsetDateTime.now());
            sesion1.setTotalEfectivoEsperado(new BigDecimal("150.00"));
            sesion1.setTotalContadoEfectivo(new BigDecimal("150.00"));
            sesion1.setDiferenciaEfectivo(new BigDecimal("0.00"));
            sesion1.setTotalTransferencias(new BigDecimal("25.00"));
            sesion1.setTotalTarjetas(new BigDecimal("25.00"));
            sesionRepo.saveAndFlush(sesion1);
        }
        // ctx1 cerrado completamente: simula reinicio real del contenedor backend (cero memoria JVM previa)

        // =====================================================================
        // CONTEXTO SPRING #2 (REINICIO COMPLETO): recuperacion desde PostgreSQL
        // =====================================================================
        try (ConfigurableApplicationContext ctx2 = startContext()) {
            VentaService ventaService2 = ctx2.getBean(VentaService.class);
            VarianteProductoRepository varianteRepo2 = ctx2.getBean(VarianteProductoRepository.class);
            VentaRepository ventaRepo2 = ctx2.getBean(VentaRepository.class);
            MovimientoCajaRepository movRepo2 = ctx2.getBean(MovimientoCajaRepository.class);

            AuthenticatedUser auth1 = new AuthenticatedUser(cajero1Id, "cajero_it_1", "Cajero IT 1", RolUsuario.CAJERO, true);
            AuthenticatedUser auth2 = new AuthenticatedUser(cajero2Id, "cajero_it_2", "Cajero IT 2", RolUsuario.CAJERO, true);

            // 8. Reintento tras reinicio del backend Y con la caja de cajero_it_1 ya CERRADA -> recupera venta original
            CrearVentaRequest reqPrincipal = new CrearVentaRequest(
                    List.of(new ItemVentaRequest(varianteId, 2)),
                    new BigDecimal("100.00"),
                    "EFECTIVO",
                    "MINORISTA"
            );
            VentaRegistroResultado trasReinicio = ventaService2.registrarVenta(reqPrincipal, keyPrincipal, auth1);
            assertThat(trasReinicio.idempotentReplay()).isTrue();
            assertThat(trasReinicio.venta().numeroComprobante()).isEqualTo(comprobanteOriginal);
            assertThat(trasReinicio.venta().total()).isEqualByComparingTo("50.00");
            assertThat(trasReinicio.venta().vuelto()).isEqualByComparingTo("50.00");
            assertThat(trasReinicio.venta().detalles()).hasSize(1);

            // Verificar que NO se creo otro movimiento ni se desconto stock nuevamente
            assertThat(varianteRepo2.findById(varianteId).orElseThrow().getStockFisico()).isEqualTo(11);
            assertThat(ventaRepo2.count()).isEqualTo(8);
            assertThat(movRepo2.count()).isEqualTo(8);

            // 8.1 Reintento tras reinicio de la venta historica v2 con cliente registrado -> recupera cliente original
            CrearVentaRequest reqConClienteReplay = new CrearVentaRequest(
                    List.of(new ItemVentaRequest(varianteId, 1)),
                    new BigDecimal("30.00"),
                    "EFECTIVO",
                    "MINORISTA",
                    clienteRegistradoId
            );
            VentaRegistroResultado replayCliente = ventaService2.registrarVenta(reqConClienteReplay, keyClienteRegistrado, auth1);
            assertThat(replayCliente.idempotentReplay()).isTrue();
            assertThat(replayCliente.venta().numeroComprobante()).isEqualTo(comprobanteConCliente);
            assertThat(replayCliente.venta().clienteId()).isEqualTo(clienteRegistradoId);
            assertThat(replayCliente.venta().clienteIdentificacion()).isEqualTo("0801234567");

            // 8.2 Reintentos tras reinicio de TRANSFERENCIA y TARJETA (v3) -> recuperan ventas originales
            CrearVentaRequest reqTrfReplay = new CrearVentaRequest(
                    List.of(new ItemVentaRequest(varianteId, 1)),
                    null,
                    "TRANSFERENCIA",
                    "MINORISTA",
                    clienteRegistradoId,
                    "TRF-PG-IT-9001"
            );
            VentaRegistroResultado replayTrf = ventaService2.registrarVenta(reqTrfReplay, keyTransferencia, auth1);
            assertThat(replayTrf.idempotentReplay()).isTrue();
            assertThat(replayTrf.venta().numeroComprobante()).isEqualTo(comprobanteTransferencia);
            assertThat(replayTrf.venta().referenciaPago()).isEqualTo("TRF-PG-IT-9001");

            CrearVentaRequest reqTarjReplay = new CrearVentaRequest(
                    List.of(new ItemVentaRequest(varianteId, 1)),
                    null,
                    "TARJETA",
                    "MINORISTA",
                    null,
                    "AUTH-PG-IT-7712"
            );
            VentaRegistroResultado replayTarj = ventaService2.registrarVenta(reqTarjReplay, keyTarjeta, auth1);
            assertThat(replayTarj.idempotentReplay()).isTrue();
            assertThat(replayTarj.venta().numeroComprobante()).isEqualTo(comprobanteTarjeta);
            assertThat(replayTarj.venta().referenciaPago()).isEqualTo("AUTH-PG-IT-7712");

            // Alterar referenciaPago en TARJETA tras reinicio -> 409 Conflict
            CrearVentaRequest reqTarjAlterada = new CrearVentaRequest(
                    List.of(new ItemVentaRequest(varianteId, 1)),
                    null,
                    "TARJETA",
                    "MINORISTA",
                    null,
                    "AUTH-PG-IT-OTRA"
            );
            assertThatThrownBy(() -> ventaService2.registrarVenta(reqTarjAlterada, keyTarjeta, auth1))
                    .isInstanceOf(BusinessConflictException.class);

            // 9. Reintento tras reinicio con la misma clave pero payload distinto -> 409 Conflict
            CrearVentaRequest reqAlterado = new CrearVentaRequest(
                    List.of(new ItemVentaRequest(varianteId, 3)),
                    new BigDecimal("100.00"),
                    "EFECTIVO",
                    "MINORISTA"
            );
            assertThatThrownBy(() -> ventaService2.registrarVenta(reqAlterado, keyPrincipal, auth1))
                    .isInstanceOf(BusinessConflictException.class);

            // 10. Cajero 2 tambien recupera su propia venta con la misma clave tras reinicio
            CrearVentaRequest reqC2 = new CrearVentaRequest(
                    List.of(new ItemVentaRequest(varianteId, 1)),
                    new BigDecimal("30.00"),
                    "EFECTIVO",
                    "MINORISTA"
            );
            VentaRegistroResultado c2Replay = ventaService2.registrarVenta(reqC2, keyPrincipal, auth2);
            assertThat(c2Replay.idempotentReplay()).isTrue();
            assertThat(c2Replay.venta().usuarioId()).isEqualTo(cajero2Id);
            assertThat(varianteRepo2.findById(varianteId).orElseThrow().getStockFisico()).isEqualTo(11);
            assertThat(ventaRepo2.count()).isEqualTo(8);
            assertThat(movRepo2.count()).isEqualTo(8);
        }
    }
}

