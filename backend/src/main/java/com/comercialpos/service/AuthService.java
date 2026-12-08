package com.comercialpos.service;

import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.dto.auth.LoginRequest;
import com.comercialpos.dto.auth.LoginResponse;
import com.comercialpos.dto.auth.UsuarioProfileResponse;
import com.comercialpos.exception.UnauthorizedException;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.security.AuthenticatedUser;
import com.comercialpos.security.JwtService;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class AuthService {

    private static final String INVALID_CREDENTIALS_MESSAGE = "Credenciales inválidas o usuario inactivo";

    private final UsuarioRepository usuarioRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;

    public AuthService(
            UsuarioRepository usuarioRepository,
            PasswordEncoder passwordEncoder,
            JwtService jwtService
    ) {
        this.usuarioRepository = usuarioRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
    }

    @Transactional(readOnly = true)
    public LoginResponse login(LoginRequest request) {
        String normalizedUsername = request.username().trim();
        Usuario usuario = usuarioRepository.findByUsername(normalizedUsername)
                .orElseThrow(() -> new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE));

        if (!usuario.isActivo() || !passwordEncoder.matches(request.password(), usuario.getPasswordHash())) {
            throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
        }

        String token = jwtService.generateToken(usuario);
        UsuarioProfileResponse profile = new UsuarioProfileResponse(
                usuario.getId(),
                usuario.getUsername(),
                usuario.getNombreCompleto(),
                usuario.getRol(),
                usuario.isActivo()
        );

        return new LoginResponse(token, "Bearer", jwtService.getExpirationSeconds(), profile);
    }

    public UsuarioProfileResponse obtenerPerfilActual(AuthenticatedUser authenticatedUser) {
        if (authenticatedUser == null || !authenticatedUser.activo()) {
            throw new UnauthorizedException(INVALID_CREDENTIALS_MESSAGE);
        }
        return new UsuarioProfileResponse(
                authenticatedUser.id(),
                authenticatedUser.username(),
                authenticatedUser.nombreCompleto(),
                authenticatedUser.rol(),
                authenticatedUser.activo()
        );
    }
}

