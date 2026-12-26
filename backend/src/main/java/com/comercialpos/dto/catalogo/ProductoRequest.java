package com.comercialpos.dto.catalogo;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

public record ProductoRequest(
        @NotNull(message = "La categoría es obligatoria")
        @Positive(message = "El identificador de categoría debe ser válido")
        Long categoriaId,

        @NotBlank(message = "El nombre del producto es obligatorio")
        @Size(min = 2, max = 150, message = "El nombre del producto debe tener entre 2 y 150 caracteres")
        String nombre,

        @Size(max = 2000, message = "La descripción no puede superar 2000 caracteres")
        String descripcion,

        Boolean activo,

        @Min(value = 2, message = "La cantidad mínima mayorista debe ser al menos 2 unidades o quedar vacía")
        @Max(value = 100000, message = "La cantidad mínima mayorista no puede superar 100000 unidades")
        Integer cantidadMinimaMayorista
) {
    public ProductoRequest(Long categoriaId, String nombre, String descripcion, Boolean activo) {
        this(categoriaId, nombre, descripcion, activo, null);
    }
}

