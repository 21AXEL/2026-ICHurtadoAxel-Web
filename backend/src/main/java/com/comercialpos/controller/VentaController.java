package com.comercialpos.controller;

import com.comercialpos.dto.venta.CotizacionVentaResponse;
import com.comercialpos.dto.venta.CotizarVentaRequest;
import com.comercialpos.dto.venta.CrearVentaRequest;
import com.comercialpos.dto.venta.VentaRegistroResultado;
import com.comercialpos.dto.venta.VentaResponse;
import com.comercialpos.security.AuthenticatedUser;
import com.comercialpos.service.VentaService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/ventas")
public class VentaController {

    public static final String IDEMPOTENCY_KEY_HEADER = "Idempotency-Key";
    public static final String IDEMPOTENT_REPLAY_HEADER = "X-Idempotent-Replay";

    private final VentaService ventaService;

    public VentaController(VentaService ventaService) {
        this.ventaService = ventaService;
    }

    @PostMapping("/cotizar")
    @PreAuthorize("hasAnyRole('CAJERO', 'ADMINISTRADOR')")
    public ResponseEntity<CotizacionVentaResponse> cotizarVenta(
            @Valid @RequestBody CotizarVentaRequest request,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(ventaService.cotizarVenta(request, authenticatedUser));
    }

    @PostMapping
    @PreAuthorize("hasAnyRole('CAJERO', 'ADMINISTRADOR')")
    public ResponseEntity<VentaResponse> registrarVenta(
            @Valid @RequestBody CrearVentaRequest request,
            @RequestHeader(value = IDEMPOTENCY_KEY_HEADER, required = false) String idempotencyKey,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        VentaRegistroResultado resultado = ventaService.registrarVenta(request, idempotencyKey, authenticatedUser);
        if (resultado.idempotentReplay()) {
            return ResponseEntity.ok()
                    .header(IDEMPOTENT_REPLAY_HEADER, "true")
                    .body(resultado.venta());
        }
        return ResponseEntity.status(HttpStatus.CREATED).body(resultado.venta());
    }

    @GetMapping("/mias")
    @PreAuthorize("hasAnyRole('CAJERO', 'ADMINISTRADOR')")
    public ResponseEntity<List<VentaResponse>> listarMisVentas(
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser,
            @RequestParam(required = false) Long sesionCajaId,
            @RequestParam(required = false) Integer limite
    ) {
        return ResponseEntity.ok(ventaService.listarMisVentas(authenticatedUser, sesionCajaId, limite));
    }

    @GetMapping("/mi-caja-actual")
    @PreAuthorize("hasAnyRole('CAJERO', 'ADMINISTRADOR')")
    public ResponseEntity<List<VentaResponse>> listarVentasMiCajaActual(
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser,
            @RequestParam(required = false) Integer limite
    ) {
        return ResponseEntity.ok(ventaService.listarVentasMiCajaActual(authenticatedUser, limite));
    }

    @GetMapping("/sesion/{sesionCajaId}")
    @PreAuthorize("hasAnyRole('CAJERO', 'ADMINISTRADOR')")
    public ResponseEntity<List<VentaResponse>> listarVentasPorSesion(
            @PathVariable Long sesionCajaId,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser,
            @RequestParam(required = false) Integer limite
    ) {
        return ResponseEntity.ok(ventaService.listarVentasPorSesion(sesionCajaId, authenticatedUser, limite));
    }

    @GetMapping
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public ResponseEntity<List<VentaResponse>> listarVentasSupervision(
            @RequestParam(required = false) Long sesionCajaId,
            @RequestParam(required = false) Long usuarioId,
            @RequestParam(required = false) Integer limite
    ) {
        return ResponseEntity.ok(ventaService.listarVentasSupervision(sesionCajaId, usuarioId, limite));
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAnyRole('CAJERO', 'ADMINISTRADOR')")
    public ResponseEntity<VentaResponse> obtenerVentaPorId(
            @PathVariable Long id,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(ventaService.obtenerVentaPorId(id, authenticatedUser));
    }
}

