package com.comercialpos.dto.analiticas;

import java.math.BigDecimal;

/**
 * Actividad comercial operativa completada del periodo:
 * actividadComercialCompletada = ventasPresencialesTotal + planSepareEntregadosTotal.
 * Nunca incluye planes ACTIVO o PAGADO sin entrega ni vuelve a sumar abonos.
 */
public record ActividadComercialDto(
        BigDecimal ventasPresencialesTotal,
        int cantidadVentasPresenciales,
        BigDecimal planSepareEntregadosTotal,
        int cantidadPlanesSepareEntregados,
        BigDecimal actividadComercialCompletada,
        int totalOperacionesCompletadas,
        BigDecimal ticketPromedioCompletado,
        String notaMetodologica
) {
}

