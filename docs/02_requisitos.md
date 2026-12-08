# Documento 02: Especificación de Requisitos de Software (SRS)

**Proyecto:** ComercialPOS — Sistema Web de Punto de Venta (POS)  
**Institución:** Pontificia Universidad Católica del Ecuador Sede Esmeraldas (PUCE Esmeraldas)  
**Modalidad:** Trabajo de Fin de Titulación (Autoría individual)  
**Duración planificada:** 8 semanas  
**Documento base de referencia:** `docs/01_objetivos.md`  

---

## 1. Introducción y contexto del sistema

El presente documento especifica los requisitos funcionales, requisitos no funcionales, reglas de negocio, criterios de aceptación y priorización MoSCoW para **ComercialPOS**, en total coherencia con los objetivos y delimitaciones establecidos en `docs/01_objetivos.md`.

### 1.1 Actores y roles del sistema
El acceso a la aplicación está restringido a usuarios internos autenticados mediante **JWT** con control de acceso basado en roles (**RBAC**). Se mantienen únicamente **dos roles técnicos** (`ADMINISTRADOR` y `CAJERO`), ambos consultando la misma base de datos **PostgreSQL**:

| Rol técnico | Etiqueta en interfaz | Descripción operativa |
| :--- | :--- | :--- |
| **`ADMINISTRADOR`** | **Encargado de tienda** | Gestiona usuarios, catálogo de productos/variantes, precios minoristas y mayoristas, **entradas de mercancía, ajustes de inventario y bajas por prendas dañadas**, además de consultas administrativas, ventas, Plan Separe, caja y reportes internos. |
| **`CAJERO`** | **Cajero** | Consulta catálogo y stock disponible, registra ventas presenciales, clientes, Plan Separe y abonos, opera la apertura/cierre de su sesión de caja y emite comprobantes internos en PDF. |

### 1.2 Alcance y exclusiones
El alcance está dimensionado para ser viable en **8 semanas** operando en una PC o red local (LAN) mediante **Docker Compose** (`React + TypeScript`, `Java 21 + Spring Boot 4.2`, `PostgreSQL`). Quedan excluidos (**Won't Have**): facturación electrónica ante el SRI, comercio electrónico, integración con pasarelas de pago o datáfonos, operación multisucursal y contabilidad/nómina.

---

## 2. Reglas de negocio

Las siguientes reglas de negocio rigen la lógica transaccional del backend y la validación en el frontend:

| Código | Área | Regla de negocio |
| :--- | :--- | :--- |
| **RN-01** | Inventario y variantes | Cada producto vendible debe contar con al menos una variante identificada por un código **SKU único** (con atributos como talla, color o presentación). |
| **RN-02** | Cálculo de stock | El inventario de cada variante se rige estrictamente por la fórmula: **`stock disponible = stock físico - stock reservado`**. Ninguna de estas magnitudes puede ser negativa (`>= 0`). |
| **RN-03** | Precios minorista y mayorista | Cada variante almacena de forma obligatoria un **precio minorista** (`> 0`) y un **precio mayorista** (`> 0`). El criterio definitivo para aplicar el precio mayorista (selección manual en caja vs. activación automática por cantidad mínima u otra condición comercial) queda **pendiente de definición** (`PD-05`). |
| **RN-04** | Ventas presenciales y caja | Toda venta presencial requiere una **sesión de caja abierta** y verificar previamente que la cantidad solicitada de cada variante sea menor o igual a su **`stock disponible`**. Al confirmarse la venta, se descuenta automáticamente el **`stock físico`** mediante una transacción ACID segura (reduciendo en consecuencia el `stock disponible`) y se registra su **detalle histórico** en `detalles_venta`. |
| **RN-05** | Medios de pago | Toda venta presencial o abono de Plan Separe debe registrar explícitamente su medio de pago: **`EFECTIVO`** o **`TRANSFERENCIA`**. |
| **RN-06** | Plan Separe y reserva de stock | Al crear un Plan Separe, se verifica que exista **`stock disponible`** suficiente para cada variante incluida y se incrementa el **`stock reservado`** en la cantidad apartada. El `stock físico` permanece intacto hasta confirmar la entrega física de la mercadería. La exigencia o porcentaje de abono inicial mínimo queda **pendiente de definición** (`PD-04`). |
| **RN-07** | Abonos, estado pagado y confirmación de entrega | Cada abono reduce el **`saldo pendiente`** del Plan Separe (`saldo pendiente = total apartado - suma de abonos`), cumpliendo `0 < abono <= saldo pendiente`. Al llegar el `saldo pendiente` a `0.00`, el Plan Separe pasa a estado **`PAGADO`** (ya no admite nuevos abonos), **sin descontar todavía el `stock físico` ni liberar el `stock reservado`**. Únicamente cuando se confirma la entrega física al cliente, el apartado pasa a estado **`ENTREGADO`** y se descuentan simultáneamente las unidades apartadas del **`stock físico`** y del **`stock reservado`**. |
| **RN-08** | Cancelación/vencimiento de Plan Separe | En caso de registrarse la cancelación o el vencimiento de un Plan Separe que no haya sido entregado, deberá liberarse el **`stock reservado`** correspondiente para devolver las unidades al `stock disponible`. No se asumen reglas definitivas sobre plazos de vencimiento, roles autorizados para cancelar, condiciones de anulación ni devolución o retención de abonos, quedando todos estos criterios **pendientes de definición** (`PD-01`, `PD-02`, `PD-03`). |
| **RN-09** | Separación de efectivo y transferencias en caja | En la sesión de caja, únicamente los cobros realizados en **`EFECTIVO`** (por ventas y abonos) incrementan el **efectivo esperado en gaveta**. Los cobros por **`TRANSFERENCIA`** se registran y totalizan en un acumulado separado para conciliación, sin sumarse al efectivo físico esperado. |
| **RN-10** | Arqueo físico USD | Al cerrar una caja, el usuario debe ingresar el conteo físico por denominaciones de dólar estadounidense (**USD**: billetes de \$100, \$50, \$20, \$10, \$5, \$1 y monedas de \$1.00, \$0.50, \$0.25, \$0.10, \$0.05, \$0.01). El sistema calcula: `efectivo esperado = monto inicial + ingresos en efectivo - egresos en efectivo (si aplica)` y `diferencia = total contado - efectivo esperado`. |
| **RN-11** | Comprobantes internos PDF | Todo comprobante generado en PDF (venta, abono/liquidación de Plan Separe o cierre de caja) debe incluir un número secuencial interno y la leyenda visible **"COMPROBANTE INTERNO — SIN VALIDEZ TRIBUTARIA SRI"**. |
| **RN-12** | Precisión monetaria | Todos los importes monetarios en USD se procesarán y almacenarán con precisión decimal exacta de dos cifras (`NUMERIC(12,2)` / `BigDecimal`), evitando aritmética de punto flotante. |
| **RN-13** | Entradas, ajustes y bajas por daños | Las entradas de mercancía, correcciones manuales y **bajas por prendas dañadas** son exclusivas del **Encargado de tienda (`ADMINISTRADOR`)** y se registran en la tabla `ajustes_inventario` con cantidad (negativa en caso de daños), motivo, responsable y fecha. **Nunca se contabilizan como ventas** ni se permiten ajustes que reduzcan el `stock físico` por debajo del `stock reservado` actual. |

---

## 3. Requisitos Funcionales (RF)

### 3.1 Módulo de Autenticación y Usuarios

| ID | Requisito | Rol(es) | MoSCoW | Criterios de aceptación verificables |
| :--- | :--- | :--- | :--- | :--- |
| **RF-01** | **Inicio de sesión con JWT:** El sistema debe autenticar al usuario mediante nombre de usuario y contraseña, retornando un token JWT firmado con su identificador y rol asignado. | Todos (público en `/login`) | **Must Have** | 1. Con credenciales válidas y usuario activo, el endpoint responde `200 OK` con JWT válido.<br>2. Con credenciales inválidas o usuario inactivo, responde `401 Unauthorized` sin emitir token.<br>3. El frontend almacena la sesión de forma controlada y redirige según el rol. |
| **RF-02** | **Gestión de usuarios y roles:** El administrador debe poder crear, listar, editar, activar/desactivar usuarios y asignarles el rol `ADMINISTRADOR` o `CAJERO`. | `ADMINISTRADOR` | **Must Have** | 1. El `ADMINISTRADOR` puede crear un usuario con contraseña hasheada, rol único (`ADMINISTRADOR` o `CAJERO`) y estado activo.<br>2. No se permite duplicar el nombre de usuario (responde `409 Conflict`).<br>3. Un usuario desactivado no puede iniciar sesión ni ejecutar operaciones. |
| **RF-03** | **Control de acceso RBAC:** Todas las rutas protegidas de la API y vistas del frontend deben validar el token JWT y los permisos del rol correspondiente. | `ADMINISTRADOR`, `CAJERO` | **Must Have** | 1. Peticiones sin JWT o con token expirado/inválido retornan `401 Unauthorized`.<br>2. Si un `CAJERO` invoca un endpoint exclusivo de `ADMINISTRADOR` (ej. gestión de usuarios o edición de precios), la API retorna `403 Forbidden`.<br>3. La interfaz oculta o bloquea opciones no autorizadas para `CAJERO`. |

### 3.2 Módulo de Catálogo, Variantes y Precios

| ID | Requisito | Rol(es) | MoSCoW | Criterios de aceptación verificables |
| :--- | :--- | :--- | :--- | :--- |
| **RF-04** | **Gestión de categorías y productos base:** El administrador debe poder registrar, consultar, actualizar y desactivar categorías y productos base (nombre, descripción, categoría, estado). | `ADMINISTRADOR` (lectura para `CAJERO`) | **Must Have** | 1. Se crea un producto base asociado a una categoría existente.<br>2. La desactivación lógica impide nuevas ventas del producto sin borrar su historial.<br>3. Tanto `ADMINISTRADOR` como `CAJERO` pueden buscar productos activos por nombre o categoría. |
| **RF-05** | **Gestión de variantes y precios:** El administrador debe poder crear y editar variantes de cada producto con atributos (ej. talla, color), SKU único, stock físico inicial, precio minorista y precio mayorista. | `ADMINISTRADOR` (lectura para `CAJERO`) | **Must Have** | 1. Cada variante requiere SKU único, `precio_minorista > 0`, `precio_mayorista > 0` y `stock_fisico >= 0`.<br>2. Si el SKU ya existe, el sistema rechaza el registro con error claro (`409 Conflict`).<br>3. Los cambios de precio solo aplican a nuevas ventas o nuevos Planes Separe, sin alterar operaciones históricas. |
| **RF-06** | **Visualización de stock físico, reservado y disponible:** El sistema debe mostrar en tiempo real el stock físico, el stock reservado y el stock disponible (`físico - reservado`) por variante. | `ADMINISTRADOR`, `CAJERO` | **Must Have** | 1. En el catálogo y buscador del POS se muestran las tres cifras o al menos `disponible` junto al desglose `físico / reservado`.<br>2. Toda venta, reserva o liberación actualiza inmediatamente el valor de `stock disponible` mostrado en pantalla. |
| **RF-07** | **Entradas de mercancía, ajustes de inventario y bajas por daños:** El Encargado de tienda (`ADMINISTRADOR`) debe poder registrar ingresos de mercadería, ajustes de stock físico y bajas por prendas dañadas en `ajustes_inventario`. | `ADMINISTRADOR` *(Encargado de tienda)* | **Should Have** | 1. El registro almacena variante, `cantidad_ajuste` (positiva en entradas, negativa en bajas por daños), `stock_anterior`, `stock_nuevo`, `motivo`, usuario responsable y `fecha`.<br>2. Las bajas por prendas dañadas **no se contabilizan como ventas** ni afectan caja.<br>3. Nunca permite reducir el `stock físico` por debajo del `stock reservado` actual (no afecta unidades reservadas). |

### 3.3 Módulo de Clientes

| ID | Requisito | Rol(es) | MoSCoW | Criterios de aceptación verificables |
| :--- | :--- | :--- | :--- | :--- |
| **RF-08** | **Registro y búsqueda de clientes:** El sistema debe permitir registrar y buscar clientes por número de identificación (cédula/RUC), nombre o teléfono. | `ADMINISTRADOR`, `CAJERO` | **Must Have** | 1. Se puede crear un cliente con nombre completo, documento de identificación único y teléfono.<br>2. La búsqueda filtra resultados por coincidencia parcial de nombre o documento en menos de 1 segundo.<br>3. Para ventas presenciales de mostrador rápidas se permite asociar un cliente genérico ("Consumidor Final"), mientras que para **Plan Separe** es obligatorio un cliente identificado. |

### 3.4 Módulo de Ventas Presenciales (POS)

| ID | Requisito | Rol(es) | MoSCoW | Criterios de aceptación verificables |
| :--- | :--- | :--- | :--- | :--- |
| **RF-09** | **Registro de venta presencial:** El usuario debe poder armar un carrito seleccionando variantes, cantidades y aplicando precio minorista o mayorista (conforme al criterio comercial que se defina en `PD-05`) para confirmar la venta. | `ADMINISTRADOR`, `CAJERO` | **Must Have** | 1. No permite agregar cantidades superiores al `stock disponible` de la variante.<br>2. Calcula correctamente el subtotal por línea (`cantidad * precio aplicable`) y el total general en USD.<br>3. Al confirmar, persiste la venta con su usuario cajero, descuenta el `stock físico` de forma transaccional y asigna un número de comprobante interno. |
| **RF-10** | **Registro del medio de pago en venta:** Al confirmar una venta presencial, el usuario debe seleccionar el medio de pago (`EFECTIVO` o `TRANSFERENCIA`) y, en caso de efectivo, ingresar el monto recibido para calcular el vuelto. | `ADMINISTRADOR`, `CAJERO` | **Must Have** | 1. Bloquea la confirmación de venta si el usuario no tiene una sesión de caja abierta (`400 Bad Request` / aviso en UI).<br>2. Si el pago es `EFECTIVO` y el monto entregado es menor al total, impide confirmar; si es mayor o igual, muestra el vuelto exacto.<br>3. Si el pago es `TRANSFERENCIA`, registra opcionalmente una referencia/observación y no suma ese valor al efectivo esperado en caja. |
| **RF-11** | **Consulta de historial de ventas:** El sistema debe permitir listar y filtrar ventas realizadas por rango de fechas, cajero, cliente o medio de pago, y ver su detalle. | `ADMINISTRADOR`, `CAJERO` (propio turno o general según rol) | **Should Have** | 1. Muestra fecha/hora, número interno, cliente, cajero, medio de pago y total.<br>2. Permite abrir el detalle de líneas vendidas y reimprimir/descargar el comprobante PDF. |

### 3.5 Módulo de Plan Separe y Abonos

| ID | Requisito | Rol(es) | MoSCoW | Criterios de aceptación verificables |
| :--- | :--- | :--- | :--- | :--- |
| **RF-12** | **Creación de Plan Separe con reserva de stock:** El usuario debe poder crear un Plan Separe asociado a un cliente identificado, seleccionando variantes, precios aplicables (`PD-05`) y registrando un abono inicial conforme a la política mínima que se defina (`PD-04`). | `ADMINISTRADOR`, `CAJERO` | **Must Have** | 1. Requiere cliente registrado (no permite "Consumidor Final").<br>2. Valida que cada variante tenga `stock disponible >= cantidad` y suma dicha cantidad al `stock reservado`, sin modificar el `stock físico`.<br>3. Si se registra un abono inicial `> 0`, exige caja abierta y medio de pago (`EFECTIVO` o `TRANSFERENCIA`), validando el mínimo que defina `PD-04`.<br>4. Calcula `saldo pendiente = total - abono inicial` y establece estado `ACTIVO` (o `PAGADO` si llegara a cubrirse el 100%, manteniendo pendiente la entrega física). |
| **RF-13** | **Registro de abonos parciales:** El usuario debe poder registrar abonos sucesivos sobre un Plan Separe en estado `ACTIVO`, especificando monto y medio de pago (`EFECTIVO` o `TRANSFERENCIA`). | `ADMINISTRADOR`, `CAJERO` | **Must Have** | 1. Requiere sesión de caja abierta y que el Plan Separe esté en estado `ACTIVO`.<br>2. Valida que `0 < monto <= saldo pendiente`.<br>3. Registra el abono con fecha, cajero, medio de pago y actualiza el `saldo pendiente` en la misma transacción.<br>4. Si el `saldo pendiente` llega a `0.00`, el estado cambia a `PAGADO` **sin descontar aún el `stock físico` ni liberar el `stock reservado`**.<br>5. Refleja el ingreso en la sesión de caja diferenciando efectivo de transferencia. |
| **RF-14** | **Confirmación de entrega física del Plan Separe:** Una vez que el Plan Separe está completamente pagado (estado `PAGADO`), el usuario debe poder confirmar la entrega física de la mercadería al cliente para completar el ciclo y rebajar el inventario. | `ADMINISTRADOR`, `CAJERO` | **Must Have** | 1. Solo permite confirmar la entrega si el Plan Separe se encuentra en estado `PAGADO` (`saldo pendiente == 0.00`).<br>2. Registra fecha/hora de entrega y usuario que entrega, cambiando el estado a `ENTREGADO`.<br>3. Únicamente al confirmar esta entrega, descuenta de forma transaccional (ACID) la cantidad apartada tanto de `stock físico` como de `stock reservado` (manteniendo invariable el `stock disponible`). |
| **RF-15** | **Gestión de cancelación o vencimiento de Plan Separe:** El sistema debe contemplar el flujo para cancelar o marcar como vencido un Plan Separe no entregado, liberando el stock reservado y aplicando las políticas comerciales que se definan. | Por definir (`ADMINISTRADOR` / `CAJERO` según `PD-02`) | **Should Have** | 1. No permite ejecutar este flujo sobre apartados en estado `ENTREGADO`.<br>2. Reduce el `stock reservado` de todas las variantes del apartado en la cantidad apartada, restaurando el `stock disponible` sin alterar el `stock físico`.<br>3. Las reglas definitivas de autorización (`PD-02`), plazo de vencimiento (`PD-01`) y tratamiento de abonos o devoluciones (`PD-03`) no se asumen aquí y se implementarán según confirmación comercial. |
| **RF-16** | **Consulta de Planes Separe:** El sistema debe permitir buscar Planes Separe por cliente, número interno o estado (`ACTIVO`, `PAGADO`, `ENTREGADO`, `CANCELADO`, `VENCIDO`), mostrando historial de abonos, saldo pendiente y estado de entrega. | `ADMINISTRADOR`, `CAJERO` | **Should Have** | 1. Muestra tabla filtrable con total, monto abonado, saldo pendiente y estado de pago/entrega.<br>2. Al seleccionar un Plan Separe, se listan todas sus variantes reservadas, el estado de entrega física y cada abono con fecha, cajero y medio de pago. |

### 3.6 Módulo de Control de Caja y Arqueo USD

| ID | Requisito | Rol(es) | MoSCoW | Criterios de aceptación verificables |
| :--- | :--- | :--- | :--- | :--- |
| **RF-17** | **Apertura de caja:** El usuario debe poder abrir una sesión de caja indicando el monto inicial en efectivo USD antes de registrar ventas o abonos. | `ADMINISTRADOR`, `CAJERO` | **Must Have** | 1. Impide abrir una nueva caja si ya existe una sesión `ABIERTA` para ese usuario o caja local.<br>2. Requiere `monto inicial >= 0.00` en USD.<br>3. Registra fecha/hora de apertura, usuario responsable y estado `ABIERTA`. |
| **RF-18** | **Control diferenciado de ingresos en caja:** Toda venta presencial y todo abono de Plan Separe deben asociarse a la sesión de caja abierta, diferenciando montos en `EFECTIVO` y montos por `TRANSFERENCIA`. | `ADMINISTRADOR`, `CAJERO` | **Must Have** | 1. En el resumen en vivo de la sesión de caja se visualizan por separado: monto inicial, total cobrado en efectivo (ventas + abonos), total cobrado por transferencias (ventas + abonos) y **efectivo esperado en gaveta**. |
| **RF-19** | **Registro de egresos menores de efectivo:** El sistema podrá permitir registrar salidas menores de efectivo de caja (ej. pago de insumos o cambio) con descripción obligatoria. | `ADMINISTRADOR` | **Could Have** | 1. Solo permitido con caja `ABIERTA` y monto `> 0` menor o igual al efectivo esperado.<br>2. Resta del efectivo esperado en gaveta al momento del arqueo. |
| **RF-20** | **Cierre de caja y arqueo físico por denominaciones USD:** Al cerrar la sesión de caja, el usuario debe registrar la cantidad de billetes y monedas por denominación USD, calculando el sistema el total contado, el efectivo esperado, la diferencia y el resumen de transferencias. | `ADMINISTRADOR`, `CAJERO` | **Must Have** | 1. Presenta la grilla de denominaciones USD (billetes: \$100, \$50, \$20, \$10, \$5, \$1; monedas: \$1.00, \$0.50, \$0.25, \$0.10, \$0.05, \$0.01) con cantidades enteras `>= 0`.<br>2. Calcula automáticamente `total_contado_efectivo = sum(denominacion * cantidad)`.<br>3. Calcula `diferencia = total_contado_efectivo - efectivo_esperado` (indicando cuadre exacto, sobrante o faltante).<br>4. Muestra en bloque separado el total recibido por `TRANSFERENCIA` (no incluido en el arqueo físico de efectivo).<br>5. Cambia la sesión a estado `CERRADA` impidiendo nuevas operaciones sobre ella. |

### 3.7 Módulo de Comprobantes Internos PDF y Reportes

| ID | Requisito | Rol(es) | MoSCoW | Criterios de aceptación verificables |
| :--- | :--- | :--- | :--- | :--- |
| **RF-21** | **Comprobante interno PDF de venta presencial:** El sistema debe generar y permitir descargar/imprimir un PDF interno tras registrar una venta. | `ADMINISTRADOR`, `CAJERO` | **Must Have** | 1. El PDF incluye datos básicos del comercio, número interno, fecha/hora, cajero, cliente, detalle de variantes (SKU, cantidad, modalidad minorista/mayorista, precio unitario, subtotal), total USD, medio de pago y la leyenda **"COMPROBANTE INTERNO — SIN VALIDEZ TRIBUTARIA SRI"**. |
| **RF-22** | **Comprobante interno PDF de Plan Separe / abono / entrega:** El sistema debe generar un PDF interno al crear un Plan Separe, al registrar cada abono (incluyendo pago total) y al confirmar la entrega física. | `ADMINISTRADOR`, `CAJERO` | **Must Have** | 1. El PDF muestra cliente, productos/variantes apartadas, valor total, monto del abono actual (si aplica), medio de pago, total abonado acumulado, saldo pendiente, estado (`ACTIVO`, `PAGADO` o `ENTREGADO`) y leyenda no tributaria. |
| **RF-23** | **Reporte PDF de cierre y arqueo de caja:** Al cerrar la caja, el sistema debe generar un PDF con el resumen del turno y el desglose del arqueo por denominaciones USD. | `ADMINISTRADOR`, `CAJERO` | **Must Have** | 1. El PDF detalla usuario, apertura/cierre, monto inicial, ingresos en efectivo, egresos (si existieran), efectivo esperado, desglose por cada denominación USD contada, total contado, diferencia y total separado de transferencias. |
| **RF-24** | **Resumen operativo diario:** El administrador podrá consultar en pantalla totales diarios de ventas, abonos y productos más vendidos por rango de fechas. | `ADMINISTRADOR` | **Could Have** | 1. Muestra totales discriminados por medio de pago (`EFECTIVO` vs. `TRANSFERENCIA`) y modalidad (`MINORISTA` vs. `MAYORISTA`) sin salir del entorno local. |

---

## 4. Requisitos No Funcionales (RNF)

| ID | Categoría | Requisito | MoSCoW | Criterios de aceptación verificables |
| :--- | :--- | :--- | :--- | :--- |
| **RNF-01** | **Seguridad (JWT/RBAC)** | El backend (Spring Boot 4.2 + Spring Security) debe proteger todos los endpoints (excepto login y healthcheck) mediante tokens JWT firmados (HMAC-SHA256 o equivalente), contraseñas almacenadas con `BCrypt` y autorización por rol (`ADMINISTRADOR`, `CAJERO`). | **Must Have** | 1. Ninguna contraseña se guarda ni se registra en logs en texto plano.<br>2. La clave secreta JWT se inyecta mediante variable de entorno en Docker Compose.<br>3. Pruebas automatizadas verifican respuestas `401` sin token y `403` ante rol insuficiente. |
| **RNF-02** | **Integridad transaccional (PostgreSQL)** | Toda operación que modifique inventario, Plan Separe, abonos o caja debe ejecutarse dentro de transacciones ACID en PostgreSQL (`@Transactional`) con control de concurrencia sobre las filas de variantes. | **Must Have** | 1. Se utiliza bloqueo pesimista (`SELECT ... FOR UPDATE` / `@Lock(PESSIMISTIC_WRITE)`) o control equivalente al modificar stock para evitar sobreventa o reserva simultánea.<br>2. Ante cualquier fallo intermedio (ej. error al registrar pago o movimiento de caja), se realiza *rollback* completo sin dejar stock inconsistente. |
| **RNF-03** | **Despliegue dockerizado local/LAN** | El sistema completo debe ejecutarse mediante un único comando `docker compose up` orquestando los contenedores de `frontend`, `backend` y `postgres`, con persistencia en volumen Docker. | **Must Have** | 1. Al reiniciar los contenedores (`docker compose down` sin `-v` y `up`), todos los datos de PostgreSQL permanecen intactos.<br>2. El sistema es accesible desde el navegador en `localhost` y desde otros equipos de la misma red local (LAN) apuntando a la IP del host. |
| **RNF-04** | **Integridad de esquema de BD** | La creación y evolución de tablas en PostgreSQL debe gestionarse mediante scripts reproducibles o herramienta de migración (ej. Flyway) con restricciones `CHECK`, `UNIQUE` y `FOREIGN KEY`. | **Must Have** | 1. La base de datos impone restricciones a nivel de motor para evitar `stock_fisico < 0`, `stock_reservado < 0` y `stock_reservado > stock_fisico`. |
| **RNF-05** | **Rendimiento en entorno local** | Las operaciones transaccionales del POS (búsqueda de variantes, registro de venta y abonos) deben responder en menos de 1 segundo en red local; la generación de comprobantes PDF debe completarse en menos de 3 segundos. | **Should Have** | 1. Medición sobre base de datos local con al menos 500 variantes registradas confirma tiempos dentro de los umbrales definidos. |
| **RNF-06** | **Usabilidad y experiencia en mostrador** | La interfaz web en React + TypeScript debe estar completamente en español, usar tipado estricto, mostrar mensajes de error comprensibles para el cajero y adaptarse a pantallas de escritorio estándar (1366x768 y 1920x1080). | **Should Have** | 1. Todos los formularios validan campos obligatorios y formatos numéricos antes del envío.<br>2. El flujo de venta presencial no presenta desbordamientos horizontales en resolución 1366x768. |
| **RNF-07** | **Mantenibilidad y pruebas** | El backend en Java 21 debe seguir una arquitectura limpia en capas (controlador, servicio, repositorio) e incluir pruebas unitarias/integración para las reglas críticas de inventario, Plan Separe y arqueo USD. | **Should Have** | 1. Existen pruebas automatizadas que validan: `stock disponible = físico - reservado`, reserva/abonos/entrega de Plan Separe y cuadre de arqueo USD separando transferencias. |
| **RNF-08** | **Respaldo de información** | Debe documentarse un procedimiento sencillo de respaldo y restauración de la base de datos PostgreSQL usando utilidades estándar (`pg_dump` / `psql`) sobre el contenedor. | **Could Have** | 1. Se incluye script o guía verificada en `database/` o `docs/` que genera un respaldo `.sql` restaurable sin errores. |

---

## 5. Matriz de Priorización MoSCoW

| Categoría MoSCoW | Elementos incluidos |
| :--- | :--- |
| **Must Have** *(Indispensable para entrega en 8 semanas)* | `RF-01`, `RF-02`, `RF-03`, `RF-04`, `RF-05`, `RF-06`, `RF-08`, `RF-09`, `RF-10`, `RF-12`, `RF-13`, `RF-14`, `RF-17`, `RF-18`, `RF-20`, `RF-21`, `RF-22`, `RF-23`, `RNF-01`, `RNF-02`, `RNF-03`, `RNF-04`. |
| **Should Have** *(Alta prioridad, viable dentro del cronograma)* | `RF-07`, `RF-11`, `RF-15`, `RF-16`, `RNF-05`, `RNF-06`, `RNF-07`. |
| **Could Have** *(Deseable si el avance lo permite sin comprometer entregas)* | `RF-19` (egresos menores de caja), `RF-24` (resumen operativo diario), `RNF-08` (script/guía de respaldo). |
| **Won't Have** *(Excluido explícitamente del proyecto)* | Facturación electrónica SRI (XML/RIDE/firma `.p12`), tienda e-commerce, pasarelas de pago o datáfonos integrados, operación multisucursal, contabilidad general y nómina. |

---

## 6. Decisiones comerciales pendientes de definición

Con el fin de no asumir reglas de negocio no confirmadas por el comercio ni por la tutoría académica, los siguientes aspectos quedan identificados como **pendientes de definición** previo a su codificación o parametrización final:

| ID | Tema pendiente | Opciones a definir | Impacto técnico |
| :--- | :--- | :--- | :--- |
| **PD-01** | **Plazo de vencimiento del Plan Separe** | Definir número máximo de días calendario (ej. 15, 30 o 45 días) o fecha límite personalizada al crear el apartado. | Campo `fecha_vencimiento` y alerta o cambio a estado `VENCIDO`. |
| **PD-02** | **Política de cancelación de Plan Separe** | Definir quién autoriza la cancelación (solo `ADMINISTRADOR` o también `CAJERO`) y en qué condiciones procede. | Permisos RBAC en `RF-15` y registro de motivo obligatorio. |
| **PD-03** | **Devolución o retención de abonos** | Definir si ante cancelación o vencimiento se devuelve el 100% de los abonos al cliente, se retiene un porcentaje administrativo o se convierte en saldo a favor en tienda. | Impacto en egresos de caja y generación de comprobante de cancelación/devolución. |
| **PD-04** | **Abono inicial mínimo en Plan Separe** | Definir si se exige un porcentaje mínimo inicial, un monto mínimo fijo o si es opcional al crear el apartado. | Regla de validación en `RF-12` y `RN-06`. |
| **PD-05** | **Criterio de precio mayorista en POS** | Definir si el precio mayorista se selecciona manualmente por el usuario en mostrador, si se activa automáticamente a partir de una cantidad mínima o si combina reglas por producto/venta. | Lógica de selección en `RF-09`, `RF-12` y `RN-03`. |
| **PD-06** | **Pagos mixtos en una misma operación** | Confirmar si una venta o abono siempre usa un único medio (`EFECTIVO` o `TRANSFERENCIA`) o si requiere dividir un mismo cobro entre ambos medios. | Estructura de la tabla de pagos por venta/abono. |

