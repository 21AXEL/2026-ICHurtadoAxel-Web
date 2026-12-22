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
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

import java.math.BigDecimal;

@Entity
@Table(
        name = "arqueos_denominacion",
        uniqueConstraints = {
                @UniqueConstraint(
                        name = "uq_arqueo_sesion_moneda_valor",
                        columnNames = {"sesion_caja_id", "tipo_moneda", "valor_denominacion"}
                )
        }
)
public class ArqueoDenominacion {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "sesion_caja_id", nullable = false)
    private SesionCaja sesionCaja;

    @Enumerated(EnumType.STRING)
    @Column(name = "tipo_moneda", nullable = false, length = 10)
    private TipoMonedaArqueo tipoMoneda;

    @Column(name = "valor_denominacion", nullable = false, precision = 12, scale = 2)
    private BigDecimal valorDenominacion;

    @Column(name = "cantidad", nullable = false)
    private int cantidad;

    @Column(name = "subtotal", nullable = false, precision = 12, scale = 2)
    private BigDecimal subtotal;

    public ArqueoDenominacion() {
    }

    public ArqueoDenominacion(
            SesionCaja sesionCaja,
            TipoMonedaArqueo tipoMoneda,
            BigDecimal valorDenominacion,
            int cantidad,
            BigDecimal subtotal
    ) {
        this.sesionCaja = sesionCaja;
        this.tipoMoneda = tipoMoneda;
        this.valorDenominacion = valorDenominacion;
        this.cantidad = cantidad;
        this.subtotal = subtotal;
    }

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public SesionCaja getSesionCaja() {
        return sesionCaja;
    }

    public void setSesionCaja(SesionCaja sesionCaja) {
        this.sesionCaja = sesionCaja;
    }

    public TipoMonedaArqueo getTipoMoneda() {
        return tipoMoneda;
    }

    public void setTipoMoneda(TipoMonedaArqueo tipoMoneda) {
        this.tipoMoneda = tipoMoneda;
    }

    public BigDecimal getValorDenominacion() {
        return valorDenominacion;
    }

    public void setValorDenominacion(BigDecimal valorDenominacion) {
        this.valorDenominacion = valorDenominacion;
    }

    public int getCantidad() {
        return cantidad;
    }

    public void setCantidad(int cantidad) {
        this.cantidad = cantidad;
    }

    public BigDecimal getSubtotal() {
        return subtotal;
    }

    public void setSubtotal(BigDecimal subtotal) {
        this.subtotal = subtotal;
    }
}

