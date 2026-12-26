package com.comercialpos.dto.caja;

import java.math.BigDecimal;

public record ResumenFinancieroCajaResponse(
        BigDecimal montoInicial,
        BigDecimal totalVentasEfectivo,
        int cantidadVentasEfectivo,
        BigDecimal totalVentasTransferencia,
        int cantidadVentasTransferencia,
        BigDecimal totalVentasTarjeta,
        int cantidadVentasTarjeta,
        BigDecimal totalAbonosEfectivo,
        int cantidadAbonosEfectivo,
        BigDecimal totalAbonosTransferencia,
        int cantidadAbonosTransferencia,
        BigDecimal totalAbonosTarjeta,
        int cantidadAbonosTarjeta,
        BigDecimal totalEgresosEfectivo,
        int cantidadEgresosEfectivo,
        BigDecimal totalIngresosEfectivo,
        BigDecimal totalEfectivoEsperado,
        BigDecimal totalTransferencias,
        BigDecimal totalTarjetas,
        int cantidadMovimientos
) {
}

