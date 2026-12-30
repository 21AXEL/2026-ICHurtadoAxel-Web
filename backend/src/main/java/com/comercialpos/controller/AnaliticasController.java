package com.comercialpos.controller;

import com.comercialpos.dto.analiticas.DashboardAnaliticasResponse;
import com.comercialpos.security.AuthenticatedUser;
import com.comercialpos.service.AnaliticasService;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;

@RestController
@RequestMapping("/api/analiticas")
@PreAuthorize("hasRole('ADMINISTRADOR')")
public class AnaliticasController {

    private final AnaliticasService analiticasService;

    public AnaliticasController(AnaliticasService analiticasService) {
        this.analiticasService = analiticasService;
    }

    @GetMapping("/dashboard")
    public ResponseEntity<DashboardAnaliticasResponse> obtenerDashboard(
            @RequestParam(required = false) Integer anio,
            @RequestParam(required = false) Integer mes,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate fechaInicio,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate fechaFin,
            @RequestParam(required = false) Integer mesesEvolucion,
            @RequestParam(required = false) Integer topLimite,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(
                analiticasService.obtenerDashboard(
                        anio,
                        mes,
                        fechaInicio,
                        fechaFin,
                        mesesEvolucion,
                        topLimite,
                        authenticatedUser
                )
        );
    }
}

