package com.comercialpos.repository;

import com.comercialpos.domain.entity.Venta;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;

public interface VentaRepository extends JpaRepository<Venta, Long> {

    @Query(value = "SELECT nextval('seq_comprobante_venta')", nativeQuery = true)
    long nextComprobanteSequence();

    @EntityGraph(attributePaths = {"usuario", "sesionCaja", "cliente"})
    List<Venta> findByUsuarioIdOrderByFechaDescIdDesc(Long usuarioId);

    @EntityGraph(attributePaths = {"usuario", "sesionCaja", "cliente"})
    List<Venta> findBySesionCajaIdOrderByFechaDescIdDesc(Long sesionCajaId);

    @EntityGraph(attributePaths = {"usuario", "sesionCaja", "cliente"})
    List<Venta> findAllByOrderByFechaDescIdDesc();

    @EntityGraph(attributePaths = {"usuario", "sesionCaja", "cliente"})
    List<Venta> findByUsuarioIdAndSesionCajaIdOrderByFechaDescIdDesc(Long usuarioId, Long sesionCajaId);

    @EntityGraph(attributePaths = {"usuario", "sesionCaja", "cliente"})
    Optional<Venta> findWithRelacionesById(Long id);

    @EntityGraph(attributePaths = {"usuario", "sesionCaja", "cliente"})
    Optional<Venta> findWithRelacionesByUsuarioIdAndIdempotencyKey(Long usuarioId, String idempotencyKey);

    @EntityGraph(attributePaths = {"usuario", "cliente"})
    List<Venta> findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(
            OffsetDateTime desde,
            OffsetDateTime hastaExclusivo
    );
}

