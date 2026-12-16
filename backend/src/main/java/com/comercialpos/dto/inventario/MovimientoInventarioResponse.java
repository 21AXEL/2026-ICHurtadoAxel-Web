package com.comercialpos.dto.inventario;

import com.comercialpos.domain.entity.AjusteInventario;
import com.comercialpos.domain.entity.TipoAjusteInventario;
import com.comercialpos.domain.entity.VarianteProducto;

import java.time.OffsetDateTime;

public record MovimientoInventarioResponse(
        Long movimientoId,
        Long varianteId,
        String sku,
        String productoNombre,
        String categoriaNombre,
        String atributo,
        TipoAjusteInventario tipoAjuste,
        int cantidadAjuste,
        int stockAnterior,
        int stockNuevo,
        int stockReservado,
        int stockDisponible,
        String motivo,
        Long usuarioId,
        String usuarioUsername,
        String usuarioNombre,
        OffsetDateTime fecha
) {
    public static MovimientoInventarioResponse fromEntities(
            AjusteInventario ajuste,
            VarianteProducto variante
    ) {
        return new MovimientoInventarioResponse(
                ajuste.getId(),
                variante.getId(),
                variante.getSku(),
                variante.getProducto().getNombre(),
                variante.getProducto().getCategoria().getNombre(),
                variante.getAtributo(),
                ajuste.getTipoAjuste(),
                ajuste.getCantidadAjuste(),
                ajuste.getStockAnterior(),
                ajuste.getStockNuevo(),
                variante.getStockReservado(),
                variante.getStockDisponible(),
                ajuste.getMotivo(),
                ajuste.getUsuario().getId(),
                ajuste.getUsuario().getUsername(),
                ajuste.getUsuario().getNombreCompleto(),
                ajuste.getFecha()
        );
    }

    public static MovimientoInventarioResponse fromEntity(AjusteInventario ajuste) {
        return fromEntities(ajuste, ajuste.getVariante());
    }
}

