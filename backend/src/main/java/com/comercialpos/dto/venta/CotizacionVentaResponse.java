package com.comercialpos.dto.venta;

import java.math.BigDecimal;
import java.util.List;

public record CotizacionVentaResponse(
        BigDecimal total,
        BigDecimal totalMinorista,
        BigDecimal ahorroMayoristaTotal,
        boolean contieneTarifaMayorista,
        List<LineaCotizacionVentaResponse> lineas
) {
}

