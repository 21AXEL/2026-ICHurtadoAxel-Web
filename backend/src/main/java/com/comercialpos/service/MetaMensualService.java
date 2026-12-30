package com.comercialpos.service;

import com.comercialpos.domain.entity.EstadoPlanSepare;
import com.comercialpos.domain.entity.MetaMensual;
import com.comercialpos.domain.entity.PlanSepare;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.domain.entity.Venta;
import com.comercialpos.dto.meta.GuardarMetaMensualRequest;
import com.comercialpos.dto.meta.ProgresoMetaMensualResponse;
import com.comercialpos.exception.BusinessValidationException;
import com.comercialpos.exception.UnauthorizedException;
import com.comercialpos.repository.MetaMensualRepository;
import com.comercialpos.repository.PlanSepareRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.repository.VentaRepository;
import com.comercialpos.security.AuthenticatedUser;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.format.TextStyle;
import java.util.List;
import java.util.Locale;

@Service
public class MetaMensualService {

    public static final int ANIO_MINIMO = 2024;
    public static final int ANIO_MAXIMO = 2100;
    public static final BigDecimal MONTO_MAXIMO = VentaTransactionExecutor.MONTO_MAXIMO;
    public static final ZoneId ZONA_ECUADOR = ZoneId.of("America/Guayaquil");
    private static final Locale LOCALE_ES_EC = Locale.forLanguageTag("es-EC");
    private static final BigDecimal CERO_USD = BigDecimal.ZERO.setScale(2, RoundingMode.UNNECESSARY);
    private static final BigDecimal CIEN = new BigDecimal("100");

    private final MetaMensualRepository metaMensualRepository;
    private final VentaRepository ventaRepository;
    private final PlanSepareRepository planSepareRepository;
    private final UsuarioRepository usuarioRepository;
    private PeriodoMensualGuard periodoMensualGuard;

    public MetaMensualService(
            MetaMensualRepository metaMensualRepository,
            VentaRepository ventaRepository,
            PlanSepareRepository planSepareRepository,
            UsuarioRepository usuarioRepository
    ) {
        this.metaMensualRepository = metaMensualRepository;
        this.ventaRepository = ventaRepository;
        this.planSepareRepository = planSepareRepository;
        this.usuarioRepository = usuarioRepository;
    }

    @Autowired(required = false)
    public void setPeriodoMensualGuard(PeriodoMensualGuard periodoMensualGuard) {
        this.periodoMensualGuard = periodoMensualGuard;
    }

    @Transactional
    public ProgresoMetaMensualResponse guardarMeta(
            int anio,
            int mes,
            GuardarMetaMensualRequest request,
            AuthenticatedUser authenticatedUser
    ) {
        Usuario responsable = resolveUsuarioActivo(authenticatedUser);
        validateAnioMes(anio, mes);
        if (periodoMensualGuard != null) {
            periodoMensualGuard.protegerEscrituraPeriodo(anio, mes);
        }
        if (request == null) {
            throw new BusinessValidationException("Los datos de la meta mensual son obligatorios");
        }
        BigDecimal montoObjetivo = normalizeMontoObjetivo(request.montoObjetivo());

        Short anioShort = (short) anio;
        Short mesShort = (short) mes;

        MetaMensual meta = metaMensualRepository.findByAnioAndMes(anioShort, mesShort)
                .map(existing -> {
                    existing.setMontoObjetivo(montoObjetivo);
                    existing.setUsuario(responsable);
                    existing.setActualizadoEn(OffsetDateTime.now(ZONA_ECUADOR));
                    return existing;
                })
                .orElseGet(() -> new MetaMensual(anioShort, mesShort, montoObjetivo, responsable));

        MetaMensual guardada = metaMensualRepository.saveAndFlush(meta);
        return buildProgresoMeta(anio, mes, guardada);
    }

    @Transactional(readOnly = true)
    public ProgresoMetaMensualResponse obtenerProgresoMeta(
            int anio,
            int mes,
            AuthenticatedUser authenticatedUser
    ) {
        resolveUsuarioActivo(authenticatedUser);
        validateAnioMes(anio, mes);
        MetaMensual meta = metaMensualRepository.findByAnioAndMes((short) anio, (short) mes).orElse(null);
        return buildProgresoMeta(anio, mes, meta);
    }

    @Transactional(readOnly = true)
    public List<ProgresoMetaMensualResponse> listarMetas(
            Integer anio,
            AuthenticatedUser authenticatedUser
    ) {
        resolveUsuarioActivo(authenticatedUser);
        List<MetaMensual> metas;
        if (anio != null) {
            validateAnio(anio);
            metas = metaMensualRepository.findByAnioOrderByMesAsc(anio.shortValue());
        } else {
            metas = metaMensualRepository.findAllByOrderByAnioDescMesDesc();
        }
        return metas.stream()
                .map(m -> buildProgresoMeta(m.getAnio(), m.getMes(), m))
                .toList();
    }

    /**
     * Calcula el progreso mensual usando estrictamente actividad comercial completada del mes:
     * ventas presenciales (por fecha) + Plan Separe ENTREGADO (por fecha_entrega).
     * Nunca suma abonos dos veces ni asigna 0% ficticio cuando no existe meta configurada.
     */
    @Transactional(readOnly = true)
    public ProgresoMetaMensualResponse calcularProgresoParaMes(int anio, int mes) {
        validateAnioMes(anio, mes);
        MetaMensual meta = metaMensualRepository.findByAnioAndMes((short) anio, (short) mes).orElse(null);
        return buildProgresoMeta(anio, mes, meta);
    }

    private ProgresoMetaMensualResponse buildProgresoMeta(int anio, int mes, MetaMensual meta) {
        YearMonth ym = YearMonth.of(anio, mes);
        OffsetDateTime desde = ym.atDay(1).atStartOfDay(ZONA_ECUADOR).toOffsetDateTime();
        OffsetDateTime hastaExclusivo = ym.plusMonths(1).atDay(1).atStartOfDay(ZONA_ECUADOR).toOffsetDateTime();

        BigDecimal ventasPresencialesMes = CERO_USD;
        for (Venta v : ventaRepository.findByFechaGreaterThanEqualAndFechaLessThanOrderByFechaAscIdAsc(desde, hastaExclusivo)) {
            ventasPresencialesMes = ventasPresencialesMes.add(v.getTotal().setScale(2, RoundingMode.UNNECESSARY));
        }

        BigDecimal planSepareEntregadosMes = CERO_USD;
        for (PlanSepare p : planSepareRepository.findByEstadoAndFechaEntregaGreaterThanEqualAndFechaEntregaLessThanOrderByFechaEntregaAscIdAsc(
                EstadoPlanSepare.ENTREGADO, desde, hastaExclusivo
        )) {
            planSepareEntregadosMes = planSepareEntregadosMes.add(p.getTotal().setScale(2, RoundingMode.UNNECESSARY));
        }

        return assembleProgresoDto(anio, mes, meta, ventasPresencialesMes, planSepareEntregadosMes);
    }

    public static ProgresoMetaMensualResponse assembleProgresoDto(
            int anio,
            int mes,
            MetaMensual meta,
            BigDecimal ventasPresencialesMes,
            BigDecimal planSepareEntregadosMes
    ) {
        BigDecimal ventasNorm = ventasPresencialesMes.setScale(2, RoundingMode.UNNECESSARY);
        BigDecimal entregadosNorm = planSepareEntregadosMes.setScale(2, RoundingMode.UNNECESSARY);
        BigDecimal actividadCompletada = ventasNorm.add(entregadosNorm).setScale(2, RoundingMode.UNNECESSARY);
        String etiqueta = formatMesEtiqueta(anio, mes);

        if (meta == null) {
            return new ProgresoMetaMensualResponse(
                    null,
                    anio,
                    mes,
                    etiqueta,
                    false,
                    null,
                    ventasNorm,
                    entregadosNorm,
                    actividadCompletada,
                    null,
                    null,
                    false,
                    "Sin meta configurada",
                    null,
                    null,
                    null
            );
        }

        BigDecimal objetivo = meta.getMontoObjetivo().setScale(2, RoundingMode.UNNECESSARY);
        BigDecimal porcentaje = actividadCompletada
                .multiply(CIEN)
                .divide(objetivo, 2, RoundingMode.HALF_UP);
        BigDecimal restante = objetivo.subtract(actividadCompletada)
                .max(CERO_USD)
                .setScale(2, RoundingMode.UNNECESSARY);
        boolean cumplida = actividadCompletada.compareTo(objetivo) >= 0;
        String estadoTexto = cumplida ? "Meta cumplida" : "En progreso";

        return new ProgresoMetaMensualResponse(
                meta.getId(),
                anio,
                mes,
                etiqueta,
                true,
                objetivo,
                ventasNorm,
                entregadosNorm,
                actividadCompletada,
                porcentaje,
                restante,
                cumplida,
                estadoTexto,
                meta.getUsuario() != null ? meta.getUsuario().getId() : null,
                meta.getUsuario() != null ? meta.getUsuario().getNombreCompleto() : null,
                meta.getActualizadoEn()
        );
    }

    public static String formatMesEtiqueta(int anio, int mes) {
        String nombreMes = LocalDate.of(anio, mes, 1)
                .getMonth()
                .getDisplayName(TextStyle.FULL, LOCALE_ES_EC);
        String capitalizado = nombreMes.substring(0, 1).toUpperCase(LOCALE_ES_EC) + nombreMes.substring(1);
        return capitalizado + " " + anio;
    }

    private void validateAnioMes(int anio, int mes) {
        validateAnio(anio);
        if (mes < 1 || mes > 12) {
            throw new BusinessValidationException("El mes debe estar entre 1 y 12");
        }
    }

    private void validateAnio(int anio) {
        if (anio < ANIO_MINIMO || anio > ANIO_MAXIMO) {
            throw new BusinessValidationException(
                    "El año debe estar entre " + ANIO_MINIMO + " y " + ANIO_MAXIMO
            );
        }
    }

    private BigDecimal normalizeMontoObjetivo(BigDecimal raw) {
        if (raw == null) {
            throw new BusinessValidationException("El monto objetivo es obligatorio");
        }
        if (raw.compareTo(BigDecimal.ZERO) <= 0) {
            throw new BusinessValidationException("El monto objetivo debe ser mayor a 0");
        }
        if (raw.scale() > 2) {
            throw new BusinessValidationException("El monto objetivo debe tener como máximo 2 decimales");
        }
        if (raw.compareTo(MONTO_MAXIMO) > 0) {
            throw new BusinessValidationException("El monto objetivo excede el límite máximo permitido");
        }
        return raw.setScale(2, RoundingMode.UNNECESSARY);
    }

    private Usuario resolveUsuarioActivo(AuthenticatedUser authenticatedUser) {
        if (authenticatedUser == null || authenticatedUser.id() == null) {
            throw new UnauthorizedException("Autenticación requerida para gestionar metas mensuales");
        }
        return usuarioRepository.findById(authenticatedUser.id())
                .filter(Usuario::isActivo)
                .orElseThrow(() -> new UnauthorizedException("El usuario autenticado no existe o está inactivo"));
    }
}

