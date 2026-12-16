package com.comercialpos.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;

import java.math.BigDecimal;

@Entity
@Table(name = "variantes_producto")
public class VarianteProducto {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "producto_id", nullable = false)
    private Producto producto;

    @Column(name = "sku", nullable = false, unique = true, length = 60)
    private String sku;

    @Column(name = "atributo", nullable = false, length = 120)
    private String atributo;

    @Column(name = "precio_minorista", nullable = false, precision = 12, scale = 2)
    private BigDecimal precioMinorista;

    @Column(name = "precio_mayorista", nullable = false, precision = 12, scale = 2)
    private BigDecimal precioMayorista;

    @Column(name = "stock_fisico", nullable = false)
    private int stockFisico = 0;

    @Column(name = "stock_reservado", nullable = false)
    private int stockReservado = 0;

    @Column(name = "stock_disponible", insertable = false, updatable = false)
    private Integer stockDisponible;

    @Column(name = "activo", nullable = false)
    private boolean activo = true;

    public VarianteProducto() {
    }

    public VarianteProducto(
            Producto producto,
            String sku,
            String atributo,
            BigDecimal precioMinorista,
            BigDecimal precioMayorista,
            boolean activo
    ) {
        this.producto = producto;
        this.sku = sku;
        this.atributo = atributo;
        this.precioMinorista = precioMinorista;
        this.precioMayorista = precioMayorista;
        this.stockFisico = 0;
        this.stockReservado = 0;
        this.activo = activo;
    }

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public Producto getProducto() {
        return producto;
    }

    public void setProducto(Producto producto) {
        this.producto = producto;
    }

    public String getSku() {
        return sku;
    }

    public void setSku(String sku) {
        this.sku = sku;
    }

    public String getAtributo() {
        return atributo;
    }

    public void setAtributo(String atributo) {
        this.atributo = atributo;
    }

    public BigDecimal getPrecioMinorista() {
        return precioMinorista;
    }

    public void setPrecioMinorista(BigDecimal precioMinorista) {
        this.precioMinorista = precioMinorista;
    }

    public BigDecimal getPrecioMayorista() {
        return precioMayorista;
    }

    public void setPrecioMayorista(BigDecimal precioMayorista) {
        this.precioMayorista = precioMayorista;
    }

    public int getStockFisico() {
        return stockFisico;
    }

    public void setStockFisico(int stockFisico) {
        this.stockFisico = stockFisico;
        this.stockDisponible = Math.max(0, this.stockFisico - this.stockReservado);
    }

    public int getStockReservado() {
        return stockReservado;
    }

    public void setStockReservado(int stockReservado) {
        this.stockReservado = stockReservado;
        this.stockDisponible = Math.max(0, this.stockFisico - this.stockReservado);
    }

    public int getStockDisponible() {
        return stockDisponible != null ? stockDisponible : Math.max(0, stockFisico - stockReservado);
    }

    public void setStockDisponible(Integer stockDisponible) {
        this.stockDisponible = stockDisponible;
    }

    public boolean isActivo() {
        return activo;
    }

    public void setActivo(boolean activo) {
        this.activo = activo;
    }
}

