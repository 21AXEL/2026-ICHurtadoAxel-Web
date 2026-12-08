package com.comercialpos;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;

/**
 * Punto de entrada principal del backend de ComercialPOS.
 */
@SpringBootApplication
@ConfigurationPropertiesScan
public class ComercialPosApplication {

    public static void main(String[] args) {
        SpringApplication.run(ComercialPosApplication.class, args);
    }
}

