package com.comercialpos.dto.venta;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.util.List;

public record CrearVentaRequest(
        @NotEmpty(message = "Debe incluir al menos una variante en la venta")
        @Size(max = 100, message = "Una venta no puede exceder 100 líneas")
        List<@Valid ItemVentaRequest> items,

        @DecimalMin(value = "0.01", inclusive = true, message = "El monto recibido debe ser mayor a 0")
        @Digits(integer = 10, fraction = 2, message = "El monto recibido debe tener hasta 10 dígitos enteros y máximo 2 decimales")
        BigDecimal montoRecibido,

        String medioPago,

        String tarifa,

        @Positive(message = "El identificador del cliente debe ser un número positivo")
        Long clienteId,

        @Size(max = 80, message = "La referencia de pago no puede superar 80 caracteres")
        String referenciaPago,

        @DecimalMin(value = "0.01", inclusive = true, message = "El total esperado debe ser mayor a 0")
        @Digits(integer = 10, fraction = 2, message = "El total esperado debe tener hasta 10 dígitos enteros y máximo 2 decimales")
        BigDecimal totalEsperado
) {
    public CrearVentaRequest(
            List<ItemVentaRequest> items,
            BigDecimal montoRecibido,
            String medioPago,
            String tarifa
    ) {
        this(items, montoRecibido, medioPago, tarifa, null, null, null);
    }

    public CrearVentaRequest(
            List<ItemVentaRequest> items,
            BigDecimal montoRecibido,
            String medioPago,
            String tarifa,
            Long clienteId
    ) {
        this(items, montoRecibido, medioPago, tarifa, clienteId, null, null);
    }

    public CrearVentaRequest(
            List<ItemVentaRequest> items,
            BigDecimal montoRecibido,
            String medioPago,
            String tarifa,
            Long clienteId,
            String referenciaPago
    ) {
        this(items, montoRecibido, medioPago, tarifa, clienteId, referenciaPago, null);
    }
}
