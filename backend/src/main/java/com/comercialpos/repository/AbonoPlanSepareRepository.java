package com.comercialpos.repository;

import com.comercialpos.domain.entity.AbonoPlanSepare;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface AbonoPlanSepareRepository extends JpaRepository<AbonoPlanSepare, Long> {

    @Query(value = "SELECT nextval('seq_comprobante_abono')", nativeQuery = true)
    long nextComprobanteSequence();

    @EntityGraph(attributePaths = {"usuario", "sesionCaja"})
    List<AbonoPlanSepare> findByPlanSepareIdOrderByFechaAscIdAsc(Long planSepareId);

    @EntityGraph(attributePaths = {"usuario", "sesionCaja"})
    List<AbonoPlanSepare> findByPlanSepareIdInOrderByPlanSepareIdAscFechaAscIdAsc(Collection<Long> planIds);

    @EntityGraph(attributePaths = {"planSepare", "planSepare.cliente", "planSepare.usuarioCreacion", "planSepare.usuarioEntrega", "usuario", "sesionCaja"})
    Optional<AbonoPlanSepare> findWithRelacionesByUsuarioIdAndIdempotencyKey(
            Long usuarioId,
            String idempotencyKey
    );

    @EntityGraph(attributePaths = {"planSepare", "usuario", "sesionCaja"})
    List<AbonoPlanSepare> findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(
            OffsetDateTime desde,
            OffsetDateTime hastaExclusivo
    );
}

