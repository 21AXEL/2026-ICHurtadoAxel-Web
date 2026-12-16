package com.comercialpos.dto.caja;

public record EstadoCajaActualResponse(
        boolean tieneCajaAbierta,
        SesionCajaResponse sesion
) {
    public static EstadoCajaActualResponse cerrada() {
        return new EstadoCajaActualResponse(false, null);
    }

    public static EstadoCajaActualResponse abierta(SesionCajaResponse sesion) {
        return new EstadoCajaActualResponse(true, sesion);
    }
}

