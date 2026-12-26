package com.comercialpos.dto.caja;

import com.comercialpos.domain.entity.EstadoCuadreCaja;
import com.comercialpos.domain.entity.EstadoSesionCaja;
import com.comercialpos.domain.entity.SesionCaja;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

public record SesionCajaResponse(
        Long id,
        Long usuarioId,
        String usuarioUsername,
        String usuarioNombre,
        OffsetDateTime fechaApertura,
        OffsetDateTime fechaCierre,
        BigDecimal montoInicial,
        EstadoSesionCaja estado,
        BigDecimal totalEfectivoEsperado,
        BigDecimal totalContadoEfectivo,
        BigDecimal diferenciaEfectivo,
        EstadoCuadreCaja resultadoCuadre,
        BigDecimal totalTransferencias,
        BigDecimal totalTarjetas,
        String observacionCierre
) {
    public static SesionCajaResponse fromEntity(SesionCaja sesion) {
        EstadoCuadreCaja cuadre = sesion.getEstado() == EstadoSesionCaja.CERRADA
                ? EstadoCuadreCaja.fromDiferencia(sesion.getDiferenciaEfectivo())
                : null;
        return new SesionCajaResponse(
                sesion.getId(),
                sesion.getUsuario().getId(),
                sesion.getUsuario().getUsername(),
                sesion.getUsuario().getNombreCompleto(),
                sesion.getFechaApertura(),
                sesion.getFechaCierre(),
                sesion.getMontoInicial(),
                sesion.getEstado(),
                sesion.getTotalEfectivoEsperado(),
                sesion.getTotalContadoEfectivo(),
                sesion.getDiferenciaEfectivo(),
                cuadre,
                sesion.getTotalTransferencias(),
                sesion.getTotalTarjetas(),
                sesion.getObservacionCierre()
        );
    }
}
