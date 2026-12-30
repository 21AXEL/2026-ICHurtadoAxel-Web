package com.comercialpos.repository;

import com.comercialpos.domain.entity.MovimientoCaja;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

public interface MovimientoCajaRepository extends JpaRepository<MovimientoCaja, Long> {

    Optional<MovimientoCaja> findByVentaId(Long ventaId);

    List<MovimientoCaja> findByVentaIdIn(Collection<Long> ventaIds);

    Optional<MovimientoCaja> findByAbonoPlanSepareId(Long abonoPlanSepareId);

    List<MovimientoCaja> findByAbonoPlanSepareIdIn(Collection<Long> abonoPlanSepareIds);

    List<MovimientoCaja> findBySesionCajaIdOrderByFechaAscIdAsc(Long sesionCajaId);

    List<MovimientoCaja> findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(
            OffsetDateTime desde,
            OffsetDateTime hastaExclusivo
    );
}
