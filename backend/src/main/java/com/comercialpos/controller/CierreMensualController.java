package com.comercialpos.controller;

import com.comercialpos.dto.cierre.CierreMensualResponse;
import com.comercialpos.dto.cierre.CierreMensualResumenResponse;
import com.comercialpos.dto.cierre.ConfirmarCierreMensualRequest;
import com.comercialpos.dto.cierre.PeriodoCierreDisponibleResponse;
import com.comercialpos.dto.cierre.PrevisualizacionCierreMensualResponse;
import com.comercialpos.security.AuthenticatedUser;
import com.comercialpos.service.CierreMensualService;
import com.comercialpos.service.PdfInformeService;
import jakarta.validation.Valid;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;
import java.util.List;

@RestController
@RequestMapping("/api/cierres-mensuales")
@PreAuthorize("hasRole('ADMINISTRADOR')")
public class CierreMensualController {

    private final CierreMensualService cierreMensualService;
    private final PdfInformeService pdfInformeService;

    public CierreMensualController(
            CierreMensualService cierreMensualService,
            PdfInformeService pdfInformeService
    ) {
        this.cierreMensualService = cierreMensualService;
        this.pdfInformeService = pdfInformeService;
    }

    @GetMapping("/periodos-disponibles")
    public ResponseEntity<List<PeriodoCierreDisponibleResponse>> listarPeriodosDisponibles(
            @RequestParam(required = false) Integer anio,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(
                cierreMensualService.listarPeriodosDisponibles(anio, authenticatedUser)
        );
    }

    @GetMapping("/previsualizar")
    public ResponseEntity<PrevisualizacionCierreMensualResponse> previsualizarCierre(
            @RequestParam int anio,
            @RequestParam int mes,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(
                cierreMensualService.previsualizar(anio, mes, authenticatedUser)
        );
    }

    @PostMapping
    public ResponseEntity<CierreMensualResponse> confirmarCierre(
            @Valid @RequestBody ConfirmarCierreMensualRequest request,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        CierreMensualResponse cierre = cierreMensualService.confirmarCierre(request, authenticatedUser);
        return ResponseEntity.status(HttpStatus.CREATED).body(cierre);
    }

    @GetMapping
    public ResponseEntity<List<CierreMensualResumenResponse>> listarCierres(
            @RequestParam(required = false) Integer anio,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(
                cierreMensualService.listarCierres(anio, authenticatedUser)
        );
    }

    @GetMapping("/{id}")
    public ResponseEntity<CierreMensualResponse> obtenerCierrePorId(
            @PathVariable Long id,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(
                cierreMensualService.obtenerCierrePorId(id, authenticatedUser)
        );
    }

    @GetMapping("/periodo/{anio}/{mes}")
    public ResponseEntity<CierreMensualResponse> obtenerCierrePorPeriodo(
            @PathVariable int anio,
            @PathVariable int mes,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(
                cierreMensualService.obtenerCierrePorPeriodo(anio, mes, authenticatedUser)
        );
    }

    @GetMapping("/{id}/pdf")
    public ResponseEntity<byte[]> descargarInformePdf(
            @PathVariable Long id,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        CierreMensualResponse cierre = cierreMensualService.obtenerCierrePorId(id, authenticatedUser);
        byte[] pdfBytes = pdfInformeService.generarInformeCierreMensual(cierre);
        String filename = pdfInformeService.construirNombreArchivoCierre(cierre);

        ContentDisposition contentDisposition = ContentDisposition.attachment()
                .filename(filename, StandardCharsets.UTF_8)
                .build();

        return ResponseEntity.ok()
                .contentType(MediaType.APPLICATION_PDF)
                .contentLength(pdfBytes.length)
                .header(HttpHeaders.CONTENT_DISPOSITION, contentDisposition.toString())
                .header(HttpHeaders.CACHE_CONTROL, "no-store, no-cache, must-revalidate, private, max-age=0")
                .header(HttpHeaders.PRAGMA, "no-cache")
                .header(HttpHeaders.EXPIRES, "0")
                .header("X-Content-Type-Options", "nosniff")
                .body(pdfBytes);
    }
}

