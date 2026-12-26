package com.comercialpos.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.time.ZoneId;

@Entity
@Table(name = "sesiones_caja")
public class SesionCaja {

    private static final ZoneId ZONA_ECUADOR = ZoneId.of("America/Guayaquil");

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "usuario_id", nullable = false)
    private Usuario usuario;

    @Column(name = "fecha_apertura", nullable = false, updatable = false)
    private OffsetDateTime fechaApertura;

    @Column(name = "fecha_cierre")
    private OffsetDateTime fechaCierre;

    @Column(name = "monto_inicial", nullable = false, precision = 12, scale = 2)
    private BigDecimal montoInicial;

    @Column(name = "total_efectivo_esperado", precision = 12, scale = 2)
    private BigDecimal totalEfectivoEsperado;

    @Column(name = "total_contado_efectivo", precision = 12, scale = 2)
    private BigDecimal totalContadoEfectivo;

    @Column(name = "diferencia_efectivo", precision = 12, scale = 2)
    private BigDecimal diferenciaEfectivo;

    @Column(name = "total_transferencias", precision = 12, scale = 2)
    private BigDecimal totalTransferencias;

    @Column(name = "total_tarjetas", precision = 12, scale = 2)
    private BigDecimal totalTarjetas;

    @Enumerated(EnumType.STRING)
    @Column(name = "estado", nullable = false, length = 15)
    private EstadoSesionCaja estado = EstadoSesionCaja.ABIERTA;

    @Column(name = "observacion_cierre", columnDefinition = "TEXT")
    private String observacionCierre;

    public SesionCaja() {
    }

    public SesionCaja(Usuario usuario, BigDecimal montoInicial) {
        this.usuario = usuario;
        this.montoInicial = montoInicial;
        this.estado = EstadoSesionCaja.ABIERTA;
        this.fechaApertura = OffsetDateTime.now(ZONA_ECUADOR);
    }

    @PrePersist
    void prePersist() {
        if (this.fechaApertura == null) {
            this.fechaApertura = OffsetDateTime.now(ZONA_ECUADOR);
        }
        if (this.estado == null) {
            this.estado = EstadoSesionCaja.ABIERTA;
        }
    }

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public Usuario getUsuario() {
        return usuario;
    }

    public void setUsuario(Usuario usuario) {
        this.usuario = usuario;
    }

    public OffsetDateTime getFechaApertura() {
        return fechaApertura;
    }

    public void setFechaApertura(OffsetDateTime fechaApertura) {
        this.fechaApertura = fechaApertura;
    }

    public OffsetDateTime getFechaCierre() {
        return fechaCierre;
    }

    public void setFechaCierre(OffsetDateTime fechaCierre) {
        this.fechaCierre = fechaCierre;
    }

    public BigDecimal getMontoInicial() {
        return montoInicial;
    }

    public void setMontoInicial(BigDecimal montoInicial) {
        this.montoInicial = montoInicial;
    }

    public BigDecimal getTotalEfectivoEsperado() {
        return totalEfectivoEsperado;
    }

    public void setTotalEfectivoEsperado(BigDecimal totalEfectivoEsperado) {
        this.totalEfectivoEsperado = totalEfectivoEsperado;
    }

    public BigDecimal getTotalContadoEfectivo() {
        return totalContadoEfectivo;
    }

    public void setTotalContadoEfectivo(BigDecimal totalContadoEfectivo) {
        this.totalContadoEfectivo = totalContadoEfectivo;
    }

    public BigDecimal getDiferenciaEfectivo() {
        return diferenciaEfectivo;
    }

    public void setDiferenciaEfectivo(BigDecimal diferenciaEfectivo) {
        this.diferenciaEfectivo = diferenciaEfectivo;
    }

    public BigDecimal getTotalTransferencias() {
        return totalTransferencias;
    }

    public void setTotalTransferencias(BigDecimal totalTransferencias) {
        this.totalTransferencias = totalTransferencias;
    }

    public BigDecimal getTotalTarjetas() {
        return totalTarjetas;
    }

    public void setTotalTarjetas(BigDecimal totalTarjetas) {
        this.totalTarjetas = totalTarjetas;
    }

    public EstadoSesionCaja getEstado() {
        return estado;
    }

    public void setEstado(EstadoSesionCaja estado) {
        this.estado = estado;
    }

    public String getObservacionCierre() {
        return observacionCierre;
    }

    public void setObservacionCierre(String observacionCierre) {
        this.observacionCierre = observacionCierre;
    }
}

