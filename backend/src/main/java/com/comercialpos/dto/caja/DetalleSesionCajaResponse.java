package com.comercialpos.dto.caja;

import com.comercialpos.domain.entity.EstadoCuadreCaja;

import java.util.List;

public record DetalleSesionCajaResponse(
        SesionCajaResponse sesion,
        ResumenFinancieroCajaResponse resumenFinanciero,
        EstadoCuadreCaja resultadoCuadre,
        List<ArqueoDenominacionResponse> arqueoDenominaciones
) {
}

