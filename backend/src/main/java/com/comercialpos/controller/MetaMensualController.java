package com.comercialpos.controller;

import com.comercialpos.dto.meta.GuardarMetaMensualRequest;
import com.comercialpos.dto.meta.ProgresoMetaMensualResponse;
import com.comercialpos.security.AuthenticatedUser;
import com.comercialpos.service.MetaMensualService;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/metas")
@PreAuthorize("hasRole('ADMINISTRADOR')")
public class MetaMensualController {

    private final MetaMensualService metaMensualService;

    public MetaMensualController(MetaMensualService metaMensualService) {
        this.metaMensualService = metaMensualService;
    }

    @GetMapping
    public ResponseEntity<List<ProgresoMetaMensualResponse>> listarMetas(
            @RequestParam(required = false) Integer anio,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(metaMensualService.listarMetas(anio, authenticatedUser));
    }

    @GetMapping("/{anio}/{mes}")
    public ResponseEntity<ProgresoMetaMensualResponse> obtenerMeta(
            @PathVariable int anio,
            @PathVariable int mes,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(metaMensualService.obtenerProgresoMeta(anio, mes, authenticatedUser));
    }

    @PutMapping("/{anio}/{mes}")
    public ResponseEntity<ProgresoMetaMensualResponse> guardarMeta(
            @PathVariable int anio,
            @PathVariable int mes,
            @Valid @RequestBody GuardarMetaMensualRequest request,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(
                metaMensualService.guardarMeta(anio, mes, request, authenticatedUser)
        );
    }
}

