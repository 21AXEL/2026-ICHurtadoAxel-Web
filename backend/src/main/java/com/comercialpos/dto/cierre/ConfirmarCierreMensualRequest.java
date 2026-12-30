package com.comercialpos.dto.cierre;

import jakarta.validation.constraints.AssertTrue;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record ConfirmarCierreMensualRequest(
        @NotNull(message = "El año del cierre es obligatorio")
        @Min(value = 2024, message = "El año debe ser mayor o igual a 2024")
        @Max(value = 2100, message = "El año excede el límite permitido")
        Integer anio,

        @NotNull(message = "El mes del cierre es obligatorio")
        @Min(value = 1, message = "El mes debe estar entre 1 y 12")
        @Max(value = 12, message = "El mes debe estar entre 1 y 12")
        Integer mes,

        @NotNull(message = "Debe confirmar explícitamente el cierre mensual")
        @AssertTrue(message = "El cierre mensual requiere confirmación explícita (confirmado = true)")
        Boolean confirmado,

        @Size(max = 1000, message = "La observación no puede superar 1000 caracteres")
        String observacion
) {
}

