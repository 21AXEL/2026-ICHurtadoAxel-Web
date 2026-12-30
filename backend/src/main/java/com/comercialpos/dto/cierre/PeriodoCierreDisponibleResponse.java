package com.comercialpos.dto.cierre;

import java.time.OffsetDateTime;

public record PeriodoCierreDisponibleResponse(
        int anio,
        int mes,
        String etiqueta,
        String estadoCierre,
        boolean mesFinalizado,
        boolean cerrable,
        Long cierreId,
        String numeroInforme,
        OffsetDateTime fechaCierre,
        int sesionesAbiertasPendientes,
        boolean tieneOperaciones
) {
}

