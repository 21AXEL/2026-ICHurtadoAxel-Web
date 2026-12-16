package com.comercialpos.service;

import com.comercialpos.domain.entity.DetalleVenta;
import com.comercialpos.domain.entity.EstadoSesionCaja;
import com.comercialpos.domain.entity.MedioPago;
import com.comercialpos.domain.entity.MovimientoCaja;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.SesionCaja;
import com.comercialpos.domain.entity.TarifaAplicada;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.domain.entity.Venta;
import com.comercialpos.dto.venta.CrearVentaRequest;
import com.comercialpos.dto.venta.ItemVentaRequest;
import com.comercialpos.dto.venta.VentaRegistroResultado;
import com.comercialpos.dto.venta.VentaResponse;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.exception.ResourceNotFoundException;
import com.comercialpos.exception.UnauthorizedException;
import com.comercialpos.repository.DetalleVentaRepository;
import com.comercialpos.repository.MovimientoCajaRepository;
import com.comercialpos.repository.SesionCajaRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.repository.VentaRepository;
import com.comercialpos.security.AuthenticatedUser;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.security.access.AccessDeniedException;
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
public class VentaService {

    public static final BigDecimal MONTO_MAXIMO = VentaTransactionExecutor.MONTO_MAXIMO;
    public static final int LIMITE_DEFECTO = 50;
    public static final int LIMITE_MAXIMO = 200;
    private static final Pattern IDEMPOTENCY_KEY_PATTERN = Pattern.compile("^[a-zA-Z0-9._-]{8,64}$");

    private final VentaTransactionExecutor transactionExecutor;
    private final VentaRepository ventaRepository;
    private final DetalleVentaRepository detalleVentaRepository;
    private final MovimientoCajaRepository movimientoCajaRepository;
    private final SesionCajaRepository sesionCajaRepository;
    private final UsuarioRepository usuarioRepository;

    public VentaService(
            VentaTransactionExecutor transactionExecutor,
            VentaRepository ventaRepository,
            DetalleVentaRepository detalleVentaRepository,
            MovimientoCajaRepository movimientoCajaRepository,
            SesionCajaRepository sesionCajaRepository,
            UsuarioRepository usuarioRepository
    ) {
        this.transactionExecutor = transactionExecutor;
        this.ventaRepository = ventaRepository;
        this.detalleVentaRepository = detalleVentaRepository;
        this.movimientoCajaRepository = movimientoCajaRepository;
        this.sesionCajaRepository = sesionCajaRepository;
        this.usuarioRepository = usuarioRepository;
    }

    /**
     * Orquestador no transaccional: valida entrada, calcula SHA-256 canonico, realiza lectura previa
     * de idempotencia sin exigir caja abierta y delega la persistencia atomica a VentaTransactionExecutor.
     * Si ocurre una colision del indice unico uq_ventas_usuario_idempotency_key, la captura fuera de la
     * transaccion fallida y recupera la venta confirmada en una transaccion readOnly limpia.
     */
    public VentaRegistroResultado registrarVenta(
            CrearVentaRequest request,
            String rawIdempotencyKey,
            AuthenticatedUser authenticatedUser
    ) {
        if (authenticatedUser == null || authenticatedUser.id() == null) {
            throw new UnauthorizedException("Autenticación requerida para registrar una venta");
        }
        if (request == null) {
            throw new BusinessValidationException("Los datos de la venta son obligatorios");
        }

        // 1. Cabecera Idempotency-Key obligatoria para POST /api/ventas
        String idempotencyKey = requireValidIdempotencyKey(rawIdempotencyKey);

        // 2. Validaciones deterministas de medio de pago, tarifa, monto recibido, cliente opcional y lineas
        MedioPago medioPago = validateFasePayment(request.medioPago());
        TarifaAplicada tarifa = validateFaseTariff(request.tarifa());
        BigDecimal montoRecibido = normalizeMontoRecibido(request.montoRecibido());
        Long clienteId = validateOptionalClienteId(request.clienteId());
        TreeMap<Long, Integer> cantidadesPorVariante = consolidateAndSortItems(request.items());
        String requestHash = computeRequestHashSha256(
                cantidadesPorVariante,
                medioPago,
                tarifa,
                montoRecibido,
                clienteId
        );

        // 3. Lectura previa por (usuario_id, idempotency_key): no exige que la caja siga abierta
        Optional<VentaResponse> existente = transactionExecutor.buscarVentaIdempotente(
                authenticatedUser,
                idempotencyKey,
                requestHash
        );
        if (existente.isPresent()) {
            return new VentaRegistroResultado(existente.get(), true);
        }

        // 4. Ejecucion atomica en componente @Transactional separado (sin self-invocation)
        try {
            return transactionExecutor.ejecutarRegistroAtomico(
                    authenticatedUser,
                    cantidadesPorVariante,
                    montoRecibido,
                    medioPago,
                    tarifa,
                    clienteId,
                    idempotencyKey,
                    requestHash
            );
        } catch (DataIntegrityViolationException ex) {
            if (isIdempotencyUniqueViolation(ex)) {
                return transactionExecutor.buscarVentaIdempotente(
                                authenticatedUser,
                                idempotencyKey,
                                requestHash
                        )
                        .map(venta -> new VentaRegistroResultado(venta, true))
                        .orElseThrow(() -> ex);
            }
            throw ex;
        }
    }

    @Transactional(readOnly = true)
    public List<VentaResponse> listarMisVentas(
            AuthenticatedUser authenticatedUser,
            Long sesionCajaId,
            Integer limite
    ) {
        Usuario responsable = resolveUsuarioReadOnly(authenticatedUser);
        int maxResultados = resolveLimite(limite);

        List<Venta> ventas;
        if (sesionCajaId != null) {
            SesionCaja sesion = sesionCajaRepository.findWithUsuarioById(sesionCajaId)
                    .orElseThrow(() -> new ResourceNotFoundException("Sesión de caja no encontrada con id " + sesionCajaId));
            if (!sesion.getUsuario().getId().equals(responsable.getId())) {
                throw new AccessDeniedException("No tiene permisos para consultar ventas de otra caja");
            }
            ventas = ventaRepository.findByUsuarioIdAndSesionCajaIdOrderByFechaDescIdDesc(
                    responsable.getId(),
                    sesionCajaId
            );
        } else {
            ventas = ventaRepository.findByUsuarioIdOrderByFechaDescIdDesc(responsable.getId());
        }

        return mapVentasWithDetalles(ventas.stream().limit(maxResultados).toList());
    }

    @Transactional(readOnly = true)
    public List<VentaResponse> listarVentasMiCajaActual(
            AuthenticatedUser authenticatedUser,
            Integer limite
    ) {
        Usuario responsable = resolveUsuarioReadOnly(authenticatedUser);
        int maxResultados = resolveLimite(limite);

        Optional<SesionCaja> sesionAbierta = sesionCajaRepository
                .findFirstByUsuarioIdAndEstadoOrderByFechaAperturaDescIdDesc(
                        responsable.getId(),
                        EstadoSesionCaja.ABIERTA
                );
        if (sesionAbierta.isEmpty()) {
            return Collections.emptyList();
        }

        List<Venta> ventas = ventaRepository.findBySesionCajaIdOrderByFechaDescIdDesc(
                sesionAbierta.get().getId()
        );
        return mapVentasWithDetalles(ventas.stream().limit(maxResultados).toList());
    }

    @Transactional(readOnly = true)
    public List<VentaResponse> listarVentasPorSesion(
            Long sesionCajaId,
            AuthenticatedUser authenticatedUser,
            Integer limite
    ) {
        Usuario solicitante = resolveUsuarioReadOnly(authenticatedUser);
        int maxResultados = resolveLimite(limite);

        SesionCaja sesion = sesionCajaRepository.findWithUsuarioById(sesionCajaId)
                .orElseThrow(() -> new ResourceNotFoundException("Sesión de caja no encontrada con id " + sesionCajaId));

        if (solicitante.getRol() != RolUsuario.ADMINISTRADOR
                && !sesion.getUsuario().getId().equals(solicitante.getId())) {
            throw new AccessDeniedException("No tiene permisos para consultar ventas de la caja de otro cajero");
        }

        List<Venta> ventas = ventaRepository.findBySesionCajaIdOrderByFechaDescIdDesc(sesionCajaId);
        return mapVentasWithDetalles(ventas.stream().limit(maxResultados).toList());
    }

    @Transactional(readOnly = true)
    public List<VentaResponse> listarVentasSupervision(
            Long sesionCajaId,
            Long usuarioId,
            Integer limite
    ) {
        int maxResultados = resolveLimite(limite);

        List<Venta> base;
        if (usuarioId != null && sesionCajaId != null) {
            base = ventaRepository.findByUsuarioIdAndSesionCajaIdOrderByFechaDescIdDesc(usuarioId, sesionCajaId);
        } else if (sesionCajaId != null) {
            base = ventaRepository.findBySesionCajaIdOrderByFechaDescIdDesc(sesionCajaId);
        } else if (usuarioId != null) {
            base = ventaRepository.findByUsuarioIdOrderByFechaDescIdDesc(usuarioId);
        } else {
            base = ventaRepository.findAllByOrderByFechaDescIdDesc();
        }

        return mapVentasWithDetalles(base.stream().limit(maxResultados).toList());
    }

    @Transactional(readOnly = true)
    public VentaResponse obtenerVentaPorId(Long ventaId, AuthenticatedUser authenticatedUser) {
        Usuario solicitante = resolveUsuarioReadOnly(authenticatedUser);

        Venta venta = ventaRepository.findWithRelacionesById(ventaId)
                .orElseThrow(() -> new ResourceNotFoundException("Venta no encontrada con id " + ventaId));

        if (solicitante.getRol() != RolUsuario.ADMINISTRADOR
                && !venta.getUsuario().getId().equals(solicitante.getId())) {
            throw new AccessDeniedException("No tiene permisos para consultar una venta de otro cajero");
        }

        List<DetalleVenta> detalles = detalleVentaRepository.findByVentaIdOrderByIdAsc(venta.getId());
        Long movimientoId = movimientoCajaRepository.findByVentaId(venta.getId())
                .map(MovimientoCaja::getId)
                .orElse(null);

        return VentaResponse.fromEntities(venta, detalles, movimientoId);
    }

    public static String computeRequestHashSha256(
            TreeMap<Long, Integer> cantidadesPorVariante,
            MedioPago medioPago,
            TarifaAplicada tarifa,
            BigDecimal montoRecibido
    ) {
        return computeRequestHashSha256(cantidadesPorVariante, medioPago, tarifa, montoRecibido, null);
    }

    public static String computeRequestHashSha256(
            TreeMap<Long, Integer> cantidadesPorVariante,
            MedioPago medioPago,
            TarifaAplicada tarifa,
            BigDecimal montoRecibido,
            Long clienteId
    ) {
        StringBuilder canonical = new StringBuilder();
        canonical.append("v2|items=");
        boolean first = true;
        for (Map.Entry<Long, Integer> entry : cantidadesPorVariante.entrySet()) {
            if (!first) {
                canonical.append(',');
            }
            canonical.append(entry.getKey()).append(':').append(entry.getValue());
            first = false;
        }
        canonical.append("|medioPago=").append(medioPago.name());
        canonical.append("|tarifa=").append(tarifa.name());
        canonical.append("|montoRecibido=").append(montoRecibido.setScale(2, RoundingMode.UNNECESSARY).toPlainString());
        canonical.append("|clienteId=").append(clienteId != null ? clienteId : "CONSUMIDOR_FINAL");

        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hashBytes = digest.digest(canonical.toString().getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hashBytes);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException("Algoritmo SHA-256 no disponible en la JVM", ex);
        }
    }

    private List<VentaResponse> mapVentasWithDetalles(List<Venta> ventas) {
        if (ventas.isEmpty()) {
            return Collections.emptyList();
        }
        List<Long> ventaIds = ventas.stream().map(Venta::getId).toList();
        Map<Long, List<DetalleVenta>> detallesPorVenta = detalleVentaRepository
                .findByVentaIdInOrderByVentaIdAscIdAsc(ventaIds)
                .stream()
                .collect(Collectors.groupingBy(d -> d.getVenta().getId()));
        Map<Long, Long> movimientoPorVenta = movimientoCajaRepository
                .findByVentaIdIn(ventaIds)
                .stream()
                .filter(m -> m.getVenta() != null)
                .collect(Collectors.toMap(m -> m.getVenta().getId(), MovimientoCaja::getId, (a, b) -> a));

        return ventas.stream()
                .map(v -> VentaResponse.fromEntities(
                        v,
                        detallesPorVenta.getOrDefault(v.getId(), Collections.emptyList()),
                        movimientoPorVenta.get(v.getId())
                ))
                .toList();
    }

    private Usuario resolveUsuarioReadOnly(AuthenticatedUser authenticatedUser) {
        if (authenticatedUser == null || authenticatedUser.id() == null) {
            throw new UnauthorizedException("Autenticación requerida para consultar ventas");
        }
        return usuarioRepository.findById(authenticatedUser.id())
                .filter(Usuario::isActivo)
                .orElseThrow(() -> new UnauthorizedException("El usuario autenticado no existe o está inactivo"));
    }

    private String requireValidIdempotencyKey(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new BusinessValidationException(
                    "La cabecera Idempotency-Key es obligatoria para registrar una venta"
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

    private MedioPago validateFasePayment(String rawMedioPago) {
        if (rawMedioPago == null || rawMedioPago.isBlank()) {
            return MedioPago.EFECTIVO;
        }
        String normalized = rawMedioPago.trim().toUpperCase(Locale.ROOT);
        if (!MedioPago.EFECTIVO.name().equals(normalized)) {
            throw new BusinessValidationException(
                    "En esta fase únicamente se permite el pago en EFECTIVO"
            );
        }
        return MedioPago.EFECTIVO;
    }

    private TarifaAplicada validateFaseTariff(String rawTarifa) {
        if (rawTarifa == null || rawTarifa.isBlank()) {
            return TarifaAplicada.MINORISTA;
        }
        String normalized = rawTarifa.trim().toUpperCase(Locale.ROOT);
        if (!TarifaAplicada.MINORISTA.name().equals(normalized)) {
            throw new BusinessValidationException(
                    "En esta fase únicamente se aplica precio MINORISTA; la regla mayorista aún está pendiente"
            );
        }
        return TarifaAplicada.MINORISTA;
    }

    private Long validateOptionalClienteId(Long clienteId) {
        if (clienteId != null && clienteId <= 0) {
            throw new BusinessValidationException("El identificador del cliente debe ser un número positivo");
        }
        return clienteId;
    }

    private BigDecimal normalizeMontoRecibido(BigDecimal raw) {
        if (raw == null) {
            throw new BusinessValidationException("El monto recibido en efectivo es obligatorio");
        }
        if (raw.compareTo(BigDecimal.ZERO) <= 0) {
            throw new BusinessValidationException("El monto recibido en efectivo debe ser mayor a 0");
        }
        if (raw.scale() > 2) {
            throw new BusinessValidationException("El monto recibido debe tener como máximo 2 decimales");
        }
        if (raw.compareTo(MONTO_MAXIMO) > 0) {
            throw new BusinessValidationException("El monto recibido excede el límite máximo permitido");
        }
        return raw.setScale(2, RoundingMode.UNNECESSARY);
    }

    private TreeMap<Long, Integer> consolidateAndSortItems(List<ItemVentaRequest> items) {
        if (items == null || items.isEmpty()) {
            throw new BusinessValidationException("Debe incluir al menos una variante en la venta");
        }
        if (items.size() > 100) {
            throw new BusinessValidationException("Una venta no puede exceder 100 líneas");
        }
        TreeMap<Long, Integer> consolidated = new TreeMap<>();
        for (ItemVentaRequest item : items) {
            if (item == null || item.varianteId() == null || item.varianteId() <= 0) {
                throw new BusinessValidationException("Cada línea debe indicar un identificador de variante válido");
            }
            if (item.cantidad() == null || item.cantidad() <= 0) {
                throw new BusinessValidationException("La cantidad de cada producto debe ser un número entero mayor a 0");
            }
            try {
                consolidated.merge(item.varianteId(), item.cantidad(), Math::addExact);
            } catch (ArithmeticException ex) {
                throw new BusinessValidationException("La cantidad solicitada excede el límite permitido");
            }
        }
        return consolidated;
    }

    private boolean isIdempotencyUniqueViolation(Throwable ex) {
        Throwable cursor = ex;
        while (cursor != null) {
            String message = cursor.getMessage();
            if (message != null && message.toLowerCase(Locale.ROOT).contains("uq_ventas_usuario_idempotency_key")) {
                return true;
            }
            cursor = cursor.getCause();
        }
        return false;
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
}
