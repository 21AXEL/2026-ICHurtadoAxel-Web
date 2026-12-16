package com.comercialpos.dto.cliente;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record CrearClienteRequest(
        @NotBlank(message = "La identificación del cliente es obligatoria")
        @Size(min = 5, max = 20, message = "La identificación debe tener entre 5 y 20 caracteres")
        String identificacion,

        @NotBlank(message = "El nombre completo del cliente es obligatorio")
        @Size(min = 2, max = 150, message = "El nombre completo debe tener entre 2 y 150 caracteres")
        String nombreCompleto,

        @Size(max = 25, message = "El teléfono no puede superar 25 caracteres")
        String telefono
) {
}

