package com.comercialpos.controller;

import com.comercialpos.domain.entity.TipoAjusteInventario;
import com.comercialpos.dto.inventario.BajaDanoInventarioRequest;
import com.comercialpos.dto.inventario.CorreccionInventarioRequest;
import com.comercialpos.dto.inventario.EntradaInventarioRequest;
import com.comercialpos.dto.inventario.EntradaInventarioResponse;
import com.comercialpos.dto.inventario.ExistenciaVarianteResponse;
import com.comercialpos.dto.inventario.MovimientoInventarioResponse;
import com.comercialpos.security.AuthenticatedUser;
import com.comercialpos.service.InventarioService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/inventario")
public class InventarioController {

    private final InventarioService inventarioService;

    public InventarioController(InventarioService inventarioService) {
        this.inventarioService = inventarioService;
    }

    @PostMapping("/entradas")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR', 'ENCARGADO_INVENTARIO')")
    public ResponseEntity<EntradaInventarioResponse> registrarEntrada(
            @Valid @RequestBody EntradaInventarioRequest request,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        EntradaInventarioResponse response = inventarioService.registrarEntrada(request, authenticatedUser);
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @PostMapping("/correcciones")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR', 'ENCARGADO_INVENTARIO')")
    public ResponseEntity<MovimientoInventarioResponse> registrarCorreccion(
            @Valid @RequestBody CorreccionInventarioRequest request,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        MovimientoInventarioResponse response =
                inventarioService.registrarCorreccion(request, authenticatedUser);
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @PostMapping("/bajas-danos")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR', 'ENCARGADO_INVENTARIO')")
    public ResponseEntity<MovimientoInventarioResponse> registrarBajaDano(
            @Valid @RequestBody BajaDanoInventarioRequest request,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        MovimientoInventarioResponse response =
                inventarioService.registrarBajaDano(request, authenticatedUser);
        return ResponseEntity.status(HttpStatus.CREATED).body(response);
    }

    @GetMapping("/existencias")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR', 'ENCARGADO_INVENTARIO', 'CAJERO')")
    public ResponseEntity<List<ExistenciaVarianteResponse>> listarExistencias(
            @RequestParam(required = false) Long categoriaId,
            @RequestParam(defaultValue = "false") boolean soloActivas,
            @RequestParam(defaultValue = "false") boolean soloConStock,
            @RequestParam(required = false) String q
    ) {
        return ResponseEntity.ok(
                inventarioService.listarExistencias(categoriaId, soloActivas, soloConStock, q)
        );
    }

    @GetMapping("/movimientos")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR', 'ENCARGADO_INVENTARIO')")
    public ResponseEntity<List<MovimientoInventarioResponse>> listarMovimientos(
            @RequestParam(required = false) Long varianteId,
            @RequestParam(required = false) TipoAjusteInventario tipoAjuste,
            @RequestParam(required = false) String q,
            @RequestParam(required = false) Integer limite
    ) {
        return ResponseEntity.ok(
                inventarioService.listarMovimientos(varianteId, tipoAjuste, q, limite)
        );
    }
}
