package com.comercialpos.dto.plansepare;

import com.comercialpos.domain.entity.DetallePlanSepare;
import com.comercialpos.domain.entity.TarifaAplicada;

import java.math.BigDecimal;

public record DetallePlanSepareResponse(
        Long id,
        Long varianteId,
        String sku,
        Long productoId,
        String productoNombre,
        String categoriaNombre,
        String atributo,
        int cantidad,
        TarifaAplicada tarifaAplicada,
        BigDecimal precioUnitario,
        BigDecimal subtotal
) {
    public static DetallePlanSepareResponse fromEntity(DetallePlanSepare detalle) {
        return new DetallePlanSepareResponse(
                detalle.getId(),
                detalle.getVariante().getId(),
                detalle.getVariante().getSku(),
                detalle.getVariante().getProducto().getId(),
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

