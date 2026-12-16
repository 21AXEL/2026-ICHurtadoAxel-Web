package com.comercialpos.service;

import com.comercialpos.domain.entity.EstadoSesionCaja;
import com.comercialpos.domain.entity.SesionCaja;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.dto.caja.AbrirCajaRequest;
import com.comercialpos.dto.caja.EstadoCajaActualResponse;
import com.comercialpos.dto.caja.SesionCajaResponse;
import com.comercialpos.exception.BusinessConflictException;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.exception.ResourceNotFoundException;
import com.comercialpos.exception.UnauthorizedException;
import com.comercialpos.repository.SesionCajaRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.security.AuthenticatedUser;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.List;

@Service
public class CajaService {

    public static final BigDecimal MONTO_MAXIMO = new BigDecimal("9999999999.99");
    public static final int MIS_SESIONES_LIMITE_DEFECTO = 20;
    public static final int MIS_SESIONES_LIMITE_MAXIMO = 100;
    public static final int SUPERVISION_LIMITE_DEFECTO = 50;
    public static final int SUPERVISION_LIMITE_MAXIMO = 200;

    private final SesionCajaRepository sesionCajaRepository;
    private final UsuarioRepository usuarioRepository;

    public CajaService(
            SesionCajaRepository sesionCajaRepository,
            UsuarioRepository usuarioRepository
    ) {
        this.sesionCajaRepository = sesionCajaRepository;
        this.usuarioRepository = usuarioRepository;
    }

    @Transactional
    public SesionCajaResponse abrirCaja(
            AbrirCajaRequest request,
            AuthenticatedUser authenticatedUser
    ) {
        if (authenticatedUser == null || authenticatedUser.id() == null) {
            throw new UnauthorizedException("Autenticación requerida para abrir una sesión de caja");
        }

        BigDecimal montoInicial = normalizeMontoInicial(request != null ? request.montoInicial() : null);

        // Bloqueo pesimista sobre el usuario para serializar aperturas concurrentes del mismo cajero
        // sin bloquear aperturas independientes de otros cajeros.
        Usuario responsable = usuarioRepository.findByIdForUpdate(authenticatedUser.id())
                .filter(Usuario::isActivo)
                .orElseThrow(() -> new UnauthorizedException("El usuario autenticado no existe o está inactivo"));

        if (sesionCajaRepository.existsByUsuarioIdAndEstado(responsable.getId(), EstadoSesionCaja.ABIERTA)) {
            throw new BusinessConflictException(
                    "Ya tienes una sesión de caja abierta. Debes cerrarla antes de abrir un nuevo turno."
            );
        }

        SesionCaja nuevaSesion = new SesionCaja(responsable, montoInicial);
        try {
            SesionCaja guardada = sesionCajaRepository.saveAndFlush(nuevaSesion);
            return SesionCajaResponse.fromEntity(guardada);
        } catch (DataIntegrityViolationException ex) {
            if (isUniqueOpenSessionViolation(ex)) {
                throw new BusinessConflictException(
                        "Ya tienes una sesión de caja abierta. Debes cerrarla antes de abrir un nuevo turno."
                );
            }
            throw ex;
        }
    }

    @Transactional(readOnly = true)
    public EstadoCajaActualResponse obtenerCajaActual(AuthenticatedUser authenticatedUser) {
        Usuario responsable = resolveResponsableReadOnly(authenticatedUser);

        return sesionCajaRepository
                .findFirstByUsuarioIdAndEstadoOrderByFechaAperturaDescIdDesc(
                        responsable.getId(),
                        EstadoSesionCaja.ABIERTA
                )
                .map(SesionCajaResponse::fromEntity)
                .map(EstadoCajaActualResponse::abierta)
                .orElseGet(EstadoCajaActualResponse::cerrada);
    }

    @Transactional(readOnly = true)
    public List<SesionCajaResponse> listarMisSesiones(
            AuthenticatedUser authenticatedUser,
            Integer limite
    ) {
        Usuario responsable = resolveResponsableReadOnly(authenticatedUser);
        int maxResultados = resolveLimite(limite, MIS_SESIONES_LIMITE_DEFECTO, MIS_SESIONES_LIMITE_MAXIMO);

        return sesionCajaRepository
                .findByUsuarioIdOrderByFechaAperturaDescIdDesc(responsable.getId())
                .stream()
                .limit(maxResultados)
                .map(SesionCajaResponse::fromEntity)
                .toList();
    }

    @Transactional(readOnly = true)
    public List<SesionCajaResponse> listarSesionesSupervision(
            EstadoSesionCaja estado,
            Long usuarioId,
            Integer limite
    ) {
        int maxResultados = resolveLimite(limite, SUPERVISION_LIMITE_DEFECTO, SUPERVISION_LIMITE_MAXIMO);

        List<SesionCaja> base;
        if (usuarioId != null && estado != null) {
            base = sesionCajaRepository.findByUsuarioIdAndEstadoOrderByFechaAperturaDescIdDesc(usuarioId, estado);
        } else if (usuarioId != null) {
            base = sesionCajaRepository.findByUsuarioIdOrderByFechaAperturaDescIdDesc(usuarioId);
        } else if (estado != null) {
            base = sesionCajaRepository.findByEstadoOrderByFechaAperturaDescIdDesc(estado);
        } else {
            base = sesionCajaRepository.findAllByOrderByFechaAperturaDescIdDesc();
        }

        return base.stream()
                .limit(maxResultados)
                .map(SesionCajaResponse::fromEntity)
                .toList();
    }

    @Transactional(readOnly = true)
    public SesionCajaResponse obtenerSesionPorIdSupervision(Long id) {
        SesionCaja sesion = sesionCajaRepository.findWithUsuarioById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Sesión de caja no encontrada con id " + id));
        return SesionCajaResponse.fromEntity(sesion);
    }

    private Usuario resolveResponsableReadOnly(AuthenticatedUser authenticatedUser) {
        if (authenticatedUser == null || authenticatedUser.id() == null) {
            throw new UnauthorizedException("Autenticación requerida para consultar la caja");
        }
        return usuarioRepository.findById(authenticatedUser.id())
                .filter(Usuario::isActivo)
                .orElseThrow(() -> new UnauthorizedException("El usuario autenticado no existe o está inactivo"));
    }

    private BigDecimal normalizeMontoInicial(BigDecimal raw) {
        if (raw == null) {
            throw new BusinessValidationException("El monto inicial es obligatorio");
        }
        if (raw.compareTo(BigDecimal.ZERO) < 0) {
            throw new BusinessValidationException("El monto inicial no puede ser negativo");
        }
        if (raw.scale() > 2) {
            throw new BusinessValidationException("El monto inicial debe tener como máximo 2 decimales");
        }
        if (raw.compareTo(MONTO_MAXIMO) > 0) {
            throw new BusinessValidationException("El monto inicial excede el límite máximo permitido");
        }
        return raw.setScale(2, RoundingMode.UNNECESSARY);
    }

    private int resolveLimite(Integer limite, int defecto, int maximo) {
        if (limite == null) {
            return defecto;
        }
        if (limite < 1 || limite > maximo) {
            throw new BusinessValidationException(
                    "El límite de resultados debe estar entre 1 y " + maximo
            );
        }
        return limite;
    }

    private boolean isUniqueOpenSessionViolation(Throwable ex) {
        Throwable cursor = ex;
        while (cursor != null) {
            String message = cursor.getMessage();
            if (message != null && message.toLowerCase().contains("uq_sesion_caja_abierta_usuario")) {
                return true;
            }
            cursor = cursor.getCause();
        }
        return false;
    }
}

