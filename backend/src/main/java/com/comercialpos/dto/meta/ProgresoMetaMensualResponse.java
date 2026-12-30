package com.comercialpos.dto.meta;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

/**
 * Progreso de una meta mensual basado en la actividad comercial completada del mes:
 * actividadComercialCompletada = ventasPresencialesMes + planSepareEntregadosMes.
 * Sin meta configurada: metaConfigurada = false, montoObjetivo = null,
 * porcentajeCumplimiento = null y estadoTexto = "Sin meta configurada" (nunca 0% ficticio).
 */
public record ProgresoMetaMensualResponse(
        Long id,
        int anio,
        int mes,
        String periodoEtiqueta,
        boolean metaConfigurada,
        BigDecimal montoObjetivo,
        BigDecimal ventasPresencialesMes,
        BigDecimal planSepareEntregadosMes,
        BigDecimal actividadComercialCompletada,
        BigDecimal porcentajeCumplimiento,
        BigDecimal montoRestante,
        boolean metaCumplida,
        String estadoTexto,
        Long usuarioResponsableId,
        String usuarioResponsableNombre,
        OffsetDateTime actualizadoEn
) {
}

