package com.comercialpos.repository;

import com.comercialpos.domain.entity.AjusteInventario;
import com.comercialpos.domain.entity.TipoAjusteInventario;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface AjusteInventarioRepository extends JpaRepository<AjusteInventario, Long> {

    @EntityGraph(attributePaths = {"variante", "variante.producto", "variante.producto.categoria", "usuario"})
    List<AjusteInventario> findAllByOrderByFechaDescIdDesc();

    @EntityGraph(attributePaths = {"variante", "variante.producto", "variante.producto.categoria", "usuario"})
    List<AjusteInventario> findByTipoAjusteOrderByFechaDescIdDesc(TipoAjusteInventario tipoAjuste);

    @EntityGraph(attributePaths = {"variante", "variante.producto", "variante.producto.categoria", "usuario"})
    List<AjusteInventario> findByVarianteIdOrderByFechaDescIdDesc(Long varianteId);

    @EntityGraph(attributePaths = {"variante", "variante.producto", "variante.producto.categoria", "usuario"})
    List<AjusteInventario> findByVarianteIdAndTipoAjusteOrderByFechaDescIdDesc(
            Long varianteId,
            TipoAjusteInventario tipoAjuste
    );
}
