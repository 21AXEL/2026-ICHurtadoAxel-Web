package com.comercialpos.config;

import com.comercialpos.domain.entity.RolUsuario;
import com.comercialpos.domain.entity.Usuario;
import com.comercialpos.repository.UsuarioRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

@Component
public class AdminBootstrapInitializer implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(AdminBootstrapInitializer.class);

    private final UsuarioRepository usuarioRepository;
    private final PasswordEncoder passwordEncoder;
    private final AdminBootstrapProperties properties;

    public AdminBootstrapInitializer(
            UsuarioRepository usuarioRepository,
            PasswordEncoder passwordEncoder,
            AdminBootstrapProperties properties
    ) {
        this.usuarioRepository = usuarioRepository;
        this.passwordEncoder = passwordEncoder;
        this.properties = properties;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        if (usuarioRepository.existsByRol(RolUsuario.ADMINISTRADOR)) {
            log.info("Inicialización de administrador omitida: ya existe al menos un ADMINISTRADOR.");
            return;
        }

        if (properties.username() == null || properties.username().isBlank()
                || properties.password() == null || properties.password().isBlank()) {
            log.warn("No se encontró ADMINISTRADOR ni variables APP_BOOTSTRAP_ADMIN_USERNAME / APP_BOOTSTRAP_ADMIN_PASSWORD.");
            return;
        }

        String username = properties.username().trim();
        if (usuarioRepository.existsByUsername(username)) {
            log.warn("Inicialización de administrador omitida: el usuario '{}' ya existe.", username);
            return;
        }

        String nombreCompleto = (properties.nombreCompleto() == null || properties.nombreCompleto().isBlank())
                ? "Administrador ComercialPOS"
                : properties.nombreCompleto().trim();

        Usuario admin = new Usuario(
                username,
                passwordEncoder.encode(properties.password()),
                nombreCompleto,
                RolUsuario.ADMINISTRADOR,
                true
        );
        usuarioRepository.save(admin);
        log.info("Primer usuario ADMINISTRADOR '{}' inicializado correctamente.", username);
    }
}

