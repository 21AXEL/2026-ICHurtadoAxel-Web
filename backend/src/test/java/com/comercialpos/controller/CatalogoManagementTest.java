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
import com.comercialpos.security.AuthCookieService;
import com.comercialpos.security.CsrfCookieFilter;
import com.comercialpos.security.JwtAuthenticationFilter;
import com.comercialpos.security.JwtProperties;
import com.comercialpos.security.JwtService;
import com.comercialpos.security.OriginValidationFilter;
import com.comercialpos.security.SecurityConfig;
import com.comercialpos.service.CatalogoService;
import jakarta.servlet.http.Cookie;
import org.hamcrest.Matchers;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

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
        AuthCookieService.class,
        CsrfCookieFilter.class,
        OriginValidationFilter.class,
        JwtService.class,
        JwtAuthenticationFilter.class,
        CatalogoService.class,
        GlobalExceptionHandler.class,
        CatalogoManagementTest.JwtPropsConfig.class
})
@TestPropertySource(properties = {
        "app.security.jwt.secret=Test_JWT_Secret_Key_32_Bytes_Minimum_Length_12345!",
        "app.security.jwt.expiration-seconds=3600",
        "app.security.jwt.cookie-name=COMERCIALPOS_AUTH",
        "app.security.jwt.cookie-secure=false",
        "app.security.jwt.cookie-same-site=Lax"
})
class CatalogoManagementTest {

    private static final String CSRF_TOKEN = "test-csrf-catalogo-123456";
    private static final String TAB_ADMIN = "10101010101010101010101010101010";
    private static final String TAB_CAJERO = "20202020202020202020202020202020";
    private static final String TAB_INV = "30303030303030303030303030303030";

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

    private Cookie adminCookie;
    private Cookie cajeroCookie;
    private Cookie encargadoCookie;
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

        adminCookie = new Cookie("COMERCIALPOS_AUTH_" + TAB_ADMIN, jwtService.generateToken(admin));
        cajeroCookie = new Cookie("COMERCIALPOS_AUTH_" + TAB_CAJERO, jwtService.generateToken(cajero));
        encargadoCookie = new Cookie("COMERCIALPOS_AUTH_" + TAB_INV, jwtService.generateToken(encargado));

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

    private MockHttpServletRequestBuilder withTab(MockHttpServletRequestBuilder builder, String tabId, Cookie authCookie) {
        return builder
                .header(AuthCookieService.TAB_ID_HEADER, tabId)
                .cookie(authCookie);
    }

    private MockHttpServletRequestBuilder withCsrf(MockHttpServletRequestBuilder builder) {
        return builder
                .cookie(new Cookie("XSRF-TOKEN", CSRF_TOKEN))
                .header("X-XSRF-TOKEN", CSRF_TOKEN);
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

        mockMvc.perform(withCsrf(withTab(post("/api/categorias"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nombre\":\"Calzado\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(1))
                .andExpect(jsonPath("$.nombre").value("Calzado"))
                .andExpect(jsonPath("$.activa").value(true));

        when(categoriaRepository.existsByNombreIgnoreCase("Calzado")).thenReturn(true);
        mockMvc.perform(withCsrf(withTab(post("/api/categorias"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nombre\":\"Calzado\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.status").value(409));

        when(categoriaRepository.findById(1L)).thenReturn(Optional.of(categoriaCalzado));
        when(categoriaRepository.existsByNombreIgnoreCaseAndIdNot("Calzado Urbano", 1L)).thenReturn(false);
        mockMvc.perform(withCsrf(withTab(put("/api/categorias/1"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nombre\":\"Calzado Urbano\",\"activa\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.nombre").value("Calzado Urbano"));
    }

    @Test
    void tresRolesConsultanCatalogoPeroSoloAdministradorPuedeModificarlo() throws Exception {
        when(categoriaRepository.findAllByOrderByNombreAsc()).thenReturn(List.of(categoriaCalzado, categoriaMaquillaje));
        when(productoRepository.findAllByOrderByNombreAsc()).thenReturn(List.of());
        when(varianteRepository.findAllByOrderByIdAsc()).thenReturn(List.of());

        mockMvc.perform(get("/api/categorias")).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/productos")).andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/variantes")).andExpect(status().isUnauthorized());

        Cookie[] jar = {adminCookie, cajeroCookie, encargadoCookie};
        for (String tabId : List.of(TAB_ADMIN, TAB_CAJERO, TAB_INV)) {
            mockMvc.perform(get("/api/categorias").header(AuthCookieService.TAB_ID_HEADER, tabId).cookie(jar))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.length()").value(2));
            mockMvc.perform(get("/api/productos").header(AuthCookieService.TAB_ID_HEADER, tabId).cookie(jar))
                    .andExpect(status().isOk());
            mockMvc.perform(get("/api/variantes").header(AuthCookieService.TAB_ID_HEADER, tabId).cookie(jar))
                    .andExpect(status().isOk());
        }

        for (String tabId : List.of(TAB_CAJERO, TAB_INV)) {
            mockMvc.perform(withCsrf(post("/api/categorias"))
                            .header(AuthCookieService.TAB_ID_HEADER, tabId)
                            .cookie(jar)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"nombre\":\"Ropa\"}"))
                    .andExpect(status().isForbidden());

            mockMvc.perform(withCsrf(post("/api/productos"))
                            .header(AuthCookieService.TAB_ID_HEADER, tabId)
                            .cookie(jar)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"categoriaId\":1,\"nombre\":\"Zapato\"}"))
                    .andExpect(status().isForbidden());

            mockMvc.perform(withCsrf(post("/api/productos/10/variantes"))
                            .header(AuthCookieService.TAB_ID_HEADER, tabId)
                            .cookie(jar)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"sku\":\"ZAP-01\",\"atributo\":\"Talla 38 / Negro\",\"precioMinorista\":25.00,\"precioMayorista\":20.00}"))
                    .andExpect(status().isForbidden());

            mockMvc.perform(withCsrf(put("/api/variantes/10"))
                            .header(AuthCookieService.TAB_ID_HEADER, tabId)
                            .cookie(jar)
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

        mockMvc.perform(withCsrf(withTab(post("/api/productos"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"categoriaId\":1,\"nombre\":\"Zapato deportivo urbano\",\"descripcion\":\"Suela antideslizante\"}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(10))
                .andExpect(jsonPath("$.categoriaNombre").value("Calzado"))
                .andExpect(jsonPath("$.variantes.length()").value(0));

        when(categoriaRepository.findById(999L)).thenReturn(Optional.empty());
        mockMvc.perform(withCsrf(withTab(post("/api/productos"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"categoriaId\":999,\"nombre\":\"Producto sin categoría\"}"))
                .andExpect(status().isNotFound());

        Categoria inactiva = new Categoria("Descontinuada", false);
        inactiva.setId(5L);
        when(categoriaRepository.findById(5L)).thenReturn(Optional.of(inactiva));
        mockMvc.perform(withCsrf(withTab(post("/api/productos"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"categoriaId\":5,\"nombre\":\"Producto inactivo\"}"))
                .andExpect(status().isBadRequest());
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

        mockMvc.perform(withCsrf(withTab(post("/api/productos/10/variantes"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sku\":\"ZAP-CAS-38-NEG\",\"atributo\":\"Talla 38 / Negro\",\"precioMinorista\":32.50,\"precioMayorista\":27.00}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.atributo").value("Talla 38 / Negro"))
                .andExpect(jsonPath("$.stockFisico").value(0));

        mockMvc.perform(withCsrf(withTab(post("/api/productos/20/variantes"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sku\":\"MAQ-LAB-NUDE02\",\"atributo\":\"Tono Nude 02\",\"precioMinorista\":6.50,\"precioMayorista\":5.00}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.atributo").value("Tono Nude 02"));

        mockMvc.perform(withCsrf(withTab(post("/api/productos/30/variantes"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sku\":\"ACC-PAR-001\",\"precioMinorista\":8.00,\"precioMayorista\":6.50}"))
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

        mockMvc.perform(withCsrf(withTab(put("/api/variantes/50"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sku\":\"ZAP-01\",\"atributo\":\"Talla 38 / Negro Mate\",\"precioMinorista\":34.00,\"precioMayorista\":28.50,\"stockFisico\":999,\"stockReservado\":0}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.stockFisico").value(15))
                .andExpect(jsonPath("$.stockReservado").value(3))
                .andExpect(jsonPath("$.stockDisponible").value(12));

        when(productoRepository.findWithCategoriaById(10L)).thenReturn(Optional.of(zapato));
        when(varianteRepository.existsBySkuIgnoreCase("ZAP-01")).thenReturn(true);
        mockMvc.perform(withCsrf(withTab(post("/api/productos/10/variantes"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sku\":\"ZAP-01\",\"atributo\":\"Talla 39\",\"precioMinorista\":34.00,\"precioMayorista\":28.50}"))
                .andExpect(status().isConflict());

        mockMvc.perform(withCsrf(withTab(post("/api/productos/10/variantes"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sku\":\"ZAP-02\",\"atributo\":\"Talla 40\",\"precioMinorista\":0,\"precioMayorista\":-5}"))
                .andExpect(status().isBadRequest());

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

        mockMvc.perform(withCsrf(withTab(post("/api/categorias"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"nombre\":\"Calzado\",\"activa\":true}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(15))
                .andExpect(jsonPath("$.nombre").value("Calzado"))
                .andExpect(jsonPath("$.activa").value(true));

        ArgumentCaptor<Categoria> captor = ArgumentCaptor.forClass(Categoria.class);
        verify(categoriaRepository).save(captor.capture());
        assertThat(captor.getValue().getNombre()).isEqualTo("Calzado");
        assertThat(captor.getValue().isActiva()).isTrue();

        mockMvc.perform(withCsrf(withTab(post("/api/categorias"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(Matchers.containsString("nombre")));

        mockMvc.perform(withCsrf(withTab(post("/api/categorias"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("\"{\\\"nombre\\\":\\\"Calzado\\\"}\""))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(Matchers.containsString("No se pudieron leer los datos enviados")));
    }

    @Test
    void administradorConfiguraCantidadMinimaMayoristaYRechazaPrecioMayoristaSuperiorAlMinorista() throws Exception {
        when(categoriaRepository.findById(1L)).thenReturn(Optional.of(categoriaCalzado));
        when(productoRepository.save(any(Producto.class))).thenAnswer(inv -> {
            Producto p = inv.getArgument(0);
            if (p.getId() == null) {
                p.setId(40L);
            }
            if (p.getCreadoEn() == null) {
                p.setCreadoEn(OffsetDateTime.now());
            }
            return p;
        });

        // 1. Crear producto con minimo mayorista = 3 -> 201
        mockMvc.perform(withCsrf(withTab(post("/api/productos"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"categoriaId\":1,\"nombre\":\"Zapato escolar\",\"cantidadMinimaMayorista\":3}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.cantidadMinimaMayorista").value(3));

        // 2. Actualizar producto cambiando a minimo = 6 y luego a NULL (solo minorista) -> 200
        Producto zapatoEscolar = new Producto(categoriaCalzado, "Zapato escolar", null, true, 3);
        zapatoEscolar.setId(40L);
        when(productoRepository.findWithCategoriaById(40L)).thenReturn(Optional.of(zapatoEscolar));
        when(varianteRepository.findByProductoIdOrderByIdAsc(40L)).thenReturn(List.of());

        mockMvc.perform(withCsrf(withTab(put("/api/productos/40"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"categoriaId\":1,\"nombre\":\"Zapato escolar\",\"cantidadMinimaMayorista\":6}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.cantidadMinimaMayorista").value(6));

        mockMvc.perform(withCsrf(withTab(put("/api/productos/40"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"categoriaId\":1,\"nombre\":\"Zapato escolar\",\"cantidadMinimaMayorista\":null}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.cantidadMinimaMayorista").doesNotExist());

        // 3. Rechazar cantidadMinimaMayorista invalida (1, 0, -2) -> 400
        for (int badMin : List.of(1, 0, -2)) {
            mockMvc.perform(withCsrf(withTab(post("/api/productos"), TAB_ADMIN, adminCookie))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"categoriaId\":1,\"nombre\":\"Producto invalido\",\"cantidadMinimaMayorista\":" + badMin + "}"))
                    .andExpect(status().isBadRequest());
        }

        // 4. Rechazar precioMayorista > precioMinorista al crear y editar variante -> 400
        zapatoEscolar.setCantidadMinimaMayorista(3);
        when(varianteRepository.existsBySkuIgnoreCase(any())).thenReturn(false);
        when(varianteRepository.save(any(VarianteProducto.class))).thenAnswer(inv -> {
            VarianteProducto v = inv.getArgument(0);
            if (v.getId() == null) v.setId(201L);
            return v;
        });

        mockMvc.perform(withCsrf(withTab(post("/api/productos/40/variantes"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sku\":\"ZAP-ESC-35\",\"atributo\":\"Talla 35\",\"precioMinorista\":20.00,\"precioMayorista\":22.00}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(Matchers.containsString("no puede ser superior al precio minorista")));

        // Permitir precioMayorista == precioMinorista y exponer productoCantidadMinimaMayorista -> 201
        mockMvc.perform(withCsrf(withTab(post("/api/productos/40/variantes"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sku\":\"ZAP-ESC-35\",\"atributo\":\"Talla 35\",\"precioMinorista\":20.00,\"precioMayorista\":20.00}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.productoCantidadMinimaMayorista").value(3));

        VarianteProducto varExistente = new VarianteProducto(
                zapatoEscolar, "ZAP-ESC-35", "Talla 35",
                new BigDecimal("20.00"), new BigDecimal("18.00"), true
        );
        varExistente.setId(201L);
        when(varianteRepository.findWithProductoById(201L)).thenReturn(Optional.of(varExistente));
        when(varianteRepository.existsBySkuIgnoreCaseAndIdNot("ZAP-ESC-35", 201L)).thenReturn(false);

        mockMvc.perform(withCsrf(withTab(put("/api/variantes/201"), TAB_ADMIN, adminCookie))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sku\":\"ZAP-ESC-35\",\"atributo\":\"Talla 35\",\"precioMinorista\":19.00,\"precioMayorista\":21.00}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(Matchers.containsString("no puede ser superior al precio minorista")));
    }
}
