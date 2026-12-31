package com.comercialpos.integration;

import com.comercialpos.ComercialPosApplication;
import com.comercialpos.domain.entity.Categoria;
import com.comercialpos.domain.entity.Producto;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.TipoMonedaArqueo;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.domain.entity.VarianteProducto;
import com.comercialpos.dto.caja.AbrirCajaRequest;
import com.comercialpos.dto.caja.CerrarCajaRequest;
import com.comercialpos.dto.caja.DenominacionArqueoRequest;
import com.comercialpos.dto.cierre.CierreMensualResponse;
import com.comercialpos.dto.cierre.ConfirmarCierreMensualRequest;
import com.comercialpos.dto.cierre.PrevisualizacionCierreMensualResponse;
import com.comercialpos.dto.cliente.ClienteResponse;
import com.comercialpos.dto.cliente.CrearClienteRequest;
import com.comercialpos.dto.inventario.BajaDanoInventarioRequest;
import com.comercialpos.dto.meta.GuardarMetaMensualRequest;
import com.comercialpos.dto.plansepare.AbonoRegistroResultado;
import com.comercialpos.dto.plansepare.CrearPlanSepareRequest;
import com.comercialpos.dto.plansepare.PlanSepareRegistroResultado;
import com.comercialpos.dto.plansepare.RegistrarAbonoPlanSepareRequest;
import com.comercialpos.dto.venta.CrearVentaRequest;
import com.comercialpos.dto.venta.ItemVentaRequest;
import com.comercialpos.dto.venta.VentaRegistroResultado;
import com.comercialpos.exception.BusinessConflictException;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.repository.CategoriaRepository;
import com.comercialpos.repository.CierreMensualRepository;
import com.comercialpos.repository.ProductoRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.repository.VarianteProductoRepository;
import com.comercialpos.security.AuthenticatedUser;
import com.comercialpos.security.JwtService;
import com.comercialpos.service.CajaService;
import com.comercialpos.service.CierreMensualService;
import com.comercialpos.service.CierreMensualTransactionExecutor;
import com.comercialpos.service.ClienteService;
import com.comercialpos.service.InventarioService;
import com.comercialpos.service.MetaMensualService;
import com.comercialpos.service.PlanSepareService;
import com.comercialpos.service.VentaService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.openpdf.text.pdf.PdfReader;
import org.openpdf.text.pdf.parser.PdfTextExtractor;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Integracion real de Cierre Mensual en PostgreSQL 17 aislado.
 * Verifica Flyway V1-V7, Hibernate ddl-auto=validate, V-01..V-06, bloqueo por caja abierta,
 * concurrencia real de cierre, inmutabilidad del snapshot frente a cambios posteriores en catalogo,
 * bloqueo de modificaciones retroactivas via PeriodoMensualGuard y cruce de mes de Plan Separe.
 */
@EnabledIfEnvironmentVariable(named = "TEST_PG_URL", matches = ".+")
class CierreMensualPostgresIT {

    private static final ZoneOffset EC = ZoneOffset.ofHours(-5);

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
                        "--app.security.jwt.secret=Isolated_PG_IT_Cierre_Secret_Key_Min_32B_999!",
                        "--app.security.jwt.expiration-seconds=3600",
                        "--app.security.jwt.cookie-secure=false",
                        "--app.bootstrap.admin.username=",
                        "--app.bootstrap.admin.password="
                );
    }

    @Test
    void cierreMensualConcurrenciaCruceMesInmutabilidadYBloqueoRetroactivoEnPostgresReal() throws Exception {
        try (ConfigurableApplicationContext ctx = startContext()) {
            UsuarioRepository usuarioRepo = ctx.getBean(UsuarioRepository.class);
            PasswordEncoder encoder = ctx.getBean(PasswordEncoder.class);
            CategoriaRepository catRepo = ctx.getBean(CategoriaRepository.class);
            ProductoRepository prodRepo = ctx.getBean(ProductoRepository.class);
            VarianteProductoRepository varRepo = ctx.getBean(VarianteProductoRepository.class);
            CierreMensualRepository cierreRepo = ctx.getBean(CierreMensualRepository.class);
            ClienteService clienteService = ctx.getBean(ClienteService.class);
            CajaService cajaService = ctx.getBean(CajaService.class);
            VentaService ventaService = ctx.getBean(VentaService.class);
            PlanSepareService planService = ctx.getBean(PlanSepareService.class);
            InventarioService inventarioService = ctx.getBean(InventarioService.class);
            MetaMensualService metaService = ctx.getBean(MetaMensualService.class);
            CierreMensualService cierreService = ctx.getBean(CierreMensualService.class);
            CierreMensualTransactionExecutor cierreExec = ctx.getBean(CierreMensualTransactionExecutor.class);
            JdbcTemplate jdbc = ctx.getBean(JdbcTemplate.class);

            // Fijar fecha de negocio en 2026-12-20 Ecuador (Nov 2026 finalizado, Dic 2026 en curso)
            cierreExec.setClockForTesting(Clock.fixed(
                    Instant.parse("2026-12-20T17:00:00Z"),
                    CierreMensualTransactionExecutor.ZONA_ECUADOR
            ));

            Usuario admin = usuarioRepo.save(new Usuario("admin_cm_it", encoder.encode("Pass123!"), "Gerente Cierre", RolUsuario.ADMINISTRADOR, true));
            Usuario cajeroA = usuarioRepo.save(new Usuario("caj_a_cm_it", encoder.encode("Pass123!"), "Cajero A", RolUsuario.CAJERO, true));
            Usuario inv = usuarioRepo.save(new Usuario("inv_cm_it", encoder.encode("Pass123!"), "Encargado Inv", RolUsuario.ENCARGADO_INVENTARIO, true));

            AuthenticatedUser authAdmin = new AuthenticatedUser(admin.getId(), admin.getUsername(), admin.getNombreCompleto(), RolUsuario.ADMINISTRADOR, true);
            AuthenticatedUser authA = new AuthenticatedUser(cajeroA.getId(), cajeroA.getUsername(), cajeroA.getNombreCompleto(), RolUsuario.CAJERO, true);
            AuthenticatedUser authInv = new AuthenticatedUser(inv.getId(), inv.getUsername(), inv.getNombreCompleto(), RolUsuario.ENCARGADO_INVENTARIO, true);

            ClienteResponse cliente = clienteService.registrarCliente(
                    new CrearClienteRequest("0804445551", "Elena Morales", "0997778889"), authA
            );

            Categoria cat = catRepo.save(new Categoria("Calzado CM", true));
            Producto prodZap = prodRepo.save(new Producto(cat, "Zapato Clásico", null, true));
            VarianteProducto vZap = new VarianteProducto(prodZap, "ZAP-CM-40", "Talla 40", new BigDecimal("25.00"), new BigDecimal("20.00"), true);
            vZap.setStockFisico(20);
            vZap = varRepo.save(vZap);

            Producto prodBolso = prodRepo.save(new Producto(cat, "Bolso Cuero", null, true));
            VarianteProducto vBolso = new VarianteProducto(prodBolso, "BOL-CM-01", "Estándar", new BigDecimal("50.00"), new BigDecimal("45.00"), true);
            vBolso.setStockFisico(10);
            vBolso = varRepo.save(vBolso);

            // =================================================================
            // TURNO NOVIEMBRE: fondo $50, venta EF $50, Plan Separe $100 abonado ($40 EF + $60 TRF), dano 2 u., meta $100
            // =================================================================
            var sesionNov = cajaService.abrirCaja(new AbrirCajaRequest(new BigDecimal("50.00")), authA);
            VentaRegistroResultado vNov = ventaService.registrarVenta(
                    new CrearVentaRequest(List.of(new ItemVentaRequest(vZap.getId(), 2)), new BigDecimal("50.00"), "EFECTIVO", "AUTO", cliente.id(), null, new BigDecimal("50.00")),
                    "it-cm-v-nov-0001", authA
            );
            PlanSepareRegistroResultado pNov = planService.crearPlanSepare(
                    new CrearPlanSepareRequest(cliente.id(), List.of(new ItemVentaRequest(vBolso.getId(), 2)), "AUTO", new BigDecimal("100.00"), "Apartado Nov"),
                    "it-cm-ps-nov-0001", authA
            );
            AbonoRegistroResultado ab1 = planService.registrarAbono(
                    pNov.plan().id(),
                    new RegistrarAbonoPlanSepareRequest(new BigDecimal("40.00"), "EFECTIVO", new BigDecimal("40.00"), null),
                    "it-cm-ab-nov-0001", authA
            );
            AbonoRegistroResultado ab2 = planService.registrarAbono(
                    pNov.plan().id(),
                    new RegistrarAbonoPlanSepareRequest(new BigDecimal("60.00"), "TRANSFERENCIA", null, "PICHINCHA-CM-01"),
                    "it-cm-ab-nov-0002", authA
            );
            inventarioService.registrarBajaDano(new BajaDanoInventarioRequest(vZap.getId(), 2, "Suela despegada"), authInv);
            metaService.guardarMeta(2026, 11, new GuardarMetaMensualRequest(new BigDecimal("100.00")), authAdmin);

            OffsetDateTime fechaNov = OffsetDateTime.of(2026, 11, 20, 10, 0, 0, 0, EC);
            jdbc.update("UPDATE sesiones_caja SET fecha_apertura = ? WHERE id = ?", fechaNov, sesionNov.id());
            jdbc.update("UPDATE ventas SET fecha = ? WHERE id = ?", fechaNov, vNov.venta().id());
            jdbc.update("UPDATE movimientos_caja SET fecha = ? WHERE venta_id = ?", fechaNov, vNov.venta().id());
            jdbc.update("UPDATE planes_separe SET fecha_creacion = ? WHERE id = ?", fechaNov, pNov.plan().id());
            jdbc.update("UPDATE abonos_plan_separe SET fecha = ? WHERE id IN (?, ?)", fechaNov, ab1.resultado().abono().id(), ab2.resultado().abono().id());
            jdbc.update("UPDATE movimientos_caja SET fecha = ? WHERE abono_plan_separe_id IN (?, ?)", fechaNov, ab1.resultado().abono().id(), ab2.resultado().abono().id());
            jdbc.update("UPDATE ajustes_inventario SET fecha = ?", fechaNov);

            // 1. Mes actual (Dic 2026) no cerrable -> 400
            assertThatThrownBy(() -> cierreService.confirmarCierre(
                    new ConfirmarCierreMensualRequest(2026, 12, true, null), authAdmin
            )).isInstanceOf(BusinessValidationException.class);

            // 2. Nov 2026 bloqueado por sesion de caja ABIERTA -> preview BLOQUEADO y POST 409
            PrevisualizacionCierreMensualResponse prevBloqueado = cierreService.previsualizar(2026, 11, authAdmin);
            assertThat(prevBloqueado.puedeCerrar()).isFalse();
            assertThat(prevBloqueado.sesionesAbiertasBloqueantes()).hasSize(1);
            assertThatThrownBy(() -> cierreService.confirmarCierre(
                    new ConfirmarCierreMensualRequest(2026, 11, true, null), authAdmin
            )).isInstanceOf(BusinessConflictException.class);

            // 3. Cerrar la sesion de Nov ($50 fondo + $50 venta EF + $40 abono EF = $140 EF)
            cajaService.cerrarCaja(
                    new CerrarCajaRequest(
                            List.of(
                                    new DenominacionArqueoRequest(TipoMonedaArqueo.BILLETE, new BigDecimal("100.00"), 1),
                                    new DenominacionArqueoRequest(TipoMonedaArqueo.BILLETE, new BigDecimal("20.00"), 2)
                            ),
                            "Cierre turno Nov"
                    ),
                    authA
            );
            jdbc.update("UPDATE sesiones_caja SET fecha_cierre = ? WHERE id = ?", fechaNov.plusHours(8), sesionNov.id());

            // 4. Concurrencia real: 2 hilos intentando cerrar Nov 2026 simultaneamente -> exactamente 1 gana
            ExecutorService pool = Executors.newFixedThreadPool(2);
            CierreMensualResponse cierreNov;
            try {
                CountDownLatch latch = new CountDownLatch(1);
                Future<CierreMensualResponse> f1 = pool.submit(() -> {
                    latch.await();
                    try {
                        return cierreService.confirmarCierre(new ConfirmarCierreMensualRequest(2026, 11, true, "Hilo 1"), authAdmin);
                    } catch (BusinessConflictException ex) {
                        return null;
                    }
                });
                Future<CierreMensualResponse> f2 = pool.submit(() -> {
                    latch.await();
                    try {
                        return cierreService.confirmarCierre(new ConfirmarCierreMensualRequest(2026, 11, true, "Hilo 2"), authAdmin);
                    } catch (BusinessConflictException ex) {
                        return null;
                    }
                });
                latch.countDown();
                CierreMensualResponse r1 = f1.get();
                CierreMensualResponse r2 = f2.get();
                assertThat((r1 != null) ^ (r2 != null)).as("Exactamente un cierre concurrente debe ganar").isTrue();
                cierreNov = (r1 != null) ? r1 : r2;
            } finally {
                pool.shutdownNow();
            }

            assertThat(cierreRepo.count()).isEqualTo(1);
            assertThat(cierreNov.numeroInforme()).isEqualTo("CM-202611-0001");
            // Nov: Actividad = $50 (solo venta, P1 aun NO entregado), Recaudacion = $150 ($50 venta + $100 abonos)
            assertThat(cierreNov.totalVentas()).isEqualByComparingTo("50.00");
            assertThat(cierreNov.totalPlanesEntregados()).isEqualByComparingTo("0.00");
            assertThat(cierreNov.actividadComercialCompletada()).isEqualByComparingTo("50.00");
            assertThat(cierreNov.totalAbonos()).isEqualByComparingTo("100.00");
            assertThat(cierreNov.totalRecaudado()).isEqualByComparingTo("150.00");
            assertThat(cierreNov.totalRecaudadoEfectivo()).isEqualByComparingTo("90.00");
            assertThat(cierreNov.totalRecaudadoTransferencia()).isEqualByComparingTo("60.00");
            assertThat(cierreNov.unidadesVentaDirecta()).isEqualTo(2);
            assertThat(cierreNov.unidadesPlanSepareEntregado()).isEqualTo(0);
            assertThat(cierreNov.unidadesBajasDano()).isEqualTo(2);
            assertThat(cierreNov.metaMensualObjetivo()).isEqualByComparingTo("100.00");
            assertThat(cierreNov.porcentajeCumplimientoMeta()).isEqualByComparingTo("50.00");

            // 5. Inmutabilidad y bloqueo retroactivo (PD-08):
            //    a) Intentar modificar la meta de Nov 2026 ya cerrado -> 409 Conflict via PeriodoMensualGuard
            assertThatThrownBy(() -> metaService.guardarMeta(
                    2026, 11, new GuardarMetaMensualRequest(new BigDecimal("999.00")), authAdmin
            )).isInstanceOf(BusinessConflictException.class);

            //    b) Renombrar el producto en catalogo -> el snapshot historico conserva "Zapato Clásico"
            prodZap.setNombre("Zapato Renombrado Futuro");
            prodRepo.saveAndFlush(prodZap);
            CierreMensualResponse recargadoNov = cierreService.obtenerCierrePorId(cierreNov.id(), authAdmin);
            assertThat(recargadoNov.detalleSnapshot().rankingProductos().get(0).productoNombre())
                    .isEqualTo("Zapato Clásico");

            // =================================================================
            // DICIEMBRE 2026: entrega de P1 ($100) + venta tarjeta ($75) + SIN meta configurada
            // =================================================================
            var sesionDic = cajaService.abrirCaja(new AbrirCajaRequest(new BigDecimal("50.00")), authA);
            planService.entregarPlanSepare(pNov.plan().id(), authA);
            VentaRegistroResultado vDic = ventaService.registrarVenta(
                    new CrearVentaRequest(List.of(new ItemVentaRequest(vZap.getId(), 3)), null, "TARJETA", "AUTO", cliente.id(), "AUTH-CM-DIC", new BigDecimal("75.00")),
                    "it-cm-v-dic-0001", authA
            );
            cajaService.cerrarCaja(
                    new CerrarCajaRequest(
                            List.of(new DenominacionArqueoRequest(TipoMonedaArqueo.BILLETE, new BigDecimal("50.00"), 1)),
                            "Cierre turno Dic"
                    ),
                    authA
            );
            OffsetDateTime fechaDic = OffsetDateTime.of(2026, 12, 18, 14, 0, 0, 0, EC);
            jdbc.update("UPDATE sesiones_caja SET fecha_apertura = ?, fecha_cierre = ? WHERE id = ?", fechaDic, fechaDic.plusHours(6), sesionDic.id());
            jdbc.update("UPDATE planes_separe SET fecha_entrega = ? WHERE id = ?", fechaDic, pNov.plan().id());
            jdbc.update("UPDATE ventas SET fecha = ? WHERE id = ?", fechaDic, vDic.venta().id());
            jdbc.update("UPDATE movimientos_caja SET fecha = ? WHERE venta_id = ?", fechaDic, vDic.venta().id());

            // Avanzar reloj a Enero 2027 para cerrar Diciembre 2026 (sin meta configurada -> PD-09)
            cierreExec.setClockForTesting(Clock.fixed(
                    Instant.parse("2027-01-05T17:00:00Z"),
                    CierreMensualTransactionExecutor.ZONA_ECUADOR
            ));

            CierreMensualResponse cierreDic = cierreService.confirmarCierre(
                    new ConfirmarCierreMensualRequest(2026, 12, true, "Cierre Dic sin meta"), authAdmin
            );
            assertThat(cierreDic.numeroInforme()).isEqualTo("CM-202612-0002");
            assertThat(cierreDic.totalVentas()).isEqualByComparingTo("75.00");
            assertThat(cierreDic.totalPlanesEntregados()).isEqualByComparingTo("100.00");
            assertThat(cierreDic.actividadComercialCompletada()).isEqualByComparingTo("175.00");
            assertThat(cierreDic.totalAbonos()).isEqualByComparingTo("0.00");
            assertThat(cierreDic.totalRecaudado()).isEqualByComparingTo("75.00");
            assertThat(cierreDic.totalRecaudadoTarjeta()).isEqualByComparingTo("75.00");
            assertThat(cierreDic.unidadesVentaDirecta()).isEqualTo(3);
            assertThat(cierreDic.unidadesPlanSepareEntregado()).isEqualTo(2);
            assertThat(cierreDic.unidadesComercializadasTotal()).isEqualTo(5);
            assertThat(cierreDic.metaConfigurada()).isFalse();
            assertThat(cierreDic.metaMensualObjetivo()).isNull();
            assertThat(cierreDic.porcentajeCumplimientoMeta()).isNull();
            assertThat(cierreDic.detalleSnapshot().estadoMetaTexto()).isEqualTo("Sin meta configurada");

            // =================================================================
            // FASE 9C.9B: DESCARGA HTTP REAL DE INFORMES PDF DESDE SNAPSHOT INMUTABLE
            // =================================================================
            JwtService jwtService = ctx.getBean(JwtService.class);
            String port = ctx.getEnvironment().getProperty("local.server.port");
            String baseUrl = "http://127.0.0.1:" + port;
            String tabAdmin = "11111111111111111111111111111111";
            String tabCajero = "22222222222222222222222222222222";
            String adminCookie = "COMERCIALPOS_AUTH_" + tabAdmin + "=" + jwtService.generateToken(admin);
            String cajeroCookie = "COMERCIALPOS_AUTH_" + tabCajero + "=" + jwtService.generateToken(cajeroA);

            HttpClient http = HttpClient.newHttpClient();

            // 1. Sin autenticacion -> 401
            HttpResponse<byte[]> r401 = http.send(
                    HttpRequest.newBuilder(URI.create(baseUrl + "/api/cierres-mensuales/" + cierreNov.id() + "/pdf")).GET().build(),
                    HttpResponse.BodyHandlers.ofByteArray()
            );
            assertThat(r401.statusCode()).isEqualTo(401);

            // 2. Cajero -> 403
            HttpResponse<byte[]> r403 = http.send(
                    HttpRequest.newBuilder(URI.create(baseUrl + "/api/cierres-mensuales/" + cierreNov.id() + "/pdf"))
                            .header("X-Tab-Id", tabCajero)
                            .header("Cookie", cajeroCookie)
                            .GET().build(),
                    HttpResponse.BodyHandlers.ofByteArray()
            );
            assertThat(r403.statusCode()).isEqualTo(403);

            // 3. Cierre inexistente -> 404
            HttpResponse<byte[]> r404 = http.send(
                    HttpRequest.newBuilder(URI.create(baseUrl + "/api/cierres-mensuales/99999/pdf"))
                            .header("X-Tab-Id", tabAdmin)
                            .header("Cookie", adminCookie)
                            .header("Accept", "application/pdf, application/json")
                            .GET().build(),
                    HttpResponse.BodyHandlers.ofByteArray()
            );
            assertThat(r404.statusCode()).isEqualTo(404);

            // 4. Descarga de cierreNov (despues de renombrar el producto en catalogo) -> inmutabilidad verificada
            HttpRequest reqNov = HttpRequest.newBuilder(URI.create(baseUrl + "/api/cierres-mensuales/" + cierreNov.id() + "/pdf"))
                    .header("X-Tab-Id", tabAdmin)
                    .header("Cookie", adminCookie)
                    .GET().build();
            HttpResponse<byte[]> rNov1 = http.send(reqNov, HttpResponse.BodyHandlers.ofByteArray());
            assertThat(rNov1.statusCode()).isEqualTo(200);
            assertThat(rNov1.headers().firstValue("Content-Type").orElse("")).contains("application/pdf");
            assertThat(rNov1.headers().firstValue("Content-Disposition").orElse(""))
                    .contains("attachment")
                    .contains("ComercialPOS-CM-202611-0001.pdf");
            assertThat(rNov1.headers().firstValue("Cache-Control").orElse("")).contains("no-store");
            assertThat(new String(rNov1.body(), 0, 5, StandardCharsets.US_ASCII)).isEqualTo("%PDF-");

            String textNov1 = extractPdfText(rNov1.body());
            assertThat(textNov1).contains("CM-202611-0001");
            assertThat(textNov1).contains("Noviembre 2026");
            assertThat(textNov1).contains("INFORME INTERNO — SIN VALIDEZ TRIBUTARIA SRI");
            assertThat(textNov1).contains("Zapato Clásico");
            assertThat(textNov1).doesNotContain("Zapato Renombrado Futuro");
            assertThat(textNov1).contains("$50.00");
            assertThat(textNov1).contains("$150.00");
            assertThat(textNov1).contains("$100.00");
            assertThat(textNov1).contains("50.00%");
            assertThat(textNov1).contains("Suela despegada");

            // 5. Descarga repetida sin modificar el cierre persistido
            HttpResponse<byte[]> rNov2 = http.send(reqNov, HttpResponse.BodyHandlers.ofByteArray());
            assertThat(rNov2.statusCode()).isEqualTo(200);
            assertThat(extractPdfText(rNov2.body())).isEqualTo(textNov1);
            assertThat(cierreRepo.count()).isEqualTo(2);

            // 6. Descarga de cierreDic (sin meta configurada -> PD-09)
            HttpResponse<byte[]> rDic = http.send(
                    HttpRequest.newBuilder(URI.create(baseUrl + "/api/cierres-mensuales/" + cierreDic.id() + "/pdf"))
                            .header("X-Tab-Id", tabAdmin)
                            .header("Cookie", adminCookie)
                            .GET().build(),
                    HttpResponse.BodyHandlers.ofByteArray()
            );
            assertThat(rDic.statusCode()).isEqualTo(200);
            String textDic = extractPdfText(rDic.body());
            assertThat(textDic).contains("CM-202612-0002");
            assertThat(textDic).contains("Diciembre 2026");
            assertThat(textDic).contains("INFORME INTERNO — SIN VALIDEZ TRIBUTARIA SRI");
            assertThat(textDic).contains("Sin meta configurada");
            assertThat(textDic).contains("Cumplimiento: N/A");
            assertThat(textDic).contains("$175.00");
            assertThat(textDic).contains("$100.00");
            assertThat(textDic).contains("$75.00");
        }
    }

    private static String extractPdfText(byte[] pdfBytes) throws Exception {
        try (PdfReader reader = new PdfReader(pdfBytes)) {
            assertThat(reader.getNumberOfPages()).isGreaterThanOrEqualTo(1);
            PdfTextExtractor extractor = new PdfTextExtractor(reader);
            StringBuilder sb = new StringBuilder();
            for (int i = 1; i <= reader.getNumberOfPages(); i++) {
                String page = extractor.getTextFromPage(i);
                assertThat(page).isNotBlank();
                sb.append(page).append('\n');
            }
            return sb.toString();
        }
    }
}

