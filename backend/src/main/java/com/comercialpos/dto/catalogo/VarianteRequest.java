package com.comercialpos.dto.catalogo;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;

public record VarianteRequest(
        @NotBlank(message = "El SKU es obligatorio")
        @Size(min = 2, max = 60, message = "El SKU debe tener entre 2 y 60 caracteres")
        @Pattern(
                regexp = "^[a-zA-Z0-9._/-]+$",
                message = "El SKU solo puede contener letras, números, punto, guion, guion bajo o barra"
        )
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

