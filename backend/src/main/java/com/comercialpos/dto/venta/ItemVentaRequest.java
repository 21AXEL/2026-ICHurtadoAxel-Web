package com.comercialpos.dto.venta;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;

public record ItemVentaRequest(
        @NotNull(message = "El identificador de la variante es obligatorio")
        @Positive(message = "El identificador de la variante debe ser válido")
        Long varianteId,

        @NotNull(message = "La cantidad es obligatoria")
        @Min(value = 1, message = "La cantidad debe ser un número entero mayor a 0")
        Integer cantidad
) {
}

