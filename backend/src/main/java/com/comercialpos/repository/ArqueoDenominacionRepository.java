package com.comercialpos.repository;

import com.comercialpos.domain.entity.ArqueoDenominacion;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.List;

public interface ArqueoDenominacionRepository extends JpaRepository<ArqueoDenominacion, Long> {

    List<ArqueoDenominacion> findBySesionCajaIdOrderByTipoMonedaAscValorDenominacionDesc(Long sesionCajaId);

    boolean existsBySesionCajaId(Long sesionCajaId);
}

