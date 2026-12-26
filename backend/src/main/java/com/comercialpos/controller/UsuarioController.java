package com.comercialpos.controller;

import com.comercialpos.dto.usuario.ActualizarUsuarioRequest;
import com.comercialpos.dto.usuario.CambiarEstadoUsuarioRequest;
import com.comercialpos.dto.usuario.CreateUsuarioRequest;
import com.comercialpos.dto.usuario.RestablecerPasswordRequest;
import com.comercialpos.dto.usuario.UsuarioResponse;
import com.comercialpos.security.AuthenticatedUser;
import com.comercialpos.service.UsuarioService;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/usuarios")
@PreAuthorize("hasRole('ADMINISTRADOR')")
public class UsuarioController {

    private final UsuarioService usuarioService;

    public UsuarioController(UsuarioService usuarioService) {
        this.usuarioService = usuarioService;
    }

    @PostMapping
    public ResponseEntity<UsuarioResponse> crearEmpleado(@Valid @RequestBody CreateUsuarioRequest request) {
        UsuarioResponse created = usuarioService.crearEmpleado(request);
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    @GetMapping
    public ResponseEntity<List<UsuarioResponse>> listarUsuarios() {
        return ResponseEntity.ok(usuarioService.listarUsuarios());
    }

    @GetMapping("/{id}")
    public ResponseEntity<UsuarioResponse> obtenerUsuarioPorId(@PathVariable Long id) {
        return ResponseEntity.ok(usuarioService.obtenerUsuarioPorId(id));
    }

    @PutMapping("/{id}")
    public ResponseEntity<UsuarioResponse> actualizarEmpleado(
            @PathVariable Long id,
            @Valid @RequestBody ActualizarUsuarioRequest request
    ) {
        return ResponseEntity.ok(usuarioService.actualizarEmpleado(id, request));
    }

    @PatchMapping("/{id}/estado")
    public ResponseEntity<UsuarioResponse> cambiarEstadoEmpleado(
            @PathVariable Long id,
            @Valid @RequestBody CambiarEstadoUsuarioRequest request,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(usuarioService.cambiarEstadoEmpleado(id, request, authenticatedUser));
    }

    @PatchMapping("/{id}/password")
    public ResponseEntity<UsuarioResponse> restablecerPasswordEmpleado(
            @PathVariable Long id,
            @Valid @RequestBody RestablecerPasswordRequest request,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(usuarioService.restablecerPasswordEmpleado(id, request, authenticatedUser));
    }
}
