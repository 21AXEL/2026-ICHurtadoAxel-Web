package com.comercialpos.service;

import com.comercialpos.domain.entity.AbonoPlanSepare;
import com.comercialpos.domain.entity.AjusteInventario;
import com.comercialpos.domain.entity.CierreMensual;
import com.comercialpos.domain.entity.DetallePlanSepare;
import com.comercialpos.domain.entity.DetalleVenta;
import com.comercialpos.domain.entity.EstadoPlanSepare;
import com.comercialpos.domain.entity.EstadoSesionCaja;
import com.comercialpos.domain.entity.MedioPago;
import com.comercialpos.domain.entity.MetaMensual;
import com.comercialpos.domain.entity.MovimientoCaja;
import com.comercialpos.domain.entity.OrigenMovimientoCaja;
import com.comercialpos.domain.entity.PlanSepare;
import com.comercialpos.domain.entity.SesionCaja;
import com.comercialpos.domain.entity.TipoAjusteInventario;
import com.comercialpos.domain.entity.TipoMovimientoCaja;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.domain.entity.VarianteProducto;
import com.comercialpos.domain.entity.Venta;
import com.comercialpos.dto.cierre.CierreMensualDetalleSnapshotDto;
import com.comercialpos.dto.cierre.CierreMensualResponse;
import com.comercialpos.dto.cierre.PrevisualizacionCierreMensualResponse;
import com.comercialpos.dto.cierre.SesionAbiertaBloqueanteDto;
import com.comercialpos.dto.cierre.ValidacionCierreItemDto;
import com.comercialpos.exception.BusinessConflictException;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.exception.UnauthorizedException;
import com.comercialpos.repository.AbonoPlanSepareRepository;
import com.comercialpos.repository.AjusteInventarioRepository;
import com.comercialpos.repository.CierreMensualRepository;
import com.comercialpos.repository.DetallePlanSepareRepository;
import com.comercialpos.repository.DetalleVentaRepository;
import com.comercialpos.repository.MetaMensualRepository;
import com.comercialpos.repository.MovimientoCajaRepository;
import com.comercialpos.repository.PlanSepareRepository;
import com.comercialpos.repository.SesionCajaRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.repository.VentaRepository;
import com.comercialpos.security.AuthenticatedUser;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;

/**
 * Ejecutor transaccional separado del orquestador CierreMensualService.
 * Adquiere bloqueo consultivo transaccional EXCLUSIVO de Nivel 0 (pg_advisory_xact_lock)
 * bajo READ COMMITTED: espera a escrituras compartidas en vuelo, impide nuevas escrituras
 * sobre el periodo cerrado y garantiza lectura 100% consistente antes de congelar el snapshot.
 */
@Component
public class CierreMensualTransactionExecutor {

    public static final ZoneId ZONA_ECUADOR = ZoneId.of("America/Guayaquil");
    public static final String LEYENDA_DOCUMENTO_INTERNO =
            "INFORME INTERNO — SIN VALIDEZ TRIBUTARIA SRI";
    public static final String NOTA_ACTIVIDAD_COMERCIAL =
            "Métrica comercial operativa (ventas presenciales + Plan Separe ENTREGADO por fecha de entrega). "
                    + "No representa utilidad neta ni reconocimiento tributario. No incluye apartados ACTIVO ni PAGADO "
                    + "pendientes de entrega, ni vuelve a sumar abonos.";
    public static final String NOTA_RECAUDACION =
            "Recaudación financiera real calculada exclusivamente desde movimientos_caja (ingresos de ventas "
                    + "presenciales y abonos de Plan Separe). No incluye fondos iniciales de caja ni genera cobro en entregas.";
    public static final String NOTA_DANOS =
            "Bajas por productos dañados reportadas en unidades físicas, motivos y responsables, "
                    + "sin valoración monetaria ficticia a precio de venta (PD-07).";

    private static final BigDecimal CERO_USD = BigDecimal.ZERO.setScale(2, RoundingMode.UNNECESSARY);
    private static final BigDecimal CIEN = new BigDecimal("100");

    private final CierreMensualRepository cierreMensualRepository;
    private final PeriodoMensualGuard periodoMensualGuard;
    private final VentaRepository ventaRepository;
    private final DetalleVentaRepository detalleVentaRepository;
    private final PlanSepareRepository planSepareRepository;
    private final DetallePlanSepareRepository detallePlanSepareRepository;
    private final AbonoPlanSepareRepository abonoPlanSepareRepository;
    private final MovimientoCajaRepository movimientoCajaRepository;
    private final SesionCajaRepository sesionCajaRepository;
    private final AjusteInventarioRepository ajusteInventarioRepository;
    private final MetaMensualRepository metaMensualRepository;
    private final UsuarioRepository usuarioRepository;
    private final ObjectMapper objectMapper;

    private Clock clock = Clock.system(ZONA_ECUADOR);

    public CierreMensualTransactionExecutor(
            CierreMensualRepository cierreMensualRepository,
            PeriodoMensualGuard periodoMensualGuard,
            VentaRepository ventaRepository,
            DetalleVentaRepository detalleVentaRepository,
            PlanSepareRepository planSepareRepository,
            DetallePlanSepareRepository detallePlanSepareRepository,
            AbonoPlanSepareRepository abonoPlanSepareRepository,
            MovimientoCajaRepository movimientoCajaRepository,
            SesionCajaRepository sesionCajaRepository,
            AjusteInventarioRepository ajusteInventarioRepository,
            MetaMensualRepository metaMensualRepository,
            UsuarioRepository usuarioRepository,
            ObjectMapper objectMapper
    ) {
        this.cierreMensualRepository = cierreMensualRepository;
        this.periodoMensualGuard = periodoMensualGuard;
        this.ventaRepository = ventaRepository;
        this.detalleVentaRepository = detalleVentaRepository;
        this.planSepareRepository = planSepareRepository;
        this.detallePlanSepareRepository = detallePlanSepareRepository;
        this.abonoPlanSepareRepository = abonoPlanSepareRepository;
        this.movimientoCajaRepository = movimientoCajaRepository;
        this.sesionCajaRepository = sesionCajaRepository;
        this.ajusteInventarioRepository = ajusteInventarioRepository;
        this.metaMensualRepository = metaMensualRepository;
        this.usuarioRepository = usuarioRepository;
        this.objectMapper = objectMapper;
    }

    /**
     * Permite inyectar un Clock determinista exclusivamente en pruebas automatizadas.
     */
    public void setClockForTesting(Clock clock) {
        this.clock = clock != null ? clock : Clock.system(ZONA_ECUADOR);
    }

    public YearMonth currentEcuadorYearMonth() {
        return YearMonth.now(clock.withZone(ZONA_ECUADOR));
    }

    @Transactional(readOnly = true)
    public PrevisualizacionCierreMensualResponse previsualizarPeriodo(
            int anio,
            int mes,
            AuthenticatedUser authenticatedUser
    ) {
        resolveAdminActivo(authenticatedUser);
        String etiqueta = MetaMensualService.formatMesEtiqueta(anio, mes);

        Optional<CierreMensual> existente = cierreMensualRepository.findByAnioAndMes((short) anio, (short) mes);
        if (existente.isPresent()) {
            CierreMensual cierre = existente.get();
            CierreMensualResponse frozenDto = toResponse(cierre);
            List<ValidacionCierreItemDto> validaciones = List.of(
                    new ValidacionCierreItemDto(
                            "V-03",
                            "Cierre único del período",
                            "BLOQUEADO",
                            true,
                            String.format("El período %04d-%02d ya fue cerrado con el informe %s.", anio, mes, cierre.getNumeroInforme())
                    )
            );
            return new PrevisualizacionCierreMensualResponse(
                    anio,
                    mes,
                    etiqueta,
                    ZONA_ECUADOR.getId(),
                    true,
                    cierre.getId(),
                    cierre.getNumeroInforme(),
                    false,
                    validaciones,
                    Collections.emptyList(),
                    frozenDto
            );
        }

        EvaluationResult eval = evaluatePeriod(anio, mes, false);
        boolean puedeCerrar = eval.validaciones().stream()
                .noneMatch(v -> v.bloqueante() && "BLOQUEADO".equals(v.estado()));

        return new PrevisualizacionCierreMensualResponse(
                anio,
                mes,
                etiqueta,
                ZONA_ECUADOR.getId(),
                false,
                null,
                null,
                puedeCerrar,
                eval.validaciones(),
                eval.sesionesAbiertas(),
                eval.previewResponse()
        );
    }

    @Transactional
    public CierreMensualResponse confirmarCierreAtomico(
            int anio,
            int mes,
            String observacion,
            AuthenticatedUser authenticatedUser
    ) {
        Usuario responsable = resolveAdminActivo(authenticatedUser);

        // V-01 rapido antes de adquirir bloqueos: solo meses calendario ya finalizados
        YearMonth targetYm = YearMonth.of(anio, mes);
        YearMonth currentYm = currentEcuadorYearMonth();
        if (!targetYm.isBefore(currentYm)) {
            throw new BusinessValidationException(
                    String.format(
                            "No se puede cerrar el período %04d-%02d porque el mes aún está en curso o es futuro (mes actual en Ecuador: %s).",
                            anio, mes, currentYm
                    )
            );
        }

        // Nivel 0 EXCLUSIVO: serializa cierres concurrentes y espera a escrituras compartidas en vuelo
        periodoMensualGuard.adquirirBloqueoExclusivoParaCierre(anio, mes);

        // V-03 bajo bloqueo exclusivo: impedir duplicados
        if (cierreMensualRepository.existsByAnioAndMes((short) anio, (short) mes)) {
            throw new BusinessConflictException(
                    String.format("El período %04d-%02d ya fue cerrado mensualmente.", anio, mes)
            );
        }

        // Revalidar V-02 (con FOR UPDATE sobre sesiones abiertas del periodo) y V-04 (integridad financiera)
        EvaluationResult eval = evaluatePeriod(anio, mes, true);

        if (!eval.sesionesAbiertas().isEmpty()) {
            String detalle = eval.sesionesAbiertas().stream()
                    .map(s -> "#" + s.sesionId() + " (" + s.usuarioNombre() + ")")
                    .collect(Collectors.joining(", "));
            throw new BusinessConflictException(
                    "No se puede cerrar el mes porque existen sesiones de caja ABIERTAS que afectan al período: " + detalle
            );
        }

        if (!eval.inconsistenciasIntegridad().isEmpty()) {
            throw new BusinessConflictException(
                    "Se detectaron inconsistencias de integridad financiera en el período: "
                            + String.join("; ", eval.inconsistenciasIntegridad())
            );
        }

        long seq = cierreMensualRepository.nextInformeSequence();
        String numeroInforme = String.format("CM-%04d%02d-%04d", anio, mes, seq);
        String snapshotJson = serializeSnapshot(eval.detalleSnapshot());

        CierreMensual entity = eval.toEntity(numeroInforme, responsable, observacion, snapshotJson);
        CierreMensual guardado = cierreMensualRepository.saveAndFlush(entity);
        return toResponse(guardado, eval.detalleSnapshot());
    }

    public CierreMensualResponse toResponse(CierreMensual cierre) {
        CierreMensualDetalleSnapshotDto snapshot = deserializeSnapshot(cierre.getResumenDetalleJson());
        return toResponse(cierre, snapshot);
    }

    private CierreMensualResponse toResponse(CierreMensual c, CierreMensualDetalleSnapshotDto snapshot) {
        return new CierreMensualResponse(
                c.getId(),
                c.getNumeroInforme(),
                c.getAnio(),
                c.getMes(),
                MetaMensualService.formatMesEtiqueta(c.getAnio(), c.getMes()),
                c.getZonaHoraria(),
                c.getUsuarioCierre().getId(),
                c.getUsuarioCierre().getUsername(),
                c.getUsuarioCierre().getNombreCompleto(),
                c.getFechaCierre(),
                c.getCantidadVentas(),
                c.getTotalVentas(),
                c.getCantidadPlanesEntregados(),
                c.getTotalPlanesEntregados(),
                c.getActividadComercialCompletada(),
                c.getTotalOperacionesCompletadas(),
                c.getTotalVentasEfectivo(),
                c.getTotalVentasTransferencia(),
                c.getTotalVentasTarjeta(),
                c.getCantidadAbonos(),
                c.getTotalAbonos(),
                c.getTotalAbonosEfectivo(),
                c.getTotalAbonosTransferencia(),
                c.getTotalAbonosTarjeta(),
                c.getTotalRecaudado(),
                c.getTotalRecaudadoEfectivo(),
                c.getTotalRecaudadoTransferencia(),
                c.getTotalRecaudadoTarjeta(),
                c.getTotalEgresosEfectivo(),
                c.getPlanesCreadosPeriodo(),
                c.getValorPlanesCreadosPeriodo(),
                c.getUnidadesVentaDirecta(),
                c.getUnidadesPlanSepareEntregado(),
                c.getUnidadesComercializadasTotal(),
                c.getSesionesCajaCerradas(),
                c.getDiferenciaArqueosAcumulada(),
                c.getUnidadesEntradasInventario(),
                c.getUnidadesCorreccionesNetas(),
                c.getUnidadesBajasDano(),
                c.getMetaMensualObjetivo() != null,
                c.getMetaMensualObjetivo(),
                c.getPorcentajeCumplimientoMeta(),
                c.getObservacion(),
                snapshot
        );
    }

    private EvaluationResult evaluatePeriod(int anio, int mes, boolean lockOpenSessions) {
        YearMonth ym = YearMonth.of(anio, mes);
        YearMonth currentYm = currentEcuadorYearMonth();
        OffsetDateTime desde = ym.atDay(1).atStartOfDay(ZONA_ECUADOR).toOffsetDateTime();
        OffsetDateTime hastaExclusivo = ym.plusMonths(1).atDay(1).atStartOfDay(ZONA_ECUADOR).toOffsetDateTime();

        List<ValidacionCierreItemDto> validaciones = new ArrayList<>();

        // V-01: mes finalizado
        boolean mesFinalizado = ym.isBefore(currentYm);
        validaciones.add(new ValidacionCierreItemDto(
                "V-01",
                "Mes calendario finalizado",
                mesFinalizado ? "APROBADO" : "BLOQUEADO",
                true,
                mesFinalizado
                        ? "El período " + MetaMensualService.formatMesEtiqueta(anio, mes) + " ya finalizó en America/Guayaquil."
                        : "No se puede cerrar un mes en curso o futuro (mes actual en Ecuador: " + currentYm + ")."
        ));

        // V-02: sesiones de caja abiertas que afecten al periodo
        List<SesionCaja> sesionesAbiertasRaw = lockOpenSessions
                ? sesionCajaRepository.findAbiertasQueAfectanPeriodoForUpdate(desde, hastaExclusivo)
                : sesionCajaRepository.findAbiertasQueAfectanPeriodo(desde, hastaExclusivo);

        List<SesionAbiertaBloqueanteDto> sesionesAbiertas = sesionesAbiertasRaw.stream()
                .map(s -> new SesionAbiertaBloqueanteDto(
                        s.getId(),
                        s.getUsuario().getId(),
                        s.getUsuario().getUsername(),
                        s.getUsuario().getNombreCompleto(),
                        s.getFechaApertura(),
                        s.getMontoInicial()
                ))
                .toList();

        validaciones.add(new ValidacionCierreItemDto(
                "V-02",
                "Sin sesiones de caja abiertas del período",
                sesionesAbiertas.isEmpty() ? "APROBADO" : "BLOQUEADO",
                true,
                sesionesAbiertas.isEmpty()
                        ? "Todas las sesiones de caja que afectan al período están cerradas."
                        : "Existen " + sesionesAbiertas.size() + " sesiones de caja ABIERTAS pendientes de arqueo y cierre."
        ));

        // V-03: no duplicado (si llegamos aqui en preview/confirmacion, aun no existe)
        validaciones.add(new ValidacionCierreItemDto(
                "V-03",
                "Prevención de cierre duplicado",
                "APROBADO",
                true,
                "El período aún no registra un cierre mensual confirmado."
        ));

        // Cargar todas las operaciones del periodo [desde, hastaExclusivo)
        List<Venta> ventas = ventaRepository
                .findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(desde, hastaExclusivo);
        List<PlanSepare> planesCreados = planSepareRepository
                .findByFechaCreacionGreaterThanEqualAndFechaCreacionLessThanOrderByFechaCreacionAscIdAsc(desde, hastaExclusivo);
        List<PlanSepare> planesEntregados = planSepareRepository
                .findByEstadoAndFechaEntregaGreaterThanEqualAndFechaEntregaLessThanOrderByFechaEntregaAscIdAsc(
                        EstadoPlanSepare.ENTREGADO, desde, hastaExclusivo
                );
        List<AbonoPlanSepare> abonos = abonoPlanSepareRepository
                .findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(desde, hastaExclusivo);
        List<MovimientoCaja> movimientos = movimientoCajaRepository
                .findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(desde, hastaExclusivo);
        List<SesionCaja> sesionesCerradas = sesionCajaRepository
                .findByEstadoAndFechaAperturaGreaterThanEqualAndFechaAperturaLessThanOrderByFechaAperturaAscIdAsc(
                        EstadoSesionCaja.CERRADA, desde, hastaExclusivo
                );
        List<AjusteInventario> ajustes = ajusteInventarioRepository
                .findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaDescIdDesc(desde, hastaExclusivo);

        // V-04: integridad financiera cruzada (ventas <-> movimientos, abonos <-> movimientos, cajas cerradas completas)
        List<String> inconsistencias = validarIntegridadFinanciera(ventas, abonos, movimientos, sesionesCerradas);
        validaciones.add(new ValidacionCierreItemDto(
                "V-04",
                "Integridad financiera de ventas, abonos y cajas",
                inconsistencias.isEmpty() ? "APROBADO" : "BLOQUEADO",
                true,
                inconsistencias.isEmpty()
                        ? "Todos los cobros de ventas, abonos y cierres de caja del período cuadran exactamente."
                        : String.join("; ", inconsistencias)
        ));

        // Consolidar ventas por medio de pago
        BigDecimal totalVentas = CERO_USD;
        BigDecimal totalVentasEf = CERO_USD;
        BigDecimal totalVentasTrf = CERO_USD;
        BigDecimal totalVentasTarj = CERO_USD;
        for (Venta v : ventas) {
            BigDecimal m = v.getTotal().setScale(2, RoundingMode.UNNECESSARY);
            totalVentas = totalVentas.add(m);
            if (v.getMedioPago() == MedioPago.EFECTIVO) {
                totalVentasEf = totalVentasEf.add(m);
            } else if (v.getMedioPago() == MedioPago.TRANSFERENCIA) {
                totalVentasTrf = totalVentasTrf.add(m);
            } else if (v.getMedioPago() == MedioPago.TARJETA) {
                totalVentasTarj = totalVentasTarj.add(m);
            }
        }

        // Consolidar Plan Separe entregados en el periodo (sin doble conteo)
        BigDecimal totalPlanesEntregados = CERO_USD;
        for (PlanSepare p : planesEntregados) {
            totalPlanesEntregados = totalPlanesEntregados.add(p.getTotal().setScale(2, RoundingMode.UNNECESSARY));
        }

        BigDecimal actividadCompletada = totalVentas.add(totalPlanesEntregados).setScale(2, RoundingMode.UNNECESSARY);
        int totalOpsCompletadas = ventas.size() + planesEntregados.size();

        // Consolidar Plan Separe creados en el periodo
        BigDecimal valorPlanesCreados = CERO_USD;
        for (PlanSepare p : planesCreados) {
            valorPlanesCreados = valorPlanesCreados.add(p.getTotal().setScale(2, RoundingMode.UNNECESSARY));
        }

        // Consolidar abonos por medio de pago
        BigDecimal totalAbonos = CERO_USD;
        BigDecimal totalAbonosEf = CERO_USD;
        BigDecimal totalAbonosTrf = CERO_USD;
        BigDecimal totalAbonosTarj = CERO_USD;
        for (AbonoPlanSepare a : abonos) {
            BigDecimal m = a.getMonto().setScale(2, RoundingMode.UNNECESSARY);
            totalAbonos = totalAbonos.add(m);
            if (a.getMedioPago() == MedioPago.EFECTIVO) {
                totalAbonosEf = totalAbonosEf.add(m);
            } else if (a.getMedioPago() == MedioPago.TRANSFERENCIA) {
                totalAbonosTrf = totalAbonosTrf.add(m);
            } else if (a.getMedioPago() == MedioPago.TARJETA) {
                totalAbonosTarj = totalAbonosTarj.add(m);
            }
        }

        BigDecimal totalRecaudado = totalVentas.add(totalAbonos).setScale(2, RoundingMode.UNNECESSARY);
        BigDecimal totalRecaudadoEf = totalVentasEf.add(totalAbonosEf).setScale(2, RoundingMode.UNNECESSARY);
        BigDecimal totalRecaudadoTrf = totalVentasTrf.add(totalAbonosTrf).setScale(2, RoundingMode.UNNECESSARY);
        BigDecimal totalRecaudadoTarj = totalVentasTarj.add(totalAbonosTarj).setScale(2, RoundingMode.UNNECESSARY);

        BigDecimal totalEgresosEf = CERO_USD;
        for (MovimientoCaja mov : movimientos) {
            if (mov.getTipoMovimiento() == TipoMovimientoCaja.EGRESO
                    && mov.getOrigen() == OrigenMovimientoCaja.EGRESO_MANUAL) {
                totalEgresosEf = totalEgresosEf.add(mov.getMonto().setScale(2, RoundingMode.UNNECESSARY));
            }
        }

        // Consolidar sesiones cerradas y diferencias de arqueo
        BigDecimal diferenciaArqueos = CERO_USD;
        List<CierreMensualDetalleSnapshotDto.SesionCajaSnapshotDto> sesionesSnapshot = new ArrayList<>();
        for (SesionCaja s : sesionesCerradas) {
            BigDecimal dif = s.getDiferenciaEfectivo() != null
                    ? s.getDiferenciaEfectivo().setScale(2, RoundingMode.UNNECESSARY)
                    : CERO_USD;
            diferenciaArqueos = diferenciaArqueos.add(dif);
            sesionesSnapshot.add(new CierreMensualDetalleSnapshotDto.SesionCajaSnapshotDto(
                    s.getId(),
                    s.getUsuario().getNombreCompleto(),
                    s.getUsuario().getUsername(),
                    s.getFechaApertura(),
                    s.getFechaCierre(),
                    s.getMontoInicial(),
                    s.getTotalEfectivoEsperado(),
                    s.getTotalContadoEfectivo(),
                    dif,
                    s.getTotalTransferencias(),
                    s.getTotalTarjetas()
            ));
        }

        // Consolidar movimientos de inventario y bajas por danos (PD-07: unidades, motivo y responsable)
        int entradasUnidades = 0;
        int correccionesNetas = 0;
        int bajasDanoUnidades = 0;
        List<CierreMensualDetalleSnapshotDto.BajaDanoSnapshotDto> bajasSnapshot = new ArrayList<>();
        for (AjusteInventario aj : ajustes) {
            if (aj.getTipoAjuste() == TipoAjusteInventario.ENTRADA) {
                entradasUnidades += Math.abs(aj.getCantidadAjuste());
            } else if (aj.getTipoAjuste() == TipoAjusteInventario.AJUSTE_CORRECCION) {
                correccionesNetas += aj.getCantidadAjuste();
            } else if (aj.getTipoAjuste() == TipoAjusteInventario.BAJA_DANO) {
                int qty = Math.abs(aj.getCantidadAjuste());
                bajasDanoUnidades += qty;
                VarianteProducto v = aj.getVariante();
                bajasSnapshot.add(new CierreMensualDetalleSnapshotDto.BajaDanoSnapshotDto(
                        aj.getId(),
                        aj.getFecha(),
                        v.getSku(),
                        v.getProducto().getNombre(),
                        v.getProducto().getCategoria().getNombre(),
                        v.getAtributo(),
                        qty,
                        aj.getMotivo(),
                        aj.getUsuario().getNombreCompleto(),
                        aj.getUsuario().getUsername()
                ));
            }
        }

        // Consolidar ranking de productos y variantes comercializadas (venta directa + Plan Separe ENTREGADO)
        List<DetalleVenta> detallesVenta = ventas.isEmpty()
                ? Collections.emptyList()
                : detalleVentaRepository.findByVentaIdInOrderByVentaIdAscIdAsc(
                        ventas.stream().map(Venta::getId).toList()
                );
        List<DetallePlanSepare> detallesEntregados = planesEntregados.isEmpty()
                ? Collections.emptyList()
                : detallePlanSepareRepository.findByPlanSepareIdInOrderByPlanSepareIdAscIdAsc(
                        planesEntregados.stream().map(PlanSepare::getId).toList()
                );

        ProductConsolidation prodCons = consolidateProducts(detallesVenta, detallesEntregados);
        List<CierreMensualDetalleSnapshotDto.CajeroSnapshotDto> cajerosSnapshot =
                consolidateCajeros(ventas, abonos, planesCreados, planesEntregados);

        // Meta mensual vigente (PD-09: NULL si no existe, nunca 0% ficticio)
        MetaMensual meta = metaMensualRepository.findByAnioAndMes((short) anio, (short) mes).orElse(null);
        BigDecimal metaObjetivo = null;
        BigDecimal porcentajeMeta = null;
        String estadoMetaTexto = "Sin meta configurada";
        if (meta != null) {
            metaObjetivo = meta.getMontoObjetivo().setScale(2, RoundingMode.UNNECESSARY);
            porcentajeMeta = actividadCompletada
                    .multiply(CIEN)
                    .divide(metaObjetivo, 2, RoundingMode.HALF_UP);
            estadoMetaTexto = actividadCompletada.compareTo(metaObjetivo) >= 0
                    ? "Meta cumplida"
                    : "En progreso";
        }

        // V-06: advertencias informativas (no bloquean)
        List<String> advs = new ArrayList<>();
        if (meta == null) {
            advs.add("No existe meta mensual configurada (se guardará Sin meta configurada y porcentaje nulo).");
        }
        if (diferenciaArqueos.compareTo(BigDecimal.ZERO) != 0) {
            advs.add("Existe una diferencia acumulada de arqueos de caja de $" + diferenciaArqueos.toPlainString() + ".");
        }
        validaciones.add(new ValidacionCierreItemDto(
                "V-06",
                "Meta mensual y diferencias de arqueo",
                advs.isEmpty() ? "APROBADO" : "ADVERTENCIA",
                false,
                advs.isEmpty()
                        ? "Meta mensual configurada y arqueos cuadrados sin diferencias."
                        : String.join(" ", advs)
        ));

        CierreMensualDetalleSnapshotDto detalleSnapshot = new CierreMensualDetalleSnapshotDto(
                LEYENDA_DOCUMENTO_INTERNO,
                NOTA_ACTIVIDAD_COMERCIAL,
                NOTA_RECAUDACION,
                NOTA_DANOS,
                estadoMetaTexto,
                cajerosSnapshot,
                prodCons.productos(),
                prodCons.variantes(),
                bajasSnapshot,
                sesionesSnapshot
        );

        return new EvaluationResult(
                anio,
                mes,
                validaciones,
                sesionesAbiertas,
                inconsistencias,
                ventas.size(),
                totalVentas,
                planesEntregados.size(),
                totalPlanesEntregados,
                actividadCompletada,
                totalOpsCompletadas,
                totalVentasEf,
                totalVentasTrf,
                totalVentasTarj,
                abonos.size(),
                totalAbonos,
                totalAbonosEf,
                totalAbonosTrf,
                totalAbonosTarj,
                totalRecaudado,
                totalRecaudadoEf,
                totalRecaudadoTrf,
                totalRecaudadoTarj,
                totalEgresosEf,
                planesCreados.size(),
                valorPlanesCreados,
                prodCons.unidadesVentaDirecta(),
                prodCons.unidadesPlanSepareEntregado(),
                prodCons.unidadesVentaDirecta() + prodCons.unidadesPlanSepareEntregado(),
                sesionesCerradas.size(),
                diferenciaArqueos,
                entradasUnidades,
                correccionesNetas,
                bajasDanoUnidades,
                metaObjetivo,
                porcentajeMeta,
                detalleSnapshot
        );
    }

    private List<String> validarIntegridadFinanciera(
            List<Venta> ventas,
            List<AbonoPlanSepare> abonos,
            List<MovimientoCaja> movimientos,
            List<SesionCaja> sesionesCerradas
    ) {
        List<String> errors = new ArrayList<>();

        Map<Long, MovimientoCaja> movPorVenta = new HashMap<>();
        Map<Long, MovimientoCaja> movPorAbono = new HashMap<>();
        for (MovimientoCaja m : movimientos) {
            if (m.getTipoMovimiento() == TipoMovimientoCaja.INGRESO && m.getOrigen() == OrigenMovimientoCaja.VENTA && m.getVenta() != null) {
                movPorVenta.put(m.getVenta().getId(), m);
            } else if (m.getTipoMovimiento() == TipoMovimientoCaja.INGRESO && m.getOrigen() == OrigenMovimientoCaja.ABONO_PLAN_SEPARE && m.getAbonoPlanSepareId() != null) {
                movPorAbono.put(m.getAbonoPlanSepareId(), m);
            }
        }

        for (Venta v : ventas) {
            MovimientoCaja mov = movPorVenta.get(v.getId());
            if (mov == null) {
                errors.add("La venta " + v.getNumeroComprobante() + " no tiene movimiento de caja coincidente en el período");
            } else if (mov.getMonto().compareTo(v.getTotal()) != 0 || mov.getMedioPago() != v.getMedioPago()) {
                errors.add("El movimiento de caja de la venta " + v.getNumeroComprobante() + " no coincide en monto o medio de pago");
            }
        }

        for (AbonoPlanSepare a : abonos) {
            MovimientoCaja mov = movPorAbono.get(a.getId());
            if (mov == null) {
                errors.add("El abono " + a.getNumeroComprobante() + " no tiene movimiento de caja coincidente en el período");
            } else if (mov.getMonto().compareTo(a.getMonto()) != 0 || mov.getMedioPago() != a.getMedioPago()) {
                errors.add("El movimiento de caja del abono " + a.getNumeroComprobante() + " no coincide en monto o medio de pago");
            }
        }

        for (SesionCaja s : sesionesCerradas) {
            if (s.getFechaCierre() == null || s.getTotalEfectivoEsperado() == null || s.getTotalContadoEfectivo() == null) {
                errors.add("La sesión de caja cerrada #" + s.getId() + " tiene datos de cierre incompletos");
            }
        }

        return errors;
    }

    private ProductConsolidation consolidateProducts(
            List<DetalleVenta> detallesVenta,
            List<DetallePlanSepare> detallesEntregados
    ) {
        Map<Long, ProdAcc> byProd = new HashMap<>();
        Map<Long, VarAcc> byVar = new HashMap<>();
        int unidadesDirecta = 0;
        int unidadesPlan = 0;

        for (DetalleVenta d : detallesVenta) {
            VarianteProducto v = d.getVariante();
            int q = d.getCantidad();
            BigDecimal sub = d.getSubtotal().setScale(2, RoundingMode.UNNECESSARY);
            unidadesDirecta += q;

            ProdAcc pa = byProd.computeIfAbsent(v.getProducto().getId(),
                    id -> new ProdAcc(id, v.getProducto().getNombre(), v.getProducto().getCategoria().getNombre()));
            pa.uDir += q;
            pa.vDir = pa.vDir.add(sub);

            VarAcc va = byVar.computeIfAbsent(v.getId(),
                    id -> new VarAcc(id, v.getSku(), v.getProducto().getId(), v.getProducto().getNombre(),
                            v.getProducto().getCategoria().getNombre(), v.getAtributo()));
            va.uDir += q;
            va.vDir = va.vDir.add(sub);
        }

        for (DetallePlanSepare d : detallesEntregados) {
            VarianteProducto v = d.getVariante();
            int q = d.getCantidad();
            BigDecimal sub = d.getSubtotal().setScale(2, RoundingMode.UNNECESSARY);
            unidadesPlan += q;

            ProdAcc pa = byProd.computeIfAbsent(v.getProducto().getId(),
                    id -> new ProdAcc(id, v.getProducto().getNombre(), v.getProducto().getCategoria().getNombre()));
            pa.uPlan += q;
            pa.vPlan = pa.vPlan.add(sub);

            VarAcc va = byVar.computeIfAbsent(v.getId(),
                    id -> new VarAcc(id, v.getSku(), v.getProducto().getId(), v.getProducto().getNombre(),
                            v.getProducto().getCategoria().getNombre(), v.getAtributo()));
            va.uPlan += q;
            va.vPlan = va.vPlan.add(sub);
        }

        List<CierreMensualDetalleSnapshotDto.ProductoSnapshotDto> productos = byProd.values().stream()
                .map(ProdAcc::toDto)
                .sorted(Comparator
                        .comparingInt(CierreMensualDetalleSnapshotDto.ProductoSnapshotDto::unidadesTotales).reversed()
                        .thenComparing(CierreMensualDetalleSnapshotDto.ProductoSnapshotDto::valorTotal, Comparator.reverseOrder()))
                .toList();

        List<CierreMensualDetalleSnapshotDto.VarianteSnapshotDto> variantes = byVar.values().stream()
                .map(VarAcc::toDto)
                .sorted(Comparator
                        .comparingInt(CierreMensualDetalleSnapshotDto.VarianteSnapshotDto::unidadesTotales).reversed()
                        .thenComparing(CierreMensualDetalleSnapshotDto.VarianteSnapshotDto::valorTotal, Comparator.reverseOrder()))
                .toList();

        return new ProductConsolidation(unidadesDirecta, unidadesPlan, productos, variantes);
    }

    private List<CierreMensualDetalleSnapshotDto.CajeroSnapshotDto> consolidateCajeros(
            List<Venta> ventas,
            List<AbonoPlanSepare> abonos,
            List<PlanSepare> planesCreados,
            List<PlanSepare> planesEntregados
    ) {
        Map<Long, CajeroAcc> byUser = new HashMap<>();

        for (Venta v : ventas) {
            CajeroAcc acc = byUser.computeIfAbsent(v.getUsuario().getId(), id -> new CajeroAcc(v.getUsuario()));
            BigDecimal m = v.getTotal().setScale(2, RoundingMode.UNNECESSARY);
            acc.ventasCount++;
            acc.ventasTotal = acc.ventasTotal.add(m);
            if (v.getMedioPago() == MedioPago.EFECTIVO) {
                acc.ventasEf = acc.ventasEf.add(m);
            } else if (v.getMedioPago() == MedioPago.TRANSFERENCIA) {
                acc.ventasTrf = acc.ventasTrf.add(m);
            } else if (v.getMedioPago() == MedioPago.TARJETA) {
                acc.ventasTarj = acc.ventasTarj.add(m);
            }
        }
        for (AbonoPlanSepare a : abonos) {
            CajeroAcc acc = byUser.computeIfAbsent(a.getUsuario().getId(), id -> new CajeroAcc(a.getUsuario()));
            acc.abonosCount++;
            acc.abonosTotal = acc.abonosTotal.add(a.getMonto().setScale(2, RoundingMode.UNNECESSARY));
        }
        for (PlanSepare p : planesCreados) {
            CajeroAcc acc = byUser.computeIfAbsent(p.getUsuarioCreacion().getId(), id -> new CajeroAcc(p.getUsuarioCreacion()));
            acc.apartadosCreados++;
        }
        for (PlanSepare p : planesEntregados) {
            if (p.getUsuarioEntrega() != null) {
                CajeroAcc acc = byUser.computeIfAbsent(p.getUsuarioEntrega().getId(), id -> new CajeroAcc(p.getUsuarioEntrega()));
                acc.entregasCount++;
                acc.entregasTotal = acc.entregasTotal.add(p.getTotal().setScale(2, RoundingMode.UNNECESSARY));
            }
        }

        return byUser.values().stream()
                .map(CajeroAcc::toDto)
                .sorted(Comparator
                        .comparing(CierreMensualDetalleSnapshotDto.CajeroSnapshotDto::totalRecaudadoCajero, Comparator.reverseOrder())
                        .thenComparing(CierreMensualDetalleSnapshotDto.CajeroSnapshotDto::usuarioNombre))
                .toList();
    }

    private String serializeSnapshot(CierreMensualDetalleSnapshotDto snapshot) {
        return objectMapper.writeValueAsString(snapshot);
    }

    private CierreMensualDetalleSnapshotDto deserializeSnapshot(String json) {
        return objectMapper.readValue(json, CierreMensualDetalleSnapshotDto.class);
    }

    private Usuario resolveAdminActivo(AuthenticatedUser authenticatedUser) {
        if (authenticatedUser == null || authenticatedUser.id() == null) {
            throw new UnauthorizedException("Autenticación requerida para operar el cierre mensual");
        }
        return usuarioRepository.findById(authenticatedUser.id())
                .filter(Usuario::isActivo)
                .orElseThrow(() -> new UnauthorizedException("El usuario autenticado no existe o está inactivo"));
    }

    private record ProductConsolidation(
            int unidadesVentaDirecta,
            int unidadesPlanSepareEntregado,
            List<CierreMensualDetalleSnapshotDto.ProductoSnapshotDto> productos,
            List<CierreMensualDetalleSnapshotDto.VarianteSnapshotDto> variantes
    ) {
    }

    private static final class ProdAcc {
        final Long id;
        final String nombre;
        final String categoria;
        int uDir = 0;
        BigDecimal vDir = CERO_USD;
        int uPlan = 0;
        BigDecimal vPlan = CERO_USD;

        ProdAcc(Long id, String nombre, String categoria) {
            this.id = id;
            this.nombre = nombre;
            this.categoria = categoria;
        }

        CierreMensualDetalleSnapshotDto.ProductoSnapshotDto toDto() {
            return new CierreMensualDetalleSnapshotDto.ProductoSnapshotDto(
                    id, nombre, categoria, uDir, vDir, uPlan, vPlan, uDir + uPlan,
                    vDir.add(vPlan).setScale(2, RoundingMode.UNNECESSARY)
            );
        }
    }

    private static final class VarAcc {
        final Long id;
        final String sku;
        final Long productoId;
        final String productoNombre;
        final String categoria;
        final String atributo;
        int uDir = 0;
        BigDecimal vDir = CERO_USD;
        int uPlan = 0;
        BigDecimal vPlan = CERO_USD;

        VarAcc(Long id, String sku, Long productoId, String productoNombre, String categoria, String atributo) {
            this.id = id;
            this.sku = sku;
            this.productoId = productoId;
            this.productoNombre = productoNombre;
            this.categoria = categoria;
            this.atributo = atributo;
        }

        CierreMensualDetalleSnapshotDto.VarianteSnapshotDto toDto() {
            return new CierreMensualDetalleSnapshotDto.VarianteSnapshotDto(
                    id, sku, productoId, productoNombre, categoria, atributo, uDir, vDir, uPlan, vPlan,
                    uDir + uPlan, vDir.add(vPlan).setScale(2, RoundingMode.UNNECESSARY)
            );
        }
    }

    private static final class CajeroAcc {
        final Usuario u;
        int ventasCount = 0;
        BigDecimal ventasTotal = CERO_USD;
        BigDecimal ventasEf = CERO_USD;
        BigDecimal ventasTrf = CERO_USD;
        BigDecimal ventasTarj = CERO_USD;
        int abonosCount = 0;
        BigDecimal abonosTotal = CERO_USD;
        int apartadosCreados = 0;
        int entregasCount = 0;
        BigDecimal entregasTotal = CERO_USD;

        CajeroAcc(Usuario u) {
            this.u = u;
        }

        CierreMensualDetalleSnapshotDto.CajeroSnapshotDto toDto() {
            return new CierreMensualDetalleSnapshotDto.CajeroSnapshotDto(
                    u.getId(), u.getUsername(), u.getNombreCompleto(), u.getRol().name(),
                    ventasCount, ventasTotal, ventasEf, ventasTrf, ventasTarj,
                    abonosCount, abonosTotal, apartadosCreados, entregasCount, entregasTotal,
                    ventasTotal.add(abonosTotal).setScale(2, RoundingMode.UNNECESSARY),
                    ventasTotal.add(entregasTotal).setScale(2, RoundingMode.UNNECESSARY)
            );
        }
    }

    private record EvaluationResult(
            int anio,
            int mes,
            List<ValidacionCierreItemDto> validaciones,
            List<SesionAbiertaBloqueanteDto> sesionesAbiertas,
            List<String> inconsistenciasIntegridad,
            int cantidadVentas,
            BigDecimal totalVentas,
            int cantidadPlanesEntregados,
            BigDecimal totalPlanesEntregados,
            BigDecimal actividadComercialCompletada,
            int totalOperacionesCompletadas,
            BigDecimal totalVentasEfectivo,
            BigDecimal totalVentasTransferencia,
            BigDecimal totalVentasTarjeta,
            int cantidadAbonos,
            BigDecimal totalAbonos,
            BigDecimal totalAbonosEfectivo,
            BigDecimal totalAbonosTransferencia,
            BigDecimal totalAbonosTarjeta,
            BigDecimal totalRecaudado,
            BigDecimal totalRecaudadoEfectivo,
            BigDecimal totalRecaudadoTransferencia,
            BigDecimal totalRecaudadoTarjeta,
            BigDecimal totalEgresosEfectivo,
            int planesCreadosPeriodo,
            BigDecimal valorPlanesCreadosPeriodo,
            int unidadesVentaDirecta,
            int unidadesPlanSepareEntregado,
            int unidadesComercializadasTotal,
            int sesionesCajaCerradas,
            BigDecimal diferenciaArqueosAcumulada,
            int unidadesEntradasInventario,
            int unidadesCorreccionesNetas,
            int unidadesBajasDano,
            BigDecimal metaMensualObjetivo,
            BigDecimal porcentajeCumplimientoMeta,
            CierreMensualDetalleSnapshotDto detalleSnapshot
    ) {
        CierreMensual toEntity(
                String numeroInforme,
                Usuario responsable,
                String observacion,
                String snapshotJson
        ) {
            CierreMensual c = new CierreMensual();
            c.setNumeroInforme(numeroInforme);
            c.setAnio((short) anio);
            c.setMes((short) mes);
            c.setZonaHoraria(ZONA_ECUADOR.getId());
            c.setUsuarioCierre(responsable);
            c.setFechaCierre(OffsetDateTime.now(ZONA_ECUADOR));
            c.setCantidadVentas(cantidadVentas);
            c.setTotalVentas(totalVentas);
            c.setCantidadPlanesEntregados(cantidadPlanesEntregados);
            c.setTotalPlanesEntregados(totalPlanesEntregados);
            c.setActividadComercialCompletada(actividadComercialCompletada);
            c.setTotalOperacionesCompletadas(totalOperacionesCompletadas);
            c.setTotalVentasEfectivo(totalVentasEfectivo);
            c.setTotalVentasTransferencia(totalVentasTransferencia);
            c.setTotalVentasTarjeta(totalVentasTarjeta);
            c.setCantidadAbonos(cantidadAbonos);
            c.setTotalAbonos(totalAbonos);
            c.setTotalAbonosEfectivo(totalAbonosEfectivo);
            c.setTotalAbonosTransferencia(totalAbonosTransferencia);
            c.setTotalAbonosTarjeta(totalAbonosTarjeta);
            c.setTotalRecaudado(totalRecaudado);
            c.setTotalRecaudadoEfectivo(totalRecaudadoEfectivo);
            c.setTotalRecaudadoTransferencia(totalRecaudadoTransferencia);
            c.setTotalRecaudadoTarjeta(totalRecaudadoTarjeta);
            c.setTotalEgresosEfectivo(totalEgresosEfectivo);
            c.setPlanesCreadosPeriodo(planesCreadosPeriodo);
            c.setValorPlanesCreadosPeriodo(valorPlanesCreadosPeriodo);
            c.setUnidadesVentaDirecta(unidadesVentaDirecta);
            c.setUnidadesPlanSepareEntregado(unidadesPlanSepareEntregado);
            c.setUnidadesComercializadasTotal(unidadesComercializadasTotal);
            c.setSesionesCajaCerradas(sesionesCajaCerradas);
            c.setDiferenciaArqueosAcumulada(diferenciaArqueosAcumulada);
            c.setUnidadesEntradasInventario(unidadesEntradasInventario);
            c.setUnidadesCorreccionesNetas(unidadesCorreccionesNetas);
            c.setUnidadesBajasDano(unidadesBajasDano);
            c.setMetaMensualObjetivo(metaMensualObjetivo);
            c.setPorcentajeCumplimientoMeta(porcentajeCumplimientoMeta);
            c.setResumenDetalleJson(snapshotJson);
            c.setObservacion(observacion);
            return c;
        }

        CierreMensualResponse previewResponse() {
            return new CierreMensualResponse(
                    null,
                    null,
                    anio,
                    mes,
                    MetaMensualService.formatMesEtiqueta(anio, mes),
                    ZONA_ECUADOR.getId(),
                    null,
                    null,
                    null,
                    null,
                    cantidadVentas,
                    totalVentas,
                    cantidadPlanesEntregados,
                    totalPlanesEntregados,
                    actividadComercialCompletada,
                    totalOperacionesCompletadas,
                    totalVentasEfectivo,
                    totalVentasTransferencia,
                    totalVentasTarjeta,
                    cantidadAbonos,
                    totalAbonos,
                    totalAbonosEfectivo,
                    totalAbonosTransferencia,
                    totalAbonosTarjeta,
                    totalRecaudado,
                    totalRecaudadoEfectivo,
                    totalRecaudadoTransferencia,
                    totalRecaudadoTarjeta,
                    totalEgresosEfectivo,
                    planesCreadosPeriodo,
                    valorPlanesCreadosPeriodo,
                    unidadesVentaDirecta,
                    unidadesPlanSepareEntregado,
                    unidadesComercializadasTotal,
                    sesionesCajaCerradas,
                    diferenciaArqueosAcumulada,
                    unidadesEntradasInventario,
                    unidadesCorreccionesNetas,
                    unidadesBajasDano,
                    metaMensualObjetivo != null,
                    metaMensualObjetivo,
                    porcentajeCumplimientoMeta,
                    null,
                    detalleSnapshot
            );
        }
    }
}

