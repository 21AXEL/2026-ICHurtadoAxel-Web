package com.comercialpos.service;

import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.dto.usuario.CreateUsuarioRequest;
import com.comercialpos.dto.usuario.UsuarioResponse;
import com.comercialpos.exception.BusinessConflictException;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.repository.UsuarioRepository;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

@Service
public class UsuarioService {

    private final UsuarioRepository usuarioRepository;
    private final PasswordEncoder passwordEncoder;

    public UsuarioService(UsuarioRepository usuarioRepository, PasswordEncoder passwordEncoder) {
        this.usuarioRepository = usuarioRepository;
        this.passwordEncoder = passwordEncoder;
    }

    @Transactional
    public UsuarioResponse crearEmpleado(CreateUsuarioRequest request) {
        if (request.rol() != RolUsuario.CAJERO && request.rol() != RolUsuario.ENCARGADO_INVENTARIO) {
            throw new BusinessValidationException(
                    "Solo se permite crear cuentas de empleados con rol CAJERO o ENCARGADO_INVENTARIO"
            );
        }

        String normalizedUsername = request.username().trim();
        String normalizedNombre = request.nombreCompleto().trim();

        if (usuarioRepository.existsByUsernameIgnoreCase(normalizedUsername)) {
            throw new BusinessConflictException("El nombre de usuario '" + normalizedUsername + "' ya está registrado");
        }

        String passwordHash = passwordEncoder.encode(request.password());
        Usuario empleado = new Usuario(
                normalizedUsername,
                passwordHash,
                normalizedNombre,
                request.rol(),
                true
        );

        Usuario guardado = usuarioRepository.save(empleado);
        return UsuarioResponse.fromEntity(guardado);
    }

    @Transactional(readOnly = true)
    public List<UsuarioResponse> listarUsuarios() {
        return usuarioRepository.findAllByOrderByIdAsc()
                .stream()
                .map(UsuarioResponse::fromEntity)
                .toList();
    }
}

