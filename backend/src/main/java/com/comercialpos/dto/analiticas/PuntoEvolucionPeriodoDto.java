package com.comercialpos.dto.analiticas;

import java.math.BigDecimal;

public record PuntoEvolucionPeriodoDto(
        String clave,
        String etiqueta,
        BigDecimal ventasPresenciales,
        BigDecimal planSepareEntregados,
        BigDecimal actividadComercialCompletada,
        BigDecimal cobrosVentas,
        BigDecimal abonosPlanSepare,
        BigDecimal totalRecaudado
) {
}

