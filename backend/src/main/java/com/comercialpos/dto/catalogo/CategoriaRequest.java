package com.comercialpos.dto.catalogo;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record CategoriaRequest(
        @NotBlank(message = "El nombre de la categoría es obligatorio")
        @Size(min = 2, max = 80, message = "El nombre de la categoría debe tener entre 2 y 80 caracteres")
        String nombre,
        Boolean activa
) {
}

