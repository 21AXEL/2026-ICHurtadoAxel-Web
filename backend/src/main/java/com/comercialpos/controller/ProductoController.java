package com.comercialpos.controller;

import com.comercialpos.dto.catalogo.ProductoRequest;
import com.comercialpos.dto.catalogo.ProductoResponse;
import com.comercialpos.dto.catalogo.VarianteRequest;
import com.comercialpos.dto.catalogo.VarianteResponse;
import com.comercialpos.service.CatalogoService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/productos")
public class ProductoController {

    private final CatalogoService catalogoService;

    public ProductoController(CatalogoService catalogoService) {
        this.catalogoService = catalogoService;
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('ADMINISTRADOR', 'ENCARGADO_INVENTARIO', 'CAJERO')")
    public ResponseEntity<List<ProductoResponse>> listarProductos(
            @RequestParam(required = false) Long categoriaId,
            @RequestParam(defaultValue = "false") boolean soloActivos,
            @RequestParam(required = false) String q
    ) {
        return ResponseEntity.ok(catalogoService.listarProductos(categoriaId, soloActivos, q));
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR', 'ENCARGADO_INVENTARIO', 'CAJERO')")
    public ResponseEntity<ProductoResponse> obtenerProducto(@PathVariable Long id) {
        return ResponseEntity.ok(catalogoService.obtenerProducto(id));
    }

    @PostMapping
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public ResponseEntity<ProductoResponse> crearProducto(@Valid @RequestBody ProductoRequest request) {
        ProductoResponse created = catalogoService.crearProducto(request);
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @PutMapping("/{id}")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public ResponseEntity<ProductoResponse> actualizarProducto(
            @PathVariable Long id,
            @Valid @RequestBody ProductoRequest request
    ) {
        return ResponseEntity.ok(catalogoService.actualizarProducto(id, request));
    }

    @GetMapping("/{productoId}/variantes")
    @PreAuthorize("hasAnyRole('ADMINISTRADOR', 'ENCARGADO_INVENTARIO', 'CAJERO')")
    public ResponseEntity<List<VarianteResponse>> listarVariantesPorProducto(@PathVariable Long productoId) {
        return ResponseEntity.ok(catalogoService.listarVariantesPorProducto(productoId));
    }

    @PostMapping("/{productoId}/variantes")
    @PreAuthorize("hasRole('ADMINISTRADOR')")
    public ResponseEntity<VarianteResponse> crearVariante(
            @PathVariable Long productoId,
            @Valid @RequestBody VarianteRequest request
    ) {
        VarianteResponse created = catalogoService.crearVariante(productoId, request);
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }
}

