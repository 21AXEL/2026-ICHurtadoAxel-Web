package com.comercialpos.domain.entity;

import com.comercialpos.service.SkuGeneratorService;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "categorias")
public class Categoria {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "nombre", nullable = false, unique = true, length = 80)
    private String nombre;

    @Column(name = "prefijo_sku", nullable = false, unique = true, length = 10)
    private String prefijoSku;

    @Column(name = "ultimo_consecutivo_sku", nullable = false)
    private long ultimoConsecutivoSku = 0L;

    @Column(name = "activa", nullable = false)
    private boolean activa = true;

    public Categoria() {
    }

    public Categoria(String nombre, boolean activa) {
        this(nombre, activa, SkuGeneratorService.calcularPrefijoBase(nombre));
    }

    public Categoria(String nombre, boolean activa, String prefijoSku) {
        this.nombre = nombre;
        this.activa = activa;
        this.prefijoSku = prefijoSku;
        this.ultimoConsecutivoSku = 0L;
    }

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public String getNombre() {
        return nombre;
    }

    public void setNombre(String nombre) {
        this.nombre = nombre;
    }

    public String getPrefijoSku() {
        return prefijoSku;
    }

    public void setPrefijoSku(String prefijoSku) {
        this.prefijoSku = prefijoSku;
    }

    public long getUltimoConsecutivoSku() {
        return ultimoConsecutivoSku;
    }

    public void setUltimoConsecutivoSku(long ultimoConsecutivoSku) {
        this.ultimoConsecutivoSku = ultimoConsecutivoSku;
    }

    public long incrementarConsecutivoSku() {
        this.ultimoConsecutivoSku = Math.addExact(this.ultimoConsecutivoSku, 1L);
        return this.ultimoConsecutivoSku;
    }

    public boolean isActiva() {
        return activa;
    }

    public void setActiva(boolean activa) {
        this.activa = activa;
    }
}

