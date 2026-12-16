package com.comercialpos.dto.venta;

public record VentaRegistroResultado(
        VentaResponse venta,
        boolean idempotentReplay
) {
}

