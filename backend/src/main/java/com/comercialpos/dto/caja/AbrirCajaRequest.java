package com.comercialpos.dto.caja;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotNull;

import java.math.BigDecimal;

public record AbrirCajaRequest(
        @NotNull(message = "El monto inicial es obligatorio")
        @DecimalMin(value = "0.00", inclusive = true, message = "El monto inicial no puede ser negativo")
        @Digits(integer = 10, fraction = 2, message = "El monto inicial debe tener hasta 10 dígitos enteros y máximo 2 decimales")
        BigDecimal montoInicial
) {
}

