package com.comercialpos.service;

import com.comercialpos.domain.entity.EstadoSesionCaja;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.dto.usuario.ActualizarUsuarioRequest;
import com.comercialpos.dto.usuario.CambiarEstadoUsuarioRequest;
import com.comercialpos.dto.usuario.CreateUsuarioRequest;
import com.comercialpos.dto.usuario.RestablecerPasswordRequest;
import com.comercialpos.dto.usuario.UsuarioResponse;
import com.comercialpos.exception.BusinessConflictException;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.exception.ResourceNotFoundException;
import com.comercialpos.repository.SesionCajaRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.security.AuthenticatedUser;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.util.List;

@Service
public class UsuarioService {

    public static final int PASSWORD_MIN_LENGTH = 8;
    public static final int BCRYPT_MAX_UTF8_BYTES = 72;

    private final UsuarioRepository usuarioRepository;
    private final SesionCajaRepository sesionCajaRepository;
    private final PasswordEncoder passwordEncoder;

    public UsuarioService(
            UsuarioRepository usuarioRepository,
            SesionCajaRepository sesionCajaRepository,
            PasswordEncoder passwordEncoder
    ) {
        this.usuarioRepository = usuarioRepository;
        this.sesionCajaRepository = sesionCajaRepository;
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
        String normalizedNombre = normalizeNombreCompleto(request.nombreCompleto());
        validatePasswordForBCrypt(request.password());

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

    @Transactional(readOnly = true)
    public UsuarioResponse obtenerUsuarioPorId(Long id) {
        validatePositiveId(id);
        Usuario usuario = usuarioRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Usuario no encontrado con id " + id));
        return UsuarioResponse.fromEntity(usuario);
    }

    @Transactional
    public UsuarioResponse actualizarEmpleado(Long id, ActualizarUsuarioRequest request) {
        validatePositiveId(id);
        if (request == null) {
            throw new BusinessValidationException("Los datos de actualización son obligatorios");
        }
        String normalizedNombre = normalizeNombreCompleto(request.nombreCompleto());

        Usuario usuario = usuarioRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Usuario no encontrado con id " + id));

        if (usuario.getRol() == RolUsuario.ADMINISTRADOR) {
            throw new BusinessConflictException(
                    "La cuenta de administrador principal está protegida y no puede editarse desde gestión de empleados"
            );
        }

        usuario.setNombreCompleto(normalizedNombre);
        Usuario guardado = usuarioRepository.saveAndFlush(usuario);
        return UsuarioResponse.fromEntity(guardado);
    }

    /**
     * Activa o desactiva una cuenta operativa (CAJERO o ENCARGADO_INVENTARIO).
     * Bloquea la fila de usuarios (findByIdForUpdate) de forma compatible con CajaService.abrirCaja
     * e impide desactivar un empleado mientras mantenga una sesion de caja ABIERTA.
     */
    @Transactional
    public UsuarioResponse cambiarEstadoEmpleado(
            Long id,
            CambiarEstadoUsuarioRequest request,
            AuthenticatedUser authenticatedUser
    ) {
        validatePositiveId(id);
        if (request == null || request.activo() == null) {
            throw new BusinessValidationException("El estado activo es obligatorio");
        }

        Usuario usuario = usuarioRepository.findByIdForUpdate(id)
                .orElseThrow(() -> new ResourceNotFoundException("Usuario no encontrado con id " + id));

        if (usuario.getRol() == RolUsuario.ADMINISTRADOR
                || (authenticatedUser != null && usuario.getId().equals(authenticatedUser.id()))) {
            throw new BusinessConflictException(
                    "No está permitido desactivar ni modificar el estado de la cuenta de administrador principal"
            );
        }

        boolean nuevoEstado = request.activo();
        if (!nuevoEstado
                && sesionCajaRepository.existsByUsuarioIdAndEstado(usuario.getId(), EstadoSesionCaja.ABIERTA)) {
            throw new BusinessConflictException(
                    "No se puede desactivar al empleado mientras tiene una sesión de caja ABIERTA. "
                            + "Debe cerrar su turno de caja antes de desactivar la cuenta."
            );
        }

        usuario.setActivo(nuevoEstado);
        Usuario guardado = usuarioRepository.saveAndFlush(usuario);
        return UsuarioResponse.fromEntity(guardado);
    }

    @Transactional
    public UsuarioResponse restablecerPasswordEmpleado(
            Long id,
            RestablecerPasswordRequest request,
            AuthenticatedUser authenticatedUser
    ) {
        validatePositiveId(id);
        if (request == null) {
            throw new BusinessValidationException("La nueva contraseña temporal es obligatoria");
        }
        validatePasswordForBCrypt(request.nuevaPassword());

        Usuario usuario = usuarioRepository.findByIdForUpdate(id)
                .orElseThrow(() -> new ResourceNotFoundException("Usuario no encontrado con id " + id));

        if (usuario.getRol() == RolUsuario.ADMINISTRADOR
                || (authenticatedUser != null && usuario.getId().equals(authenticatedUser.id()))) {
            throw new BusinessConflictException(
                    "No está permitido restablecer la contraseña de la cuenta de administrador principal desde gestión de empleados"
            );
        }

        // Hash BCrypt con salt aleatorio; nunca almacenar texto plano ni exponer en logs o respuestas
        usuario.setPasswordHash(passwordEncoder.encode(request.nuevaPassword()));
        Usuario guardado = usuarioRepository.saveAndFlush(usuario);
        return UsuarioResponse.fromEntity(guardado);
    }

    private void validatePositiveId(Long id) {
        if (id == null || id <= 0) {
            throw new BusinessValidationException("El identificador del usuario debe ser un número positivo");
        }
    }

    private String normalizeNombreCompleto(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new BusinessValidationException("El nombre completo es obligatorio");
        }
        String normalized = raw.trim().replaceAll("\\s+", " ");
        if (normalized.length() < 2 || normalized.length() > 120) {
            throw new BusinessValidationException("El nombre completo debe tener entre 2 y 120 caracteres");
        }
        return normalized;
    }

    private void validatePasswordForBCrypt(String password) {
        if (password == null || password.isBlank()) {
            throw new BusinessValidationException("La contraseña es obligatoria");
        }
        if (password.length() < PASSWORD_MIN_LENGTH) {
            throw new BusinessValidationException(
                    "La contraseña debe tener al menos " + PASSWORD_MIN_LENGTH + " caracteres"
            );
        }
        int utf8Bytes = password.getBytes(StandardCharsets.UTF_8).length;
        if (utf8Bytes > BCRYPT_MAX_UTF8_BYTES) {
            throw new BusinessValidationException(
                    "La contraseña excede el límite máximo de " + BCRYPT_MAX_UTF8_BYTES
                            + " bytes UTF-8 soportado por BCrypt"
            );
        }
    }
}
