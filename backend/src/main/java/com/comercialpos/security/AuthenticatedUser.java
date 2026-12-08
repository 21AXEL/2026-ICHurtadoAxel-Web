package com.comercialpos.security;

import com.comercialpos.domain.entity.RolUsuario;

public record AuthenticatedUser(
        Long id,
        String username,
        String nombreCompleto,
        RolUsuario rol,
        boolean activo
) {
}

