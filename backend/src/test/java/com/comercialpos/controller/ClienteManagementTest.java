package com.comercialpos.controller;

import com.comercialpos.domain.entity.Cliente;
import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.exception.GlobalExceptionHandler;
import com.comercialpos.repository.ClienteRepository;
import com.comercialpos.repository.UsuarioRepository;
import com.comercialpos.security.AuthCookieService;
import com.comercialpos.security.CsrfCookieFilter;
import com.comercialpos.security.JwtAuthenticationFilter;
import com.comercialpos.security.JwtProperties;
import com.comercialpos.security.JwtService;
import com.comercialpos.security.OriginValidationFilter;
import com.comercialpos.security.SecurityConfig;
import com.comercialpos.service.ClienteService;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(controllers = {ClienteController.class})
@Import({
        SecurityConfig.class,
        AuthCookieService.class,
        CsrfCookieFilter.class,
        OriginValidationFilter.class,
        JwtService.class,
        JwtAuthenticationFilter.class,
        ClienteService.class,
        GlobalExceptionHandler.class,
        ClienteManagementTest.JwtPropsConfig.class
})
@TestPropertySource(properties = {
        "app.security.jwt.secret=Test_JWT_Secret_Key_32_Bytes_Minimum_Length_12345!",
        "app.security.jwt.expiration-seconds=3600",
        "app.security.jwt.cookie-name=COMERCIALPOS_AUTH",
        "app.security.jwt.cookie-secure=false",
        "app.security.jwt.cookie-same-site=Lax"
})
class ClienteManagementTest {

    private static final String CSRF_TOKEN = "test-csrf-cliente-123456";
    private static final String TAB_ADMIN = "11111111111111111111111111111111";
    private static final String TAB_INV = "22222222222222222222222222222222";
    private static final String TAB_CAJERO = "33333333333333333333333333333333";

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
    private ClienteRepository clienteRepository;

    private Cookie adminCookie;
    private Cookie encargadoCookie;
    private Cookie cajeroCookie;

    @BeforeEach
    void setUp() {
        Usuario admin = new Usuario("admin", passwordEncoder.encode("ClaveAdmin123!"), "Gerente General", RolUsuario.ADMINISTRADOR, true);
        admin.setId(1L);
        Usuario encargado = new Usuario("inv1", passwordEncoder.encode("ClaveInv123!"), "Encargado Inventario", RolUsuario.ENCARGADO_INVENTARIO, true);
        encargado.setId(2L);
        Usuario cajero = new Usuario("esme", passwordEncoder.encode("ClaveEsme123!"), "Esmeralda Cajera", RolUsuario.CAJERO, true);
        cajero.setId(3L);

        adminCookie = new Cookie("COMERCIALPOS_AUTH_" + TAB_ADMIN, jwtService.generateToken(admin));
        encargadoCookie = new Cookie("COMERCIALPOS_AUTH_" + TAB_INV, jwtService.generateToken(encargado));
        cajeroCookie = new Cookie("COMERCIALPOS_AUTH_" + TAB_CAJERO, jwtService.generateToken(cajero));

        when(usuarioRepository.findByUsername("admin")).thenReturn(Optional.of(admin));
        when(usuarioRepository.findByUsername("inv1")).thenReturn(Optional.of(encargado));
        when(usuarioRepository.findByUsername("esme")).thenReturn(Optional.of(cajero));

        when(usuarioRepository.findById(1L)).thenReturn(Optional.of(admin));
        when(usuarioRepository.findById(2L)).thenReturn(Optional.of(encargado));
        when(usuarioRepository.findById(3L)).thenReturn(Optional.of(cajero));
    }

    private MockHttpServletRequestBuilder withCsrf(MockHttpServletRequestBuilder builder) {
        return builder
                .cookie(new Cookie("XSRF-TOKEN", CSRF_TOKEN))
                .header("X-XSRF-TOKEN", CSRF_TOKEN)
                .header(HttpHeaders.HOST, "127.0.0.1:3000")
                .header(HttpHeaders.ORIGIN, "http://127.0.0.1:3000");
    }

    @Test
    void cajeroYAdministradorRegistranYConsultanClientesConBusqueda() throws Exception {
        AtomicLong idSeq = new AtomicLong(10L);
        Map<Long, Cliente> store = new ConcurrentHashMap<>();

        Cliente consumidorFinal = new Cliente(
                Cliente.CONSUMIDOR_FINAL_IDENTIFICACION,
                Cliente.CONSUMIDOR_FINAL_NOMBRE,
                null,
                true
        );
        consumidorFinal.setId(1L);
        store.put(1L, consumidorFinal);

        when(clienteRepository.findByIdentificacionIgnoreCase(anyString())).thenAnswer(inv -> {
            String idf = inv.getArgument(0);
            return store.values().stream()
                    .filter(c -> c.getIdentificacion().equalsIgnoreCase(idf))
                    .findFirst();
        });
        when(clienteRepository.saveAndFlush(any(Cliente.class))).thenAnswer(inv -> {
            Cliente c = inv.getArgument(0);
            if (c.getId() == null) {
                c.setId(idSeq.incrementAndGet());
            }
            store.put(c.getId(), c);
            return c;
        });
        when(clienteRepository.findById(any())).thenAnswer(inv -> Optional.ofNullable(store.get(inv.getArgument(0))));
        when(clienteRepository.findByEsConsumidorFinalFalseOrderByNombreCompletoAscIdAsc())
                .thenAnswer(inv -> store.values().stream()
                        .filter(c -> !c.isEsConsumidorFinal())
                        .sorted((a, b) -> a.getNombreCompleto().compareToIgnoreCase(b.getNombreCompleto()))
                        .toList());
        when(clienteRepository.findAllByOrderByEsConsumidorFinalAscNombreCompletoAscIdAsc())
                .thenAnswer(inv -> store.values().stream()
                        .sorted((a, b) -> Boolean.compare(a.isEsConsumidorFinal(), b.isEsConsumidorFinal()))
                        .toList());
        when(clienteRepository.buscarPorPatron(anyString(), anyBoolean())).thenAnswer(inv -> {
            String patron = ((String) inv.getArgument(0)).replace("%", "");
            boolean incluirCF = inv.getArgument(1);
            return store.values().stream()
                    .filter(c -> incluirCF || !c.isEsConsumidorFinal())
                    .filter(c -> c.getNombreCompleto().toLowerCase().contains(patron)
                            || c.getIdentificacion().toLowerCase().contains(patron)
                            || (c.getTelefono() != null && c.getTelefono().toLowerCase().contains(patron)))
                    .toList();
        });

        // 1. CAJERO registra cliente con cedula, nombre normalizado y telefono
        mockMvc.perform(withCsrf(post("/api/clientes"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO)
                        .cookie(cajeroCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "identificacion": " 0801234567 ",
                                  "nombreCompleto": "  María   Elena   Quintero ",
                                  "telefono": " 0991234567 "
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(11))
                .andExpect(jsonPath("$.identificacion").value("0801234567"))
                .andExpect(jsonPath("$.nombreCompleto").value("María Elena Quintero"))
                .andExpect(jsonPath("$.telefono").value("0991234567"))
                .andExpect(jsonPath("$.esConsumidorFinal").value(false));

        // 2. ADMINISTRADOR registra cliente con pasaporte en minusculas y sin telefono
        mockMvc.perform(withCsrf(post("/api/clientes"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .cookie(adminCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "identificacion": "ab-90812",
                                  "nombreCompleto": "Carlos Mendoza",
                                  "telefono": "   "
                                }
                                """))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.id").value(12))
                .andExpect(jsonPath("$.identificacion").value("AB-90812"))
                .andExpect(jsonPath("$.nombreCompleto").value("Carlos Mendoza"))
                .andExpect(jsonPath("$.telefono").isEmpty())
                .andExpect(jsonPath("$.esConsumidorFinal").value(false));

        // 3. Listado por defecto excluye Consumidor Final -> 2 clientes registrados
        mockMvc.perform(get("/api/clientes")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO)
                        .cookie(cajeroCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2));

        // 4. Listado con incluirConsumidorFinal=true incluye los 3 registros
        mockMvc.perform(get("/api/clientes")
                        .param("incluirConsumidorFinal", "true")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .cookie(adminCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(3));

        // 5. Busqueda por nombre, identificacion y telefono
        mockMvc.perform(get("/api/clientes")
                        .param("q", "quintero")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO)
                        .cookie(cajeroCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].identificacion").value("0801234567"));

        mockMvc.perform(get("/api/clientes")
                        .param("q", "0991234")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_ADMIN)
                        .cookie(adminCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(1))
                .andExpect(jsonPath("$[0].nombreCompleto").value("María Elena Quintero"));

        verify(clienteRepository).buscarPorPatron(eq("%quintero%"), eq(false));

        // 6. Consulta por ID existente y no existente
        mockMvc.perform(get("/api/clientes/11")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO)
                        .cookie(cajeroCookie))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.identificacion").value("0801234567"));

        mockMvc.perform(get("/api/clientes/999")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO)
                        .cookie(cajeroCookie))
                .andExpect(status().isNotFound());
    }

    @Test
    void rechazaDuplicadosIdentificacionReservadaYCamposInvalidos() throws Exception {
        Cliente existente = new Cliente("0801234567", "María Quintero", "0991234567", false);
        existente.setId(11L);

        when(clienteRepository.findByIdentificacionIgnoreCase("0801234567")).thenReturn(Optional.of(existente));
        when(clienteRepository.findByIdentificacionIgnoreCase("0809998887")).thenReturn(Optional.empty());
        when(clienteRepository.saveAndFlush(any(Cliente.class)))
                .thenThrow(new DataIntegrityViolationException("duplicate key value violates unique constraint clientes_identificacion_key"));

        // 1. Duplicado detectado antes de persistir -> 409 Conflict
        mockMvc.perform(withCsrf(post("/api/clientes"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO)
                        .cookie(cajeroCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "identificacion": "0801234567",
                                  "nombreCompleto": "Otro Nombre"
                                }
                                """))
                .andExpect(status().isConflict());

        // 2. Colision concurrente en DB -> 409 Conflict
        mockMvc.perform(withCsrf(post("/api/clientes"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO)
                        .cookie(cajeroCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "identificacion": "0809998887",
                                  "nombreCompleto": "Cliente Concurrente"
                                }
                                """))
                .andExpect(status().isConflict());

        // 3. Identificacion reservada para Consumidor Final -> 409 Conflict
        mockMvc.perform(withCsrf(post("/api/clientes"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO)
                        .cookie(cajeroCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "identificacion": "9999999999999",
                                  "nombreCompleto": "Intento Consumidor Final"
                                }
                                """))
                .andExpect(status().isConflict());

        // 4. Validaciones 400: identificacion invalida, nombre vacio, telefono invalido, limite invalido
        mockMvc.perform(withCsrf(post("/api/clientes"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO)
                        .cookie(cajeroCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "identificacion": "12 345",
                                  "nombreCompleto": "Nombre Válido"
                                }
                                """))
                .andExpect(status().isBadRequest());

        mockMvc.perform(withCsrf(post("/api/clientes"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO)
                        .cookie(cajeroCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "identificacion": "0805554443",
                                  "nombreCompleto": "   "
                                }
                                """))
                .andExpect(status().isBadRequest());

        mockMvc.perform(withCsrf(post("/api/clientes"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO)
                        .cookie(cajeroCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "identificacion": "0805554443",
                                  "nombreCompleto": "Pedro Ortiz",
                                  "telefono": "abc"
                                }
                                """))
                .andExpect(status().isBadRequest());

        mockMvc.perform(get("/api/clientes")
                        .param("limite", "500")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO)
                        .cookie(cajeroCookie))
                .andExpect(status().isBadRequest());
    }

    @Test
    void controlDeAccesoRbacBloqueaEncargadoInventarioYNoAutenticados() throws Exception {
        Cookie[] sharedJar = new Cookie[]{adminCookie, encargadoCookie, cajeroCookie, new Cookie("XSRF-TOKEN", CSRF_TOKEN)};

        // 1. Sin autenticacion -> 401
        mockMvc.perform(get("/api/clientes"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(get("/api/clientes/11"))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(withCsrf(post("/api/clientes"))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"identificacion\":\"0801112223\",\"nombreCompleto\":\"Ana Ruiz\"}"))
                .andExpect(status().isUnauthorized());

        // 2. ENCARGADO_INVENTARIO bloqueado en todos los endpoints de clientes -> 403
        mockMvc.perform(get("/api/clientes")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(sharedJar))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/clientes/11")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(sharedJar))
                .andExpect(status().isForbidden());
        mockMvc.perform(withCsrf(post("/api/clientes"))
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_INV)
                        .cookie(sharedJar)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"identificacion\":\"0801112223\",\"nombreCompleto\":\"Ana Ruiz\"}"))
                .andExpect(status().isForbidden());

        // 3. Sin CSRF -> 403
        mockMvc.perform(post("/api/clientes")
                        .header(AuthCookieService.TAB_ID_HEADER, TAB_CAJERO)
                        .header(HttpHeaders.HOST, "127.0.0.1:3000")
                        .header(HttpHeaders.ORIGIN, "http://127.0.0.1:3000")
                        .cookie(cajeroCookie)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"identificacion\":\"0801112223\",\"nombreCompleto\":\"Ana Ruiz\"}"))
                .andExpect(status().isForbidden());

        assertThat(clienteRepository).isNotNull();
    }
}

