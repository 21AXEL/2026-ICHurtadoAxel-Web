package com.comercialpos.service;

import com.comercialpos.dto.cierre.CierreMensualDetalleSnapshotDto;
import com.comercialpos.dto.cierre.CierreMensualResponse;
import org.openpdf.text.Document;
import org.openpdf.text.DocumentException;
import org.openpdf.text.Element;
import org.openpdf.text.Font;
import org.openpdf.text.PageSize;
import org.openpdf.text.Paragraph;
import org.openpdf.text.Phrase;
import org.openpdf.text.Rectangle;
import org.openpdf.text.pdf.BaseFont;
import org.openpdf.text.pdf.ColumnText;
import org.openpdf.text.pdf.PdfContentByte;
import org.openpdf.text.pdf.PdfPCell;
import org.openpdf.text.pdf.PdfPTable;
import org.openpdf.text.pdf.PdfPageEventHelper;
import org.openpdf.text.pdf.PdfTemplate;
import org.openpdf.text.pdf.PdfWriter;
import org.springframework.stereotype.Service;

import java.awt.Color;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.Charset;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/**
 * Servicio reutilizable de generacion de informes internos PDF mediante OpenPDF 3.x.
 * Construye cada documento exclusivamente a partir de snapshots historicos inmutables,
 * sin consultar tablas operativas mutables ni modificar registros persistidos.
 */
@Service
public class PdfInformeService {

    public static final String LEYENDA_SRI_DEFECTO =
            CierreMensualTransactionExecutor.LEYENDA_DOCUMENTO_INTERNO;

    private static final String NOMBRE_SISTEMA = "ComercialPOS";
    private static final String SUBTITULO_SISTEMA = "Sistema de Punto de Venta Comercial";
    private static final ZoneId ZONA_DEFECTO = ZoneId.of("America/Guayaquil");
    private static final DateTimeFormatter FMT_FECHA_HORA = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm");
    private static final DateTimeFormatter FMT_FECHA_CORTA = DateTimeFormatter.ofPattern("dd/MM/yy HH:mm");
    private static final Charset CP1252 = Charset.forName("windows-1252");

    // Paleta ejecutiva sobria azul oscuro y colores de apoyo
    private static final Color NAVY = new Color(15, 39, 71);
    private static final Color SLATE_BLUE = new Color(30, 64, 114);
    private static final Color ACCENT_BG = new Color(238, 243, 250);
    private static final Color ZEBRA_BG = new Color(248, 250, 252);
    private static final Color BORDER_SOFT = new Color(203, 213, 225);
    private static final Color TEXT_DARK = new Color(15, 23, 42);
    private static final Color TEXT_MUTED = new Color(71, 85, 105);
    private static final Color WHITE = Color.WHITE;
    private static final Color SUBTITLE_LIGHT = new Color(203, 219, 240);
    private static final Color SRI_BG = new Color(254, 243, 199);
    private static final Color SRI_BORDER = new Color(180, 83, 9);
    private static final Color SRI_TEXT = new Color(120, 53, 15);
    private static final Color SUCCESS_TEXT = new Color(22, 101, 52);
    private static final Color SUCCESS_BG = new Color(240, 253, 244);
    private static final Color DANGER_TEXT = new Color(153, 27, 27);
    private static final Color NOTE_BG = new Color(241, 245, 249);

    private static final float MARGIN_LEFT = 36f;
    private static final float MARGIN_RIGHT = 36f;
    private static final float MARGIN_TOP = 64f;
    private static final float MARGIN_BOTTOM = 52f;

    private static final BigDecimal CERO = BigDecimal.ZERO.setScale(2, RoundingMode.UNNECESSARY);
    private static final BigDecimal CIEN = new BigDecimal("100");

    /**
     * Genera el nombre de archivo seguro derivado del comprobante real del cierre mensual.
     */
    public String construirNombreArchivoCierre(CierreMensualResponse cierre) {
        String raw = (cierre != null && cierre.numeroInforme() != null)
                ? cierre.numeroInforme().trim()
                : "";
        String sanitized = raw.replaceAll("[^A-Za-z0-9_-]", "");
        if (sanitized.isEmpty()) {
            if (cierre != null) {
                sanitized = String.format("CM-%04d%02d-%d",
                        cierre.anio(),
                        cierre.mes(),
                        cierre.id() != null ? cierre.id() : 0L);
            } else {
                sanitized = "CM-INFORME";
            }
        }
        return "ComercialPOS-" + sanitized + ".pdf";
    }

    /**
     * Renderiza el informe mensual interno en PDF (A4) exclusivamente desde el cierre persistido
     * y su snapshot historico inmutable.
     */
    public byte[] generarInformeCierreMensual(CierreMensualResponse cierre) {
        if (cierre == null) {
            throw new IllegalArgumentException("El cierre mensual es obligatorio para generar el informe PDF");
        }

        ZoneId zona = resolveZone(cierre.zonaHoraria());
        CierreMensualDetalleSnapshotDto snapshot = cierre.detalleSnapshot();
        String leyendaSri = resolveText(
                snapshot != null ? snapshot.leyendaDocumentoInterno() : null,
                LEYENDA_SRI_DEFECTO
        );

        try (ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            PdfFonts fonts = new PdfFonts();
            Document document = new Document(PageSize.A4, MARGIN_LEFT, MARGIN_RIGHT, MARGIN_TOP, MARGIN_BOTTOM);
            PdfWriter writer = PdfWriter.getInstance(document, baos);

            InformePageEvent pageEvent = new InformePageEvent(
                    fonts,
                    clean(cierre.numeroInforme()),
                    clean(cierre.periodoEtiqueta()),
                    clean(leyendaSri)
            );
            writer.setPageEvent(pageEvent);

            document.addTitle("Informe de Cierre Mensual Gerencial - " + clean(cierre.numeroInforme()));
            document.addAuthor(NOMBRE_SISTEMA);
            document.addSubject("Cierre mensual " + clean(cierre.periodoEtiqueta()) + " - " + clean(leyendaSri));
            document.addCreator(NOMBRE_SISTEMA + " (OpenPDF)");

            document.open();

            // Encabezado institucional principal (pagina 1)
            addHeaderBanner(document, fonts, cierre, leyendaSri, zona);

            // Seccion 1: Resumen de actividad comercial completada
            addSeccionActividadComercial(document, fonts, cierre, snapshot);

            // Seccion 2: Recaudacion real y medios de cobro
            addSeccionRecaudacion(document, fonts, cierre, snapshot);

            // Seccion 3: Cumplimiento de meta mensual
            addSeccionMetaMensual(document, fonts, cierre, snapshot);

            // Seccion 4: Desempeno por cajero
            addSeccionCajeros(document, fonts, snapshot);

            // Seccion 5: Productos y variantes destacados
            addSeccionProductosYVariantes(document, fonts, snapshot);

            // Seccion 6: Sesiones de caja cerradas y diferencias de arqueo
            addSeccionSesionesCaja(document, fonts, cierre, snapshot, zona);

            // Seccion 7: Movimientos de inventario y bajas por productos danados
            addSeccionInventarioYDanos(document, fonts, cierre, snapshot, zona);

            // Seccion 8: Observaciones gerenciales y notas metodologicas
            addSeccionObservacionesYNotas(document, fonts, cierre, snapshot, leyendaSri, zona);

            document.close();
            return baos.toByteArray();
        } catch (DocumentException | IOException ex) {
            throw new IllegalStateException("No se pudo generar el informe PDF del cierre mensual", ex);
        }
    }

    private void addHeaderBanner(
            Document document,
            PdfFonts fonts,
            CierreMensualResponse cierre,
            String leyendaSri,
            ZoneId zona
    ) throws DocumentException {
        // Banda superior azul oscuro
        PdfPTable banner = new PdfPTable(new float[]{65f, 35f});
        banner.setWidthPercentage(100f);
        banner.setSpacingAfter(8f);

        PdfPCell leftCell = new PdfPCell();
        leftCell.setBackgroundColor(NAVY);
        leftCell.setBorder(Rectangle.NO_BORDER);
        leftCell.setPaddingTop(12f);
        leftCell.setPaddingBottom(12f);
        leftCell.setPaddingLeft(14f);
        leftCell.setPaddingRight(8f);

        Paragraph brand = new Paragraph(NOMBRE_SISTEMA, fonts.bannerBrand);
        brand.setSpacingAfter(2f);
        leftCell.addElement(brand);

        Paragraph title = new Paragraph("INFORME DE CIERRE MENSUAL GERENCIAL", fonts.bannerTitle);
        title.setSpacingAfter(2f);
        leftCell.addElement(title);

        Paragraph sub = new Paragraph(SUBTITULO_SISTEMA, fonts.bannerSub);
        leftCell.addElement(sub);
        banner.addCell(leftCell);

        PdfPCell rightCell = new PdfPCell();
        rightCell.setBackgroundColor(SLATE_BLUE);
        rightCell.setBorder(Rectangle.NO_BORDER);
        rightCell.setVerticalAlignment(Element.ALIGN_MIDDLE);
        rightCell.setPaddingTop(10f);
        rightCell.setPaddingBottom(10f);
        rightCell.setPaddingLeft(10f);
        rightCell.setPaddingRight(12f);

        Paragraph numLabel = new Paragraph("N.º DE CIERRE INTERNO", fonts.bannerMetaLabel);
        numLabel.setAlignment(Element.ALIGN_RIGHT);
        rightCell.addElement(numLabel);

        Paragraph numVal = new Paragraph(clean(cierre.numeroInforme()), fonts.bannerMetaValue);
        numVal.setAlignment(Element.ALIGN_RIGHT);
        numVal.setSpacingAfter(4f);
        rightCell.addElement(numVal);

        Paragraph perVal = new Paragraph(
                clean(cierre.periodoEtiqueta()) + " (" + String.format("%04d-%02d", cierre.anio(), cierre.mes()) + ")",
                fonts.bannerSub
        );
        perVal.setAlignment(Element.ALIGN_RIGHT);
        rightCell.addElement(perVal);
        banner.addCell(rightCell);

        document.add(banner);

        // Franja destacada de advertencia legal/tributaria SRI
        PdfPTable sriBox = new PdfPTable(1);
        sriBox.setWidthPercentage(100f);
        sriBox.setSpacingAfter(10f);

        PdfPCell sriCell = new PdfPCell();
        sriCell.setBackgroundColor(SRI_BG);
        sriCell.setBorderColor(SRI_BORDER);
        sriCell.setBorderWidth(1f);
        sriCell.setPaddingTop(6f);
        sriCell.setPaddingBottom(6f);
        sriCell.setPaddingLeft(10f);
        sriCell.setPaddingRight(10f);

        Paragraph sriTitle = new Paragraph(clean(leyendaSri), fonts.sriTitle);
        sriTitle.setAlignment(Element.ALIGN_CENTER);
        sriTitle.setSpacingAfter(2f);
        sriBox.setKeepTogether(true);
        sriCell.addElement(sriTitle);

        Paragraph sriDesc = new Paragraph(
                "Documento de consolidación gerencial interna generado desde el snapshot histórico inmutable del período. "
                        + "No constituye factura electrónica, comprobante de venta ni declaración tributaria.",
                fonts.sriDesc
        );
        sriDesc.setAlignment(Element.ALIGN_CENTER);
        sriCell.addElement(sriDesc);
        sriBox.addCell(sriCell);
        document.add(sriBox);

        // Ficha de identificacion del cierre
        PdfPTable metaTable = new PdfPTable(new float[]{22f, 28f, 22f, 28f});
        metaTable.setWidthPercentage(100f);
        metaTable.setSpacingAfter(12f);
        metaTable.setKeepTogether(true);

        addMetaPair(metaTable, fonts, "Sistema / Comercio:", NOMBRE_SISTEMA);
        addMetaPair(metaTable, fonts, "Período cerrado:",
                clean(cierre.periodoEtiqueta()) + " (" + String.format("%04d-%02d", cierre.anio(), cierre.mes()) + ")");
        addMetaPair(metaTable, fonts, "Gerente responsable:",
                clean(cierre.usuarioCierreNombre()) + " (@" + clean(cierre.usuarioCierreUsername()) + ")");
        addMetaPair(metaTable, fonts, "Fecha confirmación:",
                formatDateTime(cierre.fechaCierre(), zona) + " (" + clean(zona.getId()) + ")");
        addMetaPair(metaTable, fonts, "Comprobante interno:", clean(cierre.numeroInforme()));
        addMetaPair(metaTable, fonts, "Registro histórico:",
                "Cierre #" + (cierre.id() != null ? cierre.id() : "-") + " · Inmutable");

        document.add(metaTable);
    }

    private void addSeccionActividadComercial(
            Document document,
            PdfFonts fonts,
            CierreMensualResponse cierre,
            CierreMensualDetalleSnapshotDto snapshot
    ) throws DocumentException {
        addSectionHeader(document, fonts, "1. RESUMEN DE ACTIVIDAD COMERCIAL COMPLETADA");

        // 4 tarjetas KPI principales
        PdfPTable kpiGrid = new PdfPTable(new float[]{25f, 25f, 25f, 25f});
        kpiGrid.setWidthPercentage(100f);
        kpiGrid.setSpacingAfter(8f);
        kpiGrid.setKeepTogether(true);

        kpiGrid.addCell(createKpiCell(
                fonts,
                "ACTIVIDAD COMPLETADA",
                formatUsd(cierre.actividadComercialCompletada()),
                formatCountLabel(cierre.totalOperacionesCompletadas(), "op.", "ops.") + " · "
                        + formatInt(cierre.unidadesComercializadasTotal()) + " u.",
                ACCENT_BG,
                NAVY
        ));
        kpiGrid.addCell(createKpiCell(
                fonts,
                "VENTAS PRESENCIALES",
                formatUsd(cierre.totalVentas()),
                formatCountLabel(cierre.cantidadVentas(), "venta", "ventas") + " · "
                        + formatInt(cierre.unidadesVentaDirecta()) + " u.",
                WHITE,
                SLATE_BLUE
        ));
        kpiGrid.addCell(createKpiCell(
                fonts,
                "PLAN SEPARE ENTREGADOS",
                formatUsd(cierre.totalPlanesEntregados()),
                formatCountLabel(cierre.cantidadPlanesEntregados(), "entrega", "entregas") + " · "
                        + formatInt(cierre.unidadesPlanSepareEntregado()) + " u.",
                WHITE,
                SLATE_BLUE
        ));
        kpiGrid.addCell(createKpiCell(
                fonts,
                "RECAUDACIÓN REAL",
                formatUsd(cierre.totalRecaudado()),
                formatCountLabel(cierre.cantidadVentas(), "venta", "ventas") + " + "
                        + formatCountLabel(cierre.cantidadAbonos(), "abono", "abonos"),
                ZEBRA_BG,
                NAVY
        ));
        document.add(kpiGrid);

        // Tabla de detalle de actividad comercial separada
        PdfPTable table = createStandardTable(new float[]{46f, 16f, 16f, 22f});
        addTableHeader(table, fonts,
                new String[]{"Componente operativo", "Operaciones", "Unidades", "Monto bruto USD"},
                new int[]{Element.ALIGN_LEFT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT});

        addDataRow(table, fonts, false,
                new String[]{
                        "Ventas presenciales completadas (por fecha de venta)",
                        formatInt(cierre.cantidadVentas()),
                        formatInt(cierre.unidadesVentaDirecta()),
                        formatUsd(cierre.totalVentas())
                },
                new int[]{Element.ALIGN_LEFT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT});

        addDataRow(table, fonts, true,
                new String[]{
                        "Plan Separe entregados físicamente (por fecha de entrega)",
                        formatInt(cierre.cantidadPlanesEntregados()),
                        formatInt(cierre.unidadesPlanSepareEntregado()),
                        formatUsd(cierre.totalPlanesEntregados())
                },
                new int[]{Element.ALIGN_LEFT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT});

        addTotalRow(table, fonts,
                new String[]{
                        "TOTAL ACTIVIDAD COMERCIAL COMPLETADA",
                        formatInt(cierre.totalOperacionesCompletadas()),
                        formatInt(cierre.unidadesComercializadasTotal()),
                        formatUsd(cierre.actividadComercialCompletada())
                },
                new int[]{Element.ALIGN_LEFT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT});

        // Fila informativa de apartados creados (no sumada al total)
        PdfPCell infoLabel = createDataCell(
                "Indicador informativo — Apartados Plan Separe creados en el período (no sumados hasta su entrega física)",
                fonts.tableCellMuted,
                ZEBRA_BG,
                Element.ALIGN_LEFT
        );
        table.addCell(infoLabel);
        table.addCell(createDataCell(formatInt(cierre.planesCreadosPeriodo()), fonts.tableCellMuted, ZEBRA_BG, Element.ALIGN_RIGHT));
        table.addCell(createDataCell("—", fonts.tableCellMuted, ZEBRA_BG, Element.ALIGN_RIGHT));
        table.addCell(createDataCell(formatUsd(cierre.valorPlanesCreadosPeriodo()), fonts.tableCellMuted, ZEBRA_BG, Element.ALIGN_RIGHT));

        document.add(table);

        String notaActividad = resolveText(
                snapshot != null ? snapshot.notaActividadComercial() : null,
                CierreMensualTransactionExecutor.NOTA_ACTIVIDAD_COMERCIAL
        );
        addMethodNote(document, fonts, "Nota metodológica: " + notaActividad);
    }

    private void addSeccionRecaudacion(
            Document document,
            PdfFonts fonts,
            CierreMensualResponse cierre,
            CierreMensualDetalleSnapshotDto snapshot
    ) throws DocumentException {
        addSectionHeader(document, fonts, "2. RECAUDACIÓN FINANCIERA REAL Y MEDIOS DE PAGO");

        PdfPTable table = createStandardTable(new float[]{30f, 10f, 15f, 15f, 15f, 15f});
        addTableHeader(table, fonts,
                new String[]{"Origen del cobro", "Ops.", "Efectivo", "Transferencia", "Tarjeta", "Total USD"},
                new int[]{
                        Element.ALIGN_LEFT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT,
                        Element.ALIGN_RIGHT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT
                });

        addDataRow(table, fonts, false,
                new String[]{
                        "Ventas presenciales",
                        formatInt(cierre.cantidadVentas()),
                        formatUsd(cierre.totalVentasEfectivo()),
                        formatUsd(cierre.totalVentasTransferencia()),
                        formatUsd(cierre.totalVentasTarjeta()),
                        formatUsd(cierre.totalVentas())
                },
                new int[]{
                        Element.ALIGN_LEFT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT,
                        Element.ALIGN_RIGHT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT
                });

        addDataRow(table, fonts, true,
                new String[]{
                        "Abonos de Plan Separe (separados)",
                        formatInt(cierre.cantidadAbonos()),
                        formatUsd(cierre.totalAbonosEfectivo()),
                        formatUsd(cierre.totalAbonosTransferencia()),
                        formatUsd(cierre.totalAbonosTarjeta()),
                        formatUsd(cierre.totalAbonos())
                },
                new int[]{
                        Element.ALIGN_LEFT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT,
                        Element.ALIGN_RIGHT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT
                });

        addTotalRow(table, fonts,
                new String[]{
                        "TOTAL RECAUDADO REAL",
                        formatInt(cierre.cantidadVentas() + cierre.cantidadAbonos()),
                        formatUsd(cierre.totalRecaudadoEfectivo()),
                        formatUsd(cierre.totalRecaudadoTransferencia()),
                        formatUsd(cierre.totalRecaudadoTarjeta()),
                        formatUsd(cierre.totalRecaudado())
                },
                new int[]{
                        Element.ALIGN_LEFT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT,
                        Element.ALIGN_RIGHT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT
                });

        // Participacion porcentual por medio de pago
        BigDecimal totalRec = safeMoney(cierre.totalRecaudado());
        String pctEf = sharePercent(cierre.totalRecaudadoEfectivo(), totalRec);
        String pctTrf = sharePercent(cierre.totalRecaudadoTransferencia(), totalRec);
        String pctTarj = sharePercent(cierre.totalRecaudadoTarjeta(), totalRec);

        table.addCell(createDataCell("Participación sobre recaudación total", fonts.tableCellMuted, WHITE, Element.ALIGN_LEFT));
        table.addCell(createDataCell("—", fonts.tableCellMuted, WHITE, Element.ALIGN_RIGHT));
        table.addCell(createDataCell(pctEf, fonts.tableCellMuted, WHITE, Element.ALIGN_RIGHT));
        table.addCell(createDataCell(pctTrf, fonts.tableCellMuted, WHITE, Element.ALIGN_RIGHT));
        table.addCell(createDataCell(pctTarj, fonts.tableCellMuted, WHITE, Element.ALIGN_RIGHT));
        table.addCell(createDataCell(totalRec.compareTo(BigDecimal.ZERO) > 0 ? "100.00%" : "N/A", fonts.tableCellMuted, WHITE, Element.ALIGN_RIGHT));

        document.add(table);

        // Linea de egresos manuales de caja en efectivo
        PdfPTable egresosBox = new PdfPTable(new float[]{72f, 28f});
        egresosBox.setWidthPercentage(100f);
        egresosBox.setSpacingBefore(4f);
        egresosBox.setSpacingAfter(4f);
        egresosBox.setKeepTogether(true);
        egresosBox.addCell(createDataCell(
                "Egresos manuales de caja en efectivo registrados en el período (EGRESO_MANUAL):",
                fonts.tableCellBold, ZEBRA_BG, Element.ALIGN_LEFT
        ));
        egresosBox.addCell(createDataCell(
                formatUsd(cierre.totalEgresosEfectivo()),
                fonts.tableCellBold, ZEBRA_BG, Element.ALIGN_RIGHT
        ));
        document.add(egresosBox);

        String notaRecaudacion = resolveText(
                snapshot != null ? snapshot.notaRecaudacion() : null,
                CierreMensualTransactionExecutor.NOTA_RECAUDACION
        );
        addMethodNote(document, fonts, "Conciliación sin doble contabilización: " + notaRecaudacion);
    }

    private void addSeccionMetaMensual(
            Document document,
            PdfFonts fonts,
            CierreMensualResponse cierre,
            CierreMensualDetalleSnapshotDto snapshot
    ) throws DocumentException {
        addSectionHeader(document, fonts, "3. CUMPLIMIENTO DE META MENSUAL");

        boolean tieneMeta = cierre.metaConfigurada() && cierre.metaMensualObjetivo() != null;
        if (!tieneMeta) {
            PdfPTable noMeta = new PdfPTable(new float[]{68f, 32f});
            noMeta.setWidthPercentage(100f);
            noMeta.setSpacingAfter(10f);
            noMeta.setKeepTogether(true);

            String textoEstado = resolveText(
                    snapshot != null ? snapshot.estadoMetaTexto() : null,
                    "Sin meta configurada"
            );
            noMeta.addCell(createDataCell(
                    "Estado de meta mensual: " + clean(textoEstado)
                            + " (no se asigna un porcentaje de cumplimiento ficticio de 0%).",
                    fonts.tableCellBold, ZEBRA_BG, Element.ALIGN_LEFT
            ));
            noMeta.addCell(createDataCell(
                    "Cumplimiento: N/A",
                    fonts.tableCellBold, ACCENT_BG, Element.ALIGN_RIGHT
            ));
            document.add(noMeta);
            return;
        }

        BigDecimal metaObj = safeMoney(cierre.metaMensualObjetivo());
        BigDecimal alcanzado = safeMoney(cierre.actividadComercialCompletada());
        BigDecimal brecha = alcanzado.subtract(metaObj).setScale(2, RoundingMode.HALF_UP);
        boolean cumplida = alcanzado.compareTo(metaObj) >= 0;
        String estadoTexto = resolveText(
                snapshot != null ? snapshot.estadoMetaTexto() : null,
                cumplida ? "Meta cumplida" : "En progreso"
        );

        PdfPTable table = createStandardTable(new float[]{22f, 22f, 20f, 16f, 20f});
        table.setKeepTogether(true);
        addTableHeader(table, fonts,
                new String[]{"Meta objetivo USD", "Actividad alcanzada", "Brecha / Excedente", "Cumplimiento", "Estado"},
                new int[]{
                        Element.ALIGN_RIGHT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT,
                        Element.ALIGN_RIGHT, Element.ALIGN_CENTER
                });

        table.addCell(createDataCell(formatUsd(metaObj), fonts.tableCellBold, WHITE, Element.ALIGN_RIGHT));
        table.addCell(createDataCell(formatUsd(alcanzado), fonts.tableCellBold, WHITE, Element.ALIGN_RIGHT));
        table.addCell(createDataCell(
                formatSignedUsd(brecha),
                brecha.compareTo(BigDecimal.ZERO) >= 0 ? fonts.tableCellSuccess : fonts.tableCellDanger,
                WHITE,
                Element.ALIGN_RIGHT
        ));
        table.addCell(createDataCell(
                cierre.porcentajeCumplimientoMeta() != null
                        ? formatPercent(cierre.porcentajeCumplimientoMeta())
                        : "N/A",
                cumplida ? fonts.tableCellSuccess : fonts.tableCellBold,
                WHITE,
                Element.ALIGN_RIGHT
        ));
        table.addCell(createDataCell(
                clean(estadoTexto),
                cumplida ? fonts.tableCellSuccess : fonts.tableCellBold,
                cumplida ? SUCCESS_BG : ACCENT_BG,
                Element.ALIGN_CENTER
        ));

        document.add(table);
        addSpacer(document, 6f);
    }

    private void addSeccionCajeros(
            Document document,
            PdfFonts fonts,
            CierreMensualDetalleSnapshotDto snapshot
    ) throws DocumentException {
        addSectionHeader(document, fonts, "4. DESEMPEÑO POR CAJERO");

        List<CierreMensualDetalleSnapshotDto.CajeroSnapshotDto> cajeros =
                (snapshot != null && snapshot.cajeros() != null)
                        ? snapshot.cajeros()
                        : Collections.emptyList();

        if (cajeros.isEmpty()) {
            addEmptyNotice(document, fonts, "No se registraron ventas, abonos ni entregas atribuidas a cajeros en el período.");
            return;
        }

        PdfPTable table = createStandardTable(new float[]{21f, 12f, 20f, 11f, 12f, 12f, 12f});
        addTableHeader(table, fonts,
                new String[]{
                        "Cajero",
                        "Ventas (# / USD)",
                        "Ventas (Ef. / Trf. / Tarj.)",
                        "Abonos (# / USD)",
                        "Separe (Cr. / Entr.)",
                        "Recaudado",
                        "Actividad"
                },
                new int[]{
                        Element.ALIGN_LEFT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT,
                        Element.ALIGN_RIGHT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT
                });

        boolean zebra = false;
        for (CierreMensualDetalleSnapshotDto.CajeroSnapshotDto c : cajeros) {
            Color bg = zebra ? ZEBRA_BG : WHITE;
            zebra = !zebra;

            String nombre = clean(c.usuarioNombre()) + "\n@" + clean(c.usuarioUsername());
            String ventasStr = formatInt(c.ventasPresencialesRegistradas()) + " · " + formatUsd(c.valorVentasRegistradas());
            String mediosStr = "Ef: " + formatUsd(c.ventasEfectivo())
                    + "\nTrf: " + formatUsd(c.ventasTransferencia())
                    + "\nTarj: " + formatUsd(c.ventasTarjeta());
            String abonosStr = formatInt(c.cantidadAbonosCobrados()) + " · " + formatUsd(c.valorAbonosCobrados());
            String separeStr = formatInt(c.apartadosCreados()) + " cr. / " + formatInt(c.entregasRealizadas()) + " entr."
                    + "\n(" + formatUsd(c.valorEntregasRealizadas()) + ")";

            table.addCell(createCompactCell(nombre, fonts.tableCompactBold, bg, Element.ALIGN_LEFT));
            table.addCell(createCompactCell(ventasStr, fonts.tableCompact, bg, Element.ALIGN_RIGHT));
            table.addCell(createCompactCell(mediosStr, fonts.tableCompact, bg, Element.ALIGN_RIGHT));
            table.addCell(createCompactCell(abonosStr, fonts.tableCompact, bg, Element.ALIGN_RIGHT));
            table.addCell(createCompactCell(separeStr, fonts.tableCompact, bg, Element.ALIGN_RIGHT));
            table.addCell(createCompactCell(formatUsd(c.totalRecaudadoCajero()), fonts.tableCompactBold, bg, Element.ALIGN_RIGHT));
            table.addCell(createCompactCell(formatUsd(c.actividadComercialAtribuida()), fonts.tableCompactBold, bg, Element.ALIGN_RIGHT));
        }

        document.add(table);
        addSpacer(document, 6f);
    }

    private void addSeccionProductosYVariantes(
            Document document,
            PdfFonts fonts,
            CierreMensualDetalleSnapshotDto snapshot
    ) throws DocumentException {
        addSectionHeader(document, fonts, "5. PRODUCTOS Y VARIANTES DESTACADOS");

        List<CierreMensualDetalleSnapshotDto.ProductoSnapshotDto> productos =
                (snapshot != null && snapshot.rankingProductos() != null)
                        ? snapshot.rankingProductos()
                        : Collections.emptyList();
        List<CierreMensualDetalleSnapshotDto.VarianteSnapshotDto> variantes =
                (snapshot != null && snapshot.rankingVariantes() != null)
                        ? snapshot.rankingVariantes()
                        : Collections.emptyList();

        if (productos.isEmpty() && variantes.isEmpty()) {
            addEmptyNotice(document, fonts, "No se registraron productos ni variantes comercializadas en el período.");
            return;
        }

        if (!productos.isEmpty()) {
            PdfPTable prodTable = createStandardTable(new float[]{34f, 18f, 20f, 12f, 16f});
            prodTable.setSpacingAfter(8f);
            addTableSubTitleAndHeader(
                    prodTable,
                    fonts,
                    "5.1 Ranking consolidado por producto",
                    new String[]{"Producto / Categoría", "Venta directa", "Plan Separe entr.", "Total uds.", "Valor total"},
                    new int[]{
                            Element.ALIGN_LEFT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT,
                            Element.ALIGN_RIGHT, Element.ALIGN_RIGHT
                    }
            );

            boolean zebra = false;
            for (CierreMensualDetalleSnapshotDto.ProductoSnapshotDto p : productos) {
                Color bg = zebra ? ZEBRA_BG : WHITE;
                zebra = !zebra;
                String label = clean(p.productoNombre()) + "\n" + clean(p.categoriaNombre());
                String directa = formatInt(p.unidadesVentaDirecta()) + " u. · " + formatUsd(p.valorVentaDirecta());
                String separe = formatInt(p.unidadesPlanSepareEntregado()) + " u. · " + formatUsd(p.valorPlanSepareEntregado());

                prodTable.addCell(createCompactCell(label, fonts.tableCompactBold, bg, Element.ALIGN_LEFT));
                prodTable.addCell(createCompactCell(directa, fonts.tableCompact, bg, Element.ALIGN_RIGHT));
                prodTable.addCell(createCompactCell(separe, fonts.tableCompact, bg, Element.ALIGN_RIGHT));
                prodTable.addCell(createCompactCell(formatInt(p.unidadesTotales()), fonts.tableCompactBold, bg, Element.ALIGN_RIGHT));
                prodTable.addCell(createCompactCell(formatUsd(p.valorTotal()), fonts.tableCompactBold, bg, Element.ALIGN_RIGHT));
            }
            document.add(prodTable);
        }

        if (!variantes.isEmpty()) {
            PdfPTable varTable = createStandardTable(new float[]{16f, 27f, 14f, 11f, 11f, 9f, 12f});
            varTable.setSpacingAfter(8f);
            addTableSubTitleAndHeader(
                    varTable,
                    fonts,
                    "5.2 Detalle por variante / SKU",
                    new String[]{"SKU", "Producto / Opción", "Categoría", "Directa", "Separe", "Total u.", "Valor USD"},
                    new int[]{
                            Element.ALIGN_LEFT, Element.ALIGN_LEFT, Element.ALIGN_LEFT,
                            Element.ALIGN_RIGHT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT
                    }
            );

            boolean zebra = false;
            for (CierreMensualDetalleSnapshotDto.VarianteSnapshotDto v : variantes) {
                Color bg = zebra ? ZEBRA_BG : WHITE;
                zebra = !zebra;
                String prodAttr = clean(v.productoNombre())
                        + (v.atributo() != null && !v.atributo().isBlank() ? " (" + clean(v.atributo()) + ")" : "");
                String dir = formatInt(v.unidadesVentaDirecta()) + " u.\n" + formatUsd(v.valorVentaDirecta());
                String sep = formatInt(v.unidadesPlanSepareEntregado()) + " u.\n" + formatUsd(v.valorPlanSepareEntregado());

                varTable.addCell(createCompactCell(clean(v.sku()), fonts.tableCompactBold, bg, Element.ALIGN_LEFT));
                varTable.addCell(createCompactCell(prodAttr, fonts.tableCompact, bg, Element.ALIGN_LEFT));
                varTable.addCell(createCompactCell(clean(v.categoriaNombre()), fonts.tableCompact, bg, Element.ALIGN_LEFT));
                varTable.addCell(createCompactCell(dir, fonts.tableCompact, bg, Element.ALIGN_RIGHT));
                varTable.addCell(createCompactCell(sep, fonts.tableCompact, bg, Element.ALIGN_RIGHT));
                varTable.addCell(createCompactCell(formatInt(v.unidadesTotales()), fonts.tableCompactBold, bg, Element.ALIGN_RIGHT));
                varTable.addCell(createCompactCell(formatUsd(v.valorTotal()), fonts.tableCompactBold, bg, Element.ALIGN_RIGHT));
            }
            document.add(varTable);
        }
    }

    private void addSeccionSesionesCaja(
            Document document,
            PdfFonts fonts,
            CierreMensualResponse cierre,
            CierreMensualDetalleSnapshotDto snapshot,
            ZoneId zona
    ) throws DocumentException {
        addSectionHeader(document, fonts, "6. SESIONES DE CAJA CERRADAS Y ARQUEOS");

        // Banda resumen de caja
        PdfPTable summary = new PdfPTable(new float[]{33.3f, 33.4f, 33.3f});
        summary.setWidthPercentage(100f);
        summary.setSpacingAfter(6f);
        summary.setKeepTogether(true);

        BigDecimal difAcum = safeMoney(cierre.diferenciaArqueosAcumulada());
        Color difColor = difAcum.compareTo(BigDecimal.ZERO) == 0
                ? SUCCESS_TEXT
                : (difAcum.compareTo(BigDecimal.ZERO) < 0 ? DANGER_TEXT : SLATE_BLUE);

        summary.addCell(createKpiCell(
                fonts, "SESIONES CERRADAS",
                formatInt(cierre.sesionesCajaCerradas()),
                cierre.sesionesCajaCerradas() == 1
                        ? "Turno con arqueo físico finalizado"
                        : "Turnos con arqueo físico finalizado",
                WHITE, NAVY
        ));
        summary.addCell(createKpiCell(
                fonts, "DIFERENCIA ACUMULADA ARQUEOS",
                formatSignedUsd(difAcum),
                difAcum.compareTo(BigDecimal.ZERO) == 0 ? "Cuadre físico exacto" : "Sobrante (+) / Faltante (-)",
                ZEBRA_BG, difColor
        ));
        summary.addCell(createKpiCell(
                fonts, "EGRESOS MANUALES EFECTIVO",
                formatUsd(cierre.totalEgresosEfectivo()),
                "Movimientos EGRESO_MANUAL", WHITE, SLATE_BLUE
        ));
        document.add(summary);

        List<CierreMensualDetalleSnapshotDto.SesionCajaSnapshotDto> sesiones =
                (snapshot != null && snapshot.sesionesCajaCerradas() != null)
                        ? snapshot.sesionesCajaCerradas()
                        : Collections.emptyList();

        if (sesiones.isEmpty()) {
            addEmptyNotice(document, fonts, "No se registraron sesiones de caja cerradas dentro del período.");
            return;
        }

        PdfPTable table = createStandardTable(new float[]{8f, 16f, 20f, 11f, 11f, 11f, 10f, 13f});
        addTableHeader(table, fonts,
                new String[]{
                        "Sesión", "Cajero", "Apertura / Cierre (ECT)",
                        "Fondo Ini.", "Esperado", "Contado", "Diferencia", "Trf. / Tarj."
                },
                new int[]{
                        Element.ALIGN_CENTER, Element.ALIGN_LEFT, Element.ALIGN_LEFT,
                        Element.ALIGN_RIGHT, Element.ALIGN_RIGHT, Element.ALIGN_RIGHT,
                        Element.ALIGN_RIGHT, Element.ALIGN_RIGHT
                });

        boolean zebra = false;
        for (CierreMensualDetalleSnapshotDto.SesionCajaSnapshotDto s : sesiones) {
            Color bg = zebra ? ZEBRA_BG : WHITE;
            zebra = !zebra;
            BigDecimal dif = safeMoney(s.diferenciaEfectivo());
            Font difFont = dif.compareTo(BigDecimal.ZERO) == 0
                    ? fonts.tableCompactSuccess
                    : (dif.compareTo(BigDecimal.ZERO) < 0 ? fonts.tableCompactDanger : fonts.tableCompactBold);

            String horario = "Ap: " + formatDateShort(s.fechaApertura(), zona)
                    + "\nCi: " + formatDateShort(s.fechaCierre(), zona);
            String cajero = clean(s.usuarioNombre()) + "\n@" + clean(s.usuarioUsername());
            String electronicos = "Trf: " + formatUsd(s.totalTransferencias())
                    + "\nTarj: " + formatUsd(s.totalTarjetas());

            table.addCell(createCompactCell("#" + s.sesionId(), fonts.tableCompactBold, bg, Element.ALIGN_CENTER));
            table.addCell(createCompactCell(cajero, fonts.tableCompact, bg, Element.ALIGN_LEFT));
            table.addCell(createCompactCell(horario, fonts.tableCompact, bg, Element.ALIGN_LEFT));
            table.addCell(createCompactCell(formatUsd(s.montoInicial()), fonts.tableCompact, bg, Element.ALIGN_RIGHT));
            table.addCell(createCompactCell(formatUsd(s.totalEfectivoEsperado()), fonts.tableCompact, bg, Element.ALIGN_RIGHT));
            table.addCell(createCompactCell(formatUsd(s.totalContadoEfectivo()), fonts.tableCompactBold, bg, Element.ALIGN_RIGHT));
            table.addCell(createCompactCell(formatSignedUsd(dif), difFont, bg, Element.ALIGN_RIGHT));
            table.addCell(createCompactCell(electronicos, fonts.tableCompact, bg, Element.ALIGN_RIGHT));
        }

        document.add(table);
        addSpacer(document, 6f);
    }

    private void addSeccionInventarioYDanos(
            Document document,
            PdfFonts fonts,
            CierreMensualResponse cierre,
            CierreMensualDetalleSnapshotDto snapshot,
            ZoneId zona
    ) throws DocumentException {
        addSectionHeader(document, fonts, "7. MOVIMIENTOS DE INVENTARIO Y BAJAS POR DAÑOS");

        PdfPTable invCards = new PdfPTable(new float[]{33.3f, 33.4f, 33.3f});
        invCards.setWidthPercentage(100f);
        invCards.setSpacingAfter(6f);
        invCards.setKeepTogether(true);

        invCards.addCell(createKpiCell(
                fonts, "ENTRADAS DE MERCANCÍA",
                formatInt(cierre.unidadesEntradasInventario()) + " u.",
                "Tipo ENTRADA", WHITE, SUCCESS_TEXT
        ));
        invCards.addCell(createKpiCell(
                fonts, "CORRECCIONES JUSTIFICADAS (NETO)",
                formatSignedInt(cierre.unidadesCorreccionesNetas()) + " u.",
                "Tipo AJUSTE_CORRECCION", ZEBRA_BG, SLATE_BLUE
        ));
        invCards.addCell(createKpiCell(
                fonts, "BAJAS POR PRODUCTOS DAÑADOS",
                formatInt(cierre.unidadesBajasDano()) + " u.",
                "Solo unidades físicas (sin valorización ficticia)", WHITE,
                cierre.unidadesBajasDano() > 0 ? DANGER_TEXT : NAVY
        ));
        document.add(invCards);

        List<CierreMensualDetalleSnapshotDto.BajaDanoSnapshotDto> bajas =
                (snapshot != null && snapshot.detalleBajasDanos() != null)
                        ? snapshot.detalleBajasDanos()
                        : Collections.emptyList();

        if (bajas.isEmpty()) {
            addEmptyNotice(document, fonts, "No se registraron bajas de mercancía por daños en el período.");
        } else {
            PdfPTable table = createStandardTable(new float[]{14f, 15f, 23f, 8f, 24f, 16f});
            addTableSubTitleAndHeader(
                    table,
                    fonts,
                    "Detalle de bajas por productos dañados (PD-07)",
                    new String[]{"Fecha (ECT)", "SKU", "Producto / Opción", "Uds.", "Motivo registrado", "Responsable"},
                    new int[]{
                            Element.ALIGN_LEFT, Element.ALIGN_LEFT, Element.ALIGN_LEFT,
                            Element.ALIGN_RIGHT, Element.ALIGN_LEFT, Element.ALIGN_LEFT
                    }
            );

            boolean zebra = false;
            for (CierreMensualDetalleSnapshotDto.BajaDanoSnapshotDto b : bajas) {
                Color bg = zebra ? ZEBRA_BG : WHITE;
                zebra = !zebra;
                String prod = clean(b.productoNombre())
                        + (b.atributo() != null && !b.atributo().isBlank() ? " (" + clean(b.atributo()) + ")" : "");
                String resp = clean(b.responsableNombre()) + "\n@" + clean(b.responsableUsername());

                table.addCell(createCompactCell(formatDateShort(b.fecha(), zona), fonts.tableCompact, bg, Element.ALIGN_LEFT));
                table.addCell(createCompactCell(clean(b.sku()), fonts.tableCompactBold, bg, Element.ALIGN_LEFT));
                table.addCell(createCompactCell(prod, fonts.tableCompact, bg, Element.ALIGN_LEFT));
                table.addCell(createCompactCell(formatInt(b.unidades()), fonts.tableCompactDanger, bg, Element.ALIGN_RIGHT));
                table.addCell(createCompactCell(clean(b.motivo()), fonts.tableCompact, bg, Element.ALIGN_LEFT));
                table.addCell(createCompactCell(resp, fonts.tableCompact, bg, Element.ALIGN_LEFT));
            }
            document.add(table);
        }

        String notaDanos = resolveText(
                snapshot != null ? snapshot.notaDanos() : null,
                CierreMensualTransactionExecutor.NOTA_DANOS
        );
        addMethodNote(document, fonts, "Criterio PD-07: " + notaDanos);
    }

    private void addSeccionObservacionesYNotas(
            Document document,
            PdfFonts fonts,
            CierreMensualResponse cierre,
            CierreMensualDetalleSnapshotDto snapshot,
            String leyendaSri,
            ZoneId zona
    ) throws DocumentException {
        addSectionHeader(document, fonts, "8. OBSERVACIONES GERENCIALES Y NOTAS METODOLÓGICAS");

        // Observacion gerencial
        PdfPTable obsTable = new PdfPTable(1);
        obsTable.setWidthPercentage(100f);
        obsTable.setSpacingAfter(8f);
        obsTable.setKeepTogether(true);

        PdfPCell obsCell = new PdfPCell();
        obsCell.setBackgroundColor(WHITE);
        obsCell.setBorderColor(BORDER_SOFT);
        obsCell.setBorderWidth(0.75f);
        obsCell.setPadding(8f);

        Paragraph obsTitle = new Paragraph("Observaciones registradas al confirmar el cierre:", fonts.tableCellBold);
        obsTitle.setSpacingAfter(3f);
        obsCell.addElement(obsTitle);

        String obsTexto = (cierre.observacion() != null && !cierre.observacion().isBlank())
                ? clean(cierre.observacion())
                : "Sin observaciones adicionales registradas por el gerente al confirmar el cierre mensual.";
        obsCell.addElement(new Paragraph(obsTexto, fonts.body));
        obsTable.addCell(obsCell);
        document.add(obsTable);

        // Bloque de notas metodologicas y constancia interna
        PdfPTable notesBox = new PdfPTable(1);
        notesBox.setWidthPercentage(100f);
        notesBox.setKeepTogether(true);

        PdfPCell notesCell = new PdfPCell();
        notesCell.setBackgroundColor(NOTE_BG);
        notesCell.setBorderColor(BORDER_SOFT);
        notesCell.setBorderWidth(0.75f);
        notesCell.setPadding(8f);

        Paragraph nHead = new Paragraph("Notas metodológicas y alcance del documento", fonts.tableCellBold);
        nHead.setSpacingAfter(4f);
        notesCell.addElement(nHead);

        notesCell.addElement(new Paragraph(
                "• Corte temporal oficial: calendario mensual en zona horaria " + clean(zona.getId()) + ".",
                fonts.noteText
        ));
        notesCell.addElement(new Paragraph(
                "• Actividad comercial: ingresos brutos operativos (ventas presenciales + Plan Separe entregados). "
                        + "No constituye utilidad neta ni reconocimiento tributario.",
                fonts.noteText
        ));
        notesCell.addElement(new Paragraph(
                "• Recaudación financiera: cobros reales registrados en movimientos_caja separando ventas presenciales y abonos "
                        + "de Plan Separe para evitar doble contabilización.",
                fonts.noteText
        ));
        notesCell.addElement(new Paragraph(
                "• Bajas por daños: cuantificadas exclusivamente en unidades físicas, motivos y responsables (sin valoración monetaria estimada).",
                fonts.noteText
        ));
        notesCell.addElement(new Paragraph(
                "• Validez legal: " + clean(leyendaSri) + ".",
                fonts.sriFooter
        ));

        Paragraph signOff = new Paragraph(
                "Confirmado por: " + clean(cierre.usuarioCierreNombre())
                        + " (@" + clean(cierre.usuarioCierreUsername()) + ")"
                        + "  |  Comprobante: " + clean(cierre.numeroInforme())
                        + "  |  Fecha confirmación: " + formatDateTime(cierre.fechaCierre(), zona),
                fonts.noteMuted
        );
        signOff.setSpacingBefore(6f);
        notesCell.addElement(signOff);

        notesBox.addCell(notesCell);
        document.add(notesBox);
    }

    // =========================================================================
    // Helpers de maquetacion reutilizables
    // =========================================================================

    private void addSectionHeader(Document document, PdfFonts fonts, String title) throws DocumentException {
        PdfPTable header = new PdfPTable(1);
        header.setWidthPercentage(100f);
        header.setSpacingBefore(8f);
        header.setSpacingAfter(5f);
        header.setKeepTogether(true);

        PdfPCell cell = new PdfPCell(new Phrase(clean(title), fonts.sectionTitle));
        cell.setBackgroundColor(ACCENT_BG);
        cell.setBorder(Rectangle.LEFT | Rectangle.BOTTOM);
        cell.setBorderColorLeft(NAVY);
        cell.setBorderWidthLeft(3f);
        cell.setBorderColorBottom(BORDER_SOFT);
        cell.setBorderWidthBottom(0.75f);
        cell.setPaddingTop(5f);
        cell.setPaddingBottom(5f);
        cell.setPaddingLeft(8f);
        cell.setPaddingRight(8f);
        header.addCell(cell);

        document.add(header);
    }

    private void addTableSubTitleAndHeader(
            PdfPTable table,
            PdfFonts fonts,
            String subtitle,
            String[] headers,
            int[] alignments
    ) {
        PdfPCell titleCell = new PdfPCell(new Phrase(clean(subtitle), fonts.subSectionTitle));
        titleCell.setColspan(headers.length);
        titleCell.setBorder(Rectangle.NO_BORDER);
        titleCell.setBackgroundColor(WHITE);
        titleCell.setPaddingTop(4f);
        titleCell.setPaddingBottom(9f);
        titleCell.setPaddingLeft(0f);
        titleCell.setPaddingRight(0f);
        table.addCell(titleCell);

        addTableHeader(table, fonts, headers, alignments);
        table.setHeaderRows(2);
    }

    private void addMetaPair(PdfPTable table, PdfFonts fonts, String label, String value) {
        PdfPCell lCell = new PdfPCell(new Phrase(clean(label), fonts.metaLabel));
        lCell.setBackgroundColor(ZEBRA_BG);
        lCell.setBorderColor(BORDER_SOFT);
        lCell.setBorderWidth(0.5f);
        lCell.setPadding(5f);
        table.addCell(lCell);

        PdfPCell vCell = new PdfPCell(new Phrase(clean(value), fonts.metaValue));
        vCell.setBackgroundColor(WHITE);
        vCell.setBorderColor(BORDER_SOFT);
        vCell.setBorderWidth(0.5f);
        vCell.setPadding(5f);
        table.addCell(vCell);
    }

    private PdfPCell createKpiCell(
            PdfFonts fonts,
            String label,
            String value,
            String subtext,
            Color bg,
            Color valueColor
    ) {
        PdfPCell cell = new PdfPCell();
        cell.setBackgroundColor(bg);
        cell.setBorderColor(BORDER_SOFT);
        cell.setBorderWidth(0.75f);
        cell.setPaddingTop(6f);
        cell.setPaddingBottom(6f);
        cell.setPaddingLeft(7f);
        cell.setPaddingRight(7f);

        Paragraph pLabel = new Paragraph(clean(label), fonts.kpiLabel);
        pLabel.setSpacingAfter(2f);
        cell.addElement(pLabel);

        Font valFont = new Font(fonts.baseBold, 11.5f, Font.NORMAL, valueColor);
        Paragraph pVal = new Paragraph(clean(value), valFont);
        pVal.setSpacingAfter(2f);
        cell.addElement(pVal);

        Paragraph pSub = new Paragraph(clean(subtext), fonts.kpiSub);
        cell.addElement(pSub);

        return cell;
    }

    private PdfPTable createStandardTable(float[] widths) {
        PdfPTable table = new PdfPTable(widths);
        table.setWidthPercentage(100f);
        table.setHeaderRows(1);
        table.setSplitLate(false);
        table.setSplitRows(true);
        table.setSpacingAfter(4f);
        return table;
    }

    private void addTableHeader(PdfPTable table, PdfFonts fonts, String[] headers, int[] alignments) {
        for (int i = 0; i < headers.length; i++) {
            PdfPCell cell = new PdfPCell(new Phrase(clean(headers[i]), fonts.tableHeader));
            cell.setBackgroundColor(NAVY);
            cell.setBorderColor(NAVY);
            cell.setBorderWidth(0.5f);
            cell.setHorizontalAlignment(alignments[i]);
            cell.setVerticalAlignment(Element.ALIGN_MIDDLE);
            cell.setPaddingTop(5.5f);
            cell.setPaddingBottom(5.5f);
            cell.setPaddingLeft(5f);
            cell.setPaddingRight(5f);
            table.addCell(cell);
        }
    }

    private void addDataRow(PdfPTable table, PdfFonts fonts, boolean zebra, String[] values, int[] alignments) {
        Color bg = zebra ? ZEBRA_BG : WHITE;
        for (int i = 0; i < values.length; i++) {
            table.addCell(createDataCell(values[i], fonts.tableCell, bg, alignments[i]));
        }
    }

    private void addTotalRow(PdfPTable table, PdfFonts fonts, String[] values, int[] alignments) {
        for (int i = 0; i < values.length; i++) {
            PdfPCell cell = createDataCell(values[i], fonts.tableTotal, ACCENT_BG, alignments[i]);
            cell.setBorderColorTop(NAVY);
            cell.setBorderWidthTop(1f);
            table.addCell(cell);
        }
    }

    private PdfPCell createDataCell(String text, Font font, Color bg, int alignment) {
        PdfPCell cell = new PdfPCell(new Phrase(clean(text), font));
        cell.setBackgroundColor(bg);
        cell.setBorderColor(BORDER_SOFT);
        cell.setBorderWidth(0.5f);
        cell.setHorizontalAlignment(alignment);
        cell.setVerticalAlignment(Element.ALIGN_MIDDLE);
        cell.setPaddingTop(4.5f);
        cell.setPaddingBottom(4.5f);
        cell.setPaddingLeft(5f);
        cell.setPaddingRight(5f);
        return cell;
    }

    private PdfPCell createCompactCell(String text, Font font, Color bg, int alignment) {
        PdfPCell cell = new PdfPCell(new Phrase(clean(text), font));
        cell.setBackgroundColor(bg);
        cell.setBorderColor(BORDER_SOFT);
        cell.setBorderWidth(0.5f);
        cell.setHorizontalAlignment(alignment);
        cell.setVerticalAlignment(Element.ALIGN_MIDDLE);
        cell.setPaddingTop(3.8f);
        cell.setPaddingBottom(3.8f);
        cell.setPaddingLeft(4f);
        cell.setPaddingRight(4f);
        return cell;
    }

    private void addMethodNote(Document document, PdfFonts fonts, String text) throws DocumentException {
        Paragraph p = new Paragraph(clean(text), fonts.noteItalic);
        p.setSpacingBefore(2f);
        p.setSpacingAfter(8f);
        document.add(p);
    }

    private void addEmptyNotice(Document document, PdfFonts fonts, String text) throws DocumentException {
        PdfPTable box = new PdfPTable(1);
        box.setWidthPercentage(100f);
        box.setSpacingAfter(8f);
        box.setKeepTogether(true);
        PdfPCell cell = new PdfPCell(new Phrase(clean(text), fonts.tableCellMuted));
        cell.setBackgroundColor(ZEBRA_BG);
        cell.setBorderColor(BORDER_SOFT);
        cell.setBorderWidth(0.5f);
        cell.setPadding(7f);
        box.addCell(cell);
        document.add(box);
    }

    private void addSpacer(Document document, float pts) throws DocumentException {
        Paragraph p = new Paragraph(" ");
        p.setLeading(pts);
        document.add(p);
    }

    // =========================================================================
    // Formateadores seguros de moneda, enteros, porcentajes, fechas y CP1252
    // =========================================================================

    private static BigDecimal safeMoney(BigDecimal val) {
        return val != null ? val.setScale(2, RoundingMode.HALF_UP) : CERO;
    }

    private static DecimalFormat usdFormat() {
        DecimalFormatSymbols symbols = new DecimalFormatSymbols(Locale.US);
        symbols.setGroupingSeparator(',');
        symbols.setDecimalSeparator('.');
        return new DecimalFormat("#,##0.00", symbols);
    }

    private static DecimalFormat intFormat() {
        DecimalFormatSymbols symbols = new DecimalFormatSymbols(Locale.US);
        symbols.setGroupingSeparator(',');
        return new DecimalFormat("#,##0", symbols);
    }

    private static String formatCountLabel(int count, String singular, String plural) {
        return formatInt(count) + " " + (Math.abs(count) == 1 ? singular : plural);
    }

    private static String formatUsd(BigDecimal value) {
        BigDecimal v = safeMoney(value);
        if (v.compareTo(BigDecimal.ZERO) < 0) {
            return "-$" + usdFormat().format(v.abs());
        }
        return "$" + usdFormat().format(v);
    }

    private static String formatSignedUsd(BigDecimal value) {
        BigDecimal v = safeMoney(value);
        int cmp = v.compareTo(BigDecimal.ZERO);
        if (cmp > 0) {
            return "+$" + usdFormat().format(v);
        }
        if (cmp < 0) {
            return "-$" + usdFormat().format(v.abs());
        }
        return "$0.00";
    }

    private static String formatInt(int value) {
        return intFormat().format(value);
    }

    private static String formatSignedInt(int value) {
        if (value > 0) {
            return "+" + intFormat().format(value);
        }
        return intFormat().format(value);
    }

    private static String formatPercent(BigDecimal pct) {
        if (pct == null) {
            return "N/A";
        }
        return usdFormat().format(pct.setScale(2, RoundingMode.HALF_UP)) + "%";
    }

    private static String sharePercent(BigDecimal part, BigDecimal total) {
        if (total == null || total.compareTo(BigDecimal.ZERO) <= 0) {
            return "N/A";
        }
        BigDecimal pct = safeMoney(part).multiply(CIEN).divide(total, 2, RoundingMode.HALF_UP);
        return formatPercent(pct);
    }

    private static ZoneId resolveZone(String zonaHoraria) {
        if (zonaHoraria != null && !zonaHoraria.isBlank()) {
            try {
                return ZoneId.of(zonaHoraria.trim());
            } catch (Exception ignored) {
                return ZONA_DEFECTO;
            }
        }
        return ZONA_DEFECTO;
    }

    private static String formatDateTime(OffsetDateTime odt, ZoneId zona) {
        if (odt == null) {
            return "—";
        }
        return odt.atZoneSameInstant(zona).format(FMT_FECHA_HORA);
    }

    private static String formatDateShort(OffsetDateTime odt, ZoneId zona) {
        if (odt == null) {
            return "—";
        }
        return odt.atZoneSameInstant(zona).format(FMT_FECHA_CORTA);
    }

    private static String resolveText(String candidate, String fallback) {
        return (candidate != null && !candidate.isBlank()) ? candidate : fallback;
    }

    private static String clean(String value) {
        if (value == null) {
            return "";
        }
        String normalized = value.replace("\r\n", "\n").replace('\r', '\n');
        byte[] encoded = normalized.getBytes(CP1252);
        return new String(encoded, CP1252);
    }

    // =========================================================================
    // Fuentes CP1252 estándar (compatible 100% con Alpine headless sin fontconfig)
    // =========================================================================

    private static final class PdfFonts {
        final BaseFont baseRegular;
        final BaseFont baseBold;
        final BaseFont baseItalic;

        final Font bannerBrand;
        final Font bannerTitle;
        final Font bannerSub;
        final Font bannerMetaLabel;
        final Font bannerMetaValue;
        final Font sriTitle;
        final Font sriDesc;
        final Font sriFooter;
        final Font sectionTitle;
        final Font subSectionTitle;
        final Font metaLabel;
        final Font metaValue;
        final Font kpiLabel;
        final Font kpiSub;
        final Font tableHeader;
        final Font tableCell;
        final Font tableCellBold;
        final Font tableCellMuted;
        final Font tableCellSuccess;
        final Font tableCellDanger;
        final Font tableTotal;
        final Font tableCompact;
        final Font tableCompactBold;
        final Font tableCompactSuccess;
        final Font tableCompactDanger;
        final Font body;
        final Font noteText;
        final Font noteItalic;
        final Font noteMuted;
        final Font runningHeaderBold;
        final Font runningHeaderMuted;
        final Font pageFooter;

        PdfFonts() throws DocumentException, IOException {
            this.baseRegular = BaseFont.createFont(BaseFont.HELVETICA, BaseFont.CP1252, BaseFont.NOT_EMBEDDED);
            this.baseBold = BaseFont.createFont(BaseFont.HELVETICA_BOLD, BaseFont.CP1252, BaseFont.NOT_EMBEDDED);
            this.baseItalic = BaseFont.createFont(BaseFont.HELVETICA_OBLIQUE, BaseFont.CP1252, BaseFont.NOT_EMBEDDED);

            this.bannerBrand = new Font(baseBold, 15f, Font.NORMAL, WHITE);
            this.bannerTitle = new Font(baseBold, 10.5f, Font.NORMAL, WHITE);
            this.bannerSub = new Font(baseRegular, 8.5f, Font.NORMAL, SUBTITLE_LIGHT);
            this.bannerMetaLabel = new Font(baseBold, 7.5f, Font.NORMAL, SUBTITLE_LIGHT);
            this.bannerMetaValue = new Font(baseBold, 12f, Font.NORMAL, WHITE);

            this.sriTitle = new Font(baseBold, 8.8f, Font.NORMAL, SRI_TEXT);
            this.sriDesc = new Font(baseRegular, 7.5f, Font.NORMAL, SRI_TEXT);
            this.sriFooter = new Font(baseBold, 7.5f, Font.NORMAL, SRI_TEXT);

            this.sectionTitle = new Font(baseBold, 9.5f, Font.NORMAL, NAVY);
            this.subSectionTitle = new Font(baseBold, 8.5f, Font.NORMAL, SLATE_BLUE);
            this.metaLabel = new Font(baseBold, 8f, Font.NORMAL, TEXT_MUTED);
            this.metaValue = new Font(baseRegular, 8.2f, Font.NORMAL, TEXT_DARK);

            this.kpiLabel = new Font(baseBold, 7f, Font.NORMAL, TEXT_MUTED);
            this.kpiSub = new Font(baseRegular, 7.2f, Font.NORMAL, TEXT_MUTED);

            this.tableHeader = new Font(baseBold, 7.8f, Font.NORMAL, WHITE);
            this.tableCell = new Font(baseRegular, 8f, Font.NORMAL, TEXT_DARK);
            this.tableCellBold = new Font(baseBold, 8f, Font.NORMAL, TEXT_DARK);
            this.tableCellMuted = new Font(baseItalic, 7.6f, Font.NORMAL, TEXT_MUTED);
            this.tableCellSuccess = new Font(baseBold, 8f, Font.NORMAL, SUCCESS_TEXT);
            this.tableCellDanger = new Font(baseBold, 8f, Font.NORMAL, DANGER_TEXT);
            this.tableTotal = new Font(baseBold, 8.2f, Font.NORMAL, NAVY);

            this.tableCompact = new Font(baseRegular, 7.2f, Font.NORMAL, TEXT_DARK);
            this.tableCompactBold = new Font(baseBold, 7.2f, Font.NORMAL, TEXT_DARK);
            this.tableCompactSuccess = new Font(baseBold, 7.2f, Font.NORMAL, SUCCESS_TEXT);
            this.tableCompactDanger = new Font(baseBold, 7.2f, Font.NORMAL, DANGER_TEXT);

            this.body = new Font(baseRegular, 8.3f, Font.NORMAL, TEXT_DARK);
            this.noteText = new Font(baseRegular, 7.6f, Font.NORMAL, TEXT_DARK);
            this.noteItalic = new Font(baseItalic, 7.5f, Font.NORMAL, TEXT_MUTED);
            this.noteMuted = new Font(baseBold, 7.5f, Font.NORMAL, TEXT_MUTED);

            this.runningHeaderBold = new Font(baseBold, 8f, Font.NORMAL, NAVY);
            this.runningHeaderMuted = new Font(baseRegular, 8f, Font.NORMAL, TEXT_MUTED);
            this.pageFooter = new Font(baseRegular, 7.5f, Font.NORMAL, TEXT_MUTED);
        }
    }

    // =========================================================================
    // Encabezado repetido (paginas 2+) y pie de pagina con total exacto de paginas
    // =========================================================================

    private static final class InformePageEvent extends PdfPageEventHelper {
        private final PdfFonts fonts;
        private final String numeroInforme;
        private final String periodoEtiqueta;
        private final String leyendaSri;
        private PdfTemplate totalPagesTemplate;
        private int totalPages = 0;

        InformePageEvent(PdfFonts fonts, String numeroInforme, String periodoEtiqueta, String leyendaSri) {
            this.fonts = fonts;
            this.numeroInforme = numeroInforme;
            this.periodoEtiqueta = periodoEtiqueta;
            this.leyendaSri = leyendaSri;
        }

        @Override
        public void onOpenDocument(PdfWriter writer, Document document) {
            this.totalPagesTemplate = writer.getDirectContent().createTemplate(28f, 12f);
        }

        @Override
        public void onEndPage(PdfWriter writer, Document document) {
            int currentPage = document.getPageNumber();
            this.totalPages = Math.max(this.totalPages, currentPage);

            PdfContentByte cb = writer.getDirectContent();
            float left = document.left();
            float right = document.right();
            float top = document.top();
            float bottom = document.bottom();

            // Encabezado compacto en paginas 2 en adelante
            if (currentPage > 1) {
                float headerY = top + 18f;
                ColumnText.showTextAligned(
                        cb,
                        Element.ALIGN_LEFT,
                        new Phrase(NOMBRE_SISTEMA + " · Informe de Cierre Mensual Gerencial", fonts.runningHeaderBold),
                        left,
                        headerY,
                        0
                );
                ColumnText.showTextAligned(
                        cb,
                        Element.ALIGN_RIGHT,
                        new Phrase(numeroInforme + "  |  " + periodoEtiqueta, fonts.runningHeaderMuted),
                        right,
                        headerY,
                        0
                );
                cb.saveState();
                cb.setColorStroke(BORDER_SOFT);
                cb.setLineWidth(0.75f);
                cb.moveTo(left, top + 10f);
                cb.lineTo(right, top + 10f);
                cb.stroke();
                cb.restoreState();
            }

            // Pie de pagina en todas las paginas: linea + leyenda SRI + Pagina X de Y
            float lineY = bottom - 12f;
            float footerY = bottom - 24f;
            cb.saveState();
            cb.setColorStroke(BORDER_SOFT);
            cb.setLineWidth(0.75f);
            cb.moveTo(left, lineY);
            cb.lineTo(right, lineY);
            cb.stroke();
            cb.restoreState();

            ColumnText.showTextAligned(
                    cb,
                    Element.ALIGN_LEFT,
                    new Phrase(leyendaSri, fonts.sriFooter),
                    left,
                    footerY,
                    0
            );

            String pagePrefix = "Página " + currentPage + " de";
            float templateReserve = 20f;
            float textRightX = right - templateReserve;

            ColumnText.showTextAligned(
                    cb,
                    Element.ALIGN_RIGHT,
                    new Phrase(pagePrefix, fonts.pageFooter),
                    textRightX,
                    footerY,
                    0
            );
            cb.addTemplate(totalPagesTemplate, textRightX, footerY - 2f);
        }

        @Override
        public void onCloseDocument(PdfWriter writer, Document document) {
            totalPagesTemplate.beginText();
            totalPagesTemplate.setFontAndSize(fonts.baseRegular, 7.5f);
            totalPagesTemplate.setColorFill(TEXT_MUTED);
            totalPagesTemplate.setTextMatrix(0f, 2f);
            totalPagesTemplate.showText(" " + totalPages);
            totalPagesTemplate.endText();
        }
    }
}

