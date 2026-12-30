package com.comercialpos.service;

import com.comercialpos.exception.BusinessConflictException;
import com.comercialpos.repository.CierreMensualRepository;
import org.springframework.stereotype.Component;

import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;

/**
 * Guardia transaccional de Nivel 0 (jerarquia global: Nivel 0 PERIODO_MENSUAL -> Nivel 1 SESION_CAJA
 * -> Nivel 2 PLAN_SEPARE -> Nivel 3 VARIANTE_PRODUCTO).
 * Coordina escrituras operativas (bloqueo compartido) frente a confirmaciones de cierre mensual
 * (bloqueo exclusivo) e impide modificaciones sobre meses ya cerrados (PD-08).
 */
@Component
public class PeriodoMensualGuard {

    public static final ZoneId ZONA_ECUADOR = ZoneId.of("America/Guayaquil");

    private final CierreMensualRepository cierreMensualRepository;

    public PeriodoMensualGuard(CierreMensualRepository cierreMensualRepository) {
        this.cierreMensualRepository = cierreMensualRepository;
    }

    public static int toPeriodoKey(int anio, int mes) {
        return anio * 100 + mes;
    }

    public void protegerEscrituraPeriodoActual() {
        YearMonth actual = YearMonth.now(ZONA_ECUADOR);
        protegerEscrituraPeriodo(actual.getYear(), actual.getMonthValue());
    }

    public void protegerEscrituraPeriodo(int anio, int mes) {
        int periodoKey = toPeriodoKey(anio, mes);
        cierreMensualRepository.acquireSharedPeriodLock(periodoKey);
        if (cierreMensualRepository.existsByAnioAndMes((short) anio, (short) mes)) {
            throw new BusinessConflictException(
                    String.format(
                            "El período %04d-%02d ya tiene un cierre mensual definitivo y no admite nuevas operaciones ni modificaciones.",
                            anio,
                            mes
                    )
            );
        }
    }

    public void protegerEscrituraParaFecha(OffsetDateTime fechaServidor) {
        YearMonth ym = YearMonth.from(fechaServidor.atZoneSameInstant(ZONA_ECUADOR));
        protegerEscrituraPeriodo(ym.getYear(), ym.getMonthValue());
    }

    /**
     * Cuando una operacion involucra dos meses (ej. cierre de caja abierta el mes anterior),
     * adquiere bloqueos compartidos en orden estricto ascendente (anio, mes) para evitar deadlocks.
     */
    public void protegerEscrituraPeriodosOrdenados(YearMonth... periodos) {
        List<YearMonth> ordenados = Arrays.stream(periodos)
                .filter(p -> p != null)
                .distinct()
                .sorted(Comparator.naturalOrder())
                .toList();
        for (YearMonth ym : ordenados) {
            protegerEscrituraPeriodo(ym.getYear(), ym.getMonthValue());
        }
    }

    public void adquirirBloqueoExclusivoParaCierre(int anio, int mes) {
        cierreMensualRepository.acquireExclusivePeriodLock(toPeriodoKey(anio, mes));
    }
}

