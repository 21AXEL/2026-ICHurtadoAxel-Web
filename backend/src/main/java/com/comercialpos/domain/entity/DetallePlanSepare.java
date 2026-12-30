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

import java.math.BigDecimal;

@Entity
@Table(name = "detalles_plan_separe")
public class DetallePlanSepare {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "plan_separe_id", nullable = false)
    private PlanSepare planSepare;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "variante_id", nullable = false)
    private VarianteProducto variante;

    @Column(name = "cantidad", nullable = false)
    private int cantidad;

    @Enumerated(EnumType.STRING)
    @Column(name = "tarifa_aplicada", nullable = false, length = 15)
    private TarifaAplicada tarifaAplicada;

    @Column(name = "precio_unitario", nullable = false, precision = 12, scale = 2)
    private BigDecimal precioUnitario;

    @Column(name = "subtotal", nullable = false, precision = 12, scale = 2)
    private BigDecimal subtotal;

    public DetallePlanSepare() {
    }

    public DetallePlanSepare(
            PlanSepare planSepare,
            VarianteProducto variante,
            int cantidad,
            TarifaAplicada tarifaAplicada,
            BigDecimal precioUnitario,
            BigDecimal subtotal
    ) {
        this.planSepare = planSepare;
        this.variante = variante;
        this.cantidad = cantidad;
        this.tarifaAplicada = tarifaAplicada;
        this.precioUnitario = precioUnitario;
        this.subtotal = subtotal;
    }

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public PlanSepare getPlanSepare() {
        return planSepare;
    }

    public void setPlanSepare(PlanSepare planSepare) {
        this.planSepare = planSepare;
    }

    public VarianteProducto getVariante() {
        return variante;
    }

    public void setVariante(VarianteProducto variante) {
        this.variante = variante;
    }

    public int getCantidad() {
        return cantidad;
    }

    public void setCantidad(int cantidad) {
        this.cantidad = cantidad;
    }

    public TarifaAplicada getTarifaAplicada() {
        return tarifaAplicada;
    }

    public void setTarifaAplicada(TarifaAplicada tarifaAplicada) {
        this.tarifaAplicada = tarifaAplicada;
    }

    public BigDecimal getPrecioUnitario() {
        return precioUnitario;
    }

    public void setPrecioUnitario(BigDecimal precioUnitario) {
        this.precioUnitario = precioUnitario;
    }

    public BigDecimal getSubtotal() {
        return subtotal;
    }

    public void setSubtotal(BigDecimal subtotal) {
        this.subtotal = subtotal;
    }
}

