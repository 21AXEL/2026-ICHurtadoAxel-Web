package com.comercialpos.service;

import com.comercialpos.dto.cierre.CierreMensualDetalleSnapshotDto;
import com.comercialpos.dto.cierre.CierreMensualResponse;
import org.junit.jupiter.api.Test;
import org.openpdf.text.PageSize;
import org.openpdf.text.Rectangle;
import org.openpdf.text.pdf.PdfReader;
import org.openpdf.text.pdf.parser.PdfTextExtractor;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

class PdfInformeServiceTest {

    private static final ZoneOffset EC = ZoneOffset.ofHours(-5);
    private final PdfInformeService pdfInformeService = new PdfInformeService();

    @Test
    void generaPdfValidoA4ConTodosLosBloquesYCifrasFormateadas() throws Exception {
        CierreMensualResponse cierre = buildCierreCompleto(true);

        byte[] pdfBytes = pdfInformeService.generarInformeCierreMensual(cierre);

        assertThat(pdfBytes).isNotNull();
        assertThat(pdfBytes.length).isGreaterThan(1500);
        assertThat(new String(pdfBytes, 0, 5, StandardCharsets.US_ASCII)).isEqualTo("%PDF-");

        try (PdfReader reader = new PdfReader(pdfBytes)) {
            int pages = reader.getNumberOfPages();
            assertThat(pages).isGreaterThanOrEqualTo(1);

            Rectangle pageSize = reader.getPageSize(1);
            assertThat(pageSize.getWidth()).isEqualTo(PageSize.A4.getWidth());
            assertThat(pageSize.getHeight()).isEqualTo(PageSize.A4.getHeight());

            String fullText = extractAllText(reader);

            // Encabezado, identificacion y leyenda SRI obligatoria
            assertThat(fullText).contains("ComercialPOS");
            assertThat(fullText).contains("INFORME DE CIERRE MENSUAL GERENCIAL");
            assertThat(fullText).contains("CM-202611-0001");
            assertThat(fullText).contains("Noviembre 2026");
            assertThat(fullText).contains("Gerente General");
            assertThat(fullText).contains("America/Guayaquil");
            assertThat(fullText).contains("INFORME INTERNO — SIN VALIDEZ TRIBUTARIA SRI");

            // Bloque 1: Actividad comercial separada con separadores de miles y dos decimales
            assertThat(fullText).contains("$1,250.00");
            assertThat(fullText).contains("$350.00");
            assertThat(fullText).contains("$1,600.00");

            // Bloque 2: Recaudacion real y 3 medios de pago
            assertThat(fullText).contains("$700.00");
            assertThat(fullText).contains("$400.00");
            assertThat(fullText).contains("$150.00");
            assertThat(fullText).contains("$220.00");
            assertThat(fullText).contains("$1,470.00");
            assertThat(fullText).contains("$35.50");

            // Bloque 3: Meta mensual configurada
            assertThat(fullText).contains("$2,000.00");
            assertThat(fullText).contains("80.00%");
            assertThat(fullText).contains("En progreso");

            // Bloque 4: Cajeros
            assertThat(fullText).contains("Esmeralda Torres");
            assertThat(fullText).contains("@esme");

            // Bloque 5: Productos y variantes
            assertThat(fullText).contains("Zapatos Deportivos Pro");
            assertThat(fullText).contains("ZAP-PRO-40");

            // Bloque 6: Sesiones de caja y diferencias de arqueo
            assertThat(fullText).contains("#12");
            assertThat(fullText).contains("-$2.50");

            // Bloque 7: Inventario y bajas por danos (solo unidades, sin valorizacion ficticia)
            assertThat(fullText).contains("45 u.");
            assertThat(fullText).contains("+3 u.");
            assertThat(fullText).contains("2 u.");
            assertThat(fullText).contains("Costura defectuosa de fábrica");
            assertThat(fullText).contains("Encargado Bodega");

            // Bloque 8: Observaciones y paginacion
            assertThat(fullText).contains("Cierre mensual verificado con arqueos completos.");
            assertThat(fullText).contains("Página 1 de " + pages);
            assertThat(fullText).contains("2 entregas · 7 u.");
            assertThat(fullText).contains("25 ventas · 30 u.");
            assertThat(fullText).contains("Turno con arqueo físico finalizado");
        }
    }

    @Test
    void aplicaConcordanciaSingularEnIndicadoresConValorUno() throws Exception {
        CierreMensualResponse base = buildCierreCompleto(true);
        CierreMensualResponse singular = new CierreMensualResponse(
                base.id(), base.numeroInforme(), base.anio(), base.mes(), base.periodoEtiqueta(),
                base.zonaHoraria(), base.usuarioCierreId(), base.usuarioCierreUsername(),
                base.usuarioCierreNombre(), base.fechaCierre(),
                1, new BigDecimal("50.00"),
                1, new BigDecimal("90.00"),
                new BigDecimal("140.00"),
                1,
                new BigDecimal("50.00"), BigDecimal.ZERO, BigDecimal.ZERO,
                1, new BigDecimal("40.00"),
                new BigDecimal("40.00"), BigDecimal.ZERO, BigDecimal.ZERO,
                new BigDecimal("90.00"),
                new BigDecimal("90.00"), BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO,
                1, new BigDecimal("90.00"),
                1, 1, 2,
                1, BigDecimal.ZERO,
                10, 0, 1,
                true, new BigDecimal("200.00"), new BigDecimal("70.00"),
                base.observacion(), base.detalleSnapshot()
        );

        byte[] pdfBytes = pdfInformeService.generarInformeCierreMensual(singular);

        try (PdfReader reader = new PdfReader(pdfBytes)) {
            String fullText = extractAllText(reader);
            assertThat(fullText).contains("1 op. · 2 u.");
            assertThat(fullText).contains("1 venta · 1 u.");
            assertThat(fullText).contains("1 entrega · 1 u.");
            assertThat(fullText).contains("1 venta + 1 abono");
            assertThat(fullText).doesNotContain("1 entregas");
            assertThat(fullText).doesNotContain("1 ventas");
            assertThat(fullText).doesNotContain("1 abonos");
        }
    }

    @Test
    void cierreSinMetaConfiguradaMuestraSinMetaYCumplimientoNaSinCeroFicticio() throws Exception {
        CierreMensualResponse cierre = buildCierreCompleto(false);

        byte[] pdfBytes = pdfInformeService.generarInformeCierreMensual(cierre);

        try (PdfReader reader = new PdfReader(pdfBytes)) {
            String fullText = extractAllText(reader);

            assertThat(fullText).contains("Sin meta configurada");
            assertThat(fullText).contains("Cumplimiento: N/A");
            assertThat(fullText).doesNotContain("Meta objetivo USD");
            assertThat(fullText).contains("INFORME INTERNO — SIN VALIDEZ TRIBUTARIA SRI");
        }
    }

    @Test
    void generaVariasPaginasConMuchosProductosCajerosYNombresLargosSinPaginasEnBlanco() throws Exception {
        List<CierreMensualDetalleSnapshotDto.CajeroSnapshotDto> cajeros = new ArrayList<>();
        for (int i = 1; i <= 8; i++) {
            cajeros.add(new CierreMensualDetalleSnapshotDto.CajeroSnapshotDto(
                    (long) i,
                    "cajero_ext_" + i,
                    "Cajero Comercial de Turno Extendido Número " + i + " Apellido Compuesto",
                    "CAJERO",
                    10 + i,
                    new BigDecimal("250.00"),
                    new BigDecimal("150.00"),
                    new BigDecimal("70.00"),
                    new BigDecimal("30.00"),
                    3,
                    new BigDecimal("90.00"),
                    2,
                    1,
                    new BigDecimal("80.00"),
                    new BigDecimal("340.00"),
                    new BigDecimal("330.00")
            ));
        }

        List<CierreMensualDetalleSnapshotDto.ProductoSnapshotDto> productos = new ArrayList<>();
        List<CierreMensualDetalleSnapshotDto.VarianteSnapshotDto> variantes = new ArrayList<>();
        for (int i = 1; i <= 35; i++) {
            String nombreProd = "Artículo Comercial Multiuso de Alta Rotación Serie Especial #" + i;
            productos.add(new CierreMensualDetalleSnapshotDto.ProductoSnapshotDto(
                    (long) i,
                    nombreProd,
                    "Categoría Variedades " + (i % 4 + 1),
                    5 + i,
                    new BigDecimal("125.00"),
                    2,
                    new BigDecimal("40.00"),
                    7 + i,
                    new BigDecimal("165.00")
            ));
            variantes.add(new CierreMensualDetalleSnapshotDto.VarianteSnapshotDto(
                    (long) i,
                    String.format("SKU-LARGO-2026-%03d", i),
                    (long) i,
                    nombreProd,
                    "Categoría Variedades " + (i % 4 + 1),
                    "Presentación Especial Talla / Tono #" + i,
                    5 + i,
                    new BigDecimal("125.00"),
                    2,
                    new BigDecimal("40.00"),
                    7 + i,
                    new BigDecimal("165.00")
            ));
        }

        List<CierreMensualDetalleSnapshotDto.BajaDanoSnapshotDto> bajas = new ArrayList<>();
        for (int i = 1; i <= 10; i++) {
            bajas.add(new CierreMensualDetalleSnapshotDto.BajaDanoSnapshotDto(
                    (long) i,
                    OffsetDateTime.of(2026, 11, 10 + i, 15, 30, 0, 0, EC),
                    String.format("SKU-LARGO-2026-%03d", i),
                    "Artículo Comercial Multiuso #" + i,
                    "Categoría Variedades",
                    "Estándar",
                    1,
                    "Daño físico verificado en revisión de estantería número " + i,
                    "Encargado de Inventario Principal",
                    "inventario"
            ));
        }

        List<CierreMensualDetalleSnapshotDto.SesionCajaSnapshotDto> sesiones = new ArrayList<>();
        for (int i = 1; i <= 10; i++) {
            sesiones.add(new CierreMensualDetalleSnapshotDto.SesionCajaSnapshotDto(
                    (long) (100 + i),
                    "Cajero Turno " + i,
                    "cajero_" + i,
                    OffsetDateTime.of(2026, 11, i, 8, 30, 0, 0, EC),
                    OffsetDateTime.of(2026, 11, i, 19, 15, 0, 0, EC),
                    new BigDecimal("50.00"),
                    new BigDecimal("300.00"),
                    new BigDecimal("300.00"),
                    BigDecimal.ZERO.setScale(2),
                    new BigDecimal("80.00"),
                    new BigDecimal("45.00")
            ));
        }

        CierreMensualDetalleSnapshotDto snapshot = new CierreMensualDetalleSnapshotDto(
                CierreMensualTransactionExecutor.LEYENDA_DOCUMENTO_INTERNO,
                CierreMensualTransactionExecutor.NOTA_ACTIVIDAD_COMERCIAL,
                CierreMensualTransactionExecutor.NOTA_RECAUDACION,
                CierreMensualTransactionExecutor.NOTA_DANOS,
                "Meta cumplida",
                cajeros,
                productos,
                variantes,
                bajas,
                sesiones
        );

        CierreMensualResponse cierre = new CierreMensualResponse(
                77L,
                "CM-202611-0077",
                2026,
                11,
                "Noviembre 2026",
                "America/Guayaquil",
                1L,
                "admin",
                "Gerente General",
                OffsetDateTime.of(2026, 12, 2, 11, 45, 0, 0, EC),
                120,
                new BigDecimal("4375.00"),
                15,
                new BigDecimal("1400.00"),
                new BigDecimal("5775.00"),
                135,
                new BigDecimal("2500.00"),
                new BigDecimal("1200.00"),
                new BigDecimal("675.00"),
                24,
                new BigDecimal("720.00"),
                new BigDecimal("420.00"),
                new BigDecimal("200.00"),
                new BigDecimal("100.00"),
                new BigDecimal("5095.00"),
                new BigDecimal("2920.00"),
                new BigDecimal("1400.00"),
                new BigDecimal("775.00"),
                new BigDecimal("85.00"),
                18,
                new BigDecimal("1800.00"),
                280,
                70,
                350,
                10,
                BigDecimal.ZERO.setScale(2),
                400,
                -4,
                10,
                true,
                new BigDecimal("5000.00"),
                new BigDecimal("115.50"),
                "Volumen alto de operaciones del mes de noviembre.",
                snapshot
        );

        byte[] pdfBytes = pdfInformeService.generarInformeCierreMensual(cierre);

        try (PdfReader reader = new PdfReader(pdfBytes)) {
            int pages = reader.getNumberOfPages();
            assertThat(pages).isGreaterThanOrEqualTo(3);

            PdfTextExtractor extractor = new PdfTextExtractor(reader);
            for (int p = 1; p <= pages; p++) {
                String pageText = extractor.getTextFromPage(p);
                assertThat(pageText).as("Página %d no debe estar en blanco", p).isNotBlank();
                assertThat(pageText).contains("INFORME INTERNO — SIN VALIDEZ TRIBUTARIA SRI");
                assertThat(pageText).contains("Página " + p + " de ");
                if (p > 1) {
                    assertThat(pageText).contains("ComercialPOS");
                    assertThat(pageText).contains("CM-202611-0077");
                }
            }
        }
    }

    @Test
    void construyeNombreArchivoSeguroDerivadoDelComprobante() {
        CierreMensualResponse normal = buildCierreCompleto(true);
        assertThat(pdfInformeService.construirNombreArchivoCierre(normal))
                .isEqualTo("ComercialPOS-CM-202611-0001.pdf");

        CierreMensualResponse peligroso = new CierreMensualResponse(
                5L, "../../CM 2026\r\n;evil", 2026, 11, "Noviembre 2026", "America/Guayaquil",
                1L, "admin", "Gerente", OffsetDateTime.now(EC),
                0, BigDecimal.ZERO, 0, BigDecimal.ZERO, BigDecimal.ZERO, 0,
                BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO,
                0, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO,
                BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO, BigDecimal.ZERO,
                0, BigDecimal.ZERO, 0, 0, 0, 0, BigDecimal.ZERO, 0, 0, 0,
                false, null, null, null, null
        );
        String safeName = pdfInformeService.construirNombreArchivoCierre(peligroso);
        assertThat(safeName).doesNotContain("..", "/", "\\", "\r", "\n", ";", " ");
        assertThat(safeName).endsWith(".pdf");
    }

    private static String extractAllText(PdfReader reader) throws Exception {
        PdfTextExtractor extractor = new PdfTextExtractor(reader);
        StringBuilder sb = new StringBuilder();
        for (int i = 1; i <= reader.getNumberOfPages(); i++) {
            sb.append(extractor.getTextFromPage(i)).append('\n');
        }
        return sb.toString();
    }

    private static CierreMensualResponse buildCierreCompleto(boolean conMeta) {
        CierreMensualDetalleSnapshotDto snapshot = new CierreMensualDetalleSnapshotDto(
                CierreMensualTransactionExecutor.LEYENDA_DOCUMENTO_INTERNO,
                CierreMensualTransactionExecutor.NOTA_ACTIVIDAD_COMERCIAL,
                CierreMensualTransactionExecutor.NOTA_RECAUDACION,
                CierreMensualTransactionExecutor.NOTA_DANOS,
                conMeta ? "En progreso" : "Sin meta configurada",
                List.of(new CierreMensualDetalleSnapshotDto.CajeroSnapshotDto(
                        2L, "esme", "Esmeralda Torres", "CAJERO",
                        25, new BigDecimal("1250.00"),
                        new BigDecimal("700.00"), new BigDecimal("400.00"), new BigDecimal("150.00"),
                        5, new BigDecimal("220.00"),
                        3, 2, new BigDecimal("350.00"),
                        new BigDecimal("1470.00"), new BigDecimal("1600.00")
                )),
                List.of(new CierreMensualDetalleSnapshotDto.ProductoSnapshotDto(
                        10L, "Zapatos Deportivos Pro", "Calzado",
                        30, new BigDecimal("1250.00"),
                        7, new BigDecimal("350.00"),
                        37, new BigDecimal("1600.00")
                )),
                List.of(new CierreMensualDetalleSnapshotDto.VarianteSnapshotDto(
                        100L, "ZAP-PRO-40", 10L, "Zapatos Deportivos Pro", "Calzado", "Talla 40 / Negro",
                        30, new BigDecimal("1250.00"),
                        7, new BigDecimal("350.00"),
                        37, new BigDecimal("1600.00")
                )),
                List.of(new CierreMensualDetalleSnapshotDto.BajaDanoSnapshotDto(
                        50L,
                        OffsetDateTime.of(2026, 11, 18, 16, 20, 0, 0, EC),
                        "ZAP-PRO-40", "Zapatos Deportivos Pro", "Calzado", "Talla 40 / Negro",
                        2, "Costura defectuosa de fábrica", "Encargado Bodega", "inventario.prueba"
                )),
                List.of(new CierreMensualDetalleSnapshotDto.SesionCajaSnapshotDto(
                        12L, "Esmeralda Torres", "esme",
                        OffsetDateTime.of(2026, 11, 20, 8, 30, 0, 0, EC),
                        OffsetDateTime.of(2026, 11, 20, 19, 0, 0, 0, EC),
                        new BigDecimal("50.00"),
                        new BigDecimal("850.00"),
                        new BigDecimal("847.50"),
                        new BigDecimal("-2.50"),
                        new BigDecimal("470.00"),
                        new BigDecimal("150.00")
                ))
        );

        return new CierreMensualResponse(
                1L,
                "CM-202611-0001",
                2026,
                11,
                "Noviembre 2026",
                "America/Guayaquil",
                1L,
                "admin",
                "Gerente General",
                OffsetDateTime.of(2026, 12, 1, 9, 15, 0, 0, EC),
                25,
                new BigDecimal("1250.00"),
                2,
                new BigDecimal("350.00"),
                new BigDecimal("1600.00"),
                27,
                new BigDecimal("700.00"),
                new BigDecimal("400.00"),
                new BigDecimal("150.00"),
                5,
                new BigDecimal("220.00"),
                new BigDecimal("150.00"),
                new BigDecimal("70.00"),
                BigDecimal.ZERO.setScale(2),
                new BigDecimal("1470.00"),
                new BigDecimal("850.00"),
                new BigDecimal("470.00"),
                new BigDecimal("150.00"),
                new BigDecimal("35.50"),
                3,
                new BigDecimal("420.00"),
                30,
                7,
                37,
                1,
                new BigDecimal("-2.50"),
                45,
                3,
                2,
                conMeta,
                conMeta ? new BigDecimal("2000.00") : null,
                conMeta ? new BigDecimal("80.00") : null,
                "Cierre mensual verificado con arqueos completos.",
                snapshot
        );
    }
}

