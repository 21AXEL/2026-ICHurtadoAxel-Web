package com.comercialpos.service;

import com.comercialpos.domain.entity.Categoria;
import com.comercialpos.domain.entity.Producto;
import com.comercialpos.domain.entity.VarianteProducto;
import com.comercialpos.dto.catalogo.CategoriaRequest;
import com.comercialpos.dto.catalogo.CategoriaResponse;
import com.comercialpos.dto.catalogo.ProductoRequest;
import com.comercialpos.dto.catalogo.ProductoResponse;
import com.comercialpos.dto.catalogo.VarianteRequest;
import com.comercialpos.dto.catalogo.VarianteResponse;
import com.comercialpos.exception.BusinessConflictException;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.exception.ResourceNotFoundException;
import com.comercialpos.repository.CategoriaRepository;
import com.comercialpos.repository.ProductoRepository;
import com.comercialpos.repository.VarianteProductoRepository;
import org.hibernate.exception.ConstraintViolationException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Collectors;

@Service
public class CatalogoService {

    public static final String ATRIBUTO_POR_DEFECTO = "Estándar";
    private static final int MAX_REINTENTOS_PREFIJO_CATEGORIA = 10;
    private static final String CONSTRAINT_PREFIJO_CATEGORIA = "uq_categorias_prefijo_sku";
    private static final String CONSTRAINT_NOMBRE_CATEGORIA = "categorias_nombre_key";

    private final CategoriaRepository categoriaRepository;
    private final ProductoRepository productoRepository;
    private final VarianteProductoRepository varianteRepository;
    private final SkuGeneratorService skuGeneratorService;

    public CatalogoService(
            CategoriaRepository categoriaRepository,
            ProductoRepository productoRepository,
            VarianteProductoRepository varianteRepository,
            SkuGeneratorService skuGeneratorService
    ) {
        this.categoriaRepository = categoriaRepository;
        this.productoRepository = productoRepository;
        this.varianteRepository = varianteRepository;
        this.skuGeneratorService = skuGeneratorService;
    }

    // =========================================================================
    // CATEGORIAS
    // =========================================================================

    @Transactional(readOnly = true)
    public List<CategoriaResponse> listarCategorias(boolean soloActivas) {
        List<Categoria> categorias = soloActivas
                ? categoriaRepository.findByActivaTrueOrderByNombreAsc()
                : categoriaRepository.findAllByOrderByNombreAsc();
        return categorias.stream()
                .map(CategoriaResponse::fromEntity)
                .toList();
    }

    /**
     * Crea una categoría con prefijo SKU único y permanente.
     * No es {@code @Transactional} de forma intencional: cada intento delega en
     * {@link SkuGeneratorService#persistirCategoriaConPrefijo(String, boolean)} con
     * {@code Propagation.REQUIRES_NEW} para reintentar limpiamente desde una transacción nueva
     * exclusivamente ante colisión concurrente en {@code uq_categorias_prefijo_sku}.
     */
    public CategoriaResponse crearCategoria(CategoriaRequest request) {
        String nombre = normalizeRequiredText(request.nombre(), "El nombre de la categoría es obligatorio", 2, 80);
        boolean activa = request.activa() == null || request.activa();

        for (int intento = 1; intento <= MAX_REINTENTOS_PREFIJO_CATEGORIA; intento++) {
            try {
                Categoria saved = skuGeneratorService.persistirCategoriaConPrefijo(nombre, activa);
                return CategoriaResponse.fromEntity(saved);
            } catch (DataIntegrityViolationException ex) {
                if (isConstraintViolation(ex, CONSTRAINT_NOMBRE_CATEGORIA)) {
                    throw new BusinessConflictException("Ya existe una categoría con el nombre '" + nombre + "'");
                }
                if (isConstraintViolation(ex, CONSTRAINT_PREFIJO_CATEGORIA)) {
                    if (intento == MAX_REINTENTOS_PREFIJO_CATEGORIA) {
                        throw new BusinessConflictException(
                                "No se pudo asignar un prefijo SKU único para la categoría por alta concurrencia. Intente nuevamente."
                        );
                    }
                    continue;
                }
                // Si el nombre ya fue insertado por otra transacción concurrente con distinta capitalización,
                // reportar conflicto de nombre en lugar de un error genérico, sin ocultar otros errores de BD.
                if (categoriaRepository.existsByNombreIgnoreCase(nombre)) {
                    throw new BusinessConflictException("Ya existe una categoría con el nombre '" + nombre + "'");
                }
                throw ex;
            }
        }

        throw new BusinessConflictException(
                "No se pudo asignar un prefijo SKU único para la categoría. Intente nuevamente."
        );
    }

    @Transactional
    public CategoriaResponse actualizarCategoria(Long id, CategoriaRequest request) {
        Categoria categoria = categoriaRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Categoría no encontrada con id " + id));

        String nombre = normalizeRequiredText(request.nombre(), "El nombre de la categoría es obligatorio", 2, 80);
        if (categoriaRepository.existsByNombreIgnoreCaseAndIdNot(nombre, id)) {
            throw new BusinessConflictException("Ya existe otra categoría con el nombre '" + nombre + "'");
        }

        // El prefijo_sku es permanente y nunca se modifica al renombrar la categoría.
        categoria.setNombre(nombre);
        if (request.activa() != null) {
            categoria.setActiva(request.activa());
        }
        Categoria saved = categoriaRepository.save(categoria);
        return CategoriaResponse.fromEntity(saved);
    }

    // =========================================================================
    // PRODUCTOS
    // =========================================================================

    @Transactional(readOnly = true)
    public List<ProductoResponse> listarProductos(Long categoriaId, boolean soloActivos, String query) {
        String filtro = query == null ? "" : query.trim().toLowerCase(Locale.ROOT);
        List<Producto> productos = productoRepository.findAllByOrderByNombreAsc().stream()
                .filter(p -> categoriaId == null || p.getCategoria().getId().equals(categoriaId))
                .filter(p -> !soloActivos || p.isActivo())
                .filter(p -> filtro.isEmpty()
                        || p.getNombre().toLowerCase(Locale.ROOT).contains(filtro)
                        || (p.getDescripcion() != null && p.getDescripcion().toLowerCase(Locale.ROOT).contains(filtro)))
                .toList();

        Map<Long, List<VarianteResponse>> variantesPorProducto = varianteRepository.findAllByOrderByIdAsc().stream()
                .map(VarianteResponse::fromEntity)
                .collect(Collectors.groupingBy(VarianteResponse::productoId));

        return productos.stream()
                .map(p -> ProductoResponse.fromEntity(
                        p,
                        variantesPorProducto.getOrDefault(p.getId(), Collections.emptyList())
                ))
                .toList();
    }

    @Transactional(readOnly = true)
    public ProductoResponse obtenerProducto(Long id) {
        Producto producto = productoRepository.findWithCategoriaById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Producto no encontrado con id " + id));
        List<VarianteResponse> variantes = varianteRepository.findByProductoIdOrderByIdAsc(id).stream()
                .map(VarianteResponse::fromEntity)
                .toList();
        return ProductoResponse.fromEntity(producto, variantes);
    }

    @Transactional
    public ProductoResponse crearProducto(ProductoRequest request) {
        Categoria categoria = categoriaRepository.findById(request.categoriaId())
                .orElseThrow(() -> new ResourceNotFoundException("Categoría no encontrada con id " + request.categoriaId()));

        if (!categoria.isActiva()) {
            throw new BusinessValidationException("No se puede asignar un producto a una categoría inactiva");
        }

        String nombre = normalizeRequiredText(request.nombre(), "El nombre del producto es obligatorio", 2, 150);
        String descripcion = normalizeOptionalText(request.descripcion());
        boolean activo = request.activo() == null || request.activo();
        Integer cantidadMinimaMayorista = normalizeCantidadMinimaMayorista(request.cantidadMinimaMayorista());

        Producto saved = productoRepository.save(
                new Producto(categoria, nombre, descripcion, activo, cantidadMinimaMayorista)
        );
        return ProductoResponse.fromEntity(saved, Collections.emptyList());
    }

    @Transactional
    public ProductoResponse actualizarProducto(Long id, ProductoRequest request) {
        Producto producto = productoRepository.findWithCategoriaById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Producto no encontrado con id " + id));

        Categoria categoria = categoriaRepository.findById(request.categoriaId())
                .orElseThrow(() -> new ResourceNotFoundException("Categoría no encontrada con id " + request.categoriaId()));

        if (!categoria.isActiva() && !categoria.getId().equals(producto.getCategoria().getId())) {
            throw new BusinessValidationException("No se puede reasignar el producto a una categoría inactiva");
        }

        String nombre = normalizeRequiredText(request.nombre(), "El nombre del producto es obligatorio", 2, 150);
        String descripcion = normalizeOptionalText(request.descripcion());
        Integer cantidadMinimaMayorista = normalizeCantidadMinimaMayorista(request.cantidadMinimaMayorista());

        producto.setCategoria(categoria);
        producto.setNombre(nombre);
        producto.setDescripcion(descripcion);
        producto.setCantidadMinimaMayorista(cantidadMinimaMayorista);
        if (request.activo() != null) {
            producto.setActivo(request.activo());
        }

        Producto saved = productoRepository.save(producto);
        List<VarianteResponse> variantes = varianteRepository.findByProductoIdOrderByIdAsc(saved.getId()).stream()
                .map(VarianteResponse::fromEntity)
                .toList();
        return ProductoResponse.fromEntity(saved, variantes);
    }

    // =========================================================================
    // VARIANTES (sin modificacion directa de stock desde el catalogo)
    // =========================================================================

    @Transactional(readOnly = true)
    public List<VarianteResponse> listarVariantes(Long productoId, boolean soloActivas, String query) {
        String filtro = query == null ? "" : query.trim().toLowerCase(Locale.ROOT);
        List<VarianteProducto> base = productoId != null
                ? varianteRepository.findByProductoIdOrderByIdAsc(productoId)
                : varianteRepository.findAllByOrderByIdAsc();

        return base.stream()
                .filter(v -> !soloActivas || v.isActivo())
                .filter(v -> filtro.isEmpty()
                        || v.getSku().toLowerCase(Locale.ROOT).contains(filtro)
                        || v.getAtributo().toLowerCase(Locale.ROOT).contains(filtro)
                        || v.getProducto().getNombre().toLowerCase(Locale.ROOT).contains(filtro))
                .map(VarianteResponse::fromEntity)
                .toList();
    }

    @Transactional(readOnly = true)
    public List<VarianteResponse> listarVariantesPorProducto(Long productoId) {
        if (!productoRepository.existsById(productoId)) {
            throw new ResourceNotFoundException("Producto no encontrado con id " + productoId);
        }
        return varianteRepository.findByProductoIdOrderByIdAsc(productoId).stream()
                .map(VarianteResponse::fromEntity)
                .toList();
    }

    @Transactional
    public VarianteResponse crearVariante(Long productoId, VarianteRequest request) {
        // Validar primero los campos de entrada antes de adquirir el bloqueo pesimista de la categoría.
        // Nota de compatibilidad: si un cliente antiguo envía el campo "sku", el backend lo ignora
        // y genera siempre el código definitivo con formato PREFIJO-000001.
        String atributo = normalizeAtributo(request.atributo());
        BigDecimal precioMinorista = normalizePrice(request.precioMinorista(), "precio minorista");
        BigDecimal precioMayorista = normalizePrice(request.precioMayorista(), "precio mayorista");
        validateCoherenciaPrecios(precioMinorista, precioMayorista);
        boolean activo = request.activo() == null || request.activo();

        Producto producto = productoRepository.findWithCategoriaById(productoId)
                .orElseThrow(() -> new ResourceNotFoundException("Producto no encontrado con id " + productoId));

        Categoria categoriaBloqueada = categoriaRepository.findByIdForUpdate(producto.getCategoria().getId())
                .orElseThrow(() -> new ResourceNotFoundException(
                        "Categoría no encontrada con id " + producto.getCategoria().getId()
                ));

        String skuGenerado = skuGeneratorService.generarSiguienteSku(
                categoriaBloqueada,
                varianteRepository::existsBySkuIgnoreCase
        );

        categoriaRepository.save(categoriaBloqueada);

        // Stock siempre inicia en 0; las entradas y ajustes se registran desde el modulo de inventario.
        VarianteProducto variante = new VarianteProducto(
                producto,
                skuGenerado,
                atributo,
                precioMinorista,
                precioMayorista,
                activo
        );
        VarianteProducto saved = varianteRepository.saveAndFlush(variante);
        return VarianteResponse.fromEntity(saved);
    }

    @Transactional
    public VarianteResponse actualizarVariante(Long id, VarianteRequest request) {
        VarianteProducto variante = varianteRepository.findWithProductoById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Variante no encontrada con id " + id));

        // El SKU de una variante es inmutable. Se admite omitirlo (null/vacío) o enviar exactamente
        // el SKU actual por compatibilidad con clientes antiguos; cualquier intento de cambiarlo se rechaza.
        if (request.sku() != null && !request.sku().isBlank()) {
            String skuSolicitado = request.sku().trim();
            if (!skuSolicitado.equals(variante.getSku())) {
                throw new BusinessValidationException(
                        "El SKU de una variante es inmutable y no puede modificarse (SKU actual: '"
                                + variante.getSku() + "')"
                );
            }
        }

        String atributo = normalizeAtributo(request.atributo());
        BigDecimal precioMinorista = normalizePrice(request.precioMinorista(), "precio minorista");
        BigDecimal precioMayorista = normalizePrice(request.precioMayorista(), "precio mayorista");
        validateCoherenciaPrecios(precioMinorista, precioMayorista);

        // No se modifica sku, stockFisico ni stockReservado desde la edición de catálogo.
        variante.setAtributo(atributo);
        variante.setPrecioMinorista(precioMinorista);
        variante.setPrecioMayorista(precioMayorista);
        if (request.activo() != null) {
            variante.setActivo(request.activo());
        }

        VarianteProducto saved = varianteRepository.save(variante);
        return VarianteResponse.fromEntity(saved);
    }

    private boolean isConstraintViolation(DataIntegrityViolationException ex, String constraintName) {
        Throwable cursor = ex;
        String targetLower = constraintName.toLowerCase(Locale.ROOT);
        while (cursor != null) {
            if (cursor instanceof ConstraintViolationException cve) {
                String actual = cve.getConstraintName();
                if (actual != null && actual.toLowerCase(Locale.ROOT).contains(targetLower)) {
                    return true;
                }
            }
            String message = cursor.getMessage();
            if (message != null && message.toLowerCase(Locale.ROOT).contains(targetLower)) {
                return true;
            }
            cursor = cursor.getCause();
        }
        return false;
    }

    private String normalizeRequiredText(String raw, String message, int min, int max) {
        if (raw == null || raw.isBlank()) {
            throw new BusinessValidationException(message);
        }
        String trimmed = raw.trim();
        if (trimmed.length() < min || trimmed.length() > max) {
            throw new BusinessValidationException(
                    "El campo debe tener entre " + min + " y " + max + " caracteres"
            );
        }
        return trimmed;
    }

    private String normalizeOptionalText(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        return raw.trim();
    }

    private String normalizeAtributo(String raw) {
        if (raw == null || raw.isBlank()) {
            return ATRIBUTO_POR_DEFECTO;
        }
        String trimmed = raw.trim();
        if (trimmed.length() > 120) {
            throw new BusinessValidationException("El atributo no puede superar 120 caracteres");
        }
        return trimmed;
    }

    private BigDecimal normalizePrice(BigDecimal raw, String label) {
        if (raw == null || raw.compareTo(BigDecimal.ZERO) <= 0) {
            throw new BusinessValidationException("El " + label + " debe ser mayor a 0");
        }
        return raw.setScale(2, RoundingMode.HALF_UP);
    }

    private void validateCoherenciaPrecios(BigDecimal precioMinorista, BigDecimal precioMayorista) {
        if (precioMayorista.compareTo(precioMinorista) > 0) {
            throw new BusinessValidationException(
                    "El precio mayorista ($" + precioMayorista.toPlainString()
                            + ") no puede ser superior al precio minorista ($"
                            + precioMinorista.toPlainString() + ")"
            );
        }
    }

    private Integer normalizeCantidadMinimaMayorista(Integer raw) {
        if (raw == null) {
            return null;
        }
        if (raw < 2) {
            throw new BusinessValidationException(
                    "La cantidad mínima mayorista debe ser al menos 2 unidades o quedar vacía (solo minorista)"
            );
        }
        if (raw > 100000) {
            throw new BusinessValidationException(
                    "La cantidad mínima mayorista no puede superar 100000 unidades"
            );
        }
        return raw;
    }
}

