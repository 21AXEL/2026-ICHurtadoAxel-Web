package com.comercialpos.dto.venta;

import com.comercialpos.domain.entity.DetalleVenta;
import com.comercialpos.domain.entity.TarifaAplicada;

import java.math.BigDecimal;

public record DetalleVentaResponse(
        Long id,
        Long varianteId,
        String sku,
        String productoNombre,
        String categoriaNombre,
        String atributo,
        int cantidad,
        TarifaAplicada tarifaAplicada,
        BigDecimal precioUnitario,
        BigDecimal subtotal
) {
    public static DetalleVentaResponse fromEntity(DetalleVenta detalle) {
        return new DetalleVentaResponse(
                detalle.getId(),
                detalle.getVariante().getId(),
                detalle.getVariante().getSku(),
                detalle.getVariante().getProducto().getNombre(),
                detalle.getVariante().getProducto().getCategoria().getNombre(),
                detalle.getVariante().getAtributo(),
                detalle.getCantidad(),
                detalle.getTarifaAplicada(),
                detalle.getPrecioUnitario(),
                detalle.getSubtotal()
        );
    }
}

