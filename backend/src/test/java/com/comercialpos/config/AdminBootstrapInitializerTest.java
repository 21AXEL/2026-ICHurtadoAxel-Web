package com.comercialpos.config;

import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.repository.UsuarioRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.boot.DefaultApplicationArguments;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AdminBootstrapInitializerTest {

    @Mock
    private UsuarioRepository usuarioRepository;

    private final PasswordEncoder passwordEncoder = new BCryptPasswordEncoder();

    @Test
    void creaPrimerAdministradorSiNoExisteNinguno() {
        when(usuarioRepository.existsByRol(RolUsuario.ADMINISTRADOR)).thenReturn(false);
        when(usuarioRepository.existsByUsername("admin")).thenReturn(false);

        AdminBootstrapProperties props = new AdminBootstrapProperties("admin", "ClaveInicial123!", "Admin Inicial");
        AdminBootstrapInitializer initializer = new AdminBootstrapInitializer(usuarioRepository, passwordEncoder, props);

        initializer.run(new DefaultApplicationArguments());

        ArgumentCaptor<Usuario> captor = ArgumentCaptor.forClass(Usuario.class);
        verify(usuarioRepository).save(captor.capture());

        Usuario saved = captor.getValue();
        assertThat(saved.getUsername()).isEqualTo("admin");
        assertThat(saved.getRol()).isEqualTo(RolUsuario.ADMINISTRADOR);
        assertThat(saved.isActivo()).isTrue();
        assertThat(saved.getPasswordHash()).isNotEqualTo("ClaveInicial123!");
        assertThat(passwordEncoder.matches("ClaveInicial123!", saved.getPasswordHash())).isTrue();
    }

    @Test
    void omiteCreacionSiYaExisteAdministrador() {
        when(usuarioRepository.existsByRol(RolUsuario.ADMINISTRADOR)).thenReturn(true);

        AdminBootstrapProperties props = new AdminBootstrapProperties("admin", "ClaveInicial123!", "Admin Inicial");
        AdminBootstrapInitializer initializer = new AdminBootstrapInitializer(usuarioRepository, passwordEncoder, props);

        initializer.run(new DefaultApplicationArguments());

        verify(usuarioRepository, never()).save(any());
    }

    @Test
    void omiteCreacionSiFaltanCredencialesDeEntorno() {
        when(usuarioRepository.existsByRol(RolUsuario.ADMINISTRADOR)).thenReturn(false);

        AdminBootstrapProperties props = new AdminBootstrapProperties("", "", "");
        AdminBootstrapInitializer initializer = new AdminBootstrapInitializer(usuarioRepository, passwordEncoder, props);

        initializer.run(new DefaultApplicationArguments());

        verify(usuarioRepository, never()).save(any());
    }
}

