-- =============================================================================
-- ComercialPOS — Migración Flyway V4
-- Ampliación de medios de pago presenciales: EFECTIVO, TRANSFERENCIA y TARJETA
-- Compatible con datos históricos (ventas y sesiones de caja previas intactas)
-- =============================================================================

-- 1. Ampliar CHECK de medio_pago en ventas y garantizar coherencia por medio de pago
ALTER TABLE ventas
    DROP CONSTRAINT ventas_medio_pago_check,
    ADD CONSTRAINT chk_ventas_medio_pago
        CHECK (medio_pago IN ('EFECTIVO', 'TRANSFERENCIA', 'TARJETA')),
    ADD CONSTRAINT chk_ventas_pago_coherente
        CHECK (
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

-- 2. Ampliar CHECK de medio_pago en movimientos_caja
--    (chk_movimiento_trazabilidad mantiene EGRESO_MANUAL exclusivamente en EFECTIVO)
ALTER TABLE movimientos_caja
    DROP CONSTRAINT movimientos_caja_medio_pago_check,
    ADD CONSTRAINT chk_movimientos_caja_medio_pago
        CHECK (medio_pago IN ('EFECTIVO', 'TRANSFERENCIA', 'TARJETA'));

-- 3. Ampliar CHECK de medio_pago en abonos_plan_separe por coherencia de dominio
ALTER TABLE abonos_plan_separe
    DROP CONSTRAINT abonos_plan_separe_medio_pago_check,
    ADD CONSTRAINT chk_abonos_plan_separe_medio_pago
        CHECK (medio_pago IN ('EFECTIVO', 'TRANSFERENCIA', 'TARJETA'));

-- 4. Registrar total consolidado de cobros con tarjeta al cierre de sesión de caja
--    (nullable para preservar sesiones históricas cerradas antes de V4 sin alterarlas)
ALTER TABLE sesiones_caja
    ADD COLUMN total_tarjetas NUMERIC(12,2)
        CHECK (total_tarjetas IS NULL OR total_tarjetas >= 0);

