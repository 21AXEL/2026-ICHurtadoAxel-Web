package com.comercialpos.repository;

import com.comercialpos.domain.entity.DetallePlanSepare;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;

public interface DetallePlanSepareRepository extends JpaRepository<DetallePlanSepare, Long> {

    @EntityGraph(attributePaths = {"variante", "variante.producto", "variante.producto.categoria"})
    List<DetallePlanSepare> findByPlanSepareIdOrderByIdAsc(Long planSepareId);

    @EntityGraph(attributePaths = {"variante", "variante.producto", "variante.producto.categoria"})
    List<DetallePlanSepare> findByPlanSepareIdInOrderByPlanSepareIdAscIdAsc(Collection<Long> planIds);
}

