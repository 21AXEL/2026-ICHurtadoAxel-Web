package com.comercialpos.dto.cierre;

public record ValidacionCierreItemDto(
        String codigo,
        String titulo,
        String estado,
        boolean bloqueante,
        String mensaje
) {
}

