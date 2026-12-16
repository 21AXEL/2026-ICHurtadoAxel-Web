package com.comercialpos.service;

import com.comercialpos.domain.entity.Cliente;
import com.comercialpos.domain.entity.DetalleVenta;
import com.comercialpos.domain.entity.EstadoSesionCaja;
import com.comercialpos.domain.entity.MedioPago;
import com.comercialpos.domain.entity.MovimientoCaja;
import com.comercialpos.domain.entity.SesionCaja;
import com.comercialpos.domain.entity.TarifaAplicada;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.domain.entity.VarianteProducto;
import com.comercialpos.domain.entity.Venta;
import com.comercialpos.dto.venta.VentaRegistroResultado;
import com.comercialpos.dto.venta.VentaResponse;
import com.comercialpos.exception.BusinessConflictException;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.exception.ResourceNotFoundException;
import com.comercialpos.exception.UnauthorizedException;
import com.comercialpos.repository.ClienteRepository;
import com.comercialpos.repository.DetalleVentaRepository;
import com.comercialpos.repository.MovimientoCajaRepository;
import com.comercialpos.repository.SesionCajaRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.repository.VarianteProductoRepository;
import com.comercialpos.repository.VentaRepository;
import com.comercialpos.security.AuthenticatedUser;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;

/**
 * Ejecutor transaccional separado del orquestador VentaService para evitar self-invocation
 * de proxies @Transactional y garantizar recuperacion limpia en una transaccion separada
 * ante colisiones del indice unico uq_ventas_usuario_idempotency_key.
 */
@Component
public class VentaTransactionExecutor {

    public static final BigDecimal MONTO_MAXIMO = new BigDecimal("9999999999.99");

    private final VentaRepository ventaRepository;
    private final DetalleVentaRepository detalleVentaRepository;
    private final MovimientoCajaRepository movimientoCajaRepository;
    private final SesionCajaRepository sesionCajaRepository;
    private final VarianteProductoRepository varianteRepository;
    private final ClienteRepository clienteRepository;
    private final UsuarioRepository usuarioRepository;

    public VentaTransactionExecutor(
            VentaRepository ventaRepository,
            DetalleVentaRepository detalleVentaRepository,
            MovimientoCajaRepository movimientoCajaRepository,
            SesionCajaRepository sesionCajaRepository,
            VarianteProductoRepository varianteRepository,
            ClienteRepository clienteRepository,
            UsuarioRepository usuarioRepository
    ) {
        this.ventaRepository = ventaRepository;
        this.detalleVentaRepository = detalleVentaRepository;
        this.movimientoCajaRepository = movimientoCajaRepository;
        this.sesionCajaRepository = sesionCajaRepository;
        this.varianteRepository = varianteRepository;
        this.clienteRepository = clienteRepository;
        this.usuarioRepository = usuarioRepository;
    }

    /**
     * Consulta previa (o posterior a colision de unicidad) sin exigir que la caja siga abierta:
     * una repeticion legitima debe recuperar la venta original incluso si el turno ya cerro.
     */
    @Transactional(readOnly = true)
    public Optional<VentaResponse> buscarVentaIdempotente(
            AuthenticatedUser authenticatedUser,
            String idempotencyKey,
            String requestHash
    ) {
        Usuario responsable = resolveUsuarioActivo(authenticatedUser);

        return ventaRepository
                .findWithRelacionesByUsuarioIdAndIdempotencyKey(responsable.getId(), idempotencyKey)
                .map(existing -> resolveExistingIdempotentVenta(existing, requestHash));
    }

    @Transactional
    public VentaRegistroResultado ejecutarRegistroAtomico(
            AuthenticatedUser authenticatedUser,
            TreeMap<Long, Integer> cantidadesPorVariante,
            BigDecimal montoRecibido,
            MedioPago medioPago,
            TarifaAplicada tarifa,
            Long clienteId,
            String idempotencyKey,
            String requestHash
    ) {
        // 1. Verificar usuario activo desde Spring Security (nunca desde el cliente)
        Usuario responsable = resolveUsuarioActivo(authenticatedUser);

        // 2. Bloquear la sesion de caja ABIERTA del usuario para serializar solicitudes concurrentes
        SesionCaja sesionCaja = sesionCajaRepository.findOpenByUsuarioIdForUpdate(responsable.getId())
                .orElseThrow(() -> new BusinessValidationException(
                        "Debes tener una caja abierta para registrar una venta"
                ));

        if (sesionCaja.getEstado() != EstadoSesionCaja.ABIERTA
                || !sesionCaja.getUsuario().getId().equals(responsable.getId())) {
            throw new BusinessValidationException(
                    "La sesión de caja no está abierta o no pertenece al usuario autenticado"
            );
        }

        // 3. Doble verificacion de idempotencia bajo el bloqueo de sesion de caja
        Optional<Venta> existenteBajoBloqueo = ventaRepository
                .findWithRelacionesByUsuarioIdAndIdempotencyKey(responsable.getId(), idempotencyKey);
        if (existenteBajoBloqueo.isPresent()) {
            VentaResponse recuperada = resolveExistingIdempotentVenta(existenteBajoBloqueo.get(), requestHash);
            return new VentaRegistroResultado(recuperada, true);
        }

        // 3.1 Si se indico un cliente especifico, validar su existencia antes de bloquear variantes
        Cliente clienteSeleccionado = null;
        if (clienteId != null) {
            clienteSeleccionado = clienteRepository.findById(clienteId)
                    .orElseThrow(() -> new ResourceNotFoundException(
                            "Cliente no encontrado con id " + clienteId
                    ));
        }

        // 4. Bloquear variantes en orden estricto ascendente de ID (evita interbloqueos y sobreventa)
        List<LineaCalculada> lineas = new ArrayList<>(cantidadesPorVariante.size());
        BigDecimal total = BigDecimal.ZERO.setScale(2, RoundingMode.UNNECESSARY);

        for (Map.Entry<Long, Integer> entry : cantidadesPorVariante.entrySet()) {
            Long varianteId = entry.getKey();
            int cantidad = entry.getValue();

            VarianteProducto variante = varianteRepository.findByIdForUpdate(varianteId)
                    .orElseThrow(() -> new ResourceNotFoundException(
                            "Variante no encontrada con id " + varianteId
                    ));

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

            // Precio minorista leido exclusivamente desde PostgreSQL (nunca desde el cliente)
            BigDecimal precioUnitario = variante.getPrecioMinorista().setScale(2, RoundingMode.UNNECESSARY);
            if (precioUnitario.compareTo(BigDecimal.ZERO) <= 0) {
                throw new BusinessValidationException(
                        "La variante " + variante.getSku() + " no tiene un precio minorista válido"
                );
            }

            BigDecimal subtotal = precioUnitario
                    .multiply(BigDecimal.valueOf(cantidad))
                    .setScale(2, RoundingMode.HALF_UP);
            total = total.add(subtotal).setScale(2, RoundingMode.HALF_UP);

            lineas.add(new LineaCalculada(variante, cantidad, precioUnitario, subtotal));
        }

        if (total.compareTo(BigDecimal.ZERO) <= 0 || total.compareTo(MONTO_MAXIMO) > 0) {
            throw new BusinessValidationException("El total calculado de la venta está fuera del rango permitido");
        }

        // 5. Validar efectivo recibido y calcular vuelto en BigDecimal (2 decimales)
        if (montoRecibido.compareTo(total) < 0) {
            throw new BusinessValidationException(
                    "El efectivo recibido ($" + montoRecibido.toPlainString()
                            + ") es insuficiente para cubrir el total de la venta ($"
                            + total.toPlainString() + ")"
            );
        }
        BigDecimal vuelto = montoRecibido.subtract(total).setScale(2, RoundingMode.UNNECESSARY);

        // 6. Resolver cliente final de la venta (cliente seleccionado o Consumidor Final por defecto)
        Cliente cliente = (clienteSeleccionado != null) ? clienteSeleccionado : resolveConsumidorFinal();

        // 7. Descontar stock fisico de cada variante (protegiendo stockReservado)
        for (LineaCalculada linea : lineas) {
            VarianteProducto variante = linea.variante();
            int nuevoStockFisico = variante.getStockFisico() - linea.cantidad();
            variante.setStockFisico(nuevoStockFisico);
            varianteRepository.save(variante);
        }

        // 8. Generar comprobante secuencial interno y persistir venta con idempotency_key + request_hash
        long seqComprobante = ventaRepository.nextComprobanteSequence();
        String numeroComprobante = String.format("VTA-%06d", seqComprobante);

        Venta venta = new Venta(
                numeroComprobante,
                sesionCaja,
                responsable,
                cliente,
                total,
                medioPago,
                montoRecibido,
                vuelto,
                null,
                idempotencyKey,
                requestHash
        );
        Venta ventaGuardada = ventaRepository.saveAndFlush(venta);

        // 9. Persistir detalles historicos con tarifa y precio congelados
        List<DetalleVenta> detalles = lineas.stream()
                .map(linea -> new DetalleVenta(
                        ventaGuardada,
                        linea.variante(),
                        linea.cantidad(),
                        tarifa,
                        linea.precioUnitario(),
                        linea.subtotal()
                ))
                .toList();
        List<DetalleVenta> detallesGuardados = detalleVentaRepository.saveAll(detalles);

        // 10. Persistir un unico ingreso real en caja por el TOTAL de la venta (no por montoRecibido ni vuelto)
        MovimientoCaja movimientoCaja = MovimientoCaja.ingresoPorVenta(
                sesionCaja,
                responsable,
                ventaGuardada,
                medioPago,
                total,
                "Venta " + numeroComprobante
        );
        MovimientoCaja movimientoGuardado = movimientoCajaRepository.save(movimientoCaja);

        VentaResponse response = VentaResponse.fromEntities(
                ventaGuardada,
                detallesGuardados,
                movimientoGuardado.getId()
        );
        return new VentaRegistroResultado(response, false);
    }

    private VentaResponse resolveExistingIdempotentVenta(Venta existing, String incomingRequestHash) {
        if (existing.getRequestHash() == null || !existing.getRequestHash().equals(incomingRequestHash)) {
            throw new BusinessConflictException(
                    "La clave de idempotencia ya fue utilizada para registrar una venta con datos diferentes."
            );
        }
        List<DetalleVenta> detalles = detalleVentaRepository.findByVentaIdOrderByIdAsc(existing.getId());
        Long movimientoId = movimientoCajaRepository.findByVentaId(existing.getId())
                .map(MovimientoCaja::getId)
                .orElse(null);
        return VentaResponse.fromEntities(existing, detalles, movimientoId);
    }

    private Usuario resolveUsuarioActivo(AuthenticatedUser authenticatedUser) {
        if (authenticatedUser == null || authenticatedUser.id() == null) {
            throw new UnauthorizedException("Autenticación requerida para registrar una venta");
        }
        return usuarioRepository.findById(authenticatedUser.id())
                .filter(Usuario::isActivo)
                .orElseThrow(() -> new UnauthorizedException("El usuario autenticado no existe o está inactivo"));
    }

    private Cliente resolveConsumidorFinal() {
        return clienteRepository.findFirstByEsConsumidorFinalTrueOrderByIdAsc()
                .or(() -> clienteRepository.findByIdentificacion(Cliente.CONSUMIDOR_FINAL_IDENTIFICACION))
                .orElseGet(() -> {
                    try {
                        return clienteRepository.saveAndFlush(new Cliente(
                                Cliente.CONSUMIDOR_FINAL_IDENTIFICACION,
                                Cliente.CONSUMIDOR_FINAL_NOMBRE,
                                null,
                                true
                        ));
                    } catch (DataIntegrityViolationException ex) {
                        return clienteRepository.findByIdentificacion(Cliente.CONSUMIDOR_FINAL_IDENTIFICACION)
                                .orElseThrow(() -> ex);
                    }
                });
    }

    private record LineaCalculada(
            VarianteProducto variante,
            int cantidad,
            BigDecimal precioUnitario,
            BigDecimal subtotal
    ) {
    }
}

