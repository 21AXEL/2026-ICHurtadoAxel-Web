package com.comercialpos.service;

import com.comercialpos.domain.entity.Categoria;
import com.comercialpos.exception.BusinessConflictException;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.repository.CategoriaRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.function.Predicate;
import java.util.regex.Pattern;

/**
 * Servicio centralizado para la generación determinista de prefijos de categoría
 * y códigos SKU automáticos con formato PREFIJO-000001.
 */
@Service
public class SkuGeneratorService {

    public static final int MIN_PREFIJO_LENGTH = 2;
    public static final int MAX_PREFIJO_LENGTH = 10;
    public static final int BASE_PREFIJO_LENGTH = 3;
    public static final String PREFIJO_FALLBACK = "CAT";
    public static final int MAX_SALTOS_SKU_HISTORICO = 100_000;

    private static final Pattern COMBINING_MARKS = Pattern.compile("\\p{M}+");
    private static final Pattern NON_ALPHANUMERIC = Pattern.compile("[^A-Z0-9]+");
    private static final Pattern PREFIJO_VALIDO = Pattern.compile("^[A-Z0-9]{2,10}$");
    private static final Set<String> STOPWORDS = Set.of(
            "DE", "DEL", "LA", "EL", "LOS", "LAS",
            "Y", "E", "O", "U",
            "EN", "CON", "PARA", "POR", "SIN"
    );

    private final CategoriaRepository categoriaRepository;

    public SkuGeneratorService(CategoriaRepository categoriaRepository) {
        this.categoriaRepository = categoriaRepository;
    }

    /**
     * Calcula el prefijo base determinista (2 a 3 caracteres alfanuméricos en mayúscula)
     * a partir del nombre de la categoría, eliminando acentos y conectores comunes.
     */
    public static String calcularPrefijoBase(String nombreCategoria) {
        if (nombreCategoria == null || nombreCategoria.isBlank()) {
            return PREFIJO_FALLBACK;
        }

        String normalized = Normalizer.normalize(nombreCategoria.trim(), Normalizer.Form.NFD);
        normalized = COMBINING_MARKS.matcher(normalized).replaceAll("");
        normalized = normalized.toUpperCase(Locale.ROOT);
        normalized = NON_ALPHANUMERIC.matcher(normalized).replaceAll(" ").trim();

        if (normalized.isEmpty()) {
            return PREFIJO_FALLBACK;
        }

        String[] rawTokens = normalized.split("\\s+");
        List<String> significativos = new ArrayList<>(rawTokens.length);
        for (String token : rawTokens) {
            if (!token.isEmpty() && !STOPWORDS.contains(token)) {
                significativos.add(token);
            }
        }

        List<String> fuente = significativos.isEmpty() ? List.of(rawTokens) : significativos;
        StringBuilder compact = new StringBuilder();
        for (String token : fuente) {
            compact.append(token);
            if (compact.length() >= BASE_PREFIJO_LENGTH) {
                break;
            }
        }

        if (compact.length() < MIN_PREFIJO_LENGTH) {
            return PREFIJO_FALLBACK;
        }

        int len = Math.min(compact.length(), BASE_PREFIJO_LENGTH);
        return compact.substring(0, len);
    }

    /**
     * Genera un prefijo único para la categoría respetando el máximo de 10 caracteres.
     * Si el prefijo base está ocupado, prueba sufijos incrementales (CAL2, CAL3, ...).
     */
    public String generarPrefijoUnico(String nombreCategoria, Predicate<String> prefijoOcupado) {
        String base = calcularPrefijoBase(nombreCategoria);
        if (!prefijoOcupado.test(base)) {
            return base;
        }

        for (int sufijo = 2; sufijo <= 9_999_999; sufijo++) {
            String sufijoTexto = Integer.toString(sufijo);
            int maxBaseLen = MAX_PREFIJO_LENGTH - sufijoTexto.length();
            if (maxBaseLen < 1) {
                break;
            }
            String candidato = base.substring(0, Math.min(base.length(), maxBaseLen)) + sufijoTexto;
            if (!prefijoOcupado.test(candidato)) {
                return candidato;
            }
        }

        throw new BusinessConflictException("No se pudo generar un prefijo único disponible para la categoría");
    }

    /**
     * Persiste una nueva categoría en una transacción independiente (REQUIRES_NEW) para permitir
     * reintentos limpios en PostgreSQL ante colisiones concurrentes de prefijo_sku.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public Categoria persistirCategoriaConPrefijo(String nombre, boolean activa) {
        if (categoriaRepository.existsByNombreIgnoreCase(nombre)) {
            throw new BusinessConflictException("Ya existe una categoría con el nombre '" + nombre + "'");
        }
        String prefijoSku = generarPrefijoUnico(nombre, categoriaRepository::existsByPrefijoSku);
        Categoria nueva = new Categoria(nombre, activa, prefijoSku);
        return categoriaRepository.saveAndFlush(nueva);
    }

    /**
     * Genera el siguiente SKU automático para una categoría previamente bloqueada
     * con SELECT ... FOR UPDATE, saltando cualquier código histórico que ya exista.
     */
    public String generarSiguienteSku(Categoria categoriaBloqueada, Predicate<String> skuOcupado) {
        if (categoriaBloqueada == null) {
            throw new BusinessValidationException("La categoría es obligatoria para generar el SKU");
        }
        String prefijo = categoriaBloqueada.getPrefijoSku();
        if (prefijo == null || !PREFIJO_VALIDO.matcher(prefijo).matches()) {
            throw new BusinessValidationException("La categoría no tiene un prefijo SKU válido configurado");
        }

        for (int intento = 0; intento < MAX_SALTOS_SKU_HISTORICO; intento++) {
            long consecutivo = categoriaBloqueada.incrementarConsecutivoSku();
            String candidato = formatearSku(prefijo, consecutivo);
            if (!skuOcupado.test(candidato)) {
                return candidato;
            }
        }

        throw new BusinessConflictException(
                "No se encontró un código SKU disponible para el prefijo '" + prefijo + "'"
        );
    }

    /**
     * Formatea el SKU con el estándar definitivo PREFIJO-000001 (6 dígitos con ceros a la izquierda).
     */
    public static String formatearSku(String prefijoSku, long consecutivo) {
        if (prefijoSku == null || !PREFIJO_VALIDO.matcher(prefijoSku).matches()) {
            throw new BusinessValidationException("Prefijo SKU inválido");
        }
        if (consecutivo < 1) {
            throw new BusinessValidationException("El consecutivo de SKU debe ser positivo");
        }
        return prefijoSku + "-" + String.format(Locale.ROOT, "%06d", consecutivo);
    }
}

