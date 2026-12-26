package com.comercialpos.dto.catalogo;

import com.comercialpos.domain.entity.VarianteProducto;

import java.math.BigDecimal;

public record VarianteResponse(
        Long id,
        Long productoId,
        String productoNombre,
        String categoriaNombre,
        String sku,
        String atributo,
        BigDecimal precioMinorista,
        BigDecimal precioMayorista,
        Integer productoCantidadMinimaMayorista,
        int stockFisico,
        int stockReservado,
        int stockDisponible,
        boolean activo
) {
    public static VarianteResponse fromEntity(VarianteProducto variante) {
        return new VarianteResponse(
                variante.getId(),
                variante.getProducto().getId(),
                variante.getProducto().getNombre(),
                variante.getProducto().getCategoria().getNombre(),
                variante.getSku(),
                variante.getAtributo(),
                variante.getPrecioMinorista(),
                variante.getPrecioMayorista(),
                variante.getProducto().getCantidadMinimaMayorista(),
                variante.getStockFisico(),
                variante.getStockReservado(),
                variante.getStockDisponible(),
                variante.isActivo()
        );
    }
}

