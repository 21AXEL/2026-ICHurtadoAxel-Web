package com.comercialpos.integration;

import com.comercialpos.ComercialPosApplication;
import com.comercialpos.domain.entity.Categoria;
import com.comercialpos.domain.entity.EstadoCuadreCaja;
import com.comercialpos.domain.entity.EstadoSesionCaja;
import com.comercialpos.domain.entity.Producto;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.TipoMonedaArqueo;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.domain.entity.VarianteProducto;
import com.comercialpos.dto.caja.AbrirCajaRequest;
import com.comercialpos.dto.caja.CerrarCajaRequest;
import com.comercialpos.dto.caja.DenominacionArqueoRequest;
import com.comercialpos.dto.caja.DetalleSesionCajaResponse;
import com.comercialpos.dto.caja.SesionCajaResponse;
import com.comercialpos.dto.venta.CrearVentaRequest;
import com.comercialpos.dto.venta.ItemVentaRequest;
import com.comercialpos.exception.BusinessConflictException;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.repository.ArqueoDenominacionRepository;
import com.comercialpos.repository.CategoriaRepository;
import com.comercialpos.repository.MovimientoCajaRepository;
import com.comercialpos.repository.ProductoRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.repository.VarianteProductoRepository;
import com.comercialpos.repository.VentaRepository;
import com.comercialpos.security.AuthenticatedUser;
import com.comercialpos.service.CajaService;
import com.comercialpos.service.VentaService;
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
import java.util.concurrent.atomic.AtomicBoolean;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Prueba de integracion real contra PostgreSQL 17 aislado (nunca contra la base de desarrollo).
 * Valida Flyway V1+V2+V3, Hibernate ddl-auto=validate para ArqueoDenominacion,
 * cuadre exacto, faltante, sobrante, cierre duplicado, bloqueo post-cierre y
 * concurrencia real entre venta y cierre de caja bajo PESSIMISTIC_WRITE.
 */
@EnabledIfEnvironmentVariable(named = "TEST_PG_URL", matches = ".+")
class CajaCierrePostgresIT {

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
                        "--app.security.jwt.secret=Isolated_PG_IT_Caja_Secret_Key_Min_32_Bytes_9999!",
                        "--app.security.jwt.expiration-seconds=3600",
                        "--app.security.jwt.cookie-secure=false",
                        "--app.bootstrap.admin.username=",
                        "--app.bootstrap.admin.password="
                );
    }

    @Test
    void arqueoCierreCuadradoFaltanteSobranteYConcurrenciaVentaVsCierreEnPostgresReal() throws Exception {
        try (ConfigurableApplicationContext ctx = startContext()) {
            UsuarioRepository usuarioRepo = ctx.getBean(UsuarioRepository.class);
            PasswordEncoder encoder = ctx.getBean(PasswordEncoder.class);
            CategoriaRepository categoriaRepo = ctx.getBean(CategoriaRepository.class);
            ProductoRepository productoRepo = ctx.getBean(ProductoRepository.class);
            VarianteProductoRepository varianteRepo = ctx.getBean(VarianteProductoRepository.class);
            ArqueoDenominacionRepository arqueoRepo = ctx.getBean(ArqueoDenominacionRepository.class);
            VentaRepository ventaRepo = ctx.getBean(VentaRepository.class);
            MovimientoCajaRepository movRepo = ctx.getBean(MovimientoCajaRepository.class);
            CajaService cajaService = ctx.getBean(CajaService.class);
            VentaService ventaService = ctx.getBean(VentaService.class);

            Usuario cajero = usuarioRepo.saveAndFlush(new Usuario(
                    "esme_it_caja", encoder.encode("ClaveIT123!"), "Esmeralda IT Caja", RolUsuario.CAJERO, true
            ));
            AuthenticatedUser authCajero = new AuthenticatedUser(
                    cajero.getId(), cajero.getUsername(), cajero.getNombreCompleto(), RolUsuario.CAJERO, true
            );

            Categoria cat = categoriaRepo.saveAndFlush(new Categoria("Calzado Caja IT", true));
            Producto prod = productoRepo.saveAndFlush(new Producto(cat, "Zapatos Caja IT", null, true));
            VarianteProducto var = new VarianteProducto(
                    prod, "ZAP-CAJA-IT-39", "Negro / Talla 39",
                    new BigDecimal("25.00"), new BigDecimal("21.00"), true
            );
            var.setStockFisico(20);
            var.setStockReservado(0);
            var = varianteRepo.saveAndFlush(var);
            Long varianteId = var.getId();

            // =================================================================
            // TURNO 1: Fondo $50 + Efectivo ($50 + $25) = $125.00 + Transferencia $25 + Tarjeta $25 -> CUADRADA
            // =================================================================
            SesionCajaResponse turno1 = cajaService.abrirCaja(new AbrirCajaRequest(new BigDecimal("50.00")), authCajero);

            ventaService.registrarVenta(
                    new CrearVentaRequest(List.of(new ItemVentaRequest(varianteId, 2)), new BigDecimal("50.00"), "EFECTIVO", "MINORISTA"),
                    "caja-it-vta-0001",
                    authCajero
            );
            ventaService.registrarVenta(
                    new CrearVentaRequest(List.of(new ItemVentaRequest(varianteId, 1)), new BigDecimal("30.00"), "EFECTIVO", "MINORISTA"),
                    "caja-it-vta-0002",
                    authCajero
            );
            ventaService.registrarVenta(
                    new CrearVentaRequest(List.of(new ItemVentaRequest(varianteId, 1)), null, "TRANSFERENCIA", "MINORISTA", null, "TRF-CAJA-IT-001"),
                    "caja-it-vta-0003",
                    authCajero
            );
            ventaService.registrarVenta(
                    new CrearVentaRequest(List.of(new ItemVentaRequest(varianteId, 1)), null, "TARJETA", "MINORISTA", null, "AUTH-CAJA-IT-001"),
                    "caja-it-vta-0004",
                    authCajero
            );

            // Resumen en vivo: efectivo esperado DEBE ser exactamente $125.00 (solo efectivo fisico),
            // transferencias $25.00 y tarjetas $25.00 totalmente separados
            DetalleSesionCajaResponse resumen1 = cajaService.obtenerResumenCajaActual(authCajero);
            assertThat(resumen1.resumenFinanciero().montoInicial()).isEqualByComparingTo("50.00");
            assertThat(resumen1.resumenFinanciero().totalVentasEfectivo()).isEqualByComparingTo("75.00");
            assertThat(resumen1.resumenFinanciero().cantidadVentasEfectivo()).isEqualTo(2);
            assertThat(resumen1.resumenFinanciero().totalVentasTransferencia()).isEqualByComparingTo("25.00");
            assertThat(resumen1.resumenFinanciero().cantidadVentasTransferencia()).isEqualTo(1);
            assertThat(resumen1.resumenFinanciero().totalVentasTarjeta()).isEqualByComparingTo("25.00");
            assertThat(resumen1.resumenFinanciero().cantidadVentasTarjeta()).isEqualTo(1);
            assertThat(resumen1.resumenFinanciero().totalEfectivoEsperado()).isEqualByComparingTo("125.00");
            assertThat(resumen1.resumenFinanciero().totalTransferencias()).isEqualByComparingTo("25.00");
            assertThat(resumen1.resumenFinanciero().totalTarjetas()).isEqualByComparingTo("25.00");

            // Cierre exacto USD ($125.00) -> CUADRADA, congelando transferencias=$25.00 y tarjetas=$25.00
            DetalleSesionCajaResponse cierre1 = cajaService.cerrarCaja(
                    new CerrarCajaRequest(
                            List.of(
                                    new DenominacionArqueoRequest(TipoMonedaArqueo.BILLETE, new BigDecimal("50.00"), 2),
                                    new DenominacionArqueoRequest(TipoMonedaArqueo.BILLETE, new BigDecimal("20.00"), 1),
                                    new DenominacionArqueoRequest(TipoMonedaArqueo.BILLETE, new BigDecimal("1.00"), 4),
                                    new DenominacionArqueoRequest(TipoMonedaArqueo.MONEDA, new BigDecimal("1.00"), 1)
                            ),
                            "Turno 1 cuadrado con tres medios de pago"
                    ),
                    authCajero
            );
            assertThat(cierre1.sesion().estado()).isEqualTo(EstadoSesionCaja.CERRADA);
            assertThat(cierre1.sesion().totalEfectivoEsperado()).isEqualByComparingTo("125.00");
            assertThat(cierre1.sesion().totalContadoEfectivo()).isEqualByComparingTo("125.00");
            assertThat(cierre1.sesion().diferenciaEfectivo()).isEqualByComparingTo("0.00");
            assertThat(cierre1.sesion().totalTransferencias()).isEqualByComparingTo("25.00");
            assertThat(cierre1.sesion().totalTarjetas()).isEqualByComparingTo("25.00");
            assertThat(cierre1.resultadoCuadre()).isEqualTo(EstadoCuadreCaja.CUADRADA);
            assertThat(arqueoRepo.findBySesionCajaIdOrderByTipoMonedaAscValorDenominacionDesc(turno1.id())).hasSize(4);

            // Cierre duplicado -> 409 Conflict
            assertThatThrownBy(() -> cajaService.cerrarCaja(
                    new CerrarCajaRequest(
                            List.of(new DenominacionArqueoRequest(TipoMonedaArqueo.BILLETE, new BigDecimal("1.00"), 0)),
                            null
                    ),
                    authCajero
            )).isInstanceOf(BusinessConflictException.class);

            // Venta posterior sobre caja cerrada -> 400 BusinessValidationException
            assertThatThrownBy(() -> ventaService.registrarVenta(
                    new CrearVentaRequest(List.of(new ItemVentaRequest(varianteId, 1)), new BigDecimal("25.00"), "EFECTIVO", "MINORISTA"),
                    "caja-it-vta-postcierre",
                    authCajero
            )).isInstanceOf(BusinessValidationException.class);

            // =================================================================
            // TURNO 2: FALTANTE ($20.00 esperado, $18.75 contado -> -1.25)
            // =================================================================
            cajaService.abrirCaja(new AbrirCajaRequest(new BigDecimal("20.00")), authCajero);
            DetalleSesionCajaResponse cierre2 = cajaService.cerrarCaja(
                    new CerrarCajaRequest(
                            List.of(
                                    new DenominacionArqueoRequest(TipoMonedaArqueo.BILLETE, new BigDecimal("10.00"), 1),
                                    new DenominacionArqueoRequest(TipoMonedaArqueo.BILLETE, new BigDecimal("5.00"), 1),
                                    new DenominacionArqueoRequest(TipoMonedaArqueo.MONEDA, new BigDecimal("1.00"), 3),
                                    new DenominacionArqueoRequest(TipoMonedaArqueo.MONEDA, new BigDecimal("0.25"), 3)
                            ),
                            "Faltante de $1.25"
                    ),
                    authCajero
            );
            assertThat(cierre2.sesion().diferenciaEfectivo()).isEqualByComparingTo("-1.25");
            assertThat(cierre2.resultadoCuadre()).isEqualTo(EstadoCuadreCaja.FALTANTE);

            // =================================================================
            // TURNO 3: SOBRANTE ($10.00 esperado, $10.16 contado -> +0.16)
            // =================================================================
            cajaService.abrirCaja(new AbrirCajaRequest(new BigDecimal("10.00")), authCajero);
            DetalleSesionCajaResponse cierre3 = cajaService.cerrarCaja(
                    new CerrarCajaRequest(
                            List.of(
                                    new DenominacionArqueoRequest(TipoMonedaArqueo.BILLETE, new BigDecimal("10.00"), 1),
                                    new DenominacionArqueoRequest(TipoMonedaArqueo.MONEDA, new BigDecimal("0.10"), 1),
                                    new DenominacionArqueoRequest(TipoMonedaArqueo.MONEDA, new BigDecimal("0.05"), 1),
                                    new DenominacionArqueoRequest(TipoMonedaArqueo.MONEDA, new BigDecimal("0.01"), 1)
                            ),
                            "Sobrante de $0.16"
                    ),
                    authCajero
            );
            assertThat(cierre3.sesion().diferenciaEfectivo()).isEqualByComparingTo("0.16");
            assertThat(cierre3.resultadoCuadre()).isEqualTo(EstadoCuadreCaja.SOBRANTE);

            // =================================================================
            // TURNO 4: CONCURRENCIA REAL VENTA vs CIERRE EN POSTGRESQL 17
            // =================================================================
            SesionCajaResponse turno4 = cajaService.abrirCaja(new AbrirCajaRequest(new BigDecimal("40.00")), authCajero);
            long ventasAntes = ventaRepo.count();

            ExecutorService pool = Executors.newFixedThreadPool(2);
            CountDownLatch gate = new CountDownLatch(1);
            AtomicBoolean ventaConfirmada = new AtomicBoolean(false);
            AtomicBoolean ventaRechazadaPorCajaCerrada = new AtomicBoolean(false);

            Future<?> futureVenta = pool.submit(() -> {
                try {
                    gate.await();
                    ventaService.registrarVenta(
                            new CrearVentaRequest(List.of(new ItemVentaRequest(varianteId, 1)), new BigDecimal("25.00"), "EFECTIVO", "MINORISTA"),
                            "caja-it-conc-venta-001",
                            authCajero
                    );
                    ventaConfirmada.set(true);
                } catch (BusinessValidationException ex) {
                    ventaRechazadaPorCajaCerrada.set(true);
                } catch (Exception ex) {
                    throw new RuntimeException(ex);
                }
            });

            Future<DetalleSesionCajaResponse> futureCierre = pool.submit(() -> {
                gate.await();
                return cajaService.cerrarCaja(
                        new CerrarCajaRequest(
                                List.of(new DenominacionArqueoRequest(TipoMonedaArqueo.BILLETE, new BigDecimal("20.00"), 2)),
                                "Cierre concurrente con venta"
                        ),
                        authCajero
                );
            });

            gate.countDown();
            futureVenta.get();
            DetalleSesionCajaResponse cierre4 = futureCierre.get();
            pool.shutdown();

            // O la venta entro antes del cierre (esperado $65.00, 1 venta nueva)
            // O el cierre entro antes y rechazo la venta (esperado $40.00, 0 ventas nuevas).
            // Nunca una venta huerfana fuera del esperado congelado!
            assertThat(cierre4.sesion().estado()).isEqualTo(EstadoSesionCaja.CERRADA);
            if (ventaConfirmada.get()) {
                assertThat(ventaRechazadaPorCajaCerrada.get()).isFalse();
                assertThat(cierre4.sesion().totalEfectivoEsperado()).isEqualByComparingTo("65.00");
                assertThat(cierre4.sesion().diferenciaEfectivo()).isEqualByComparingTo("-25.00");
                assertThat(ventaRepo.count()).isEqualTo(ventasAntes + 1);
                assertThat(movRepo.findBySesionCajaIdOrderByFechaAscIdAsc(turno4.id())).hasSize(1);
            } else {
                assertThat(ventaRechazadaPorCajaCerrada.get()).isTrue();
                assertThat(cierre4.sesion().totalEfectivoEsperado()).isEqualByComparingTo("40.00");
                assertThat(cierre4.sesion().diferenciaEfectivo()).isEqualByComparingTo("0.00");
                assertThat(ventaRepo.count()).isEqualTo(ventasAntes);
                assertThat(movRepo.findBySesionCajaIdOrderByFechaAscIdAsc(turno4.id())).isEmpty();
            }

            // Consulta gerencial de detalle del turno 1 conserva todo el arqueo historico
            DetalleSesionCajaResponse supervisionTurno1 = cajaService.obtenerDetalleSesionSupervision(turno1.id());
            assertThat(supervisionTurno1.sesion().estado()).isEqualTo(EstadoSesionCaja.CERRADA);
            assertThat(supervisionTurno1.resultadoCuadre()).isEqualTo(EstadoCuadreCaja.CUADRADA);
            assertThat(supervisionTurno1.arqueoDenominaciones()).hasSize(4);
        }
    }
}

