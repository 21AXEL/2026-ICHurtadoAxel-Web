package com.comercialpos.dto.usuario;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record ActualizarUsuarioRequest(
        @NotBlank(message = "El nombre completo es obligatorio")
        @Size(min = 2, max = 120, message = "El nombre completo debe tener entre 2 y 120 caracteres")
        String nombreCompleto
) {
}

