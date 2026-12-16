package com.comercialpos.repository;

import com.comercialpos.domain.entity.Cliente;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;

public interface ClienteRepository extends JpaRepository<Cliente, Long> {

    Optional<Cliente> findByIdentificacion(String identificacion);

    Optional<Cliente> findByIdentificacionIgnoreCase(String identificacion);

    Optional<Cliente> findFirstByEsConsumidorFinalTrueOrderByIdAsc();

    List<Cliente> findByEsConsumidorFinalFalseOrderByNombreCompletoAscIdAsc();

    List<Cliente> findAllByOrderByEsConsumidorFinalAscNombreCompletoAscIdAsc();

    @Query("""
            SELECT c FROM Cliente c
            WHERE (:incluirConsumidorFinal = true OR c.esConsumidorFinal = false)
              AND (
                    LOWER(c.nombreCompleto) LIKE :patron ESCAPE '\\'
                    OR LOWER(c.identificacion) LIKE :patron ESCAPE '\\'
                    OR (c.telefono IS NOT NULL AND LOWER(c.telefono) LIKE :patron ESCAPE '\\')
              )
            ORDER BY c.esConsumidorFinal ASC, c.nombreCompleto ASC, c.id ASC
            """)
    List<Cliente> buscarPorPatron(
            @Param("patron") String patron,
            @Param("incluirConsumidorFinal") boolean incluirConsumidorFinal
    );
}
