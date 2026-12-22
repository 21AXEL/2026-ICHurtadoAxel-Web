package com.comercialpos.domain.entity;

import java.math.BigDecimal;

public enum EstadoCuadreCaja {
    CUADRADA,
    FALTANTE,
    SOBRANTE;

    public static EstadoCuadreCaja fromDiferencia(BigDecimal diferencia) {
        if (diferencia == null) {
            return null;
        }
        int cmp = diferencia.compareTo(BigDecimal.ZERO);
        if (cmp == 0) {
            return CUADRADA;
        }
        return cmp < 0 ? FALTANTE : SOBRANTE;
    }
}

