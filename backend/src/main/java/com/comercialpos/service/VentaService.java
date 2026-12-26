package com.comercialpos.service;

import com.comercialpos.domain.entity.DetalleVenta;
import com.comercialpos.domain.entity.EstadoSesionCaja;
import com.comercialpos.domain.entity.MedioPago;
import com.comercialpos.domain.entity.MovimientoCaja;
import com.comercialpos.domain.entity.Producto;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.SesionCaja;
import com.comercialpos.domain.entity.TarifaAplicada;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.domain.entity.VarianteProducto;
import com.comercialpos.domain.entity.Venta;
import com.comercialpos.dto.venta.CotizacionVentaResponse;
import com.comercialpos.dto.venta.CotizarVentaRequest;
import com.comercialpos.dto.venta.CrearVentaRequest;
import com.comercialpos.dto.venta.ItemVentaRequest;
import com.comercialpos.dto.venta.LineaCotizacionVentaResponse;
import com.comercialpos.dto.venta.VentaRegistroResultado;
import com.comercialpos.dto.venta.VentaResponse;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.exception.ResourceNotFoundException;
import com.comercialpos.exception.UnauthorizedException;
import com.comercialpos.repository.DetalleVentaRepository;
import com.comercialpos.repository.MovimientoCajaRepository;
import com.comercialpos.repository.SesionCajaRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.repository.VarianteProductoRepository;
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
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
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
    private final VarianteProductoRepository varianteRepository;
    private final UsuarioRepository usuarioRepository;

    public VentaService(
            VentaTransactionExecutor transactionExecutor,
            VentaRepository ventaRepository,
            DetalleVentaRepository detalleVentaRepository,
            MovimientoCajaRepository movimientoCajaRepository,
            SesionCajaRepository sesionCajaRepository,
            VarianteProductoRepository varianteRepository,
            UsuarioRepository usuarioRepository
    ) {
        this.transactionExecutor = transactionExecutor;
        this.ventaRepository = ventaRepository;
        this.detalleVentaRepository = detalleVentaRepository;
        this.movimientoCajaRepository = movimientoCajaRepository;
        this.sesionCajaRepository = sesionCajaRepository;
        this.varianteRepository = varianteRepository;
        this.usuarioRepository = usuarioRepository;
    }

    /**
     * Cotizacion protegida de solo lectura: evalua en Spring Boot las reglas mayoristas por producto
     * agrupando variantes, sin bloquear filas, sin asignar comprobante ni descontar inventario.
     */
    @Transactional(readOnly = true)
    public CotizacionVentaResponse cotizarVenta(
            CotizarVentaRequest request,
            AuthenticatedUser authenticatedUser
    ) {
        resolveUsuarioReadOnly(authenticatedUser);
        if (request == null) {
            throw new BusinessValidationException("Los datos para cotizar la venta son obligatorios");
        }

        TreeMap<Long, Integer> cantidadesPorVariante = consolidateAndSortItems(request.items());
        List<VarianteSolicitada> solicitadas = new ArrayList<>(cantidadesPorVariante.size());
        Map<Long, Integer> cantidadPorProducto = new HashMap<>();

        for (Map.Entry<Long, Integer> entry : cantidadesPorVariante.entrySet()) {
            Long varianteId = entry.getKey();
            int cantidad = entry.getValue();

            VarianteProducto variante = varianteRepository.findWithProductoById(varianteId)
                    .orElseThrow(() -> new ResourceNotFoundException(
                            "Variante no encontrada con id " + varianteId
                    ));
            validateVarianteVendible(variante, cantidad);
            solicitadas.add(new VarianteSolicitada(variante, cantidad));
            cantidadPorProducto.merge(variante.getProducto().getId(), cantidad, Math::addExact);
        }

        BigDecimal total = BigDecimal.ZERO.setScale(2, RoundingMode.UNNECESSARY);
        BigDecimal totalMinorista = BigDecimal.ZERO.setScale(2, RoundingMode.UNNECESSARY);
        boolean contieneMayorista = false;
        List<LineaCotizacionVentaResponse> lineas = new ArrayList<>(solicitadas.size());

        for (VarianteSolicitada item : solicitadas) {
            VarianteProducto variante = item.variante();
            Producto producto = variante.getProducto();
            int cantidad = item.cantidad();
            Integer minimoMayorista = producto.getCantidadMinimaMayorista();
            int cantidadTotalProducto = cantidadPorProducto.get(producto.getId());

            TarifaAplicada tarifaLinea = resolverTarifaProducto(minimoMayorista, cantidadTotalProducto);
            if (tarifaLinea == TarifaAplicada.MAYORISTA) {
                contieneMayorista = true;
            }

            BigDecimal precioMinorista = variante.getPrecioMinorista().setScale(2, RoundingMode.UNNECESSARY);
            BigDecimal precioMayorista = variante.getPrecioMayorista().setScale(2, RoundingMode.UNNECESSARY);
            BigDecimal precioUnitario = (tarifaLinea == TarifaAplicada.MAYORISTA)
                    ? precioMayorista
                    : precioMinorista;

            BigDecimal subtotal = precioUnitario
                    .multiply(BigDecimal.valueOf(cantidad))
                    .setScale(2, RoundingMode.HALF_UP);
            BigDecimal subtotalMinorista = precioMinorista
                    .multiply(BigDecimal.valueOf(cantidad))
                    .setScale(2, RoundingMode.HALF_UP);
            BigDecimal ahorroLinea = subtotalMinorista
                    .subtract(subtotal)
                    .max(BigDecimal.ZERO)
                    .setScale(2, RoundingMode.UNNECESSARY);

            total = total.add(subtotal).setScale(2, RoundingMode.HALF_UP);
            totalMinorista = totalMinorista.add(subtotalMinorista).setScale(2, RoundingMode.HALF_UP);

            lineas.add(new LineaCotizacionVentaResponse(
                    variante.getId(),
                    producto.getId(),
                    variante.getSku(),
                    producto.getNombre(),
                    producto.getCategoria().getNombre(),
                    variante.getAtributo(),
                    cantidad,
                    minimoMayorista,
                    cantidadTotalProducto,
                    tarifaLinea,
                    precioMinorista,
                    precioMayorista,
                    precioUnitario,
                    subtotal,
                    ahorroLinea
            ));
        }

        if (total.compareTo(BigDecimal.ZERO) <= 0 || total.compareTo(MONTO_MAXIMO) > 0) {
            throw new BusinessValidationException("El total cotizado está fuera del rango permitido");
        }

        BigDecimal ahorroTotal = totalMinorista
                .subtract(total)
                .max(BigDecimal.ZERO)
                .setScale(2, RoundingMode.UNNECESSARY);

        return new CotizacionVentaResponse(
                total,
                totalMinorista,
                ahorroTotal,
                contieneMayorista,
                lineas
        );
    }

    /**
     * Regla unica determinista de tarifa automatica por producto (compartida entre cotizacion y registro).
     */
    public static TarifaAplicada resolverTarifaProducto(
            Integer cantidadMinimaMayorista,
            int cantidadTotalProducto
    ) {
        if (cantidadMinimaMayorista != null && cantidadTotalProducto >= cantidadMinimaMayorista) {
            return TarifaAplicada.MAYORISTA;
        }
        return TarifaAplicada.MINORISTA;
    }

    /**
     * Orquestador no transaccional: valida entrada, calcula SHA-256 canonico v4 (+ compatibilidad v1/v2/v3),
     * realiza lectura previa de idempotencia sin exigir caja abierta y delega la persistencia atomica a
     * VentaTransactionExecutor.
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

        // 2. Validaciones deterministas de medio de pago, modo de tarifa, monto/referencia, cliente, totalEsperado y lineas
        MedioPago medioPago = validatePaymentMethod(request.medioPago());
        validateTariffMode(request.tarifa());
        BigDecimal montoRecibido = validateMontoRecibidoForPayment(medioPago, request.montoRecibido());
        String referenciaPago = validateReferenciaPagoForPayment(medioPago, request.referenciaPago());
        Long clienteId = validateOptionalClienteId(request.clienteId());
        BigDecimal totalEsperado = normalizeOptionalTotalEsperado(request.totalEsperado());
        TreeMap<Long, Integer> cantidadesPorVariante = consolidateAndSortItems(request.items());

        // Hash canonico v4 para persistencia + hashes historicos v3/v2/v1 aceptados para recuperacion retrocompatible
        String primaryRequestHash = computeRequestHashSha256(
                cantidadesPorVariante,
                medioPago,
                montoRecibido,
                referenciaPago,
                clienteId,
                totalEsperado
        );
        Set<String> acceptedRequestHashes = computeAcceptedRequestHashes(
                cantidadesPorVariante,
                medioPago,
                montoRecibido,
                referenciaPago,
                clienteId,
                totalEsperado
        );

        // 3. Lectura previa por (usuario_id, idempotency_key): no exige que la caja siga abierta
        Optional<VentaResponse> existente = transactionExecutor.buscarVentaIdempotente(
                authenticatedUser,
                idempotencyKey,
                acceptedRequestHashes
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
                    referenciaPago,
                    medioPago,
                    clienteId,
                    totalEsperado,
                    idempotencyKey,
                    primaryRequestHash,
                    acceptedRequestHashes
            );
        } catch (DataIntegrityViolationException ex) {
            if (isIdempotencyUniqueViolation(ex)) {
                return transactionExecutor.buscarVentaIdempotente(
                                authenticatedUser,
                                idempotencyKey,
                                acceptedRequestHashes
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
        return computeRequestHashSha256(cantidadesPorVariante, medioPago, montoRecibido, null, null, null);
    }

    public static String computeRequestHashSha256(
            TreeMap<Long, Integer> cantidadesPorVariante,
            MedioPago medioPago,
            TarifaAplicada tarifa,
            BigDecimal montoRecibido,
            Long clienteId
    ) {
        return computeRequestHashSha256(cantidadesPorVariante, medioPago, montoRecibido, null, clienteId, null);
    }

    public static String computeRequestHashSha256(
            TreeMap<Long, Integer> cantidadesPorVariante,
            MedioPago medioPago,
            TarifaAplicada tarifa,
            BigDecimal montoRecibido,
            String referenciaPago,
            Long clienteId
    ) {
        return computeRequestHashSha256(
                cantidadesPorVariante, medioPago, montoRecibido, referenciaPago, clienteId, null
        );
    }

    /**
     * Formato canonico v4 para todas las ventas nuevas con tarifa automatica por producto:
     * incluye items ordenados/consolidados, medioPago, modoTarifa=AUTO, montoRecibido (o NONE),
     * referenciaPago con longitud prefijada (o NONE), clienteId (o CONSUMIDOR_FINAL) y totalEsperado (o NONE).
     */
    public static String computeRequestHashSha256(
            TreeMap<Long, Integer> cantidadesPorVariante,
            MedioPago medioPago,
            BigDecimal montoRecibido,
            String referenciaPago,
            Long clienteId,
            BigDecimal totalEsperado
    ) {
        StringBuilder canonical = new StringBuilder();
        canonical.append("v4|items=");
        appendItems(canonical, cantidadesPorVariante);
        canonical.append("|medioPago=").append(medioPago.name());
        canonical.append("|modoTarifa=AUTO");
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
        canonical.append("|clienteId=").append(clienteId != null ? clienteId : "CONSUMIDOR_FINAL");
        canonical.append("|totalEsperado=").append(
                totalEsperado != null
                        ? totalEsperado.setScale(2, RoundingMode.UNNECESSARY).toPlainString()
                        : "NONE"
        );
        return sha256Hex(canonical.toString());
    }

    /**
     * Formato historico v3 (Fase 9C.5A): EFECTIVO, TRANSFERENCIA y TARJETA con tarifa fija MINORISTA y sin totalEsperado.
     */
    public static String computeLegacyRequestHashSha256V3(
            TreeMap<Long, Integer> cantidadesPorVariante,
            MedioPago medioPago,
            TarifaAplicada tarifa,
            BigDecimal montoRecibido,
            String referenciaPago,
            Long clienteId
    ) {
        StringBuilder canonical = new StringBuilder();
        canonical.append("v3|items=");
        appendItems(canonical, cantidadesPorVariante);
        canonical.append("|medioPago=").append(medioPago.name());
        canonical.append("|tarifa=").append(tarifa.name());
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
        canonical.append("|clienteId=").append(clienteId != null ? clienteId : "CONSUMIDOR_FINAL");
        return sha256Hex(canonical.toString());
    }

    /**
     * Formato historico v2 (Fase 9C.2E.1): ventas en EFECTIVO con soporte de clienteId opcional, sin referenciaPago.
     */
    public static String computeLegacyRequestHashSha256V2(
            TreeMap<Long, Integer> cantidadesPorVariante,
            MedioPago medioPago,
            TarifaAplicada tarifa,
            BigDecimal montoRecibido,
            Long clienteId
    ) {
        StringBuilder canonical = new StringBuilder();
        canonical.append("v2|items=");
        appendItems(canonical, cantidadesPorVariante);
        canonical.append("|medioPago=").append(medioPago.name());
        canonical.append("|tarifa=").append(tarifa.name());
        canonical.append("|montoRecibido=").append(montoRecibido.setScale(2, RoundingMode.UNNECESSARY).toPlainString());
        canonical.append("|clienteId=").append(clienteId != null ? clienteId : "CONSUMIDOR_FINAL");
        return sha256Hex(canonical.toString());
    }

    /**
     * Formato historico v1 (Fase 9C.2C.2): ventas en EFECTIVO para Consumidor Final, sin clienteId ni referenciaPago.
     */
    public static String computeLegacyRequestHashSha256V1(
            TreeMap<Long, Integer> cantidadesPorVariante,
            MedioPago medioPago,
            TarifaAplicada tarifa,
            BigDecimal montoRecibido
    ) {
        StringBuilder canonical = new StringBuilder();
        canonical.append("v1|items=");
        appendItems(canonical, cantidadesPorVariante);
        canonical.append("|medioPago=").append(medioPago.name());
        canonical.append("|tarifa=").append(tarifa.name());
        canonical.append("|montoRecibido=").append(montoRecibido.setScale(2, RoundingMode.UNNECESSARY).toPlainString());
        return sha256Hex(canonical.toString());
    }

    public static Set<String> computeAcceptedRequestHashes(
            TreeMap<Long, Integer> cantidadesPorVariante,
            MedioPago medioPago,
            TarifaAplicada tarifa,
            BigDecimal montoRecibido,
            String referenciaPago,
            Long clienteId
    ) {
        return computeAcceptedRequestHashes(
                cantidadesPorVariante, medioPago, montoRecibido, referenciaPago, clienteId, null
        );
    }

    /**
     * Devuelve el conjunto de hashes aceptables para validar idempotencia frente a una venta ya registrada:
     * siempre incluye el hash canonico v4; cuando totalEsperado es null, incluye tambien v3 (todos los medios)
     * y, si es EFECTIVO sin referencia, v2 y v1 (cuando clienteId es null) para preservar 100% de compatibilidad
     * con ventas historicas VTA-000001..VTA-000005.
     */
    public static Set<String> computeAcceptedRequestHashes(
            TreeMap<Long, Integer> cantidadesPorVariante,
            MedioPago medioPago,
            BigDecimal montoRecibido,
            String referenciaPago,
            Long clienteId,
            BigDecimal totalEsperado
    ) {
        Set<String> accepted = new LinkedHashSet<>();
        accepted.add(computeRequestHashSha256(
                cantidadesPorVariante, medioPago, montoRecibido, referenciaPago, clienteId, totalEsperado
        ));
        if (totalEsperado == null) {
            accepted.add(computeLegacyRequestHashSha256V3(
                    cantidadesPorVariante, medioPago, TarifaAplicada.MINORISTA, montoRecibido, referenciaPago, clienteId
            ));
            if (medioPago == MedioPago.EFECTIVO && referenciaPago == null && montoRecibido != null) {
                accepted.add(computeLegacyRequestHashSha256V2(
                        cantidadesPorVariante, medioPago, TarifaAplicada.MINORISTA, montoRecibido, clienteId
                ));
                if (clienteId == null) {
                    accepted.add(computeLegacyRequestHashSha256V1(
                            cantidadesPorVariante, medioPago, TarifaAplicada.MINORISTA, montoRecibido
                    ));
                }
            }
        }
        return Collections.unmodifiableSet(accepted);
    }

    private static void appendItems(StringBuilder canonical, TreeMap<Long, Integer> cantidadesPorVariante) {
        boolean first = true;
        for (Map.Entry<Long, Integer> entry : cantidadesPorVariante.entrySet()) {
            if (!first) {
                canonical.append(',');
            }
            canonical.append(entry.getKey()).append(':').append(entry.getValue());
            first = false;
        }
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

    private MedioPago validatePaymentMethod(String rawMedioPago) {
        if (rawMedioPago == null || rawMedioPago.isBlank()) {
            return MedioPago.EFECTIVO;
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

    private void validateTariffMode(String rawTarifa) {
        if (rawTarifa == null || rawTarifa.isBlank()) {
            return;
        }
        String normalized = rawTarifa.trim().toUpperCase(Locale.ROOT);
        // AUTO es el modo oficial; MINORISTA se acepta por compatibilidad de transicion con clientes previos,
        // pero nunca elude las reglas automaticas del servidor. MAYORISTA manual se rechaza.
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
        if (raw.compareTo(BigDecimal.ZERO) <= 0) {
            throw new BusinessValidationException("El total esperado debe ser mayor a 0");
        }
        if (raw.scale() > 2) {
            throw new BusinessValidationException("El total esperado debe tener como máximo 2 decimales");
        }
        if (raw.compareTo(MONTO_MAXIMO) > 0) {
            throw new BusinessValidationException("El total esperado excede el límite máximo permitido");
        }
        return raw.setScale(2, RoundingMode.UNNECESSARY);
    }

    private void validateVarianteVendible(VarianteProducto variante, int cantidad) {
        if (!variante.isActivo()) {
            throw new BusinessValidationException(
                    "La variante " + variante.getSku() + " está inactiva y no puede venderse"
            );
        }
        if (!variante.getProducto().isActivo()) {
            throw new BusinessValidationException(
                    "El producto '" + variante.getProducto().getNombre()
                            + "' está inactivo y no puede venderse"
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
            throw new BusinessValidationException(
                    "Stock disponible insuficiente para " + variante.getSku()
                            + " (" + variante.getProducto().getNombre() + "): solicitado "
                            + cantidad + ", disponible " + stockDisponible
                            + " (reservado: " + stockReservado + ")"
            );
        }
        if (variante.getPrecioMinorista() == null || variante.getPrecioMinorista().compareTo(BigDecimal.ZERO) <= 0) {
            throw new BusinessValidationException(
                    "La variante " + variante.getSku() + " no tiene un precio minorista válido"
            );
        }
        if (variante.getPrecioMayorista() == null || variante.getPrecioMayorista().compareTo(BigDecimal.ZERO) <= 0) {
            throw new BusinessValidationException(
                    "La variante " + variante.getSku() + " no tiene un precio mayorista válido"
            );
        }
    }

    private record VarianteSolicitada(VarianteProducto variante, int cantidad) {
    }

    private Long validateOptionalClienteId(Long clienteId) {
        if (clienteId != null && clienteId <= 0) {
            throw new BusinessValidationException("El identificador del cliente debe ser un número positivo");
        }
        return clienteId;
    }

    private BigDecimal validateMontoRecibidoForPayment(MedioPago medioPago, BigDecimal raw) {
        if (medioPago != MedioPago.EFECTIVO) {
            if (raw != null) {
                throw new BusinessValidationException(
                        "Las ventas por " + medioPago.name() + " no reciben monto en efectivo ni calculan vuelto"
                );
            }
            return null;
        }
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

    private String validateReferenciaPagoForPayment(MedioPago medioPago, String raw) {
        if (medioPago == MedioPago.EFECTIVO) {
            if (raw != null && !raw.isBlank()) {
                throw new BusinessValidationException(
                        "Las ventas en EFECTIVO no admiten referencia de pago"
                );
            }
            return null;
        }
        if (raw == null || raw.isBlank()) {
            throw new BusinessValidationException(
                    "La referencia de pago es obligatoria para ventas por " + medioPago.name() + " (de 3 a 80 caracteres)"
            );
        }
        String trimmed = raw.trim();
        if (trimmed.length() < 3 || trimmed.length() > 80) {
            throw new BusinessValidationException(
                    "La referencia de pago debe tener entre 3 y 80 caracteres"
            );
        }
        if (trimmed.chars().anyMatch(Character::isISOControl)) {
            throw new BusinessValidationException(
                    "La referencia de pago no puede contener saltos de línea ni caracteres de control"
            );
        }
        return trimmed;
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
