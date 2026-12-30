package com.comercialpos.dto.analiticas;

import java.util.List;

/**
 * Perdidas de inventario por bajas por danos en el periodo (PD-07):
 * se reportan unidades fisicas y motivos sin asignar valoracion monetaria ficticia a precio de venta.
 */
public record PerdidasDanosAnaliticasDto(
        int totalRegistrosBaja,
        int totalUnidadesDanadas,
        String notaMetodologica,
        List<DanoVarianteResumenDto> porVariante
) {
    public record DanoVarianteResumenDto(
            Long varianteId,
            String sku,
            String productoNombre,
            String categoriaNombre,
            String atributo,
            int unidadesDanadas,
            int registros
    ) {
    }
}

