package com.comercialpos.controller;

import com.comercialpos.domain.entity.EstadoSesionCaja;
import com.comercialpos.dto.caja.AbrirCajaRequest;
import com.comercialpos.dto.caja.CerrarCajaRequest;
import com.comercialpos.dto.caja.DetalleSesionCajaResponse;
import com.comercialpos.dto.caja.EstadoCajaActualResponse;
import com.comercialpos.dto.caja.SesionCajaResponse;
import com.comercialpos.security.AuthenticatedUser;
import com.comercialpos.service.CajaService;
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
@RequestMapping("/api/caja")
public class CajaController {

    private final CajaService cajaService;

    public CajaController(CajaService cajaService) {
        this.cajaService = cajaService;
    }

    @PostMapping("/abrir")
    @PreAuthorize("hasAnyRole('CAJERO', 'ADMINISTRADOR')")
    public ResponseEntity<SesionCajaResponse> abrirCaja(
            @Valid @RequestBody AbrirCajaRequest request,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        SesionCajaResponse response = cajaService.abrirCaja(request, authenticatedUser);
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @GetMapping("/actual")
    @PreAuthorize("hasAnyRole('CAJERO', 'ADMINISTRADOR')")
    public ResponseEntity<EstadoCajaActualResponse> obtenerCajaActual(
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(cajaService.obtenerCajaActual(authenticatedUser));
    }

    @GetMapping("/actual/resumen")
    @PreAuthorize("hasAnyRole('CAJERO', 'ADMINISTRADOR')")
    public ResponseEntity<DetalleSesionCajaResponse> obtenerResumenCajaActual(
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(cajaService.obtenerResumenCajaActual(authenticatedUser));
    }

    @PostMapping("/cerrar")
    @PreAuthorize("hasAnyRole('CAJERO', 'ADMINISTRADOR')")
    public ResponseEntity<DetalleSesionCajaResponse> cerrarCaja(
            @Valid @RequestBody CerrarCajaRequest request,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(cajaService.cerrarCaja(request, authenticatedUser));
    }

    @GetMapping("/mis-sesiones")
    @PreAuthorize("hasAnyRole('CAJERO', 'ADMINISTRADOR')")
    public ResponseEntity<List<SesionCajaResponse>> listarMisSesiones(
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser,
            @RequestParam(required = false) Integer limite
    ) {
        return ResponseEntity.ok(cajaService.listarMisSesiones(authenticatedUser, limite));
    }

    @GetMapping("/mis-sesiones/{id}/detalle")
    @PreAuthorize("hasAnyRole('CAJERO', 'ADMINISTRADOR')")
    public ResponseEntity<DetalleSesionCajaResponse> obtenerDetalleMiSesion(
            @PathVariable Long id,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(cajaService.obtenerDetalleMiSesion(id, authenticatedUser));
    }

    @GetMapping("/sesiones")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public ResponseEntity<List<SesionCajaResponse>> listarSesionesSupervision(
            @RequestParam(required = false) EstadoSesionCaja estado,
            @RequestParam(required = false) Long usuarioId,
            @RequestParam(required = false) Integer limite
    ) {
        return ResponseEntity.ok(cajaService.listarSesionesSupervision(estado, usuarioId, limite));
    }

    @GetMapping("/sesiones/{id}")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public ResponseEntity<SesionCajaResponse> obtenerSesionPorIdSupervision(
            @PathVariable Long id
    ) {
        return ResponseEntity.ok(cajaService.obtenerSesionPorIdSupervision(id));
    }

    @GetMapping("/sesiones/{id}/detalle")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public ResponseEntity<DetalleSesionCajaResponse> obtenerDetalleSesionSupervision(
            @PathVariable Long id
    ) {
        return ResponseEntity.ok(cajaService.obtenerDetalleSesionSupervision(id));
    }
}
