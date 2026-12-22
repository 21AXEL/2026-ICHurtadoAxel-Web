package com.comercialpos.dto.caja;

import com.comercialpos.domain.entity.TipoMonedaArqueo;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

import java.math.BigDecimal;

public record DenominacionArqueoRequest(
        @NotNull(message = "El tipo de moneda (BILLETE o MONEDA) es obligatorio")
        TipoMonedaArqueo tipoMoneda,

        @NotNull(message = "El valor de la denominación es obligatorio")
        @DecimalMin(value = "0.01", inclusive = true, message = "El valor de la denominación debe ser mayor a 0")
        @Digits(integer = 10, fraction = 2, message = "El valor de la denominación debe tener máximo 2 decimales")
        BigDecimal valorDenominacion,

        @NotNull(message = "La cantidad de unidades es obligatoria")
        @Min(value = 0, message = "La cantidad no puede ser negativa")
        @Max(value = 100000, message = "La cantidad excede el límite permitido")
        Integer cantidad
) {
}

