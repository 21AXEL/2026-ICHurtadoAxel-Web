package com.comercialpos.controller;

import com.comercialpos.dto.plansepare.AbonoPlanSepareResponse;
import com.comercialpos.dto.plansepare.AbonoRegistroResultado;
import com.comercialpos.dto.plansepare.CrearPlanSepareRequest;
import com.comercialpos.dto.plansepare.PlanSepareRegistroResultado;
import com.comercialpos.dto.plansepare.PlanSepareResponse;
import com.comercialpos.dto.plansepare.RegistrarAbonoPlanSepareRequest;
import com.comercialpos.dto.plansepare.RegistrarAbonoPlanSepareResponse;
import com.comercialpos.dto.venta.CotizacionVentaResponse;
import com.comercialpos.dto.venta.CotizarVentaRequest;
import com.comercialpos.security.AuthenticatedUser;
import com.comercialpos.service.PlanSepareService;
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
@RequestMapping("/api/planes-separe")
public class PlanSepareController {

    public static final String IDEMPOTENCY_KEY_HEADER = VentaController.IDEMPOTENCY_KEY_HEADER;
    public static final String IDEMPOTENT_REPLAY_HEADER = VentaController.IDEMPOTENT_REPLAY_HEADER;

    private final PlanSepareService planSepareService;

    public PlanSepareController(PlanSepareService planSepareService) {
        this.planSepareService = planSepareService;
    }

    @PostMapping("/cotizar")
    @PreAuthorize("hasAnyRole('CAJERO', 'ADMINISTRADOR')")
    public ResponseEntity<CotizacionVentaResponse> cotizarPlanSepare(
            @Valid @RequestBody CotizarVentaRequest request,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(planSepareService.cotizarPlanSepare(request, authenticatedUser));
    }

    @PostMapping
    @PreAuthorize("hasAnyRole('CAJERO', 'ADMINISTRADOR')")
    public ResponseEntity<PlanSepareResponse> crearPlanSepare(
            @Valid @RequestBody CrearPlanSepareRequest request,
            @RequestHeader(value = IDEMPOTENCY_KEY_HEADER, required = false) String idempotencyKey,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        PlanSepareRegistroResultado resultado = planSepareService.crearPlanSepare(
                request,
                idempotencyKey,
                authenticatedUser
        );
        if (resultado.idempotentReplay()) {
            return ResponseEntity.ok()
                    .header(IDEMPOTENT_REPLAY_HEADER, "true")
                    .body(resultado.plan());
        }
        return ResponseEntity.status(HttpStatus.CREATED).body(resultado.plan());
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('CAJERO', 'ADMINISTRADOR')")
    public ResponseEntity<List<PlanSepareResponse>> listarPlanes(
            @RequestParam(required = false) String q,
            @RequestParam(required = false) String estado,
            @RequestParam(required = false) Long clienteId,
            @RequestParam(required = false) Integer limite,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(
                planSepareService.listarPlanes(q, estado, clienteId, limite, authenticatedUser)
        );
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAnyRole('CAJERO', 'ADMINISTRADOR')")
    public ResponseEntity<PlanSepareResponse> obtenerPlanPorId(
            @PathVariable Long id,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(planSepareService.obtenerPlanPorId(id, authenticatedUser));
    }

    @GetMapping("/{id}/abonos")
    @PreAuthorize("hasAnyRole('CAJERO', 'ADMINISTRADOR')")
    public ResponseEntity<List<AbonoPlanSepareResponse>> listarAbonosPlan(
            @PathVariable Long id,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(planSepareService.listarAbonosPlan(id, authenticatedUser));
    }

    @PostMapping("/{id}/abonos")
    @PreAuthorize("hasAnyRole('CAJERO', 'ADMINISTRADOR')")
    public ResponseEntity<RegistrarAbonoPlanSepareResponse> registrarAbono(
            @PathVariable Long id,
            @Valid @RequestBody RegistrarAbonoPlanSepareRequest request,
            @RequestHeader(value = IDEMPOTENCY_KEY_HEADER, required = false) String idempotencyKey,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        AbonoRegistroResultado resultado = planSepareService.registrarAbono(
                id,
                request,
                idempotencyKey,
                authenticatedUser
        );
        if (resultado.idempotentReplay()) {
            return ResponseEntity.ok()
                    .header(IDEMPOTENT_REPLAY_HEADER, "true")
                    .body(resultado.resultado());
        }
        return ResponseEntity.status(HttpStatus.CREATED).body(resultado.resultado());
    }

    @PostMapping("/{id}/entregar")
    @PreAuthorize("hasAnyRole('CAJERO', 'ADMINISTRADOR')")
    public ResponseEntity<PlanSepareResponse> entregarPlanSepare(
            @PathVariable Long id,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(planSepareService.entregarPlanSepare(id, authenticatedUser));
    }
}
