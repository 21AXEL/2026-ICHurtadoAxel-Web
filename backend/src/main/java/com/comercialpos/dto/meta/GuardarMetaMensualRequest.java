package com.comercialpos.dto.meta;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotNull;

import java.math.BigDecimal;

public record GuardarMetaMensualRequest(
        @NotNull(message = "El monto objetivo mensual es obligatorio")
        @DecimalMin(value = "0.01", message = "El monto objetivo debe ser mayor a 0")
        @Digits(integer = 10, fraction = 2, message = "El monto objetivo debe tener como máximo 2 decimales")
        BigDecimal montoObjetivo
) {
}

