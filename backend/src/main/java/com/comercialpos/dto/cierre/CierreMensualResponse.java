package com.comercialpos.dto.cierre;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

public record CierreMensualResponse(
        Long id,
        String numeroInforme,
        int anio,
        int mes,
        String periodoEtiqueta,
        String zonaHoraria,
        Long usuarioCierreId,
        String usuarioCierreUsername,
        String usuarioCierreNombre,
        OffsetDateTime fechaCierre,
        // 1. Actividad comercial completada
        int cantidadVentas,
        BigDecimal totalVentas,
        int cantidadPlanesEntregados,
        BigDecimal totalPlanesEntregados,
        BigDecimal actividadComercialCompletada,
        int totalOperacionesCompletadas,
        // 2. Recaudacion real (3 medios de pago)
        BigDecimal totalVentasEfectivo,
        BigDecimal totalVentasTransferencia,
        BigDecimal totalVentasTarjeta,
        int cantidadAbonos,
        BigDecimal totalAbonos,
        BigDecimal totalAbonosEfectivo,
        BigDecimal totalAbonosTransferencia,
        BigDecimal totalAbonosTarjeta,
        BigDecimal totalRecaudado,
        BigDecimal totalRecaudadoEfectivo,
        BigDecimal totalRecaudadoTransferencia,
        BigDecimal totalRecaudadoTarjeta,
        BigDecimal totalEgresosEfectivo,
        // 3. Plan Separe periodo
        int planesCreadosPeriodo,
        BigDecimal valorPlanesCreadosPeriodo,
        // 4. Unidades comercializadas
        int unidadesVentaDirecta,
        int unidadesPlanSepareEntregado,
        int unidadesComercializadasTotal,
        // 5. Sesiones de caja cerradas
        int sesionesCajaCerradas,
        BigDecimal diferenciaArqueosAcumulada,
        // 6. Inventario y bajas por danos (PD-07)
        int unidadesEntradasInventario,
        int unidadesCorreccionesNetas,
        int unidadesBajasDano,
        // 7. Meta mensual congelada (PD-09)
        boolean metaConfigurada,
        BigDecimal metaMensualObjetivo,
        BigDecimal porcentajeCumplimientoMeta,
        // 8. Observacion y detalle inmutable listo para UI y PDF
        String observacion,
        CierreMensualDetalleSnapshotDto detalleSnapshot
) {
}

