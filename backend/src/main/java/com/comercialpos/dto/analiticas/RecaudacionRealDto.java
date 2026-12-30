package com.comercialpos.dto.analiticas;

import java.math.BigDecimal;
import java.util.List;

/**
 * Recaudacion financiera real calculada exclusivamente desde movimientos_caja (tipo INGRESO).
 * No incluye fondo inicial de sesiones de caja ni vuelve a registrar cobros al entregar un Plan Separe.
 */
public record RecaudacionRealDto(
        BigDecimal cobrosVentasPresenciales,
        int cantidadCobrosVentas,
        BigDecimal abonosPlanSepare,
        int cantidadAbonosPlanSepare,
        BigDecimal totalCobrado,
        int totalOperacionesCobro,
        BigDecimal totalEfectivo,
        int cantidadEfectivo,
        BigDecimal totalTransferencias,
        int cantidadTransferencias,
        BigDecimal totalTarjetas,
        int cantidadTarjetas,
        BigDecimal egresosManualesEfectivo,
        List<DistribucionMedioPagoDto> distribucionMediosPago,
        String notaMetodologica
) {
}

