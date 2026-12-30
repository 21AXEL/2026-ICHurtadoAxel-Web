package com.comercialpos.service;

import com.comercialpos.domain.entity.AjusteInventario;
import com.comercialpos.domain.entity.TipoAjusteInventario;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.domain.entity.VarianteProducto;
import com.comercialpos.dto.inventario.BajaDanoInventarioRequest;
import com.comercialpos.dto.inventario.CorreccionInventarioRequest;
import com.comercialpos.dto.inventario.EntradaInventarioRequest;
import com.comercialpos.dto.inventario.EntradaInventarioResponse;
import com.comercialpos.dto.inventario.ExistenciaVarianteResponse;
import com.comercialpos.dto.inventario.MovimientoInventarioResponse;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.exception.ResourceNotFoundException;
import com.comercialpos.exception.UnauthorizedException;
import com.comercialpos.repository.AjusteInventarioRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.repository.VarianteProductoRepository;
import com.comercialpos.security.AuthenticatedUser;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Locale;

@Service
public class InventarioService {

    public static final String MOTIVO_ENTRADA_DEFECTO = "Entrada de mercancía";
    public static final int HISTORIAL_LIMITE_DEFECTO = 100;
    public static final int HISTORIAL_LIMITE_MAXIMO = 500;

    private final VarianteProductoRepository varianteRepository;
    private final AjusteInventarioRepository ajusteInventarioRepository;
    private final UsuarioRepository usuarioRepository;
    private PeriodoMensualGuard periodoMensualGuard;

    public InventarioService(
            VarianteProductoRepository varianteRepository,
            AjusteInventarioRepository ajusteInventarioRepository,
            UsuarioRepository usuarioRepository
    ) {
        this.varianteRepository = varianteRepository;
        this.ajusteInventarioRepository = ajusteInventarioRepository;
        this.usuarioRepository = usuarioRepository;
    }

    @Autowired(required = false)
    public void setPeriodoMensualGuard(PeriodoMensualGuard periodoMensualGuard) {
        this.periodoMensualGuard = periodoMensualGuard;
    }

    @Transactional
    public EntradaInventarioResponse registrarEntrada(
            EntradaInventarioRequest request,
            AuthenticatedUser authenticatedUser
    ) {
        if (periodoMensualGuard != null) {
            periodoMensualGuard.protegerEscrituraPeriodoActual();
        }
        Usuario responsable = resolveResponsable(authenticatedUser, "entradas de inventario");

        if (request.cantidad() == null || request.cantidad() <= 0) {
            throw new BusinessValidationException("La cantidad de entrada debe ser un número entero mayor a 0");
        }

        VarianteProducto variante = loadAndValidateVarianteForUpdate(
                request.varianteId(),
                "entradas de mercancía"
        );

        int stockAnterior = variante.getStockFisico();
        int stockNuevo;
        try {
            stockNuevo = Math.addExact(stockAnterior, request.cantidad());
        } catch (ArithmeticException ex) {
            throw new BusinessValidationException("La cantidad ingresada excede el límite máximo permitido de stock");
        }

        String motivo = normalizeObservacion(request.observacion());

        variante.setStockFisico(stockNuevo);
        VarianteProducto varianteGuardada = varianteRepository.save(variante);

        AjusteInventario movimiento = new AjusteInventario(
                varianteGuardada,
                responsable,
                TipoAjusteInventario.ENTRADA,
                request.cantidad(),
                stockAnterior,
                stockNuevo,
                motivo
        );
        AjusteInventario movimientoGuardado = ajusteInventarioRepository.save(movimiento);

        return EntradaInventarioResponse.fromEntities(movimientoGuardado, varianteGuardada);
    }

    @Transactional
    public MovimientoInventarioResponse registrarCorreccion(
            CorreccionInventarioRequest request,
            AuthenticatedUser authenticatedUser
    ) {
        if (periodoMensualGuard != null) {
            periodoMensualGuard.protegerEscrituraPeriodoActual();
        }
        Usuario responsable = resolveResponsable(authenticatedUser, "correcciones de inventario");

        if (request.stockFisicoContado() == null || request.stockFisicoContado() < 0) {
            throw new BusinessValidationException("El stock físico contado debe ser un número entero mayor o igual a 0");
        }

        String motivo = normalizeRequiredMotivo(request.motivo(), "motivo de la corrección");

        VarianteProducto variante = loadAndValidateVarianteForUpdate(
                request.varianteId(),
                "correcciones de inventario"
        );

        int stockAnterior = variante.getStockFisico();
        int stockReservado = variante.getStockReservado();
        int stockNuevo = request.stockFisicoContado();

        if (stockNuevo == stockAnterior) {
            throw new BusinessValidationException(
                    "El stock físico contado (" + stockNuevo
                            + ") coincide con el stock registrado actual; no existe diferencia para corregir"
            );
        }

        if (stockNuevo < stockReservado) {
            throw new BusinessValidationException(
                    "El stock físico contado (" + stockNuevo
                            + ") no puede ser inferior al stock reservado actual (" + stockReservado + ")"
            );
        }

        int diferencia;
        try {
            diferencia = Math.subtractExact(stockNuevo, stockAnterior);
        } catch (ArithmeticException ex) {
            throw new BusinessValidationException("La diferencia calculada excede el rango permitido");
        }

        variante.setStockFisico(stockNuevo);
        VarianteProducto varianteGuardada = varianteRepository.save(variante);

        AjusteInventario movimiento = new AjusteInventario(
                varianteGuardada,
                responsable,
                TipoAjusteInventario.AJUSTE_CORRECCION,
                diferencia,
                stockAnterior,
                stockNuevo,
                motivo
        );
        AjusteInventario movimientoGuardado = ajusteInventarioRepository.save(movimiento);

        return MovimientoInventarioResponse.fromEntities(movimientoGuardado, varianteGuardada);
    }

    @Transactional
    public MovimientoInventarioResponse registrarBajaDano(
            BajaDanoInventarioRequest request,
            AuthenticatedUser authenticatedUser
    ) {
        if (periodoMensualGuard != null) {
            periodoMensualGuard.protegerEscrituraPeriodoActual();
        }
        Usuario responsable = resolveResponsable(authenticatedUser, "bajas por daños");

        if (request.cantidad() == null || request.cantidad() <= 0) {
            throw new BusinessValidationException("La cantidad a dar de baja debe ser un número entero mayor a 0");
        }

        String motivo = normalizeRequiredMotivo(request.motivo(), "motivo de la baja por daño");

        VarianteProducto variante = loadAndValidateVarianteForUpdate(
                request.varianteId(),
                "bajas por daños"
        );

        int stockAnterior = variante.getStockFisico();
        int stockReservado = variante.getStockReservado();
        int stockDisponible = stockAnterior - stockReservado;

        if (request.cantidad() > stockDisponible) {
            throw new BusinessValidationException(
                    "La cantidad a dar de baja (" + request.cantidad()
                            + ") supera el stock disponible actual (" + stockDisponible
                            + "). Las unidades reservadas (" + stockReservado + ") no pueden darse de baja."
            );
        }

        int stockNuevo = stockAnterior - request.cantidad();
        int cantidadAjuste = -request.cantidad();

        variante.setStockFisico(stockNuevo);
        VarianteProducto varianteGuardada = varianteRepository.save(variante);

        AjusteInventario movimiento = new AjusteInventario(
                varianteGuardada,
                responsable,
                TipoAjusteInventario.BAJA_DANO,
                cantidadAjuste,
                stockAnterior,
                stockNuevo,
                motivo
        );
        AjusteInventario movimientoGuardado = ajusteInventarioRepository.save(movimiento);

        return MovimientoInventarioResponse.fromEntities(movimientoGuardado, varianteGuardada);
    }

    @Transactional(readOnly = true)
    public List<ExistenciaVarianteResponse> listarExistencias(
            Long categoriaId,
            boolean soloActivas,
            boolean soloConStock,
            String query
    ) {
        String filtro = query == null ? "" : query.trim().toLowerCase(Locale.ROOT);
        return varianteRepository.findAllByOrderByIdAsc().stream()
                .filter(v -> categoriaId == null || v.getProducto().getCategoria().getId().equals(categoriaId))
                .filter(v -> !soloActivas || (v.isActivo() && v.getProducto().isActivo()))
                .filter(v -> !soloConStock || v.getStockDisponible() > 0)
                .filter(v -> filtro.isEmpty()
                        || v.getSku().toLowerCase(Locale.ROOT).contains(filtro)
                        || v.getAtributo().toLowerCase(Locale.ROOT).contains(filtro)
                        || v.getProducto().getNombre().toLowerCase(Locale.ROOT).contains(filtro)
                        || v.getProducto().getCategoria().getNombre().toLowerCase(Locale.ROOT).contains(filtro))
                .map(ExistenciaVarianteResponse::fromEntity)
                .toList();
    }

    @Transactional(readOnly = true)
    public List<MovimientoInventarioResponse> listarMovimientos(
            Long varianteId,
            TipoAjusteInventario tipoAjuste,
            String query,
            Integer limite
    ) {
        int maxResultados = HISTORIAL_LIMITE_DEFECTO;
        if (limite != null) {
            if (limite < 1 || limite > HISTORIAL_LIMITE_MAXIMO) {
                throw new BusinessValidationException(
                        "El límite de resultados debe estar entre 1 y " + HISTORIAL_LIMITE_MAXIMO
                );
            }
            maxResultados = limite;
        }

        List<AjusteInventario> base;
        if (varianteId != null && tipoAjuste != null) {
            base = ajusteInventarioRepository.findByVarianteIdAndTipoAjusteOrderByFechaDescIdDesc(
                    varianteId,
                    tipoAjuste
            );
        } else if (varianteId != null) {
            base = ajusteInventarioRepository.findByVarianteIdOrderByFechaDescIdDesc(varianteId);
        } else if (tipoAjuste != null) {
            base = ajusteInventarioRepository.findByTipoAjusteOrderByFechaDescIdDesc(tipoAjuste);
        } else {
            base = ajusteInventarioRepository.findAllByOrderByFechaDescIdDesc();
        }

        String filtro = query == null ? "" : query.trim().toLowerCase(Locale.ROOT);
        return base.stream()
                .filter(m -> filtro.isEmpty()
                        || m.getVariante().getSku().toLowerCase(Locale.ROOT).contains(filtro)
                        || m.getVariante().getAtributo().toLowerCase(Locale.ROOT).contains(filtro)
                        || m.getVariante().getProducto().getNombre().toLowerCase(Locale.ROOT).contains(filtro)
                        || m.getVariante().getProducto().getCategoria().getNombre().toLowerCase(Locale.ROOT).contains(filtro)
                        || m.getMotivo().toLowerCase(Locale.ROOT).contains(filtro)
                        || m.getUsuario().getUsername().toLowerCase(Locale.ROOT).contains(filtro)
                        || m.getUsuario().getNombreCompleto().toLowerCase(Locale.ROOT).contains(filtro))
                .limit(maxResultados)
                .map(MovimientoInventarioResponse::fromEntity)
                .toList();
    }

    private Usuario resolveResponsable(AuthenticatedUser authenticatedUser, String operacion) {
        if (authenticatedUser == null || authenticatedUser.id() == null) {
            throw new UnauthorizedException("Autenticación requerida para registrar " + operacion);
        }
        return usuarioRepository.findById(authenticatedUser.id())
                .filter(Usuario::isActivo)
                .orElseThrow(() -> new UnauthorizedException("El usuario autenticado no existe o está inactivo"));
    }

    private VarianteProducto loadAndValidateVarianteForUpdate(Long varianteId, String operacion) {
        // Bloqueo pesimista (SELECT ... FOR UPDATE) para evitar actualizaciones perdidas en concurrencia
        VarianteProducto variante = varianteRepository.findByIdForUpdate(varianteId)
                .orElseThrow(() -> new ResourceNotFoundException(
                        "Variante no encontrada con id " + varianteId
                ));

        if (!variante.isActivo()) {
            throw new BusinessValidationException(
                    "No se pueden registrar " + operacion + " sobre una variante inactiva"
            );
        }
        if (!variante.getProducto().isActivo()) {
            throw new BusinessValidationException(
                    "No se pueden registrar " + operacion + " sobre un producto inactivo"
            );
        }

        int stockFisico = variante.getStockFisico();
        int stockReservado = variante.getStockReservado();
        if (stockFisico < 0 || stockReservado < 0 || stockReservado > stockFisico) {
            throw new BusinessValidationException(
                    "Estado de existencias inconsistente para la variante " + variante.getSku()
            );
        }

        return variante;
    }

    private String normalizeObservacion(String raw) {
        if (raw == null || raw.isBlank()) {
            return MOTIVO_ENTRADA_DEFECTO;
        }
        String trimmed = raw.trim();
        if (trimmed.length() > 250) {
            throw new BusinessValidationException("La observación no puede superar 250 caracteres");
        }
        return trimmed;
    }

    private String normalizeRequiredMotivo(String raw, String campo) {
        if (raw == null || raw.isBlank()) {
            throw new BusinessValidationException("El " + campo + " es obligatorio");
        }
        String trimmed = raw.trim();
        if (trimmed.length() < 3 || trimmed.length() > 250) {
            throw new BusinessValidationException(
                    "El " + campo + " debe tener entre 3 y 250 caracteres"
            );
        }
        return trimmed;
    }
}
