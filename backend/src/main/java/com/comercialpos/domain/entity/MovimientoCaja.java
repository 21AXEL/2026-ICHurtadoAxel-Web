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
@Table(name = "movimientos_caja")
public class MovimientoCaja {

    private static final ZoneId ZONA_ECUADOR = ZoneId.of("America/Guayaquil");

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "sesion_caja_id", nullable = false)
    private SesionCaja sesionCaja;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "usuario_id", nullable = false)
    private Usuario usuario;

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "venta_id", unique = true)
    private Venta venta;

    @Column(name = "abono_plan_separe_id", unique = true)
    private Long abonoPlanSepareId;

    @Enumerated(EnumType.STRING)
    @Column(name = "tipo_movimiento", nullable = false, length = 10)
    private TipoMovimientoCaja tipoMovimiento;

    @Enumerated(EnumType.STRING)
    @Column(name = "origen", nullable = false, length = 25)
    private OrigenMovimientoCaja origen;

    @Enumerated(EnumType.STRING)
    @Column(name = "medio_pago", nullable = false, length = 20)
    private MedioPago medioPago;

    @Column(name = "monto", nullable = false, precision = 12, scale = 2)
    private BigDecimal monto;

    @Column(name = "descripcion", nullable = false, length = 200)
    private String descripcion;

    @Column(name = "fecha", nullable = false, updatable = false)
    private OffsetDateTime fecha;

    public MovimientoCaja() {
    }

    public static MovimientoCaja ingresoPorVenta(
            SesionCaja sesionCaja,
            Usuario usuario,
            Venta venta,
            MedioPago medioPago,
            BigDecimal montoRealVenta,
            String descripcion
    ) {
        MovimientoCaja mov = new MovimientoCaja();
        mov.sesionCaja = sesionCaja;
        mov.usuario = usuario;
        mov.venta = venta;
        mov.abonoPlanSepareId = null;
        mov.tipoMovimiento = TipoMovimientoCaja.INGRESO;
        mov.origen = OrigenMovimientoCaja.VENTA;
        mov.medioPago = medioPago;
        mov.monto = montoRealVenta;
        mov.descripcion = descripcion;
        mov.fecha = OffsetDateTime.now(ZONA_ECUADOR);
        return mov;
    }

    public static MovimientoCaja ingresoPorAbonoPlanSepare(
            SesionCaja sesionCaja,
            Usuario usuario,
            Long abonoPlanSepareId,
            MedioPago medioPago,
            BigDecimal montoRealAbono,
            String descripcion
    ) {
        MovimientoCaja mov = new MovimientoCaja();
        mov.sesionCaja = sesionCaja;
        mov.usuario = usuario;
        mov.venta = null;
        mov.abonoPlanSepareId = abonoPlanSepareId;
        mov.tipoMovimiento = TipoMovimientoCaja.INGRESO;
        mov.origen = OrigenMovimientoCaja.ABONO_PLAN_SEPARE;
        mov.medioPago = medioPago;
        mov.monto = montoRealAbono;
        mov.descripcion = descripcion;
        mov.fecha = OffsetDateTime.now(ZONA_ECUADOR);
        return mov;
    }

    @PrePersist
    void prePersist() {
        if (this.fecha == null) {
            this.fecha = OffsetDateTime.now(ZONA_ECUADOR);
        }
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

    public Usuario getUsuario() {
        return usuario;
    }

    public void setUsuario(Usuario usuario) {
        this.usuario = usuario;
    }

    public Venta getVenta() {
        return venta;
    }

    public void setVenta(Venta venta) {
        this.venta = venta;
    }

    public Long getAbonoPlanSepareId() {
        return abonoPlanSepareId;
    }

    public void setAbonoPlanSepareId(Long abonoPlanSepareId) {
        this.abonoPlanSepareId = abonoPlanSepareId;
    }

    public TipoMovimientoCaja getTipoMovimiento() {
        return tipoMovimiento;
    }

    public void setTipoMovimiento(TipoMovimientoCaja tipoMovimiento) {
        this.tipoMovimiento = tipoMovimiento;
    }

    public OrigenMovimientoCaja getOrigen() {
        return origen;
    }

    public void setOrigen(OrigenMovimientoCaja origen) {
        this.origen = origen;
    }

    public MedioPago getMedioPago() {
        return medioPago;
    }

    public void setMedioPago(MedioPago medioPago) {
        this.medioPago = medioPago;
    }

    public BigDecimal getMonto() {
        return monto;
    }

    public void setMonto(BigDecimal monto) {
        this.monto = monto;
    }

    public String getDescripcion() {
        return descripcion;
    }

    public void setDescripcion(String descripcion) {
        this.descripcion = descripcion;
    }

    public OffsetDateTime getFecha() {
        return fecha;
    }

    public void setFecha(OffsetDateTime fecha) {
        this.fecha = fecha;
    }
}

