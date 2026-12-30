package com.comercialpos.integration;

import com.comercialpos.ComercialPosApplication;
import com.comercialpos.domain.entity.Categoria;
import com.comercialpos.domain.entity.Producto;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.domain.entity.VarianteProducto;
import com.comercialpos.dto.analiticas.DashboardAnaliticasResponse;
import com.comercialpos.dto.analiticas.DesempenoCajeroDto;
import com.comercialpos.dto.caja.AbrirCajaRequest;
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
import com.comercialpos.repository.CategoriaRepository;
import com.comercialpos.repository.ProductoRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.repository.VarianteProductoRepository;
import com.comercialpos.security.AuthenticatedUser;
import com.comercialpos.service.AnaliticasService;
import com.comercialpos.service.CajaService;
import com.comercialpos.service.ClienteService;
import com.comercialpos.service.InventarioService;
import com.comercialpos.service.MetaMensualService;
import com.comercialpos.service.PlanSepareService;
import com.comercialpos.service.VentaService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Prueba de integracion real en PostgreSQL 17 aislado para Analiticas Gerenciales + Metas Mensuales.
 * Valida expresamente el escenario de cruce de mes:
 * - Noviembre 2026: apartado creado y pagado con abonos en noviembre (NO entregado aun) + venta directa.
 * - Diciembre 2026: entrega del apartado de noviembre + nueva venta directa + nuevo apartado ACTIVO sin entrega.
 * Confirma Flyway V1-V6, Hibernate ddl-auto=validate (incluyendo metas_mensuales SMALLINT) y cero doble conteo.
 */
@EnabledIfEnvironmentVariable(named = "TEST_PG_URL", matches = ".+")
class AnaliticasPostgresIT {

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
                        "--app.security.jwt.secret=Isolated_PG_IT_Analiticas_Secret_Key_32B_999!",
                        "--app.security.jwt.expiration-seconds=3600",
                        "--app.security.jwt.cookie-secure=false",
                        "--app.bootstrap.admin.username=",
                        "--app.bootstrap.admin.password="
                );
    }

    @Test
    void cruceDeMesPlanSepareRecaudacionVsActividadCompletadaCajerosRankingYMetasSinDobleConteo() {
        try (ConfigurableApplicationContext ctx = startContext()) {
            UsuarioRepository usuarioRepo = ctx.getBean(UsuarioRepository.class);
            PasswordEncoder encoder = ctx.getBean(PasswordEncoder.class);
            CategoriaRepository catRepo = ctx.getBean(CategoriaRepository.class);
            ProductoRepository prodRepo = ctx.getBean(ProductoRepository.class);
            VarianteProductoRepository varRepo = ctx.getBean(VarianteProductoRepository.class);
            ClienteService clienteService = ctx.getBean(ClienteService.class);
            CajaService cajaService = ctx.getBean(CajaService.class);
            VentaService ventaService = ctx.getBean(VentaService.class);
            PlanSepareService planService = ctx.getBean(PlanSepareService.class);
            InventarioService inventarioService = ctx.getBean(InventarioService.class);
            MetaMensualService metaService = ctx.getBean(MetaMensualService.class);
            AnaliticasService analiticasService = ctx.getBean(AnaliticasService.class);
            JdbcTemplate jdbc = ctx.getBean(JdbcTemplate.class);

            Usuario admin = usuarioRepo.save(new Usuario("admin_an_it", encoder.encode("Pass123!"), "Gerente Analiticas", RolUsuario.ADMINISTRADOR, true));
            Usuario cajeroA = usuarioRepo.save(new Usuario("cajero_a_it", encoder.encode("Pass123!"), "Cajero A", RolUsuario.CAJERO, true));
            Usuario cajeroB = usuarioRepo.save(new Usuario("cajero_b_it", encoder.encode("Pass123!"), "Cajero B", RolUsuario.CAJERO, true));
            Usuario inv = usuarioRepo.save(new Usuario("inv_an_it", encoder.encode("Pass123!"), "Encargado Inv", RolUsuario.ENCARGADO_INVENTARIO, true));

            AuthenticatedUser authAdmin = new AuthenticatedUser(admin.getId(), admin.getUsername(), admin.getNombreCompleto(), RolUsuario.ADMINISTRADOR, true);
            AuthenticatedUser authA = new AuthenticatedUser(cajeroA.getId(), cajeroA.getUsername(), cajeroA.getNombreCompleto(), RolUsuario.CAJERO, true);
            AuthenticatedUser authB = new AuthenticatedUser(cajeroB.getId(), cajeroB.getUsername(), cajeroB.getNombreCompleto(), RolUsuario.CAJERO, true);
            AuthenticatedUser authInv = new AuthenticatedUser(inv.getId(), inv.getUsername(), inv.getNombreCompleto(), RolUsuario.ENCARGADO_INVENTARIO, true);

            ClienteResponse cliente = clienteService.registrarCliente(
                    new CrearClienteRequest("0809998881", "Lucía Mendoza", "0990001112"), authA
            );

            Categoria cat = catRepo.save(new Categoria("Calzado IT", true));
            Producto prodZap = prodRepo.save(new Producto(cat, "Zapato Clásico", null, true));
            VarianteProducto vZap = new VarianteProducto(prodZap, "ZAP-IT-40", "Talla 40", new BigDecimal("25.00"), new BigDecimal("20.00"), true);
            vZap.setStockFisico(20);
            vZap = varRepo.save(vZap);

            Producto prodBolso = prodRepo.save(new Producto(cat, "Bolso Cuero", null, true));
            VarianteProducto vBolso = new VarianteProducto(prodBolso, "BOL-IT-01", "Estándar", new BigDecimal("50.00"), new BigDecimal("45.00"), true);
            vBolso.setStockFisico(10);
            vBolso = varRepo.save(vBolso);

            // Abrir cajas con fondo inicial alto ($500 cada una) para demostrar que NUNCA entra a recaudacion
            cajaService.abrirCaja(new AbrirCajaRequest(new BigDecimal("500.00")), authA);
            cajaService.abrirCaja(new AbrirCajaRequest(new BigDecimal("500.00")), authB);

            // =================================================================
            // NOVIEMBRE 2026:
            // - Venta directa V1 ($50.00 EFECTIVO, 2x ZAP) por Cajero A
            // - Plan Separe P1 ($100.00, 2x BOLSO) creado por Cajero A
            // - Abono 1 ($40.00 EFECTIVO) cobrado por Cajero A
            // - Abono 2 ($60.00 TRANSFERENCIA) cobrado por Cajero B -> P1 queda PAGADO (sin entregar aun)
            // =================================================================
            VentaRegistroResultado vNov = ventaService.registrarVenta(
                    new CrearVentaRequest(List.of(new ItemVentaRequest(vZap.getId(), 2)), new BigDecimal("50.00"), "EFECTIVO", "AUTO", cliente.id(), null, new BigDecimal("50.00")),
                    "it-an-v-nov-0001", authA
            );
            PlanSepareRegistroResultado pNov = planService.crearPlanSepare(
                    new CrearPlanSepareRequest(cliente.id(), List.of(new ItemVentaRequest(vBolso.getId(), 2)), "AUTO", new BigDecimal("100.00"), "Apartado noviembre"),
                    "it-an-ps-nov-0001", authA
            );
            AbonoRegistroResultado ab1 = planService.registrarAbono(
                    pNov.plan().id(),
                    new RegistrarAbonoPlanSepareRequest(new BigDecimal("40.00"), "EFECTIVO", new BigDecimal("40.00"), null),
                    "it-an-ab-nov-0001", authA
            );
            AbonoRegistroResultado ab2 = planService.registrarAbono(
                    pNov.plan().id(),
                    new RegistrarAbonoPlanSepareRequest(new BigDecimal("60.00"), "TRANSFERENCIA", null, "PICHINCHA-NOV-01"),
                    "it-an-ab-nov-0002", authB
            );

            // =================================================================
            // DICIEMBRE 2026:
            // - Entrega de P1 ($100.00) por Cajero B (NO genera cobro nuevo)
            // - Venta directa V2 ($75.00 TARJETA, 3x ZAP) por Cajero B
            // - Nuevo Plan Separe P2 ($50.00, 1x BOLSO) ACTIVO sin entregar creado por Cajero A (sin abonos)
            // - Baja por dano de 2 unidades de ZAP por Encargado Inv
            // - Meta mensual de diciembre = $200.00 (noviembre sin meta configurada)
            // =================================================================
            planService.entregarPlanSepare(pNov.plan().id(), authB);

            VentaRegistroResultado vDic = ventaService.registrarVenta(
                    new CrearVentaRequest(List.of(new ItemVentaRequest(vZap.getId(), 3)), null, "TARJETA", "AUTO", cliente.id(), "AUTH-DIC-01", new BigDecimal("75.00")),
                    "it-an-v-dic-0001", authB
            );
            PlanSepareRegistroResultado pDicActivo = planService.crearPlanSepare(
                    new CrearPlanSepareRequest(cliente.id(), List.of(new ItemVentaRequest(vBolso.getId(), 1)), "AUTO", new BigDecimal("50.00"), "Apartado diciembre activo"),
                    "it-an-ps-dic-0002", authA
            );
            inventarioService.registrarBajaDano(new BajaDanoInventarioRequest(vZap.getId(), 2, "Mancha irreversible"), authInv);
            metaService.guardarMeta(2026, 12, new GuardarMetaMensualRequest(new BigDecimal("200.00")), authAdmin);

            // Ubicar fechas exactas en Noviembre 2026 y Diciembre 2026 (solo en DB aislada de pruebas)
            OffsetDateTime fechaNov = OffsetDateTime.of(2026, 11, 18, 11, 0, 0, 0, EC);
            OffsetDateTime fechaDic = OffsetDateTime.of(2026, 12, 14, 15, 30, 0, 0, EC);

            jdbc.update("UPDATE ventas SET fecha = ? WHERE id = ?", fechaNov, vNov.venta().id());
            jdbc.update("UPDATE movimientos_caja SET fecha = ? WHERE venta_id = ?", fechaNov, vNov.venta().id());
            jdbc.update("UPDATE planes_separe SET fecha_creacion = ?, fecha_entrega = ? WHERE id = ?", fechaNov, fechaDic, pNov.plan().id());
            jdbc.update("UPDATE abonos_plan_separe SET fecha = ? WHERE id IN (?, ?)", fechaNov, ab1.resultado().abono().id(), ab2.resultado().abono().id());
            jdbc.update("UPDATE movimientos_caja SET fecha = ? WHERE abono_plan_separe_id IN (?, ?)", fechaNov, ab1.resultado().abono().id(), ab2.resultado().abono().id());

            jdbc.update("UPDATE ventas SET fecha = ? WHERE id = ?", fechaDic, vDic.venta().id());
            jdbc.update("UPDATE movimientos_caja SET fecha = ? WHERE venta_id = ?", fechaDic, vDic.venta().id());
            jdbc.update("UPDATE planes_separe SET fecha_creacion = ? WHERE id = ?", fechaDic, pDicActivo.plan().id());
            jdbc.update("UPDATE ajustes_inventario SET fecha = ?", fechaDic);

            // =================================================================
            // ASERCIONES NOVIEMBRE 2026
            // =================================================================
            DashboardAnaliticasResponse dashNov = analiticasService.obtenerDashboard(2026, 11, null, null, 6, 10, authAdmin);

            // Actividad completada Nov = SOLO venta directa ($50.00); P1 NO fue entregado en Nov!
            assertThat(dashNov.actividadComercial().ventasPresencialesTotal()).isEqualByComparingTo("50.00");
            assertThat(dashNov.actividadComercial().planSepareEntregadosTotal()).isEqualByComparingTo("0.00");
            assertThat(dashNov.actividadComercial().actividadComercialCompletada()).isEqualByComparingTo("50.00");

            // Recaudacion real Nov = $50 venta + $40 abono EF + $60 abono TRF = $150 (fondo $1000 excluido!)
            assertThat(dashNov.recaudacion().cobrosVentasPresenciales()).isEqualByComparingTo("50.00");
            assertThat(dashNov.recaudacion().abonosPlanSepare()).isEqualByComparingTo("100.00");
            assertThat(dashNov.recaudacion().totalCobrado()).isEqualByComparingTo("150.00");
            assertThat(dashNov.recaudacion().totalEfectivo()).isEqualByComparingTo("90.00");
            assertThat(dashNov.recaudacion().totalTransferencias()).isEqualByComparingTo("60.00");
            assertThat(dashNov.recaudacion().totalTarjetas()).isEqualByComparingTo("0.00");

            // Ranking Nov = SOLO 2 ZAP vendidos directo (0 BOLSO porque no se entrego en Nov)
            assertThat(dashNov.rankingProductos().unidadesVentaDirectaTotal()).isEqualTo(2);
            assertThat(dashNov.rankingProductos().unidadesPlanSepareEntregadoTotal()).isEqualTo(0);
            assertThat(dashNov.rankingProductos().unidadesComercializadasTotal()).isEqualTo(2);

            // Desempeno cajeros Nov: Cajero B cobra el abono de $60 (NO atribuido a Cajero A que creo P1)
            DesempenoCajeroDto novA = dashNov.desempenoCajeros().stream().filter(c -> c.usuarioId().equals(cajeroA.getId())).findFirst().orElseThrow();
            DesempenoCajeroDto novB = dashNov.desempenoCajeros().stream().filter(c -> c.usuarioId().equals(cajeroB.getId())).findFirst().orElseThrow();
            assertThat(novA.valorVentasRegistradas()).isEqualByComparingTo("50.00");
            assertThat(novA.valorAbonosCobrados()).isEqualByComparingTo("40.00");
            assertThat(novA.apartadosCreados()).isEqualTo(1);
            assertThat(novA.entregasRealizadas()).isEqualTo(0);
            assertThat(novB.valorVentasRegistradas()).isEqualByComparingTo("0.00");
            assertThat(novB.valorAbonosCobrados()).isEqualByComparingTo("60.00");
            assertThat(novB.apartadosCreados()).isEqualTo(0);

            // Nov sin meta configurada -> null, nunca 0% ficticio
            assertThat(dashNov.metaMensual().metaConfigurada()).isFalse();
            assertThat(dashNov.metaMensual().porcentajeCumplimiento()).isNull();
            assertThat(dashNov.metaMensual().estadoTexto()).isEqualTo("Sin meta configurada");

            // =================================================================
            // ASERCIONES DICIEMBRE 2026
            // =================================================================
            DashboardAnaliticasResponse dashDic = analiticasService.obtenerDashboard(2026, 12, null, null, 6, 10, authAdmin);

            // Actividad completada Dic = $75 venta directa + $100 P1 entregado = $175 (P2 ACTIVO $50 excluido!)
            assertThat(dashDic.actividadComercial().ventasPresencialesTotal()).isEqualByComparingTo("75.00");
            assertThat(dashDic.actividadComercial().planSepareEntregadosTotal()).isEqualByComparingTo("100.00");
            assertThat(dashDic.actividadComercial().actividadComercialCompletada()).isEqualByComparingTo("175.00");

            // Recaudacion real Dic = SOLO $75 tarjeta (entrega de P1 NO crea cobro duplicado!)
            assertThat(dashDic.recaudacion().cobrosVentasPresenciales()).isEqualByComparingTo("75.00");
            assertThat(dashDic.recaudacion().abonosPlanSepare()).isEqualByComparingTo("0.00");
            assertThat(dashDic.recaudacion().totalCobrado()).isEqualByComparingTo("75.00");
            assertThat(dashDic.recaudacion().totalTarjetas()).isEqualByComparingTo("75.00");

            // Comparacion contra Noviembre: actividad $175 vs $50 (+$125, +250.00%); recaudacion $75 vs $150 (-$75, -50.00%)
            assertThat(dashDic.comparacionPeriodoAnterior().actividadComercialAnterior()).isEqualByComparingTo("50.00");
            assertThat(dashDic.comparacionPeriodoAnterior().variacionActividadMonto()).isEqualByComparingTo("125.00");
            assertThat(dashDic.comparacionPeriodoAnterior().variacionActividadPorcentaje()).isEqualByComparingTo("250.00");
            assertThat(dashDic.comparacionPeriodoAnterior().recaudacionAnterior()).isEqualByComparingTo("150.00");
            assertThat(dashDic.comparacionPeriodoAnterior().variacionRecaudacionPorcentaje()).isEqualByComparingTo("-50.00");

            // Ranking Dic: 3 ZAP venta directa + 2 BOLSO Plan Separe entregado = 5 unidades (P2 ACTIVO excluido!)
            assertThat(dashDic.rankingProductos().unidadesVentaDirectaTotal()).isEqualTo(3);
            assertThat(dashDic.rankingProductos().unidadesPlanSepareEntregadoTotal()).isEqualTo(2);
            assertThat(dashDic.rankingProductos().unidadesComercializadasTotal()).isEqualTo(5);

            // Desempeno cajeros Dic: Cajero B hizo venta $75 y entrega $100; Cajero A creo P2 $50
            DesempenoCajeroDto dicB = dashDic.desempenoCajeros().stream().filter(c -> c.usuarioId().equals(cajeroB.getId())).findFirst().orElseThrow();
            assertThat(dicB.valorVentasRegistradas()).isEqualByComparingTo("75.00");
            assertThat(dicB.entregasRealizadas()).isEqualTo(1);
            assertThat(dicB.valorEntregasRealizadas()).isEqualByComparingTo("100.00");
            assertThat(dicB.actividadComercialAtribuida()).isEqualByComparingTo("175.00");
            assertThat(dicB.totalRecaudadoCajero()).isEqualByComparingTo("75.00");

            // Meta mensual Dic: $175 / $200 = 87.50%, restante $25.00
            assertThat(dashDic.metaMensual().metaConfigurada()).isTrue();
            assertThat(dashDic.metaMensual().actividadComercialCompletada()).isEqualByComparingTo("175.00");
            assertThat(dashDic.metaMensual().porcentajeCumplimiento()).isEqualByComparingTo("87.50");
            assertThat(dashDic.metaMensual().montoRestante()).isEqualByComparingTo("25.00");

            // Snapshot actual Plan Separe: 1 ACTIVO (P2, $50 pendiente, 1 unidad reservada)
            assertThat(dashDic.planSepare().snapshotActual().esEstadoActual()).isTrue();
            assertThat(dashDic.planSepare().snapshotActual().apartadosActivosActuales()).isEqualTo(1);
            assertThat(dashDic.planSepare().snapshotActual().saldoPendienteActivoActual()).isEqualByComparingTo("50.00");
            assertThat(dashDic.planSepare().snapshotActual().unidadesReservadasActuales()).isEqualTo(1L);

            // Perdidas por danos PD-07: 2 unidades
            assertThat(dashDic.perdidasDanos().totalRegistrosBaja()).isEqualTo(1);
            assertThat(dashDic.perdidasDanos().totalUnidadesDanadas()).isEqualTo(2);

            // Evolucion mensual: 6 meses (jul..dic 2026), nov y dic reflejan exactamente las cifras separadas
            assertThat(dashDic.evolucionMensual()).hasSize(6);
            assertThat(dashDic.evolucionMensual().get(4).clave()).isEqualTo("2026-11");
            assertThat(dashDic.evolucionMensual().get(4).actividadComercialCompletada()).isEqualByComparingTo("50.00");
            assertThat(dashDic.evolucionMensual().get(4).totalRecaudado()).isEqualByComparingTo("150.00");
            assertThat(dashDic.evolucionMensual().get(5).clave()).isEqualTo("2026-12");
            assertThat(dashDic.evolucionMensual().get(5).actividadComercialCompletada()).isEqualByComparingTo("175.00");
            assertThat(dashDic.evolucionMensual().get(5).totalRecaudado()).isEqualByComparingTo("75.00");
        }
    }
}

