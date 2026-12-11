package com.comercialpos.controller;

import com.comercialpos.dto.catalogo.VarianteRequest;
import com.comercialpos.dto.catalogo.VarianteResponse;
import com.comercialpos.service.CatalogoService;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/variantes")
public class VarianteController {

    private final CatalogoService catalogoService;

    public VarianteController(CatalogoService catalogoService) {
        this.catalogoService = catalogoService;
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('ADMINISTRADOR', 'ENCARGADO_INVENTARIO', 'CAJERO')")
    public ResponseEntity<List<VarianteResponse>> listarVariantes(
            @RequestParam(required = false) Long productoId,
            @RequestParam(defaultValue = "false") boolean soloActivas,
            @RequestParam(required = false) String q
    ) {
        return ResponseEntity.ok(catalogoService.listarVariantes(productoId, soloActivas, q));
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public ResponseEntity<VarianteResponse> actualizarVariante(
            @PathVariable Long id,
            @Valid @RequestBody VarianteRequest request
    ) {
        return ResponseEntity.ok(catalogoService.actualizarVariante(id, request));
    }
}

