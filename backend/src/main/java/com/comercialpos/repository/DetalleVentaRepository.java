package com.comercialpos.repository;

import com.comercialpos.domain.entity.DetalleVenta;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;

public interface DetalleVentaRepository extends JpaRepository<DetalleVenta, Long> {

    @EntityGraph(attributePaths = {"variante", "variante.producto", "variante.producto.categoria"})
    List<DetalleVenta> findByVentaIdOrderByIdAsc(Long ventaId);

    @EntityGraph(attributePaths = {"variante", "variante.producto", "variante.producto.categoria"})
    List<DetalleVenta> findByVentaIdInOrderByVentaIdAscIdAsc(Collection<Long> ventaIds);
}

