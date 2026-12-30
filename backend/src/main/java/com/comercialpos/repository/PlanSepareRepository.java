package com.comercialpos.repository;

import com.comercialpos.domain.entity.EstadoPlanSepare;
import com.comercialpos.domain.entity.PlanSepare;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;

public interface PlanSepareRepository extends JpaRepository<PlanSepare, Long> {

    @Query(value = "SELECT nextval('seq_comprobante_plan_separe')", nativeQuery = true)
    long nextComprobanteSequence();

    /**
     * Bloquea exclusivamente la fila de planes_separe (Nivel 2 de la jerarquia global de bloqueos),
     * sin bloquear filas en clientes ni usuarios.
     */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT p FROM PlanSepare p WHERE p.id = :id")
    Optional<PlanSepare> findByIdForUpdate(@Param("id") Long id);

    @EntityGraph(attributePaths = {"cliente", "usuarioCreacion", "usuarioEntrega"})
    Optional<PlanSepare> findWithRelacionesById(Long id);

    @EntityGraph(attributePaths = {"cliente", "usuarioCreacion", "usuarioEntrega"})
    Optional<PlanSepare> findWithRelacionesByUsuarioCreacionIdAndIdempotencyKey(
            Long usuarioCreacionId,
            String idempotencyKey
    );

    @EntityGraph(attributePaths = {"cliente", "usuarioCreacion", "usuarioEntrega"})
    List<PlanSepare> findAllByOrderByFechaCreacionDescIdDesc();

    @EntityGraph(attributePaths = {"cliente", "usuarioCreacion", "usuarioEntrega"})
    List<PlanSepare> findByEstadoOrderByFechaCreacionDescIdDesc(EstadoPlanSepare estado);

    @EntityGraph(attributePaths = {"cliente", "usuarioCreacion", "usuarioEntrega"})
    List<PlanSepare> findByClienteIdOrderByFechaCreacionDescIdDesc(Long clienteId);

    @EntityGraph(attributePaths = {"cliente", "usuarioCreacion", "usuarioEntrega"})
    List<PlanSepare> findByClienteIdAndEstadoOrderByFechaCreacionDescIdDesc(
            Long clienteId,
            EstadoPlanSepare estado
    );

    @EntityGraph(attributePaths = {"cliente", "usuarioCreacion", "usuarioEntrega"})
    @Query("""
            SELECT p FROM PlanSepare p
            JOIN p.cliente c
            WHERE LOWER(c.identificacion) LIKE :patron ESCAPE '\\'
               OR LOWER(c.nombreCompleto) LIKE :patron ESCAPE '\\'
               OR LOWER(p.numeroComprobante) LIKE :patron ESCAPE '\\'
            ORDER BY p.fechaCreacion DESC, p.id DESC
            """)
    List<PlanSepare> buscarPorPatron(@Param("patron") String patron);

    @EntityGraph(attributePaths = {"cliente", "usuarioCreacion", "usuarioEntrega"})
    List<PlanSepare> findByFechaCreacionGreaterThanEqualAndFechaCreacionLessThanOrderByFechaCreacionAscIdAsc(
            OffsetDateTime desde,
            OffsetDateTime hastaExclusivo
    );

    @EntityGraph(attributePaths = {"cliente", "usuarioCreacion", "usuarioEntrega"})
    List<PlanSepare> findByEstadoAndFechaEntregaGreaterThanEqualAndFechaEntregaLessThanOrderByFechaEntregaAscIdAsc(
            EstadoPlanSepare estado,
            OffsetDateTime desde,
            OffsetDateTime hastaExclusivo
    );

    @EntityGraph(attributePaths = {"cliente", "usuarioCreacion", "usuarioEntrega"})
    List<PlanSepare> findByEstadoOrderByFechaCreacionAscIdAsc(EstadoPlanSepare estado);
}
