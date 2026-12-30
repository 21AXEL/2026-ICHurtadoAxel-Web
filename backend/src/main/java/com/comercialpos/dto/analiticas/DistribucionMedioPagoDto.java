package com.comercialpos.dto.analiticas;

import com.comercialpos.domain.entity.MedioPago;

import java.math.BigDecimal;

public record DistribucionMedioPagoDto(
        MedioPago medioPago,
        String etiqueta,
        BigDecimal montoTotal,
        int cantidadOperaciones,
        BigDecimal porcentajeParticipacion
) {
}

