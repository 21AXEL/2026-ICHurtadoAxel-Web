package com.comercialpos.service;

import com.comercialpos.domain.entity.AbonoPlanSepare;
import com.comercialpos.domain.entity.AjusteInventario;
import com.comercialpos.domain.entity.DetallePlanSepare;
import com.comercialpos.domain.entity.DetalleVenta;
import com.comercialpos.domain.entity.EstadoPlanSepare;
import com.comercialpos.domain.entity.MedioPago;
import com.comercialpos.domain.entity.MetaMensual;
import com.comercialpos.domain.entity.MovimientoCaja;
import com.comercialpos.domain.entity.OrigenMovimientoCaja;
import com.comercialpos.domain.entity.PlanSepare;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.TipoAjusteInventario;
import com.comercialpos.domain.entity.TipoMovimientoCaja;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.domain.entity.VarianteProducto;
import com.comercialpos.domain.entity.Venta;
import com.comercialpos.dto.analiticas.ActividadComercialDto;
import com.comercialpos.dto.analiticas.ComparacionPeriodoDto;
import com.comercialpos.dto.analiticas.DashboardAnaliticasResponse;
import com.comercialpos.dto.analiticas.DesempenoCajeroDto;
import com.comercialpos.dto.analiticas.DistribucionMedioPagoDto;
import com.comercialpos.dto.analiticas.PerdidasDanosAnaliticasDto;
import com.comercialpos.dto.analiticas.PeriodoAnaliticasDto;
import com.comercialpos.dto.analiticas.PlanSepareAnaliticasDto;
import com.comercialpos.dto.analiticas.PuntoEvolucionPeriodoDto;
import com.comercialpos.dto.analiticas.RankingProductosAnaliticasDto;
import com.comercialpos.dto.analiticas.RecaudacionRealDto;
import com.comercialpos.dto.meta.ProgresoMetaMensualResponse;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.exception.UnauthorizedException;
import com.comercialpos.repository.AbonoPlanSepareRepository;
import com.comercialpos.repository.AjusteInventarioRepository;
import com.comercialpos.repository.DetallePlanSepareRepository;
import com.comercialpos.repository.DetalleVentaRepository;
import com.comercialpos.repository.MetaMensualRepository;
import com.comercialpos.repository.MovimientoCajaRepository;
import com.comercialpos.repository.PlanSepareRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.repository.VarianteProductoRepository;
import com.comercialpos.repository.VentaRepository;
import com.comercialpos.security.AuthenticatedUser;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@Service
public class AnaliticasService {

    public static final ZoneId ZONA_ECUADOR = MetaMensualService.ZONA_ECUADOR;
    public static final int MAX_DIAS_RANGO = 366;
    public static final int MESES_EVOLUCION_DEFECTO = 6;
    public static final int MESES_EVOLUCION_MIN = 3;
    public static final int MESES_EVOLUCION_MAX = 12;
    public static final int TOP_LIMITE_DEFECTO = 10;
    public static final int TOP_LIMITE_MIN = 5;
    public static final int TOP_LIMITE_MAX = 50;

    private static final BigDecimal CERO_USD = BigDecimal.ZERO.setScale(2, RoundingMode.UNNECESSARY);
    private static final BigDecimal CIEN = new BigDecimal("100");
    private static final Locale LOCALE_ES_EC = Locale.forLanguageTag("es-EC");
    private static final DateTimeFormatter DIA_ETQ_FMT = DateTimeFormatter.ofPattern("dd MMM", LOCALE_ES_EC);
    private static final DateTimeFormatter MES_ETQ_FMT = DateTimeFormatter.ofPattern("MMM yyyy", LOCALE_ES_EC);

    private static final String NOTA_ACTIVIDAD_COMERCIAL =
            "Métrica comercial operativa (ventas presenciales + Plan Separe ENTREGADO por fecha de entrega). "
                    + "No representa utilidad neta ni reconocimiento tributario. No incluye apartados ACTIVO ni PAGADO "
                    + "pendientes de entrega, ni vuelve a sumar abonos.";

    private static final String NOTA_RECAUDACION_REAL =
            "Recaudación calculada exclusivamente desde movimientos_caja (ingresos reales de ventas presenciales "
                    + "y abonos de Plan Separe). No incluye fondos iniciales de caja ni genera cobro adicional en entregas.";

    private static final String NOTA_PERDIDAS_DANOS =
            "Se reportan unidades físicas dadas de baja por daño sin asignar valoración monetaria ficticia a precio de venta (PD-07).";

    private final VentaRepository ventaRepository;
    private final DetalleVentaRepository detalleVentaRepository;
    private final PlanSepareRepository planSepareRepository;
    private final DetallePlanSepareRepository detallePlanSepareRepository;
    private final AbonoPlanSepareRepository abonoPlanSepareRepository;
    private final MovimientoCajaRepository movimientoCajaRepository;
    private final AjusteInventarioRepository ajusteInventarioRepository;
    private final VarianteProductoRepository varianteRepository;
    private final MetaMensualRepository metaMensualRepository;
    private final MetaMensualService metaMensualService;
    private final UsuarioRepository usuarioRepository;

    public AnaliticasService(
            VentaRepository ventaRepository,
            DetalleVentaRepository detalleVentaRepository,
            PlanSepareRepository planSepareRepository,
            DetallePlanSepareRepository detallePlanSepareRepository,
            AbonoPlanSepareRepository abonoPlanSepareRepository,
            MovimientoCajaRepository movimientoCajaRepository,
            AjusteInventarioRepository ajusteInventarioRepository,
            VarianteProductoRepository varianteRepository,
            MetaMensualRepository metaMensualRepository,
            MetaMensualService metaMensualService,
            UsuarioRepository usuarioRepository
    ) {
        this.ventaRepository = ventaRepository;
        this.detalleVentaRepository = detalleVentaRepository;
        this.planSepareRepository = planSepareRepository;
        this.detallePlanSepareRepository = detallePlanSepareRepository;
        this.abonoPlanSepareRepository = abonoPlanSepareRepository;
        this.movimientoCajaRepository = movimientoCajaRepository;
        this.ajusteInventarioRepository = ajusteInventarioRepository;
        this.varianteRepository = varianteRepository;
        this.metaMensualRepository = metaMensualRepository;
        this.metaMensualService = metaMensualService;
        this.usuarioRepository = usuarioRepository;
    }

    @Transactional(readOnly = true)
    public DashboardAnaliticasResponse obtenerDashboard(
            Integer anio,
            Integer mes,
            LocalDate fechaInicio,
            LocalDate fechaFin,
            Integer mesesEvolucion,
            Integer topLimite,
            AuthenticatedUser authenticatedUser
    ) {
        resolveAdminActivo(authenticatedUser);

        PeriodoAnaliticasDto periodo = resolvePeriodo(anio, mes, fechaInicio, fechaFin);
        int mesesChart = resolveIntParam(
                mesesEvolucion, MESES_EVOLUCION_DEFECTO, MESES_EVOLUCION_MIN, MESES_EVOLUCION_MAX, "mesesEvolucion"
        );
        int topCap = resolveIntParam(
                topLimite, TOP_LIMITE_DEFECTO, TOP_LIMITE_MIN, TOP_LIMITE_MAX, "topLimite"
        );

        OffsetDateTime desde = periodo.fechaInicio().atStartOfDay(ZONA_ECUADOR).toOffsetDateTime();
        OffsetDateTime hastaExclusivo = periodo.fechaFin().plusDays(1).atStartOfDay(ZONA_ECUADOR).toOffsetDateTime();

        // 1. Datos del periodo consultado
        List<Venta> ventasPeriodo = ventaRepository
                .findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(desde, hastaExclusivo);
        List<PlanSepare> planesCreadosPeriodo = planSepareRepository
                .findByFechaCreacionGreaterThanEqualAndFechaCreacionLessThanOrderByFechaCreacionAscIdAsc(desde, hastaExclusivo);
        List<PlanSepare> planesEntregadosPeriodo = planSepareRepository
                .findByEstadoAndFechaEntregaGreaterThanEqualAndFechaEntregaLessThanOrderByFechaEntregaAscIdAsc(
                        EstadoPlanSepare.ENTREGADO, desde, hastaExclusivo
                );
        List<AbonoPlanSepare> abonosPeriodo = abonoPlanSepareRepository
                .findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(desde, hastaExclusivo);
        List<MovimientoCaja> movimientosPeriodo = movimientoCajaRepository
                .findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(desde, hastaExclusivo);
        List<AjusteInventario> bajasDanosPeriodo = ajusteInventarioRepository
                .findByTipoAjusteAndFechaGreaterThanEqualAndFechaLessThanOrderByFechaDescIdDesc(
                        TipoAjusteInventario.BAJA_DANO, desde, hastaExclusivo
                );

        // 2. Actividad comercial completada (ventas presenciales + Plan Separe ENTREGADO por fecha_entrega)
        ActividadComercialDto actividadComercial = buildActividadComercial(ventasPeriodo, planesEntregadosPeriodo);

        // 3. Recaudacion financiera real exclusivamente desde movimientos_caja
        RecaudacionRealDto recaudacion = buildRecaudacionReal(movimientosPeriodo);

        // 4. Comparacion contra periodo anterior equivalente
        ComparacionPeriodoDto comparacion = buildComparacionPeriodoAnterior(
                periodo,
                actividadComercial.actividadComercialCompletada(),
                recaudacion.totalCobrado()
        );

        // 5. Plan Separe profesional (metricas del periodo + snapshot actual claramente etiquetado)
        PlanSepareAnaliticasDto planSepareAnaliticas = buildPlanSepareAnaliticas(
                planesCreadosPeriodo,
                planesEntregadosPeriodo,
                abonosPeriodo
        );

        // 6. Meta mensual para el mes de referencia del periodo
        ProgresoMetaMensualResponse metaMensual;
        if (periodo.esMesCalendario()) {
            MetaMensual meta = metaMensualRepository
                    .findByAnioAndMes((short) periodo.anioReferencia(), (short) periodo.mesReferencia())
                    .orElse(null);
            metaMensual = MetaMensualService.assembleProgresoDto(
                    periodo.anioReferencia(),
                    periodo.mesReferencia(),
                    meta,
                    actividadComercial.ventasPresencialesTotal(),
                    actividadComercial.planSepareEntregadosTotal()
            );
        } else {
            metaMensual = metaMensualService.calcularProgresoParaMes(
                    periodo.anioReferencia(),
                    periodo.mesReferencia()
            );
        }

        // 7. Evolucion diaria del periodo
        List<PuntoEvolucionPeriodoDto> evolucionDiaria = buildEvolucionDiaria(
                periodo.fechaInicio(),
                periodo.fechaFin(),
                ventasPeriodo,
                planesEntregadosPeriodo,
                movimientosPeriodo
        );

        // 8. Evolucion mensual (ultimos mesesChart meses terminando en anioReferencia/mesReferencia)
        List<PuntoEvolucionPeriodoDto> evolucionMensual = buildEvolucionMensual(
                YearMonth.of(periodo.anioReferencia(), periodo.mesReferencia()),
                mesesChart
        );

        // 9. Ranking de productos y variantes (solo venta directa + Plan Separe ENTREGADO)
        RankingProductosAnaliticasDto rankingProductos = buildRankingProductos(
                ventasPeriodo,
                planesEntregadosPeriodo,
                topCap
        );

        // 10. Desempeno de cajeros / responsables reales por operacion
        List<DesempenoCajeroDto> desempenoCajeros = buildDesempenoCajeros(
                ventasPeriodo,
                abonosPeriodo,
                planesCreadosPeriodo,
                planesEntregadosPeriodo
        );

        // 11. Perdidas de inventario por danos (PD-07: unidades fisicas, sin valor monetario ficticio)
        PerdidasDanosAnaliticasDto perdidasDanos = buildPerdidasDanos(bajasDanosPeriodo, topCap);

        return new DashboardAnaliticasResponse(
                periodo,
                actividadComercial,
                comparacion,
                recaudacion,
                planSepareAnaliticas,
                metaMensual,
                evolucionDiaria,
                evolucionMensual,
                rankingProductos,
                desempenoCajeros,
                perdidasDanos
        );
    }

    private ActividadComercialDto buildActividadComercial(
            List<Venta> ventas,
            List<PlanSepare> planesEntregados
    ) {
        BigDecimal ventasTotal = CERO_USD;
        for (Venta v : ventas) {
            ventasTotal = ventasTotal.add(v.getTotal().setScale(2, RoundingMode.UNNECESSARY));
        }

        BigDecimal entregadosTotal = CERO_USD;
        for (PlanSepare p : planesEntregados) {
            entregadosTotal = entregadosTotal.add(p.getTotal().setScale(2, RoundingMode.UNNECESSARY));
        }

        BigDecimal actividadTotal = ventasTotal.add(entregadosTotal).setScale(2, RoundingMode.UNNECESSARY);
        int totalOps = ventas.size() + planesEntregados.size();
        BigDecimal ticketPromedio = totalOps > 0
                ? actividadTotal.divide(BigDecimal.valueOf(totalOps), 2, RoundingMode.HALF_UP)
                : CERO_USD;

        return new ActividadComercialDto(
                ventasTotal,
                ventas.size(),
                entregadosTotal,
                planesEntregados.size(),
                actividadTotal,
                totalOps,
                ticketPromedio,
                NOTA_ACTIVIDAD_COMERCIAL
        );
    }

    private RecaudacionRealDto buildRecaudacionReal(List<MovimientoCaja> movimientos) {
        BigDecimal cobrosVentas = CERO_USD;
        int cantCobrosVentas = 0;
        BigDecimal abonosPlan = CERO_USD;
        int cantAbonosPlan = 0;

        BigDecimal totalEfectivo = CERO_USD;
        int cantEfectivo = 0;
        BigDecimal totalTransferencias = CERO_USD;
        int cantTransferencias = 0;
        BigDecimal totalTarjetas = CERO_USD;
        int cantTarjetas = 0;

        BigDecimal egresosManuales = CERO_USD;

        for (MovimientoCaja mov : movimientos) {
            BigDecimal monto = mov.getMonto().setScale(2, RoundingMode.UNNECESSARY);
            if (mov.getTipoMovimiento() == TipoMovimientoCaja.INGRESO) {
                if (mov.getOrigen() == OrigenMovimientoCaja.VENTA) {
                    cobrosVentas = cobrosVentas.add(monto);
                    cantCobrosVentas++;
                } else if (mov.getOrigen() == OrigenMovimientoCaja.ABONO_PLAN_SEPARE) {
                    abonosPlan = abonosPlan.add(monto);
                    cantAbonosPlan++;
                } else {
                    continue;
                }

                if (mov.getMedioPago() == MedioPago.EFECTIVO) {
                    totalEfectivo = totalEfectivo.add(monto);
                    cantEfectivo++;
                } else if (mov.getMedioPago() == MedioPago.TRANSFERENCIA) {
                    totalTransferencias = totalTransferencias.add(monto);
                    cantTransferencias++;
                } else if (mov.getMedioPago() == MedioPago.TARJETA) {
                    totalTarjetas = totalTarjetas.add(monto);
                    cantTarjetas++;
                }
            } else if (mov.getTipoMovimiento() == TipoMovimientoCaja.EGRESO
                    && mov.getOrigen() == OrigenMovimientoCaja.EGRESO_MANUAL) {
                egresosManuales = egresosManuales.add(monto);
            }
        }

        BigDecimal totalCobrado = cobrosVentas.add(abonosPlan).setScale(2, RoundingMode.UNNECESSARY);
        int totalOps = cantCobrosVentas + cantAbonosPlan;

        List<DistribucionMedioPagoDto> distribucion = List.of(
                new DistribucionMedioPagoDto(
                        MedioPago.EFECTIVO,
                        "Efectivo",
                        totalEfectivo,
                        cantEfectivo,
                        calcularPorcentajeParticipacion(totalEfectivo, totalCobrado)
                ),
                new DistribucionMedioPagoDto(
                        MedioPago.TRANSFERENCIA,
                        "Transferencia",
                        totalTransferencias,
                        cantTransferencias,
                        calcularPorcentajeParticipacion(totalTransferencias, totalCobrado)
                ),
                new DistribucionMedioPagoDto(
                        MedioPago.TARJETA,
                        "Tarjeta",
                        totalTarjetas,
                        cantTarjetas,
                        calcularPorcentajeParticipacion(totalTarjetas, totalCobrado)
                )
        );

        return new RecaudacionRealDto(
                cobrosVentas,
                cantCobrosVentas,
                abonosPlan,
                cantAbonosPlan,
                totalCobrado,
                totalOps,
                totalEfectivo,
                cantEfectivo,
                totalTransferencias,
                cantTransferencias,
                totalTarjetas,
                cantTarjetas,
                egresosManuales,
                distribucion,
                NOTA_RECAUDACION_REAL
        );
    }

    private ComparacionPeriodoDto buildComparacionPeriodoAnterior(
            PeriodoAnaliticasDto periodo,
            BigDecimal actividadActual,
            BigDecimal recaudacionActual
    ) {
        LocalDate antInicio;
        LocalDate antFin;
        String antEtiqueta;
        if (periodo.esMesCalendario()) {
            YearMonth ymAnterior = YearMonth.of(periodo.anioReferencia(), periodo.mesReferencia()).minusMonths(1);
            antInicio = ymAnterior.atDay(1);
            antFin = ymAnterior.atEndOfMonth();
            antEtiqueta = MetaMensualService.formatMesEtiqueta(ymAnterior.getYear(), ymAnterior.getMonthValue());
        } else {
            antInicio = periodo.fechaInicio().minusDays(periodo.diasPeriodo());
            antFin = periodo.fechaInicio().minusDays(1);
            antEtiqueta = antInicio + " al " + antFin;
        }

        OffsetDateTime antDesde = antInicio.atStartOfDay(ZONA_ECUADOR).toOffsetDateTime();
        OffsetDateTime antHastaExclusivo = antFin.plusDays(1).atStartOfDay(ZONA_ECUADOR).toOffsetDateTime();

        BigDecimal ventasAnterior = CERO_USD;
        for (Venta v : ventaRepository.findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(antDesde, antHastaExclusivo)) {
            ventasAnterior = ventasAnterior.add(v.getTotal().setScale(2, RoundingMode.UNNECESSARY));
        }

        BigDecimal entregadosAnterior = CERO_USD;
        for (PlanSepare p : planSepareRepository.findByEstadoAndFechaEntregaGreaterThanEqualAndFechaEntregaLessThanOrderByFechaEntregaAscIdAsc(
                EstadoPlanSepare.ENTREGADO, antDesde, antHastaExclusivo
        )) {
            entregadosAnterior = entregadosAnterior.add(p.getTotal().setScale(2, RoundingMode.UNNECESSARY));
        }

        BigDecimal actividadAnterior = ventasAnterior.add(entregadosAnterior).setScale(2, RoundingMode.UNNECESSARY);

        BigDecimal recaudacionAnterior = CERO_USD;
        for (MovimientoCaja mov : movimientoCajaRepository.findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(antDesde, antHastaExclusivo)) {
            if (mov.getTipoMovimiento() == TipoMovimientoCaja.INGRESO
                    && (mov.getOrigen() == OrigenMovimientoCaja.VENTA || mov.getOrigen() == OrigenMovimientoCaja.ABONO_PLAN_SEPARE)) {
                recaudacionAnterior = recaudacionAnterior.add(mov.getMonto().setScale(2, RoundingMode.UNNECESSARY));
            }
        }

        BigDecimal varActMonto = actividadActual.subtract(actividadAnterior).setScale(2, RoundingMode.UNNECESSARY);
        BigDecimal varActPct = calcularVariacionPorcentaje(actividadActual, actividadAnterior);

        BigDecimal varRecMonto = recaudacionActual.subtract(recaudacionAnterior).setScale(2, RoundingMode.UNNECESSARY);
        BigDecimal varRecPct = calcularVariacionPorcentaje(recaudacionActual, recaudacionAnterior);

        return new ComparacionPeriodoDto(
                antInicio,
                antFin,
                antEtiqueta,
                ventasAnterior,
                entregadosAnterior,
                actividadAnterior,
                varActMonto,
                varActPct,
                recaudacionAnterior,
                varRecMonto,
                varRecPct
        );
    }

    private PlanSepareAnaliticasDto buildPlanSepareAnaliticas(
            List<PlanSepare> planesCreadosPeriodo,
            List<PlanSepare> planesEntregadosPeriodo,
            List<AbonoPlanSepare> abonosPeriodo
    ) {
        BigDecimal valorCreados = CERO_USD;
        for (PlanSepare p : planesCreadosPeriodo) {
            valorCreados = valorCreados.add(p.getTotal().setScale(2, RoundingMode.UNNECESSARY));
        }

        BigDecimal valorEntregados = CERO_USD;
        for (PlanSepare p : planesEntregadosPeriodo) {
            valorEntregados = valorEntregados.add(p.getTotal().setScale(2, RoundingMode.UNNECESSARY));
        }

        BigDecimal abonosRecibidos = CERO_USD;
        for (AbonoPlanSepare a : abonosPeriodo) {
            abonosRecibidos = abonosRecibidos.add(a.getMonto().setScale(2, RoundingMode.UNNECESSARY));
        }

        // Snapshot ACTUAL en tiempo real (explicitamente etiquetado como estado actual)
        OffsetDateTime ahoraEc = OffsetDateTime.now(ZONA_ECUADOR);
        LocalDate hoyEc = ahoraEc.toLocalDate();

        List<PlanSepare> activosActuales = planSepareRepository.findByEstadoOrderByFechaCreacionAscIdAsc(EstadoPlanSepare.ACTIVO);
        List<PlanSepare> pagadosActuales = planSepareRepository.findByEstadoOrderByFechaCreacionAscIdAsc(EstadoPlanSepare.PAGADO);
        List<PlanSepare> entregadosHistoricos = planSepareRepository.findByEstadoOrderByFechaCreacionAscIdAsc(EstadoPlanSepare.ENTREGADO);

        BigDecimal valorActivosActual = CERO_USD;
        BigDecimal saldoPendienteActivoActual = CERO_USD;
        long sumaDiasAntiguedad = 0;
        Integer maxDiasAntiguedad = null;
        int r0a7 = 0;
        int r8a15 = 0;
        int r16a30 = 0;
        int rMas30 = 0;

        List<PlanSepareAnaliticasDto.PlanActivoAntiguedadItemDto> masAntiguos = new ArrayList<>();
        for (PlanSepare p : activosActuales) {
            BigDecimal total = p.getTotal().setScale(2, RoundingMode.UNNECESSARY);
            BigDecimal saldo = p.getSaldoPendiente().setScale(2, RoundingMode.UNNECESSARY);
            BigDecimal abonado = total.subtract(saldo).setScale(2, RoundingMode.UNNECESSARY);

            valorActivosActual = valorActivosActual.add(total);
            saldoPendienteActivoActual = saldoPendienteActivoActual.add(saldo);

            LocalDate fechaCreacionLocal = p.getFechaCreacion().atZoneSameInstant(ZONA_ECUADOR).toLocalDate();
            long dias = Math.max(0L, ChronoUnit.DAYS.between(fechaCreacionLocal, hoyEc));
            sumaDiasAntiguedad += dias;
            if (maxDiasAntiguedad == null || dias > maxDiasAntiguedad) {
                maxDiasAntiguedad = (int) dias;
            }
            if (dias <= 7) {
                r0a7++;
            } else if (dias <= 15) {
                r8a15++;
            } else if (dias <= 30) {
                r16a30++;
            } else {
                rMas30++;
            }

            if (masAntiguos.size() < 10) {
                masAntiguos.add(new PlanSepareAnaliticasDto.PlanActivoAntiguedadItemDto(
                        p.getId(),
                        p.getNumeroComprobante(),
                        p.getCliente().getNombreCompleto(),
                        p.getCliente().getIdentificacion(),
                        p.getFechaCreacion(),
                        dias,
                        total,
                        abonado,
                        saldo
                ));
            }
        }

        BigDecimal promedioDias = activosActuales.isEmpty()
                ? null
                : BigDecimal.valueOf(sumaDiasAntiguedad)
                        .divide(BigDecimal.valueOf(activosActuales.size()), 1, RoundingMode.HALF_UP);

        BigDecimal valorPagadosActual = CERO_USD;
        for (PlanSepare p : pagadosActuales) {
            valorPagadosActual = valorPagadosActual.add(p.getTotal().setScale(2, RoundingMode.UNNECESSARY));
        }

        BigDecimal valorEntregadosHistorico = CERO_USD;
        for (PlanSepare p : entregadosHistoricos) {
            valorEntregadosHistorico = valorEntregadosHistorico.add(p.getTotal().setScale(2, RoundingMode.UNNECESSARY));
        }

        long unidadesReservadasActuales = varianteRepository.sumStockReservadoTotal();

        List<PlanSepareAnaliticasDto.EstadoPlanResumenDto> distribucionEstados = List.of(
                new PlanSepareAnaliticasDto.EstadoPlanResumenDto(
                        EstadoPlanSepare.ACTIVO,
                        "Activos (con saldo pendiente)",
                        activosActuales.size(),
                        valorActivosActual,
                        saldoPendienteActivoActual
                ),
                new PlanSepareAnaliticasDto.EstadoPlanResumenDto(
                        EstadoPlanSepare.PAGADO,
                        "Pagados pendientes de entrega",
                        pagadosActuales.size(),
                        valorPagadosActual,
                        CERO_USD
                ),
                new PlanSepareAnaliticasDto.EstadoPlanResumenDto(
                        EstadoPlanSepare.ENTREGADO,
                        "Entregados (acumulado histórico)",
                        entregadosHistoricos.size(),
                        valorEntregadosHistorico,
                        CERO_USD
                )
        );

        PlanSepareAnaliticasDto.AntiguedadActivosDto antiguedad = new PlanSepareAnaliticasDto.AntiguedadActivosDto(
                promedioDias,
                maxDiasAntiguedad,
                r0a7,
                r8a15,
                r16a30,
                rMas30,
                masAntiguos
        );

        PlanSepareAnaliticasDto.SnapshotActualPlanSepareDto snapshot = new PlanSepareAnaliticasDto.SnapshotActualPlanSepareDto(
                true,
                ahoraEc,
                "Estado actual en tiempo real (no reconstruye saldos históricos de períodos pasados)",
                activosActuales.size(),
                pagadosActuales.size(),
                valorPagadosActual,
                saldoPendienteActivoActual,
                unidadesReservadasActuales,
                antiguedad,
                distribucionEstados
        );

        return new PlanSepareAnaliticasDto(
                planesCreadosPeriodo.size(),
                valorCreados,
                planesEntregadosPeriodo.size(),
                valorEntregados,
                abonosPeriodo.size(),
                abonosRecibidos,
                snapshot
        );
    }

    private List<PuntoEvolucionPeriodoDto> buildEvolucionDiaria(
            LocalDate inicio,
            LocalDate fin,
            List<Venta> ventas,
            List<PlanSepare> planesEntregados,
            List<MovimientoCaja> movimientos
    ) {
        Map<LocalDate, EvolucionAccumulator> buckets = new LinkedHashMap<>();
        for (LocalDate d = inicio; !d.isAfter(fin); d = d.plusDays(1)) {
            buckets.put(d, new EvolucionAccumulator(d.toString(), d.format(DIA_ETQ_FMT)));
        }

        for (Venta v : ventas) {
            LocalDate day = v.getFecha().atZoneSameInstant(ZONA_ECUADOR).toLocalDate();
            EvolucionAccumulator acc = buckets.get(day);
            if (acc != null) {
                acc.ventasPresenciales = acc.ventasPresenciales.add(v.getTotal().setScale(2, RoundingMode.UNNECESSARY));
            }
        }
        for (PlanSepare p : planesEntregados) {
            if (p.getFechaEntrega() != null) {
                LocalDate day = p.getFechaEntrega().atZoneSameInstant(ZONA_ECUADOR).toLocalDate();
                EvolucionAccumulator acc = buckets.get(day);
                if (acc != null) {
                    acc.planSepareEntregados = acc.planSepareEntregados.add(p.getTotal().setScale(2, RoundingMode.UNNECESSARY));
                }
            }
        }
        for (MovimientoCaja m : movimientos) {
            if (m.getTipoMovimiento() != TipoMovimientoCaja.INGRESO) {
                continue;
            }
            LocalDate day = m.getFecha().atZoneSameInstant(ZONA_ECUADOR).toLocalDate();
            EvolucionAccumulator acc = buckets.get(day);
            if (acc == null) {
                continue;
            }
            BigDecimal monto = m.getMonto().setScale(2, RoundingMode.UNNECESSARY);
            if (m.getOrigen() == OrigenMovimientoCaja.VENTA) {
                acc.cobrosVentas = acc.cobrosVentas.add(monto);
            } else if (m.getOrigen() == OrigenMovimientoCaja.ABONO_PLAN_SEPARE) {
                acc.abonosPlanSepare = acc.abonosPlanSepare.add(monto);
            }
        }

        return buckets.values().stream().map(EvolucionAccumulator::toDto).toList();
    }

    private List<PuntoEvolucionPeriodoDto> buildEvolucionMensual(YearMonth ultimoMes, int cantidadMeses) {
        YearMonth primerMes = ultimoMes.minusMonths(cantidadMeses - 1L);
        OffsetDateTime desde = primerMes.atDay(1).atStartOfDay(ZONA_ECUADOR).toOffsetDateTime();
        OffsetDateTime hastaExclusivo = ultimoMes.plusMonths(1).atDay(1).atStartOfDay(ZONA_ECUADOR).toOffsetDateTime();

        Map<YearMonth, EvolucionAccumulator> buckets = new LinkedHashMap<>();
        for (int i = 0; i < cantidadMeses; i++) {
            YearMonth ym = primerMes.plusMonths(i);
            String rawLabel = ym.atDay(1).format(MES_ETQ_FMT);
            String capLabel = rawLabel.substring(0, 1).toUpperCase(LOCALE_ES_EC) + rawLabel.substring(1);
            buckets.put(ym, new EvolucionAccumulator(ym.toString(), capLabel));
        }

        for (Venta v : ventaRepository.findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(desde, hastaExclusivo)) {
            YearMonth ym = YearMonth.from(v.getFecha().atZoneSameInstant(ZONA_ECUADOR));
            EvolucionAccumulator acc = buckets.get(ym);
            if (acc != null) {
                acc.ventasPresenciales = acc.ventasPresenciales.add(v.getTotal().setScale(2, RoundingMode.UNNECESSARY));
            }
        }
        for (PlanSepare p : planSepareRepository.findByEstadoAndFechaEntregaGreaterThanEqualAndFechaEntregaLessThanOrderByFechaEntregaAscIdAsc(
                EstadoPlanSepare.ENTREGADO, desde, hastaExclusivo
        )) {
            if (p.getFechaEntrega() != null) {
                YearMonth ym = YearMonth.from(p.getFechaEntrega().atZoneSameInstant(ZONA_ECUADOR));
                EvolucionAccumulator acc = buckets.get(ym);
                if (acc != null) {
                    acc.planSepareEntregados = acc.planSepareEntregados.add(p.getTotal().setScale(2, RoundingMode.UNNECESSARY));
                }
            }
        }
        for (MovimientoCaja m : movimientoCajaRepository.findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(desde, hastaExclusivo)) {
            if (m.getTipoMovimiento() != TipoMovimientoCaja.INGRESO) {
                continue;
            }
            YearMonth ym = YearMonth.from(m.getFecha().atZoneSameInstant(ZONA_ECUADOR));
            EvolucionAccumulator acc = buckets.get(ym);
            if (acc == null) {
                continue;
            }
            BigDecimal monto = m.getMonto().setScale(2, RoundingMode.UNNECESSARY);
            if (m.getOrigen() == OrigenMovimientoCaja.VENTA) {
                acc.cobrosVentas = acc.cobrosVentas.add(monto);
            } else if (m.getOrigen() == OrigenMovimientoCaja.ABONO_PLAN_SEPARE) {
                acc.abonosPlanSepare = acc.abonosPlanSepare.add(monto);
            }
        }

        return buckets.values().stream().map(EvolucionAccumulator::toDto).toList();
    }

    private RankingProductosAnaliticasDto buildRankingProductos(
            List<Venta> ventasPeriodo,
            List<PlanSepare> planesEntregadosPeriodo,
            int topLimite
    ) {
        List<DetalleVenta> detallesVenta = ventasPeriodo.isEmpty()
                ? Collections.emptyList()
                : detalleVentaRepository.findByVentaIdInOrderByVentaIdAscIdAsc(
                        ventasPeriodo.stream().map(Venta::getId).toList()
                );
        List<DetallePlanSepare> detallesEntregados = planesEntregadosPeriodo.isEmpty()
                ? Collections.emptyList()
                : detallePlanSepareRepository.findByPlanSepareIdInOrderByPlanSepareIdAscIdAsc(
                        planesEntregadosPeriodo.stream().map(PlanSepare::getId).toList()
                );

        Map<Long, ProductoAcc> byProducto = new HashMap<>();
        Map<Long, VarianteAcc> byVariante = new HashMap<>();

        int unidadesVentaTotal = 0;
        int unidadesPlanTotal = 0;

        for (DetalleVenta d : detallesVenta) {
            VarianteProducto v = d.getVariante();
            int qty = d.getCantidad();
            BigDecimal sub = d.getSubtotal().setScale(2, RoundingMode.UNNECESSARY);
            unidadesVentaTotal += qty;

            ProductoAcc pa = byProducto.computeIfAbsent(
                    v.getProducto().getId(),
                    id -> new ProductoAcc(id, v.getProducto().getNombre(), v.getProducto().getCategoria().getNombre())
            );
            pa.unidadesVenta += qty;
            pa.valorVenta = pa.valorVenta.add(sub);

            VarianteAcc va = byVariante.computeIfAbsent(
                    v.getId(),
                    id -> new VarianteAcc(
                            id,
                            v.getSku(),
                            v.getProducto().getId(),
                            v.getProducto().getNombre(),
                            v.getProducto().getCategoria().getNombre(),
                            v.getAtributo()
                    )
            );
            va.unidadesVenta += qty;
            va.valorVenta = va.valorVenta.add(sub);
        }

        for (DetallePlanSepare d : detallesEntregados) {
            VarianteProducto v = d.getVariante();
            int qty = d.getCantidad();
            BigDecimal sub = d.getSubtotal().setScale(2, RoundingMode.UNNECESSARY);
            unidadesPlanTotal += qty;

            ProductoAcc pa = byProducto.computeIfAbsent(
                    v.getProducto().getId(),
                    id -> new ProductoAcc(id, v.getProducto().getNombre(), v.getProducto().getCategoria().getNombre())
            );
            pa.unidadesPlan += qty;
            pa.valorPlan = pa.valorPlan.add(sub);

            VarianteAcc va = byVariante.computeIfAbsent(
                    v.getId(),
                    id -> new VarianteAcc(
                            id,
                            v.getSku(),
                            v.getProducto().getId(),
                            v.getProducto().getNombre(),
                            v.getProducto().getCategoria().getNombre(),
                            v.getAtributo()
                    )
            );
            va.unidadesPlan += qty;
            va.valorPlan = va.valorPlan.add(sub);
        }

        List<RankingProductosAnaliticasDto.ProductoRankingItemDto> topProductos = byProducto.values().stream()
                .map(ProductoAcc::toDto)
                .sorted(Comparator
                        .comparingInt(RankingProductosAnaliticasDto.ProductoRankingItemDto::unidadesTotales).reversed()
                        .thenComparing(RankingProductosAnaliticasDto.ProductoRankingItemDto::valorTotal, Comparator.reverseOrder())
                        .thenComparing(RankingProductosAnaliticasDto.ProductoRankingItemDto::productoNombre))
                .limit(topLimite)
                .toList();

        List<RankingProductosAnaliticasDto.VarianteRankingItemDto> topVariantes = byVariante.values().stream()
                .map(VarianteAcc::toDto)
                .sorted(Comparator
                        .comparingInt(RankingProductosAnaliticasDto.VarianteRankingItemDto::unidadesTotales).reversed()
                        .thenComparing(RankingProductosAnaliticasDto.VarianteRankingItemDto::valorTotal, Comparator.reverseOrder())
                        .thenComparing(RankingProductosAnaliticasDto.VarianteRankingItemDto::sku))
                .limit(topLimite)
                .toList();

        return new RankingProductosAnaliticasDto(
                unidadesVentaTotal,
                unidadesPlanTotal,
                unidadesVentaTotal + unidadesPlanTotal,
                topProductos,
                topVariantes
        );
    }

    private List<DesempenoCajeroDto> buildDesempenoCajeros(
            List<Venta> ventasPeriodo,
            List<AbonoPlanSepare> abonosPeriodo,
            List<PlanSepare> planesCreadosPeriodo,
            List<PlanSepare> planesEntregadosPeriodo
    ) {
        Map<Long, CajeroAcc> byUsuario = new HashMap<>();

        for (Venta v : ventasPeriodo) {
            Usuario u = v.getUsuario();
            CajeroAcc acc = byUsuario.computeIfAbsent(u.getId(), id -> new CajeroAcc(u));
            acc.ventasCount++;
            acc.ventasTotal = acc.ventasTotal.add(v.getTotal().setScale(2, RoundingMode.UNNECESSARY));
        }
        for (AbonoPlanSepare a : abonosPeriodo) {
            Usuario u = a.getUsuario();
            CajeroAcc acc = byUsuario.computeIfAbsent(u.getId(), id -> new CajeroAcc(u));
            acc.abonosCount++;
            acc.abonosTotal = acc.abonosTotal.add(a.getMonto().setScale(2, RoundingMode.UNNECESSARY));
        }
        for (PlanSepare p : planesCreadosPeriodo) {
            Usuario u = p.getUsuarioCreacion();
            CajeroAcc acc = byUsuario.computeIfAbsent(u.getId(), id -> new CajeroAcc(u));
            acc.apartadosCreados++;
            acc.apartadosCreadosTotal = acc.apartadosCreadosTotal.add(p.getTotal().setScale(2, RoundingMode.UNNECESSARY));
        }
        for (PlanSepare p : planesEntregadosPeriodo) {
            Usuario u = p.getUsuarioEntrega();
            if (u != null) {
                CajeroAcc acc = byUsuario.computeIfAbsent(u.getId(), id -> new CajeroAcc(u));
                acc.entregasCount++;
                acc.entregasTotal = acc.entregasTotal.add(p.getTotal().setScale(2, RoundingMode.UNNECESSARY));
            }
        }

        return byUsuario.values().stream()
                .map(CajeroAcc::toDto)
                .sorted(Comparator
                        .comparing(DesempenoCajeroDto::totalRecaudadoCajero, Comparator.reverseOrder())
                        .thenComparing(DesempenoCajeroDto::actividadComercialAtribuida, Comparator.reverseOrder())
                        .thenComparing(DesempenoCajeroDto::usuarioNombre))
                .toList();
    }

    private PerdidasDanosAnaliticasDto buildPerdidasDanos(List<AjusteInventario> bajasDanos, int topLimite) {
        int totalUnidades = 0;
        Map<Long, DanoAcc> byVariante = new HashMap<>();

        for (AjusteInventario aj : bajasDanos) {
            int qty = Math.abs(aj.getCantidadAjuste());
            totalUnidades += qty;
            VarianteProducto v = aj.getVariante();
            DanoAcc acc = byVariante.computeIfAbsent(
                    v.getId(),
                    id -> new DanoAcc(
                            id,
                            v.getSku(),
                            v.getProducto().getNombre(),
                            v.getProducto().getCategoria().getNombre(),
                            v.getAtributo()
                    )
            );
            acc.unidades += qty;
            acc.registros++;
        }

        List<PerdidasDanosAnaliticasDto.DanoVarianteResumenDto> porVariante = byVariante.values().stream()
                .map(DanoAcc::toDto)
                .sorted(Comparator
                        .comparingInt(PerdidasDanosAnaliticasDto.DanoVarianteResumenDto::unidadesDanadas).reversed()
                        .thenComparing(PerdidasDanosAnaliticasDto.DanoVarianteResumenDto::sku))
                .limit(topLimite)
                .toList();

        return new PerdidasDanosAnaliticasDto(
                bajasDanos.size(),
                totalUnidades,
                NOTA_PERDIDAS_DANOS,
                porVariante
        );
    }

    private PeriodoAnaliticasDto resolvePeriodo(
            Integer anio,
            Integer mes,
            LocalDate fechaInicio,
            LocalDate fechaFin
    ) {
        boolean hasAnioMes = (anio != null || mes != null);
        boolean hasFechas = (fechaInicio != null || fechaFin != null);

        if (hasAnioMes && hasFechas) {
            throw new BusinessValidationException(
                    "Especifica anio/mes o fechaInicio/fechaFin, pero no ambos simultáneamente"
            );
        }

        if (hasAnioMes) {
            if (anio == null || mes == null) {
                throw new BusinessValidationException("Debes indicar tanto anio como mes");
            }
            if (anio < MetaMensualService.ANIO_MINIMO || anio > MetaMensualService.ANIO_MAXIMO) {
                throw new BusinessValidationException("El año consultado está fuera del rango permitido");
            }
            if (mes < 1 || mes > 12) {
                throw new BusinessValidationException("El mes consultado debe estar entre 1 y 12");
            }
            YearMonth ym = YearMonth.of(anio, mes);
            LocalDate ini = ym.atDay(1);
            LocalDate fin = ym.atEndOfMonth();
            return new PeriodoAnaliticasDto(
                    ini,
                    fin,
                    MetaMensualService.formatMesEtiqueta(anio, mes),
                    ChronoUnit.DAYS.between(ini, fin) + 1,
                    true,
                    anio,
                    mes
            );
        }

        if (hasFechas) {
            if (fechaInicio == null || fechaFin == null) {
                throw new BusinessValidationException("Debes indicar tanto fechaInicio como fechaFin");
            }
            if (fechaInicio.isAfter(fechaFin)) {
                throw new BusinessValidationException("fechaInicio no puede ser posterior a fechaFin");
            }
            long dias = ChronoUnit.DAYS.between(fechaInicio, fechaFin) + 1;
            if (dias > MAX_DIAS_RANGO) {
                throw new BusinessValidationException(
                        "El rango consultado no puede superar " + MAX_DIAS_RANGO + " días"
                );
            }
            YearMonth ymIni = YearMonth.from(fechaInicio);
            YearMonth ymFin = YearMonth.from(fechaFin);
            boolean esMes = ymIni.equals(ymFin)
                    && fechaInicio.getDayOfMonth() == 1
                    && fechaFin.equals(ymFin.atEndOfMonth());
            String etiqueta = esMes
                    ? MetaMensualService.formatMesEtiqueta(ymFin.getYear(), ymFin.getMonthValue())
                    : fechaInicio + " al " + fechaFin;
            return new PeriodoAnaliticasDto(
                    fechaInicio,
                    fechaFin,
                    etiqueta,
                    dias,
                    esMes,
                    ymFin.getYear(),
                    ymFin.getMonthValue()
            );
        }

        YearMonth actual = YearMonth.now(ZONA_ECUADOR);
        LocalDate ini = actual.atDay(1);
        LocalDate fin = actual.atEndOfMonth();
        return new PeriodoAnaliticasDto(
                ini,
                fin,
                MetaMensualService.formatMesEtiqueta(actual.getYear(), actual.getMonthValue()),
                ChronoUnit.DAYS.between(ini, fin) + 1,
                true,
                actual.getYear(),
                actual.getMonthValue()
        );
    }

    private int resolveIntParam(Integer value, int defaultVal, int min, int max, String name) {
        if (value == null) {
            return defaultVal;
        }
        if (value < min || value > max) {
            throw new BusinessValidationException(
                    "El parámetro " + name + " debe estar entre " + min + " y " + max
            );
        }
        return value;
    }

    private BigDecimal calcularPorcentajeParticipacion(BigDecimal parte, BigDecimal total) {
        if (total.compareTo(BigDecimal.ZERO) <= 0) {
            return CERO_USD;
        }
        return parte.multiply(CIEN).divide(total, 2, RoundingMode.HALF_UP);
    }

    private BigDecimal calcularVariacionPorcentaje(BigDecimal actual, BigDecimal anterior) {
        if (anterior.compareTo(BigDecimal.ZERO) == 0) {
            return null;
        }
        return actual.subtract(anterior)
                .multiply(CIEN)
                .divide(anterior, 2, RoundingMode.HALF_UP);
    }

    private Usuario resolveAdminActivo(AuthenticatedUser authenticatedUser) {
        if (authenticatedUser == null || authenticatedUser.id() == null) {
            throw new UnauthorizedException("Autenticación requerida para consultar analíticas");
        }
        return usuarioRepository.findById(authenticatedUser.id())
                .filter(Usuario::isActivo)
                .orElseThrow(() -> new UnauthorizedException("El usuario autenticado no existe o está inactivo"));
    }

    private static final class EvolucionAccumulator {
        final String clave;
        final String etiqueta;
        BigDecimal ventasPresenciales = CERO_USD;
        BigDecimal planSepareEntregados = CERO_USD;
        BigDecimal cobrosVentas = CERO_USD;
        BigDecimal abonosPlanSepare = CERO_USD;

        EvolucionAccumulator(String clave, String etiqueta) {
            this.clave = clave;
            this.etiqueta = etiqueta;
        }

        PuntoEvolucionPeriodoDto toDto() {
            BigDecimal actividad = ventasPresenciales.add(planSepareEntregados).setScale(2, RoundingMode.UNNECESSARY);
            BigDecimal recaudado = cobrosVentas.add(abonosPlanSepare).setScale(2, RoundingMode.UNNECESSARY);
            return new PuntoEvolucionPeriodoDto(
                    clave,
                    etiqueta,
                    ventasPresenciales,
                    planSepareEntregados,
                    actividad,
                    cobrosVentas,
                    abonosPlanSepare,
                    recaudado
            );
        }
    }

    private static final class ProductoAcc {
        final Long productoId;
        final String productoNombre;
        final String categoriaNombre;
        int unidadesVenta = 0;
        BigDecimal valorVenta = CERO_USD;
        int unidadesPlan = 0;
        BigDecimal valorPlan = CERO_USD;

        ProductoAcc(Long productoId, String productoNombre, String categoriaNombre) {
            this.productoId = productoId;
            this.productoNombre = productoNombre;
            this.categoriaNombre = categoriaNombre;
        }

        RankingProductosAnaliticasDto.ProductoRankingItemDto toDto() {
            return new RankingProductosAnaliticasDto.ProductoRankingItemDto(
                    productoId,
                    productoNombre,
                    categoriaNombre,
                    unidadesVenta,
                    valorVenta,
                    unidadesPlan,
                    valorPlan,
                    unidadesVenta + unidadesPlan,
                    valorVenta.add(valorPlan).setScale(2, RoundingMode.UNNECESSARY)
            );
        }
    }

    private static final class VarianteAcc {
        final Long varianteId;
        final String sku;
        final Long productoId;
        final String productoNombre;
        final String categoriaNombre;
        final String atributo;
        int unidadesVenta = 0;
        BigDecimal valorVenta = CERO_USD;
        int unidadesPlan = 0;
        BigDecimal valorPlan = CERO_USD;

        VarianteAcc(
                Long varianteId,
                String sku,
                Long productoId,
                String productoNombre,
                String categoriaNombre,
                String atributo
        ) {
            this.varianteId = varianteId;
            this.sku = sku;
            this.productoId = productoId;
            this.productoNombre = productoNombre;
            this.categoriaNombre = categoriaNombre;
            this.atributo = atributo;
        }

        RankingProductosAnaliticasDto.VarianteRankingItemDto toDto() {
            return new RankingProductosAnaliticasDto.VarianteRankingItemDto(
                    varianteId,
                    sku,
                    productoId,
                    productoNombre,
                    categoriaNombre,
                    atributo,
                    unidadesVenta,
                    valorVenta,
                    unidadesPlan,
                    valorPlan,
                    unidadesVenta + unidadesPlan,
                    valorVenta.add(valorPlan).setScale(2, RoundingMode.UNNECESSARY)
            );
        }
    }

    private static final class CajeroAcc {
        final Long usuarioId;
        final String username;
        final String nombre;
        final RolUsuario rol;
        int ventasCount = 0;
        BigDecimal ventasTotal = CERO_USD;
        int abonosCount = 0;
        BigDecimal abonosTotal = CERO_USD;
        int apartadosCreados = 0;
        BigDecimal apartadosCreadosTotal = CERO_USD;
        int entregasCount = 0;
        BigDecimal entregasTotal = CERO_USD;

        CajeroAcc(Usuario u) {
            this.usuarioId = u.getId();
            this.username = u.getUsername();
            this.nombre = u.getNombreCompleto();
            this.rol = u.getRol();
        }

        DesempenoCajeroDto toDto() {
            return new DesempenoCajeroDto(
                    usuarioId,
                    username,
                    nombre,
                    rol,
                    ventasCount,
                    ventasTotal,
                    abonosCount,
                    abonosTotal,
                    apartadosCreados,
                    apartadosCreadosTotal,
                    entregasCount,
                    entregasTotal,
                    ventasTotal.add(abonosTotal).setScale(2, RoundingMode.UNNECESSARY),
                    ventasTotal.add(entregasTotal).setScale(2, RoundingMode.UNNECESSARY)
            );
        }
    }

    private static final class DanoAcc {
        final Long varianteId;
        final String sku;
        final String productoNombre;
        final String categoriaNombre;
        final String atributo;
        int unidades = 0;
        int registros = 0;

        DanoAcc(Long varianteId, String sku, String productoNombre, String categoriaNombre, String atributo) {
            this.varianteId = varianteId;
            this.sku = sku;
            this.productoNombre = productoNombre;
            this.categoriaNombre = categoriaNombre;
            this.atributo = atributo;
        }

        PerdidasDanosAnaliticasDto.DanoVarianteResumenDto toDto() {
            return new PerdidasDanosAnaliticasDto.DanoVarianteResumenDto(
                    varianteId,
                    sku,
                    productoNombre,
                    categoriaNombre,
                    atributo,
                    unidades,
                    registros
            );
        }
    }
}

