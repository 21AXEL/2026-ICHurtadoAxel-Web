package com.comercialpos.dto.cierre;

import java.util.List;

public record PrevisualizacionCierreMensualResponse(
        int anio,
        int mes,
        String periodoEtiqueta,
        String zonaHoraria,
        boolean yaCerrado,
        Long cierreExistenteId,
        String numeroInformeExistente,
        boolean puedeCerrar,
        List<ValidacionCierreItemDto> validaciones,
        List<SesionAbiertaBloqueanteDto> sesionesAbiertasBloqueantes,
        CierreMensualResponse resumenConsolidado
) {
}

