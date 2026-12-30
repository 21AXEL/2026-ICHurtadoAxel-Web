package com.comercialpos.dto.plansepare;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;

public record RegistrarAbonoPlanSepareRequest(
        @NotNull(message = "El monto del abono es obligatorio")
        @DecimalMin(value = "0.01", message = "El monto del abono debe ser mayor a 0")
        @Digits(integer = 10, fraction = 2, message = "El monto del abono debe tener como máximo 2 decimales")
        BigDecimal monto,

        @NotBlank(message = "El medio de pago es obligatorio (EFECTIVO, TRANSFERENCIA o TARJETA)")
        String medioPago,

        @DecimalMin(value = "0.01", message = "El monto recibido debe ser mayor a 0")
        @Digits(integer = 10, fraction = 2, message = "El monto recibido debe tener como máximo 2 decimales")
        BigDecimal montoRecibido,

        @Size(max = 80, message = "La referencia de pago no puede superar 80 caracteres")
        String referenciaPago
) {
}

