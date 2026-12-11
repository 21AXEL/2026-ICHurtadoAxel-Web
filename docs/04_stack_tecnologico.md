# Documento 04: Stack Tecnológico y Arquitectura del Sistema

**Proyecto:** ComercialPOS — Sistema Web de Punto de Venta (POS)  
**Institución:** Pontificia Universidad Católica del Ecuador Sede Esmeraldas (PUCE Esmeraldas)  
**Modalidad:** Trabajo de Fin de Titulación (Autoría individual)  
**Duración planificada:** 8 semanas  
**Documentos base:** `docs/01_objetivos.md`, `docs/02_requisitos.md` y `docs/03_casos_de_uso.md`  

---

## 1. Propósito del documento

El presente documento define y justifica las decisiones tecnológicas, el esquema de despliegue en contenedores y la arquitectura de software de **ComercialPOS**, garantizando plena coherencia con los requisitos funcionales y no funcionales (`RF-01`–`RF-24` y `RNF-01`–`RNF-08`), la viabilidad de ejecución individual en **ocho semanas** y la operación local en una PC o red de área local (LAN) sin dependencia de servicios externos en internet.

---

## 2. Tabla de tecnologías y responsabilidades

*(Nota: Se especifican únicamente las plataformas base confirmadas para el proyecto; las versiones concretas de librerías auxiliares —como el proveedor JWT, cliente HTTP o motor de generación PDF— se fijarán en la etapa de inicialización técnica sin asumir números de versión previos).*

| Capa / Ámbito | Tecnología | Responsabilidad principal en ComercialPOS |
| :--- | :--- | :--- |
| **Lenguaje Backend** | **Java 21** | Lenguaje principal del servidor; ofrece tipado estático fuerte, estabilidad LTS, registros (*records*) para DTOs y rendimiento predecible en entorno local. |
| **Framework Backend** | **Spring Boot 4.2** | Estandariza la exposición de la API REST, inyección de dependencias, validación de peticiones, manejo centralizado de excepciones y configuración por variables de entorno. |
| **Seguridad Backend** | **Spring Security + JWT / RBAC** | Gestiona autenticación *stateless* con tokens JWT firmados, hashing de contraseñas (`BCrypt`), control de acceso para los tres roles (`ADMINISTRADOR`, `ENCARGADO_INVENTARIO` y `CAJERO`) y verificación de usuario activo en cada solicitud. |
| **Persistencia ORM** | **Spring Data JPA (Hibernate)** | Mapeo objeto-relacional, gestión declarativa de transacciones (`@Transactional`) y bloqueo pesimista sobre filas críticas de inventario, Plan Separe y caja. |
| **Precisión Monetaria** | **`BigDecimal` (Java) / `NUMERIC(12,2)` (SQL)** | Representación exacta en dólares estadounidenses (USD) para precios minoristas/mayoristas, subtotales, abonos, saldos pendientes y arqueo por denominaciones. |
| **Base de Datos** | **PostgreSQL** | Motor relacional con cumplimiento estricto **ACID**, integridad referencial (`FOREIGN KEY`), unicidad (`UNIQUE`) y restricciones `CHECK` a nivel de esquema. |
| **Frontend SPA** | **React + TypeScript** | Construcción de la interfaz web de mostrador y administración con componentes reutilizables y verificación estática de tipos para reducir errores en tiempo de ejecución. |
| **Empaquetador Frontend** | **Vite** | Entorno rápido de compilación y empaquetado de la aplicación React + TypeScript hacia archivos estáticos optimizados para producción. |
| **Servidor Web / Proxy** | **Nginx** | Sirve el *bundle* estático de React dentro del contenedor `frontend`, resuelve el enrutamiento SPA y redirige las peticiones `/api` hacia el contenedor `backend`. |
| **Comprobantes PDF** | **Generación PDF en Backend** | Emisión interna de comprobantes PDF no tributarios (ventas, Plan Separe/abonos/entregas y cierre/arqueo de caja) con leyenda visible sin validez SRI. |
| **Contenerización** | **Docker Compose** | Orquestación reproducible de los servicios `frontend`, `backend` y `postgres` mediante un solo comando, con red interna y volumen persistente local. |

---

## 3. Justificación técnica por capa

### 3.1 Backend: Java 21, Spring Boot 4.2, Spring Security (JWT/RBAC) y JPA
- **Java 21 + Spring Boot 4.2:** Constituye un estándar maduro en entornos académicos y empresariales para construir APIs REST robustas con mínima configuración repetitiva. Permite estructurar reglas de negocio críticas —como el cálculo `stock disponible = stock físico - stock reservado` y la separación entre Plan Separe `PAGADO` y `ENTREGADO`— en servicios encapsulados y fácilmente verificables mediante pruebas automatizadas (`RNF-07`).
- **Spring Security con JWT y RBAC:** El esquema *stateless* basado en tokens **JWT** desacopla la sesión del cliente React respecto al servidor, protegiendo todas las rutas de negocio según los tres roles **`ADMINISTRADOR`** (*Gerente/Dueño*), **`ENCARGADO_INVENTARIO`** y **`CAJERO`** (`RF-03`, `RNF-01`). Adicionalmente, para cumplir con el criterio de seguridad definido en `docs/03_casos_de_uso.md`, el filtro de autenticación JWT consulta el estado del usuario en la base de datos en cada petición protegida, impidiendo que un usuario desactivado continúe operando aunque su token JWT aún no haya expirado.
- **Spring Data JPA:** Simplifica las operaciones CRUD de catálogo, clientes y consultas filtradas, al tiempo que permite utilizar transacciones declarativas (`@Transactional`) y bloqueos pesimistas (`PESSIMISTIC_WRITE`) sobre variantes y apartados durante operaciones concurrentes en mostrador (`RNF-02`).

### 3.2 Frontend: React, Vite y TypeScript
- **React:** Permite construir vistas dinámicas orientadas a la operación continua en mostrador (buscador ágil de variantes, carrito de venta presencial, seguimiento de saldos de Plan Separe y grilla interactiva de arqueo USD por denominaciones) manteniendo un estado predecible.
- **TypeScript:** Añade tipado estático sobre contratos DTO de la API REST (variantes, medios de pago `EFECTIVO`/`TRANSFERENCIA`, estados `ACTIVO`/`PAGADO`/`ENTREGADO` y denominaciones USD), previniendo fallos por propiedades indefinidas o inconsistencias numéricas antes de compilar.
- **Vite:** Reduce drásticamente los tiempos de arranque en desarrollo y genera un paquete estático ligero de HTML, CSS y JS listo para servirse sin Node.js en producción.

### 3.3 Base de datos: PostgreSQL, transacciones ACID y `BigDecimal`
- **PostgreSQL:** Brinda soporte robusto para transacciones **ACID** (`Atomicity, Consistency, Isolation, Durability`), indispensables para operaciones compuestas:
  - En una **venta presencial**, descontar `stock físico`, registrar la venta/ítems y sumar el ingreso a caja ocurren de forma atómica; si falla un paso, todo se revierte.
  - En **Plan Separe**, reservar (`+stock_reservado`), registrar abonos (`ACTIVO` → `PAGADO`) y confirmar entrega (`PAGADO` → `ENTREGADO` descontando `stock físico` y `stock reservado`) quedan protegidos contra condiciones de carrera y estados inconsistentes mediante restricciones `CHECK` en BD (`stock_fisico >= 0`, `stock_reservado >= 0`, `stock_reservado <= stock_fisico`).
- **`BigDecimal` y `NUMERIC(12,2)`:** En sistemas POS que operan en dólares estadounidenses (**USD**), usar `double` o `float` introduce errores de redondeo binario (por ejemplo, diferencias de centavos en sumas de denominaciones de `$0.01`, `$0.05`, `$0.10` o saldos de abonos). Por ello, la capa Java utiliza exclusivamente `BigDecimal` y PostgreSQL almacena todos los valores monetarios como `NUMERIC(12,2)`.

### 3.4 Contenerización y Proxy Inverso: Docker Compose y Nginx
- **Docker Compose (`frontend`, `backend`, `postgres`):** Empaqueta el sistema completo en tres contenedores coordinados dentro de una red Docker privada, con un volumen persistente para los datos de PostgreSQL y variables de entorno para credenciales y secreto JWT. Esto elimina el problema de *"funciona en mi máquina"* y facilita la instalación en la PC del comercio con un único comando (`docker compose up`).
- **Nginx como servidor web y proxy inverso:** Dentro del contenedor `frontend`, Nginx cumple dos funciones clave:
  1. **Servir la SPA compilada:** Entrega los archivos estáticos generados por Vite con soporte de rutas del lado del cliente (`try_files $uri /index.html`).
  2. **Redirigir `/api` hacia `backend`:** Todas las peticiones desde el navegador hacia `/api/...` son proxificadas internamente por Nginx al contenedor `backend` (Spring Boot 4.2). Al compartir un único origen (`http://<host>:<puerto>`), se evitan configuraciones complejas de CORS en producción y solo se requiere exponer un punto de entrada HTTP hacia la red local.

---

## 4. Arquitectura lógica y despliegue local (LAN sin internet)

### 4.1 Diagrama de arquitectura y despliegue

```mermaid
flowchart LR
    subgraph LAN["Red Local del Comercio (LAN / localhost sin internet)"]
        PC1["Navegador PC Caja (localhost o IP local)"]
        PC2["Navegador Admin / Otro equipo LAN"]
    end

    subgraph DOCKER["Host Docker Compose"]
        subgraph FE["Contenedor: frontend"]
            NGINX["Nginx (Puerto expuesto)"]
            REACT["Static Bundle React + TypeScript (Vite)"]
            NGINX --> REACT
        end

        subgraph BE["Contenedor: backend (Java 21 + Spring Boot 4.2)"]
            SEC["Filtro JWT + RBAC (Usuario Activo)"]
            CTRL["Controllers REST (/api/*)"]
            SERV["Services (@Transactional + Logica Negocio + PDF)"]
            REPO["Repositories (Spring Data JPA)"]
            SEC --> CTRL --> SERV --> REPO
        end

        subgraph DB["Contenedor: postgres"]
            PG[("PostgreSQL (ACID + NUMERIC)")]
            VOL[("Volumen Persistente Local")]
            PG --- VOL
        end

        NGINX -- "Proxy /api/* (Red interna Docker)" --> SEC
        REPO -- "JDBC (Red interna Docker)" --> PG
    end

    PC1 -- "HTTP" --> NGINX
    PC2 -- "HTTP (LAN)" --> NGINX
```

### 4.2 Operación en PC o red local sin conexión a internet
El comercio físico en Esmeraldas puede operar **100% offline respecto a internet**:
- **Imágenes y dependencias empaquetadas:** Una vez construidas las imágenes Docker en el equipo anfitrión, toda la ejecución ocurre localmente sin requerir conexión a la nube ni servicios externos de autenticación, pasarelas de pago o SRI.
- **Sin dependencias externas en tiempo de ejecución:** El frontend no depende de CDNs externos (fuentes, íconos y scripts quedan incluidos en el *bundle* servido por Nginx).
- **Acceso desde la misma PC o LAN y consideración de seguridad en tránsito:** En modo monopuesto se accede mediante `http://localhost` (o el puerto configurado). Si el comercio conecta una segunda computadora o tableta administrativa dentro del mismo router local, accede mediante `http://<IP_LOCAL_DEL_HOST>` sin exponer el sistema a internet pública. **Importante:** el tráfico sobre **HTTP plano en LAN no cifra credenciales ni tokens JWT en tránsito**; por ello, aunque en el entorno académico controlado se utilice HTTP para facilitar la evaluación local, **un despliegue real en tienda con múltiples equipos en red deberá habilitar HTTPS (TLS) en Nginx** para proteger las comunicaciones.

### 4.3 Arquitectura por capas
Para mantener el código ordenado y comprensible en un desarrollo individual:

- **Backend (Spring Boot 4.2 — Arquitectura en capas):**
  - `controller`: Recepción de peticiones HTTP, validación sintáctica de DTOs y respuestas REST estandarizadas.
  - `security`: Generación/validación de JWT, verificación de estado activo del usuario y control RBAC (`ADMINISTRADOR` / `ENCARGADO_INVENTARIO` / `CAJERO`).
  - `service`: Lógica transaccional de negocio (`@Transactional`), reglas de stock (`disponible = físico - reservado`), flujo `ACTIVO → PAGADO → ENTREGADO` de Plan Separe, cálculo de arqueo USD, agregaciones del panel gerencial/metas mensuales y emisión de comprobantes PDF.
  - `repository`: Interfaces Spring Data JPA, consultas agregadas para analíticas y bloqueos pesimistas en PostgreSQL.
  - `domain` / `entity` y `dto`: Entidades relacionales mapeadas y contratos de entrada/salida desacoplados.
- **Frontend (React + TypeScript — Estructura modular):**
  - `pages`: Pantallas por flujo (`Login`, `AnaliticasGerente`, `POS`, `CatalogoInventario`, `Clientes`, `PlanSepare`, `Caja`, `Usuarios`).
  - `components`: Componentes reutilizables (buscador de variantes, grilla de denominaciones USD, visor/descarga de PDF, rutas protegidas por rol).
  - `services`: Cliente HTTP centralizado hacia `/api` con adjunción automática del token JWT y manejo de errores `401`/`403`.
  - `types` y `context`: Interfaces TypeScript alineadas a los DTOs y estado global de sesión autenticado.

---

## 5. Análisis anti-sobreingeniería (Alcance de 8 semanas)

Dado que **ComercialPOS** es un proyecto académico de **autoría individual** con un plazo estricto de **8 semanas** orientado a un comercio físico local, se aplicó un criterio explícito de **simplicidad pragmática**, descartando patrones o infraestructuras que añadirían complejidad innecesaria sin aportar valor al problema real:

| Decisión descartada | Alternativa adoptada en ComercialPOS | Justificación técnica y académica |
| :--- | :--- | :--- |
| **Microservicios distribuidos** | **Monolito modular en Spring Boot 4.2** | Un único servicio backend en capas evita latencia de red entre servicios, transacciones distribuidas complejas (Sagas) y sobrecarga operativa en una sola PC local. |
| **Orquestadores pesados (Kubernetes)** | **Docker Compose (3 servicios)** | Kubernetes requiere recursos y configuración desproporcionados para un servidor local de tienda; Docker Compose resuelve el despliegue reproducible en minutos. |
| **Arquitectura Hexagonal / CQRS / Event Sourcing** | **Arquitectura tradicional por capas (`Controller → Service → Repository`)** | Reduce la cantidad de código repetitivo (*boilerplate*) y mapeadores intermedios, manteniendo clara la separación de responsabilidades dentro del cronograma de 8 semanas. |
| **Brokers de mensajería (Kafka / RabbitMQ) o caché distribuida (Redis)** | **Transacciones directas ACID en PostgreSQL** | Para el volumen transaccional esperado de un punto de venta local, PostgreSQL permite plantear como **objetivo de rendimiento medible** respuestas inferiores a 1 segundo (`RNF-05`) —sujeto a verificación en pruebas de desempeño y al hardware del comercio, no como garantía absoluta—, evitando sincronizaciones de caché que puedan desfasar el stock real. |
| **APIs complejas (GraphQL / gRPC)** | **API REST JSON estándar + PDF binario** | Encaja nativamente con Spring Boot, React y el proxy `/api` de Nginx, facilitando pruebas directas y depuración. |
| **Generación de PDF en cliente únicamente** | **Generación controlada en Backend** | Centraliza el formato oficial interno, garantiza consistencia con los totales calculados en `BigDecimal` y asegura que cada comprobante refleje datos persistidos y la leyenda no tributaria SRI. |
| **Herramientas BI externas / Data Warehouse** | **Consultas SQL agregadas en PostgreSQL + tabla `metas_mensuales`** | Permite ofrecer el panel gerencial completo (ventas diarias/mensuales, ventas por cajero, productos más vendidos, cumplimiento de metas, efectivo vs. transferencias, abonos separados y pérdidas por daños) sin infraestructura adicional, manteniendo viabilidad en 8 semanas. |

