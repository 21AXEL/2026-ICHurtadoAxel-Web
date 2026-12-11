# Documento 03: Especificación de Casos de Uso

**Proyecto:** ComercialPOS — Sistema Web de Punto de Venta (POS)  
**Institución:** Pontificia Universidad Católica del Ecuador Sede Esmeraldas (PUCE Esmeraldas)  
**Modalidad:** Trabajo de Fin de Titulación (Autoría individual)  
**Duración planificada:** 8 semanas  
**Documentos base:** `docs/01_objetivos.md` y `docs/02_requisitos.md`  

---

## 1. Actores del sistema

En coherencia con el modelo de seguridad **JWT/RBAC** definido en `docs/02_requisitos.md`, el sistema contempla dos actores humanos internos que operan sobre el cliente web (`React + TypeScript`) conectado a la API REST (`Java 21 + Spring Boot 4.2`) y persistencia en `PostgreSQL`:

| Actor (Interfaz) | Rol técnico JWT | Responsabilidad principal |
| :--- | :--- | :--- |
| **Gerente / Dueño** | `ADMINISTRADOR` | Crea y edita productos, variantes y precios; gestiona empleados/roles, panel de analíticas/reportes y metas mensuales de ventas; y puede ejecutar operaciones comerciales y de inventario cuando corresponda. |
| **Encargado de inventario** | `ENCARGADO_INVENTARIO` | Consulta catálogo y precios en **solo lectura**; registra entradas de mercancía, correcciones justificadas y bajas por productos dañados en `ajustes_inventario` (no crea productos ni modifica precios, ni opera caja o ventas). |
| **Cajero** | `CAJERO` | Consulta productos, precios y existencias en **solo lectura**; registra ventas presenciales, clientes, Plan Separe, abonos y operaciones de su propia caja (no modifica precios, productos ni inventario manualmente). |

*(Nota de seguridad transversal: En cada petición autenticada, el filtro JWT de Spring Security debe validar que el usuario siga en estado `ACTIVO` en PostgreSQL, impidiendo cualquier operación a usuarios desactivados aunque su token JWT aún no haya expirado. Las autorizaciones finales de cancelación/vencimiento de Plan Separe `CU-12` permanecen sujetas a `PD-02`).*

---

## 2. Diagrama de Casos de Uso

El siguiente diagrama organiza los **18 casos de uso** por módulo funcional y su relación con los tres actores (**Gerente / Dueño**, **Encargado de inventario** y **Cajero**):

```mermaid
flowchart LR
    ADMIN["Gerente / Dueno (ADMINISTRADOR)"]
    INV["Encargado de inventario (ENCARGADO_INVENTARIO)"]
    CAJ["Cajero (CAJERO)"]

    subgraph SEG["Seguridad y Empleados"]
        CU01(["CU-01: Iniciar sesion JWT"])
        CU02(["CU-02: Gestionar empleados y roles"])
    end

    subgraph CAT["Catalogo e Inventario"]
        CU03(["CU-03: Gestionar categorias y productos"])
        CU04(["CU-04: Gestionar variantes, precios y stock"])
        CU05(["CU-05: Entradas, ajustes y bajas por danos"])
        CU06(["CU-06: Registrar y buscar clientes"])
    end

    subgraph POS["Ventas Presenciales"]
        CU07(["CU-07: Registrar venta presencial y PDF"])
        CU08(["CU-08: Consultar historial de ventas"])
    end

    subgraph SEP["Plan Separe"]
        CU09(["CU-09: Crear Plan Separe y reserva"])
        CU10(["CU-10: Registrar abono de Plan Separe"])
        CU11(["CU-11: Confirmar entrega fisica de apartado"])
        CU12(["CU-12: Cancelar o vencer Plan Separe (PD-01..03)"])
        CU13(["CU-13: Consultar Planes Separe"])
    end

    subgraph CAJA["Control de Caja y Analiticas Gerenciales"]
        CU14(["CU-14: Abrir sesion de caja USD"])
        CU15(["CU-15: Consultar caja y egresos menores"])
        CU16(["CU-16: Cerrar caja con arqueo USD y PDF"])
        CU17(["CU-17: Panel de analiticas y reportes"])
        CU18(["CU-18: Configurar metas mensuales de ventas"])
    end

    ADMIN --> CU01
    ADMIN --> CU02
    ADMIN --> CU03
    ADMIN --> CU04
    ADMIN --> CU05
    ADMIN --> CU06
    ADMIN --> CU07
    ADMIN --> CU08
    ADMIN --> CU09
    ADMIN --> CU10
    ADMIN --> CU11
    ADMIN -. "Sujeto a PD-02" .-> CU12
    ADMIN --> CU13
    ADMIN --> CU14
    ADMIN --> CU15
    ADMIN --> CU16
    ADMIN --> CU17
    ADMIN --> CU18

    INV --> CU01
    INV -. "Solo lectura" .-> CU03
    INV -. "Solo lectura" .-> CU04
    INV --> CU05

    CAJ --> CU01
    CAJ -. "Solo lectura" .-> CU03
    CAJ -. "Solo lectura" .-> CU04
    CAJ --> CU06
    CAJ --> CU07
    CAJ --> CU08
    CAJ --> CU09
    CAJ --> CU10
    CAJ --> CU11
    CAJ -. "Sujeto a PD-02" .-> CU12
    CAJ --> CU13
    CAJ --> CU14
    CAJ -. "Resumen de su caja" .-> CU15
    CAJ --> CU16
```

---

## 3. Matriz de trazabilidad: Requisitos Funcionales (RF-01 a RF-25) vs. Casos de Uso

| Requisito | Descripción breve | Prioridad MoSCoW | Caso(s) de Uso asociado(s) |
| :--- | :--- | :--- | :--- |
| **RF-01** | Inicio de sesión con emisión de JWT | Must Have | `CU-01` |
| **RF-02** | Gestión de empleados y roles (`ADMINISTRADOR` / `ENCARGADO_INVENTARIO` / `CAJERO`) | Must Have | `CU-02` |
| **RF-03** | Control de acceso basado en roles (RBAC) en API y UI | Must Have | `CU-01`, `CU-02` *(transversal a todos los CU)* |
| **RF-04** | Gestión de categorías y productos base | Must Have | `CU-03` |
| **RF-05** | Gestión de variantes, SKU, precios minorista/mayorista | Must Have | `CU-04` |
| **RF-06** | Visualización en tiempo real de stock físico, reservado y disponible | Must Have | `CU-04`, `CU-07`, `CU-09`, `CU-11` |
| **RF-07** | Entradas de mercancía, ajustes de inventario y bajas por daños | Must Have | `CU-05` |
| **RF-08** | Registro y búsqueda de clientes | Must Have | `CU-06` |
| **RF-09** | Registro de venta presencial en mostrador | Must Have | `CU-07` |
| **RF-10** | Selección de medio de pago (`EFECTIVO` / `TRANSFERENCIA`) y validación de caja | Must Have | `CU-07` |
| **RF-11** | Consulta de historial de ventas | Should Have | `CU-08` |
| **RF-12** | Creación de Plan Separe con reserva de stock | Must Have | `CU-09` |
| **RF-13** | Registro de abonos parciales (estado `ACTIVO` a `PAGADO` sin descontar físico) | Must Have | `CU-10` |
| **RF-14** | Confirmación de entrega física de Plan Separe (`PAGADO` a `ENTREGADO`) | Must Have | `CU-11` |
| **RF-15** | Cancelación o vencimiento con liberación de stock reservado (pendiente políticas) | Should Have | `CU-12` |
| **RF-16** | Consulta y filtrado de Planes Separe | Should Have | `CU-13` |
| **RF-17** | Apertura de sesión de caja en USD | Must Have | `CU-14` |
| **RF-18** | Control diferenciado de efectivo y transferencias en caja | Must Have | `CU-15`, `CU-16` |
| **RF-19** | Registro de egresos menores de efectivo | Could Have | `CU-15` |
| **RF-20** | Cierre de caja con arqueo físico por denominaciones USD | Must Have | `CU-16` |
| **RF-21** | Comprobante interno PDF de venta presencial | Must Have | `CU-07`, `CU-08` |
| **RF-22** | Comprobante interno PDF de Plan Separe / abono / entrega | Must Have | `CU-09`, `CU-10`, `CU-11` |
| **RF-23** | Reporte PDF de cierre y arqueo de caja | Must Have | `CU-16` |
| **RF-24** | Panel de analíticas gerenciales (ventas, cajeros, top productos, efectivo/transferencias, abonos separados y daños) | Should Have | `CU-17` |
| **RF-25** | Meta mensual de ventas configurable y porcentaje de cumplimiento | Should Have | `CU-18`, `CU-17` |

---

## 4. Resumen de casos de uso complementarios

Además de las **8 fichas detalladas** de la Sección 5, los casos de uso complementarios del catálogo cubren:

- **`CU-02` Gestionar empleados y roles:** Alta, edición, activación/desactivación y asignación de rol (`ADMINISTRADOR`, `ENCARGADO_INVENTARIO` o `CAJERO`) exclusiva para **Gerente/Dueño (`ADMINISTRADOR`)** (`RF-02`, `RF-03`).
- **`CU-03` Gestionar categorías y productos base:** CRUD lógico de categorías y productos padre exclusivo de **`ADMINISTRADOR`** (*Gerente/Dueño*), y consulta en **solo lectura** para `ENCARGADO_INVENTARIO` y `CAJERO` (`RF-03`, `RF-04`).
- **`CU-05` Registrar entradas, correcciones y bajas por daños:** Ejecutado por **`ENCARGADO_INVENTARIO`** y **`ADMINISTRADOR`** sobre la tabla `ajustes_inventario`. Las bajas por productos dañados se registran como ajustes negativos con cantidad, motivo, responsable y fecha, **sin contabilizarse como ventas** y garantizando siempre `stock_fisico >= stock_reservado` (`RF-07`, `RN-13`).
- **`CU-06` Registrar y buscar clientes:** Búsqueda por nombre/identificación y registro obligatorio para Plan Separe (`RF-08`).
- **`CU-08` Consultar historial de ventas:** Filtros por fecha, cajero, cliente y medio de pago, con reimpresión PDF (`RF-11`, `RF-21`).
- **`CU-12` Gestionar cancelación o vencimiento de Plan Separe:** Libera `stock reservado` si el apartado no ha sido entregado; autorizaciones, plazos y tratamiento de abonos sujetos a `PD-01`, `PD-02` y `PD-03` (`RF-15`, `RN-08`).
- **`CU-13` Consultar Planes Separe:** Listado por estado (`ACTIVO`, `PAGADO`, `ENTREGADO`, `CANCELADO`, `VENCIDO`), abonos y estado de entrega (`RF-16`).
- **`CU-15` Consultar resumen de caja y egresos menores:** El `CAJERO` consulta únicamente el resumen en vivo de **su propia sesión de caja** (efectivo esperado vs. transferencias, sin permisos de administración); el `ADMINISTRADOR` supervisa las sesiones y, si aplica, registra egresos menores (`RF-18`, `RF-19`).
- **`CU-17` Consultar panel de analíticas gerenciales:** Exclusivo del **Gerente/Dueño (`ADMINISTRADOR`)**. Presenta ventas diarias y mensuales (ingresos brutos por ventas, nunca ganancias netas), ventas agrupadas por cajero, ranking de productos más vendidos, porcentaje de cumplimiento de la meta mensual, cobros en `EFECTIVO` vs. `TRANSFERENCIA`, recaudo de abonos de Plan Separe en bloque separado (sin doble contabilización) y pérdidas de inventario por daños (`RF-24`, `RN-14`).
- **`CU-18` Configurar metas mensuales de ventas:** Exclusivo del **Gerente/Dueño (`ADMINISTRADOR`)**. Permite definir o actualizar el monto objetivo USD para un mes/año específico (`RF-25`).

---

## 5. Fichas detalladas de los procesos principales

### Ficha 1 — `CU-01`: Iniciar sesión (Autenticación JWT)

| Campo | Descripción |
| :--- | :--- |
| **Código y Nombre** | `CU-01`: Iniciar sesión con autenticación JWT |
| **Actor principal** | `ADMINISTRADOR`, `ENCARGADO_INVENTARIO`, `CAJERO` |
| **Requisitos asociados** | `RF-01`, `RF-03`, `RNF-01` |
| **Reglas de negocio** | Control de acceso RBAC según rol asignado |

**Precondiciones:**
1. El usuario existe en la base de datos PostgreSQL en estado `ACTIVO` con su contraseña almacenada mediante hash `BCrypt`.
2. Los contenedores Docker (`frontend`, `backend`, `postgres`) están ejecutándose.

**Flujo principal:**
1. El usuario accede a la ruta `/login` de la aplicación web en React.
2. El usuario ingresa su nombre de usuario y contraseña y presiona *Iniciar sesión*.
3. El frontend envía una petición `POST` a la API REST de autenticación en Spring Boot 4.2.
4. El backend verifica la existencia del usuario, comprueba que esté activo y valida el hash `BCrypt` de la contraseña.
5. El backend genera un token **JWT** firmado con el identificador del usuario, su rol (`ADMINISTRADOR`, `ENCARGADO_INVENTARIO` o `CAJERO`) y tiempo de expiración.
6. El backend retorna `200 OK` con el token JWT y los datos básicos del perfil.
7. El frontend almacena el token de sesión, configura la cabecera `Authorization: Bearer <token>` para futuras peticiones y redirige al módulo principal habilitado para su rol.

**Flujos alternativos:**
- **A1 (Sesión previa activa):** Si el usuario ya posee un token JWT vigente, el frontend valida su estado y lo redirige directamente a la pantalla principal sin solicitar credenciales nuevamente.

**Flujos de error / excepción:**
- **E1 (Credenciales incorrectas):** Si el usuario no existe o la contraseña no coincide, el backend responde `401 Unauthorized` y el frontend muestra *"Usuario o contraseña incorrectos"*.
- **E2 (Usuario inactivo en login o con JWT aún vigente):** Si el usuario está desactivado por el administrador —tanto al intentar iniciar sesión como en cualquier petición posterior aun cuando su token JWT no haya expirado— el backend rechaza la solicitud con `401 Unauthorized` o `403 Forbidden` verificando el estado activo del usuario, impidiendo toda operación y forzando el cierre de sesión en el frontend.
- **E3 (Token expirado durante operación):** Ante expiración del JWT en una solicitud posterior, el backend retorna `401 Unauthorized` y el frontend redirige a `/login`.

**Postcondiciones:**
- El actor queda autenticado con una sesión JWT válida y permisos acotados a su rol (`ADMINISTRADOR`, `ENCARGADO_INVENTARIO` o `CAJERO`).

---

### Ficha 2 — `CU-04`: Gestionar productos, variantes, precios y consultar stock

| Campo | Descripción |
| :--- | :--- |
| **Código y Nombre** | `CU-04`: Gestionar productos, variantes, precios minorista/mayorista y stock |
| **Actor principal** | `ADMINISTRADOR` (creación/edición); `ENCARGADO_INVENTARIO` y `CAJERO` (solo consulta) |
| **Requisitos asociados** | `RF-03`, `RF-04`, `RF-05`, `RF-06`, `RNF-01`, `RNF-04` |
| **Reglas de negocio** | `RN-01`, `RN-02`, `RN-03`, `RN-12` |

**Precondiciones:**
1. El usuario está autenticado mediante JWT (`ADMINISTRADOR` para crear/editar; `ENCARGADO_INVENTARIO` y `CAJERO` para consultar).
2. Existe al menos una categoría y un producto base registrado (o se crea previamente en `CU-03`).

**Flujo principal:**
1. El `ADMINISTRADOR` ingresa al módulo de *Catálogo y Precios* y selecciona un producto base.
2. Selecciona *Agregar variante* e ingresa atributos (ej. talla, color), código **SKU único**, **precio minorista** (USD), **precio mayorista** (USD) y **stock físico inicial**.
3. El frontend valida que los campos obligatorios tengan formato válido (`precios > 0`, `stock físico >= 0`) y envía la solicitud a la API con el token JWT.
4. El backend verifica el rol `ADMINISTRADOR`, valida que el SKU no esté duplicado y guarda la variante en PostgreSQL con `stock_reservado = 0`.
5. El sistema calcula y retorna `stock disponible = stock físico - stock reservado`.
6. El catálogo actualiza la tabla mostrando por cada variante: SKU, atributos, precio minorista, precio mayorista, `stock físico`, `stock reservado` y `stock disponible`.

**Flujos alternativos:**
- **A1 (Edición de variante y precios):** El `ADMINISTRADOR` edita atributos o actualiza el precio minorista/mayorista de una variante existente. Los nuevos precios aplican únicamente a ventas y Planes Separe futuros.
- **A2 (Consulta en solo lectura por Encargado de inventario o Cajero):** Tanto `ENCARGADO_INVENTARIO` como `CAJERO` consultan categorías, productos, variantes, precios minorista/mayorista y existencias reales (`disponible = físico - reservado`) en modo de **solo lectura**, sin poder crear productos ni modificar precios.

**Flujos de error / excepción:**
- **E1 (SKU duplicado):** El backend detecta violación de unicidad del SKU, responde `409 Conflict` y el frontend solicita ingresar un código distinto.
- **E2 (Valores inválidos):** Precios `<= 0` o `stock físico < 0` son rechazados con `400 Bad Request`.
- **E3 (Acceso no autorizado):** Si un `ENCARGADO_INVENTARIO` o un `CAJERO` intenta crear productos/variantes o modificar precios vía API, el backend retorna `403 Forbidden`.

**Postcondiciones:**
- La variante queda persistida en PostgreSQL con SKU único, precios diferenciados y cálculo consistente de `stock disponible = stock físico - stock reservado`.

---

### Ficha 3 — `CU-07`: Registrar venta presencial y emitir comprobante PDF

| Campo | Descripción |
| :--- | :--- |
| **Código y Nombre** | `CU-07`: Registrar venta presencial en mostrador y generar comprobante interno PDF |
| **Actor principal** | `CAJERO`, `ADMINISTRADOR` |
| **Requisitos asociados** | `RF-06`, `RF-08`, `RF-09`, `RF-10`, `RF-21`, `RNF-02`, `RNF-04` |
| **Reglas de negocio** | `RN-02`, `RN-03`, `RN-04`, `RN-05`, `RN-09`, `RN-11`, `RN-12` |

**Precondiciones:**
1. El usuario está autenticado (`CAJERO` o `ADMINISTRADOR`).
2. El usuario tiene una **sesión de caja en estado `ABIERTA`** (`CU-14`).
3. Existen variantes activas con `stock disponible > 0`.

**Flujo principal:**
1. El actor accede a la vista *Punto de Venta (POS)*.
2. Busca variantes por nombre o SKU; el sistema muestra el precio minorista, precio mayorista y `stock disponible` (`físico - reservado`).
3. El actor agrega una o más variantes al carrito indicando la cantidad; el sistema asigna el precio unitario desde el catálogo aplicando únicamente las reglas autorizadas de precio **minorista** o **mayorista** (según la definición confirmada en `PD-05`), sin permitir editar precios manualmente de forma libre.
4. Opcionalmente selecciona un cliente registrado o deja el cliente genérico *"Consumidor Final"*.
5. El sistema calcula subtotales por línea y total general en USD con precisión de 2 decimales.
6. El actor selecciona el medio de pago (`EFECTIVO` o `TRANSFERENCIA`):
   - Si es `EFECTIVO`, ingresa el monto recibido y el sistema calcula el vuelto.
   - Si es `TRANSFERENCIA`, registra opcionalmente una referencia de transferencia.
7. El actor presiona *Confirmar venta*.
8. Dentro de una transacción ACID (`@Transactional`) en PostgreSQL, el backend:
   a. Verifica que la caja siga `ABIERTA`.
   b. Bloquea las filas de las variantes involucradas (`PESSIMISTIC_WRITE`) y revalida `stock disponible >= cantidad`.
   c. Descuenta la cantidad vendida directamente del **`stock físico`** (reduciendo en consecuencia el `stock disponible`).
   d. Registra la venta, su detalle de líneas, el medio de pago y el movimiento en la sesión de caja (en efectivo o en transferencias, según corresponda).
   e. Asigna número secuencial interno de comprobante.
9. El backend genera y entrega (o habilita descarga inmediata) del **comprobante interno en PDF** con el detalle y la leyenda *"COMPROBANTE INTERNO — SIN VALIDEZ TRIBUTARIA SRI"*.

**Flujos alternativos:**
- **A1 (Modificación del carrito antes de confirmar):** El actor puede ajustar cantidades o quitar ítems antes de confirmar, aplicándose automáticamente o mediante selección autorizada únicamente la tarifa minorista/mayorista vigente en catálogo (`PD-05`), sin posibilidad de modificar libremente los precios unitarios durante la venta.

**Flujos de error / excepción:**
- **E1 (Sin caja abierta):** Si no existe una sesión de caja abierta, el sistema bloquea la confirmación y solicita abrir caja (`CU-14`).
- **E2 (Stock disponible insuficiente):** Si entre la carga en pantalla y la confirmación otra operación redujo el `stock disponible` por debajo de la cantidad solicitada, la transacción hace *rollback* completo, responde `409 Conflict` y notifica las unidades realmente disponibles.
- **E3 (Monto en efectivo insuficiente):** Si `medio de pago == EFECTIVO` y el monto entregado es menor al total, se impide confirmar la venta.

**Postcondiciones:**
- La venta queda registrada en PostgreSQL, el `stock físico` y `stock disponible` disminuyen en las unidades vendidas, el ingreso se refleja en la caja abierta (diferenciando efectivo de transferencia) y se emite el PDF interno.

---

### Ficha 4 — `CU-09`: Crear Plan Separe con reserva de stock

| Campo | Descripción |
| :--- | :--- |
| **Código y Nombre** | `CU-09`: Crear Plan Separe con reserva de stock y comprobante PDF |
| **Actor principal** | `CAJERO`, `ADMINISTRADOR` |
| **Requisitos asociados** | `RF-06`, `RF-08`, `RF-12`, `RF-22`, `RNF-02`, `RNF-04` |
| **Reglas de negocio** | `RN-02`, `RN-03`, `RN-05`, `RN-06`, `RN-09`, `RN-11`, `RN-12` |

**Precondiciones:**
1. El usuario está autenticado (`CAJERO` o `ADMINISTRADOR`).
2. Si se registra un abono inicial `> 0`, el usuario debe tener una sesión de caja `ABIERTA`.
3. El cliente está registrado en el sistema (o se registra en el momento mediante `CU-06`); no se permite *"Consumidor Final"*.

**Flujo principal:**
1. El actor accede al módulo *Plan Separe* y selecciona *Nuevo Plan Separe*.
2. Busca y selecciona un cliente identificado (cédula/RUC, nombre y teléfono).
3. Selecciona las variantes a apartar, cantidades y precio aplicable (`PD-05`), verificando `stock disponible >= cantidad`.
4. El sistema calcula el valor total del Plan Separe en USD.
5. El actor ingresa el **abono inicial** (sujeto a la regla de abono mínimo pendiente de definición en `PD-04`) y, si el monto es `> 0`, selecciona el medio de pago (`EFECTIVO` o `TRANSFERENCIA`).
6. El actor confirma la creación del apartado.
7. Dentro de una transacción ACID en PostgreSQL, el backend:
   a. Bloquea las filas de variantes y valida `stock disponible >= cantidad`.
   b. Incrementa el **`stock reservado`** en la cantidad apartada (**sin modificar el `stock físico`**), reduciendo así el `stock disponible`.
   c. Crea el registro de Plan Separe con `saldo_pendiente = total - abono_inicial` y estado `ACTIVO` (o `PAGADO` si el abono inicial cubre el 100%, quedando pendiente la entrega física).
   d. Si `abono_inicial > 0`, registra el primer abono y el ingreso en la caja abierta diferenciando `EFECTIVO` de `TRANSFERENCIA`.
8. El sistema habilita la generación/descarga del **comprobante interno PDF** del Plan Separe con detalle de prendas reservadas, abono inicial, saldo pendiente y estado.

**Flujos alternativos:**
- **A1 (Cliente nuevo en mostrador):** Si el cliente no existe, el actor lo registra desde el mismo flujo antes de guardar el apartado.
- **A2 (Abono inicial igual a cero):** Si la política final `PD-04` permite abono inicial `$0.00`, se crea la reserva en estado `ACTIVO` con `saldo_pendiente = total` sin requerir movimiento de caja.

**Flujos de error / excepción:**
- **E1 (Cliente no seleccionado o genérico):** El sistema impide crear un Plan Separe sin cliente identificado.
- **E2 (Stock disponible insuficiente):** Se revierte la transacción (*rollback*) sin modificar `stock reservado` y se informa el faltante.
- **E3 (Caja cerrada con abono > 0):** Si se intenta registrar un abono inicial mayor a cero sin caja abierta, se bloquea la operación.
- **E4 (Abono inicial superior al total o menor al mínimo definido en PD-04):** El sistema rechaza la operación con `400 Bad Request`.

**Postcondiciones:**
- El Plan Separe queda creado y asociado al cliente, las unidades quedan bloqueadas en `stock reservado` sin descontar `stock físico`, y si hubo abono inicial queda registrado en caja diferenciando su medio de pago.

---

### Ficha 5 — `CU-10`: Registrar abono de Plan Separe

| Campo | Descripción |
| :--- | :--- |
| **Código y Nombre** | `CU-10`: Registrar abono parcial o de cancelación de saldo en Plan Separe |
| **Actor principal** | `CAJERO`, `ADMINISTRADOR` |
| **Requisitos asociados** | `RF-13`, `RF-18`, `RF-22`, `RNF-02` |
| **Reglas de negocio** | `RN-05`, `RN-07`, `RN-09`, `RN-11`, `RN-12` |

**Precondiciones:**
1. El usuario está autenticado (`CAJERO` o `ADMINISTRADOR`).
2. Existe una sesión de caja `ABIERTA` para el usuario.
3. El Plan Separe seleccionado existe y se encuentra en estado **`ACTIVO`** con `saldo_pendiente > 0.00`.

**Flujo principal:**
1. El actor busca el Plan Separe por cliente o número interno y abre su detalle.
2. El sistema muestra las variantes reservadas, el total apartado, el historial de abonos previos y el `saldo_pendiente`.
3. El actor selecciona *Registrar abono*, ingresa el monto a abonar (`0 < monto <= saldo_pendiente`) y elige el medio de pago (`EFECTIVO` o `TRANSFERENCIA`).
4. Si el pago es `EFECTIVO`, opcionalmente ingresa el efectivo entregado para visualizar el vuelto.
5. El actor confirma el registro del abono.
6. Dentro de una transacción ACID en PostgreSQL, el backend:
   a. Verifica que la caja esté `ABIERTA` y bloquea el registro del Plan Separe para evitar abonos concurrentes que excedan el saldo.
   b. Verifica que `estado == ACTIVO` y `0 < monto <= saldo_pendiente`.
   c. Inserta el abono con fecha/hora, usuario, monto y medio de pago.
   d. Actualiza `saldo_pendiente = saldo_pendiente - monto`.
   e. Registra el movimiento en la caja abierta diferenciando `EFECTIVO` (suma al efectivo esperado) de `TRANSFERENCIA` (acumulado separado).
   f. Si `saldo_pendiente == 0.00`, actualiza el estado del Plan Separe a **`PAGADO`** —**sin descontar el `stock físico` ni liberar el `stock reservado`**— hasta que se confirme la entrega física (`CU-11`).
7. El sistema genera el **comprobante interno PDF** del abono actualizado.

**Flujos alternativos:**
- **A1 (Pago total del saldo pendiente):** El abono cubre exactamente el 100% del `saldo_pendiente`; el estado pasa a `PAGADO` y la UI muestra habilitada la acción *"Confirmar entrega física"* (`CU-11`) por si el cliente retira la mercadería en el mismo acto.

**Flujos de error / excepción:**
- **E1 (Estado no válido):** Si el Plan Separe ya está en estado `PAGADO`, `ENTREGADO`, `CANCELADO` o `VENCIDO`, se impide registrar abonos (`409 Conflict`).
- **E2 (Monto fuera de rango):** Si `monto <= 0` o `monto > saldo_pendiente`, el backend responde `400 Bad Request`.
- **E3 (Sin caja abierta):** Se bloquea el abono hasta que el usuario abra caja (`CU-14`).

**Postcondiciones:**
- El abono queda registrado en PostgreSQL y en la caja abierta según su medio de pago, el `saldo_pendiente` se actualiza y, si llega a `0.00`, el Plan Separe queda en estado **`PAGADO`** manteniendo la reserva de stock intacta hasta su entrega física.

---

### Ficha 6 — `CU-11`: Confirmar entrega física de Plan Separe pagado

| Campo | Descripción |
| :--- | :--- |
| **Código y Nombre** | `CU-11`: Confirmar entrega física de mercadería de Plan Separe pagado |
| **Actor principal** | `CAJERO`, `ADMINISTRADOR` |
| **Requisitos asociados** | `RF-06`, `RF-14`, `RF-22`, `RNF-02`, `RNF-04` |
| **Reglas de negocio** | `RN-02`, `RN-07`, `RN-11` |

**Precondiciones:**
1. El usuario está autenticado (`CAJERO` o `ADMINISTRADOR`).
2. El Plan Separe se encuentra en estado **`PAGADO`** (`saldo_pendiente == 0.00`).
3. Las unidades continúan apartadas en `stock reservado` y presentes en `stock físico`.

**Flujo principal:**
1. El actor localiza el Plan Separe en estado **`PAGADO`** (ya sea inmediatamente tras el último abono o en una visita posterior del cliente).
2. Verifica físicamente las prendas/productos apartados junto al cliente y selecciona *Confirmar entrega física*.
3. El sistema solicita confirmación explícita mostrando el detalle de variantes y cantidades a entregar.
4. El actor confirma la entrega.
5. Dentro de una transacción ACID en PostgreSQL, el backend:
   a. Bloquea el Plan Separe y las filas de variantes involucradas.
   b. Verifica que `estado == PAGADO` y `saldo_pendiente == 0.00`.
   c. Descuenta simultáneamente la cantidad apartada de **`stock físico`** y de **`stock reservado`** en cada variante (el `stock disponible` permanece invariable).
   d. Cambia el estado del Plan Separe a **`ENTREGADO`**, registrando fecha/hora de entrega y usuario responsable.
6. El sistema genera el **comprobante interno PDF de entrega** con estado `ENTREGADO`.

**Flujos alternativos:**
- **A1 (Pago por transferencia antes de retirar):** Si el cliente liquidó el saldo por transferencia y acude horas o días después a retirar la mercadería, las unidades permanecen protegidas en `stock reservado` hasta la ejecución de este caso de uso.

**Flujos de error / excepción:**
- **E1 (Plan Separe no pagado totalmente):** Si el estado es `ACTIVO` (`saldo_pendiente > 0`), el backend rechaza la entrega (`409 Conflict`) indicando que debe completarse el pago primero.
- **E2 (Apartado ya entregado o cancelado):** Si el estado es `ENTREGADO`, `CANCELADO` o `VENCIDO`, se impide doble entrega o descuento duplicado de inventario.

**Postcondiciones:**
- El Plan Separe pasa a estado **`ENTREGADO`**, se descuenta el **`stock físico`** y se libera la misma cantidad de **`stock reservado`**, manteniendo trazabilidad completa de quién y cuándo entregó la mercadería.

---

### Ficha 7 — `CU-14`: Abrir sesión de caja (USD)

| Campo | Descripción |
| :--- | :--- |
| **Código y Nombre** | `CU-14`: Abrir sesión de caja con monto inicial en efectivo USD |
| **Actor principal** | `CAJERO`, `ADMINISTRADOR` |
| **Requisitos asociados** | `RF-17`, `RNF-02`, `RNF-04` |
| **Reglas de negocio** | `RN-04`, `RN-09`, `RN-12` |

**Precondiciones:**
1. El usuario está autenticado (`CAJERO` o `ADMINISTRADOR`).
2. No existe actualmente una sesión de caja en estado `ABIERTA` para ese usuario/caja.

**Flujo principal:**
1. El actor ingresa al módulo *Control de Caja* y selecciona *Abrir caja*.
2. Cuenta el fondo inicial de efectivo en gaveta e ingresa el **monto inicial en USD** (opcionalmente con detalle o observación de apertura).
3. El frontend valida que `monto_inicial >= 0.00` con hasta dos decimales y envía la solicitud a la API.
4. El backend verifica que no haya otra sesión `ABIERTA` conflictiva, crea el registro de sesión de caja con fecha/hora de apertura, usuario responsable, `monto_inicial`, acumuladores en `0.00` y estado **`ABIERTA`**.
5. El sistema habilita en la interfaz las operaciones de venta presencial (`CU-07`) y cobro de abonos (`CU-09`, `CU-10`).

**Flujos alternativos:**
- **A1 (Apertura con monto inicial `$0.00`):** Se permite iniciar caja sin fondo previo registrando `0.00`.

**Flujos de error / excepción:**
- **E1 (Caja ya abierta):** Si ya existe una sesión `ABIERTA`, el backend responde `409 Conflict` e indica al usuario cerrar la sesión vigente o continuar operando sobre ella.
- **E2 (Monto negativo o inválido):** El sistema rechaza valores `< 0` con `400 Bad Request`.

**Postcondiciones:**
- Queda activa una sesión de caja `ABIERTA` en PostgreSQL vinculada al usuario y lista para registrar ingresos en `EFECTIVO` y por `TRANSFERENCIA` por separado.

---

### Ficha 8 — `CU-16`: Cerrar caja con arqueo físico por denominaciones USD y reporte PDF

| Campo | Descripción |
| :--- | :--- |
| **Código y Nombre** | `CU-16`: Cerrar sesión de caja con arqueo físico por denominaciones USD y emisión de PDF |
| **Actor principal** | `CAJERO`, `ADMINISTRADOR` |
| **Requisitos asociados** | `RF-18`, `RF-20`, `RF-23`, `RNF-02`, `RNF-04` |
| **Reglas de negocio** | `RN-09`, `RN-10`, `RN-11`, `RN-12` |

**Precondiciones:**
1. El usuario está autenticado (`CAJERO` o `ADMINISTRADOR`).
2. Existe una sesión de caja en estado **`ABIERTA`** perteneciente al usuario (o administrada por `ADMINISTRADOR`).

**Flujo principal:**
1. El actor accede a *Control de Caja* y selecciona *Cerrar y arquear caja*.
2. El sistema presenta la grilla de arqueo físico por denominaciones de dólar estadounidense (**USD**):
   - **Billetes:** \$100, \$50, \$20, \$10, \$5, \$1.
   - **Monedas:** \$1.00, \$0.50, \$0.25, \$0.10, \$0.05, \$0.01.
3. El actor cuenta físicamente el dinero en gaveta e ingresa la cantidad entera (`>= 0`) de cada denominación y observaciones opcionales de cierre.
4. El sistema calcula en tiempo real:
   - `total_contado_efectivo = suma(denominacion * cantidad)`
5. El actor presiona *Confirmar cierre de caja*.
6. Dentro de una transacción ACID en PostgreSQL, el backend:
   a. Bloquea la sesión de caja y valida que siga `ABIERTA`.
   b. Calcula **`efectivo_esperado`** considerando exclusivamente: `monto_inicial + ingresos_efectivo (ventas y abonos) - egresos_efectivo (si aplica)`.
   c. Calcula por separado **`total_transferencias`** (ventas y abonos cobrados por transferencia), **sin mezclarlo con el efectivo físico**.
   d. Calcula **`diferencia = total_contado_efectivo - efectivo_esperado`** (`0.00` cuadre exacto, `> 0` sobrante, `< 0` faltante).
   e. Persiste el desglose por cada denominación USD, los totales finales, fecha/hora de cierre y cambia el estado de la caja a **`CERRADA`**.
7. El sistema genera y permite descargar el **reporte interno PDF de cierre y arqueo de caja**, mostrando el arqueo físico en USD, la diferencia de efectivo y en bloque separado el total recibido por transferencias.

**Flujos alternativos:**
- **A1 (Arqueo con diferencia positiva o negativa):** Si `diferencia != 0.00`, el sistema permite completar el cierre registrando la diferencia exacta y resaltándola en pantalla y en el PDF, pudiendo añadir una observación explicativa.

**Flujos de error / excepción:**
- **E1 (Caja ya cerrada):** Si la sesión ya fue cerrada previamente, el backend responde `409 Conflict`.
- **E2 (Cantidades inválidas):** Si alguna denominación contiene valores negativos o no enteros, se bloquea el envío (`400 Bad Request`).

**Postcondiciones:**
- La sesión de caja pasa a estado **`CERRADA`**, queda persistido el detalle completo por denominaciones USD junto a la conciliación separada de efectivo y transferencias, y se genera el reporte PDF interno.

