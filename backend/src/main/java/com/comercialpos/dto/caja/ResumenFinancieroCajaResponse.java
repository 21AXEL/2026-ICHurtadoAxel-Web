package com.comercialpos.dto.caja;

import java.math.BigDecimal;

public record ResumenFinancieroCajaResponse(
        BigDecimal montoInicial,
        BigDecimal totalVentasEfectivo,
        int cantidadVentasEfectivo,
        BigDecimal totalVentasTransferencia,
        int cantidadVentasTransferencia,
        BigDecimal totalAbonosEfectivo,
        int cantidadAbonosEfectivo,
        BigDecimal totalAbonosTransferencia,
        int cantidadAbonosTransferencia,
        BigDecimal totalEgresosEfectivo,
        int cantidadEgresosEfectivo,
        BigDecimal totalIngresosEfectivo,
        BigDecimal totalEfectivoEsperado,
        BigDecimal totalTransferencias,
        int cantidadMovimientos
) {
}

