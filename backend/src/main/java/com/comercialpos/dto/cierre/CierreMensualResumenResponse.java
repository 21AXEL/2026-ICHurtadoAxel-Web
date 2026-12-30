package com.comercialpos.dto.cierre;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

public record CierreMensualResumenResponse(
        Long id,
        String numeroInforme,
        int anio,
        int mes,
        String periodoEtiqueta,
        String usuarioCierreNombre,
        OffsetDateTime fechaCierre,
        int cantidadVentas,
        BigDecimal totalVentas,
        int cantidadPlanesEntregados,
        BigDecimal totalPlanesEntregados,
        BigDecimal actividadComercialCompletada,
        BigDecimal totalAbonos,
        BigDecimal totalRecaudado,
        int sesionesCajaCerradas,
        BigDecimal diferenciaArqueosAcumulada,
        int unidadesBajasDano,
        boolean metaConfigurada,
        BigDecimal metaMensualObjetivo,
        BigDecimal porcentajeCumplimientoMeta
) {
}

