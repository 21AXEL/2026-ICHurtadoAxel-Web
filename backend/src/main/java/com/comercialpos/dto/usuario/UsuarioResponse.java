package com.comercialpos.dto.usuario;

import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.Usuario;

import java.time.OffsetDateTime;

public record UsuarioResponse(
        Long id,
        String username,
        String nombreCompleto,
        RolUsuario rol,
        boolean activo,
        OffsetDateTime creadoEn
) {
    public static UsuarioResponse fromEntity(Usuario usuario) {
        return new UsuarioResponse(
                usuario.getId(),
                usuario.getUsername(),
                usuario.getNombreCompleto(),
                usuario.getRol(),
                usuario.isActivo(),
                usuario.getCreadoEn()
        );
    }
}

