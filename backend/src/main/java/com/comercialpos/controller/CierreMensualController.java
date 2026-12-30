package com.comercialpos.controller;

import com.comercialpos.dto.cierre.CierreMensualResponse;
import com.comercialpos.dto.cierre.CierreMensualResumenResponse;
import com.comercialpos.dto.cierre.ConfirmarCierreMensualRequest;
import com.comercialpos.dto.cierre.PeriodoCierreDisponibleResponse;
import com.comercialpos.dto.cierre.PrevisualizacionCierreMensualResponse;
import com.comercialpos.security.AuthenticatedUser;
import com.comercialpos.service.CierreMensualService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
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

import java.util.List;

@RestController
@RequestMapping("/api/cierres-mensuales")
@PreAuthorize("hasRole('ADMINISTRADOR')")
public class CierreMensualController {

    private final CierreMensualService cierreMensualService;

    public CierreMensualController(CierreMensualService cierreMensualService) {
        this.cierreMensualService = cierreMensualService;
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
}

