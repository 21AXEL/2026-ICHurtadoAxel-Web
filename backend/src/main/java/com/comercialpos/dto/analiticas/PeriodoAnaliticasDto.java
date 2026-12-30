package com.comercialpos.dto.analiticas;

import java.time.LocalDate;

public record PeriodoAnaliticasDto(
        LocalDate fechaInicio,
        LocalDate fechaFin,
        String etiqueta,
        long diasPeriodo,
        boolean esMesCalendario,
        int anioReferencia,
        int mesReferencia
) {
}

