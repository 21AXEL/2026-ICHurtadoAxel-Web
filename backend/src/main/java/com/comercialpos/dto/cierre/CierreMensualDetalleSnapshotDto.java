package com.comercialpos.dto.cierre;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

/**
 * Snapshot inmutable serializado en cierres_mensuales.resumen_detalle_json.
 * Conserva nombres historicos de empleados, productos, variantes, motivos de dano y cajas
 * para garantizar regeneracion identica del informe interno PDF sin depender de cambios futuros.
 */
public record CierreMensualDetalleSnapshotDto(
        String leyendaDocumentoInterno,
        String notaActividadComercial,
        String notaRecaudacion,
        String notaDanos,
        String estadoMetaTexto,
        List<CajeroSnapshotDto> cajeros,
        List<ProductoSnapshotDto> rankingProductos,
        List<VarianteSnapshotDto> rankingVariantes,
        List<BajaDanoSnapshotDto> detalleBajasDanos,
        List<SesionCajaSnapshotDto> sesionesCajaCerradas
) {
    public record CajeroSnapshotDto(
            Long usuarioId,
            String usuarioUsername,
            String usuarioNombre,
            String rol,
            int ventasPresencialesRegistradas,
            BigDecimal valorVentasRegistradas,
            BigDecimal ventasEfectivo,
            BigDecimal ventasTransferencia,
            BigDecimal ventasTarjeta,
            int cantidadAbonosCobrados,
            BigDecimal valorAbonosCobrados,
            int apartadosCreados,
            int entregasRealizadas,
            BigDecimal valorEntregasRealizadas,
            BigDecimal totalRecaudadoCajero,
            BigDecimal actividadComercialAtribuida
    ) {
    }

    public record ProductoSnapshotDto(
            Long productoId,
            String productoNombre,
            String categoriaNombre,
            int unidadesVentaDirecta,
            BigDecimal valorVentaDirecta,
            int unidadesPlanSepareEntregado,
            BigDecimal valorPlanSepareEntregado,
            int unidadesTotales,
            BigDecimal valorTotal
    ) {
    }

    public record VarianteSnapshotDto(
            Long varianteId,
            String sku,
            Long productoId,
            String productoNombre,
            String categoriaNombre,
            String atributo,
            int unidadesVentaDirecta,
            BigDecimal valorVentaDirecta,
            int unidadesPlanSepareEntregado,
            BigDecimal valorPlanSepareEntregado,
            int unidadesTotales,
            BigDecimal valorTotal
    ) {
    }

    public record BajaDanoSnapshotDto(
            Long ajusteId,
            OffsetDateTime fecha,
            String sku,
            String productoNombre,
            String categoriaNombre,
            String atributo,
            int unidades,
            String motivo,
            String responsableNombre,
            String responsableUsername
    ) {
    }

    public record SesionCajaSnapshotDto(
            Long sesionId,
            String usuarioNombre,
            String usuarioUsername,
            OffsetDateTime fechaApertura,
            OffsetDateTime fechaCierre,
            BigDecimal montoInicial,
            BigDecimal totalEfectivoEsperado,
            BigDecimal totalContadoEfectivo,
            BigDecimal diferenciaEfectivo,
            BigDecimal totalTransferencias,
            BigDecimal totalTarjetas
    ) {
    }
}

