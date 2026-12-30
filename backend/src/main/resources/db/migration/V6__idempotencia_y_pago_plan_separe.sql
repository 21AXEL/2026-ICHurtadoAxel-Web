-- =============================================================================
-- ComercialPOS — Migración Flyway V6
-- Idempotencia persistente en Plan Separe y sus abonos + coherencia de pagos en abonos
-- Compatible con datos históricos: columnas de idempotencia anulables y cero
-- alteración sobre cajas, ventas, inventario o migraciones V1-V5.
-- =============================================================================

-- 1. Idempotencia persistente al crear planes_separe (evita doble reserva por reintento/doble clic)
ALTER TABLE planes_separe
    ADD COLUMN idempotency_key VARCHAR(64),
    ADD COLUMN request_hash    VARCHAR(64);

ALTER TABLE planes_separe
    ADD CONSTRAINT chk_planes_separe_idempotency_coherente CHECK (
        (idempotency_key IS NULL AND request_hash IS NULL) OR
        (idempotency_key IS NOT NULL AND request_hash IS NOT NULL)
    );

CREATE UNIQUE INDEX uq_planes_separe_usuario_idempotency_key
    ON planes_separe (usuario_creacion_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

-- 2. Idempotencia persistente y coherencia de medio de pago en abonos_plan_separe
ALTER TABLE abonos_plan_separe
    ADD COLUMN idempotency_key VARCHAR(64),
    ADD COLUMN request_hash    VARCHAR(64);

ALTER TABLE abonos_plan_separe
    ADD CONSTRAINT chk_abonos_idempotency_coherente CHECK (
        (idempotency_key IS NULL AND request_hash IS NULL) OR
        (idempotency_key IS NOT NULL AND request_hash IS NOT NULL)
    ),
    ADD CONSTRAINT chk_abonos_pago_coherente CHECK (
        (
            medio_pago = 'EFECTIVO'
            AND monto_recibido IS NOT NULL
            AND vuelto IS NOT NULL
            AND referencia_pago IS NULL
        )
        OR (
            medio_pago IN ('TRANSFERENCIA', 'TARJETA')
            AND monto_recibido IS NULL
            AND vuelto IS NULL
            AND referencia_pago IS NOT NULL
            AND char_length(btrim(referencia_pago)) BETWEEN 3 AND 80
        )
    );

CREATE UNIQUE INDEX uq_abonos_usuario_idempotency_key
    ON abonos_plan_separe (usuario_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

