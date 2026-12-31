package com.comercialpos.service;

import com.comercialpos.domain.entity.Categoria;
import com.comercialpos.repository.CategoriaRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.HashSet;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

@ExtendWith(MockitoExtension.class)
class SkuGeneratorServiceTest {

    @Mock
    private CategoriaRepository categoriaRepository;

    private SkuGeneratorService skuGeneratorService;

    @BeforeEach
    void setUp() {
        skuGeneratorService = new SkuGeneratorService(categoriaRepository);
    }

    @Test
    void calculaPrefijoBaseDeterministaYNormalizado() {
        assertThat(SkuGeneratorService.calcularPrefijoBase("Calzado")).isEqualTo("CAL");
        assertThat(SkuGeneratorService.calcularPrefijoBase("Maquillaje")).isEqualTo("MAQ");
        assertThat(SkuGeneratorService.calcularPrefijoBase("Hogar")).isEqualTo("HOG");
        assertThat(SkuGeneratorService.calcularPrefijoBase("Electrónica")).isEqualTo("ELE");
        assertThat(SkuGeneratorService.calcularPrefijoBase("Niños y Bebés")).isEqualTo("NIN");
        assertThat(SkuGeneratorService.calcularPrefijoBase("De Baño")).isEqualTo("BAN");
        assertThat(SkuGeneratorService.calcularPrefijoBase("TV")).isEqualTo("TV");
        assertThat(SkuGeneratorService.calcularPrefijoBase("---")).isEqualTo("CAT");
    }

    @Test
    void resuelveColisionesDePrefijoConSufijoIncrementalRespetandoMaximo10Caracteres() {
        Set<String> ocupados = new HashSet<>(Set.of("CAL", "CAL2", "CAL3"));
        String siguiente = skuGeneratorService.generarPrefijoUnico("Calcetines", ocupados::contains);
        assertThat(siguiente).isEqualTo("CAL4");
        assertThat(siguiente.length()).isLessThanOrEqualTo(SkuGeneratorService.MAX_PREFIJO_LENGTH);
    }

    @Test
    void generaConsecutivosIndependientesPorCategoriaYSaltaSkuHistoricoColisionado() {
        Categoria calzado = new Categoria("Calzado", true, "CAL");
        Categoria maquillaje = new Categoria("Maquillaje", true, "MAQ");

        Set<String> historicos = Set.of("CAL-000001");

        String skuCal1 = skuGeneratorService.generarSiguienteSku(calzado, historicos::contains);
        String skuCal2 = skuGeneratorService.generarSiguienteSku(calzado, historicos::contains);
        String skuMaq1 = skuGeneratorService.generarSiguienteSku(maquillaje, historicos::contains);

        assertThat(skuCal1).isEqualTo("CAL-000002");
        assertThat(skuCal2).isEqualTo("CAL-000003");
        assertThat(calzado.getUltimoConsecutivoSku()).isEqualTo(3L);

        assertThat(skuMaq1).isEqualTo("MAQ-000001");
        assertThat(maquillaje.getUltimoConsecutivoSku()).isEqualTo(1L);
    }
}

