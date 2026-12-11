# Documento 07: Diseño del Cierre Mensual Gerencial

**Proyecto:** ComercialPOS — Sistema Web de Punto de Venta (POS)  
**Institución:** Pontificia Universidad Católica del Ecuador Sede Esmeraldas (PUCE Esmeraldas)  
**Modalidad:** Trabajo de Fin de Titulación (Autoría individual)  
**Estado del documento:** Diseño funcional y técnico previo a implementación *(no se han creado tablas, migraciones V3, endpoints, PDF ni pantallas todavía)*  
**Documentos base:** `docs/01_objetivos.md` al `docs/06_diseno_base_de_datos.md`, `V1__init.sql` y `V2__tres_roles_y_metas_mensuales.sql`  

---

## 1. Propósito, actor exclusivo y reglas operativas

El **Cierre Mensual Gerencial** es un proceso exclusivo del **`ADMINISTRADOR` (Gerente / Dueño)** que consolida automáticamente las operaciones registradas durante un mes calendario por el **`CAJERO`** y el **`ENCARGADO_INVENTARIO`** en PostgreSQL, generando un registro histórico inmutable y un informe interno en formato PDF.

### Reglas obligatorias del proceso
1. **Separación de cierres por actor:** El **`CAJERO`** cierra únicamente su propia sesión de caja por turno (`sesiones_caja`); el **`ADMINISTRADOR` (Gerente/Dueño)** es el único autorizado para validar y confirmar el **cierre mensual**.
2. **Confirmación manual explícita:** El cierre mensual **nunca se ejecuta de forma automática** (sin *cron jobs* ni cierres desatendidos); requiere revisión y confirmación deliberada del Gerente.
3. **Cero carga manual para empleados:** Ni el `CAJERO` ni el `ENCARGADO_INVENTARIO` deben llenar planillas ni reportes manuales adicionales; toda la información proviene directamente de las operaciones diarias ya persistidas en PostgreSQL.
4. **Zona horaria oficial de Ecuador (`America/Guayaquil`):** Todo corte mensual se delimita estrictamente en hora local de Ecuador (`UTC-5`):
   - **Inicio inclusivo:** `YYYY-MM-01 00:00:00` en `America/Guayaquil`.
   - **Fin exclusivo:** primer día del mes siguiente a las `00:00:00` en `America/Guayaquil`.
   - Las comparaciones SQL contra columnas `TIMESTAMPTZ` en PostgreSQL deben convertir explícitamente los límites desde `America/Guayaquil` para evitar desplazamientos de ventas nocturnas al día siguiente en UTC.
5. **Sin doble contabilización ni ganancias netas:**
   - Las ventas presenciales (`ventas.total`) se reportan como **ingresos brutos por ventas**, **nunca como ganancias netas** (el sistema no gestiona costos de compra ni gastos operativos generales).
   - Los **abonos de Plan Separe** (`abonos_plan_separe.monto`) se reportan en un bloque separado para impedir su doble contabilización junto con ventas presenciales.
   - Las **bajas por productos dañados** (`ajustes_inventario` con `tipo_ajuste = 'BAJA_DANO'`) nunca se contabilizan como ventas ni se les asignan pérdidas monetarias estimadas usando precios de venta en el MVP (se reportan por **unidades, productos/variantes, motivos y responsables**).
6. **Fechas del servidor e inmutabilidad de períodos cerrados:** Todos los servicios operativos (`ventas`, `abonos_plan_separe`, `movimientos_caja`, `ajustes_inventario` y `sesiones_caja`) asignarán siempre la fecha y hora desde el reloj del servidor (`NOW()`), nunca desde el cliente, y **rechazarán cualquier registro o modificación retroactiva** asociada a un período `(anio, mes)` ya cerrado en `cierres_mensuales` (`409 Conflict`).
7. **Validez del PDF:** Todo PDF generado debe mostrar en lugar visible la leyenda **"INFORME INTERNO — SIN VALIDEZ TRIBUTARIA SRI"**.

---

## 2. Flujo completo del proceso de cierre mensual

El proceso se divide en cuatro fases desacopladas para garantizar control gerencial, consistencia ACID y recuperación segura ante fallos de generación de PDF:

```mermaid
flowchart TD
    A["Gerente (ADMINISTRADOR) selecciona Mes y Anio"] --> B["CU-19: Previsualizar cierre mensual (solo lectura)"]
    B --> C["CU-20: Validar periodo (America/Guayaquil)"]
    C --> D{"Todas las validaciones bloqueantes aprobadas?"}
    D -- "No (mes en curso, cajas abiertas, duplicado o integridad)" --> E["Muestra lista detallada de bloqueos; boton Confirmar deshabilitado"]
    D -- "Si" --> F["Gerente revisa cifras y presiona Confirmar Cierre"]
    F --> G["CU-21: Transaccion ACID en PostgreSQL"]
    G --> H["Revalida reglas + Inserta snapshot inmutable en cierres_mensuales (UNIQUE anio, mes)"]
    H --> I["Cierre confirmado y persistido (201 Created, commit independiente)"]
    I --> J["Frontend solicita automaticamente CU-22: GET /api/cierres-mensuales/id/pdf"]
    J --> K{"PDF generado correctamente desde snapshot?"}
    K -- "Si" --> L["Descarga informe PDF interno con cifras congeladas"]
    K -- "No (error temporal)" --> M["El cierre sigue guardado sin duplicarse; Gerente reintenta descarga desde historial"]
```

---

## 3. Validaciones previas obligatorias

Antes de habilitar la confirmación del cierre (`CU-20`) y nuevamente dentro de la transacción de confirmación (`CU-21`), el backend debe ejecutar las siguientes validaciones:

| Código | Validación | Criterio técnico exacto | Tipo | Resultado si falla |
| :--- | :--- | :--- | :--- | :--- |
| **V-01** | **Mes finalizado (`America/Guayaquil`)** | La fecha actual en `America/Guayaquil` debe ser `>=` al primer día del mes siguiente al período solicitado (`hoy >= fin_exclusivo_mes`). | Bloqueante | `400 Bad Request`: *"No se puede cerrar un mes en curso o futuro."* |
| **V-02** | **Sin sesiones de caja abiertas del período** | No debe existir ningún registro en `sesiones_caja` con `estado = 'ABIERTA'` cuya `fecha_apertura` caiga dentro del mes a cerrar (ni sesiones abiertas con movimientos registrados en ese mes). | Bloqueante | `409 Conflict`: lista los turnos/cajeros con caja pendiente de cierre. |
| **V-03** | **Prevención de cierre duplicado** | No debe existir ya un registro en `cierres_mensuales` para `(anio, mes)` (respaldado por restricción `UNIQUE (anio, mes)` en PostgreSQL). | Bloqueante | `409 Conflict`: *"El período YYYY-MM ya fue cerrado."* |
| **V-04** | **Integridad financiera del período** | 1. Cada `venta` del mes debe tener su `movimientos_caja` (`origen = 'VENTA'`) con igual `monto` y `medio_pago`.<br>2. Cada `abonos_plan_separe` del mes debe tener su `movimientos_caja` (`origen = 'ABONO_PLAN_SEPARE'`) coincidente.<br>3. Todas las sesiones cerradas del mes deben tener `fecha_cierre`, `total_efectivo_esperado` y `total_contado_efectivo` completos. | Bloqueante | `409 Conflict`: detalla las inconsistencias detectadas antes de congelar el mes. |
| **V-05** | **Autorización y estado activo** | El solicitante debe tener rol `ADMINISTRADOR` y `activo = true` en PostgreSQL (validado en filtro JWT). | Bloqueante | `401 Unauthorized` / `403 Forbidden`. |
| **V-06** | **Meta mensual y diferencias de arqueo** | Verifica si existe meta en `metas_mensuales` para `(anio, mes)` y si hubo diferencias (`diferencia_efectivo <> 0`) en sesiones cerradas del mes. **Se permite cerrar sin meta configurada** (guardando `NULL` en meta y cumplimiento, nunca `0 %`). | Informativa / Advertencia | Se informa al Gerente antes de confirmar; no bloquea el cierre ni oculta diferencias de arqueo. |

### 3.1 Consistencia concurrente y protección contra modificaciones retroactivas
Para garantizar que ninguna venta, abono, movimiento de caja o ajuste concurrente altere los totales mientras se confirma un cierre mensual —y que ningún período cerrado pierda consistencia histórica—, el diseño impone una **estrategia coordinada entre el cierre mensual y los futuros servicios operativos**:

1. **Coordinación transaccional al confirmar el cierre (`CU-21`):**
   - La confirmación se ejecuta en una transacción ACID (`@Transactional(isolation = Isolation.REPEATABLE_READ)` en PostgreSQL) para obtener una lectura consistente (*snapshot isolation*) de todas las tablas del período.
   - Al inicio de la transacción se adquiere un **bloqueo consultivo transaccional exclusivo por período** (`SELECT pg_advisory_xact_lock(anio * 100 + mes)`) para serializar intentos simultáneos de cerrar el mismo mes y esperar a que finalice cualquier escritura en curso sobre ese período.
   - Se bloquean con `SELECT ... FOR UPDATE` las filas de `sesiones_caja` en estado `ABIERTA` asociadas al período (si existe alguna, aborta inmediatamente con `409 Conflict` por `V-02`).
   - La restricción `UNIQUE (anio, mes)` en `cierres_mensuales` actúa como defensa final en PostgreSQL contra cierres duplicados.
2. **Obligaciones para los futuros servicios operativos (ventas, abonos, caja, ajustes):**
   - **Respeto compartido del bloqueo mensual:** Toda operación futura que escriba registros o cierre sesiones de caja asociadas a un período `(anio, mes)` deberá adquirir previamente el **bloqueo consultivo compartido del mismo período** (`SELECT pg_advisory_xact_lock_shared(anio * 100 + mes)`) antes de validar que el período no esté cerrado en `cierres_mensuales`. Así, múltiples operaciones simultáneas no se bloquean entre sí, pero quedan estrictamente coordinadas frente al bloqueo exclusivo del cierre mensual, impidiendo condiciones de carrera entre lecturas/validaciones y escrituras concurrentes.
   - **Fechas asignadas exclusivamente por el servidor:** Ningún servicio operativo aceptará fechas arbitrarias enviadas por el cliente; todas las marcas temporales se generan con `NOW()` / reloj del servidor en `TIMESTAMPTZ`.
   - **Bloqueo de operaciones retroactivas sobre meses cerrados:** Antes de persistir cualquier operación o corrección histórica, el servicio verificará (ya bajo el bloqueo compartido del período) que `(anio, mes)` en `America/Guayaquil` no exista en `cierres_mensuales` (respondiendo `409 Conflict` si el período ya está cerrado).
   - **Sesiones de caja de meses anteriores:** Si una caja quedó abierta desde un mes anterior, no puede cerrarse el mes hasta cerrar esa caja (`V-02`); y al confirmarse el cierre con todas las cajas del período cerradas y el mes ya finalizado (`V-01`), las nuevas ventas/abonos del día actual caen automáticamente en el mes siguiente sin afectar el período congelado.

---

## 4. Estructura y datos del informe PDF mensual

El informe PDF interno generado en `CU-22` se construye exclusivamente a partir del snapshot inmutable guardado en `cierres_mensuales` y contiene seis bloques obligatorios:

1. **Encabezado institucional interno:**
   - Nombre del comercio, título **"INFORME DE CIERRE MENSUAL GERENCIAL"**, número interno (`CM-YYYYMM-NNNN`), período (`Mes / Año`, zona `America/Guayaquil`), fecha y hora de confirmación del cierre, nombre completo del Gerente responsable y leyenda destacada: **"INFORME INTERNO — SIN VALIDEZ TRIBUTARIA SRI"**.
2. **Resumen de ventas presenciales del mes (ingresos brutos, no ganancias netas):**
   - Cantidad total de ventas presenciales y total vendido en USD (`ventas.total`).
   - Desglose por medio de cobro: **`EFECTIVO`** vs. **`TRANSFERENCIA`**.
   - Nota visible: *"Montos correspondientes a ingresos brutos por ventas presenciales; no representan utilidad ni ganancia neta."*
3. **Ventas agrupadas por cajero:**
   - Tabla por usuario (`nombre_completo`, `username`): cantidad de ventas, total vendido en USD, monto en `EFECTIVO` y monto en `TRANSFERENCIA`.
   - Ranking resumido de **productos/variantes más vendidos** en el mes (SKU, producto/variante, unidades vendidas e ingreso bruto).
4. **Abonos de Plan Separe (bloque independiente sin doble contabilización):**
   - Cantidad de abonos recibidos y total recaudado en USD (`abonos_plan_separe.monto`, filtrados por `abonos_plan_separe.fecha`), desglosado en **`EFECTIVO`** vs. **`TRANSFERENCIA`**.
   - Indicadores verificables directamente en `V1`/`V2`: **Planes Separe creados en el mes** (`planes_separe.fecha_creacion`) y **Planes Separe entregados físicamente en el mes** (`planes_separe.fecha_entrega`). *(Nota de trazabilidad `V1`/`V2`: la tabla `planes_separe` no posee columna `fecha_pagado`; por ello, el conteo de apartados "pasados a `PAGADO` en el mes" se retira del MVP para no inventar ni aproximar fechas inexistentes).*
   - Cuadro de **conciliación de recaudo total del período** que separa explícitamente: `Cobros por Ventas Presenciales` + `Cobros por Abonos Plan Separe` (discriminados en `EFECTIVO` y `TRANSFERENCIA`), aclarando que los abonos no se duplican dentro del total de ventas.
5. **Cumplimiento de meta mensual (`metas_mensuales`):**
   - Si existe meta en `metas_mensuales`: muestra meta objetivo en USD, ventas presenciales del mes, brecha en USD y **porcentaje de cumplimiento** (`(total_ventas / meta_mensual_objetivo) * 100`).
   - Si **no existe meta configurada** para el período: se permite el cierre mostrando explícitamente **"Sin meta configurada"** y porcentaje de cumplimiento **NULO / `N/A`** (nunca un `0 %` ficticio).
6. **Movimientos de inventario, bajas por productos dañados y resumen de cajas:**
   - **Entradas de mercancía** (`tipo_ajuste = 'ENTRADA'`): total de registros y unidades ingresadas.
   - **Correcciones justificadas** (`tipo_ajuste = 'AJUSTE_CORRECCION'`): total de registros y variación neta.
   - **Productos dañados** (`tipo_ajuste = 'BAJA_DANO'`): total de unidades dadas de baja y detalle de **productos/variantes (SKU), unidades, motivos y responsables** (**sin asignar pérdidas monetarias estimadas con precios de venta** y **nunca contabilizados como ventas**).
   - **Resumen de caja del período:** cantidad de sesiones cerradas, total de egresos manuales en efectivo (`EGRESO_MANUAL`) y diferencia acumulada de arqueos físicos USD (`diferencia_efectivo`).

---

## 5. Reutilización de tablas existentes y propuesta de tabla `cierres_mensuales`

### 5.1 Tablas existentes en Flyway V1/V2 reutilizables sin cambios
El cierre mensual reutiliza directamente las siguientes tablas ya presentes en PostgreSQL (sin modificar `V1__init.sql` ni `V2__tres_roles_y_metas_mensuales.sql`):

| Tabla existente (V1/V2) | Uso en el cierre mensual |
| :--- | :--- |
| `ventas` y `detalles_venta` | Totales diarios/mensuales, ventas por cajero, medios de cobro en ventas y ranking de productos más vendidos. |
| `abonos_plan_separe` y `planes_separe` | Recaudo separado de abonos (`abonos_plan_separe.fecha`, `EFECTIVO`/`TRANSFERENCIA`), apartados creados (`fecha_creacion`) y entregados (`fecha_entrega`) en el período. No existe `fecha_pagado` en V1/V2, por lo que esa transición temporal queda fuera del MVP. |
| `sesiones_caja` y `movimientos_caja` | Validación de cajas pendientes (`estado = 'ABIERTA'`), integridad de cobros, egresos manuales y suma de diferencias de arqueo. |
| `ajustes_inventario` y `variantes_producto` | Entradas (`ENTRADA`), correcciones (`AJUSTE_CORRECCION`) y bajas por productos dañados (`BAJA_DANO`). |
| `metas_mensuales` *(V2)* | Meta objetivo del período `(anio, mes)` para calcular el porcentaje de cumplimiento. |
| `usuarios` *(V1 + V2)* | Identificación del Gerente que cierra, cajeros en ventas y responsables en ajustes de inventario. |

### 5.2 Diseño propuesto de `cierres_mensuales` (futura migración `V3__cierres_mensuales.sql`)
*(Diseño documental únicamente — NO crear ni ejecutar todavía).*

| Columna | Tipo SQL | Nulabilidad | Restricciones / Default | Descripción |
| :--- | :--- | :--- | :--- | :--- |
| `id` | `BIGINT` | `NOT NULL` | `PK, GENERATED BY DEFAULT AS IDENTITY` | Identificador único del cierre mensual. |
| `numero_informe` | `VARCHAR(30)` | `NOT NULL` | `UNIQUE` | Correlativo interno generado desde `seq_cierre_mensual`. |
| `anio` | `SMALLINT` | `NOT NULL` | `CHECK (anio >= 2024)` | Año del período cerrado. |
| `mes` | `SMALLINT` | `NOT NULL` | `CHECK (mes BETWEEN 1 AND 12)` | Mes del período cerrado (`1`–`12`). |
| `zona_horaria` | `VARCHAR(40)` | `NOT NULL` | `DEFAULT 'America/Guayaquil'` | Zona horaria aplicada al corte del período. |
| `usuario_cierre_id` | `BIGINT` | `NOT NULL` | `FK -> usuarios(id) ON DELETE RESTRICT` | Gerente/Dueño (`ADMINISTRADOR`) que confirmó el cierre. |
| `fecha_cierre` | `TIMESTAMPTZ` | `NOT NULL` | `DEFAULT NOW()` | Fecha y hora exacta de confirmación del cierre. |
| `cantidad_ventas` | `INTEGER` | `NOT NULL` | `CHECK (cantidad_ventas >= 0)` | Número de ventas presenciales del mes. |
| `total_ventas` | `NUMERIC(12,2)` | `NOT NULL` | `CHECK (total_ventas >= 0)` | Ingresos brutos por ventas presenciales (USD). |
| `total_ventas_efectivo` | `NUMERIC(12,2)` | `NOT NULL` | `CHECK (total_ventas_efectivo >= 0)` | Ventas presenciales cobradas en efectivo (USD). |
| `total_ventas_transferencia` | `NUMERIC(12,2)` | `NOT NULL` | `CHECK (total_ventas_transferencia >= 0)` | Ventas presenciales cobradas por transferencia (USD). |
| `cantidad_abonos` | `INTEGER` | `NOT NULL` | `CHECK (cantidad_abonos >= 0)` | Número de abonos de Plan Separe del mes. |
| `total_abonos` | `NUMERIC(12,2)` | `NOT NULL` | `CHECK (total_abonos >= 0)` | Total recaudado por abonos de Plan Separe (USD, separado). |
| `total_abonos_efectivo` | `NUMERIC(12,2)` | `NOT NULL` | `CHECK (total_abonos_efectivo >= 0)` | Abonos cobrados en efectivo (USD). |
| `total_abonos_transferencia` | `NUMERIC(12,2)` | `NOT NULL` | `CHECK (total_abonos_transferencia >= 0)` | Abonos cobrados por transferencia (USD). |
| `total_egresos_efectivo` | `NUMERIC(12,2)` | `NOT NULL` | `CHECK (total_egresos_efectivo >= 0)` | Egresos manuales de efectivo en el mes (USD). |
| `sesiones_caja_cerradas` | `INTEGER` | `NOT NULL` | `CHECK (sesiones_caja_cerradas >= 0)` | Total de turnos de caja cerrados en el período. |
| `diferencia_arqueos_acumulada` | `NUMERIC(12,2)` | `NOT NULL` | — | Suma algebraica de sobrantes/faltantes de arqueo físico USD. |
| `unidades_entradas_inventario` | `INTEGER` | `NOT NULL` | `CHECK (unidades_entradas_inventario >= 0)` | Total de unidades ingresadas (`ENTRADA`). |
| `unidades_correcciones_netas` | `INTEGER` | `NOT NULL` | — | Suma neta de correcciones justificadas (`AJUSTE_CORRECCION`). |
| `unidades_bajas_dano` | `INTEGER` | `NOT NULL` | `CHECK (unidades_bajas_dano >= 0)` | Total de unidades dadas de baja por daño (`BAJA_DANO`, valor absoluto, sin valorización monetaria estimada). |
| `meta_mensual_objetivo` | `NUMERIC(12,2)` | `NULL` | `CHECK (meta_mensual_objetivo IS NULL OR meta_mensual_objetivo > 0)` | Snapshot de la meta mensual vigente al cerrar (`NULL` si no existía meta). |
| `porcentaje_cumplimiento_meta` | `NUMERIC(6,2)` | `NULL` | `CHECK (porcentaje_cumplimiento_meta IS NULL OR porcentaje_cumplimiento_meta >= 0)` | Porcentaje de cumplimiento congelado al cierre (`NULL` si no existía meta; nunca `0 %` ficticio). |
| `resumen_detalle_json` | `JSONB` | `NOT NULL` | — | Snapshot inmutable con desglose por cajero, top productos y detalle de daños (SKU, producto, unidades, motivo y responsable) para regenerar el PDF exactamente igual en el futuro. |
| `observacion` | `TEXT` | `NULL` | — | Observación gerencial opcional del cierre. |
| *(Restricciones compuestas)* | — | — | `UNIQUE (anio, mes)`<br>`CHECK (total_ventas = total_ventas_efectivo + total_ventas_transferencia)`<br>`CHECK (total_abonos = total_abonos_efectivo + total_abonos_transferencia)`<br>`CHECK ((meta_mensual_objetivo IS NULL AND porcentaje_cumplimiento_meta IS NULL) OR (meta_mensual_objetivo IS NOT NULL AND porcentaje_cumplimiento_meta IS NOT NULL))` | Impide cierres duplicados, asegura cuadre por medio de cobro y evita porcentajes ficticios cuando no hay meta. |

---

## 6. Recuperación ante fallos de generación del PDF (sin duplicar operaciones)

Para evitar que un error al renderizar el PDF cause cierres duplicados o pérdida de consistencia, el diseño separa completamente la **confirmación transaccional del cierre** de la **generación del archivo PDF**:

1. **Escritura atómica independiente del PDF:**
   - La confirmación del cierre (futuro `POST /api/cierres-mensuales`) se limita a ejecutar las validaciones `V-01`–`V-05` con bloqueo transaccional por período, calcular el snapshot consolidado e insertar una única fila inmutable en `cierres_mensuales` (protegida por `UNIQUE (anio, mes)`).
   - Una vez confirmado el `commit` en PostgreSQL (`201 Created`), el cierre mensual existe de forma definitiva e independiente de la generación del PDF.
2. **Solicitud automática post-commit y generación idempotente desde el snapshot:**
   - Inmediatamente después de recibir `201 Created` de la confirmación, el frontend **solicita automáticamente la descarga del PDF** (`GET /api/cierres-mensuales/{id}/pdf`), pero dicha petición corre completamente fuera de la transacción de cierre.
   - El endpoint de PDF es de **solo lectura**: toma exclusivamente los totales y el campo `resumen_detalle_json` congelados en `cierres_mensuales` y renderiza el binario `application/pdf` al vuelo, sin recalcular desde tablas operativas mutables (garantizando fidelidad histórica idéntica en cada descarga).
3. **Flujo de recuperación si falla el PDF:**
   - Si falla la descarga automática del PDF tras el `commit` (por corte de red local o error temporal del motor PDF), el cierre mensual **permanece guardado y único**; el frontend muestra: *"El cierre mensual fue guardado correctamente, pero no se pudo descargar el PDF. Puedes reintentar la descarga desde el historial de cierres."*
   - El Gerente simplemente reintenta `GET /api/cierres-mensuales/{id}/pdf` sin volver a invocar `POST /api/cierres-mensuales`, evitando cualquier duplicación.

---

## 7. Casos de uso del cierre mensual

### `CU-19`: Previsualizar cierre mensual
- **Actor:** `ADMINISTRADOR` (Gerente / Dueño).
- **Precondiciones:** Usuario autenticado con JWT válido, rol `ADMINISTRADOR` y `activo = true`.
- **Flujo principal:**
  1. El Gerente selecciona un período `(anio, mes)` en el módulo de *Cierre Mensual*.
  2. El backend calcula en solo lectura los totales del período bajo zona horaria `America/Guayaquil` (ventas brutas, ventas por cajero, top productos, abonos separados, cobros efectivo/transferencia, entradas/correcciones/daños de inventario, cajas cerradas y cumplimiento de meta).
  3. El frontend presenta la vista previa consolidada indicando si el período ya está cerrado o sigue pendiente de cierre.
- **Flujos alternativos:** Si el período ya existe en `cierres_mensuales`, se muestra directamente el snapshot histórico inmutable y se habilita la descarga del PDF (`CU-22`).
- **Errores:** `401` si sesión inválida/inactiva; `403` si rol distinto de `ADMINISTRADOR`; `400` si `mes` o `anio` son inválidos.
- **Postcondiciones:** Ninguna modificación en base de datos.

### `CU-20`: Validar período para cierre mensual
- **Actor:** `ADMINISTRADOR` (Gerente / Dueño).
- **Precondiciones:** Usuario autenticado como `ADMINISTRADOR` activo y período `(anio, mes)` seleccionado.
- **Flujo principal:**
  1. El sistema ejecuta las validaciones `V-01` a `V-06` sobre PostgreSQL en `America/Guayaquil`.
  2. Retorna un listado estructurado con estado `APROBADO` o `BLOQUEADO`, detallando cada validación fallida (ej. sesiones de caja aún en estado `ABIERTA` o cierre ya existente) y advertencias informativas (ej. diferencias de arqueo o ausencia de meta).
- **Postcondiciones:** El botón *Confirmar cierre mensual* solo se habilita si no existen validaciones bloqueantes.

### `CU-21`: Confirmar cierre mensual
- **Actor:** `ADMINISTRADOR` (Gerente / Dueño).
- **Precondiciones:** Período validado sin bloqueos (`CU-20`) y confirmación explícita del Gerente en pantalla (con observación opcional).
- **Flujo principal:**
  1. El Gerente confirma el cierre del período `(anio, mes)`.
  2. Dentro de una transacción ACID (`@Transactional(isolation = Isolation.REPEATABLE_READ)`), el backend adquiere `pg_advisory_xact_lock(anio * 100 + mes)`, bloquea sesiones abiertas del período (`V-02`), revalida `V-01` a `V-05`, obtiene el siguiente `numero_informe` de `seq_cierre_mensual`, calcula los totales finales y construye `resumen_detalle_json`.
  3. Persiste el registro inmutable en `cierres_mensuales` con `usuario_cierre_id` y `fecha_cierre`, realiza `commit` y retorna `201 Created` con el identificador del cierre.
  4. Tras confirmarse el `commit`, el frontend **solicita automáticamente** la descarga del PDF (`CU-22`) como operación independiente.
- **Errores:** `409 Conflict` si otro intento concurrente ya cerró el mes (`uq_cierres_mensuales_anio_mes`) o si se abrió una caja del período antes del commit; *rollback* completo sin crear registros parciales.
- **Postcondiciones:** El resumen mensual queda persistido de forma inmutable en `cierres_mensuales`.

### `CU-22`: Descargar informe PDF de cierre mensual
- **Actor:** `ADMINISTRADOR` (Gerente / Dueño).
- **Precondiciones:** Existe el registro del período en `cierres_mensuales`.
- **Flujo principal:**
  1. El Gerente solicita descargar el PDF del cierre mensual (inmediatamente tras `CU-21` o en cualquier momento posterior desde el historial).
  2. El backend lee el snapshot inmutable de `cierres_mensuales`, renderiza el PDF con los 6 bloques definidos en la Sección 4 y la leyenda **"INFORME INTERNO — SIN VALIDEZ TRIBUTARIA SRI"**, y responde `200 OK` (`Content-Type: application/pdf`).
- **Errores:** `404 Not Found` si el cierre no existe; `500 Internal Server Error` si ocurre un fallo temporal de generación (el cierre permanece guardado y reintentable sin duplicación).
- **Postcondiciones:** El Gerente obtiene el informe PDF interno; no se alteran datos en PostgreSQL.

---

## 8. Estado actual y requisitos/decisiones pendientes

### 8.1 Dependencias aún no implementadas en el proyecto
Para mantener total transparencia respecto al avance real tras la Fase 8B.1, actualmente están implementados únicamente la infraestructura Docker, migraciones `V1`/`V2`, autenticación JWT/RBAC de 3 roles y el Login en React. Antes de implementar el cierre mensual se requieren:
1. Módulos operativos de catálogo/variantes, inventario (`ajustes_inventario`), ventas, clientes, Plan Separe, caja y metas mensuales (`metas_mensuales`).
2. Migración futura **`V3__cierres_mensuales.sql`** (secuencia `seq_cierre_mensual` + tabla `cierres_mensuales`).
3. Selección e integración de la librería de generación de PDF en backend (Java 21 / Spring Boot 4.2).
4. Reglas RBAC en `SecurityConfig` para `/api/cierres-mensuales/**` exclusivas de `ADMINISTRADOR` (ya alineadas con el patrón de `/api/analiticas/**` y `/api/metas/**`).

### 8.2 Decisiones cerradas para el MVP y pendientes antes de codificar
| ID | Tema | Estado | Definición acordada / Pendiente |
| :--- | :--- | :--- | :--- |
| **PD-07** | **Reporte de bajas por productos dañados** | **Definida (MVP)** | Mostrar únicamente **unidades, productos/variantes (SKU), motivos y responsables**, **sin asignar pérdidas monetarias estimadas con precios de venta**. Se elimina `valor_referencial_danos` de `cierres_mensuales`. |
| **PD-08** | **Fechas del servidor e inmutabilidad tras cierre** | **Definida (MVP)** | Todos los servicios operativos usarán exclusivamente fechas asignadas por el servidor (`NOW()`) y rechazarán (`409 Conflict`) cualquier registro o modificación retroactiva sobre un período ya existente en `cierres_mensuales`. |
| **PD-09** | **Cierre mensual sin meta configurada** | **Definida (MVP)** | Se permite cerrar un mes sin meta en `metas_mensuales`, almacenando `meta_mensual_objetivo = NULL` y `porcentaje_cumplimiento_meta = NULL` (mostrando *"Sin meta configurada"* y cumplimiento `N/A`, nunca `0 %`). |
| **PD-10** | **Librería PDF del backend** | **Pendiente** | Mantener pendiente la selección de la librería PDF compatible con Java 21 / Spring Boot 4.2 para estandarizar todos los comprobantes internos (ventas, Plan Separe, cierre de caja y cierre mensual). |
| **PD-11** | **Fecha histórica de transición a `PAGADO` en Plan Separe** | **Fuera del MVP** | `planes_separe` en `V1`/`V2` cuenta con `fecha_creacion` y `fecha_entrega`, pero no con `fecha_pagado`. Se retira del informe mensual del MVP para no inventar datos; si se requiriera en una versión futura, exigiría una columna `fecha_pagado TIMESTAMPTZ` en una migración posterior. |

