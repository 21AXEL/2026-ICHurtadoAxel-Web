package com.comercialpos.repository;

import com.comercialpos.domain.entity.VarianteProducto;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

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

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT v FROM VarianteProducto v JOIN FETCH v.producto p JOIN FETCH p.categoria WHERE v.id = :id")
    Optional<VarianteProducto> findByIdForUpdate(@Param("id") Long id);

    @Query("SELECT COALESCE(SUM(v.stockReservado), 0) FROM VarianteProducto v")
    long sumStockReservadoTotal();
}
