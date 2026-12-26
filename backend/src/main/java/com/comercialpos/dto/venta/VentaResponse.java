package com.comercialpos.dto.venta;

import com.comercialpos.domain.entity.DetalleVenta;
import com.comercialpos.domain.entity.MedioPago;
import com.comercialpos.domain.entity.Venta;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;

public record VentaResponse(
        Long id,
        String numeroComprobante,
        Long sesionCajaId,
        Long usuarioId,
        String usuarioUsername,
        String usuarioNombre,
        Long clienteId,
        String clienteIdentificacion,
        String clienteNombre,
        String clienteTelefono,
        boolean clienteEsConsumidorFinal,
        OffsetDateTime fecha,
        BigDecimal total,
        MedioPago medioPago,
        BigDecimal montoRecibido,
        BigDecimal vuelto,
        String referenciaPago,
        Long movimientoCajaId,
        List<DetalleVentaResponse> detalles
) {
    public static VentaResponse fromEntities(
            Venta venta,
            List<DetalleVenta> detalles,
            Long movimientoCajaId
    ) {
        return new VentaResponse(
                venta.getId(),
                venta.getNumeroComprobante(),
                venta.getSesionCaja().getId(),
                venta.getUsuario().getId(),
                venta.getUsuario().getUsername(),
                venta.getUsuario().getNombreCompleto(),
                venta.getCliente().getId(),
                venta.getCliente().getIdentificacion(),
                venta.getCliente().getNombreCompleto(),
                venta.getCliente().getTelefono(),
                venta.getCliente().isEsConsumidorFinal(),
                venta.getFecha(),
                venta.getTotal(),
                venta.getMedioPago(),
                venta.getMontoRecibido(),
                venta.getVuelto(),
                venta.getReferenciaPago(),
                movimientoCajaId,
                detalles.stream().map(DetalleVentaResponse::fromEntity).toList()
        );
    }
}
