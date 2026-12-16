package com.comercialpos.domain.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;

import java.time.OffsetDateTime;
import java.time.ZoneId;

@Entity
@Table(name = "clientes")
public class Cliente {

    public static final String CONSUMIDOR_FINAL_IDENTIFICACION = "9999999999999";
    public static final String CONSUMIDOR_FINAL_NOMBRE = "Consumidor Final";
    private static final ZoneId ZONA_ECUADOR = ZoneId.of("America/Guayaquil");

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "identificacion", nullable = false, unique = true, length = 20)
    private String identificacion;

    @Column(name = "nombre_completo", nullable = false, length = 150)
    private String nombreCompleto;

    @Column(name = "telefono", length = 25)
    private String telefono;

    @Column(name = "es_consumidor_final", nullable = false)
    private boolean esConsumidorFinal = false;

    @Column(name = "creado_en", nullable = false, updatable = false)
    private OffsetDateTime creadoEn;

    public Cliente() {
    }

    public Cliente(String identificacion, String nombreCompleto, String telefono, boolean esConsumidorFinal) {
        this.identificacion = identificacion;
        this.nombreCompleto = nombreCompleto;
        this.telefono = telefono;
        this.esConsumidorFinal = esConsumidorFinal;
        this.creadoEn = OffsetDateTime.now(ZONA_ECUADOR);
    }

    @PrePersist
    void prePersist() {
        if (this.creadoEn == null) {
            this.creadoEn = OffsetDateTime.now(ZONA_ECUADOR);
        }
    }

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public String getIdentificacion() {
        return identificacion;
    }

    public void setIdentificacion(String identificacion) {
        this.identificacion = identificacion;
    }

    public String getNombreCompleto() {
        return nombreCompleto;
    }

    public void setNombreCompleto(String nombreCompleto) {
        this.nombreCompleto = nombreCompleto;
    }

    public String getTelefono() {
        return telefono;
    }

    public void setTelefono(String telefono) {
        this.telefono = telefono;
    }

    public boolean isEsConsumidorFinal() {
        return esConsumidorFinal;
    }

    public void setEsConsumidorFinal(boolean esConsumidorFinal) {
        this.esConsumidorFinal = esConsumidorFinal;
    }

    public OffsetDateTime getCreadoEn() {
        return creadoEn;
    }

    public void setCreadoEn(OffsetDateTime creadoEn) {
        this.creadoEn = creadoEn;
    }
}

