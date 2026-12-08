package com.comercialpos.dto.auth;

import com.comercialpos.domain.entity.RolUsuario;

public record UsuarioProfileResponse(
        Long id,
        String username,
        String nombreCompleto,
        RolUsuario rol,
        boolean activo
) {
}

