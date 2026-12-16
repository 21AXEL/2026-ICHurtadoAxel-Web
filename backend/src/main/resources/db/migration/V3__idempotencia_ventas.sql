-- ============================================================================
-- ComercialPOS - Migracion Flyway V3 (PostgreSQL)
-- Objetivo: Incorporar idempotencia persistente en la tabla ventas mediante
--           idempotency_key y request_hash (SHA-256) con unicidad por usuario.
-- Compatibilidad: Ambas columnas son anulables para conservar ventas historicas.
-- ============================================================================

ALTER TABLE ventas
    ADD COLUMN idempotency_key VARCHAR(64),
    ADD COLUMN request_hash    VARCHAR(64);

ALTER TABLE ventas
    ADD CONSTRAINT chk_ventas_idempotency_coherente CHECK (
        (idempotency_key IS NULL AND request_hash IS NULL) OR
        (idempotency_key IS NOT NULL AND request_hash IS NOT NULL)
    );

CREATE UNIQUE INDEX uq_ventas_usuario_idempotency_key
    ON ventas (usuario_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

