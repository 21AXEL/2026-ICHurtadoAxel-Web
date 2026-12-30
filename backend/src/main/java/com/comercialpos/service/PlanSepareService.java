package com.comercialpos.service;

import com.comercialpos.domain.entity.AbonoPlanSepare;
import com.comercialpos.domain.entity.DetallePlanSepare;
import com.comercialpos.domain.entity.EstadoPlanSepare;
import com.comercialpos.domain.entity.MedioPago;
import com.comercialpos.domain.entity.MovimientoCaja;
import com.comercialpos.domain.entity.PlanSepare;
import com.comercialpos.domain.entity.TarifaAplicada;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.dto.plansepare.AbonoPlanSepareResponse;
import com.comercialpos.dto.plansepare.AbonoRegistroResultado;
import com.comercialpos.dto.plansepare.CrearPlanSepareRequest;
import com.comercialpos.dto.plansepare.PlanSepareRegistroResultado;
import com.comercialpos.dto.plansepare.PlanSepareResponse;
import com.comercialpos.dto.plansepare.RegistrarAbonoPlanSepareRequest;
import com.comercialpos.dto.plansepare.RegistrarAbonoPlanSepareResponse;
import com.comercialpos.dto.venta.CotizacionVentaResponse;
import com.comercialpos.dto.venta.CotizarVentaRequest;
import com.comercialpos.dto.venta.ItemVentaRequest;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.exception.ResourceNotFoundException;
import com.comercialpos.exception.UnauthorizedException;
import com.comercialpos.repository.AbonoPlanSepareRepository;
import com.comercialpos.repository.DetallePlanSepareRepository;
import com.comercialpos.repository.MovimientoCajaRepository;
import com.comercialpos.repository.PlanSepareRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.security.AuthenticatedUser;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Collections;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

@Service
public class PlanSepareService {

    public static final BigDecimal MONTO_MAXIMO = PlanSepareTransactionExecutor.MONTO_MAXIMO;
    public static final int LIMITE_DEFECTO = 50;
    public static final int LIMITE_MAXIMO = 200;
    private static final Pattern IDEMPOTENCY_KEY_PATTERN = Pattern.compile("^[a-zA-Z0-9._-]{8,64}$");

    private final PlanSepareTransactionExecutor transactionExecutor;
    private final VentaService ventaService;
    private final PlanSepareRepository planSepareRepository;
    private final DetallePlanSepareRepository detallePlanSepareRepository;
    private final AbonoPlanSepareRepository abonoPlanSepareRepository;
    private final MovimientoCajaRepository movimientoCajaRepository;
    private final UsuarioRepository usuarioRepository;

    public PlanSepareService(
            PlanSepareTransactionExecutor transactionExecutor,
            VentaService ventaService,
            PlanSepareRepository planSepareRepository,
            DetallePlanSepareRepository detallePlanSepareRepository,
            AbonoPlanSepareRepository abonoPlanSepareRepository,
            MovimientoCajaRepository movimientoCajaRepository,
            UsuarioRepository usuarioRepository
    ) {
        this.transactionExecutor = transactionExecutor;
        this.ventaService = ventaService;
        this.planSepareRepository = planSepareRepository;
        this.detallePlanSepareRepository = detallePlanSepareRepository;
        this.abonoPlanSepareRepository = abonoPlanSepareRepository;
        this.movimientoCajaRepository = movimientoCajaRepository;
        this.usuarioRepository = usuarioRepository;
    }

    /**
     * Reutiliza la misma cotizacion segura de VentaService para evaluar precios minoristas/mayoristas
     * y disponibilidad antes de crear un Plan Separe.
     */
    @Transactional(readOnly = true)
    public CotizacionVentaResponse cotizarPlanSepare(
            CotizarVentaRequest request,
            AuthenticatedUser authenticatedUser
    ) {
        return ventaService.cotizarVenta(request, authenticatedUser);
    }

    /**
     * Orquestador no transaccional para crear Plan Separe con idempotencia persistente.
     */
    public PlanSepareRegistroResultado crearPlanSepare(
            CrearPlanSepareRequest request,
            String rawIdempotencyKey,
            AuthenticatedUser authenticatedUser
    ) {
        if (authenticatedUser == null || authenticatedUser.id() == null) {
            throw new UnauthorizedException("Autenticación requerida para crear un Plan Separe");
        }
        if (request == null) {
            throw new BusinessValidationException("Los datos del Plan Separe son obligatorios");
        }

        String idempotencyKey = requireValidIdempotencyKey(rawIdempotencyKey, "crear un Plan Separe");
        Long clienteId = requirePositiveId(request.clienteId(), "cliente");
        validateTariffMode(request.tarifa());
        BigDecimal totalEsperado = normalizeOptionalTotalEsperado(request.totalEsperado());
        String observacion = normalizeObservacion(request.observacion());
        TreeMap<Long, Integer> cantidadesPorVariante = consolidateAndSortItems(request.items());

        String requestHash = computeCrearPlanHashSha256(
                clienteId,
                cantidadesPorVariante,
                totalEsperado,
                observacion
        );

        Optional<PlanSepareResponse> existente = transactionExecutor.buscarPlanIdempotente(
                authenticatedUser,
                idempotencyKey,
                requestHash
        );
        if (existente.isPresent()) {
            return new PlanSepareRegistroResultado(existente.get(), true);
        }

        try {
            return transactionExecutor.ejecutarCreacionAtomica(
                    authenticatedUser,
                    clienteId,
                    cantidadesPorVariante,
                    totalEsperado,
                    observacion,
                    idempotencyKey,
                    requestHash
            );
        } catch (DataIntegrityViolationException ex) {
            if (isPlanIdempotencyUniqueViolation(ex)) {
                return transactionExecutor.buscarPlanIdempotente(authenticatedUser, idempotencyKey, requestHash)
                        .map(plan -> new PlanSepareRegistroResultado(plan, true))
                        .orElseThrow(() -> ex);
            }
            throw ex;
        }
    }

    /**
     * Orquestador no transaccional para registrar un abono de Plan Separe con idempotencia persistente.
     */
    public AbonoRegistroResultado registrarAbono(
            Long planId,
            RegistrarAbonoPlanSepareRequest request,
            String rawIdempotencyKey,
            AuthenticatedUser authenticatedUser
    ) {
        if (authenticatedUser == null || authenticatedUser.id() == null) {
            throw new UnauthorizedException("Autenticación requerida para registrar un abono");
        }
        if (request == null) {
            throw new BusinessValidationException("Los datos del abono son obligatorios");
        }

        Long validPlanId = requirePositiveId(planId, "Plan Separe");
        String idempotencyKey = requireValidIdempotencyKey(rawIdempotencyKey, "registrar un abono");
        BigDecimal monto = normalizePositiveMonto(request.monto(), "monto del abono");
        MedioPago medioPago = validatePaymentMethod(request.medioPago());
        BigDecimal montoRecibido = validateMontoRecibidoForPayment(medioPago, request.montoRecibido());
        String referenciaPago = validateReferenciaPagoForPayment(medioPago, request.referenciaPago());

        String requestHash = computeAbonoHashSha256(
                validPlanId,
                monto,
                medioPago,
                montoRecibido,
                referenciaPago
        );

        Optional<RegistrarAbonoPlanSepareResponse> existente = transactionExecutor.buscarAbonoIdempotente(
                authenticatedUser,
                idempotencyKey,
                requestHash
        );
        if (existente.isPresent()) {
            return new AbonoRegistroResultado(existente.get(), true);
        }

        try {
            return transactionExecutor.ejecutarAbonoAtomico(
                    authenticatedUser,
                    validPlanId,
                    monto,
                    medioPago,
                    montoRecibido,
                    referenciaPago,
                    idempotencyKey,
                    requestHash
            );
        } catch (DataIntegrityViolationException ex) {
            if (isAbonoIdempotencyUniqueViolation(ex)) {
                return transactionExecutor.buscarAbonoIdempotente(authenticatedUser, idempotencyKey, requestHash)
                        .map(res -> new AbonoRegistroResultado(res, true))
                        .orElseThrow(() -> ex);
            }
            throw ex;
        }
    }

    public PlanSepareResponse entregarPlanSepare(
            Long planId,
            AuthenticatedUser authenticatedUser
    ) {
        if (authenticatedUser == null || authenticatedUser.id() == null) {
            throw new UnauthorizedException("Autenticación requerida para entregar un Plan Separe");
        }
        Long validPlanId = requirePositiveId(planId, "Plan Separe");
        return transactionExecutor.ejecutarEntregaAtomica(validPlanId, authenticatedUser);
    }

    @Transactional(readOnly = true)
    public List<PlanSepareResponse> listarPlanes(
            String q,
            String rawEstado,
            Long clienteId,
            Integer limite,
            AuthenticatedUser authenticatedUser
    ) {
        resolveUsuarioReadOnly(authenticatedUser);
        int maxResultados = resolveLimite(limite);
        if (clienteId != null && clienteId <= 0) {
            throw new BusinessValidationException("El identificador del cliente debe ser positivo");
        }
        EstadoPlanSepare estado = parseOptionalEstado(rawEstado);

        String termino = (q != null && !q.isBlank()) ? q.trim() : null;
        List<PlanSepare> planes;
        if (termino != null) {
            String patron = "%" + escapeLike(termino.toLowerCase(Locale.ROOT)) + "%";
            planes = planSepareRepository.buscarPorPatron(patron).stream()
                    .filter(p -> estado == null || p.getEstado() == estado)
                    .filter(p -> clienteId == null || p.getCliente().getId().equals(clienteId))
                    .toList();
        } else if (clienteId != null && estado != null) {
            planes = planSepareRepository.findByClienteIdAndEstadoOrderByFechaCreacionDescIdDesc(clienteId, estado);
        } else if (clienteId != null) {
            planes = planSepareRepository.findByClienteIdOrderByFechaCreacionDescIdDesc(clienteId);
        } else if (estado != null) {
            planes = planSepareRepository.findByEstadoOrderByFechaCreacionDescIdDesc(estado);
        } else {
            planes = planSepareRepository.findAllByOrderByFechaCreacionDescIdDesc();
        }

        return mapPlanesWithDetallesYAbonos(planes.stream().limit(maxResultados).toList());
    }

    @Transactional(readOnly = true)
    public PlanSepareResponse obtenerPlanPorId(
            Long planId,
            AuthenticatedUser authenticatedUser
    ) {
        resolveUsuarioReadOnly(authenticatedUser);
        Long validPlanId = requirePositiveId(planId, "Plan Separe");

        PlanSepare plan = planSepareRepository.findWithRelacionesById(validPlanId)
                .orElseThrow(() -> new ResourceNotFoundException("Plan Separe no encontrado con id " + validPlanId));

        return mapPlanesWithDetallesYAbonos(List.of(plan)).get(0);
    }

    @Transactional(readOnly = true)
    public List<AbonoPlanSepareResponse> listarAbonosPlan(
            Long planId,
            AuthenticatedUser authenticatedUser
    ) {
        resolveUsuarioReadOnly(authenticatedUser);
        Long validPlanId = requirePositiveId(planId, "Plan Separe");

        if (!planSepareRepository.existsById(validPlanId)) {
            throw new ResourceNotFoundException("Plan Separe no encontrado con id " + validPlanId);
        }

        List<AbonoPlanSepare> abonos = abonoPlanSepareRepository.findByPlanSepareIdOrderByFechaAscIdAsc(validPlanId);
        if (abonos.isEmpty()) {
            return Collections.emptyList();
        }
        List<Long> abonoIds = abonos.stream().map(AbonoPlanSepare::getId).toList();
        Map<Long, Long> movPorAbono = movimientoCajaRepository.findByAbonoPlanSepareIdIn(abonoIds).stream()
                .filter(m -> m.getAbonoPlanSepareId() != null)
                .collect(Collectors.toMap(
                        MovimientoCaja::getAbonoPlanSepareId,
                        MovimientoCaja::getId,
                        (a, b) -> a
                ));

        return abonos.stream()
                .map(a -> AbonoPlanSepareResponse.fromEntity(a, movPorAbono.get(a.getId())))
                .toList();
    }

    public static String computeCrearPlanHashSha256(
            Long clienteId,
            TreeMap<Long, Integer> cantidadesPorVariante,
            BigDecimal totalEsperado,
            String observacion
    ) {
        StringBuilder canonical = new StringBuilder();
        canonical.append("plan-v1|clienteId=").append(clienteId);
        canonical.append("|items=");
        boolean first = true;
        for (Map.Entry<Long, Integer> entry : cantidadesPorVariante.entrySet()) {
            if (!first) {
                canonical.append(',');
            }
            canonical.append(entry.getKey()).append(':').append(entry.getValue());
            first = false;
        }
        canonical.append("|modoTarifa=AUTO");
        canonical.append("|totalEsperado=").append(
                totalEsperado != null
                        ? totalEsperado.setScale(2, RoundingMode.UNNECESSARY).toPlainString()
                        : "NONE"
        );
        canonical.append("|observacion=").append(
                observacion != null
                        ? observacion.length() + ":" + observacion
                        : "NONE"
        );
        return sha256Hex(canonical.toString());
    }

    public static String computeAbonoHashSha256(
            Long planId,
            BigDecimal monto,
            MedioPago medioPago,
            BigDecimal montoRecibido,
            String referenciaPago
    ) {
        StringBuilder canonical = new StringBuilder();
        canonical.append("abono-v1|planId=").append(planId);
        canonical.append("|monto=").append(monto.setScale(2, RoundingMode.UNNECESSARY).toPlainString());
        canonical.append("|medioPago=").append(medioPago.name());
        canonical.append("|montoRecibido=").append(
                montoRecibido != null
                        ? montoRecibido.setScale(2, RoundingMode.UNNECESSARY).toPlainString()
                        : "NONE"
        );
        canonical.append("|referenciaPago=").append(
                referenciaPago != null
                        ? referenciaPago.length() + ":" + referenciaPago
                        : "NONE"
        );
        return sha256Hex(canonical.toString());
    }

    private List<PlanSepareResponse> mapPlanesWithDetallesYAbonos(List<PlanSepare> planes) {
        if (planes.isEmpty()) {
            return Collections.emptyList();
        }
        List<Long> planIds = planes.stream().map(PlanSepare::getId).toList();
        Map<Long, List<DetallePlanSepare>> detallesPorPlan = detallePlanSepareRepository
                .findByPlanSepareIdInOrderByPlanSepareIdAscIdAsc(planIds)
                .stream()
                .collect(Collectors.groupingBy(d -> d.getPlanSepare().getId()));
        List<AbonoPlanSepare> todosAbonos = abonoPlanSepareRepository
                .findByPlanSepareIdInOrderByPlanSepareIdAscFechaAscIdAsc(planIds);
        Map<Long, List<AbonoPlanSepare>> abonosPorPlan = todosAbonos.stream()
                .collect(Collectors.groupingBy(a -> a.getPlanSepare().getId()));

        Map<Long, Long> movPorAbono;
        if (todosAbonos.isEmpty()) {
            movPorAbono = Collections.emptyMap();
        } else {
            List<Long> abonoIds = todosAbonos.stream().map(AbonoPlanSepare::getId).toList();
            movPorAbono = movimientoCajaRepository.findByAbonoPlanSepareIdIn(abonoIds).stream()
                    .filter(m -> m.getAbonoPlanSepareId() != null)
                    .collect(Collectors.toMap(
                            MovimientoCaja::getAbonoPlanSepareId,
                            MovimientoCaja::getId,
                            (a, b) -> a
                    ));
        }

        return planes.stream()
                .map(p -> PlanSepareResponse.fromEntities(
                        p,
                        detallesPorPlan.getOrDefault(p.getId(), Collections.emptyList()),
                        abonosPorPlan.getOrDefault(p.getId(), Collections.emptyList()),
                        movPorAbono
                ))
                .toList();
    }

    private Usuario resolveUsuarioReadOnly(AuthenticatedUser authenticatedUser) {
        if (authenticatedUser == null || authenticatedUser.id() == null) {
            throw new UnauthorizedException("Autenticación requerida para consultar Plan Separe");
        }
        return usuarioRepository.findById(authenticatedUser.id())
                .filter(Usuario::isActivo)
                .orElseThrow(() -> new UnauthorizedException("El usuario autenticado no existe o está inactivo"));
    }

    private String requireValidIdempotencyKey(String raw, String operacion) {
        if (raw == null || raw.isBlank()) {
            throw new BusinessValidationException(
                    "La cabecera Idempotency-Key es obligatoria para " + operacion
            );
        }
        String trimmed = raw.trim();
        if (!IDEMPOTENCY_KEY_PATTERN.matcher(trimmed).matches()) {
            throw new BusinessValidationException(
                    "La cabecera Idempotency-Key debe tener entre 8 y 64 caracteres alfanuméricos, guiones o puntos"
            );
        }
        return trimmed;
    }

    private Long requirePositiveId(Long id, String entidad) {
        if (id == null || id <= 0) {
            throw new BusinessValidationException("El identificador de " + entidad + " debe ser positivo");
        }
        return id;
    }

    private void validateTariffMode(String rawTarifa) {
        if (rawTarifa == null || rawTarifa.isBlank()) {
            return;
        }
        String normalized = rawTarifa.trim().toUpperCase(Locale.ROOT);
        if ("AUTO".equals(normalized) || TarifaAplicada.MINORISTA.name().equals(normalized)) {
            return;
        }
        if (TarifaAplicada.MAYORISTA.name().equals(normalized)) {
            throw new BusinessValidationException(
                    "La tarifa mayorista se aplica automáticamente según la cantidad mínima configurada por producto y no puede forzarse manualmente"
            );
        }
        throw new BusinessValidationException(
                "Modo de tarifa no válido. El servidor calcula automáticamente la tarifa minorista o mayorista por producto"
        );
    }

    private BigDecimal normalizeOptionalTotalEsperado(BigDecimal raw) {
        if (raw == null) {
            return null;
        }
        return normalizePositiveMonto(raw, "total esperado");
    }

    private BigDecimal normalizePositiveMonto(BigDecimal raw, String campo) {
        if (raw == null) {
            throw new BusinessValidationException("El " + campo + " es obligatorio");
        }
        if (raw.compareTo(BigDecimal.ZERO) <= 0) {
            throw new BusinessValidationException("El " + campo + " debe ser mayor a 0");
        }
        if (raw.scale() > 2) {
            throw new BusinessValidationException("El " + campo + " debe tener como máximo 2 decimales");
        }
        if (raw.compareTo(MONTO_MAXIMO) > 0) {
            throw new BusinessValidationException("El " + campo + " excede el límite máximo permitido");
        }
        return raw.setScale(2, RoundingMode.UNNECESSARY);
    }

    private MedioPago validatePaymentMethod(String rawMedioPago) {
        if (rawMedioPago == null || rawMedioPago.isBlank()) {
            throw new BusinessValidationException(
                    "El medio de pago es obligatorio (EFECTIVO, TRANSFERENCIA o TARJETA)"
            );
        }
        String normalized = rawMedioPago.trim().toUpperCase(Locale.ROOT);
        try {
            return MedioPago.valueOf(normalized);
        } catch (IllegalArgumentException ex) {
            throw new BusinessValidationException(
                    "Medio de pago no admitido. Los medios válidos son: EFECTIVO, TRANSFERENCIA y TARJETA"
            );
        }
    }

    private BigDecimal validateMontoRecibidoForPayment(MedioPago medioPago, BigDecimal raw) {
        if (medioPago != MedioPago.EFECTIVO) {
            if (raw != null) {
                throw new BusinessValidationException(
                        "Los abonos por " + medioPago.name() + " no reciben monto en efectivo ni calculan vuelto"
                );
            }
            return null;
        }
        return normalizePositiveMonto(raw, "monto recibido en efectivo");
    }

    private String validateReferenciaPagoForPayment(MedioPago medioPago, String raw) {
        if (medioPago == MedioPago.EFECTIVO) {
            if (raw != null && !raw.isBlank()) {
                throw new BusinessValidationException(
                        "Los abonos en EFECTIVO no admiten referencia de pago"
                );
            }
            return null;
        }
        if (raw == null || raw.isBlank()) {
            throw new BusinessValidationException(
                    "La referencia de pago es obligatoria para abonos por " + medioPago.name() + " (de 3 a 80 caracteres)"
            );
        }
        String trimmed = raw.trim();
        if (trimmed.length() < 3 || trimmed.length() > 80) {
            throw new BusinessValidationException(
                    "La referencia de pago debe tener entre 3 y 80 caracteres"
            );
        }
        return trimmed;
    }

    private String normalizeObservacion(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String trimmed = raw.trim();
        if (trimmed.length() > 500) {
            throw new BusinessValidationException("La observación no puede superar 500 caracteres");
        }
        return trimmed;
    }

    private TreeMap<Long, Integer> consolidateAndSortItems(List<ItemVentaRequest> items) {
        if (items == null || items.isEmpty()) {
            throw new BusinessValidationException("Debe incluir al menos un artículo para apartar");
        }
        TreeMap<Long, Integer> consolidated = new TreeMap<>();
        for (ItemVentaRequest item : items) {
            if (item == null || item.varianteId() == null || item.varianteId() <= 0) {
                throw new BusinessValidationException("Cada artículo debe indicar una variante válida");
            }
            if (item.cantidad() == null || item.cantidad() <= 0) {
                throw new BusinessValidationException("La cantidad de cada artículo debe ser un entero positivo");
            }
            try {
                consolidated.merge(item.varianteId(), item.cantidad(), Math::addExact);
            } catch (ArithmeticException ex) {
                throw new BusinessValidationException("La cantidad total de una variante excede el límite permitido");
            }
        }
        return consolidated;
    }

    private EstadoPlanSepare parseOptionalEstado(String rawEstado) {
        if (rawEstado == null || rawEstado.isBlank()) {
            return null;
        }
        try {
            return EstadoPlanSepare.valueOf(rawEstado.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException ex) {
            throw new BusinessValidationException(
                    "Estado de Plan Separe no válido. Valores admitidos: ACTIVO, PAGADO, ENTREGADO"
            );
        }
    }

    private String escapeLike(String value) {
        return value
                .replace("\\", "\\\\")
                .replace("%", "\\%")
                .replace("_", "\\_");
    }

    private int resolveLimite(Integer limite) {
        if (limite == null) {
            return LIMITE_DEFECTO;
        }
        if (limite < 1 || limite > LIMITE_MAXIMO) {
            throw new BusinessValidationException(
                    "El límite de resultados debe estar entre 1 y " + LIMITE_MAXIMO
            );
        }
        return limite;
    }

    private boolean isPlanIdempotencyUniqueViolation(Throwable ex) {
        return containsConstraintName(ex, "uq_planes_separe_usuario_idempotency_key");
    }

    private boolean isAbonoIdempotencyUniqueViolation(Throwable ex) {
        return containsConstraintName(ex, "uq_abonos_usuario_idempotency_key");
    }

    private boolean containsConstraintName(Throwable ex, String constraintName) {
        Throwable cursor = ex;
        while (cursor != null) {
            String message = cursor.getMessage();
            if (message != null && message.toLowerCase(Locale.ROOT).contains(constraintName)) {
                return true;
            }
            cursor = cursor.getCause();
        }
        return false;
    }

    private static String sha256Hex(String value) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hashBytes = digest.digest(value.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hashBytes);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("Algoritmo SHA-256 no disponible en la JVM", ex);
        }
    }
}
