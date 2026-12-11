package com.comercialpos.controller;

import com.comercialpos.domain.entity.Categoria;
import com.comercialpos.domain.entity.Producto;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.domain.entity.VarianteProducto;
import com.comercialpos.exception.GlobalExceptionHandler;
import com.comercialpos.repository.CategoriaRepository;
import com.comercialpos.repository.ProductoRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.repository.VarianteProductoRepository;
import com.comercialpos.security.JwtAuthenticationFilter;
import com.comercialpos.security.JwtProperties;
import com.comercialpos.security.JwtService;
import com.comercialpos.security.SecurityConfig;
import com.comercialpos.service.CatalogoService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = {CategoriaController.class, ProductoController.class, VarianteController.class})
@Import({
        SecurityConfig.class,
        JwtService.class,
        JwtAuthenticationFilter.class,
        CatalogoService.class,
        GlobalExceptionHandler.class,
        CatalogoManagementTest.JwtPropsConfig.class
})
@TestPropertySource(properties = {
        "app.security.jwt.secret=Test_JWT_Secret_Key_32_Bytes_Minimum_Length_12345!",
        "app.security.jwt.expiration-seconds=3600"
})
class CatalogoManagementTest {

    @EnableConfigurationProperties(JwtProperties.class)
    static class JwtPropsConfig {
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private JwtService jwtService;

    @MockitoBean
    private UsuarioRepository usuarioRepository;

    @MockitoBean
    private CategoriaRepository categoriaRepository;

    @MockitoBean
    private ProductoRepository productoRepository;

    @MockitoBean
    private VarianteProductoRepository varianteRepository;

    private String adminToken;
    private String cajeroToken;
    private String encargadoToken;
    private Categoria categoriaCalzado;
    private Categoria categoriaMaquillaje;
    private Categoria categoriaAccesorios;

    @BeforeEach
    void setUp() {
        Usuario admin = new Usuario("admin", passwordEncoder.encode("ClaveAdmin123!"), "Gerente", RolUsuario.ADMINISTRADOR, true);
        admin.setId(1L);
        Usuario cajero = new Usuario("cajero1", passwordEncoder.encode("ClaveCajero123!"), "Cajero", RolUsuario.CAJERO, true);
        cajero.setId(2L);
        Usuario encargado = new Usuario("inv1", passwordEncoder.encode("ClaveInv123!"), "Inventario", RolUsuario.ENCARGADO_INVENTARIO, true);
        encargado.setId(3L);

        adminToken = jwtService.generateToken(admin);
        cajeroToken = jwtService.generateToken(cajero);
        encargadoToken = jwtService.generateToken(encargado);

        when(usuarioRepository.findByUsername("admin")).thenReturn(Optional.of(admin));
        when(usuarioRepository.findByUsername("cajero1")).thenReturn(Optional.of(cajero));
        when(usuarioRepository.findByUsername("inv1")).thenReturn(Optional.of(encargado));

        categoriaCalzado = new Categoria("Calzado", true);
        categoriaCalzado.setId(1L);
        categoriaMaquillaje = new Categoria("Maquillaje", true);
        categoriaMaquillaje.setId(2L);
        categoriaAccesorios = new Categoria("Accesorios", true);
        categoriaAccesorios.setId(3L);
    }

    @Test
    void administradorCreaYActualizaCategoriaYDetectaDuplicado409() throws Exception {
        when(categoriaRepository.existsByNombreIgnoreCase("Calzado")).thenReturn(false);
        when(categoriaRepository.save(any(Categoria.class))).thenAnswer(inv -> {
            Categoria c = inv.getArgument(0);
            if (c.getId() == null) {
                c.setId(1L);
            }
            return c;
        });

        mockMvc.perform(post("/api/categorias")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "nombre": "Calzado"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(1))
                .andExpect(jsonPath("$.nombre").value("Calzado"))
                .andExpect(jsonPath("$.activa").value(true));

        // Duplicado -> 409
        when(categoriaRepository.existsByNombreIgnoreCase("Calzado")).thenReturn(true);
        mockMvc.perform(post("/api/categorias")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "nombre": "Calzado"
                                }
                                """))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.status").value(409));

        // Actualizar existente -> 200
        when(categoriaRepository.findById(1L)).thenReturn(Optional.of(categoriaCalzado));
        when(categoriaRepository.existsByNombreIgnoreCaseAndIdNot("Calzado Urbano", 1L)).thenReturn(false);

        mockMvc.perform(put("/api/categorias/1")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "nombre": "Calzado Urbano",
                                  "activa": true
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.nombre").value("Calzado Urbano"));
    }

    @Test
    void tresRolesConsultanCatalogoPeroSoloAdministradorPuedeModificarlo() throws Exception {
        when(categoriaRepository.findAllByOrderByNombreAsc()).thenReturn(List.of(categoriaCalzado, categoriaMaquillaje));
        when(productoRepository.findAllByOrderByNombreAsc()).thenReturn(List.of());
        when(varianteRepository.findAllByOrderByIdAsc()).thenReturn(List.of());

        // Sin token -> 401
        mockMvc.perform(get("/api/categorias")).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/productos")).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/variantes")).andExpect(status().isUnauthorized());

        // Lectura permitida para los 3 roles -> 200
        for (String token : List.of(adminToken, cajeroToken, encargadoToken)) {
            mockMvc.perform(get("/api/categorias").header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.length()").value(2));
            mockMvc.perform(get("/api/productos").header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                    .andExpect(status().isOk());
            mockMvc.perform(get("/api/variantes").header(HttpHeaders.AUTHORIZATION, "Bearer " + token))
                    .andExpect(status().isOk());
        }

        // Escritura prohibida para CAJERO y ENCARGADO_INVENTARIO -> 403
        for (String token : List.of(cajeroToken, encargadoToken)) {
            mockMvc.perform(post("/api/categorias")
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"nombre\":\"Ropa\"}"))
                    .andExpect(status().isForbidden());

            mockMvc.perform(post("/api/productos")
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"categoriaId\":1,\"nombre\":\"Zapato\"}"))
                    .andExpect(status().isForbidden());

            mockMvc.perform(post("/api/productos/10/variantes")
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"sku\":\"ZAP-01\",\"atributo\":\"Talla 38 / Negro\",\"precioMinorista\":25.00,\"precioMayorista\":20.00}"))
                    .andExpect(status().isForbidden());

            mockMvc.perform(put("/api/variantes/10")
                            .header(HttpHeaders.AUTHORIZATION, "Bearer " + token)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"sku\":\"ZAP-01\",\"atributo\":\"Talla 38 / Negro\",\"precioMinorista\":26.00,\"precioMayorista\":21.00}"))
                    .andExpect(status().isForbidden());
        }
    }

    @Test
    void administradorCreaProductoYValidaCategoriaExistenteYActiva() throws Exception {
        when(categoriaRepository.findById(1L)).thenReturn(Optional.of(categoriaCalzado));
        when(productoRepository.save(any(Producto.class))).thenAnswer(inv -> {
            Producto p = inv.getArgument(0);
            p.setId(10L);
            p.setCreadoEn(OffsetDateTime.now());
            return p;
        });

        mockMvc.perform(post("/api/productos")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "categoriaId": 1,
                                  "nombre": "Zapato deportivo urbano",
                                  "descripcion": "Suela antideslizante"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(10))
                .andExpect(jsonPath("$.categoriaNombre").value("Calzado"))
                .andExpect(jsonPath("$.variantes.length()").value(0));

        // Categoria inexistente -> 404
        when(categoriaRepository.findById(999L)).thenReturn(Optional.empty());
        mockMvc.perform(post("/api/productos")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "categoriaId": 999,
                                  "nombre": "Producto sin categoría"
                                }
                                """))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.status").value(404));

        // Categoria inactiva -> 400
        Categoria inactiva = new Categoria("Descontinuada", false);
        inactiva.setId(5L);
        when(categoriaRepository.findById(5L)).thenReturn(Optional.of(inactiva));
        mockMvc.perform(post("/api/productos")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "categoriaId": 5,
                                  "nombre": "Producto en categoría inactiva"
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400));
    }

    @Test
    void creaVariantesParaCalzadoMaquillajeYArticuloSimpleConStockInicialEnCero() throws Exception {
        Producto zapato = new Producto(categoriaCalzado, "Zapato casual", null, true);
        zapato.setId(10L);
        Producto labial = new Producto(categoriaMaquillaje, "Labial mate", null, true);
        labial.setId(20L);
        Producto paraguas = new Producto(categoriaAccesorios, "Paraguas plegable", null, true);
        paraguas.setId(30L);

        when(productoRepository.findWithCategoriaById(10L)).thenReturn(Optional.of(zapato));
        when(productoRepository.findWithCategoriaById(20L)).thenReturn(Optional.of(labial));
        when(productoRepository.findWithCategoriaById(30L)).thenReturn(Optional.of(paraguas));
        when(varianteRepository.existsBySkuIgnoreCase(any())).thenReturn(false);
        when(varianteRepository.save(any(VarianteProducto.class))).thenAnswer(inv -> {
            VarianteProducto v = inv.getArgument(0);
            if (v.getId() == null) {
                v.setId(100L);
            }
            return v;
        });

        // 1. Calzado por talla/color
        mockMvc.perform(post("/api/productos/10/variantes")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "sku": "ZAP-CAS-38-NEG",
                                  "atributo": "Talla 38 / Negro",
                                  "precioMinorista": 32.50,
                                  "precioMayorista": 27.00
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.atributo").value("Talla 38 / Negro"))
                .andExpect(jsonPath("$.stockFisico").value(0))
                .andExpect(jsonPath("$.stockReservado").value(0))
                .andExpect(jsonPath("$.stockDisponible").value(0));

        // 2. Maquillaje por tono
        mockMvc.perform(post("/api/productos/20/variantes")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "sku": "MAQ-LAB-NUDE02",
                                  "atributo": "Tono Nude 02",
                                  "precioMinorista": 6.50,
                                  "precioMayorista": 5.00
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.atributo").value("Tono Nude 02"))
                .andExpect(jsonPath("$.stockFisico").value(0));

        // 3. Articulo simple sin variacion compleja -> asigna "Estándar" por defecto
        mockMvc.perform(post("/api/productos/30/variantes")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "sku": "ACC-PAR-001",
                                  "precioMinorista": 8.00,
                                  "precioMayorista": 6.50
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.atributo").value("Estándar"))
                .andExpect(jsonPath("$.stockFisico").value(0));
    }

    @Test
    void actualizarVarianteNoModificaStockYValidaSkuDuplicadoYPrecios() throws Exception {
        Producto zapato = new Producto(categoriaCalzado, "Zapato casual", null, true);
        zapato.setId(10L);
        VarianteProducto existente = new VarianteProducto(
                zapato, "ZAP-01", "Talla 38 / Negro",
                new BigDecimal("30.00"), new BigDecimal("25.00"), true
        );
        existente.setId(50L);
        existente.setStockFisico(15);
        existente.setStockReservado(3);

        when(varianteRepository.findWithProductoById(50L)).thenReturn(Optional.of(existente));
        when(varianteRepository.existsBySkuIgnoreCaseAndIdNot("ZAP-01", 50L)).thenReturn(false);
        when(varianteRepository.save(any(VarianteProducto.class))).thenAnswer(inv -> inv.getArgument(0));

        // Aunque se envien campos extra de stock en el JSON, el catalogo NO altera stockFisico ni stockReservado
        mockMvc.perform(put("/api/variantes/50")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "sku": "ZAP-01",
                                  "atributo": "Talla 38 / Negro Mate",
                                  "precioMinorista": 34.00,
                                  "precioMayorista": 28.50,
                                  "stockFisico": 999,
                                  "stockReservado": 0
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.precioMinorista").value(34.00))
                .andExpect(jsonPath("$.precioMayorista").value(28.50))
                .andExpect(jsonPath("$.stockFisico").value(15))
                .andExpect(jsonPath("$.stockReservado").value(3))
                .andExpect(jsonPath("$.stockDisponible").value(12));

        ArgumentCaptor<VarianteProducto> captor = ArgumentCaptor.forClass(VarianteProducto.class);
        verify(varianteRepository).save(captor.capture());
        assertThat(captor.getValue().getStockFisico()).isEqualTo(15);
        assertThat(captor.getValue().getStockReservado()).isEqualTo(3);

        // SKU duplicado -> 409
        when(productoRepository.findWithCategoriaById(10L)).thenReturn(Optional.of(zapato));
        when(varianteRepository.existsBySkuIgnoreCase("ZAP-01")).thenReturn(true);
        mockMvc.perform(post("/api/productos/10/variantes")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "sku": "ZAP-01",
                                  "atributo": "Talla 39 / Negro",
                                  "precioMinorista": 34.00,
                                  "precioMayorista": 28.50
                                }
                                """))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.status").value(409));

        // Precios <= 0 o campos invalidos -> 400
        mockMvc.perform(post("/api/productos/10/variantes")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "sku": "ZAP-02",
                                  "atributo": "Talla 40",
                                  "precioMinorista": 0,
                                  "precioMayorista": -5
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400));

        verify(varianteRepository, never()).delete(any());
    }

    @Test
    void crearCategoriaValidaRetorna201YPersisteYRechazaSolicitudesInvalidas400() throws Exception {
        when(categoriaRepository.existsByNombreIgnoreCase("Calzado")).thenReturn(false);
        when(categoriaRepository.save(any(Categoria.class))).thenAnswer(inv -> {
            Categoria c = inv.getArgument(0);
            c.setId(15L);
            return c;
        });

        // Payload exacto enviado por React (objeto JSON valido) -> 201 Created y persistencia verificada
        mockMvc.perform(post("/api/categorias")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "nombre": "Calzado",
                                  "activa": true
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(15))
                .andExpect(jsonPath("$.nombre").value("Calzado"))
                .andExpect(jsonPath("$.activa").value(true));

        ArgumentCaptor<Categoria> captor = ArgumentCaptor.forClass(Categoria.class);
        verify(categoriaRepository).save(captor.capture());
        assertThat(captor.getValue().getNombre()).isEqualTo("Calzado");
        assertThat(captor.getValue().isActiva()).isTrue();

        // JSON vacio -> 400 con detalle de validacion
        mockMvc.perform(post("/api/categorias")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400))
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("nombre")));

        // JSON mal formado / doblemente serializado -> 400 con mensaje claro
        mockMvc.perform(post("/api/categorias")
                        .header(HttpHeaders.AUTHORIZATION, "Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("\"{\\\"nombre\\\":\\\"Calzado\\\"}\""))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400))
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("No se pudieron leer los datos enviados")));
    }
}

