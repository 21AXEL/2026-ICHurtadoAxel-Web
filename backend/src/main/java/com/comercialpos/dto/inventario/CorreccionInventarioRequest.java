package com.comercialpos.dto.inventario;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

public record CorreccionInventarioRequest(
        @NotNull(message = "El identificador de la variante es obligatorio")
        @Positive(message = "El identificador de la variante debe ser válido")
        Long varianteId,

        @NotNull(message = "El stock físico contado es obligatorio")
        @Min(value = 0, message = "El stock físico contado no puede ser negativo")
        Integer stockFisicoContado,

        @NotBlank(message = "El motivo de la corrección es obligatorio")
        @Size(min = 3, max = 250, message = "El motivo debe tener entre 3 y 250 caracteres")
        String motivo
) {
}

