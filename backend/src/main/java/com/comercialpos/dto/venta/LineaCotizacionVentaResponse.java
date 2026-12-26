package com.comercialpos.dto.venta;

import com.comercialpos.domain.entity.TarifaAplicada;

import java.math.BigDecimal;

public record LineaCotizacionVentaResponse(
        Long varianteId,
        Long productoId,
        String sku,
        String productoNombre,
        String categoriaNombre,
        String atributo,
        int cantidad,
        Integer cantidadMinimaMayorista,
        int cantidadTotalProducto,
        TarifaAplicada tarifaAplicada,
        BigDecimal precioMinorista,
        BigDecimal precioMayorista,
        BigDecimal precioUnitario,
        BigDecimal subtotal,
        BigDecimal ahorroMayorista
) {
}

