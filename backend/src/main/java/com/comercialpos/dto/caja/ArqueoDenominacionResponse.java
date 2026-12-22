package com.comercialpos.dto.caja;

import com.comercialpos.domain.entity.ArqueoDenominacion;
import com.comercialpos.domain.entity.TipoMonedaArqueo;

import java.math.BigDecimal;

public record ArqueoDenominacionResponse(
        Long id,
        TipoMonedaArqueo tipoMoneda,
        BigDecimal valorDenominacion,
        int cantidad,
        BigDecimal subtotal
) {
    public static ArqueoDenominacionResponse fromEntity(ArqueoDenominacion entity) {
        return new ArqueoDenominacionResponse(
                entity.getId(),
                entity.getTipoMoneda(),
                entity.getValorDenominacion(),
                entity.getCantidad(),
                entity.getSubtotal()
        );
    }
}

