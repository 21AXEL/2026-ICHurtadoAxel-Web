package com.comercialpos.dto.plansepare;

import com.comercialpos.domain.entity.AbonoPlanSepare;
import com.comercialpos.domain.entity.DetallePlanSepare;
import com.comercialpos.domain.entity.EstadoPlanSepare;
import com.comercialpos.domain.entity.PlanSepare;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

public record PlanSepareResponse(
        Long id,
        String numeroComprobante,
        Long clienteId,
        String clienteIdentificacion,
        String clienteNombre,
        String clienteTelefono,
        Long usuarioCreacionId,
        String usuarioCreacionUsername,
        String usuarioCreacionNombre,
        Long usuarioEntregaId,
        String usuarioEntregaUsername,
        String usuarioEntregaNombre,
        OffsetDateTime fechaCreacion,
        LocalDate fechaVencimiento,
        OffsetDateTime fechaEntrega,
        BigDecimal total,
        BigDecimal totalAbonado,
        BigDecimal saldoPendiente,
        EstadoPlanSepare estado,
        boolean completamentePagado,
        boolean listoParaEntrega,
        int cantidadAbonos,
        String observacion,
        List<DetallePlanSepareResponse> detalles,
        List<AbonoPlanSepareResponse> abonos
) {
    public static PlanSepareResponse fromEntities(
            PlanSepare plan,
            List<DetallePlanSepare> detalles,
            List<AbonoPlanSepare> abonos,
            Map<Long, Long> movimientoPorAbono
    ) {
        BigDecimal total = plan.getTotal().setScale(2, RoundingMode.UNNECESSARY);
        BigDecimal saldo = plan.getSaldoPendiente().setScale(2, RoundingMode.UNNECESSARY);
        BigDecimal totalAbonado = total.subtract(saldo).setScale(2, RoundingMode.UNNECESSARY);
        boolean completamentePagado = saldo.compareTo(BigDecimal.ZERO) == 0;
        boolean listoParaEntrega = plan.getEstado() == EstadoPlanSepare.PAGADO && completamentePagado;

        List<DetallePlanSepareResponse> detallesDto = detalles.stream()
                .map(DetallePlanSepareResponse::fromEntity)
                .toList();
        List<AbonoPlanSepareResponse> abonosDto = abonos.stream()
                .map(a -> AbonoPlanSepareResponse.fromEntity(a, movimientoPorAbono.get(a.getId())))
                .toList();

        return new PlanSepareResponse(
                plan.getId(),
                plan.getNumeroComprobante(),
                plan.getCliente().getId(),
                plan.getCliente().getIdentificacion(),
                plan.getCliente().getNombreCompleto(),
                plan.getCliente().getTelefono(),
                plan.getUsuarioCreacion().getId(),
                plan.getUsuarioCreacion().getUsername(),
                plan.getUsuarioCreacion().getNombreCompleto(),
                plan.getUsuarioEntrega() != null ? plan.getUsuarioEntrega().getId() : null,
                plan.getUsuarioEntrega() != null ? plan.getUsuarioEntrega().getUsername() : null,
                plan.getUsuarioEntrega() != null ? plan.getUsuarioEntrega().getNombreCompleto() : null,
                plan.getFechaCreacion(),
                plan.getFechaVencimiento(),
                plan.getFechaEntrega(),
                total,
                totalAbonado,
                saldo,
                plan.getEstado(),
                completamentePagado,
                listoParaEntrega,
                abonosDto.size(),
                plan.getObservacion(),
                detallesDto,
                abonosDto
        );
    }
}

