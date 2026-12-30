package com.comercialpos.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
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
@Table(name = "cierres_mensuales")
public class CierreMensual {

    private static final ZoneId ZONA_ECUADOR = ZoneId.of("America/Guayaquil");

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "numero_informe", nullable = false, unique = true, length = 30)
    private String numeroInforme;

    @Column(name = "anio", nullable = false)
    private Short anio;

    @Column(name = "mes", nullable = false)
    private Short mes;

    @Column(name = "zona_horaria", nullable = false, length = 40)
    private String zonaHoraria = "America/Guayaquil";

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "usuario_cierre_id", nullable = false)
    private Usuario usuarioCierre;

    @Column(name = "fecha_cierre", nullable = false, updatable = false)
    private OffsetDateTime fechaCierre;

    @Column(name = "cantidad_ventas", nullable = false)
    private int cantidadVentas;

    @Column(name = "total_ventas", nullable = false, precision = 12, scale = 2)
    private BigDecimal totalVentas;

    @Column(name = "cantidad_planes_entregados", nullable = false)
    private int cantidadPlanesEntregados;

    @Column(name = "total_planes_entregados", nullable = false, precision = 12, scale = 2)
    private BigDecimal totalPlanesEntregados;

    @Column(name = "actividad_comercial_completada", nullable = false, precision = 12, scale = 2)
    private BigDecimal actividadComercialCompletada;

    @Column(name = "total_operaciones_completadas", nullable = false)
    private int totalOperacionesCompletadas;

    @Column(name = "total_ventas_efectivo", nullable = false, precision = 12, scale = 2)
    private BigDecimal totalVentasEfectivo;

    @Column(name = "total_ventas_transferencia", nullable = false, precision = 12, scale = 2)
    private BigDecimal totalVentasTransferencia;

    @Column(name = "total_ventas_tarjeta", nullable = false, precision = 12, scale = 2)
    private BigDecimal totalVentasTarjeta;

    @Column(name = "cantidad_abonos", nullable = false)
    private int cantidadAbonos;

    @Column(name = "total_abonos", nullable = false, precision = 12, scale = 2)
    private BigDecimal totalAbonos;

    @Column(name = "total_abonos_efectivo", nullable = false, precision = 12, scale = 2)
    private BigDecimal totalAbonosEfectivo;

    @Column(name = "total_abonos_transferencia", nullable = false, precision = 12, scale = 2)
    private BigDecimal totalAbonosTransferencia;

    @Column(name = "total_abonos_tarjeta", nullable = false, precision = 12, scale = 2)
    private BigDecimal totalAbonosTarjeta;

    @Column(name = "total_recaudado", nullable = false, precision = 12, scale = 2)
    private BigDecimal totalRecaudado;

    @Column(name = "total_recaudado_efectivo", nullable = false, precision = 12, scale = 2)
    private BigDecimal totalRecaudadoEfectivo;

    @Column(name = "total_recaudado_transferencia", nullable = false, precision = 12, scale = 2)
    private BigDecimal totalRecaudadoTransferencia;

    @Column(name = "total_recaudado_tarjeta", nullable = false, precision = 12, scale = 2)
    private BigDecimal totalRecaudadoTarjeta;

    @Column(name = "total_egresos_efectivo", nullable = false, precision = 12, scale = 2)
    private BigDecimal totalEgresosEfectivo;

    @Column(name = "planes_creados_periodo", nullable = false)
    private int planesCreadosPeriodo;

    @Column(name = "valor_planes_creados_periodo", nullable = false, precision = 12, scale = 2)
    private BigDecimal valorPlanesCreadosPeriodo;

    @Column(name = "unidades_venta_directa", nullable = false)
    private int unidadesVentaDirecta;

    @Column(name = "unidades_plan_separe_entregado", nullable = false)
    private int unidadesPlanSepareEntregado;

    @Column(name = "unidades_comercializadas_total", nullable = false)
    private int unidadesComercializadasTotal;

    @Column(name = "sesiones_caja_cerradas", nullable = false)
    private int sesionesCajaCerradas;

    @Column(name = "diferencia_arqueos_acumulada", nullable = false, precision = 12, scale = 2)
    private BigDecimal diferenciaArqueosAcumulada;

    @Column(name = "unidades_entradas_inventario", nullable = false)
    private int unidadesEntradasInventario;

    @Column(name = "unidades_correcciones_netas", nullable = false)
    private int unidadesCorreccionesNetas;

    @Column(name = "unidades_bajas_dano", nullable = false)
    private int unidadesBajasDano;

    @Column(name = "meta_mensual_objetivo", precision = 12, scale = 2)
    private BigDecimal metaMensualObjetivo;

    @Column(name = "porcentaje_cumplimiento_meta", precision = 8, scale = 2)
    private BigDecimal porcentajeCumplimientoMeta;

    @Column(name = "resumen_detalle_json", nullable = false, columnDefinition = "TEXT")
    private String resumenDetalleJson;

    @Column(name = "observacion", columnDefinition = "TEXT")
    private String observacion;

    public CierreMensual() {
    }

    @PrePersist
    void prePersist() {
        if (this.fechaCierre == null) {
            this.fechaCierre = OffsetDateTime.now(ZONA_ECUADOR);
        }
        if (this.zonaHoraria == null || this.zonaHoraria.isBlank()) {
            this.zonaHoraria = "America/Guayaquil";
        }
    }

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public String getNumeroInforme() {
        return numeroInforme;
    }

    public void setNumeroInforme(String numeroInforme) {
        this.numeroInforme = numeroInforme;
    }

    public Short getAnio() {
        return anio;
    }

    public void setAnio(Short anio) {
        this.anio = anio;
    }

    public Short getMes() {
        return mes;
    }

    public void setMes(Short mes) {
        this.mes = mes;
    }

    public String getZonaHoraria() {
        return zonaHoraria;
    }

    public void setZonaHoraria(String zonaHoraria) {
        this.zonaHoraria = zonaHoraria;
    }

    public Usuario getUsuarioCierre() {
        return usuarioCierre;
    }

    public void setUsuarioCierre(Usuario usuarioCierre) {
        this.usuarioCierre = usuarioCierre;
    }

    public OffsetDateTime getFechaCierre() {
        return fechaCierre;
    }

    public void setFechaCierre(OffsetDateTime fechaCierre) {
        this.fechaCierre = fechaCierre;
    }

    public int getCantidadVentas() {
        return cantidadVentas;
    }

    public void setCantidadVentas(int cantidadVentas) {
        this.cantidadVentas = cantidadVentas;
    }

    public BigDecimal getTotalVentas() {
        return totalVentas;
    }

    public void setTotalVentas(BigDecimal totalVentas) {
        this.totalVentas = totalVentas;
    }

    public int getCantidadPlanesEntregados() {
        return cantidadPlanesEntregados;
    }

    public void setCantidadPlanesEntregados(int cantidadPlanesEntregados) {
        this.cantidadPlanesEntregados = cantidadPlanesEntregados;
    }

    public BigDecimal getTotalPlanesEntregados() {
        return totalPlanesEntregados;
    }

    public void setTotalPlanesEntregados(BigDecimal totalPlanesEntregados) {
        this.totalPlanesEntregados = totalPlanesEntregados;
    }

    public BigDecimal getActividadComercialCompletada() {
        return actividadComercialCompletada;
    }

    public void setActividadComercialCompletada(BigDecimal actividadComercialCompletada) {
        this.actividadComercialCompletada = actividadComercialCompletada;
    }

    public int getTotalOperacionesCompletadas() {
        return totalOperacionesCompletadas;
    }

    public void setTotalOperacionesCompletadas(int totalOperacionesCompletadas) {
        this.totalOperacionesCompletadas = totalOperacionesCompletadas;
    }

    public BigDecimal getTotalVentasEfectivo() {
        return totalVentasEfectivo;
    }

    public void setTotalVentasEfectivo(BigDecimal totalVentasEfectivo) {
        this.totalVentasEfectivo = totalVentasEfectivo;
    }

    public BigDecimal getTotalVentasTransferencia() {
        return totalVentasTransferencia;
    }

    public void setTotalVentasTransferencia(BigDecimal totalVentasTransferencia) {
        this.totalVentasTransferencia = totalVentasTransferencia;
    }

    public BigDecimal getTotalVentasTarjeta() {
        return totalVentasTarjeta;
    }

    public void setTotalVentasTarjeta(BigDecimal totalVentasTarjeta) {
        this.totalVentasTarjeta = totalVentasTarjeta;
    }

    public int getCantidadAbonos() {
        return cantidadAbonos;
    }

    public void setCantidadAbonos(int cantidadAbonos) {
        this.cantidadAbonos = cantidadAbonos;
    }

    public BigDecimal getTotalAbonos() {
        return totalAbonos;
    }

    public void setTotalAbonos(BigDecimal totalAbonos) {
        this.totalAbonos = totalAbonos;
    }

    public BigDecimal getTotalAbonosEfectivo() {
        return totalAbonosEfectivo;
    }

    public void setTotalAbonosEfectivo(BigDecimal totalAbonosEfectivo) {
        this.totalAbonosEfectivo = totalAbonosEfectivo;
    }

    public BigDecimal getTotalAbonosTransferencia() {
        return totalAbonosTransferencia;
    }

    public void setTotalAbonosTransferencia(BigDecimal totalAbonosTransferencia) {
        this.totalAbonosTransferencia = totalAbonosTransferencia;
    }

    public BigDecimal getTotalAbonosTarjeta() {
        return totalAbonosTarjeta;
    }

    public void setTotalAbonosTarjeta(BigDecimal totalAbonosTarjeta) {
        this.totalAbonosTarjeta = totalAbonosTarjeta;
    }

    public BigDecimal getTotalRecaudado() {
        return totalRecaudado;
    }

    public void setTotalRecaudado(BigDecimal totalRecaudado) {
        this.totalRecaudado = totalRecaudado;
    }

    public BigDecimal getTotalRecaudadoEfectivo() {
        return totalRecaudadoEfectivo;
    }

    public void setTotalRecaudadoEfectivo(BigDecimal totalRecaudadoEfectivo) {
        this.totalRecaudadoEfectivo = totalRecaudadoEfectivo;
    }

    public BigDecimal getTotalRecaudadoTransferencia() {
        return totalRecaudadoTransferencia;
    }

    public void setTotalRecaudadoTransferencia(BigDecimal totalRecaudadoTransferencia) {
        this.totalRecaudadoTransferencia = totalRecaudadoTransferencia;
    }

    public BigDecimal getTotalRecaudadoTarjeta() {
        return totalRecaudadoTarjeta;
    }

    public void setTotalRecaudadoTarjeta(BigDecimal totalRecaudadoTarjeta) {
        this.totalRecaudadoTarjeta = totalRecaudadoTarjeta;
    }

    public BigDecimal getTotalEgresosEfectivo() {
        return totalEgresosEfectivo;
    }

    public void setTotalEgresosEfectivo(BigDecimal totalEgresosEfectivo) {
        this.totalEgresosEfectivo = totalEgresosEfectivo;
    }

    public int getPlanesCreadosPeriodo() {
        return planesCreadosPeriodo;
    }

    public void setPlanesCreadosPeriodo(int planesCreadosPeriodo) {
        this.planesCreadosPeriodo = planesCreadosPeriodo;
    }

    public BigDecimal getValorPlanesCreadosPeriodo() {
        return valorPlanesCreadosPeriodo;
    }

    public void setValorPlanesCreadosPeriodo(BigDecimal valorPlanesCreadosPeriodo) {
        this.valorPlanesCreadosPeriodo = valorPlanesCreadosPeriodo;
    }

    public int getUnidadesVentaDirecta() {
        return unidadesVentaDirecta;
    }

    public void setUnidadesVentaDirecta(int unidadesVentaDirecta) {
        this.unidadesVentaDirecta = unidadesVentaDirecta;
    }

    public int getUnidadesPlanSepareEntregado() {
        return unidadesPlanSepareEntregado;
    }

    public void setUnidadesPlanSepareEntregado(int unidadesPlanSepareEntregado) {
        this.unidadesPlanSepareEntregado = unidadesPlanSepareEntregado;
    }

    public int getUnidadesComercializadasTotal() {
        return unidadesComercializadasTotal;
    }

    public void setUnidadesComercializadasTotal(int unidadesComercializadasTotal) {
        this.unidadesComercializadasTotal = unidadesComercializadasTotal;
    }

    public int getSesionesCajaCerradas() {
        return sesionesCajaCerradas;
    }

    public void setSesionesCajaCerradas(int sesionesCajaCerradas) {
        this.sesionesCajaCerradas = sesionesCajaCerradas;
    }

    public BigDecimal getDiferenciaArqueosAcumulada() {
        return diferenciaArqueosAcumulada;
    }

    public void setDiferenciaArqueosAcumulada(BigDecimal diferenciaArqueosAcumulada) {
        this.diferenciaArqueosAcumulada = diferenciaArqueosAcumulada;
    }

    public int getUnidadesEntradasInventario() {
        return unidadesEntradasInventario;
    }

    public void setUnidadesEntradasInventario(int unidadesEntradasInventario) {
        this.unidadesEntradasInventario = unidadesEntradasInventario;
    }

    public int getUnidadesCorreccionesNetas() {
        return unidadesCorreccionesNetas;
    }

    public void setUnidadesCorreccionesNetas(int unidadesCorreccionesNetas) {
        this.unidadesCorreccionesNetas = unidadesCorreccionesNetas;
    }

    public int getUnidadesBajasDano() {
        return unidadesBajasDano;
    }

    public void setUnidadesBajasDano(int unidadesBajasDano) {
        this.unidadesBajasDano = unidadesBajasDano;
    }

    public BigDecimal getMetaMensualObjetivo() {
        return metaMensualObjetivo;
    }

    public void setMetaMensualObjetivo(BigDecimal metaMensualObjetivo) {
        this.metaMensualObjetivo = metaMensualObjetivo;
    }

    public BigDecimal getPorcentajeCumplimientoMeta() {
        return porcentajeCumplimientoMeta;
    }

    public void setPorcentajeCumplimientoMeta(BigDecimal porcentajeCumplimientoMeta) {
        this.porcentajeCumplimientoMeta = porcentajeCumplimientoMeta;
    }

    public String getResumenDetalleJson() {
        return resumenDetalleJson;
    }

    public void setResumenDetalleJson(String resumenDetalleJson) {
        this.resumenDetalleJson = resumenDetalleJson;
    }

    public String getObservacion() {
        return observacion;
    }

    public void setObservacion(String observacion) {
        this.observacion = observacion;
    }
}

