package com.comercialpos.service;

import com.comercialpos.domain.entity.Cliente;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.dto.cliente.ClienteResponse;
import com.comercialpos.dto.cliente.CrearClienteRequest;
import com.comercialpos.exception.BusinessConflictException;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.exception.ResourceNotFoundException;
import com.comercialpos.exception.UnauthorizedException;
import com.comercialpos.repository.ClienteRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.security.AuthenticatedUser;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

@Service
public class ClienteService {

    public static final int LIMITE_DEFECTO = 50;
    public static final int LIMITE_MAXIMO = 200;

    private static final Pattern IDENTIFICACION_PATTERN = Pattern.compile("^[A-Z0-9-]{5,20}$");
    private static final Pattern TELEFONO_PATTERN = Pattern.compile("^[0-9+()\\s-]{7,25}$");

    private final ClienteRepository clienteRepository;
    private final UsuarioRepository usuarioRepository;

    public ClienteService(ClienteRepository clienteRepository, UsuarioRepository usuarioRepository) {
        this.clienteRepository = clienteRepository;
        this.usuarioRepository = usuarioRepository;
    }

    @Transactional(readOnly = true)
    public List<ClienteResponse> listarClientes(
            String q,
            Boolean incluirConsumidorFinal,
            Integer limite,
            AuthenticatedUser authenticatedUser
    ) {
        resolveUsuarioActivo(authenticatedUser);
        boolean incluirCF = Boolean.TRUE.equals(incluirConsumidorFinal);
        int maxResultados = resolveLimite(limite);

        List<Cliente> clientes;
        if (q == null || q.isBlank()) {
            clientes = incluirCF
                    ? clienteRepository.findAllByOrderByEsConsumidorFinalAscNombreCompletoAscIdAsc()
                    : clienteRepository.findByEsConsumidorFinalFalseOrderByNombreCompletoAscIdAsc();
        } else {
            String termino = q.trim();
            if (termino.length() > 150) {
                throw new BusinessValidationException("El término de búsqueda no puede superar 150 caracteres");
            }
            String patron = "%" + escapeLike(termino.toLowerCase(Locale.ROOT)) + "%";
            clientes = clienteRepository.buscarPorPatron(patron, incluirCF);
        }

        return clientes.stream()
                .limit(maxResultados)
                .map(ClienteResponse::fromEntity)
                .toList();
    }

    @Transactional(readOnly = true)
    public ClienteResponse obtenerClientePorId(Long id, AuthenticatedUser authenticatedUser) {
        resolveUsuarioActivo(authenticatedUser);
        if (id == null || id <= 0) {
            throw new BusinessValidationException("El identificador del cliente debe ser un número positivo");
        }
        Cliente cliente = clienteRepository.findById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Cliente no encontrado con id " + id));
        return ClienteResponse.fromEntity(cliente);
    }

    @Transactional
    public ClienteResponse registrarCliente(
            CrearClienteRequest request,
            AuthenticatedUser authenticatedUser
    ) {
        resolveUsuarioActivo(authenticatedUser);
        if (request == null) {
            throw new BusinessValidationException("Los datos del cliente son obligatorios");
        }

        String identificacion = normalizeIdentificacion(request.identificacion());
        String nombreCompleto = normalizeNombreCompleto(request.nombreCompleto());
        String telefono = normalizeTelefono(request.telefono());

        if (Cliente.CONSUMIDOR_FINAL_IDENTIFICACION.equals(identificacion)) {
            throw new BusinessConflictException(
                    "La identificación " + Cliente.CONSUMIDOR_FINAL_IDENTIFICACION
                            + " está reservada para Consumidor Final"
            );
        }

        if (clienteRepository.findByIdentificacionIgnoreCase(identificacion).isPresent()) {
            throw new BusinessConflictException(
                    "Ya existe un cliente registrado con la identificación " + identificacion
            );
        }

        Cliente nuevoCliente = new Cliente(identificacion, nombreCompleto, telefono, false);
        try {
            Cliente guardado = clienteRepository.saveAndFlush(nuevoCliente);
            return ClienteResponse.fromEntity(guardado);
        } catch (DataIntegrityViolationException ex) {
            throw new BusinessConflictException(
                    "Ya existe un cliente registrado con la identificación " + identificacion
            );
        }
    }

    private Usuario resolveUsuarioActivo(AuthenticatedUser authenticatedUser) {
        if (authenticatedUser == null || authenticatedUser.id() == null) {
            throw new UnauthorizedException("Autenticación requerida para operar con clientes");
        }
        return usuarioRepository.findById(authenticatedUser.id())
                .filter(Usuario::isActivo)
                .orElseThrow(() -> new UnauthorizedException("El usuario autenticado no existe o está inactivo"));
    }

    private String normalizeIdentificacion(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new BusinessValidationException("La identificación del cliente es obligatoria");
        }
        String normalized = raw.trim().toUpperCase(Locale.ROOT);
        if (!IDENTIFICACION_PATTERN.matcher(normalized).matches()) {
            throw new BusinessValidationException(
                    "La identificación debe tener entre 5 y 20 caracteres alfanuméricos o guiones (sin espacios)"
            );
        }
        return normalized;
    }

    private String normalizeNombreCompleto(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new BusinessValidationException("El nombre completo del cliente es obligatorio");
        }
        String normalized = raw.trim().replaceAll("\\s+", " ");
        if (normalized.length() < 2 || normalized.length() > 150) {
            throw new BusinessValidationException(
                    "El nombre completo debe tener entre 2 y 150 caracteres"
            );
        }
        return normalized;
    }

    private String normalizeTelefono(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String normalized = raw.trim().replaceAll("\\s+", " ");
        if (!TELEFONO_PATTERN.matcher(normalized).matches()) {
            throw new BusinessValidationException(
                    "El teléfono debe tener entre 7 y 25 caracteres válidos (dígitos, espacios, +, -, paréntesis)"
            );
        }
        return normalized;
    }

    private String escapeLike(String value) {
        return value
                .replace("\\", "\\\\")
                .replace("%", "\\%")
                .replace("_", "\\_");
    }

    private int resolveLimite(Integer limite) {
        if (limite == null) {
            return LIMITE_DEFECTO;
        }
        if (limite < 1 || limite > LIMITE_MAXIMO) {
            throw new BusinessValidationException(
                    "El límite de resultados debe estar entre 1 y " + LIMITE_MAXIMO
            );
        }
        return limite;
    }
}

