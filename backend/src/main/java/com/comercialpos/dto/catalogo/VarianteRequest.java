package com.comercialpos.dto.catalogo;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;

/**
 * Solicitud para crear o actualizar una variante de producto.
 *
 * <p>Política de SKU automático e inmutabilidad:
 * <ul>
 *   <li>En {@code POST /api/productos/{productoId}/variantes}: el campo {@code sku} es opcional;
 *       el backend siempre genera automáticamente el código con formato {@code PREFIJO-000001}
 *       y cualquier valor enviado por clientes antiguos se ignora.</li>
 *   <li>En {@code PUT /api/variantes/{id}}: el {@code sku} es inmutable. Puede omitirse o enviarse
 *       exactamente igual al valor almacenado (compatibilidad); si se envía un valor distinto,
 *       el servidor rechaza la modificación con HTTP 400.</li>
 * </ul>
 */
public record VarianteRequest(
        @Size(max = 60, message = "El SKU no puede superar 60 caracteres")
        String sku,

        @Size(max = 120, message = "El atributo no puede superar 120 caracteres")
        String atributo,

        @NotNull(message = "El precio minorista es obligatorio")
        @DecimalMin(value = "0.01", message = "El precio minorista debe ser mayor a 0")
        @Digits(integer = 10, fraction = 2, message = "El precio minorista debe tener máximo 2 decimales")
        BigDecimal precioMinorista,

        @NotNull(message = "El precio mayorista es obligatorio")
        @DecimalMin(value = "0.01", message = "El precio mayorista debe ser mayor a 0")
        @Digits(integer = 10, fraction = 2, message = "El precio mayorista debe tener máximo 2 decimales")
        BigDecimal precioMayorista,

        Boolean activo
) {
}

