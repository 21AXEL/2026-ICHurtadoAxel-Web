package com.comercialpos.dto.plansepare;

import com.comercialpos.dto.venta.ItemVentaRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.util.List;

public record CrearPlanSepareRequest(
        @NotNull(message = "El cliente registrado es obligatorio para crear un Plan Separe")
        @Positive(message = "El identificador del cliente debe ser positivo")
        Long clienteId,

        @NotEmpty(message = "Debe incluir al menos un producto para apartar")
        List<@Valid ItemVentaRequest> items,

        String tarifa,

        @DecimalMin(value = "0.01", message = "El total esperado debe ser mayor a 0")
        @Digits(integer = 10, fraction = 2, message = "El total esperado debe tener como máximo 2 decimales")
        BigDecimal totalEsperado,

        @Size(max = 500, message = "La observación no puede superar 500 caracteres")
        String observacion
) {
}

