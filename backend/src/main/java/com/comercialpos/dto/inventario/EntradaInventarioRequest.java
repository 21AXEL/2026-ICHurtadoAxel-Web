package com.comercialpos.dto.inventario;

import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

public record EntradaInventarioRequest(
        @NotNull(message = "El identificador de la variante es obligatorio")
        @Positive(message = "El identificador de la variante debe ser válido")
        Long varianteId,

        @NotNull(message = "La cantidad de entrada es obligatoria")
        @Min(value = 1, message = "La cantidad de entrada debe ser un número entero mayor a 0")
        Integer cantidad,

        @Size(max = 250, message = "La observación no puede superar 250 caracteres")
        String observacion
) {
}

