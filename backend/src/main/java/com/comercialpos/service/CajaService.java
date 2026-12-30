package com.comercialpos.service;

import com.comercialpos.domain.entity.ArqueoDenominacion;
import com.comercialpos.domain.entity.EstadoCuadreCaja;
import com.comercialpos.domain.entity.EstadoSesionCaja;
import com.comercialpos.domain.entity.MedioPago;
import com.comercialpos.domain.entity.MovimientoCaja;
import com.comercialpos.domain.entity.OrigenMovimientoCaja;
import com.comercialpos.domain.entity.SesionCaja;
import com.comercialpos.domain.entity.TipoMonedaArqueo;
import com.comercialpos.domain.entity.TipoMovimientoCaja;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.dto.caja.AbrirCajaRequest;
import com.comercialpos.dto.caja.ArqueoDenominacionResponse;
import com.comercialpos.dto.caja.CerrarCajaRequest;
import com.comercialpos.dto.caja.DenominacionArqueoRequest;
import com.comercialpos.dto.caja.DetalleSesionCajaResponse;
import com.comercialpos.dto.caja.EstadoCajaActualResponse;
import com.comercialpos.dto.caja.ResumenFinancieroCajaResponse;
import com.comercialpos.dto.caja.SesionCajaResponse;
import com.comercialpos.exception.BusinessConflictException;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.exception.ResourceNotFoundException;
import com.comercialpos.exception.UnauthorizedException;
import com.comercialpos.repository.ArqueoDenominacionRepository;
import com.comercialpos.repository.MovimientoCajaRepository;
import com.comercialpos.repository.SesionCajaRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.security.AuthenticatedUser;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

@Service
public class CajaService {

    public static final BigDecimal MONTO_MAXIMO = new BigDecimal("9999999999.99");
    public static final int CANTIDAD_MAXIMA_DENOMINACION = 100000;
    public static final int MIS_SESIONES_LIMITE_DEFECTO = 20;
    public static final int MIS_SESIONES_LIMITE_MAXIMO = 100;
    public static final int SUPERVISION_LIMITE_DEFECTO = 50;
    public static final int SUPERVISION_LIMITE_MAXIMO = 200;

    private static final ZoneId ZONA_ECUADOR = ZoneId.of("America/Guayaquil");
    private static final BigDecimal CERO_USD = BigDecimal.ZERO.setScale(2, RoundingMode.UNNECESSARY);

    private static final Set<BigDecimal> BILLETES_USD_VALIDOS = Set.of(
            new BigDecimal("100.00"),
            new BigDecimal("50.00"),
            new BigDecimal("20.00"),
            new BigDecimal("10.00"),
            new BigDecimal("5.00"),
            new BigDecimal("1.00")
    );

    private static final Set<BigDecimal> MONEDAS_USD_VALIDAS = Set.of(
            new BigDecimal("1.00"),
            new BigDecimal("0.50"),
            new BigDecimal("0.25"),
            new BigDecimal("0.10"),
            new BigDecimal("0.05"),
            new BigDecimal("0.01")
    );

    private final SesionCajaRepository sesionCajaRepository;
    private final UsuarioRepository usuarioRepository;
    private final MovimientoCajaRepository movimientoCajaRepository;
    private final ArqueoDenominacionRepository arqueoDenominacionRepository;
    private PeriodoMensualGuard periodoMensualGuard;

    public CajaService(
            SesionCajaRepository sesionCajaRepository,
            UsuarioRepository usuarioRepository,
            MovimientoCajaRepository movimientoCajaRepository,
            ArqueoDenominacionRepository arqueoDenominacionRepository
    ) {
        this.sesionCajaRepository = sesionCajaRepository;
        this.usuarioRepository = usuarioRepository;
        this.movimientoCajaRepository = movimientoCajaRepository;
        this.arqueoDenominacionRepository = arqueoDenominacionRepository;
    }

    @Autowired(required = false)
    public void setPeriodoMensualGuard(PeriodoMensualGuard periodoMensualGuard) {
        this.periodoMensualGuard = periodoMensualGuard;
    }

    @Transactional
    public SesionCajaResponse abrirCaja(
            AbrirCajaRequest request,
            AuthenticatedUser authenticatedUser
    ) {
        if (authenticatedUser == null || authenticatedUser.id() == null) {
            throw new UnauthorizedException("Autenticación requerida para abrir una sesión de caja");
        }

        BigDecimal montoInicial = normalizeMontoInicial(request != null ? request.montoInicial() : null);

        if (periodoMensualGuard != null) {
            periodoMensualGuard.protegerEscrituraPeriodoActual();
        }

        // Bloqueo pesimista sobre el usuario para serializar aperturas concurrentes del mismo cajero
        // sin bloquear aperturas independientes de otros cajeros.
        Usuario responsable = usuarioRepository.findByIdForUpdate(authenticatedUser.id())
                .filter(Usuario::isActivo)
                .orElseThrow(() -> new UnauthorizedException("El usuario autenticado no existe o está inactivo"));

        if (sesionCajaRepository.existsByUsuarioIdAndEstado(responsable.getId(), EstadoSesionCaja.ABIERTA)) {
            throw new BusinessConflictException(
                    "Ya tienes una sesión de caja abierta. Debes cerrarla antes de abrir un nuevo turno."
            );
        }

        SesionCaja nuevaSesion = new SesionCaja(responsable, montoInicial);
        try {
            SesionCaja guardada = sesionCajaRepository.saveAndFlush(nuevaSesion);
            return SesionCajaResponse.fromEntity(guardada);
        } catch (DataIntegrityViolationException ex) {
            if (isUniqueOpenSessionViolation(ex)) {
                throw new BusinessConflictException(
                        "Ya tienes una sesión de caja abierta. Debes cerrarla antes de abrir un nuevo turno."
                );
            }
            throw ex;
        }
    }

    @Transactional(readOnly = true)
    public EstadoCajaActualResponse obtenerCajaActual(AuthenticatedUser authenticatedUser) {
        Usuario responsable = resolveResponsableReadOnly(authenticatedUser);

        return sesionCajaRepository
                .findFirstByUsuarioIdAndEstadoOrderByFechaAperturaDescIdDesc(
                        responsable.getId(),
                        EstadoSesionCaja.ABIERTA
                )
                .map(SesionCajaResponse::fromEntity)
                .map(EstadoCajaActualResponse::abierta)
                .orElseGet(EstadoCajaActualResponse::cerrada);
    }

    @Transactional(readOnly = true)
    public DetalleSesionCajaResponse obtenerResumenCajaActual(AuthenticatedUser authenticatedUser) {
        Usuario responsable = resolveResponsableReadOnly(authenticatedUser);

        SesionCaja sesionAbierta = sesionCajaRepository
                .findFirstByUsuarioIdAndEstadoOrderByFechaAperturaDescIdDesc(
                        responsable.getId(),
                        EstadoSesionCaja.ABIERTA
                )
                .orElseThrow(() -> new ResourceNotFoundException(
                        "No tienes una sesión de caja abierta actualmente"
                ));

        ResumenFinancieroCajaResponse resumen = calcularResumenFinanciero(sesionAbierta);
        return new DetalleSesionCajaResponse(
                SesionCajaResponse.fromEntity(sesionAbierta),
                resumen,
                null,
                Collections.emptyList()
        );
    }

    /**
     * Cierre transaccional del turno abierto del usuario autenticado con arqueo USD por denominaciones.
     * Utiliza el mismo bloqueo pesimista PESSIMISTIC_WRITE sobre la sesion ABIERTA que VentaTransactionExecutor,
     * serializando cierres duplicados y ventas simultaneas sin interbloqueos.
     */
    @Transactional
    public DetalleSesionCajaResponse cerrarCaja(
            CerrarCajaRequest request,
            AuthenticatedUser authenticatedUser
    ) {
        Usuario responsable = resolveResponsableReadOnly(authenticatedUser);
        if (request == null) {
            throw new BusinessValidationException("Los datos del arqueo y cierre de caja son obligatorios");
        }

        // 1. Validar denominaciones USD, combinaciones, unicidad y observacion antes de adquirir bloqueos
        List<DenominacionValidada> denominacionesValidadas = validateAndNormalizeDenominaciones(
                request.denominaciones()
        );
        String observacionCierre = normalizeObservacionCierre(request.observacionCierre());

        BigDecimal totalContadoEfectivo = CERO_USD;
        for (DenominacionValidada d : denominacionesValidadas) {
            totalContadoEfectivo = totalContadoEfectivo.add(d.subtotal());
        }
        if (totalContadoEfectivo.compareTo(MONTO_MAXIMO) > 0) {
            throw new BusinessValidationException("El total contado en efectivo excede el límite máximo permitido");
        }

        // 1.5 Coordinar Nivel 0 (periodo mensual) antes de bloquear la sesion ABIERTA (evita carrera con cierre mensual)
        if (periodoMensualGuard != null) {
            YearMonth mesActual = YearMonth.now(ZONA_ECUADOR);
            YearMonth mesApertura = sesionCajaRepository
                    .findFirstByUsuarioIdAndEstadoOrderByFechaAperturaDescIdDesc(responsable.getId(), EstadoSesionCaja.ABIERTA)
                    .map(s -> YearMonth.from(s.getFechaApertura().atZoneSameInstant(ZONA_ECUADOR)))
                    .orElse(null);
            periodoMensualGuard.protegerEscrituraPeriodosOrdenados(mesApertura, mesActual);
        }

        // 2. Bloquear la sesion ABIERTA del usuario con PESSIMISTIC_WRITE (compatible con VentaTransactionExecutor)
        SesionCaja sesion = sesionCajaRepository.findOpenByUsuarioIdForUpdate(responsable.getId())
                .orElseThrow(() -> new BusinessConflictException(
                        "No tienes una sesión de caja abierta para cerrar"
                ));

        if (sesion.getEstado() != EstadoSesionCaja.ABIERTA
                || !sesion.getUsuario().getId().equals(responsable.getId())) {
            throw new BusinessConflictException(
                    "La sesión de caja ya se encuentra cerrada o no pertenece al usuario autenticado"
            );
        }

        if (arqueoDenominacionRepository.existsBySesionCajaId(sesion.getId())) {
            throw new BusinessConflictException(
                    "La sesión de caja ya registra un arqueo de cierre"
            );
        }

        // 3. Calcular resumen financiero real exclusivamente desde movimientos_caja (sin doble contabilizacion)
        ResumenFinancieroCajaResponse resumen = calcularResumenFinanciero(sesion);
        BigDecimal totalEfectivoEsperado = resumen.totalEfectivoEsperado();
        if (totalEfectivoEsperado.compareTo(BigDecimal.ZERO) < 0) {
            throw new BusinessValidationException(
                    "El efectivo esperado calculado es negativo; revise los movimientos de caja antes de cerrar"
            );
        }

        BigDecimal diferenciaEfectivo = totalContadoEfectivo
                .subtract(totalEfectivoEsperado)
                .setScale(2, RoundingMode.UNNECESSARY);
        EstadoCuadreCaja resultadoCuadre = EstadoCuadreCaja.fromDiferencia(diferenciaEfectivo);

        // 4. Persistir detalle de arqueo USD (subtotales calculados en servidor)
        List<ArqueoDenominacion> entidadesArqueo = denominacionesValidadas.stream()
                .map(d -> new ArqueoDenominacion(
                        sesion,
                        d.tipoMoneda(),
                        d.valorDenominacion(),
                        d.cantidad(),
                        d.subtotal()
                ))
                .toList();
        List<ArqueoDenominacion> arqueosGuardados = arqueoDenominacionRepository.saveAllAndFlush(entidadesArqueo);

        // 5. Actualizar sesion a CERRADA con marca temporal del servidor y cifras congeladas
        sesion.setEstado(EstadoSesionCaja.CERRADA);
        sesion.setFechaCierre(OffsetDateTime.now(ZONA_ECUADOR));
        sesion.setTotalEfectivoEsperado(totalEfectivoEsperado);
        sesion.setTotalContadoEfectivo(totalContadoEfectivo);
        sesion.setDiferenciaEfectivo(diferenciaEfectivo);
        sesion.setTotalTransferencias(resumen.totalTransferencias());
        sesion.setTotalTarjetas(resumen.totalTarjetas());
        sesion.setObservacionCierre(observacionCierre);

        SesionCaja sesionCerrada = sesionCajaRepository.saveAndFlush(sesion);

        return new DetalleSesionCajaResponse(
                SesionCajaResponse.fromEntity(sesionCerrada),
                resumen,
                resultadoCuadre,
                arqueosGuardados.stream().map(ArqueoDenominacionResponse::fromEntity).toList()
        );
    }

    @Transactional(readOnly = true)
    public List<SesionCajaResponse> listarMisSesiones(
            AuthenticatedUser authenticatedUser,
            Integer limite
    ) {
        Usuario responsable = resolveResponsableReadOnly(authenticatedUser);
        int maxResultados = resolveLimite(limite, MIS_SESIONES_LIMITE_DEFECTO, MIS_SESIONES_LIMITE_MAXIMO);

        return sesionCajaRepository
                .findByUsuarioIdOrderByFechaAperturaDescIdDesc(responsable.getId())
                .stream()
                .limit(maxResultados)
                .map(SesionCajaResponse::fromEntity)
                .toList();
    }

    @Transactional(readOnly = true)
    public DetalleSesionCajaResponse obtenerDetalleMiSesion(
            Long sesionId,
            AuthenticatedUser authenticatedUser
    ) {
        Usuario responsable = resolveResponsableReadOnly(authenticatedUser);
        if (sesionId == null || sesionId <= 0) {
            throw new BusinessValidationException("El identificador de la sesión de caja debe ser positivo");
        }
        SesionCaja sesion = sesionCajaRepository.findWithUsuarioById(sesionId)
                .orElseThrow(() -> new ResourceNotFoundException("Sesión de caja no encontrada con id " + sesionId));

        if (!sesion.getUsuario().getId().equals(responsable.getId())) {
            throw new AccessDeniedException("No tiene permisos para consultar la sesión de caja de otro cajero");
        }

        return buildDetalleSesion(sesion);
    }

    @Transactional(readOnly = true)
    public List<SesionCajaResponse> listarSesionesSupervision(
            EstadoSesionCaja estado,
            Long usuarioId,
            Integer limite
    ) {
        int maxResultados = resolveLimite(limite, SUPERVISION_LIMITE_DEFECTO, SUPERVISION_LIMITE_MAXIMO);

        List<SesionCaja> base;
        if (usuarioId != null && estado != null) {
            base = sesionCajaRepository.findByUsuarioIdAndEstadoOrderByFechaAperturaDescIdDesc(usuarioId, estado);
        } else if (usuarioId != null) {
            base = sesionCajaRepository.findByUsuarioIdOrderByFechaAperturaDescIdDesc(usuarioId);
        } else if (estado != null) {
            base = sesionCajaRepository.findByEstadoOrderByFechaAperturaDescIdDesc(estado);
        } else {
            base = sesionCajaRepository.findAllByOrderByFechaAperturaDescIdDesc();
        }

        return base.stream()
                .limit(maxResultados)
                .map(SesionCajaResponse::fromEntity)
                .toList();
    }

    @Transactional(readOnly = true)
    public SesionCajaResponse obtenerSesionPorIdSupervision(Long id) {
        SesionCaja sesion = sesionCajaRepository.findWithUsuarioById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Sesión de caja no encontrada con id " + id));
        return SesionCajaResponse.fromEntity(sesion);
    }

    @Transactional(readOnly = true)
    public DetalleSesionCajaResponse obtenerDetalleSesionSupervision(Long id) {
        if (id == null || id <= 0) {
            throw new BusinessValidationException("El identificador de la sesión de caja debe ser positivo");
        }
        SesionCaja sesion = sesionCajaRepository.findWithUsuarioById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Sesión de caja no encontrada con id " + id));
        return buildDetalleSesion(sesion);
    }

    private DetalleSesionCajaResponse buildDetalleSesion(SesionCaja sesion) {
        ResumenFinancieroCajaResponse resumen = calcularResumenFinanciero(sesion);
        List<ArqueoDenominacionResponse> arqueo = arqueoDenominacionRepository
                .findBySesionCajaIdOrderByTipoMonedaAscValorDenominacionDesc(sesion.getId())
                .stream()
                .map(ArqueoDenominacionResponse::fromEntity)
                .toList();
        EstadoCuadreCaja resultadoCuadre = sesion.getEstado() == EstadoSesionCaja.CERRADA
                ? EstadoCuadreCaja.fromDiferencia(sesion.getDiferenciaEfectivo())
                : null;
        return new DetalleSesionCajaResponse(
                SesionCajaResponse.fromEntity(sesion),
                resumen,
                resultadoCuadre,
                arqueo
        );
    }

    /**
     * Calcula el resumen financiero real usando movimientos_caja como unica fuente de verdad
     * para evitar contabilizar dos veces una venta (cada venta genera exactamente un ingreso en movimientos_caja).
     */
    private ResumenFinancieroCajaResponse calcularResumenFinanciero(SesionCaja sesion) {
        BigDecimal montoInicial = sesion.getMontoInicial().setScale(2, RoundingMode.UNNECESSARY);
        List<MovimientoCaja> movimientos = movimientoCajaRepository
                .findBySesionCajaIdOrderByFechaAscIdAsc(sesion.getId());

        BigDecimal totalVentasEfectivo = CERO_USD;
        int cantidadVentasEfectivo = 0;
        BigDecimal totalVentasTransferencia = CERO_USD;
        int cantidadVentasTransferencia = 0;
        BigDecimal totalVentasTarjeta = CERO_USD;
        int cantidadVentasTarjeta = 0;

        BigDecimal totalAbonosEfectivo = CERO_USD;
        int cantidadAbonosEfectivo = 0;
        BigDecimal totalAbonosTransferencia = CERO_USD;
        int cantidadAbonosTransferencia = 0;
        BigDecimal totalAbonosTarjeta = CERO_USD;
        int cantidadAbonosTarjeta = 0;

        BigDecimal totalEgresosEfectivo = CERO_USD;
        int cantidadEgresosEfectivo = 0;

        for (MovimientoCaja mov : movimientos) {
            BigDecimal monto = mov.getMonto().setScale(2, RoundingMode.UNNECESSARY);
            if (mov.getOrigen() == OrigenMovimientoCaja.VENTA
                    && mov.getTipoMovimiento() == TipoMovimientoCaja.INGRESO) {
                if (mov.getMedioPago() == MedioPago.EFECTIVO) {
                    totalVentasEfectivo = totalVentasEfectivo.add(monto);
                    cantidadVentasEfectivo++;
                } else if (mov.getMedioPago() == MedioPago.TRANSFERENCIA) {
                    totalVentasTransferencia = totalVentasTransferencia.add(monto);
                    cantidadVentasTransferencia++;
                } else if (mov.getMedioPago() == MedioPago.TARJETA) {
                    totalVentasTarjeta = totalVentasTarjeta.add(monto);
                    cantidadVentasTarjeta++;
                } else {
                    throw new BusinessValidationException(
                            "Se detectó un movimiento de venta con medio de pago inconsistente (id " + mov.getId() + ")"
                    );
                }
            } else if (mov.getOrigen() == OrigenMovimientoCaja.ABONO_PLAN_SEPARE
                    && mov.getTipoMovimiento() == TipoMovimientoCaja.INGRESO) {
                if (mov.getMedioPago() == MedioPago.EFECTIVO) {
                    totalAbonosEfectivo = totalAbonosEfectivo.add(monto);
                    cantidadAbonosEfectivo++;
                } else if (mov.getMedioPago() == MedioPago.TRANSFERENCIA) {
                    totalAbonosTransferencia = totalAbonosTransferencia.add(monto);
                    cantidadAbonosTransferencia++;
                } else if (mov.getMedioPago() == MedioPago.TARJETA) {
                    totalAbonosTarjeta = totalAbonosTarjeta.add(monto);
                    cantidadAbonosTarjeta++;
                } else {
                    throw new BusinessValidationException(
                            "Se detectó un abono con medio de pago inconsistente (id " + mov.getId() + ")"
                    );
                }
            } else if (mov.getOrigen() == OrigenMovimientoCaja.EGRESO_MANUAL
                    && mov.getTipoMovimiento() == TipoMovimientoCaja.EGRESO
                    && mov.getMedioPago() == MedioPago.EFECTIVO) {
                totalEgresosEfectivo = totalEgresosEfectivo.add(monto);
                cantidadEgresosEfectivo++;
            } else {
                throw new BusinessValidationException(
                        "Se detectó un movimiento de caja inconsistente (id " + mov.getId() + ")"
                );
            }
        }

        BigDecimal totalIngresosEfectivo = totalVentasEfectivo
                .add(totalAbonosEfectivo)
                .setScale(2, RoundingMode.UNNECESSARY);
        BigDecimal totalEfectivoEsperado = montoInicial
                .add(totalIngresosEfectivo)
                .subtract(totalEgresosEfectivo)
                .setScale(2, RoundingMode.UNNECESSARY);
        BigDecimal totalTransferencias = totalVentasTransferencia
                .add(totalAbonosTransferencia)
                .setScale(2, RoundingMode.UNNECESSARY);
        BigDecimal totalTarjetas = totalVentasTarjeta
                .add(totalAbonosTarjeta)
                .setScale(2, RoundingMode.UNNECESSARY);

        return new ResumenFinancieroCajaResponse(
                montoInicial,
                totalVentasEfectivo,
                cantidadVentasEfectivo,
                totalVentasTransferencia,
                cantidadVentasTransferencia,
                totalVentasTarjeta,
                cantidadVentasTarjeta,
                totalAbonosEfectivo,
                cantidadAbonosEfectivo,
                totalAbonosTransferencia,
                cantidadAbonosTransferencia,
                totalAbonosTarjeta,
                cantidadAbonosTarjeta,
                totalEgresosEfectivo,
                cantidadEgresosEfectivo,
                totalIngresosEfectivo,
                totalEfectivoEsperado,
                totalTransferencias,
                totalTarjetas,
                movimientos.size()
        );
    }

    private List<DenominacionValidada> validateAndNormalizeDenominaciones(
            List<DenominacionArqueoRequest> rawList
    ) {
        if (rawList == null || rawList.isEmpty()) {
            throw new BusinessValidationException(
                    "Debe registrar al menos una denominación USD para el arqueo de caja"
            );
        }
        if (rawList.size() > 12) {
            throw new BusinessValidationException(
                    "El arqueo USD admite como máximo 12 combinaciones de denominaciones"
            );
        }

        Set<String> seenKeys = new HashSet<>();
        List<DenominacionValidada> result = new ArrayList<>(rawList.size());

        for (DenominacionArqueoRequest item : rawList) {
            if (item == null || item.tipoMoneda() == null || item.valorDenominacion() == null || item.cantidad() == null) {
                throw new BusinessValidationException(
                        "Cada línea del arqueo debe especificar tipo de moneda, denominación y cantidad"
                );
            }
            if (item.valorDenominacion().scale() > 2) {
                throw new BusinessValidationException(
                        "El valor de la denominación debe tener como máximo 2 decimales"
                );
            }
            BigDecimal valorNormalizado = item.valorDenominacion().setScale(2, RoundingMode.UNNECESSARY);

            boolean combinacionValida = (item.tipoMoneda() == TipoMonedaArqueo.BILLETE
                    && BILLETES_USD_VALIDOS.contains(valorNormalizado))
                    || (item.tipoMoneda() == TipoMonedaArqueo.MONEDA
                    && MONEDAS_USD_VALIDAS.contains(valorNormalizado));
            if (!combinacionValida) {
                throw new BusinessValidationException(
                        "Denominación USD inválida: " + item.tipoMoneda() + " de $" + valorNormalizado.toPlainString()
                );
            }

            if (item.cantidad() < 0 || item.cantidad() > CANTIDAD_MAXIMA_DENOMINACION) {
                throw new BusinessValidationException(
                        "La cantidad de " + item.tipoMoneda() + " de $" + valorNormalizado.toPlainString()
                                + " debe estar entre 0 y " + CANTIDAD_MAXIMA_DENOMINACION
                );
            }

            String uniqueKey = item.tipoMoneda().name() + ":" + valorNormalizado.toPlainString();
            if (!seenKeys.add(uniqueKey)) {
                throw new BusinessValidationException(
                        "Denominación duplicada en el arqueo: " + item.tipoMoneda() + " de $"
                                + valorNormalizado.toPlainString()
                );
            }

            BigDecimal subtotal = valorNormalizado
                    .multiply(BigDecimal.valueOf(item.cantidad()))
                    .setScale(2, RoundingMode.UNNECESSARY);

            result.add(new DenominacionValidada(item.tipoMoneda(), valorNormalizado, item.cantidad(), subtotal));
        }

        result.sort(
                Comparator.comparing(DenominacionValidada::tipoMoneda)
                        .thenComparing(DenominacionValidada::valorDenominacion, Comparator.reverseOrder())
        );
        return result;
    }

    private String normalizeObservacionCierre(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String trimmed = raw.trim();
        if (trimmed.length() > 1000) {
            throw new BusinessValidationException("La observación de cierre no puede superar 1000 caracteres");
        }
        return trimmed;
    }

    private Usuario resolveResponsableReadOnly(AuthenticatedUser authenticatedUser) {
        if (authenticatedUser == null || authenticatedUser.id() == null) {
            throw new UnauthorizedException("Autenticación requerida para consultar o cerrar la caja");
        }
        return usuarioRepository.findById(authenticatedUser.id())
                .filter(Usuario::isActivo)
                .orElseThrow(() -> new UnauthorizedException("El usuario autenticado no existe o está inactivo"));
    }

    private BigDecimal normalizeMontoInicial(BigDecimal raw) {
        if (raw == null) {
            throw new BusinessValidationException("El monto inicial es obligatorio");
        }
        if (raw.compareTo(BigDecimal.ZERO) < 0) {
            throw new BusinessValidationException("El monto inicial no puede ser negativo");
        }
        if (raw.scale() > 2) {
            throw new BusinessValidationException("El monto inicial debe tener como máximo 2 decimales");
        }
        if (raw.compareTo(MONTO_MAXIMO) > 0) {
            throw new BusinessValidationException("El monto inicial excede el límite máximo permitido");
        }
        return raw.setScale(2, RoundingMode.UNNECESSARY);
    }

    private int resolveLimite(Integer limite, int defecto, int maximo) {
        if (limite == null) {
            return defecto;
        }
        if (limite < 1 || limite > maximo) {
            throw new BusinessValidationException(
                    "El límite de resultados debe estar entre 1 y " + maximo
            );
        }
        return limite;
    }

    private boolean isUniqueOpenSessionViolation(Throwable ex) {
        Throwable cursor = ex;
        while (cursor != null) {
            String message = cursor.getMessage();
            if (message != null && message.toLowerCase().contains("uq_sesion_caja_abierta_usuario")) {
                return true;
            }
            cursor = cursor.getCause();
        }
        return false;
    }

    private record DenominacionValidada(
            TipoMonedaArqueo tipoMoneda,
            BigDecimal valorDenominacion,
            int cantidad,
            BigDecimal subtotal
    ) {
    }
}
