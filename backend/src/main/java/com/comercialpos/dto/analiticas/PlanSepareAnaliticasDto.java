package com.comercialpos.dto.analiticas;

import com.comercialpos.domain.entity.EstadoPlanSepare;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

public record PlanSepareAnaliticasDto(
        // Metricas del periodo consultado
        int apartadosCreadosPeriodo,
        BigDecimal valorApartadosCreadosPeriodo,
        int apartadosEntregadosPeriodo,
        BigDecimal valorMercanciaEntregadaPeriodo,
        int cantidadAbonosPeriodo,
        BigDecimal abonosRecibidosPeriodo,
        // Snapshot de estado ACTUAL en tiempo real (explicitamente separado del periodo)
        SnapshotActualPlanSepareDto snapshotActual
) {
    public record SnapshotActualPlanSepareDto(
            boolean esEstadoActual,
            OffsetDateTime fechaCorte,
            String etiquetaAlcance,
            int apartadosActivosActuales,
            int apartadosPagadosPendientesEntregaActuales,
            BigDecimal valorPagadosPendientesEntregaActual,
            BigDecimal saldoPendienteActivoActual,
            long unidadesReservadasActuales,
            AntiguedadActivosDto antiguedadActivosActual,
            List<EstadoPlanResumenDto> distribucionEstadosActuales
    ) {
    }

    public record AntiguedadActivosDto(
            BigDecimal promedioDiasAntiguedad,
            Integer maxDiasAntiguedad,
            int rango0a7Dias,
            int rango8a15Dias,
            int rango16a30Dias,
            int rangoMasDe30Dias,
            List<PlanActivoAntiguedadItemDto> masAntiguos
    ) {
    }

    public record PlanActivoAntiguedadItemDto(
            Long planId,
            String numeroComprobante,
            String clienteNombre,
            String clienteIdentificacion,
            OffsetDateTime fechaCreacion,
            long diasAntiguedad,
            BigDecimal total,
            BigDecimal totalAbonado,
            BigDecimal saldoPendiente
    ) {
    }

    public record EstadoPlanResumenDto(
            EstadoPlanSepare estado,
            String etiqueta,
            int cantidad,
            BigDecimal valorTotal,
            BigDecimal saldoPendiente
    ) {
    }
}

