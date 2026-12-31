-- =============================================================================
-- ComercialPOS — Migración Flyway V8
-- Generación automática de SKU por categoría (prefijo permanente y consecutivo)
-- Compatible con V1-V7: aditiva, no elimina ni modifica registros ni SKU históricos.
-- =============================================================================

-- 1. Añadir prefijo permanente y contador consecutivo por categoría
ALTER TABLE categorias
    ADD COLUMN prefijo_sku VARCHAR(10),
    ADD COLUMN ultimo_consecutivo_sku BIGINT NOT NULL DEFAULT 0;

-- 2. Backfill determinista de prefijo_sku para categorías existentes sin duplicados
DO $$
DECLARE
    v_cat       RECORD;
    v_norm      TEXT;
    v_tokens    TEXT[];
    v_sig       TEXT[];
    v_tok       TEXT;
    v_joined    TEXT;
    v_base      TEXT;
    v_candidate TEXT;
    v_suffix    INTEGER;
    v_max_base  INTEGER;
BEGIN
    FOR v_cat IN
        SELECT id, nombre
        FROM categorias
        WHERE prefijo_sku IS NULL
        ORDER BY id ASC
    LOOP
        v_norm := translate(
            upper(trim(v_cat.nombre)),
            'ÁÉÍÓÚÜÑÀÈÌÒÙÂÊÎÔÛÄËÏÖÜ',
            'AEIOUUNAEIOUAEIOUAEIOU'
        );
        v_norm := trim(regexp_replace(v_norm, '[^A-Z0-9]+', ' ', 'g'));

        v_tokens := CASE
            WHEN v_norm = '' THEN ARRAY[]::TEXT[]
            ELSE regexp_split_to_array(v_norm, '\s+')
        END;

        v_sig := ARRAY[]::TEXT[];
        FOREACH v_tok IN ARRAY v_tokens LOOP
            IF v_tok <> '' AND v_tok <> ALL (ARRAY['DE', 'DEL', 'LA', 'EL', 'LOS', 'LAS', 'Y', 'E', 'O', 'U', 'EN', 'CON', 'PARA', 'POR', 'SIN']) THEN
                v_sig := array_append(v_sig, v_tok);
            END IF;
        END LOOP;

        IF coalesce(array_length(v_sig, 1), 0) = 0 THEN
            v_sig := v_tokens;
        END IF;

        v_joined := array_to_string(v_sig, '');
        IF length(v_joined) < 2 THEN
            v_base := 'CAT';
        ELSE
            v_base := left(v_joined, 3);
        END IF;

        v_candidate := v_base;
        v_suffix := 2;
        WHILE EXISTS (SELECT 1 FROM categorias WHERE prefijo_sku = v_candidate) LOOP
            v_max_base := 10 - length(v_suffix::TEXT);
            v_candidate := left(v_base, v_max_base) || v_suffix::TEXT;
            v_suffix := v_suffix + 1;
        END LOOP;

        UPDATE categorias
        SET prefijo_sku = v_candidate
        WHERE id = v_cat.id;
    END LOOP;
END $$;

-- 3. Restricciones definitivas de integridad en categorias
ALTER TABLE categorias
    ALTER COLUMN prefijo_sku SET NOT NULL;

ALTER TABLE categorias
    ADD CONSTRAINT uq_categorias_prefijo_sku UNIQUE (prefijo_sku),
    ADD CONSTRAINT chk_categorias_prefijo_sku_formato CHECK (prefijo_sku ~ '^[A-Z0-9]{2,10}$'),
    ADD CONSTRAINT chk_categorias_ultimo_consecutivo_sku CHECK (ultimo_consecutivo_sku >= 0);

-- 4. Auditoría previa de unicidad insensible a mayúsculas en variantes_producto
--    (nunca elimina datos existentes; aborta la migración si detecta duplicados)
DO $$
DECLARE
    v_duplicados INTEGER;
BEGIN
    SELECT COUNT(*)
    INTO v_duplicados
    FROM (
        SELECT UPPER(sku)
        FROM variantes_producto
        GROUP BY UPPER(sku)
        HAVING COUNT(*) > 1
    ) dup;

    IF v_duplicados > 0 THEN
        RAISE EXCEPTION 'No se puede crear índice único insensible a mayúsculas en variantes_producto.sku: existen % SKU duplicados por capitalización', v_duplicados;
    END IF;
END $$;

-- 5. Refuerzo de unicidad insensible a mayúsculas en variantes_producto
--    (conserva la restricción UNIQUE original variantes_producto_sku_key y todos los SKU históricos)
CREATE UNIQUE INDEX uq_variantes_producto_sku_upper
    ON variantes_producto (UPPER(sku));

