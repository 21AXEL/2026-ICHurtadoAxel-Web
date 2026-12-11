package com.comercialpos.repository;

import com.comercialpos.domain.entity.VarianteProducto;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface VarianteProductoRepository extends JpaRepository<VarianteProducto, Long> {

    boolean existsBySkuIgnoreCase(String sku);

    boolean existsBySkuIgnoreCaseAndIdNot(String sku, Long id);

    @EntityGraph(attributePaths = {"producto", "producto.categoria"})
    List<VarianteProducto> findAllByOrderByIdAsc();

    @EntityGraph(attributePaths = {"producto", "producto.categoria"})
    List<VarianteProducto> findByProductoIdOrderByIdAsc(Long productoId);

    @EntityGraph(attributePaths = {"producto", "producto.categoria"})
    Optional<VarianteProducto> findWithProductoById(Long id);
}

