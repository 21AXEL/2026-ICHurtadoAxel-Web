package com.comercialpos.dto.catalogo;

import com.comercialpos.domain.entity.Categoria;

public record CategoriaResponse(
        Long id,
        String nombre,
        boolean activa
) {
    public static CategoriaResponse fromEntity(Categoria categoria) {
        return new CategoriaResponse(
                categoria.getId(),
                categoria.getNombre(),
                categoria.isActiva()
        );
    }
}

