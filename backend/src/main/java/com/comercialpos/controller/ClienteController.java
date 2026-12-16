package com.comercialpos.controller;

import com.comercialpos.dto.cliente.ClienteResponse;
import com.comercialpos.dto.cliente.CrearClienteRequest;
import com.comercialpos.security.AuthenticatedUser;
import com.comercialpos.service.ClienteService;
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
@RequestMapping("/api/clientes")
public class ClienteController {

    private final ClienteService clienteService;

    public ClienteController(ClienteService clienteService) {
        this.clienteService = clienteService;
    }

    @GetMapping
    @PreAuthorize("hasAnyRole('CAJERO', 'ADMINISTRADOR')")
    public ResponseEntity<List<ClienteResponse>> listarClientes(
            @RequestParam(required = false) String q,
            @RequestParam(required = false) Boolean incluirConsumidorFinal,
            @RequestParam(required = false) Integer limite,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(
                clienteService.listarClientes(q, incluirConsumidorFinal, limite, authenticatedUser)
        );
    }

    @GetMapping("/{id}")
    @PreAuthorize("hasAnyRole('CAJERO', 'ADMINISTRADOR')")
    public ResponseEntity<ClienteResponse> obtenerClientePorId(
            @PathVariable Long id,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        return ResponseEntity.ok(clienteService.obtenerClientePorId(id, authenticatedUser));
    }

    @PostMapping
    @PreAuthorize("hasAnyRole('CAJERO', 'ADMINISTRADOR')")
    public ResponseEntity<ClienteResponse> registrarCliente(
            @Valid @RequestBody CrearClienteRequest request,
            @AuthenticationPrincipal AuthenticatedUser authenticatedUser
    ) {
        ClienteResponse creado = clienteService.registrarCliente(request, authenticatedUser);
        return ResponseEntity.status(HttpStatus.CREATED).body(creado);
    }
}

