package com.comercialpos.dto.inventario;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

public record BajaDanoInventarioRequest(
        @NotNull(message = "El identificador de la variante es obligatorio")
        @Positive(message = "El identificador de la variante debe ser válido")
        Long varianteId,

        @NotNull(message = "La cantidad a dar de baja es obligatoria")
        @Min(value = 1, message = "La cantidad a dar de baja debe ser un número entero mayor a 0")
        Integer cantidad,

        @NotBlank(message = "El motivo de la baja por daño es obligatorio")
        @Size(min = 3, max = 250, message = "El motivo debe tener entre 3 y 250 caracteres")
        String motivo
) {
}

