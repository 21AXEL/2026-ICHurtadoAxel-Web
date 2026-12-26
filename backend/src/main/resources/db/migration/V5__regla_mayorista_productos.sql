-- =============================================================================
-- ComercialPOS — Migración Flyway V5
-- Regla mayorista automática configurable por producto y coherencia de precios
-- Compatible con datos históricos: productos existentes permanecen con NULL (solo minorista)
-- =============================================================================

-- 1. Cantidad mínima mayorista opcional por producto (agrupando todas sus variantes en el carrito)
ALTER TABLE productos
    ADD COLUMN cantidad_minima_mayorista INTEGER
        CHECK (cantidad_minima_mayorista IS NULL OR cantidad_minima_mayorista >= 2);

-- 2. Garantizar que el precio mayorista nunca supere al precio minorista
--    (auditado previamente: todas las variantes existentes ya cumplen precio_mayorista <= precio_minorista)
ALTER TABLE variantes_producto
    ADD CONSTRAINT chk_variantes_precio_mayorista_coherente
        CHECK (precio_mayorista <= precio_minorista);

