package com.comercialpos.dto.plansepare;

import com.comercialpos.domain.entity.AbonoPlanSepare;
import com.comercialpos.domain.entity.MedioPago;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

public record AbonoPlanSepareResponse(
        Long id,
        String numeroComprobante,
        Long planSepareId,
        Long sesionCajaId,
        Long usuarioId,
        String usuarioUsername,
        String usuarioNombre,
        BigDecimal monto,
        MedioPago medioPago,
        BigDecimal montoRecibido,
        BigDecimal vuelto,
        String referenciaPago,
        OffsetDateTime fecha,
        Long movimientoCajaId
) {
    public static AbonoPlanSepareResponse fromEntity(AbonoPlanSepare abono, Long movimientoCajaId) {
        return new AbonoPlanSepareResponse(
                abono.getId(),
                abono.getNumeroComprobante(),
                abono.getPlanSepare().getId(),
                abono.getSesionCaja().getId(),
                abono.getUsuario().getId(),
                abono.getUsuario().getUsername(),
                abono.getUsuario().getNombreCompleto(),
                abono.getMonto(),
                abono.getMedioPago(),
                abono.getMontoRecibido(),
                abono.getVuelto(),
                abono.getReferenciaPago(),
                abono.getFecha(),
                movimientoCajaId
        );
    }
}

