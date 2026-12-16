package com.comercialpos.dto.inventario;

import com.comercialpos.domain.entity.VarianteProducto;

import java.math.BigDecimal;

public record ExistenciaVarianteResponse(
        Long varianteId,
        Long productoId,
        String productoNombre,
        Long categoriaId,
        String categoriaNombre,
        String sku,
        String atributo,
        BigDecimal precioMinorista,
        BigDecimal precioMayorista,
        int stockFisico,
        int stockReservado,
        int stockDisponible,
        boolean varianteActiva,
        boolean productoActivo
) {
    public static ExistenciaVarianteResponse fromEntity(VarianteProducto variante) {
        return new ExistenciaVarianteResponse(
                variante.getId(),
                variante.getProducto().getId(),
                variante.getProducto().getNombre(),
                variante.getProducto().getCategoria().getId(),
                variante.getProducto().getCategoria().getNombre(),
                variante.getSku(),
                variante.getAtributo(),
                variante.getPrecioMinorista(),
                variante.getPrecioMayorista(),
                variante.getStockFisico(),
                variante.getStockReservado(),
                variante.getStockDisponible(),
                variante.isActivo(),
                variante.getProducto().isActivo()
        );
    }
}

