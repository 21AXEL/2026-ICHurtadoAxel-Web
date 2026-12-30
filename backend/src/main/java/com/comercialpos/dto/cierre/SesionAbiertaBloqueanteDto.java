package com.comercialpos.dto.cierre;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

public record SesionAbiertaBloqueanteDto(
        Long sesionId,
        Long usuarioId,
        String usuarioUsername,
        String usuarioNombre,
        OffsetDateTime fechaApertura,
        BigDecimal montoInicial
) {
}

