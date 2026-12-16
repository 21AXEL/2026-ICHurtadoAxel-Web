package com.comercialpos.dto.inventario;

import com.comercialpos.domain.entity.AjusteInventario;
import com.comercialpos.domain.entity.TipoAjusteInventario;
import com.comercialpos.domain.entity.VarianteProducto;

import java.time.OffsetDateTime;

public record EntradaInventarioResponse(
        Long movimientoId,
        Long varianteId,
        String sku,
        String productoNombre,
        String atributo,
        TipoAjusteInventario tipoAjuste,
        int cantidad,
        int stockAnterior,
        int stockNuevo,
        int stockReservado,
        int stockDisponible,
        String observacion,
        Long usuarioId,
        String usuarioUsername,
        String usuarioNombre,
        OffsetDateTime fecha
) {
    public static EntradaInventarioResponse fromEntities(AjusteInventario ajuste, VarianteProducto variante) {
        return new EntradaInventarioResponse(
                ajuste.getId(),
                variante.getId(),
                variante.getSku(),
                variante.getProducto().getNombre(),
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
}

