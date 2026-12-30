package com.comercialpos.service;

import com.comercialpos.domain.entity.CierreMensual;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.dto.cierre.CierreMensualResponse;
import com.comercialpos.dto.cierre.CierreMensualResumenResponse;
import com.comercialpos.dto.cierre.ConfirmarCierreMensualRequest;
import com.comercialpos.dto.cierre.PeriodoCierreDisponibleResponse;
import com.comercialpos.dto.cierre.PrevisualizacionCierreMensualResponse;
import com.comercialpos.exception.BusinessConflictException;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.exception.ResourceNotFoundException;
import com.comercialpos.exception.UnauthorizedException;
import com.comercialpos.repository.CierreMensualRepository;
import com.comercialpos.repository.MovimientoCajaRepository;
import com.comercialpos.repository.PlanSepareRepository;
import com.comercialpos.repository.SesionCajaRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.repository.VentaRepository;
import com.comercialpos.security.AuthenticatedUser;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;

@Service
public class CierreMensualService {

    public static final ZoneId ZONA_ECUADOR = CierreMensualTransactionExecutor.ZONA_ECUADOR;

    private final CierreMensualTransactionExecutor transactionExecutor;
    private final CierreMensualRepository cierreMensualRepository;
    private final SesionCajaRepository sesionCajaRepository;
    private final VentaRepository ventaRepository;
    private final MovimientoCajaRepository movimientoCajaRepository;
    private final PlanSepareRepository planSepareRepository;
    private final UsuarioRepository usuarioRepository;

    public CierreMensualService(
            CierreMensualTransactionExecutor transactionExecutor,
            CierreMensualRepository cierreMensualRepository,
            SesionCajaRepository sesionCajaRepository,
            VentaRepository ventaRepository,
            MovimientoCajaRepository movimientoCajaRepository,
            PlanSepareRepository planSepareRepository,
            UsuarioRepository usuarioRepository
    ) {
        this.transactionExecutor = transactionExecutor;
        this.cierreMensualRepository = cierreMensualRepository;
        this.sesionCajaRepository = sesionCajaRepository;
        this.ventaRepository = ventaRepository;
        this.movimientoCajaRepository = movimientoCajaRepository;
        this.planSepareRepository = planSepareRepository;
        this.usuarioRepository = usuarioRepository;
    }

    /**
     * Lista los 12 meses del anio consultado (por defecto el anio actual en Ecuador)
     * con su estado exacto de cierre: CERRADO, DISPONIBLE, BLOQUEADO o EN_CURSO.
     */
    @Transactional(readOnly = true)
    public List<PeriodoCierreDisponibleResponse> listarPeriodosDisponibles(
            Integer anio,
            AuthenticatedUser authenticatedUser
    ) {
        resolveAdminActivo(authenticatedUser);
        YearMonth mesActual = transactionExecutor.currentEcuadorYearMonth();
        int targetAnio = (anio != null) ? anio : mesActual.getYear();
        validateAnio(targetAnio);

        Map<Integer, CierreMensual> cierresPorMes = cierreMensualRepository
                .findByAnioOrderByMesDesc((short) targetAnio)
                .stream()
                .collect(Collectors.toMap(c -> c.getMes().intValue(), Function.identity(), (a, b) -> a));

        int maxMes = (targetAnio == mesActual.getYear())
                ? mesActual.getMonthValue()
                : (targetAnio < mesActual.getYear() ? 12 : 0);

        List<PeriodoCierreDisponibleResponse> result = new ArrayList<>();
        for (int m = maxMes; m >= 1; m--) {
            YearMonth ym = YearMonth.of(targetAnio, m);
            String etiqueta = MetaMensualService.formatMesEtiqueta(targetAnio, m);
            CierreMensual cierre = cierresPorMes.get(m);

            if (cierre != null) {
                result.add(new PeriodoCierreDisponibleResponse(
                        targetAnio,
                        m,
                        etiqueta,
                        "CERRADO",
                        true,
                        false,
                        cierre.getId(),
                        cierre.getNumeroInforme(),
                        cierre.getFechaCierre(),
                        0,
                        true
                ));
                continue;
            }

            OffsetDateTime desde = ym.atDay(1).atStartOfDay(ZONA_ECUADOR).toOffsetDateTime();
            OffsetDateTime hastaExclusivo = ym.plusMonths(1).atDay(1).atStartOfDay(ZONA_ECUADOR).toOffsetDateTime();

            boolean finalizado = ym.isBefore(mesActual);
            int abiertas = sesionCajaRepository.findAbiertasQueAfectanPeriodo(desde, hastaExclusivo).size();
            boolean tieneOps = !ventaRepository
                    .findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(desde, hastaExclusivo).isEmpty()
                    || !movimientoCajaRepository
                    .findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(desde, hastaExclusivo).isEmpty()
                    || !planSepareRepository
                    .findByFechaCreacionGreaterThanEqualAndFechaCreacionLessThanOrderByFechaCreacionAscIdAsc(desde, hastaExclusivo).isEmpty();

            String estado;
            boolean cerrable;
            if (!finalizado) {
                estado = "EN_CURSO";
                cerrable = false;
            } else if (abiertas > 0) {
                estado = "BLOQUEADO";
                cerrable = false;
            } else {
                estado = "DISPONIBLE";
                cerrable = true;
            }

            result.add(new PeriodoCierreDisponibleResponse(
                    targetAnio,
                    m,
                    etiqueta,
                    estado,
                    finalizado,
                    cerrable,
                    null,
                    null,
                    null,
                    abiertas,
                    tieneOps
            ));
        }
        return result;
    }

    public PrevisualizacionCierreMensualResponse previsualizar(
            int anio,
            int mes,
            AuthenticatedUser authenticatedUser
    ) {
        validateAnioMes(anio, mes);
        return transactionExecutor.previsualizarPeriodo(anio, mes, authenticatedUser);
    }

    /**
     * Orquestador no transaccional que valida la confirmacion explicita y delega la
     * consolidacion atomica a CierreMensualTransactionExecutor, traduciendo colisiones
     * del indice UNIQUE (anio, mes) en 409 Conflict.
     */
    public CierreMensualResponse confirmarCierre(
            ConfirmarCierreMensualRequest request,
            AuthenticatedUser authenticatedUser
    ) {
        if (request == null) {
            throw new BusinessValidationException("Los datos para confirmar el cierre mensual son obligatorios");
        }
        if (!Boolean.TRUE.equals(request.confirmado())) {
            throw new BusinessValidationException("El cierre mensual requiere confirmación explícita (confirmado = true)");
        }
        if (request.anio() == null || request.mes() == null) {
            throw new BusinessValidationException("El año y el mes del período son obligatorios");
        }
        validateAnioMes(request.anio(), request.mes());
        String observacion = normalizeObservacion(request.observacion());

        try {
            return transactionExecutor.confirmarCierreAtomico(
                    request.anio(),
                    request.mes(),
                    observacion,
                    authenticatedUser
            );
        } catch (DataIntegrityViolationException ex) {
            if (isUniquePeriodViolation(ex)) {
                throw new BusinessConflictException(
                        String.format("El período %04d-%02d ya fue cerrado mensualmente.", request.anio(), request.mes())
                );
            }
            throw ex;
        }
    }

    @Transactional(readOnly = true)
    public List<CierreMensualResumenResponse> listarCierres(
            Integer anio,
            AuthenticatedUser authenticatedUser
    ) {
        resolveAdminActivo(authenticatedUser);
        List<CierreMensual> cierres;
        if (anio != null) {
            validateAnio(anio);
            cierres = cierreMensualRepository.findByAnioOrderByMesDesc(anio.shortValue());
        } else {
            cierres = cierreMensualRepository.findAllByOrderByAnioDescMesDesc();
        }
        return cierres.stream().map(this::toResumen).toList();
    }

    @Transactional(readOnly = true)
    public CierreMensualResponse obtenerCierrePorId(
            Long id,
            AuthenticatedUser authenticatedUser
    ) {
        resolveAdminActivo(authenticatedUser);
        if (id == null || id <= 0) {
            throw new BusinessValidationException("El identificador del cierre mensual debe ser positivo");
        }
        CierreMensual cierre = cierreMensualRepository.findWithUsuarioById(id)
                .orElseThrow(() -> new ResourceNotFoundException("Cierre mensual no encontrado con id " + id));
        return transactionExecutor.toResponse(cierre);
    }

    @Transactional(readOnly = true)
    public CierreMensualResponse obtenerCierrePorPeriodo(
            int anio,
            int mes,
            AuthenticatedUser authenticatedUser
    ) {
        resolveAdminActivo(authenticatedUser);
        validateAnioMes(anio, mes);
        CierreMensual cierre = cierreMensualRepository.findByAnioAndMes((short) anio, (short) mes)
                .orElseThrow(() -> new ResourceNotFoundException(
                        String.format("No existe cierre mensual confirmado para el período %04d-%02d", anio, mes)
                ));
        return transactionExecutor.toResponse(cierre);
    }

    private CierreMensualResumenResponse toResumen(CierreMensual c) {
        return new CierreMensualResumenResponse(
                c.getId(),
                c.getNumeroInforme(),
                c.getAnio(),
                c.getMes(),
                MetaMensualService.formatMesEtiqueta(c.getAnio(), c.getMes()),
                c.getUsuarioCierre().getNombreCompleto(),
                c.getFechaCierre(),
                c.getCantidadVentas(),
                c.getTotalVentas(),
                c.getCantidadPlanesEntregados(),
                c.getTotalPlanesEntregados(),
                c.getActividadComercialCompletada(),
                c.getTotalAbonos(),
                c.getTotalRecaudado(),
                c.getSesionesCajaCerradas(),
                c.getDiferenciaArqueosAcumulada(),
                c.getUnidadesBajasDano(),
                c.getMetaMensualObjetivo() != null,
                c.getMetaMensualObjetivo(),
                c.getPorcentajeCumplimientoMeta()
        );
    }

    private void validateAnioMes(int anio, int mes) {
        validateAnio(anio);
        if (mes < 1 || mes > 12) {
            throw new BusinessValidationException("El mes debe estar entre 1 y 12");
        }
    }

    private void validateAnio(int anio) {
        if (anio < MetaMensualService.ANIO_MINIMO || anio > MetaMensualService.ANIO_MAXIMO) {
            throw new BusinessValidationException(
                    "El año debe estar entre " + MetaMensualService.ANIO_MINIMO
                            + " y " + MetaMensualService.ANIO_MAXIMO
            );
        }
    }

    private String normalizeObservacion(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        String trimmed = raw.trim();
        if (trimmed.length() > 1000) {
            throw new BusinessValidationException("La observación del cierre no puede superar 1000 caracteres");
        }
        return trimmed;
    }

    private boolean isUniquePeriodViolation(Throwable ex) {
        Throwable cursor = ex;
        while (cursor != null) {
            String msg = cursor.getMessage();
            if (msg != null && msg.toLowerCase(Locale.ROOT).contains("uq_cierres_mensuales_anio_mes")) {
                return true;
            }
            cursor = cursor.getCause();
        }
        return false;
    }

    private Usuario resolveAdminActivo(AuthenticatedUser authenticatedUser) {
        if (authenticatedUser == null || authenticatedUser.id() == null) {
            throw new UnauthorizedException("Autenticación requerida para consultar cierres mensuales");
        }
        return usuarioRepository.findById(authenticatedUser.id())
                .filter(Usuario::isActivo)
                .orElseThrow(() -> new UnauthorizedException("El usuario autenticado no existe o está inactivo"));
    }
}

