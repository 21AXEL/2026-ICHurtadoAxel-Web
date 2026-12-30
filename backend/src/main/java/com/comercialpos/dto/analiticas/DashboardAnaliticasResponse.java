package com.comercialpos.dto.analiticas;

import com.comercialpos.dto.meta.ProgresoMetaMensualResponse;

import java.util.List;

public record DashboardAnaliticasResponse(
        PeriodoAnaliticasDto periodo,
        ActividadComercialDto actividadComercial,
        ComparacionPeriodoDto comparacionPeriodoAnterior,
        RecaudacionRealDto recaudacion,
        PlanSepareAnaliticasDto planSepare,
        ProgresoMetaMensualResponse metaMensual,
        List<PuntoEvolucionPeriodoDto> evolucionDiaria,
        List<PuntoEvolucionPeriodoDto> evolucionMensual,
        RankingProductosAnaliticasDto rankingProductos,
        List<DesempenoCajeroDto> desempenoCajeros,
        PerdidasDanosAnaliticasDto perdidasDanos
) {
}

