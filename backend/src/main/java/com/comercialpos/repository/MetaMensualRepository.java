package com.comercialpos.repository;

import com.comercialpos.domain.entity.MetaMensual;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;
import java.util.Optional;

public interface MetaMensualRepository extends JpaRepository<MetaMensual, Long> {

    @EntityGraph(attributePaths = {"usuario"})
    Optional<MetaMensual> findByAnioAndMes(Short anio, Short mes);

    @EntityGraph(attributePaths = {"usuario"})
    List<MetaMensual> findByAnioOrderByMesAsc(Short anio);

    @EntityGraph(attributePaths = {"usuario"})
    List<MetaMensual> findAllByOrderByAnioDescMesDesc();
}

