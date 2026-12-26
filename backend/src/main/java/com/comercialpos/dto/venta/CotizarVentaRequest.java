package com.comercialpos.dto.venta;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;

import java.util.List;

public record CotizarVentaRequest(
        @NotEmpty(message = "Debe incluir al menos una variante para cotizar la venta")
        @Size(max = 100, message = "Una cotización no puede exceder 100 líneas")
        List<@Valid ItemVentaRequest> items
) {
}

