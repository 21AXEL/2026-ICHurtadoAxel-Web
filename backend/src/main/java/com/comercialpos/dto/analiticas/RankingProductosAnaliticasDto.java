package com.comercialpos.dto.analiticas;

import java.math.BigDecimal;
import java.util.List;

/**
 * Ranking de productos y variantes comercializados en el periodo:
 * suma unicamente ventas presenciales + detalles de Plan Separe ENTREGADO (por fecha_entrega).
 * Nunca cuenta reservas activas ni doble conteo reserva+entrega.
 */
public record RankingProductosAnaliticasDto(
        int unidadesVentaDirectaTotal,
        int unidadesPlanSepareEntregadoTotal,
        int unidadesComercializadasTotal,
        List<ProductoRankingItemDto> porProducto,
        List<VarianteRankingItemDto> porVariante
) {
    public record ProductoRankingItemDto(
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

    public record VarianteRankingItemDto(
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
}

