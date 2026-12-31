package com.comercialpos.integration;

import com.comercialpos.ComercialPosApplication;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.dto.caja.AbrirCajaRequest;
import com.comercialpos.dto.catalogo.CategoriaRequest;
import com.comercialpos.dto.catalogo.CategoriaResponse;
import com.comercialpos.dto.catalogo.ProductoRequest;
import com.comercialpos.dto.catalogo.ProductoResponse;
import com.comercialpos.dto.catalogo.VarianteRequest;
import com.comercialpos.dto.catalogo.VarianteResponse;
import com.comercialpos.dto.cliente.ClienteResponse;
import com.comercialpos.dto.cliente.CrearClienteRequest;
import com.comercialpos.dto.inventario.EntradaInventarioRequest;
import com.comercialpos.dto.plansepare.CrearPlanSepareRequest;
import com.comercialpos.dto.plansepare.PlanSepareRegistroResultado;
import com.comercialpos.dto.venta.CrearVentaRequest;
import com.comercialpos.dto.venta.ItemVentaRequest;
import com.comercialpos.dto.venta.VentaRegistroResultado;
import com.comercialpos.exception.BusinessConflictException;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.repository.CategoriaRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.repository.VarianteProductoRepository;
import com.comercialpos.security.AuthenticatedUser;
import com.comercialpos.service.CajaService;
import com.comercialpos.service.CatalogoService;
import com.comercialpos.service.ClienteService;
import com.comercialpos.service.InventarioService;
import com.comercialpos.service.PlanSepareService;
import com.comercialpos.service.VentaService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Integración real en PostgreSQL 17 aislado para la Fase 9D.2A (SKU automático por categoría).
 * Verifica Flyway V1-V8, Hibernate ddl-auto=validate, prefijos únicos permanentes,
 * concurrencia real con SELECT FOR UPDATE y REQUIRES_NEW, salto de SKU históricos,
 * inmutabilidad de SKU, rollback ante error e integridad con Ventas, Plan Separe e Inventario.
 */
@EnabledIfEnvironmentVariable(named = "TEST_PG_URL", matches = ".+")
class CatalogoSkuPostgresIT {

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
                        "--app.security.jwt.secret=Isolated_PG_IT_Sku_Secret_Key_Minimum_32B_123!",
                        "--app.security.jwt.expiration-seconds=3600",
                        "--app.security.jwt.cookie-secure=false",
                        "--app.bootstrap.admin.username=",
                        "--app.bootstrap.admin.password="
                );
    }

    @Test
    void skuAutomaticoConcurrenciaColisionesInmutabilidadYIntegridadOperativaEnPostgresReal() throws Exception {
        try (ConfigurableApplicationContext ctx = startContext()) {
            CatalogoService catalogoService = ctx.getBean(CatalogoService.class);
            CategoriaRepository categoriaRepo = ctx.getBean(CategoriaRepository.class);
            VarianteProductoRepository varianteRepo = ctx.getBean(VarianteProductoRepository.class);
            UsuarioRepository usuarioRepo = ctx.getBean(UsuarioRepository.class);
            PasswordEncoder encoder = ctx.getBean(PasswordEncoder.class);
            InventarioService inventarioService = ctx.getBean(InventarioService.class);
            CajaService cajaService = ctx.getBean(CajaService.class);
            VentaService ventaService = ctx.getBean(VentaService.class);
            ClienteService clienteService = ctx.getBean(ClienteService.class);
            PlanSepareService planSepareService = ctx.getBean(PlanSepareService.class);
            JdbcTemplate jdbc = ctx.getBean(JdbcTemplate.class);

            // 1. Primera categoría, prefijo permanente y primer SKU automático
            CategoriaResponse calzado = catalogoService.crearCategoria(new CategoriaRequest("Calzado", true));
            CategoriaResponse maquillaje = catalogoService.crearCategoria(new CategoriaRequest("Maquillaje", true));
            CategoriaResponse hogar = catalogoService.crearCategoria(new CategoriaRequest("Hogar", true));

            assertThat(calzado.prefijoSku()).isEqualTo("CAL");
            assertThat(maquillaje.prefijoSku()).isEqualTo("MAQ");
            assertThat(hogar.prefijoSku()).isEqualTo("HOG");

            // Insertar SKU históricos manuales directamente (como registros previos a V8),
            // incluido un histórico que colisiona con CAL-000001
            ProductoResponse prodZapato = catalogoService.crearProducto(
                    new ProductoRequest(calzado.id(), "Zapatos deportivos negros", "Histórico", true, 3)
            );
            assertThat(prodZapato.categoriaPrefijoSku()).isEqualTo("CAL");

            jdbc.update(
                    "INSERT INTO variantes_producto (producto_id, sku, atributo, precio_minorista, precio_mayorista, stock_fisico, stock_reservado, activo) "
                            + "VALUES (?, 'ZAP-NEG-39', 'Negro / Talla 39', 25.00, 21.00, 10, 0, true)",
                    prodZapato.id()
            );
            jdbc.update(
                    "INSERT INTO variantes_producto (producto_id, sku, atributo, precio_minorista, precio_mayorista, stock_fisico, stock_reservado, activo) "
                            + "VALUES (?, 'CAL-000001', 'Histórico colisionado', 25.00, 21.00, 0, 0, true)",
                    prodZapato.id()
            );

            // 2. Nueva variante en producto existente con colisión histórica -> salta CAL-000001 y asigna CAL-000002
            VarianteResponse varSalto = catalogoService.crearVariante(
                    prodZapato.id(),
                    new VarianteRequest("IGNORAR-MANUAL", "Negro / Talla 41", new BigDecimal("25.00"), new BigDecimal("21.00"), true)
            );
            assertThat(varSalto.sku()).isEqualTo("CAL-000002");

            // 3. Producto simple y consecutivo independiente en otra categoría (Maquillaje -> MAQ-000001)
            ProductoResponse prodLabial = catalogoService.crearProducto(
                    new ProductoRequest(maquillaje.id(), "Labial mate", null, true, null)
            );
            VarianteResponse varSimple = catalogoService.crearVariante(
                    prodLabial.id(),
                    new VarianteRequest(null, null, new BigDecimal("6.50"), new BigDecimal("5.00"), true)
            );
            assertThat(varSimple.sku()).isEqualTo("MAQ-000001");
            assertThat(varSimple.atributo()).isEqualTo("Estándar");

            // Desactivar MAQ-000001 NO debe reutilizar el código al crear la siguiente variante
            catalogoService.actualizarVariante(
                    varSimple.id(),
                    new VarianteRequest(null, "Estándar", new BigDecimal("6.50"), new BigDecimal("5.00"), false)
            );
            VarianteResponse varMaq2 = catalogoService.crearVariante(
                    prodLabial.id(),
                    new VarianteRequest(null, "Tono Rojo", new BigDecimal("7.00"), new BigDecimal("5.50"), true)
            );
            assertThat(varMaq2.sku()).isEqualTo("MAQ-000002");

            // 4. Edición de variante: compatible sin SKU o con el SKU exacto; rechaza cualquier intento de cambio
            VarianteResponse editSinSku = catalogoService.actualizarVariante(
                    varSalto.id(),
                    new VarianteRequest(null, "Negro / Talla 41 Mate", new BigDecimal("26.00"), new BigDecimal("22.00"), true)
            );
            assertThat(editSinSku.sku()).isEqualTo("CAL-000002");

            VarianteResponse editConMismoSku = catalogoService.actualizarVariante(
                    varSalto.id(),
                    new VarianteRequest("CAL-000002", "Negro / Talla 41 Mate", new BigDecimal("26.50"), new BigDecimal("22.00"), true)
            );
            assertThat(editConMismoSku.sku()).isEqualTo("CAL-000002");

            assertThatThrownBy(() -> catalogoService.actualizarVariante(
                    varSalto.id(),
                    new VarianteRequest("CAL-999999", "Intento cambio", new BigDecimal("26.50"), new BigDecimal("22.00"), true)
            ))
                    .isInstanceOf(BusinessValidationException.class)
                    .hasMessageContaining("inmutable");

            // 5. Índice único insensible a mayúsculas en PostgreSQL (uq_variantes_producto_sku_upper)
            assertThatThrownBy(() -> jdbc.update(
                    "INSERT INTO variantes_producto (producto_id, sku, atributo, precio_minorista, precio_mayorista, stock_fisico, stock_reservado, activo) "
                            + "VALUES (?, 'cal-000002', 'Duplicado minúsculas', 20.00, 18.00, 0, 0, true)",
                    prodZapato.id()
            )).isInstanceOf(DataIntegrityViolationException.class);

            // 6. Renombrar categoría NO regenera prefijo ni SKU existentes
            CategoriaResponse calzadoRenombrado = catalogoService.actualizarCategoria(
                    calzado.id(),
                    new CategoriaRequest("Zapatos y Botas", true)
            );
            assertThat(calzadoRenombrado.prefijoSku()).isEqualTo("CAL");
            VarianteResponse varTrasRenombre = catalogoService.crearVariante(
                    prodZapato.id(),
                    new VarianteRequest(null, "Negro / Talla 42", new BigDecimal("25.00"), new BigDecimal("21.00"), true)
            );
            assertThat(varTrasRenombre.sku()).isEqualTo("CAL-000003");

            // 7. Cambiar categoría de un producto conserva sus SKU previos; nuevas variantes usan la categoría vigente
            catalogoService.actualizarProducto(
                    prodZapato.id(),
                    new ProductoRequest(hogar.id(), "Zapatos deportivos negros", "Movido a Hogar", true, 3)
            );
            VarianteResponse varNuevaCategoria = catalogoService.crearVariante(
                    prodZapato.id(),
                    new VarianteRequest(null, "Edición Hogar", new BigDecimal("25.00"), new BigDecimal("21.00"), true)
            );
            assertThat(varNuevaCategoria.sku()).isEqualTo("HOG-000001");
            // Verificar que los SKU históricos y anteriores del mismo producto siguen intactos
            List<String> skusProducto = catalogoService.listarVariantesPorProducto(prodZapato.id())
                    .stream().map(VarianteResponse::sku).toList();
            assertThat(skusProducto).containsExactlyInAnyOrder(
                    "ZAP-NEG-39", "CAL-000001", "CAL-000002", "CAL-000003", "HOG-000001"
            );

            // 8. Rollback ante error: validación inválida NO altera ultimo_consecutivo_sku
            long contadorAntesError = categoriaRepo.findById(hogar.id()).orElseThrow().getUltimoConsecutivoSku();
            assertThatThrownBy(() -> catalogoService.crearVariante(
                    prodZapato.id(),
                    new VarianteRequest(null, "Precio inválido", new BigDecimal("10.00"), new BigDecimal("15.00"), true)
            )).isInstanceOf(BusinessValidationException.class);
            long contadorDespuesError = categoriaRepo.findById(hogar.id()).orElseThrow().getUltimoConsecutivoSku();
            assertThat(contadorDespuesError).isEqualTo(contadorAntesError);

            // 9. Concurrencia real: 8 hilos creando variantes simultáneamente en la misma categoría (Hogar)
            int hilosVariantes = 8;
            ExecutorService poolVar = Executors.newFixedThreadPool(hilosVariantes);
            try {
                CountDownLatch latch = new CountDownLatch(1);
                List<Future<VarianteResponse>> futures = new ArrayList<>();
                for (int i = 1; i <= hilosVariantes; i++) {
                    final int idx = i;
                    futures.add(poolVar.submit(() -> {
                        latch.await();
                        return catalogoService.crearVariante(
                                prodZapato.id(),
                                new VarianteRequest(null, "Concurrente #" + idx, new BigDecimal("25.00"), new BigDecimal("21.00"), true)
                        );
                    }));
                }
                latch.countDown();
                Set<String> skusConcurrentes = new HashSet<>();
                for (Future<VarianteResponse> f : futures) {
                    skusConcurrentes.add(f.get().sku());
                }
                assertThat(skusConcurrentes).hasSize(hilosVariantes);
                assertThat(skusConcurrentes).containsExactlyInAnyOrder(
                        "HOG-000002", "HOG-000003", "HOG-000004", "HOG-000005",
                        "HOG-000006", "HOG-000007", "HOG-000008", "HOG-000009"
                );
            } finally {
                poolVar.shutdownNow();
            }
            assertThat(categoriaRepo.findById(hogar.id()).orElseThrow().getUltimoConsecutivoSku()).isEqualTo(9L);

            // 10. Concurrencia real: 6 hilos creando categorías simultáneas con prefijo coincidente (CAL -> CAL2..CAL7)
            List<String> nombresColision = List.of(
                    "Calcetines", "Calentadores", "Calendarios", "Calculadoras", "Calcomanías", "Calefactores"
            );
            ExecutorService poolCat = Executors.newFixedThreadPool(nombresColision.size());
            try {
                CountDownLatch latch = new CountDownLatch(1);
                List<Future<CategoriaResponse>> futures = new ArrayList<>();
                for (String nombre : nombresColision) {
                    futures.add(poolCat.submit(() -> {
                        latch.await();
                        return catalogoService.crearCategoria(new CategoriaRequest(nombre, true));
                    }));
                }
                latch.countDown();
                Set<String> prefijosGenerados = new HashSet<>();
                for (Future<CategoriaResponse> f : futures) {
                    prefijosGenerados.add(f.get().prefijoSku());
                }
                assertThat(prefijosGenerados).hasSize(nombresColision.size());
                assertThat(prefijosGenerados).containsExactlyInAnyOrder(
                        "CAL2", "CAL3", "CAL4", "CAL5", "CAL6", "CAL7"
                );
            } finally {
                poolCat.shutdownNow();
            }

            // 11. Concurrencia real por NOMBRE duplicado -> exactamente 1 gana y 1 recibe BusinessConflictException (409)
            ExecutorService poolDup = Executors.newFixedThreadPool(2);
            try {
                CountDownLatch latch = new CountDownLatch(1);
                Future<Boolean> f1 = poolDup.submit(() -> {
                    latch.await();
                    try {
                        catalogoService.crearCategoria(new CategoriaRequest("Juguetes Únicos", true));
                        return true;
                    } catch (BusinessConflictException ex) {
                        return false;
                    }
                });
                Future<Boolean> f2 = poolDup.submit(() -> {
                    latch.await();
                    try {
                        catalogoService.crearCategoria(new CategoriaRequest("Juguetes Únicos", true));
                        return true;
                    } catch (BusinessConflictException ex) {
                        return false;
                    }
                });
                latch.countDown();
                assertThat(f1.get() ^ f2.get())
                        .as("Exactamente un hilo debe crear la categoría y el otro recibir 409 por nombre duplicado")
                        .isTrue();
            } finally {
                poolDup.shutdownNow();
            }

            // 12. Integridad operativa con Inventario, Ventas y Plan Separe usando SKU histórico + SKU automático
            Usuario invUser = usuarioRepo.save(new Usuario("inv_sku_it", encoder.encode("Pass123!"), "Inv SKU", RolUsuario.ENCARGADO_INVENTARIO, true));
            Usuario cajUser = usuarioRepo.save(new Usuario("caj_sku_it", encoder.encode("Pass123!"), "Caj SKU", RolUsuario.CAJERO, true));
            AuthenticatedUser authInv = new AuthenticatedUser(invUser.getId(), invUser.getUsername(), invUser.getNombreCompleto(), RolUsuario.ENCARGADO_INVENTARIO, true);
            AuthenticatedUser authCaj = new AuthenticatedUser(cajUser.getId(), cajUser.getUsername(), cajUser.getNombreCompleto(), RolUsuario.CAJERO, true);

            Long idHistorico = jdbc.queryForObject(
                    "SELECT id FROM variantes_producto WHERE sku = ?",
                    Long.class,
                    "ZAP-NEG-39"
            );
            inventarioService.registrarEntrada(new EntradaInventarioRequest(varMaq2.id(), 5, "Entrada inicial MAQ"), authInv);
            cajaService.abrirCaja(new AbrirCajaRequest(new BigDecimal("50.00")), authCaj);

            VentaRegistroResultado venta = ventaService.registrarVenta(
                    new CrearVentaRequest(
                            List.of(
                                    new ItemVentaRequest(idHistorico, 1),
                                    new ItemVentaRequest(varMaq2.id(), 1)
                            ),
                            new BigDecimal("40.00"),
                            "EFECTIVO",
                            "AUTO",
                            null,
                            null,
                            new BigDecimal("32.00")
                    ),
                    "it-sku-venta-0001",
                    authCaj
            );
            assertThat(venta.venta().detalles())
                    .extracting(d -> d.sku())
                    .containsExactlyInAnyOrder("ZAP-NEG-39", "MAQ-000002");

            ClienteResponse cliente = clienteService.registrarCliente(
                    new CrearClienteRequest("0805556661", "Cliente SKU", "0991112223"),
                    authCaj
            );
            PlanSepareRegistroResultado plan = planSepareService.crearPlanSepare(
                    new CrearPlanSepareRequest(
                            cliente.id(),
                            List.of(new ItemVentaRequest(varMaq2.id(), 2)),
                            "AUTO",
                            new BigDecimal("14.00"),
                            "Apartado SKU automático"
                    ),
                    "it-sku-plan-0001",
                    authCaj
            );
            assertThat(plan.plan().detalles().get(0).sku()).isEqualTo("MAQ-000002");
            assertThat(varianteRepo.findById(idHistorico).orElseThrow().getStockFisico()).isEqualTo(9);
            assertThat(varianteRepo.findById(varMaq2.id()).orElseThrow().getStockDisponible()).isEqualTo(2);
        }
    }
}

