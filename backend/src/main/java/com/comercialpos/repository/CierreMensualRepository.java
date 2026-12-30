package com.comercialpos.repository;

import com.comercialpos.domain.entity.CierreMensual;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface CierreMensualRepository extends JpaRepository<CierreMensual, Long> {

    int ADVISORY_LOCK_NAMESPACE = 77001;

    @Query(value = "SELECT nextval('seq_cierre_mensual')", nativeQuery = true)
    long nextInformeSequence();

    /**
     * Bloqueo consultivo transaccional EXCLUSIVO (Nivel 0) para confirmar un cierre mensual.
     * Espera a escrituras compartidas en vuelo sobre el periodo y bloquea nuevas escrituras
     * hasta que el cierre haga commit.
     */
    @Query(value = "SELECT pg_advisory_xact_lock(77001, :periodoKey)", nativeQuery = true)
    void acquireExclusivePeriodLock(@Param("periodoKey") int periodoKey);

    /**
     * Bloqueo consultivo transaccional COMPARTIDO (Nivel 0) adquirido por operaciones de escritura
     * (ventas, abonos, caja, entregas, inventario, metas) para coordinarse con cierres mensuales
     * sin bloquear operaciones operativas entre si.
     */
    @Query(value = "SELECT pg_advisory_xact_lock_shared(77001, :periodoKey)", nativeQuery = true)
    void acquireSharedPeriodLock(@Param("periodoKey") int periodoKey);

    boolean existsByAnioAndMes(Short anio, Short mes);

    @EntityGraph(attributePaths = {"usuarioCierre"})
    Optional<CierreMensual> findWithUsuarioById(Long id);

    @EntityGraph(attributePaths = {"usuarioCierre"})
    Optional<CierreMensual> findByAnioAndMes(Short anio, Short mes);

    @EntityGraph(attributePaths = {"usuarioCierre"})
    List<CierreMensual> findByAnioOrderByMesDesc(Short anio);

    @EntityGraph(attributePaths = {"usuarioCierre"})
    List<CierreMensual> findAllByOrderByAnioDescMesDesc();
}

