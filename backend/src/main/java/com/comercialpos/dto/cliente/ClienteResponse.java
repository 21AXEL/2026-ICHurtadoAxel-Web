package com.comercialpos.dto.cliente;

import com.comercialpos.domain.entity.Cliente;

import java.time.OffsetDateTime;

public record ClienteResponse(
        Long id,
        String identificacion,
        String nombreCompleto,
        String telefono,
        boolean esConsumidorFinal,
        OffsetDateTime creadoEn
) {
    public static ClienteResponse fromEntity(Cliente cliente) {
        return new ClienteResponse(
                cliente.getId(),
                cliente.getIdentificacion(),
                cliente.getNombreCompleto(),
                cliente.getTelefono(),
                cliente.isEsConsumidorFinal(),
                cliente.getCreadoEn()
        );
    }
}

