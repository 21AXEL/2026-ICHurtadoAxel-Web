package com.comercialpos.dto.analiticas;

import com.comercialpos.domain.entity.RolUsuario;

import java.math.BigDecimal;

/**
 * Desempeno operativo por empleado atribuyendo cada operacion a su responsable real en PostgreSQL:
 * ventas -> ventas.usuario_id; abonos -> abonos_plan_separe.usuario_id;
 * apartados creados -> planes_separe.usuario_creacion_id; entregas -> planes_separe.usuario_entrega_id.
 */
public record DesempenoCajeroDto(
        Long usuarioId,
        String usuarioUsername,
        String usuarioNombre,
        RolUsuario rol,
        int ventasPresencialesRegistradas,
        BigDecimal valorVentasRegistradas,
        int cantidadAbonosCobrados,
        BigDecimal valorAbonosCobrados,
        int apartadosCreados,
        BigDecimal valorApartadosCreados,
        int entregasRealizadas,
        BigDecimal valorEntregasRealizadas,
        BigDecimal totalRecaudadoCajero,
        BigDecimal actividadComercialAtribuida
) {
}

