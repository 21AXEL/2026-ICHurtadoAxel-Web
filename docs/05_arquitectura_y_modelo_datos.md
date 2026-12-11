# Documento 05: Arquitectura del Sistema y Modelo Conceptual de Datos

**Proyecto:** ComercialPOS — Sistema Web de Punto de Venta (POS)  
**Institución:** Pontificia Universidad Católica del Ecuador Sede Esmeraldas (PUCE Esmeraldas)  
**Modalidad:** Trabajo de Fin de Titulación (Autoría individual)  
**Duración planificada:** 8 semanas  
**Documentos base:** `docs/01_objetivos.md`, `docs/02_requisitos.md`, `docs/03_casos_de_uso.md` y `docs/04_stack_tecnologico.md`  

---

## 1. Alcance del documento

Este documento describe la arquitectura lógica, de despliegue y de componentes de **ComercialPOS**, el flujo transaccional de sus operaciones críticas, el manejo centralizado de errores, la estrategia de control de concurrencia en **PostgreSQL** y el **modelo entidad-relación conceptual**.

*(Nota: El diccionario físico de tablas, tipos SQL exactos, restricciones DDL e índices de PostgreSQL corresponden al **Documento 06**).*

---

## 2. Diagramas de Arquitectura

### 2.1 Arquitectura Cliente-Servidor

La aplicación sigue una arquitectura cliente-servidor desacoplada con un único punto de entrada HTTP hacia la red local (`Nginx`), el cual sirve el cliente SPA (`React + TypeScript`) y actúa como proxy inverso hacia el backend REST (`Java 21 + Spring Boot 4.2`):

```mermaid
flowchart LR
    CLI["Navegador Web (PC Caja / Admin en LAN)"]
    NGINX["Nginx (Servidor estatico + Proxy inverso)"]
    SPA["Cliente SPA (React + TypeScript + Vite)"]
    API["API REST (Spring Boot 4.2 + Spring Security JWT)"]
    PDF["Motor de Generacion PDF Interno"]
    DB[("PostgreSQL (ACID)")]

    CLI -- "HTTP (HTTPS recomendado en produccion)" --> NGINX
    NGINX -- "Entrega HTML/JS/CSS" --> SPA
    SPA -- "Peticiones /api/* con Bearer JWT" --> NGINX
    NGINX -- "Proxy interno /api/*" --> API
    API -- "Genera comprobantes internos" --> PDF
    API -- "JPA / Transacciones JDBC" --> DB
```

### 2.2 Arquitectura de Despliegue con Docker Compose (3 Contenedores)

El entorno se empaqueta en exactamente **tres contenedores** comunicados mediante una red Docker interna, con almacenamiento persistente para PostgreSQL:

```mermaid
flowchart TB
    HOST["Equipos en PC Local o Red LAN"]

    subgraph DC["Docker Compose — Red Interna (comercialpos-net)"]
        subgraph C1["Contenedor: frontend"]
            NG["Nginx (Puerto 80 expuesto al host)"]
            DIST["Build estatico React + Vite"]
            NG --- DIST
        end

        subgraph C2["Contenedor: backend"]
            SB["Spring Boot 4.2 (Java 21, Puerto interno 8080)"]
        end

        subgraph C3["Contenedor: postgres"]
            PG["PostgreSQL (Puerto interno 5432)"]
            VOL[("Volumen Docker: pgdata")]
            PG --- VOL
        end

        NG -- "Proxy /api -> http://backend:8080" --> SB
        SB -- "JDBC -> postgres:5432 (Variables de entorno)" --> PG
    end

    HOST -- "Puerto HTTP del host" --> NG
```

### 2.3 Arquitectura Interna por Capas (Spring Boot 4.2)

El backend se organiza en una arquitectura por capas pragmática (evitando sobreingeniería) con separación estricta entre seguridad, exposición HTTP, lógica transaccional y acceso a datos:

```mermaid
flowchart TD
    REQ["Peticion HTTP (/api/*)"] --> FILT["JwtAuthenticationFilter (Valida firma JWT + Estado ACTIVO en BD)"]
    FILT --> RBAC["Spring Security RBAC (ADMINISTRADOR / ENCARGADO_INVENTARIO / CAJERO)"]
    RBAC --> CTRL["Capa Controller (@RestController + Validacion DTO)"]
    CTRL --> SERV["Capa Service (@Transactional + Reglas de Negocio)"]
    SERV --> PDF["Componente PDF (Comprobantes internos no SRI)"]
    SERV --> REPO["Capa Repository (Spring Data JPA + @Lock PESSIMISTIC_WRITE)"]
    REPO --> ENT["Capa Entity (Entidades de Dominio JPA)"]
    ENT --> DB[("PostgreSQL")]

    CTRL -. "Excepcion" .-> ADV["GlobalExceptionHandler (@RestControllerAdvice)"]
    SERV -. "Excepcion de negocio / concurrencia" .-> ADV
    FILT -. "401 / 403" .-> SECERR["AuthenticationEntryPoint / AccessDeniedHandler"]
```

---

## 3. Responsabilidades y dependencias entre capas

La dependencia fluye de arriba hacia abajo (`Controller → Service → Repository → Entity`), prohibiendo saltos directos de `Controller` a `Repository` y evitando exponer entidades JPA directamente en las respuestas HTTP:

| Capa | Responsabilidad principal | Depende de | Prohibiciones arquitectónicas |
| :--- | :--- | :--- | :--- |
| **Security (`JwtFilter` / RBAC)** | Validar firma/expiración del JWT, **verificar en BD que el usuario siga `ACTIVO`**, cargar contexto de seguridad y exigir rol (`ADMINISTRADOR`, `ENCARGADO_INVENTARIO` o `CAJERO`). | `UsuarioRepository` (o servicio de lectura de usuario), configuración JWT. | No contiene lógica comercial de ventas, stock ni caja. |
| **Controller (`@RestController`)** | Recibir DTOs de entrada, aplicar validaciones sintácticas (`@Valid`), delegar al `Service`, devolver códigos HTTP semánticos (`200`, `201`, `200 PDF`) y DTOs de salida. | `Service`, DTOs. | No invoca `Repository` directamente, no abre transacciones ni calcula reglas de negocio. |
| **Service (`@Service`)** | Ejecutar la lógica de negocio dentro de límites `@Transactional`, calcular en `BigDecimal`, validar reglas (`stock disponible = físico - reservado`, flujo `ACTIVO → PAGADO → ENTREGADO`, separación `EFECTIVO`/`TRANSFERENCIA`), invocar bloqueos pesimistas y generar PDFs. | `Repository`, `PdfService`, otros `Service` de dominio si aplica. | No manipula objetos HTTP (`HttpServletRequest` / `ResponseEntity`). |
| **Repository (`JpaRepository`)** | Ejecutar consultas SQL/JPQL y proveer métodos con `@Lock(LockModeType.PESSIMISTIC_WRITE)` sobre filas críticas (`Variante`, `PlanSepare`, `SesionCaja`). | `Entity`, Spring Data JPA. | No contiene reglas de negocio ni lógica de presentación. |
| **Entity (`@Entity`)** | Representar el estado persistente del dominio, relaciones JPA y cálculos auxiliares propios del modelo (ej. `getStockDisponible()`). | Ninguna capa superior. | No conoce controladores, servicios ni detalles de serialización HTTP. |

---

## 4. Manejo centralizado de excepciones

El backend implementa un manejador global mediante **`@RestControllerAdvice`** (`GlobalExceptionHandler`) junto con manejadores de Spring Security para devolver respuestas JSON homogéneas sin filtrar trazas internas (*stack traces*) al cliente:

```json
{
  "timestamp": "2026-12-06T10:30:00-05:00",
  "status": 409,
  "error": "CONFLICT",
  "message": "Stock disponible insuficiente para la variante SKU-001.",
  "path": "/api/ventas"
}
```

| Código HTTP | Excepción / Causa típica | Ejemplos en ComercialPOS |
| :--- | :--- | :--- |
| **`400 Bad Request`** | `MethodArgumentNotValidException` / `BusinessValidationException` | Monto `<= 0`, abono mayor al saldo pendiente, denominaciones negativas, venta sin caja abierta, monto en efectivo menor al total. |
| **`401 Unauthorized`** | `AuthenticationException` / JWT inválido, expirado o **usuario desactivado** | Credenciales erróneas en login, token expirado o usuario desactivado por el administrador aunque su JWT no haya vencido. |
| **`403 Forbidden`** | `AccessDeniedException` | `CAJERO` intentando modificar productos/precios o inventario manualmente, o `ENCARGADO_INVENTARIO` intentando crear productos, editar precios, operar ventas/caja o acceder a empleados/analíticas/metas. |
| **`404 Not Found`** | `ResourceNotFoundException` | Producto, variante, cliente, Plan Separe o sesión de caja inexistente. |
| **`409 Conflict`** | `BusinessConflictException` / `DataIntegrityViolationException` / bloqueo de concurrencia | SKU o cédula duplicada, stock disponible insuficiente al confirmar, caja ya abierta/cerrada, intento de abonar Plan Separe en estado `PAGADO` o entregar uno en `ACTIVO`. |
| **`500 Internal Server Error`** | `Exception` no controlada | Error inesperado de infraestructura o generación PDF (registrado en logs internos del servidor, mensaje genérico al usuario). |

---

## 5. Diagramas de secuencia de procesos críticos

### 5.1 Login y verificación de usuario activo (JWT)

```mermaid
sequenceDiagram
    actor U as Usuario (Gerente / Inventario / Cajero)
    participant UI as React SPA
    participant NG as Nginx (/api)
    participant AC as AuthController
    participant AS as AuthService
    participant UR as UsuarioRepository
    participant DB as PostgreSQL

    U->>UI: Ingresa usuario y contrasena
    UI->>NG: POST /api/auth/login
    NG->>AC: Reenvia peticion
    AC->>AS: autenticar(credenciales)
    AS->>UR: findByUsername(username)
    UR->>DB: SELECT usuario
    DB-->>UR: Registro usuario (hash BCrypt, rol, activo)
    alt Usuario no existe, clave invalida o activo = false
        AS-->>AC: Lanza UnauthorizedException
        AC-->>UI: 401 Unauthorized
    else Usuario activo y clave valida
        AS-->>AC: Genera JWT firmado (id, username, rol, exp)
        AC-->>UI: 200 OK (JWT + perfil)
    end
    Note over UI,DB: En peticiones posteriores, JwtFilter revalida en BD que activo = true aunque el JWT siga vigente.
```

### 5.2 Venta presencial con bloqueo de inventario y comprobante PDF

```mermaid
sequenceDiagram
    actor C as Cajero / Admin
    participant UI as React POS
    participant VC as VentaController
    participant VS as VentaService (@Transactional)
    participant CR as CajaRepository
    participant VR as VarianteRepository
    participant PDF as PdfService
    participant DB as PostgreSQL

    C->>UI: Confirma carrito, tarifa autorizada y medio pago
    UI->>VC: POST /api/ventas (Bearer JWT)
    VC->>VS: registrarVenta(dto, usuarioId)
    VS->>CR: findCajaAbiertaByUsuarioForUpdate(usuarioId)
    CR->>DB: SELECT ... FOR UPDATE sesion_caja
    alt Sin caja abierta
        VS-->>VC: BusinessValidationException (400)
    else Caja ABIERTA
        VS->>VR: findAllByIdInOrderForUpdate(varianteIdsOrdenados)
        VR->>DB: SELECT ... FOR UPDATE variante_producto
        VS->>VS: Verifica stock_disponible = stock_fisico - stock_reservado >= cantidad
        alt Stock disponible insuficiente
            VS-->>VC: BusinessConflictException (409) + Rollback
        else Stock suficiente
            VS->>DB: UPDATE stock_fisico = stock_fisico - cantidad
            VS->>DB: INSERT venta, detalle_venta, movimiento_caja (EFECTIVO o TRANSFERENCIA)
            VS-->>VC: VentaDTO confirmada (201 Created)
        end
    end
    C->>UI: Solicita comprobante
    UI->>VC: GET /api/ventas/{id}/pdf
    VC->>PDF: generarComprobanteVenta(id)
    PDF-->>UI: application/pdf (Comprobante interno sin validez SRI)
```

### 5.3 Creación de Plan Separe (Reserva sin descontar stock físico)

```mermaid
sequenceDiagram
    actor C as Cajero / Admin
    participant UI as React Plan Separe
    participant PC as PlanSepareController
    participant PS as PlanSepareService (@Transactional)
    participant VR as VarianteRepository
    participant DB as PostgreSQL

    C->>UI: Selecciona cliente identificado, variantes y abono inicial
    UI->>PC: POST /api/planes-separe (Bearer JWT)
    PC->>PS: crearPlanSepare(dto, usuarioId)
    alt abono_inicial > 0
        PS->>DB: SELECT ... FOR UPDATE sesion_caja (exige ABIERTA)
    end
    PS->>VR: findAllByIdInOrderForUpdate(varianteIdsOrdenados)
    VR->>DB: SELECT ... FOR UPDATE variante_producto
    PS->>PS: Valida stock_disponible >= cantidad
    alt Stock insuficiente o cliente invalido
        PS-->>PC: Error 400 / 409 + Rollback
    else Valido
        PS->>DB: UPDATE stock_reservado = stock_reservado + cantidad (stock_fisico intacto)
        PS->>DB: INSERT plan_separe (estado ACTIVO o PAGADO si abono = 100%)
        opt abono_inicial > 0
            PS->>DB: INSERT abono_plan_separe + movimiento_caja (EFECTIVO o TRANSFERENCIA)
        end
        PS-->>PC: 201 Created (PlanSepareDTO)
    end
```

### 5.4 Registro de abono parcial de Plan Separe (`ACTIVO → PAGADO`)

```mermaid
sequenceDiagram
    actor C as Cajero / Admin
    participant UI as React Plan Separe
    participant PC as PlanSepareController
    participant PS as PlanSepareService (@Transactional)
    participant DB as PostgreSQL

    C->>UI: Ingresa monto de abono y medio (EFECTIVO / TRANSFERENCIA)
    UI->>PC: POST /api/planes-separe/{id}/abonos
    PC->>PS: registrarAbono(planId, dto, usuarioId)
    PS->>DB: SELECT ... FOR UPDATE sesion_caja (valida ABIERTA)
    PS->>DB: SELECT ... FOR UPDATE plan_separe WHERE id = planId
    PS->>PS: Valida estado == ACTIVO y 0 < monto <= saldo_pendiente
    alt Estado invalido o monto excede saldo
        PS-->>PC: Error 400 / 409 + Rollback
    else Valido
        PS->>DB: INSERT abono_plan_separe + movimiento_caja (separa EFECTIVO / TRANSFERENCIA)
        PS->>PS: nuevo_saldo = saldo_pendiente - monto
        alt nuevo_saldo == 0.00
            PS->>DB: UPDATE plan_separe SET saldo = 0.00, estado = 'PAGADO'
            Note over PS,DB: stock_fisico y stock_reservado NO se modifican aun.
        else nuevo_saldo > 0.00
            PS->>DB: UPDATE plan_separe SET saldo = nuevo_saldo (sigue ACTIVO)
        end
        PS-->>PC: 200 OK (PlanSepare actualizado + habilita PDF abono)
    end
```

### 5.5 Confirmación de entrega física (`PAGADO → ENTREGADO`)

```mermaid
sequenceDiagram
    actor C as Cajero / Admin
    participant UI as React Plan Separe
    participant PC as PlanSepareController
    participant PS as PlanSepareService (@Transactional)
    participant DB as PostgreSQL

    C->>UI: Confirma entrega fisica de mercaderia al cliente
    UI->>PC: POST /api/planes-separe/{id}/entregar
    PC->>PS: confirmarEntrega(planId, usuarioId)
    PS->>DB: SELECT ... FOR UPDATE plan_separe
    PS->>PS: Valida estado == PAGADO y saldo_pendiente == 0.00
    alt Estado distinto de PAGADO
        PS-->>PC: 409 Conflict + Rollback
    else Estado PAGADO
        PS->>DB: SELECT ... FOR UPDATE variantes del apartado (ordenadas por ID)
        PS->>DB: UPDATE variante SET stock_fisico = stock_fisico - qty, stock_reservado = stock_reservado - qty
        PS->>DB: UPDATE plan_separe SET estado = 'ENTREGADO', fecha_entrega, usuario_entrega
        PS-->>PC: 200 OK (Estado ENTREGADO + habilita PDF entrega)
    end
```

### 5.6 Cierre y arqueo físico de caja por denominaciones USD

```mermaid
sequenceDiagram
    actor C as Cajero / Admin
    participant UI as React Control de Caja
    participant CC as CajaController
    participant CS as CajaService (@Transactional)
    participant PDF as PdfService
    participant DB as PostgreSQL

    C->>UI: Ingresa cantidades de billetes y monedas USD
    UI->>CC: POST /api/caja/{id}/cerrar (lista denominaciones)
    CC->>CS: cerrarCaja(cajaId, dto, usuarioId)
    CS->>DB: SELECT ... FOR UPDATE sesion_caja
    CS->>CS: Valida estado == ABIERTA y propietario/permiso
    CS->>DB: Suma movimientos EFECTIVO vs TRANSFERENCIA de la sesion
    CS->>CS: efectivo_esperado = monto_inicial + ingresos_efectivo - egresos_efectivo
    CS->>CS: total_contado = sum(denominacion * cantidad) en BigDecimal
    CS->>CS: diferencia = total_contado - efectivo_esperado
    Note over CS: total_transferencias se guarda por separado y NO entra al arqueo fisico.
    CS->>DB: INSERT arqueo_denominacion + UPDATE sesion_caja SET estado = 'CERRADA'
    CS-->>CC: 200 OK (ResumenCierreDTO)
    UI->>CC: GET /api/caja/{id}/cierre-pdf
    CC->>PDF: generarReporteCierre(id)
    PDF-->>UI: application/pdf (Arqueo USD + bloque separado de transferencias)
```

---

## 6. Transacciones ACID y control de concurrencia

Dado que el sistema puede operar con múltiples pestañas o equipos en la red local (LAN) accediendo simultáneamente a PostgreSQL, la consistencia del inventario y de los saldos se protege mediante **transacciones ACID (`@Transactional`)** combinadas con **bloqueos pesimistas a nivel de fila** (`SELECT ... FOR UPDATE` / `@Lock(LockModeType.PESSIMISTIC_WRITE)`):

1. **Prevención de sobreventa:** Cuando dos cajeros intentan vender las últimas unidades de una misma variante al mismo tiempo, la primera transacción adquiere el bloqueo exclusivo sobre la fila de `variante_producto` hasta hacer `commit`. La segunda transacción espera la liberación del bloqueo y lee el `stock_fisico` ya descontado, rechazando la venta con `409 Conflict` si el `stock disponible` resultó insuficiente.
2. **Prevención de doble reserva y cruce venta/Plan Separe:** Tanto la venta presencial (`CU-07`) como la creación de Plan Separe (`CU-09`) bloquean la fila de `variante_producto` y evalúan `stock_fisico - stock_reservado >= cantidad`. Así se impide vender unidades recién reservadas o reservar dos veces la misma existencia física.
3. **Ordenamiento consistente de bloqueos (prevención global de interbloqueos / *deadlocks*):** Todas las transacciones de ComercialPOS deben adquirir sus bloqueos pesimistas siguiendo estrictamente la misma **jerarquía global acíclica**:
   1. **`SESION_CAJA`** *(Nivel 1, cuando la operación registra movimiento o cierre de caja)*.
   2. **`PLAN_SEPARE`** *(Nivel 2, cuando la operación modifica un apartado existente en abono, entrega o cancelación)*.
   3. **`VARIANTE_PRODUCTO`** *(Nivel 3, ordenadas siempre de forma ascendente por su identificador `id ASC`)*.
   Al respetarse este orden único en todos los servicios (`Venta`, `Crear Plan Separe`, `Abono`, `Entrega` y `Cierre de caja`) —sin adquirir nunca un nivel superior después de uno inferior ni bloquear variantes en orden arbitrario— se elimina la posibilidad de espera circular entre operaciones concurrentes.
4. **Prevención de abonos concurrentes y doble entrega:** Las operaciones de abono (`CU-10`) y entrega (`CU-11`) adquieren bloqueo pesimista sobre la fila de `plan_separe`. Si dos peticiones llegan casi al mismo tiempo, la segunda lee el `saldo_pendiente` o `estado` ya actualizado (`PAGADO` o `ENTREGADO`), impidiendo superar el 100% del monto o descontar dos veces el `stock físico`.
5. **Defensa en profundidad en PostgreSQL:** Además del bloqueo en JPA, el esquema relacional en PostgreSQL refuerza los invariantes con restricciones `CHECK` (`stock_fisico >= 0`, `stock_reservado >= 0`, `stock_reservado <= stock_fisico`, `saldo_pendiente >= 0`) para que ninguna anomalía pueda violar la integridad de datos.

---

## 7. Modelo Entidad-Relación Conceptual

El siguiente diagrama representa las entidades conceptuales del dominio, sus relaciones y atributos clave (expresados en tipos conceptuales independientes del DDL físico que se formalizará en el Documento 06).

Reglas conceptuales clave del modelo:
- **Creación vs. comercialización de productos:** Un `PRODUCTO` puede crearse inicialmente sin variantes (`0..N`) durante su registro en catálogo, pero **solo puede comercializarse** (en `VENTA` o `PLAN_SEPARE`) a través de una `VARIANTE_PRODUCTO` activa con SKU, precios y stock válido.
- **Trazabilidad entre caja, ventas y abonos:** Todo cobro generado por una `VENTA` o por un `ABONO_PLAN_SEPARE` produce un `MOVIMIENTO_CAJA` vinculado directamente a la `SESION_CAJA` activa y a la operación origen (`VENTA` o `ABONO_PLAN_SEPARE`), discriminando explícitamente el `medio_pago` (`EFECTIVO` o `TRANSFERENCIA`) para garantizar auditoría bidireccional y conciliación exacta en el arqueo físico USD.
- **Analíticas gerenciales y metas mensuales (sin doble contabilización):** El panel del **Gerente/Dueño (`ADMINISTRADOR`)** agrega ingresos brutos de `VENTA` (nunca presentados como ganancias netas), separa el recaudo de `ABONO_PLAN_SEPARE` para evitar doble contabilización, consulta pérdidas por productos dañados en `AJUSTE_INVENTARIO` (no contabilizadas como ventas) y calcula el porcentaje de cumplimiento frente a `META_MENSUAL`.

```mermaid
erDiagram
    USUARIO {
        identificador id
        texto username
        texto nombre_completo
        texto rol
        booleano activo
    }

    CATEGORIA {
        identificador id
        texto nombre
        booleano activa
    }

    PRODUCTO {
        identificador id
        texto nombre
        texto descripcion
        booleano activo
    }

    VARIANTE_PRODUCTO {
        identificador id
        texto sku
        texto talla_color_atributo
        decimal precio_minorista
        decimal precio_mayorista
        entero stock_fisico
        entero stock_reservado
        booleano activo
    }

    AJUSTE_INVENTARIO {
        identificador id
        entero cantidad_ajuste
        texto motivo
        fecha_hora fecha
    }

    CLIENTE {
        identificador id
        texto identificacion
        texto nombre_completo
        texto telefono
        booleano consumidor_final
    }

    SESION_CAJA {
        identificador id
        fecha_hora fecha_apertura
        fecha_hora fecha_cierre
        decimal monto_inicial
        decimal efectivo_esperado
        decimal total_contado_efectivo
        decimal diferencia_efectivo
        decimal total_transferencias
        texto estado
    }

    ARQUEO_DENOMINACION {
        identificador id
        decimal valor_denominacion_usd
        texto tipo_moneda
        entero cantidad
        decimal subtotal
    }

    MOVIMIENTO_CAJA {
        identificador id
        texto tipo_movimiento
        texto origen
        texto medio_pago
        decimal monto
        texto descripcion
        fecha_hora fecha
    }

    VENTA {
        identificador id
        texto numero_comprobante
        fecha_hora fecha
        decimal total
        texto medio_pago
        decimal monto_recibido
        decimal vuelto
    }

    DETALLE_VENTA {
        identificador id
        entero cantidad
        texto tarifa_aplicada
        decimal precio_unitario
        decimal subtotal
    }

    PLAN_SEPARE {
        identificador id
        texto numero_comprobante
        fecha_hora fecha_creacion
        fecha_hora fecha_entrega
        decimal total
        decimal saldo_pendiente
        texto estado
    }

    DETALLE_PLAN_SEPARE {
        identificador id
        entero cantidad
        texto tarifa_aplicada
        decimal precio_unitario
        decimal subtotal
    }

    ABONO_PLAN_SEPARE {
        identificador id
        decimal monto
        texto medio_pago
        texto referencia
        fecha_hora fecha
    }

    META_MENSUAL {
        identificador id
        entero anio
        entero mes
        decimal monto_objetivo
        fecha_hora actualizado_en
    }

    CATEGORIA ||--o{ PRODUCTO : "agrupa"
    PRODUCTO ||--o{ VARIANTE_PRODUCTO : "posee (0..N; >=1 para vender)"
    USUARIO ||--o{ AJUSTE_INVENTARIO : "registra"
    VARIANTE_PRODUCTO ||--o{ AJUSTE_INVENTARIO : "recibe"
    USUARIO ||--o{ META_MENSUAL : "configura"

    USUARIO ||--o{ SESION_CAJA : "abre y cierra"
    SESION_CAJA ||--o{ ARQUEO_DENOMINACION : "desglosa"
    SESION_CAJA ||--o{ MOVIMIENTO_CAJA : "acumula"

    USUARIO ||--o{ VENTA : "realiza"
    CLIENTE ||--o{ VENTA : "compra"
    SESION_CAJA ||--o{ VENTA : "registra en turno"
    VENTA ||--o| MOVIMIENTO_CAJA : "origina ingreso"
    VENTA ||--|{ DETALLE_VENTA : "contiene"
    VARIANTE_PRODUCTO ||--o{ DETALLE_VENTA : "se vende en"

    USUARIO ||--o{ PLAN_SEPARE : "gestiona"
    CLIENTE ||--o{ PLAN_SEPARE : "aparta"
    PLAN_SEPARE ||--|{ DETALLE_PLAN_SEPARE : "reserva"
    VARIANTE_PRODUCTO ||--o{ DETALLE_PLAN_SEPARE : "se aparta en"
    PLAN_SEPARE ||--o{ ABONO_PLAN_SEPARE : "recibe"
    USUARIO ||--o{ ABONO_PLAN_SEPARE : "cobra"
    SESION_CAJA ||--o{ ABONO_PLAN_SEPARE : "ingresa en turno"
    ABONO_PLAN_SEPARE ||--o| MOVIMIENTO_CAJA : "origina ingreso"
```

---

## 8. Relación entre la arquitectura y los requisitos (RF / RNF)

| Elemento arquitectónico | Requisitos que satisface | Mecanismo de cumplimiento |
| :--- | :--- | :--- |
| **Filtro JWT + verificación de estado activo + RBAC** | `RF-01`, `RF-02`, `RF-03`, `RNF-01` | Emisión de JWT firmado, `BCrypt`, consulta de `activo = true` en cada petición y restricciones para los tres roles (`ADMINISTRADOR`, `ENCARGADO_INVENTARIO`, `CAJERO`). |
| **Catálogo por variantes y cálculo de inventario** | `RF-04`, `RF-05`, `RF-06`, `RF-07`, `RNF-04` | Entidades `PRODUCTO` (creación permitida con `0..N` variantes) y `VARIANTE_PRODUCTO` (obligatoria para comercializar) con SKU único, tarifas minorista/mayorista y `stock disponible = stock físico - stock reservado`. |
| **Transacciones `@Transactional` + bloqueo pesimista** | `RF-09`, `RF-12`, `RF-13`, `RF-14`, `RNF-02` | Bloqueo `PESSIMISTIC_WRITE` ordenado sobre variantes, apartados y caja para evitar sobreventa, doble reserva y abonos concurrentes. |
| **Máquina de estados del Plan Separe (`ACTIVO → PAGADO → ENTREGADO`)** | `RF-12`, `RF-13`, `RF-14`, `RF-15`, `RF-16` | Reserva en `stock_reservado` al crear; paso a `PAGADO` al llegar saldo a `0.00` sin tocar `stock_fisico`; descuento de ambos stocks solo al confirmar entrega física. |
| **Separación `EFECTIVO` vs. `TRANSFERENCIA` + `BigDecimal`** | `RF-10`, `RF-17`, `RF-18`, `RF-19`, `RF-20`, `RNF-04` | `MOVIMIENTO_CAJA` discrimina medio de pago; `ARQUEO_DENOMINACION` concilia únicamente efectivo en USD usando `BigDecimal`. |
| **Componente `PdfService` en Backend** | `RF-21`, `RF-22`, `RF-23`, `RNF-05` | Generación centralizada de comprobantes internos con numeración secuencial y leyenda no tributaria SRI. |
| **Docker Compose (3 contenedores) + Nginx proxy `/api`** | `RNF-03`, `RNF-05`, `RNF-06`, `RNF-08` | Despliegue local reproducible en PC o LAN sin internet externo, volumen persistente en PostgreSQL y enrutamiento unificado vía Nginx. |
| **`GlobalExceptionHandler` y arquitectura en capas** | `RNF-06`, `RNF-07` | Respuestas JSON uniformes y separación clara entre `Controller`, `Service`, `Repository` y `Entity` para pruebas unitarias y de integración. |
| **Módulo de analíticas gerenciales y metas mensuales** | `RF-24`, `RF-25`, `RNF-05` | Consultas agregadas SQL en PostgreSQL sobre `ventas`, `detalles_venta`, `abonos_plan_separe`, `ajustes_inventario` y `metas_mensuales` (futura migración Flyway `V2`), separando efectivo/transferencias, aislando abonos para evitar doble contabilización y reportando ventas brutas (no ganancias netas). |

