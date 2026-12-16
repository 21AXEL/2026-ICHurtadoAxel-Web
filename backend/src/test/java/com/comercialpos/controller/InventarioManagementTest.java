package com.comercialpos.controller;

import com.comercialpos.domain.entity.AjusteInventario;
import com.comercialpos.domain.entity.Categoria;
import com.comercialpos.domain.entity.Producto;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.TipoAjusteInventario;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.domain.entity.VarianteProducto;
import com.comercialpos.exception.GlobalExceptionHandler;
import com.comercialpos.repository.AjusteInventarioRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.repository.VarianteProductoRepository;
import com.comercialpos.security.AuthCookieService;
import com.comercialpos.security.CsrfCookieFilter;
import com.comercialpos.security.JwtAuthenticationFilter;
import com.comercialpos.security.JwtProperties;
import com.comercialpos.security.JwtService;
import com.comercialpos.security.OriginValidationFilter;
import com.comercialpos.security.SecurityConfig;
import com.comercialpos.service.InventarioService;
import jakarta.servlet.http.Cookie;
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
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = {InventarioController.class})
@Import({
        SecurityConfig.class,
        AuthCookieService.class,
        CsrfCookieFilter.class,
        OriginValidationFilter.class,
        JwtService.class,
        JwtAuthenticationFilter.class,
        InventarioService.class,
        GlobalExceptionHandler.class,
        InventarioManagementTest.JwtPropsConfig.class
})
@TestPropertySource(properties = {
        "app.security.jwt.secret=Test_JWT_Secret_Key_32_Bytes_Minimum_Length_12345!",
        "app.security.jwt.expiration-seconds=3600",
        "app.security.jwt.cookie-name=COMERCIALPOS_AUTH",
        "app.security.jwt.cookie-secure=false",
        "app.security.jwt.cookie-same-site=Lax"
})
class InventarioManagementTest {

    private static final String CSRF_TOKEN = "test-csrf-inventario-123456";
    private static final String TAB_ADMIN = "a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1";
    private static final String TAB_INV = "b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2";
    private static final String TAB_CAJERO = "c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3";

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
    private VarianteProductoRepository varianteRepository;

    @MockitoBean
    private AjusteInventarioRepository ajusteInventarioRepository;

    private Usuario admin;
    private Usuario encargado;
    private Usuario cajero;
    private Cookie adminCookie;
    private Cookie encargadoCookie;
    private Cookie cajeroCookie;
    private VarianteProducto varianteZapato;

    @BeforeEach
    void setUp() {
        admin = new Usuario("admin", passwordEncoder.encode("ClaveAdmin123!"), "Gerente Principal", RolUsuario.ADMINISTRADOR, true);
        admin.setId(1L);
        encargado = new Usuario("inv1", passwordEncoder.encode("ClaveInv123!"), "Encargado Inventario", RolUsuario.ENCARGADO_INVENTARIO, true);
        encargado.setId(2L);
        cajero = new Usuario("cajero1", passwordEncoder.encode("ClaveCajero123!"), "Cajero Turno", RolUsuario.CAJERO, true);
        cajero.setId(3L);

        adminCookie = new Cookie("COMERCIALPOS_AUTH_" + TAB_ADMIN, jwtService.generateToken(admin));
        encargadoCookie = new Cookie("COMERCIALPOS_AUTH_" + TAB_INV, jwtService.generateToken(encargado));
        cajeroCookie = new Cookie("COMERCIALPOS_AUTH_" + TAB_CAJERO, jwtService.generateToken(cajero));

        when(usuarioRepository.findByUsername("admin")).thenReturn(Optional.of(admin));
        when(usuarioRepository.findByUsername("inv1")).thenReturn(Optional.of(encargado));
        when(usuarioRepository.findByUsername("cajero1")).thenReturn(Optional.of(cajero));
        when(usuarioRepository.findById(1L)).thenReturn(Optional.of(admin));
        when(usuarioRepository.findById(2L)).thenReturn(Optional.of(encargado));
        when(usuarioRepository.findById(3L)).thenReturn(Optional.of(cajero));

        Categoria calzado = new Categoria("Calzado", true);
        calzado.setId(10L);
        Producto zapato = new Producto(calzado, "Zapato urbano", "Suela caucho", true);
        zapato.setId(20L);
        varianteZapato = new VarianteProducto(
                zapato, "ZAP-38-NEG", "Talla 38 / Negro",
                new BigDecimal("35.00"), new BigDecimal("28.00"), true
        );
        varianteZapato.setId(100L);
        varianteZapato.setStockFisico(10);
        varianteZapato.setStockReservado(3);
    }

    private MockHttpServletRequestBuilder withCsrf(MockHttpServletRequestBuilder builder) {
        return builder
                .cookie(new Cookie("XSRF-TOKEN", CSRF_TOKEN))
                .header("X-XSRF-TOKEN", CSRF_TOKEN)
                .header(HttpHeaders.HOST, "127.0.0.1:3000")
                .header(HttpHeaders.ORIGIN, "http://127.0.0.1:3000");
    }

    @Test
    void encargadoYAdministradorRegistranEntradaActualizandoStockYUsandoIdentidadAutenticada() throws Exception {
        when(varianteRepository.findByIdForUpdate(100L)).thenReturn(Optional.of(varianteZapato));
        when(varianteRepository.save(any(VarianteProducto.class))).thenAnswer(inv -> inv.getArgument(0));
        when(ajusteInventarioRepository.save(any(AjusteInventario.class))).thenAnswer(inv -> {
            AjusteInventario a = inv.getArgument(0);
            a.setId(501L);
            a.setFecha(OffsetDateTime.now());
            return a;
        });

        // 1. ENCARGADO_INVENTARIO registra entrada (+5) e intenta enviar un usuarioId falsificado (999) que debe ignorarse
        mockMvc.perform(withCsrf(post("/api/inventario/entradas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(adminCookie, encargadoCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "varianteId": 100,
                                  "cantidad": 5,
                                  "observacion": "Compra proveedor lote #12",
                                  "usuarioId": 999
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.movimientoId").value(501))
                .andExpect(jsonPath("$.varianteId").value(100))
                .andExpect(jsonPath("$.tipoAjuste").value("ENTRADA"))
                .andExpect(jsonPath("$.cantidad").value(5))
                .andExpect(jsonPath("$.stockAnterior").value(10))
                .andExpect(jsonPath("$.stockNuevo").value(15))
                .andExpect(jsonPath("$.stockReservado").value(3))
                .andExpect(jsonPath("$.stockDisponible").value(12))
                .andExpect(jsonPath("$.observacion").value("Compra proveedor lote #12"))
                .andExpect(jsonPath("$.usuarioId").value(2))
                .andExpect(jsonPath("$.usuarioUsername").value("inv1"));

        ArgumentCaptor<AjusteInventario> ajusteCaptor = ArgumentCaptor.forClass(AjusteInventario.class);
        verify(ajusteInventarioRepository).save(ajusteCaptor.capture());
        AjusteInventario savedAjuste = ajusteCaptor.getValue();
        assertThat(savedAjuste.getTipoAjuste()).isEqualTo(TipoAjusteInventario.ENTRADA);
        assertThat(savedAjuste.getUsuario().getId()).isEqualTo(2L);
        assertThat(savedAjuste.getCantidadAjuste()).isEqualTo(5);
        assertThat(savedAjuste.getStockAnterior()).isEqualTo(10);
        assertThat(savedAjuste.getStockNuevo()).isEqualTo(15);

        // 2. ADMINISTRADOR registra entrada (+4) sin observacion -> aplica motivo por defecto
        mockMvc.perform(withCsrf(post("/api/inventario/entradas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .cookie(adminCookie, encargadoCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "varianteId": 100,
                                  "cantidad": 4
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.stockAnterior").value(15))
                .andExpect(jsonPath("$.stockNuevo").value(19))
                .andExpect(jsonPath("$.stockDisponible").value(16))
                .andExpect(jsonPath("$.observacion").value(InventarioService.MOTIVO_ENTRADA_DEFECTO))
                .andExpect(jsonPath("$.usuarioId").value(1))
                .andExpect(jsonPath("$.usuarioUsername").value("admin"));
    }

    @Test
    void tresRolesConsultanExistenciasPeroCajeroRecibe403AlRegistrarEntradas() throws Exception {
        when(varianteRepository.findAllByOrderByIdAsc()).thenReturn(List.of(varianteZapato));
        Cookie[] sharedJar = {adminCookie, encargadoCookie, cajeroCookie};

        // Sin autenticacion -> 401
        mockMvc.perform(get("/api/inventario/existencias")).andExpect(status().isUnauthorized());
        mockMvc.perform(withCsrf(post("/api/inventario/entradas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":100,\"cantidad\":5}"))
                .andExpect(status().isUnauthorized());

        // Los 3 roles consultan GET /api/inventario/existencias -> 200 OK
        for (String tabId : List.of(TAB_ADMIN, TAB_INV, TAB_CAJERO)) {
            mockMvc.perform(get("/api/inventario/existencias")
                            .header(AuthCookieService.TAB_ID_HEADER, tabId)
                            .cookie(sharedJar))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.length()").value(1))
                    .andExpect(jsonPath("$[0].sku").value("ZAP-38-NEG"))
                    .andExpect(jsonPath("$[0].stockFisico").value(10))
                    .andExpect(jsonPath("$[0].stockReservado").value(3))
                    .andExpect(jsonPath("$[0].stockDisponible").value(7));
        }

        // CAJERO intentando POST /api/inventario/entradas (incluso con cookie admin en el jar) -> 403
        mockMvc.perform(withCsrf(post("/api/inventario/entradas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO)
                        .cookie(sharedJar)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":100,\"cantidad\":5}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.status").value(403));

        // Sin CSRF -> 403
        mockMvc.perform(post("/api/inventario/entradas")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .header(HttpHeaders.HOST, "127.0.0.1:3000")
                        .header(HttpHeaders.ORIGIN, "http://127.0.0.1:3000")
                        .cookie(encargadoCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":100,\"cantidad\":5}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.message").value("Token CSRF faltante o inválido"));

        // Origin cruzado -> 403
        mockMvc.perform(post("/api/inventario/entradas")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .header(HttpHeaders.HOST, "127.0.0.1:3000")
                        .header(HttpHeaders.ORIGIN, "https://atacante.example")
                        .cookie(encargadoCookie, new Cookie("XSRF-TOKEN", CSRF_TOKEN))
                        .header("X-XSRF-TOKEN", CSRF_TOKEN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":100,\"cantidad\":5}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.message").value("Origen de solicitud no permitido"));

        verify(ajusteInventarioRepository, never()).save(any());
    }

    @Test
    void rechazaCantidadesInvalidasVarianteInexistenteYVarianteOProductoInactivo() throws Exception {
        // Cantidad <= 0 -> 400
        mockMvc.perform(withCsrf(post("/api/inventario/entradas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(encargadoCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":100,\"cantidad\":0}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400));

        mockMvc.perform(withCsrf(post("/api/inventario/entradas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(encargadoCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":100,\"cantidad\":-4}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400));

        // Variante inexistente -> 404
        when(varianteRepository.findByIdForUpdate(999L)).thenReturn(Optional.empty());
        mockMvc.perform(withCsrf(post("/api/inventario/entradas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(encargadoCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":999,\"cantidad\":5}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.status").value(404));

        // Variante inactiva -> 400
        varianteZapato.setActivo(false);
        when(varianteRepository.findByIdForUpdate(100L)).thenReturn(Optional.of(varianteZapato));
        mockMvc.perform(withCsrf(post("/api/inventario/entradas"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(encargadoCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":100,\"cantidad\":5}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.status").value(400));

        verify(ajusteInventarioRepository, never()).save(any());
    }

    @Test
    void correccionPositivaYNegativaCalculaDiferenciaActualizaStockYUsaResponsableAutenticado() throws Exception {
        when(varianteRepository.findByIdForUpdate(100L)).thenReturn(Optional.of(varianteZapato));
        when(varianteRepository.save(any(VarianteProducto.class))).thenAnswer(inv -> inv.getArgument(0));
        when(ajusteInventarioRepository.save(any(AjusteInventario.class))).thenAnswer(inv -> {
            AjusteInventario a = inv.getArgument(0);
            a.setId(a.getCantidadAjuste() > 0 ? 601L : 602L);
            a.setFecha(OffsetDateTime.now());
            return a;
        });

        // 1. Correccion positiva: 10 -> 14 (+4) por ENCARGADO_INVENTARIO (ignora usuarioId falsificado)
        mockMvc.perform(withCsrf(post("/api/inventario/correcciones"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(adminCookie, encargadoCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "varianteId": 100,
                                  "stockFisicoContado": 14,
                                  "motivo": "Conteo físico semanal: caja adicional encontrada en bodega",
                                  "usuarioId": 999
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.movimientoId").value(601))
                .andExpect(jsonPath("$.tipoAjuste").value("AJUSTE_CORRECCION"))
                .andExpect(jsonPath("$.cantidadAjuste").value(4))
                .andExpect(jsonPath("$.stockAnterior").value(10))
                .andExpect(jsonPath("$.stockNuevo").value(14))
                .andExpect(jsonPath("$.stockReservado").value(3))
                .andExpect(jsonPath("$.stockDisponible").value(11))
                .andExpect(jsonPath("$.motivo").value("Conteo físico semanal: caja adicional encontrada en bodega"))
                .andExpect(jsonPath("$.usuarioId").value(2))
                .andExpect(jsonPath("$.usuarioUsername").value("inv1"));

        // 2. Correccion negativa: 14 -> 6 (-8) por ADMINISTRADOR (respeta stockReservado = 3)
        mockMvc.perform(withCsrf(post("/api/inventario/correcciones"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .cookie(adminCookie, encargadoCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "varianteId": 100,
                                  "stockFisicoContado": 6,
                                  "motivo": "Ajuste por auditoría física mensual"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.movimientoId").value(602))
                .andExpect(jsonPath("$.tipoAjuste").value("AJUSTE_CORRECCION"))
                .andExpect(jsonPath("$.cantidadAjuste").value(-8))
                .andExpect(jsonPath("$.stockAnterior").value(14))
                .andExpect(jsonPath("$.stockNuevo").value(6))
                .andExpect(jsonPath("$.stockReservado").value(3))
                .andExpect(jsonPath("$.stockDisponible").value(3))
                .andExpect(jsonPath("$.usuarioId").value(1))
                .andExpect(jsonPath("$.usuarioUsername").value("admin"));

        ArgumentCaptor<AjusteInventario> captor = ArgumentCaptor.forClass(AjusteInventario.class);
        verify(ajusteInventarioRepository, times(2)).save(captor.capture());
        List<AjusteInventario> saved = captor.getAllValues();
        assertThat(saved.get(0).getTipoAjuste()).isEqualTo(TipoAjusteInventario.AJUSTE_CORRECCION);
        assertThat(saved.get(0).getCantidadAjuste()).isEqualTo(4);
        assertThat(saved.get(0).getUsuario().getId()).isEqualTo(2L);
        assertThat(saved.get(1).getTipoAjuste()).isEqualTo(TipoAjusteInventario.AJUSTE_CORRECCION);
        assertThat(saved.get(1).getCantidadAjuste()).isEqualTo(-8);
        assertThat(saved.get(1).getUsuario().getId()).isEqualTo(1L);
    }

    @Test
    void bajaPorDanoValidaDescuentaSoloStockDisponibleYRegistraCantidadNegativa() throws Exception {
        // varianteZapato inicia con fisico=10, reservado=3 -> disponible=7
        when(varianteRepository.findByIdForUpdate(100L)).thenReturn(Optional.of(varianteZapato));
        when(varianteRepository.save(any(VarianteProducto.class))).thenAnswer(inv -> inv.getArgument(0));
        when(ajusteInventarioRepository.save(any(AjusteInventario.class))).thenAnswer(inv -> {
            AjusteInventario a = inv.getArgument(0);
            a.setId(701L);
            a.setFecha(OffsetDateTime.now());
            return a;
        });

        // 1. Encargado da de baja 4 unidades danadas (10 -> 6, disponible 7 -> 3, reservado intacto en 3)
        mockMvc.perform(withCsrf(post("/api/inventario/bajas-danos"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(encargadoCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "varianteId": 100,
                                  "cantidad": 4,
                                  "motivo": "Suela despegada por humedad en vitrina"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.movimientoId").value(701))
                .andExpect(jsonPath("$.tipoAjuste").value("BAJA_DANO"))
                .andExpect(jsonPath("$.cantidadAjuste").value(-4))
                .andExpect(jsonPath("$.stockAnterior").value(10))
                .andExpect(jsonPath("$.stockNuevo").value(6))
                .andExpect(jsonPath("$.stockReservado").value(3))
                .andExpect(jsonPath("$.stockDisponible").value(3))
                .andExpect(jsonPath("$.motivo").value("Suela despegada por humedad en vitrina"))
                .andExpect(jsonPath("$.usuarioId").value(2))
                .andExpect(jsonPath("$.usuarioUsername").value("inv1"));

        // 2. Gerente da de baja exactamente las 3 unidades disponibles restantes (6 -> 3, disponible 0, reservado 3 intacto)
        mockMvc.perform(withCsrf(post("/api/inventario/bajas-danos"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .cookie(adminCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "varianteId": 100,
                                  "cantidad": 3,
                                  "motivo": "Defecto de costura detectado en revisión"
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.tipoAjuste").value("BAJA_DANO"))
                .andExpect(jsonPath("$.cantidadAjuste").value(-3))
                .andExpect(jsonPath("$.stockAnterior").value(6))
                .andExpect(jsonPath("$.stockNuevo").value(3))
                .andExpect(jsonPath("$.stockReservado").value(3))
                .andExpect(jsonPath("$.stockDisponible").value(0))
                .andExpect(jsonPath("$.usuarioId").value(1));

        assertThat(varianteZapato.getStockFisico()).isEqualTo(3);
        assertThat(varianteZapato.getStockReservado()).isEqualTo(3);
        assertThat(varianteZapato.getStockDisponible()).isEqualTo(0);
    }

    @Test
    void correccionesYBajasRechazanCantidadesInvalidasSinCambioMotivoFaltanteYProtegenStockReservado() throws Exception {
        // varianteZapato: fisico=10, reservado=3, disponible=7
        when(varianteRepository.findByIdForUpdate(100L)).thenReturn(Optional.of(varianteZapato));
        when(varianteRepository.findByIdForUpdate(999L)).thenReturn(Optional.empty());

        // Correccion con stock negativo -> 400
        mockMvc.perform(withCsrf(post("/api/inventario/correcciones"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(encargadoCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":100,\"stockFisicoContado\":-1,\"motivo\":\"Conteo inválido\"}"))
                .andExpect(status().isBadRequest());

        // Correccion sin cambio (10 == 10) -> 400
        mockMvc.perform(withCsrf(post("/api/inventario/correcciones"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(encargadoCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":100,\"stockFisicoContado\":10,\"motivo\":\"Conteo idéntico\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("no existe diferencia")));

        // Correccion inferior al stock reservado (2 < 3) -> 400
        mockMvc.perform(withCsrf(post("/api/inventario/correcciones"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(encargadoCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":100,\"stockFisicoContado\":2,\"motivo\":\"Faltante en bodega\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("stock reservado")));

        // Correccion sin motivo -> 400
        mockMvc.perform(withCsrf(post("/api/inventario/correcciones"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(encargadoCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":100,\"stockFisicoContado\":12,\"motivo\":\"   \"}"))
                .andExpect(status().isBadRequest());

        // Baja por dano con cantidad <= 0 -> 400
        mockMvc.perform(withCsrf(post("/api/inventario/bajas-danos"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(encargadoCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":100,\"cantidad\":0,\"motivo\":\"Daño prueba\"}"))
                .andExpect(status().isBadRequest());

        // Baja por dano superior al stock disponible (8 > 7, protegeria las 3 reservadas) -> 400
        mockMvc.perform(withCsrf(post("/api/inventario/bajas-danos"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(encargadoCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":100,\"cantidad\":8,\"motivo\":\"Caja mojada\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(org.hamcrest.Matchers.containsString("stock disponible")));

        // Baja por dano sin motivo -> 400
        mockMvc.perform(withCsrf(post("/api/inventario/bajas-danos"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(encargadoCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":100,\"cantidad\":2,\"motivo\":\"\"}"))
                .andExpect(status().isBadRequest());

        // Variante inexistente -> 404
        mockMvc.perform(withCsrf(post("/api/inventario/bajas-danos"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(encargadoCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":999,\"cantidad\":1,\"motivo\":\"Defecto físico\"}"))
                .andExpect(status().isNotFound());

        // Variante inactiva -> 400
        varianteZapato.setActivo(false);
        mockMvc.perform(withCsrf(post("/api/inventario/correcciones"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(encargadoCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":100,\"stockFisicoContado\":12,\"motivo\":\"Conteo en inactiva\"}"))
                .andExpect(status().isBadRequest());

        verify(ajusteInventarioRepository, never()).save(any());
    }

    @Test
    void permisos401Y403CsrfOriginYHistorialMovimientosParaCorreccionesYBajas() throws Exception {
        Cookie[] sharedJar = {adminCookie, encargadoCookie, cajeroCookie};

        // Sin autenticacion -> 401
        mockMvc.perform(withCsrf(post("/api/inventario/correcciones"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":100,\"stockFisicoContado\":12,\"motivo\":\"Conteo\"}"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(withCsrf(post("/api/inventario/bajas-danos"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":100,\"cantidad\":1,\"motivo\":\"Daño\"}"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/inventario/movimientos"))
                .andExpect(status().isUnauthorized());

        // CAJERO recibe 403 en correcciones, bajas e historial (incluso con cookie admin en el jar)
        mockMvc.perform(withCsrf(post("/api/inventario/correcciones"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO)
                        .cookie(sharedJar)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":100,\"stockFisicoContado\":12,\"motivo\":\"Intento cajero\"}"))
                .andExpect(status().isForbidden());
        mockMvc.perform(withCsrf(post("/api/inventario/bajas-danos"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO)
                        .cookie(sharedJar)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":100,\"cantidad\":1,\"motivo\":\"Intento cajero\"}"))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/inventario/movimientos")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO)
                        .cookie(sharedJar))
                .andExpect(status().isForbidden());

        // Sin CSRF -> 403
        mockMvc.perform(post("/api/inventario/correcciones")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .header(HttpHeaders.HOST, "127.0.0.1:3000")
                        .header(HttpHeaders.ORIGIN, "http://127.0.0.1:3000")
                        .cookie(encargadoCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":100,\"stockFisicoContado\":12,\"motivo\":\"Sin CSRF\"}"))
                .andExpect(status().isForbidden());

        // Origin cruzado -> 403
        mockMvc.perform(post("/api/inventario/bajas-danos")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .header(HttpHeaders.HOST, "127.0.0.1:3000")
                        .header(HttpHeaders.ORIGIN, "https://atacante.example")
                        .cookie(encargadoCookie, new Cookie("XSRF-TOKEN", CSRF_TOKEN))
                        .header("X-XSRF-TOKEN", CSRF_TOKEN)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"varianteId\":100,\"cantidad\":1,\"motivo\":\"Origin cruzado\"}"))
                .andExpect(status().isForbidden());

        // ADMINISTRADOR y ENCARGADO_INVENTARIO consultan historial filtrado por tipoAjuste -> 200 OK
        AjusteInventario bajaHistorica = new AjusteInventario(
                varianteZapato,
                encargado,
                TipoAjusteInventario.BAJA_DANO,
                -2,
                12,
                10,
                "Empaque roto en exhibición"
        );
        bajaHistorica.setId(801L);
        bajaHistorica.setFecha(OffsetDateTime.now());
        when(ajusteInventarioRepository.findByTipoAjusteOrderByFechaDescIdDesc(TipoAjusteInventario.BAJA_DANO))
                .thenReturn(List.of(bajaHistorica));

        for (String tabId : List.of(TAB_ADMIN, TAB_INV)) {
            mockMvc.perform(get("/api/inventario/movimientos")
                            .param("tipoAjuste", "BAJA_DANO")
                            .header(AuthCookieService.TAB_ID_HEADER, tabId)
                            .cookie(sharedJar))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.length()").value(1))
                    .andExpect(jsonPath("$[0].movimientoId").value(801))
                    .andExpect(jsonPath("$[0].tipoAjuste").value("BAJA_DANO"))
                    .andExpect(jsonPath("$[0].cantidadAjuste").value(-2))
                    .andExpect(jsonPath("$[0].stockAnterior").value(12))
                    .andExpect(jsonPath("$[0].stockNuevo").value(10))
                    .andExpect(jsonPath("$[0].sku").value("ZAP-38-NEG"))
                    .andExpect(jsonPath("$[0].motivo").value("Empaque roto en exhibición"))
                    .andExpect(jsonPath("$[0].usuarioUsername").value("inv1"));
        }

        verify(ajusteInventarioRepository, never()).save(any());
    }
}

