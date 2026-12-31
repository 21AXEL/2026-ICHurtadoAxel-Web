package com.comercialpos.dto.catalogo;

import com.comercialpos.domain.entity.Producto;

import java.time.OffsetDateTime;
import java.util.List;

public record ProductoResponse(
        Long id,
        Long categoriaId,
        String categoriaNombre,
        String categoriaPrefijoSku,
        String nombre,
        String descripcion,
        boolean activo,
        Integer cantidadMinimaMayorista,
        OffsetDateTime creadoEn,
        List<VarianteResponse> variantes
) {
    public static ProductoResponse fromEntity(Producto producto, List<VarianteResponse> variantes) {
        return new ProductoResponse(
                producto.getId(),
                producto.getCategoria().getId(),
                producto.getCategoria().getNombre(),
                producto.getCategoria().getPrefijoSku(),
                producto.getNombre(),
                producto.getDescripcion(),
                producto.isActivo(),
                producto.getCantidadMinimaMayorista(),
                producto.getCreadoEn(),
                variantes
        );
    }
}

