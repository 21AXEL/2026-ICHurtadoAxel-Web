package com.comercialpos.repository;

import com.comercialpos.domain.entity.EstadoSesionCaja;
import com.comercialpos.domain.entity.SesionCaja;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;

public interface SesionCajaRepository extends JpaRepository<SesionCaja, Long> {

    boolean existsByUsuarioIdAndEstado(Long usuarioId, EstadoSesionCaja estado);

    @EntityGraph(attributePaths = {"usuario"})
    Optional<SesionCaja> findFirstByUsuarioIdAndEstadoOrderByFechaAperturaDescIdDesc(
            Long usuarioId,
            EstadoSesionCaja estado
    );

    @EntityGraph(attributePaths = {"usuario"})
    List<SesionCaja> findByUsuarioIdOrderByFechaAperturaDescIdDesc(Long usuarioId);

    @EntityGraph(attributePaths = {"usuario"})
    List<SesionCaja> findAllByOrderByFechaAperturaDescIdDesc();

    @EntityGraph(attributePaths = {"usuario"})
    List<SesionCaja> findByEstadoOrderByFechaAperturaDescIdDesc(EstadoSesionCaja estado);

    @EntityGraph(attributePaths = {"usuario"})
    List<SesionCaja> findByUsuarioIdAndEstadoOrderByFechaAperturaDescIdDesc(
            Long usuarioId,
            EstadoSesionCaja estado
    );

    @EntityGraph(attributePaths = {"usuario"})
    Optional<SesionCaja> findWithUsuarioById(Long id);

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT s FROM SesionCaja s JOIN FETCH s.usuario WHERE s.usuario.id = :usuarioId AND s.estado = com.comercialpos.domain.entity.EstadoSesionCaja.ABIERTA")
    Optional<SesionCaja> findOpenByUsuarioIdForUpdate(@Param("usuarioId") Long usuarioId);

    @EntityGraph(attributePaths = {"usuario"})
    List<SesionCaja> findByEstadoAndFechaAperturaGreaterThanEqualAndFechaAperturaLessThanOrderByFechaAperturaAscIdAsc(
            EstadoSesionCaja estado,
            OffsetDateTime desde,
            OffsetDateTime hastaExclusivo
    );

    @EntityGraph(attributePaths = {"usuario"})
    @Query("""
            SELECT DISTINCT s FROM SesionCaja s
            WHERE s.estado = com.comercialpos.domain.entity.EstadoSesionCaja.ABIERTA
              AND (
                   (s.fechaApertura >= :desde AND s.fechaApertura < :hastaExclusivo)
                OR EXISTS (
                    SELECT 1 FROM MovimientoCaja m
                    WHERE m.sesionCaja.id = s.id
                      AND m.fecha >= :desde
                      AND m.fecha < :hastaExclusivo
                )
              )
            ORDER BY s.fechaApertura ASC, s.id ASC
            """)
    List<SesionCaja> findAbiertasQueAfectanPeriodo(
            @Param("desde") OffsetDateTime desde,
            @Param("hastaExclusivo") OffsetDateTime hastaExclusivo
    );

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("""
            SELECT s FROM SesionCaja s
            WHERE s.estado = com.comercialpos.domain.entity.EstadoSesionCaja.ABIERTA
              AND (
                   (s.fechaApertura >= :desde AND s.fechaApertura < :hastaExclusivo)
                OR EXISTS (
                    SELECT 1 FROM MovimientoCaja m
                    WHERE m.sesionCaja.id = s.id
                      AND m.fecha >= :desde
                      AND m.fecha < :hastaExclusivo
                )
              )
            ORDER BY s.id ASC
            """)
    List<SesionCaja> findAbiertasQueAfectanPeriodoForUpdate(
            @Param("desde") OffsetDateTime desde,
            @Param("hastaExclusivo") OffsetDateTime hastaExclusivo
    );

    @EntityGraph(attributePaths = {"usuario"})
    List<SesionCaja> findByFechaAperturaGreaterThanEqualAndFechaAperturaLessThanOrderByFechaAperturaAscIdAsc(
            OffsetDateTime desde,
            OffsetDateTime hastaExclusivo
    );
}

