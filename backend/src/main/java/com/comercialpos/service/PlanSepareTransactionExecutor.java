package com.comercialpos.service;

import com.comercialpos.domain.entity.AbonoPlanSepare;
import com.comercialpos.domain.entity.Cliente;
import com.comercialpos.domain.entity.DetallePlanSepare;
import com.comercialpos.domain.entity.EstadoPlanSepare;
import com.comercialpos.domain.entity.EstadoSesionCaja;
import com.comercialpos.domain.entity.MedioPago;
import com.comercialpos.domain.entity.MovimientoCaja;
import com.comercialpos.domain.entity.PlanSepare;
import com.comercialpos.domain.entity.SesionCaja;
import com.comercialpos.domain.entity.TarifaAplicada;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.domain.entity.VarianteProducto;
import com.comercialpos.dto.plansepare.AbonoPlanSepareResponse;
import com.comercialpos.dto.plansepare.AbonoRegistroResultado;
import com.comercialpos.dto.plansepare.PlanSepareRegistroResultado;
import com.comercialpos.dto.plansepare.PlanSepareResponse;
import com.comercialpos.dto.plansepare.RegistrarAbonoPlanSepareResponse;
import com.comercialpos.exception.BusinessConflictException;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.exception.ResourceNotFoundException;
import com.comercialpos.exception.UnauthorizedException;
import com.comercialpos.repository.AbonoPlanSepareRepository;
import com.comercialpos.repository.ClienteRepository;
import com.comercialpos.repository.DetallePlanSepareRepository;
import com.comercialpos.repository.MovimientoCajaRepository;
import com.comercialpos.repository.PlanSepareRepository;
import com.comercialpos.repository.SesionCajaRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.repository.VarianteProductoRepository;
import com.comercialpos.security.AuthenticatedUser;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import java.util.stream.Collectors;

/**
 * Ejecutor transaccional de Plan Separe separado de PlanSepareService para evitar self-invocation
 * de proxies @Transactional y respetar la jerarquia aciclica global de bloqueos PostgreSQL:
 * Nivel 1: SESION_CAJA -> Nivel 2: PLAN_SEPARE -> Nivel 3: VARIANTE_PRODUCTO (id ASC).
 */
@Component
public class PlanSepareTransactionExecutor {

    public static final BigDecimal MONTO_MAXIMO = VentaTransactionExecutor.MONTO_MAXIMO;
    private static final ZoneId ZONA_ECUADOR = ZoneId.of("America/Guayaquil");

    private final PlanSepareRepository planSepareRepository;
    private final DetallePlanSepareRepository detallePlanSepareRepository;
    private final AbonoPlanSepareRepository abonoPlanSepareRepository;
    private final MovimientoCajaRepository movimientoCajaRepository;
    private final SesionCajaRepository sesionCajaRepository;
    private final VarianteProductoRepository varianteRepository;
    private final ClienteRepository clienteRepository;
    private final UsuarioRepository usuarioRepository;
    private PeriodoMensualGuard periodoMensualGuard;

    public PlanSepareTransactionExecutor(
            PlanSepareRepository planSepareRepository,
            DetallePlanSepareRepository detallePlanSepareRepository,
            AbonoPlanSepareRepository abonoPlanSepareRepository,
            MovimientoCajaRepository movimientoCajaRepository,
            SesionCajaRepository sesionCajaRepository,
            VarianteProductoRepository varianteRepository,
            ClienteRepository clienteRepository,
            UsuarioRepository usuarioRepository
    ) {
        this.planSepareRepository = planSepareRepository;
        this.detallePlanSepareRepository = detallePlanSepareRepository;
        this.abonoPlanSepareRepository = abonoPlanSepareRepository;
        this.movimientoCajaRepository = movimientoCajaRepository;
        this.sesionCajaRepository = sesionCajaRepository;
        this.varianteRepository = varianteRepository;
        this.clienteRepository = clienteRepository;
        this.usuarioRepository = usuarioRepository;
    }

    @Autowired(required = false)
    public void setPeriodoMensualGuard(PeriodoMensualGuard periodoMensualGuard) {
        this.periodoMensualGuard = periodoMensualGuard;
    }

    @Transactional(readOnly = true)
    public Optional<PlanSepareResponse> buscarPlanIdempotente(
            AuthenticatedUser authenticatedUser,
            String idempotencyKey,
            String expectedRequestHash
    ) {
        Usuario responsable = resolveUsuarioActivo(authenticatedUser);
        return planSepareRepository
                .findWithRelacionesByUsuarioCreacionIdAndIdempotencyKey(responsable.getId(), idempotencyKey)
                .map(existing -> resolveExistingIdempotentPlan(existing, expectedRequestHash));
    }

    /**
     * Crea un Plan Separe reservando stock_reservado sin descontar stock_fisico.
     * Orden de bloqueos: Nivel 3 (variantes_producto por id ASC).
     */
    @Transactional
    public PlanSepareRegistroResultado ejecutarCreacionAtomica(
            AuthenticatedUser authenticatedUser,
            Long clienteId,
            TreeMap<Long, Integer> cantidadesPorVariante,
            BigDecimal totalEsperado,
            String observacion,
            String idempotencyKey,
            String requestHash
    ) {
        if (periodoMensualGuard != null) {
            periodoMensualGuard.protegerEscrituraPeriodoActual();
        }
        Usuario responsable = resolveUsuarioActivo(authenticatedUser);

        // Validar cliente registrado (prohibido Consumidor Final)
        Cliente cliente = clienteRepository.findById(clienteId)
                .orElseThrow(() -> new ResourceNotFoundException(
                        "Cliente no encontrado con id " + clienteId
                ));
        if (cliente.isEsConsumidorFinal()) {
            throw new BusinessValidationException(
                    "El Plan Separe requiere un cliente registrado con identificación; no se permite usar Consumidor Final"
            );
        }

        // Nivel 3: bloquear variantes en orden estricto ascendente por ID
        List<VarianteBloqueada> bloqueadas = new ArrayList<>(cantidadesPorVariante.size());
        Map<Long, Integer> cantidadPorProducto = new HashMap<>();

        for (Map.Entry<Long, Integer> entry : cantidadesPorVariante.entrySet()) {
            Long varianteId = entry.getKey();
            int cantidad = entry.getValue();

            VarianteProducto variante = varianteRepository.findByIdForUpdate(varianteId)
                    .orElseThrow(() -> new ResourceNotFoundException(
                            "Variante no encontrada con id " + varianteId
                    ));

            if (!variante.isActivo()) {
                throw new BusinessValidationException(
                        "La variante " + variante.getSku() + " está inactiva y no puede apartarse"
                );
            }
            if (!variante.getProducto().isActivo()) {
                throw new BusinessValidationException(
                        "El producto '" + variante.getProducto().getNombre()
                                + "' está inactivo y no puede apartarse"
                );
            }

            int stockFisico = variante.getStockFisico();
            int stockReservado = variante.getStockReservado();
            if (stockFisico < 0 || stockReservado < 0 || stockReservado > stockFisico) {
                throw new BusinessValidationException(
                        "Estado de existencias inconsistente para la variante " + variante.getSku()
                );
            }

            int stockDisponible = stockFisico - stockReservado;
            if (cantidad > stockDisponible) {
                throw new BusinessConflictException(
                        "Stock disponible insuficiente para apartar " + variante.getSku()
                                + " (" + variante.getProducto().getNombre() + "): solicitado "
                                + cantidad + ", disponible " + stockDisponible
                                + " (reservado: " + stockReservado + ")"
                );
            }

            bloqueadas.add(new VarianteBloqueada(variante, cantidad));
            cantidadPorProducto.merge(variante.getProducto().getId(), cantidad, Math::addExact);
        }

        // Evaluar precios minorista/mayorista con la misma regla determinista por producto que Venta
        List<LineaCalculada> lineas = new ArrayList<>(bloqueadas.size());
        BigDecimal total = BigDecimal.ZERO.setScale(2, RoundingMode.UNNECESSARY);

        for (VarianteBloqueada item : bloqueadas) {
            VarianteProducto variante = item.variante();
            int cantidad = item.cantidad();
            Integer minimoMayorista = variante.getProducto().getCantidadMinimaMayorista();
            int cantidadProducto = cantidadPorProducto.get(variante.getProducto().getId());

            TarifaAplicada tarifaLinea = VentaService.resolverTarifaProducto(minimoMayorista, cantidadProducto);

            BigDecimal rawPrecio = (tarifaLinea == TarifaAplicada.MAYORISTA)
                    ? variante.getPrecioMayorista()
                    : variante.getPrecioMinorista();
            if (rawPrecio == null || rawPrecio.compareTo(BigDecimal.ZERO) <= 0) {
                throw new BusinessValidationException(
                        "La variante " + variante.getSku() + " no tiene un precio "
                                + tarifaLinea.name().toLowerCase() + " válido"
                );
            }

            BigDecimal precioUnitario = rawPrecio.setScale(2, RoundingMode.UNNECESSARY);
            BigDecimal subtotal = precioUnitario
                    .multiply(BigDecimal.valueOf(cantidad))
                    .setScale(2, RoundingMode.HALF_UP);
            total = total.add(subtotal).setScale(2, RoundingMode.HALF_UP);

            lineas.add(new LineaCalculada(variante, cantidad, tarifaLinea, precioUnitario, subtotal));
        }

        if (total.compareTo(BigDecimal.ZERO) <= 0 || total.compareTo(MONTO_MAXIMO) > 0) {
            throw new BusinessValidationException("El total calculado del Plan Separe está fuera del rango permitido");
        }

        if (totalEsperado != null && total.compareTo(totalEsperado) != 0) {
            throw new BusinessConflictException(
                    "Los precios o la tarifa mayorista se actualizaron antes de confirmar el Plan Separe "
                            + "(total cotizado: $" + totalEsperado.toPlainString()
                            + ", total vigente: $" + total.toPlainString()
                            + "). Actualiza la cotización antes de apartar."
            );
        }

        // Reservar stock SIN descontar stock_fisico
        for (LineaCalculada linea : lineas) {
            VarianteProducto variante = linea.variante();
            variante.setStockReservado(variante.getStockReservado() + linea.cantidad());
            varianteRepository.save(variante);
        }

        long seqComprobante = planSepareRepository.nextComprobanteSequence();
        String numeroComprobante = String.format("PS-%06d", seqComprobante);

        PlanSepare plan = new PlanSepare(
                numeroComprobante,
                cliente,
                responsable,
                total,
                observacion,
                idempotencyKey,
                requestHash
        );
        PlanSepare planGuardado = planSepareRepository.saveAndFlush(plan);

        List<DetallePlanSepare> detalles = lineas.stream()
                .map(linea -> new DetallePlanSepare(
                        planGuardado,
                        linea.variante(),
                        linea.cantidad(),
                        linea.tarifaAplicada(),
                        linea.precioUnitario(),
                        linea.subtotal()
                ))
                .toList();
        List<DetallePlanSepare> detallesGuardados = detallePlanSepareRepository.saveAllAndFlush(detalles);

        PlanSepareResponse response = PlanSepareResponse.fromEntities(
                planGuardado,
                detallesGuardados,
                Collections.emptyList(),
                Collections.emptyMap()
        );
        return new PlanSepareRegistroResultado(response, false);
    }

    /**
     * Consulta previa (o posterior a colision de unicidad) sin exigir que la caja siga abierta
     * ni que el plan siga ACTIVO: un reintento legitimo recupera el abono original.
     */
    @Transactional(readOnly = true)
    public Optional<RegistrarAbonoPlanSepareResponse> buscarAbonoIdempotente(
            AuthenticatedUser authenticatedUser,
            String idempotencyKey,
            String expectedRequestHash
    ) {
        Usuario responsable = resolveUsuarioActivo(authenticatedUser);
        return abonoPlanSepareRepository
                .findWithRelacionesByUsuarioIdAndIdempotencyKey(responsable.getId(), idempotencyKey)
                .map(existing -> resolveExistingIdempotentAbono(existing, expectedRequestHash));
    }

    /**
     * Registra un abono parcial o final de Plan Separe con ingreso exacto en caja.
     * Orden de bloqueos: Nivel 1 (SESION_CAJA) -> Nivel 2 (PLAN_SEPARE).
     */
    @Transactional
    public AbonoRegistroResultado ejecutarAbonoAtomico(
            AuthenticatedUser authenticatedUser,
            Long planId,
            BigDecimal monto,
            MedioPago medioPago,
            BigDecimal montoRecibido,
            String referenciaPago,
            String idempotencyKey,
            String requestHash
    ) {
        if (periodoMensualGuard != null) {
            periodoMensualGuard.protegerEscrituraPeriodoActual();
        }
        Usuario responsable = resolveUsuarioActivo(authenticatedUser);

        // Nivel 1: bloquear la sesion de caja ABIERTA del usuario autenticado
        SesionCaja sesionCaja = sesionCajaRepository.findOpenByUsuarioIdForUpdate(responsable.getId())
                .orElseThrow(() -> new BusinessValidationException(
                        "Debes tener una caja abierta para registrar un abono de Plan Separe"
                ));

        if (sesionCaja.getEstado() != EstadoSesionCaja.ABIERTA
                || !sesionCaja.getUsuario().getId().equals(responsable.getId())) {
            throw new BusinessValidationException(
                    "La sesión de caja no está abierta o no pertenece al usuario autenticado"
            );
        }

        // Doble verificacion de idempotencia bajo bloqueo de caja
        Optional<AbonoPlanSepare> existenteBajoBloqueo = abonoPlanSepareRepository
                .findWithRelacionesByUsuarioIdAndIdempotencyKey(responsable.getId(), idempotencyKey);
        if (existenteBajoBloqueo.isPresent()) {
            RegistrarAbonoPlanSepareResponse recuperado =
                    resolveExistingIdempotentAbono(existenteBajoBloqueo.get(), requestHash);
            return new AbonoRegistroResultado(recuperado, true);
        }

        // Nivel 2: bloquear exclusivamente la fila de planes_separe
        PlanSepare plan = planSepareRepository.findByIdForUpdate(planId)
                .orElseThrow(() -> new ResourceNotFoundException(
                        "Plan Separe no encontrado con id " + planId
                ));

        if (plan.getEstado() == EstadoPlanSepare.PAGADO) {
            throw new BusinessConflictException(
                    "El Plan Separe " + plan.getNumeroComprobante()
                            + " ya está completamente pagado y pendiente de entrega"
            );
        }
        if (plan.getEstado() == EstadoPlanSepare.ENTREGADO) {
            throw new BusinessConflictException(
                    "El Plan Separe " + plan.getNumeroComprobante()
                            + " ya fue entregado y no admite nuevos abonos"
            );
        }
        if (plan.getEstado() != EstadoPlanSepare.ACTIVO) {
            throw new BusinessConflictException(
                    "El Plan Separe " + plan.getNumeroComprobante()
                            + " en estado " + plan.getEstado() + " no admite abonos"
            );
        }

        BigDecimal saldoActual = plan.getSaldoPendiente().setScale(2, RoundingMode.UNNECESSARY);
        if (saldoActual.compareTo(BigDecimal.ZERO) <= 0) {
            throw new BusinessConflictException(
                    "El Plan Separe " + plan.getNumeroComprobante() + " no tiene saldo pendiente"
            );
        }
        if (monto.compareTo(saldoActual) > 0) {
            throw new BusinessConflictException(
                    "El monto del abono ($" + monto.toPlainString()
                            + ") supera el saldo pendiente actual ($" + saldoActual.toPlainString() + ")"
            );
        }

        // Reglas de cobro segun medio de pago
        BigDecimal montoRecibidoPersistido;
        BigDecimal vueltoPersistido;
        String referenciaPersistida;
        if (medioPago == MedioPago.EFECTIVO) {
            if (montoRecibido == null) {
                throw new BusinessValidationException("El monto recibido en efectivo es obligatorio");
            }
            if (montoRecibido.compareTo(monto) < 0) {
                throw new BusinessValidationException(
                        "El efectivo recibido ($" + montoRecibido.toPlainString()
                                + ") es insuficiente para cubrir el abono ($" + monto.toPlainString() + ")"
                );
            }
            montoRecibidoPersistido = montoRecibido;
            vueltoPersistido = montoRecibido.subtract(monto).setScale(2, RoundingMode.UNNECESSARY);
            referenciaPersistida = null;
        } else {
            montoRecibidoPersistido = null;
            vueltoPersistido = null;
            referenciaPersistida = referenciaPago;
        }

        long seqAbono = abonoPlanSepareRepository.nextComprobanteSequence();
        String numeroAbono = String.format("ABN-%06d", seqAbono);

        AbonoPlanSepare abono = new AbonoPlanSepare(
                numeroAbono,
                plan,
                sesionCaja,
                responsable,
                monto,
                medioPago,
                montoRecibidoPersistido,
                vueltoPersistido,
                referenciaPersistida,
                idempotencyKey,
                requestHash
        );
        AbonoPlanSepare abonoGuardado = abonoPlanSepareRepository.saveAndFlush(abono);

        // Un unico movimiento financiero por el monto real del abono (separando EFECTIVO / TRANSFERENCIA / TARJETA)
        MovimientoCaja movimiento = MovimientoCaja.ingresoPorAbonoPlanSepare(
                sesionCaja,
                responsable,
                abonoGuardado.getId(),
                medioPago,
                monto,
                "Abono " + numeroAbono + " (" + plan.getNumeroComprobante() + ")"
        );
        MovimientoCaja movimientoGuardado = movimientoCajaRepository.saveAndFlush(movimiento);

        // Actualizar saldo y estado del plan (NO descontar stock todavia)
        BigDecimal nuevoSaldo = saldoActual.subtract(monto).setScale(2, RoundingMode.UNNECESSARY);
        plan.setSaldoPendiente(nuevoSaldo);
        if (nuevoSaldo.compareTo(BigDecimal.ZERO) == 0) {
            plan.setEstado(EstadoPlanSepare.PAGADO);
        }
        PlanSepare planActualizado = planSepareRepository.saveAndFlush(plan);

        AbonoPlanSepareResponse abonoDto = AbonoPlanSepareResponse.fromEntity(
                abonoGuardado,
                movimientoGuardado.getId()
        );
        PlanSepareResponse planDto = buildPlanResponse(planActualizado);
        return new AbonoRegistroResultado(
                new RegistrarAbonoPlanSepareResponse(abonoDto, planDto),
                false
        );
    }

    /**
     * Confirma la entrega fisica de la mercancia cuando el plan esta PAGADO y sin saldo pendiente.
     * Orden de bloqueos: Nivel 2 (PLAN_SEPARE) -> Nivel 3 (VARIANTE_PRODUCTO por id ASC).
     * No genera nueva venta ni movimiento financiero.
     */
    @Transactional
    public PlanSepareResponse ejecutarEntregaAtomica(
            Long planId,
            AuthenticatedUser authenticatedUser
    ) {
        if (periodoMensualGuard != null) {
            periodoMensualGuard.protegerEscrituraPeriodoActual();
        }
        Usuario responsable = resolveUsuarioActivo(authenticatedUser);

        // Nivel 2: bloquear fila del plan
        PlanSepare plan = planSepareRepository.findByIdForUpdate(planId)
                .orElseThrow(() -> new ResourceNotFoundException(
                        "Plan Separe no encontrado con id " + planId
                ));

        if (plan.getEstado() == EstadoPlanSepare.ENTREGADO) {
            throw new BusinessConflictException(
                    "La mercancía del Plan Separe " + plan.getNumeroComprobante() + " ya fue entregada"
            );
        }

        BigDecimal saldo = plan.getSaldoPendiente().setScale(2, RoundingMode.UNNECESSARY);
        if (plan.getEstado() == EstadoPlanSepare.ACTIVO || saldo.compareTo(BigDecimal.ZERO) > 0) {
            throw new BusinessConflictException(
                    "No se puede entregar la mercancía del Plan Separe " + plan.getNumeroComprobante()
                            + " mientras exista saldo pendiente ($" + saldo.toPlainString()
                            + "). El pago debe estar completado."
            );
        }
        if (plan.getEstado() != EstadoPlanSepare.PAGADO) {
            throw new BusinessConflictException(
                    "El Plan Separe " + plan.getNumeroComprobante()
                            + " en estado " + plan.getEstado() + " no puede entregarse"
            );
        }

        List<DetallePlanSepare> detalles = detallePlanSepareRepository.findByPlanSepareIdOrderByIdAsc(plan.getId());
        if (detalles.isEmpty()) {
            throw new BusinessConflictException(
                    "El Plan Separe " + plan.getNumeroComprobante() + " no tiene artículos reservados"
            );
        }

        // Consolidar cantidades por variante en orden ascendente de ID para adquirir bloqueos Nivel 3 sin deadlocks
        TreeMap<Long, Integer> cantidadesPorVariante = new TreeMap<>();
        for (DetallePlanSepare detalle : detalles) {
            cantidadesPorVariante.merge(detalle.getVariante().getId(), detalle.getCantidad(), Math::addExact);
        }

        List<VarianteBloqueada> bloqueadas = new ArrayList<>(cantidadesPorVariante.size());
        for (Map.Entry<Long, Integer> entry : cantidadesPorVariante.entrySet()) {
            Long varianteId = entry.getKey();
            int cantidad = entry.getValue();

            VarianteProducto variante = varianteRepository.findByIdForUpdate(varianteId)
                    .orElseThrow(() -> new ResourceNotFoundException(
                            "Variante no encontrada con id " + varianteId
                    ));

            if (variante.getStockReservado() < cantidad || variante.getStockFisico() < cantidad) {
                throw new BusinessConflictException(
                        "Inconsistencia de inventario reservado para " + variante.getSku()
                                + ": físico=" + variante.getStockFisico()
                                + ", reservado=" + variante.getStockReservado()
                                + ", a entregar=" + cantidad
                );
            }
            bloqueadas.add(new VarianteBloqueada(variante, cantidad));
        }

        // Descontar stock reservado y stock fisico en la misma transaccion (stock_disponible permanece invariante)
        for (VarianteBloqueada item : bloqueadas) {
            VarianteProducto variante = item.variante();
            variante.setStockReservado(variante.getStockReservado() - item.cantidad());
            variante.setStockFisico(variante.getStockFisico() - item.cantidad());
            varianteRepository.save(variante);
        }

        plan.setEstado(EstadoPlanSepare.ENTREGADO);
        plan.setUsuarioEntrega(responsable);
        plan.setFechaEntrega(OffsetDateTime.now(ZONA_ECUADOR));
        PlanSepare planEntregado = planSepareRepository.saveAndFlush(plan);

        return buildPlanResponse(planEntregado);
    }

    private PlanSepareResponse resolveExistingIdempotentPlan(PlanSepare existing, String expectedRequestHash) {
        if (existing.getRequestHash() == null
                || expectedRequestHash == null
                || !expectedRequestHash.equals(existing.getRequestHash())) {
            throw new BusinessConflictException(
                    "La clave de idempotencia ya fue utilizada para crear un Plan Separe con datos diferentes."
            );
        }
        return buildPlanResponse(existing);
    }

    private RegistrarAbonoPlanSepareResponse resolveExistingIdempotentAbono(
            AbonoPlanSepare existing,
            String expectedRequestHash
    ) {
        if (existing.getRequestHash() == null
                || expectedRequestHash == null
                || !expectedRequestHash.equals(existing.getRequestHash())) {
            throw new BusinessConflictException(
                    "La clave de idempotencia ya fue utilizada para registrar un abono con datos diferentes."
            );
        }
        Long movId = movimientoCajaRepository.findByAbonoPlanSepareId(existing.getId())
                .map(MovimientoCaja::getId)
                .orElse(null);
        AbonoPlanSepareResponse abonoDto = AbonoPlanSepareResponse.fromEntity(existing, movId);
        PlanSepareResponse planDto = buildPlanResponse(existing.getPlanSepare());
        return new RegistrarAbonoPlanSepareResponse(abonoDto, planDto);
    }

    private PlanSepareResponse buildPlanResponse(PlanSepare plan) {
        List<DetallePlanSepare> detalles = detallePlanSepareRepository.findByPlanSepareIdOrderByIdAsc(plan.getId());
        List<AbonoPlanSepare> abonos = abonoPlanSepareRepository.findByPlanSepareIdOrderByFechaAscIdAsc(plan.getId());
        Map<Long, Long> movPorAbono = mapMovimientosPorAbono(abonos);
        return PlanSepareResponse.fromEntities(plan, detalles, abonos, movPorAbono);
    }

    private Map<Long, Long> mapMovimientosPorAbono(List<AbonoPlanSepare> abonos) {
        if (abonos.isEmpty()) {
            return Collections.emptyMap();
        }
        List<Long> ids = abonos.stream().map(AbonoPlanSepare::getId).toList();
        return movimientoCajaRepository.findByAbonoPlanSepareIdIn(ids).stream()
                .filter(m -> m.getAbonoPlanSepareId() != null)
                .collect(Collectors.toMap(
                        MovimientoCaja::getAbonoPlanSepareId,
                        MovimientoCaja::getId,
                        (a, b) -> a
                ));
    }

    private Usuario resolveUsuarioActivo(AuthenticatedUser authenticatedUser) {
        if (authenticatedUser == null || authenticatedUser.id() == null) {
            throw new UnauthorizedException("Autenticación requerida para operar Plan Separe");
        }
        return usuarioRepository.findById(authenticatedUser.id())
                .filter(Usuario::isActivo)
                .orElseThrow(() -> new UnauthorizedException("El usuario autenticado no existe o está inactivo"));
    }

    private record VarianteBloqueada(VarianteProducto variante, int cantidad) {
    }

    private record LineaCalculada(
            VarianteProducto variante,
            int cantidad,
            TarifaAplicada tarifaAplicada,
            BigDecimal precioUnitario,
            BigDecimal subtotal
    ) {
    }
}

