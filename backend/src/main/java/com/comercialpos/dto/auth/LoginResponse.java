package com.comercialpos.dto.auth;

public record LoginResponse(
        String token,
        String tokenType,
        long expiresInSeconds,
        UsuarioProfileResponse usuario
) {
}

