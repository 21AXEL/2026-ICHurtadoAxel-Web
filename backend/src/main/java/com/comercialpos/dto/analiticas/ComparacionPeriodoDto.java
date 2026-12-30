package com.comercialpos.dto.analiticas;

import java.math.BigDecimal;
import java.time.LocalDate;

public record ComparacionPeriodoDto(
        LocalDate periodoAnteriorInicio,
        LocalDate periodoAnteriorFin,
        String periodoAnteriorEtiqueta,
        BigDecimal ventasPresencialesAnterior,
        BigDecimal planSepareEntregadosAnterior,
        BigDecimal actividadComercialAnterior,
        BigDecimal variacionActividadMonto,
        BigDecimal variacionActividadPorcentaje,
        BigDecimal recaudacionAnterior,
        BigDecimal variacionRecaudacionMonto,
        BigDecimal variacionRecaudacionPorcentaje
) {
}

