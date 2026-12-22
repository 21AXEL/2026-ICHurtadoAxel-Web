package com.comercialpos.dto.caja;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;

import java.util.List;

public record CerrarCajaRequest(
        @NotEmpty(message = "Debe registrar al menos una denominación USD para el arqueo de caja")
        @Size(max = 12, message = "El arqueo USD admite como máximo 12 combinaciones de denominaciones")
        List<@Valid DenominacionArqueoRequest> denominaciones,

        @Size(max = 1000, message = "La observación de cierre no puede superar 1000 caracteres")
        String observacionCierre
) {
}

