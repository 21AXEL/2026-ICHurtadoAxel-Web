package com.comercialpos.dto.catalogo;

import com.comercialpos.domain.entity.Producto;

import java.time.OffsetDateTime;
import java.util.List;

public record ProductoResponse(
        Long id,
        Long categoriaId,
        String categoriaNombre,
        String nombre,
        String descripcion,
        boolean activo,
        OffsetDateTime creadoEn,
        List<VarianteResponse> variantes
) {
    public static ProductoResponse fromEntity(Producto producto, List<VarianteResponse> variantes) {
        return new ProductoResponse(
                producto.getId(),
                producto.getCategoria().getId(),
                producto.getCategoria().getNombre(),
                producto.getNombre(),
                producto.getDescripcion(),
                producto.isActivo(),
                producto.getCreadoEn(),
                variantes
        );
    }
}

