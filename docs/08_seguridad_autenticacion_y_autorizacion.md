# Documento 08: Seguridad, Autenticación y Autorización

**Proyecto:** ComercialPOS — Sistema Web de Punto de Venta (POS)  
**Institución:** Pontificia Universidad Católica del Ecuador Sede Esmeraldas (PUCE Esmeraldas)  
**Modalidad:** Trabajo de Fin de Titulación (Autoría individual)  
**Estado de referencia:** Implementación real verificada hasta la Fase 9A.2.2 (commit `0da8653`)  
**Documentos base de referencia:** `docs/01_objetivos.md` a `docs/07_diseno_cierre_mensual.md`

---

## Convención de estados utilizada en este documento

Con el objetivo de mantener rigor académico y evitar confusión entre lo ya construido y lo planificado, cada control, requisito o recomendación se clasifica explícitamente mediante cuatro etiquetas:

- **IMPLEMENTADO:** presente en el código fuente y configuración real del repositorio.
- **VERIFICADO:** comprobado mediante pruebas automatizadas (`.\mvnw.cmd test`, `npm run build`) y/o pruebas reales contra el despliegue Docker + Nginx.
- **PENDIENTE:** especificado en los documentos `01–07` o previsto para fases posteriores, todavía no codificado.
- **RECOMENDADO:** buena práctica de endurecimiento (*hardening*) sugerida para un despliegue en producción real fuera del alcance del prototipo académico de 8 semanas.

---

## 1. Introducción y objetivos de seguridad de ComercialPOS

**ComercialPOS** es una aplicación web de punto de venta diseñada para comercios físicos en Esmeraldas, Ecuador, orquestada mediante Docker Compose. **En su despliegue actual**, los servicios publicados se enlazan exclusivamente a `127.0.0.1` (`127.0.0.1:3000` para Nginx y `127.0.0.1:55433` para PostgreSQL), por lo que la operación está **limitada a la computadora local**; el acceso desde otros equipos de una red local (LAN) es una posibilidad futura (**PENDIENTE / RECOMENDADO**) que requerirá ajustar la publicación de red y habilitar HTTPS.

Respecto al alcance funcional, el proyecto contempla módulos de autenticación y gestión de empleados, catálogo y precios (**IMPLEMENTADOS / VERIFICADOS** hasta la Fase 9A.2.2), así como futuros módulos de inventario, ventas presenciales, Plan Separe, control y arqueo de caja USD, analíticas gerenciales, metas y cierre mensual (**PENDIENTES** de implementación). Por ello, la seguridad de acceso y la separación de responsabilidades son requisitos estructurales desde las fases iniciales (`RF-01`, `RF-02`, `RF-03`, `RNF-01`).

### 1.1 Objetivos de seguridad del sistema

1. **Autenticación confiable sin exposición de credenciales:** verificar la identidad de cada empleado mediante contraseñas almacenadas exclusivamente mediante **hashing con BCrypt y *salt* aleatorio**, sin guardar ni emitir contraseñas en texto plano en base de datos, respuestas JSON o registros de consola (**IMPLEMENTADO / VERIFICADO**).
2. **Protección del token de sesión frente a lectura directa por JavaScript:** entregar el token JWT firmado (`HS256`) exclusivamente a través de cookies con atributo `HttpOnly` administradas por Spring Boot, evitando su almacenamiento en `localStorage`, `sessionStorage` o estado accesible desde JavaScript (**IMPLEMENTADO / VERIFICADO**).
3. **Persistencia de sesión tras recarga (`F5`) y operación multipestaña independiente:** permitir que en un mismo perfil de navegador Chrome coexistan tres sesiones simultáneas correspondientes a `ADMINISTRADOR`, `CAJERO` y `ENCARGADO_INVENTARIO` sin interferencia al recargar, duplicar pestañas o cerrar sesión en una pestaña individual (**IMPLEMENTADO / VERIFICADO** en `http://127.0.0.1:3000`).
4. **Defensa contra falsificación de peticiones entre sitios (CSRF) y orígenes no autorizados:** exigir validación de `Origin`/`Referer` y token anti-CSRF (`XSRF-TOKEN` / `X-XSRF-TOKEN`) en todas las operaciones que alteran estado (`POST`, `PUT`, `PATCH`, `DELETE`), incluidos el inicio y cierre de sesión (**IMPLEMENTADO / VERIFICADO**).
5. **Autorización estricta basada en roles (RBAC) aplicada en el servidor:** garantizar que el control de permisos resida en el backend (Spring Security + `@PreAuthorize`) junto con la verificación en PostgreSQL de que el usuario permanezca activo en cada solicitud protegida, tratando la interfaz React únicamente como capa de experiencia de usuario (**IMPLEMENTADO / VERIFICADO** en los módulos de autenticación, empleados y catálogo; reglas RBAC preparadas para los módulos comerciales **PENDIENTES**).
6. **Aislamiento de servicios en infraestructura local dockerizada:** exponer únicamente en la interfaz loopback local el servidor inverso Nginx (`127.0.0.1:3000`), manteniendo el backend Spring Boot en la red interna de Docker (`comercialpos-net`) y PostgreSQL restringido a `127.0.0.1:55433` para administración local (**IMPLEMENTADO / VERIFICADO**).

---

## 2. Arquitectura general de seguridad

La arquitectura de seguridad de ComercialPOS sigue un modelo de **defensa en profundidad por capas** sobre tres contenedores Docker orquestados mediante `compose.yaml`:

| Capa / Contenedor | Tecnología verificada | Responsabilidad de seguridad | Exposición de red actual |
| :--- | :--- | :--- | :--- |
| **Cliente (Navegador)** | React 19 + TypeScript 5.8 + Vite 6 | Presentación de login único, almacenamiento en `sessionStorage` únicamente de `tabId` y `claimId` (nunca JWT), envío de `credentials: 'include'`, cabeceras `X-Tab-Id` y `X-XSRF-TOKEN`, protección visual de rutas (`ProtectedRoute`). | Se conecta únicamente a `http://127.0.0.1:3000` (desarrollo local). |
| **Proxy inverso (`comercialpos-frontend`)** | Nginx `1.27-alpine` (`frontend/nginx.conf`) | Sirve los archivos estáticos de la SPA React y redirige `/api` hacia `http://backend:8080` en el **mismo origen** (evitando problemas CORS). Preserva el encabezado `Host` con puerto (`$http_host`) y `X-Forwarded-Proto` (`$scheme`) para la validación de `Origin`. | Publicado solo en `127.0.0.1:3000->80/tcp`. |
| **Backend (`comercialpos-backend`)** | Java 21 + Spring Boot `4.2.0` + Spring Security (`spring-boot-starter-security`, `spring-security-oauth2-jose`) | Ejecuta la cadena de filtros de seguridad (`OriginValidationFilter` → `CsrfFilter` → `CsrfCookieFilter` → `JwtAuthenticationFilter` → autorización RBAC), firma y verifica JWT (`HS256`), administra cookies `HttpOnly` por pestaña, valida usuarios activos en BD y aplica `@PreAuthorize`. Ejecuta como usuario no privilegiado `appuser` (`backend/Dockerfile`). | **No publicado al host** (`expose: ["8080"]`, accesible solo dentro de `comercialpos-net`). |
| **Base de datos (`comercialpos-postgres`)** | PostgreSQL `17-alpine` + Flyway (`V1`, `V2`) | Almacena cuentas en `usuarios` con `password_hash` (`VARCHAR(100)`), restricción `CHECK` de tres roles (`chk_usuarios_rol` en `V2`), bandera `activo` y restricciones de integridad referencial. Autenticación `scram-sha-256` por red Docker. | Publicado solo en `127.0.0.1:55433->5432/tcp` (volumen persistente `comercialpos_pgdata`). |

### 2.1 Cadena real de filtros en Spring Security

En `SecurityConfig.java`, la política de sesión es estrictamente sin estado (`SessionCreationPolicy.STATELESS`), con `httpBasic` y `formLogin` deshabilitados. El orden real de ejecución de los controles ante cada solicitud entrante a `/api/**` es:

1. **`OriginValidationFilter`** (registrado antes de `CsrfFilter`): valida `Origin` / `Referer` en métodos no seguros (`POST`, `PUT`, `PATCH`, `DELETE`).
2. **`CsrfFilter`** (Spring Security): valida que el valor del encabezado `X-XSRF-TOKEN` coincida con la cookie `XSRF-TOKEN` en `POST`, `PUT`, `PATCH`, `DELETE`.
3. **`CsrfCookieFilter`** (registrado después de `CsrfFilter`): fuerza la materialización del token CSRF diferido para asegurar que la cookie `XSRF-TOKEN` sea emitida hacia la SPA.
4. **`JwtAuthenticationFilter`** (registrado antes de `UsernamePasswordAuthenticationFilter`): extrae `X-Tab-Id`, lee exclusivamente `COMERCIALPOS_AUTH_<tabId>`, valida firma y expiración del JWT, verifica en PostgreSQL que el usuario exista y siga `activo == true`, y pobla `SecurityContextHolder` con `AuthenticatedUser` y `ROLE_<ROL>`.
5. **`AuthorizationFilter` + `@EnableMethodSecurity` (`@PreAuthorize`)**: aplica la matriz de autorización RBAC a nivel de URL y de controlador.
6. **`AuthenticationEntryPoint` / `AccessDeniedHandler`**: responde en formato JSON estandarizado (`401 UNAUTHORIZED` o `403 FORBIDDEN`) sin filtrar trazas internas ni redirecciones HTML.

---

## 3. Autenticación

El sistema implementa un **único punto de inicio de sesión** (`POST /api/auth/login`) para los tres roles técnicos (`ADMINISTRADOR`, `ENCARGADO_INVENTARIO` y `CAJERO`). El formulario de React (`LoginPage.tsx`) no permite elegir rol: la identidad y el rol provienen exclusivamente de PostgreSQL y son confirmados por el backend mediante `GET /api/auth/me`.

### 3.1 Flujo completo del inicio de sesión (**IMPLEMENTADO / VERIFICADO**)

1. Al cargar `/login`, `AuthContext` ejecuta `initializeTabSession()` (para asegurar un `tabId` válido de 128 bits sin colisión) y consulta silenciosamente `GET /api/auth/me`. Aunque esa consulta responda `401`, el filtro `CsrfCookieFilter` (o `GET /api/auth/csrf` invocado automáticamente por `apiClient.ts` si falta `XSRF-TOKEN`) garantiza la presencia de la cookie `XSRF-TOKEN`.
2. El empleado ingresa su `username` y `password` en `LoginPage.tsx`. Antes de enviar, el cliente valida que ambos campos no estén vacíos y limpia el campo de contraseña tras el envío exitoso.
3. `apiClient.ts` envía `POST /api/auth/login` con `credentials: 'include'`, `Content-Type: application/json`, `X-Tab-Id: <tabId>` y `X-XSRF-TOKEN: <token>`. El navegador añade automáticamente la cabecera `Origin`.
4. En el servidor, `OriginValidationFilter` y `CsrfFilter` validan origen y token CSRF.
5. `AuthController.login(...)` extrae y valida `X-Tab-Id` mediante `AuthCookieService.extractValidTabId(...)`. Si falta o no cumple el formato de 32 caracteres hexadecimales minúsculas, lanza `BusinessValidationException` (`400 Bad Request`).
6. `AuthService.login(...)` (transacción de solo lectura `@Transactional(readOnly = true)`):
   - Normaliza `username` con `.trim()` y busca la cuenta mediante `usuarioRepository.findByUsername(...)`.
   - Comprueba en una única condición lógica que la cuenta exista, que `usuario.isActivo()` sea `true` y que `passwordEncoder.matches(request.password(), usuario.getPasswordHash())` (BCrypt) sea verdadero.
   - Si cualquiera de estas comprobaciones falla, lanza `UnauthorizedException` con el **mensaje genérico único** `"Credenciales inválidas o usuario inactivo"` (`401 Unauthorized`). Esta decisión de diseño previene la enumeración de nombres de usuario válidos.
7. Si la autenticación es exitosa, `JwtService.generateToken(usuario)` firma un JWT (`HS256`) con vigencia de 8 horas (`28800 s`).
8. `AuthController.login(...)` añade la cabecera `Set-Cookie` con la cookie `HttpOnly` `COMERCIALPOS_AUTH_<tabId>`, ejecuta la limpieza controlada de la cookie legada y cookies caducadas de otras pestañas, y devuelve un `LoginResponse` seguro con `token: null`, `tokenType: "HttpOnlyCookie"`, `expiresInSeconds` y el perfil `usuario`.
9. Inmediatamente después, `AuthContext.login(...)` llama a `GET /api/auth/me` (usando ya la cookie `HttpOnly` recién establecida) para confirmar el perfil autenticado y redirigir automáticamente al panel del rol (`getHomeRouteForRole(profile.rol)`):
   - `ADMINISTRADOR` → `/admin`
   - `CAJERO` → `/cajero`
   - `ENCARGADO_INVENTARIO` → `/inventario`

### 3.2 Almacenamiento de contraseñas mediante hashing con BCrypt (**IMPLEMENTADO / VERIFICADO**)

- `SecurityConfig` expone `PasswordEncoder` como `new BCryptPasswordEncoder()`, un algoritmo adaptativo de **hashing unidireccional con BCrypt y *salt* aleatorio** por registro (factor de coste por defecto `10`, prefijo `$2a$10$`). No se trata de cifrado reversible, por lo que las contraseñas originales no pueden recuperarse desde la base de datos.
- La tabla `usuarios` almacena únicamente `password_hash VARCHAR(100) NOT NULL` (`V1__init.sql`).
- Las contraseñas en texto plano nunca se persisten en base de datos, nunca se devuelven en `UsuarioResponse` ni `UsuarioProfileResponse` y nunca se escriben en los logs de Spring Boot.
- **Distinción entre caracteres y límite de 72 bytes UTF-8 de BCrypt:** el algoritmo BCrypt tiene un límite técnico de entrada de **72 bytes UTF-8**. Como se detalla en la Sección 11.1 y la Sección 14, la validación actual del DTO (`CreateUsuarioRequest`) controla un máximo de 72 **caracteres** (`@Size(min = 8, max = 72)`), no 72 bytes UTF-8; la validación explícita por longitud en bytes UTF-8 queda registrada como mejora **PENDIENTE**.

### 3.3 Diagrama Mermaid: Inicio de sesión

```mermaid
sequenceDiagram
    actor Empleado
    participant React as "React (LoginPage / AuthContext / apiClient)"
    participant Nginx as "Nginx (127.0.0.1:3000)"
    participant Sec as "Spring Security (Origin + CSRF)"
    participant Auth as "AuthController / AuthService"
    participant DB as "PostgreSQL (tabla usuarios)"

    Empleado->>React: Ingresa usuario y contraseña
    React->>React: Obtiene tabId (sessionStorage) y XSRF-TOKEN (cookie)
    React->>Nginx: POST /api/auth/login (X-Tab-Id, X-XSRF-TOKEN, Origin)
    Nginx->>Sec: Proxy /api/auth/login (Host: $http_host, X-Forwarded-Proto)
    Sec->>Sec: Valida Origin (mismo origen) y X-XSRF-TOKEN
    alt Origin o CSRF inválido
        Sec-->>React: 403 Forbidden (JSON ApiErrorResponse)
    else Origin y CSRF válidos
        Sec->>Auth: Reenvía solicitud a AuthController.login
        Auth->>Auth: Valida X-Tab-Id (32 hex)
        Auth->>DB: SELECT usuario WHERE username = ?
        DB-->>Auth: Registro usuario (password_hash, rol, activo)
        Auth->>Auth: Verifica activo == true y BCrypt.matches(...)
        alt Credenciales inválidas o inactivo
            Auth-->>React: 401 Unauthorized ("Credenciales inválidas o usuario inactivo")
        else Autenticación exitosa
            Auth->>Auth: Genera JWT HS256 (exp = 8h) y purga cookies caducadas
            Auth-->>React: 200 OK + Set-Cookie COMERCIALPOS_AUTH_{tabId} (HttpOnly, Path=/api) + JSON sin JWT
            React->>Nginx: GET /api/auth/me (Cookie HttpOnly + X-Tab-Id)
            Nginx->>Auth: Valida cookie de pestaña y usuario activo
            Auth-->>React: 200 OK (UsuarioProfile con rol)
            React->>Empleado: Redirige al panel del rol (/admin, /cajero o /inventario)
        end
    end
```

---

## 4. Autenticación con JWT

### 4.1 Generación, estructura y firma (**IMPLEMENTADO / VERIFICADO**)

La generación y validación de tokens recae en `JwtService.java`, utilizando la librería **Nimbus JOSE + JWT** incluida mediante `spring-security-oauth2-jose`.

- **Algoritmo de firma:** `JWSAlgorithm.HS256` (HMAC-SHA256 simétrico).
- **Reclamaciones (*claims*) incluidas:**
  - `sub` (*subject*): `usuario.getUsername()`.
  - `uid`: `usuario.getId()`.
  - `rol`: `usuario.getRol().name()` (`ADMINISTRADOR`, `ENCARGADO_INVENTARIO` o `CAJERO`).
  - `iat`: fecha/hora de emisión (`Instant.now()`).
  - `exp`: fecha/hora de expiración (`iat + expirationSeconds`, por defecto `28800` segundos = **8 horas**).
- **Protección de la clave secreta (`JWT_SECRET`):**
  - Se inyecta exclusivamente por variable de entorno (`app.security.jwt.secret: ${JWT_SECRET}` en `application.yml`, suministrada desde `.env` en Docker Compose, archivo ignorado por `.gitignore`).
  - El constructor de `JwtService` rechaza el arranque de la aplicación (`IllegalStateException`) si `JWT_SECRET` es nulo, vacío o tiene menos de **32 bytes UTF-8** (requisito mínimo de seguridad para `HS256`).
  - Durante la Fase 8C.0C se rotó `JWT_SECRET` a una clave aleatoria criptográfica de 384 bits (64 caracteres Base64URL) y se verificó que los JWT emitidos con la clave anterior fueron rechazados con `401`.

### 4.2 Validación y relación con Spring Security (**IMPLEMENTADO / VERIFICADO**)

En `JwtService.extractUsernameIfValid(String token)`:
1. Parsea el token como `SignedJWT`.
2. Verifica explícitamente que el encabezado declare `JWSAlgorithm.HS256` (previene ataques de degradación de algoritmo como `alg: none`).
3. Verifica la firma criptográfica con `MACVerifier(secretBytes)`.
4. Verifica que exista `exp` y que `exp` sea posterior a `Instant.now()`.
5. Retorna `Optional<String>` con el `subject` (username) únicamente si todas las validaciones se cumplen.

A continuación, `JwtAuthenticationFilter` **no confía únicamente en los claims del JWT**: consulta `usuarioRepository.findByUsername(username)` en PostgreSQL en cada petición protegida y exige que `usuario.isActivo()` sea `true`. Los roles (`ROLE_<ROL>`) y datos de `AuthenticatedUser` se cargan desde el registro actualizado de PostgreSQL, lo que garantiza que un empleado desactivado quede bloqueado de inmediato aunque su JWT aún no haya expirado (`RF-02`, `RF-03`).

### 4.3 Diagrama Mermaid: Autenticación de una petición protegida

```mermaid
flowchart TD
    A["Solicitud HTTP a /api/**"] --> B{"¿Método de escritura (POST/PUT/PATCH/DELETE)?"}
    B -- "Sí" --> C["OriginValidationFilter: valida Origin / Referer vs Host"]
    C -- "Inválido o cross-origin" --> E403O["403 Forbidden: Origen de solicitud no permitido"]
    C -- "Válido" --> D["CsrfFilter: compara X-XSRF-TOKEN vs cookie XSRF-TOKEN"]
    D -- "Faltante o distinto" --> E403C["403 Forbidden: Token CSRF faltante o inválido"]
    D -- "Válido" --> F["JwtAuthenticationFilter"]
    B -- "No (GET)" --> F
    F --> G{"¿Cabecera X-Tab-Id válida (32 hex)?"}
    G -- "No (sin fallback)" --> U["SecurityContext anónimo"]
    G -- "Sí" --> H{"¿Existe cookie COMERCIALPOS_AUTH_{tabId}?"}
    H -- "No (sin fallback)" --> U
    H -- "Sí" --> I{"¿Firma HS256 válida y no expirada?"}
    I -- "No" --> U
    I -- "Sí" --> J{"¿Usuario existe en PostgreSQL y activo == true?"}
    J -- "No" --> U
    J -- "Sí" --> K["Pobla SecurityContext con AuthenticatedUser + ROLE_{ROL}"]
    U --> L{"¿Ruta pública?"}
    L -- "No" --> E401["401 Unauthorized: Autenticación requerida o sesión inválida"]
    L -- "Sí" --> OK["Controlador"]
    K --> M{"¿Cumple reglas RBAC (SecurityConfig + @PreAuthorize)?"}
    M -- "No" --> E403R["403 Forbidden: No tiene permisos para acceder a este recurso"]
    M -- "Sí" --> OK
```

---

## 5. Cookies HttpOnly

### 5.1 Justificación de diseño (evolución Fase 7B → 9A.2.1 → 9A.2.2)

En la Fase 7B inicial, el JWT se guardaba únicamente en memoria de React (`inMemoryAccessToken`), lo que provocaba la pérdida de sesión al presionar `F5`. Guardar el JWT en `localStorage` o `sessionStorage` fue descartado deliberadamente porque cualquier script inyectado vía XSS podría exfiltrar el token directamente. Por ello, a partir de la Fase 9A.2.1 (y extendido por pestaña en la Fase 9A.2.2), el JWT se transmite únicamente mediante cookies `HttpOnly` emitidas por el backend.

### 5.2 Configuración real verificada (**IMPLEMENTADO / VERIFICADO**)

Implementada en `AuthCookieService.java`, `JwtProperties.java`, `application.yml` y `compose.yaml`:

| Atributo de la cookie | Valor real implementado | Justificación técnica |
| :--- | :--- | :--- |
| **Nombre** | `COMERCIALPOS_AUTH_<tabId>` | Aísla la cookie de cada pestaña dentro del contenedor de cookies del navegador. |
| **`HttpOnly`** | `true` (siempre) | Impide que JavaScript (`document.cookie`) lea o modifique el JWT. |
| **`SameSite`** | `Lax` (`AUTH_COOKIE_SAMESITE: Lax`) | Evita envío automático de la cookie en peticiones `POST` entre sitios externos, complementando la protección CSRF. |
| **`Path`** | `/api` (`AUTH_COOKIE_PATH`) | Limita el envío de la cookie únicamente a los endpoints REST del backend (`/api/**`), excluyendo archivos estáticos de la SPA. |
| **`Max-Age`** | `28800` segundos (8 horas) en login; `0` en logout | Alineado con la expiración `exp` del JWT para turnos laborales locales. |
| **`Secure`** | `true` por defecto en `application.yml` (`AUTH_COOKIE_SECURE:true`); `false` explícito en `compose.yaml` (`AUTH_COOKIE_SECURE:-false`) | Garantiza seguridad por defecto (*secure by default*) en despliegues HTTPS de producción, permitiendo el funcionamiento en desarrollo local HTTP (`http://127.0.0.1:3000`). |

### 5.3 Diferencias entre desarrollo local HTTP y producción HTTPS

| Aspecto | Despliegue actual en desarrollo local (HTTP loopback) | Producción real / futuro acceso LAN (HTTPS — **PENDIENTE / RECOMENDADO**) |
| :--- | :--- | :--- |
| **Alcance de red y protocolo** | `http://127.0.0.1:3000` (limitado estrictamente a la computadora local; no expuesto a la LAN). | `https://<dominio-o-ip-local>` con publicación de red ajustada en `compose.yaml` y certificado TLS válido en Nginx. |
| **`AUTH_COOKIE_SECURE`** | `false` (configurado explícitamente en `compose.yaml` y `.env.example`, **VERIFICADO** en HTTP local). | `true` (**IMPLEMENTADO** como valor por defecto en `application.yml`, pero **PENDIENTE de verificación** sobre HTTPS real; aplica tanto a `COMERCIALPOS_AUTH_<tabId>` como a `XSRF-TOKEN`). |
| **Confidencialidad en tránsito** | Las cabeceras HTTP, credenciales de login y cookies viajan sin cifrado TLS dentro del loopback local (`127.0.0.1`). | Todo el tráfico (login, cookies, CSRF y datos comerciales) viaja cifrado con TLS. |
| **Web Locks API (`navigator.locks`)** | Disponible y **VERIFICADO** en `127.0.0.1` (contexto seguro según especificación W3C). El respaldo por `BroadcastChannel` usando `claimId` está **IMPLEMENTADO** para contextos HTTP no seguros, pero **no verificado en red LAN** al operar solo en `127.0.0.1`. | Disponible siempre bajo HTTPS en cualquier equipo de la red local. |

---

## 6. Sesiones independientes por pestaña

### 6.1 Problema resuelto

Para las demostraciones operativas y académicas del TFT es necesario operar simultáneamente tres pestañas normales en un mismo perfil de Chrome (`admin`, `esme` e `inventario.prueba`). Debido a que todos los navegadores comparten un único almacén de cookies por origen (`http://127.0.0.1:3000`), una cookie única (`COMERCIALPOS_AUTH`) provocaba que el inicio de sesión en una segunda pestaña sobrescribiera la identidad de la primera.

### 6.2 Arquitectura implementada (**IMPLEMENTADO / VERIFICADO**)

1. **Identificador de pestaña `tabId` de 128 bits (`frontend/src/services/tabSession.ts`):**
   - Cada pestaña genera un identificador criptográficamente aleatorio de 16 bytes (`crypto.getRandomValues(new Uint8Array(16))`), codificado en 32 caracteres hexadecimales minúsculas (`/^[0-9a-f]{32}$/`).
   - Se almacena exclusivamente en `sessionStorage` bajo la clave `comercialpos_tab_id` (aislado por pestaña y persistente tras `F5`). **El JWT nunca se guarda en `sessionStorage` ni en `localStorage`.**
   - `tabId` es tratado como un selector sensible de sesión: nunca se incluye en URLs, nunca se imprime en logs y **nunca se transmite por `BroadcastChannel`**.
2. **Cabecera `X-Tab-Id` y selección exclusiva en backend (`apiClient.ts`, `AuthCookieService.java`, `JwtAuthenticationFilter.java`):**
   - Toda petición realizada por `apiClient.ts` incluye `X-Tab-Id: <tabId>` y `credentials: 'include'`.
   - El backend valida `X-Tab-Id` estrictamente contra `^[0-9a-f]{32}$`.
   - `JwtAuthenticationFilter` busca únicamente la cookie `COMERCIALPOS_AUTH_<tabId>`. Si falta `X-Tab-Id`, es inválido o la cookie exacta no existe o caducó, **no realiza ningún fallback** a cookies de otras pestañas, a la cookie legada `COMERCIALPOS_AUTH` ni a `Authorization: Bearer`: la petición queda sin autenticar (`401`).
   - El `tabId` por sí solo no autentica ni otorga privilegios; únicamente selecciona qué cookie `HttpOnly` firmada con `HS256` debe validar el servidor.
3. **Recuperación después de `F5` y protección frente a respuestas obsoletas (`AuthContext.tsx`):**
   - Al cargar o recargar la página, `AuthProvider` inicia con `isInitializing = true`, muestra `SessionLoadingScreen` (`"Verificando sesión..."`), ejecuta `await initializeTabSession()` y luego consulta `GET /api/auth/me` con el `X-Tab-Id` preservado en `sessionStorage`.
   - `AuthContext` mantiene un contador monotónico `sessionEpochRef` (que se incrementa en cada `login`, `logout` o respuesta `401`) junto con un `AbortController` (`activeAbortRef`). Cualquier respuesta que llegue de una época anterior es abortada o descartada, evitando que datos de un empleado aparezcan tras cambiar de sesión.
4. **Detección de pestañas duplicadas sin divulgar `tabId` (`tabSession.ts`):**
   - Cuando el usuario usa la función *"Duplicar pestaña"* de Chrome, el navegador clona el contenido de `sessionStorage`.
   - Para resolver la colisión **antes** de llamar a `GET /api/auth/me` y sin transmitir `tabId`, cada pestaña guarda en `sessionStorage` un segundo identificador independiente de 128 bits llamado `claimId` (`comercialpos_tab_claim`), que nunca se envía al servidor ni se relaciona con ninguna cookie.
   - **Mecanismo primario (Web Locks API):** al arrancar, la pestaña solicita un bloqueo exclusivo `navigator.locks.request('comercialpos_tab_claim_' + claimId, { ifAvailable: true })` que mantiene retenido hasta `pagehide`.
     - En una recarga **`F5`**, el documento anterior libera el bloqueo al descargarse; la pestaña recargada adquiere el bloqueo (con un reintento breve de `70 ms` si fuera necesario), conserva su `tabId` y mantiene la sesión.
     - En una **pestaña duplicada**, la pestaña original sigue abierta reteniendo el bloqueo; la pestaña duplicada detecta la colisión, genera de inmediato un nuevo par (`tabId`, `claimId`), adquiere su propio bloqueo y ejecuta `GET /api/auth/me` con el nuevo `tabId` (recibe `401` y abre `/login` limpia, manteniendo intacta la sesión de la pestaña original).
   - **Mecanismo de respaldo (cuando `navigator.locks` no está disponible, p. ej., un eventual acceso HTTP en IP LAN):** está **IMPLEMENTADO** en `tabSession.ts` mediante `BroadcastChannel('comercialpos_tab_claim_v1')` intercambiando únicamente `{ type: 'CLAIM_CHECK' | 'CLAIM_HELD', claimId }` durante `80 ms`, sin divulgar `tabId` ni credenciales *(no verificado aún en red LAN porque el despliegue actual está restringido a `127.0.0.1`, donde opera Web Locks)*.
5. **Limpieza controlada de cookies legadas y caducadas (`AuthCookieService.cleanupLegacyAndExpiredCookies`):**
   - Al ejecutar `login` o `logout`, el backend expira automáticamente (`Max-Age=0`) la antigua cookie `COMERCIALPOS_AUTH` (en `Path=/` y `Path=/api`) y cualquier cookie `COMERCIALPOS_AUTH_<otroTabId>` cuyo JWT esté expirado, corrupto o tenga sufijo inválido, **sin tocar cookies vigentes de otras pestañas**.

### 6.3 Diagrama Mermaid: Tres sesiones independientes por pestaña

```mermaid
sequenceDiagram
    participant T1 as "Pestaña 1 (sessionStorage: tab1)"
    participant T2 as "Pestaña 2 (sessionStorage: tab2)"
    participant T3 as "Pestaña 3 (sessionStorage: tab3)"
    participant Jar as "Cookie Jar compartido (Chrome 127.0.0.1:3000)"
    participant API as "Backend (JwtAuthenticationFilter)"

    Note over Jar: Cookies activas: COMERCIALPOS_AUTH_{tab1}, {tab2} y {tab3}

    T1->>Jar: F5 -> GET /api/auth/me (X-Tab-Id: tab1)
    Jar->>API: Envía todas las cookies /api + X-Tab-Id: tab1
    API->>API: Lee SOLO COMERCIALPOS_AUTH_{tab1} -> valida JWT y activo
    API-->>T1: 200 OK (admin / ADMINISTRADOR)

    T2->>Jar: F5 -> GET /api/auth/me (X-Tab-Id: tab2)
    Jar->>API: Envía todas las cookies /api + X-Tab-Id: tab2
    API->>API: Lee SOLO COMERCIALPOS_AUTH_{tab2} -> valida JWT y activo
    API-->>T2: 200 OK (esme / CAJERO)

    T3->>Jar: F5 -> GET /api/auth/me (X-Tab-Id: tab3)
    Jar->>API: Envía todas las cookies /api + X-Tab-Id: tab3
    API->>API: Lee SOLO COMERCIALPOS_AUTH_{tab3} -> valida JWT y activo
    API-->>T3: 200 OK (inventario.prueba / ENCARGADO_INVENTARIO)
```

---

## 7. Protección CSRF

Debido a que el navegador adjunta cookies automáticamente en las peticiones hacia el origen del servidor, todo esquema basado en cookies `HttpOnly` requiere defensa explícita contra **Cross-Site Request Forgery (CSRF)**.

### 7.1 Implementación verificada (**IMPLEMENTADO / VERIFICADO**)

ComercialPOS implementa el patrón **Double-Submit Cookie** soportado nativamente por Spring Security (`SecurityConfig.java`, `CsrfCookieFilter.java`, `AuthController.java`, `apiClient.ts`):

- **Repositorio de tokens:** `CookieCsrfTokenRepository.withHttpOnlyFalse()` con `Path=/`, `SameSite=Lax` y `Secure` sincronizado con `AUTH_COOKIE_SECURE`. La cookie `XSRF-TOKEN` es deliberadamente legible por JavaScript del mismo origen (`HttpOnly=false`) para que React pueda copiar su valor en una cabecera personalizada.
- **Manejador de solicitud:** `CsrfTokenRequestAttributeHandler` con `setCsrfRequestAttributeName(null)`, evitando el enmascaramiento XOR incompatible con lectura directa de `document.cookie` y asegurando resolución inmediata del token.
- **Estrategia de sesión *stateless*:** `.sessionAuthenticationStrategy(new NullAuthenticatedSessionStrategy())`. Esta configuración fue clave tras detectar en pruebas reales que, bajo `STATELESS`, el `CsrfAuthenticationStrategy` por defecto interpretaba cada `GET /api/auth/me` como una autenticación nueva y rotaba `XSRF-TOKEN` en cada lectura, provocando condiciones de carrera `403` entre pestañas simultáneas. Con `NullAuthenticatedSessionStrategy`, `XSRF-TOKEN` se mantiene estable entre pestañas mientras **toda operación de escritura sigue exigiendo coincidencia estricta entre cookie y cabecera**.
- **Alcance de protección:** aplica sin excepciones a todos los métodos `POST`, `PUT`, `PATCH` y `DELETE`, incluyendo `/api/auth/login`, `/api/auth/logout`, `/api/usuarios`, `/api/categorias`, `/api/productos` y `/api/variantes`.
- **Integración en React (`apiClient.ts`):** antes de cada petición mutante, `apiRequest` lee `XSRF-TOKEN` desde `document.cookie`; si aún no existe, solicita `GET /api/auth/csrf` y relee la cookie, enviándola finalmente en la cabecera `X-XSRF-TOKEN`.
- **Respuesta ante fallo:** `SecurityConfig` captura `CsrfException` en `accessDeniedHandler` y devuelve `403 FORBIDDEN` con el mensaje JSON `"Token CSRF faltante o inválido"`.

---

## 8. Validación Origin/Referer

Como capa defensiva adicional previa a `CsrfFilter`, ComercialPOS implementa `OriginValidationFilter.java` (**IMPLEMENTADO / VERIFICADO**).

### 8.1 Funcionamiento real

1. Los métodos de solo lectura seguros (`GET`, `HEAD`, `OPTIONS`, `TRACE`) continúan sin restricción de origen en este filtro.
2. Para cualquier método mutante (`POST`, `PUT`, `PATCH`, `DELETE`), incluidos `POST /api/auth/login` y `POST /api/auth/logout`:
   - Si existe la cabecera `Origin`, valida que no sea `"null"` y que su esquema, host y puerto efectivo coincidan exactamente con el origen esperado de la petición.
   - Si `Origin` está ausente pero existe `Referer`, aplica la misma validación sobre la URL de `Referer`.
   - El esquema esperado se resuelve desde `X-Forwarded-Proto` (enviado por Nginx) o `request.getScheme()`; el host y puerto esperados se resuelven desde la cabecera `Host`.
3. Para que la comparación de puerto funcione correctamente detrás de Nginx en `http://127.0.0.1:3000`, `frontend/nginx.conf` utiliza `proxy_set_header Host $http_host;` (que conserva `:3000`, a diferencia de `$host` que omitía el puerto).
4. Si la validación falla, el filtro corta inmediatamente la cadena antes de llegar a los controladores y responde `403 Forbidden` con JSON `"Origen de solicitud no permitido"`.

---

## 9. Autorización RBAC

El control de acceso basado en roles (**RBAC**) diferencia los tres actores oficiales definidos en `docs/01_objetivos.md` a `docs/06_diseno_base_de_datos.md`:

- **`ADMINISTRADOR`** *(interfaz: Gerente / Dueño)*
- **`ENCARGADO_INVENTARIO`** *(interfaz: Encargado de inventario)*
- **`CAJERO`** *(interfaz: Cajero)*

La restricción a nivel de base de datos se aplica mediante `CHECK (rol IN ('ADMINISTRADOR', 'ENCARGADO_INVENTARIO', 'CAJERO'))` en `V2__tres_roles_y_metas_mensuales.sql`, en el enum `RolUsuario.java`, en las reglas HTTP de `SecurityConfig.java` y en anotaciones `@PreAuthorize` en los controladores.

### 9.1 Matriz de permisos (distinguiendo módulos implementados y pendientes)

| Recurso / Operación | Ruta API | `ADMINISTRADOR` | `ENCARGADO_INVENTARIO` | `CAJERO` | Estado real |
| :--- | :--- | :---: | :---: | :---: | :--- |
| Inicio de sesión / CSRF / Logout | `POST /api/auth/login`, `GET /api/auth/csrf`, `POST /api/auth/logout` | Permitido | Permitido | Permitido | **IMPLEMENTADO / VERIFICADO** |
| Perfil de sesión actual | `GET /api/auth/me` | Permitido | Permitido | Permitido | **IMPLEMENTADO / VERIFICADO** |
| Listar y crear empleados (`CAJERO` / `ENCARGADO_INVENTARIO`) | `GET`, `POST /api/usuarios` | Permitido | `403` | `403` | **IMPLEMENTADO / VERIFICADO** |
| Editar o activar/desactivar empleados (`RF-02`) | `PUT`/`PATCH /api/usuarios/{id}` | Previsto | `403` | `403` | **PENDIENTE** |
| Consultar categorías, productos y variantes | `GET /api/categorias/**`, `/api/productos/**`, `/api/variantes/**` | Permitido | Permitido | Permitido | **IMPLEMENTADO / VERIFICADO** |
| Crear y editar categorías, productos, variantes y precios | `POST`, `PUT /api/categorias/**`, `/api/productos/**`, `/api/variantes/**` | Permitido | `403` | `403` | **IMPLEMENTADO / VERIFICADO** |
| Entradas de mercancía, correcciones y bajas por daños | `/api/inventario/**` | Regla RBAC lista | Regla RBAC lista | `403` (regla RBAC lista) | **PENDIENTE** *(regla RBAC implementada y verificada con arnés de pruebas; módulo comercial pendiente)* |
| Ventas presenciales, clientes, Plan Separe, abonos y caja | `/api/ventas/**`, `/api/clientes/**`, `/api/planes-separe/**`, `/api/caja/**` | Regla RBAC lista | `403` (regla RBAC lista) | Regla RBAC lista | **PENDIENTE** *(regla RBAC implementada y verificada con arnés de pruebas; módulos comerciales pendientes)* |
| Analíticas gerenciales, metas y cierre mensual PDF | `/api/admin/**`, `/api/analiticas/**`, `/api/metas/**` | Regla RBAC lista | `403` (regla RBAC lista) | `403` (regla RBAC lista) | **PENDIENTE** *(regla RBAC implementada; módulos y migración futura de cierres pendientes)* |

> **Regla crítica de catálogo e inventario:** aunque `ADMINISTRADOR` edita productos, variantes y precios en `/api/variantes/{id}`, los DTOs `VarianteRequest` excluyen cualquier campo de stock; `stockFisico` y `stockReservado` inician siempre en `0` y no pueden alterarse desde el módulo de catálogo (**IMPLEMENTADO / VERIFICADO**).

### 9.2 Diagrama Mermaid: Autorización por roles (RBAC)

```mermaid
flowchart LR
    U["Usuario autenticado (JWT HttpOnly + activo en PostgreSQL)"] --> R{"Rol asignado en BD"}

    R -- "ADMINISTRADOR (Gerente / Dueño)" --> A1["Empleados (/api/usuarios)"]
    R -- "ADMINISTRADOR (Gerente / Dueño)" --> A2["Catálogo CRUD (/api/categorias, /productos, /variantes)"]
    R -- "ADMINISTRADOR (Gerente / Dueño)" --> A3["Inventario, Ventas, Caja, Analíticas y Metas (reglas RBAC)"]

    R -- "ENCARGADO_INVENTARIO" --> I1["Catálogo solo lectura (GET)"]
    R -- "ENCARGADO_INVENTARIO" --> I2["Operaciones de inventario (/api/inventario/** - pendiente)"]
    R -- "ENCARGADO_INVENTARIO" --> I3["403 Forbidden: Empleados, escritura de Catálogo, Ventas, Caja, Metas"]

    R -- "CAJERO" --> C1["Catálogo y existencias solo lectura (GET)"]
    R -- "CAJERO" --> C2["Ventas, Clientes, Plan Separe y Mi caja (pendiente)"]
    R -- "CAJERO" --> C3["403 Forbidden: Empleados, escritura de Catálogo, Inventario manual, Analíticas"]
```

---

## 10. Protección de rutas: frontend vs. backend

Un principio fundamental de seguridad web es que **el frontend nunca constituye una barrera de seguridad real**, ya que cualquier usuario puede inspeccionar o modificar el código JavaScript en el navegador o enviar peticiones directas al proxy `/api`.

| Capa | Componentes reales | Función exacta | Limitación inherente |
| :--- | :--- | :--- | :--- |
| **Frontend (UX y navegación)** | `ProtectedRoute.tsx`, `App.tsx`, `AppLayout.tsx`, `navigation.ts` | Redirige al panel correspondiente según `GET /api/auth/me` (`/admin/*`, `/cajero/*`, `/inventario/*`), oculta menús ajenos al rol y muestra `"Permisos insuficientes"` con botón `"Volver a mi panel"` si el usuario navega manualmente a una URL restringida por `allowedRoles`. | Puede ser evadida modificando el cliente o invocando `fetch` directamente; solo aporta usabilidad y prevención de errores operativos. |
| **Backend (Autorización efectiva)** | `SecurityConfig.java`, `JwtAuthenticationFilter.java`, `@PreAuthorize` en `UsuarioController`, `CategoriaController`, `ProductoController`, `VarianteController` | Valida criptográficamente el JWT en la cookie `HttpOnly` de la pestaña, comprueba `activo == true` en PostgreSQL y exige el rol requerido antes de ejecutar cualquier lógica o consulta de negocio. | Ninguna petición no autorizada puede leer ni modificar datos en PostgreSQL incluso si se elude completamente la interfaz React. |

---

## 11. Gestión segura de empleados

El registro y listado de personal (`RF-02`) se encuentra implementado en `UsuarioController.java`, `UsuarioService.java`, `CreateUsuarioRequest.java`, `UsuarioResponse.java` y la interfaz `EmpleadosPage.tsx` (`/admin/empleados`) (**IMPLEMENTADO / VERIFICADO**).

### 11.1 Controles implementados

1. **Acceso exclusivo de `ADMINISTRADOR`:** protegido simultáneamente por `SecurityConfig` (`/api/usuarios/** → hasRole("ADMINISTRADOR")`), `@PreAuthorize("hasRole('ADMINISTRADOR')")` en `UsuarioController` y `ProtectedRoute allowedRoles={['ADMINISTRADOR']}` en React. No existe registro público de usuarios.
2. **Restricción estricta de roles creables:** `UsuarioService.crearEmpleado(...)` rechaza con `400 Bad Request` cualquier intento de crear un segundo `ADMINISTRADOR` o un rol inexistente; únicamente acepta `CAJERO` o `ENCARGADO_INVENTARIO`.
3. **Validación de entradas (`CreateUsuarioRequest`):**
   - `nombreCompleto`: obligatorio, 2 a 120 caracteres.
   - `username`: obligatorio, 3 a 50 caracteres, patrón `^[a-zA-Z0-9._-]+$`, unicidad verificada insensible a mayúsculas (`existsByUsernameIgnoreCase` → `409 Conflict` si está duplicado) y respaldada por `UNIQUE` en PostgreSQL.
   - `password`: obligatoria, validada en `CreateUsuarioRequest` con `@Size(min = 8, max = 72)` y en `EmpleadosPage.tsx` con `password.length` entre 8 y 72 **caracteres** (`UTF-16` / `String.length()`). **Limitación identificada (PENDIENTE):** esta validación controla el número de *caracteres* y **no** verifica explícitamente el límite técnico de **72 bytes UTF-8** de BCrypt; una contraseña con caracteres multibyte UTF-8 (como `ñ`, vocales acentuadas o emojis) y `<= 72` caracteres podría superar los 72 bytes UTF-8 y provocar una excepción en `BCryptPasswordEncoder`.
   - No se aceptan campos arbitrarios de privilegios ni banderas `activo` desde el cliente.
4. **Protección de datos sensibles:** al registrar un empleado, se genera de inmediato el hash unidireccional de `password` mediante `BCryptPasswordEncoder` (**hashing con BCrypt y *salt* aleatorio**); `UsuarioResponse` incluye solo `id`, `username`, `nombreCompleto`, `rol`, `activo` y `creadoEn` (jamás `password` ni `passwordHash`). En React (`EmpleadosPage.tsx`), el estado del campo contraseña se limpia de inmediato tras un registro exitoso o ante error `401`.
5. **Inicialización controlada del primer administrador (`AdminBootstrapInitializer.java`):** al arrancar Spring Boot, si no existe ningún usuario con rol `ADMINISTRADOR` en PostgreSQL, crea el administrador inicial usando variables de entorno (`APP_BOOTSTRAP_ADMIN_USERNAME`, `APP_BOOTSTRAP_ADMIN_PASSWORD`, `APP_BOOTSTRAP_ADMIN_NAME`). Si ya existe al menos un administrador, omite la operación sin sobrescribir cuentas ni contraseñas.

### 11.2 Aspectos pendientes de `RF-02` (**PENDIENTE**)

- Endpoints y UI para **editar datos de empleados**, **activar/desactivar cuentas** (`activo = false`) y **restablecer contraseñas** por parte del `ADMINISTRADOR` (el bloqueo real de usuarios desactivados en login y en peticiones con JWT vigente ya está **IMPLEMENTADO y VERIFICADO** en backend).

---

## 12. Cierre de sesión y expiración

### 12.1 Comportamiento real del cierre de sesión (**IMPLEMENTADO / VERIFICADO**)

1. Al pulsar **"Cerrar sesión"** en `AppLayout.tsx`, `AuthContext.logout(...)` avanza `sessionEpochRef`, aborta peticiones en curso y ejecuta `POST /api/auth/logout` con `X-Tab-Id` y `X-XSRF-TOKEN`.
2. `AuthController.logout(...)` valida `X-Tab-Id` (`400` si falta o es inválido), emite `Set-Cookie: COMERCIALPOS_AUTH_<tabId>=; Path=/api; Max-Age=0; HttpOnly; SameSite=Lax`, ejecuta la limpieza de cookies legadas/caducadas (sin tocar cookies válidas de otras pestañas) y limpia `SecurityContextHolder`.
3. El navegador elimina únicamente la cookie de esa pestaña; las demás pestañas abiertas conservan sus cookies intactas y continúan operando normalmente.
4. Cualquier solicitud posterior desde la pestaña cerrada hacia `GET /api/auth/me` u otros endpoints protegidos devuelve `401 Unauthorized`.

### 12.2 Aclaración técnica sobre revocación de JWT (sin lista negra en servidor)

Con estricto apego a la implementación real, debe dejarse constancia de que **ComercialPOS no implementa revocación inmediata (blacklist o tabla de sesiones) de JWT en el servidor**:

- El cierre de sesión elimina la cookie `HttpOnly` del navegador del usuario, impidiendo nuevas peticiones autenticadas desde esa pestaña.
- Sin embargo, debido a que la verificación es *stateless*, si un atacante hubiese capturado previamente el valor crudo del JWT fuera del navegador (por ejemplo, interceptando tráfico HTTP sin TLS en una red local), dicho token permanecería criptográficamente válido hasta que venza su tiempo de expiración (`exp = 8 horas`) o hasta que el `ADMINISTRADOR` desactive la cuenta en PostgreSQL (`activo = false`) o rote `JWT_SECRET`.

### 12.3 Diagrama Mermaid: Cierre de sesión individual

```mermaid
sequenceDiagram
    actor Cajero as "Cajero (Pestaña 2)"
    participant T2 as "React Pestaña 2 (tab2)"
    participant Jar as "Cookie Jar Chrome"
    participant API as "AuthController / AuthCookieService"
    participant T1 as "Pestaña 1 (admin / tab1)"

    Cajero->>T2: Clic en "Cerrar sesión"
    T2->>T2: Incrementa sessionEpoch y aborta peticiones pendientes
    T2->>API: POST /api/auth/logout (X-Tab-Id: tab2, X-XSRF-TOKEN, Origin)
    API->>API: Valida Origin, CSRF y X-Tab-Id (32 hex)
    API-->>Jar: 200 OK + Set-Cookie COMERCIALPOS_AUTH_{tab2} (Max-Age=0, Path=/api)
    Note over Jar: Elimina SOLO cookie de tab2; tab1 y tab3 permanecen intactas
    T2->>T2: Limpia user = null y redirige a /login

    T2->>API: GET /api/auth/me (X-Tab-Id: tab2)
    API-->>T2: 401 Unauthorized

    T1->>API: GET /api/auth/me (X-Tab-Id: tab1)
    API-->>T1: 200 OK (admin sigue autenticado)
```

---

## 13. Pruebas de seguridad

### 13.1 Pruebas automatizadas verificadas (`.\mvnw.cmd test` — **BUILD SUCCESS**)

La última ejecución verificada de Maven Surefire (`backend/`) registró **23 pruebas ejecutadas, 0 fallos, 0 errores, 0 omitidas** en `35.454 s`, y la compilación de frontend (`npm run build`: `tsc && vite build`) finalizó con **0 errores TypeScript** (57 módulos).

| Suite de prueba | Cant. | Escenarios verificados | Resultado esperado | Resultado verificado |
| :--- | :---: | :--- | :--- | :--- |
| `AdminBootstrapInitializerTest` | 3 | Creación del primer `ADMINISTRADOR` con BCrypt si no existe; omisión si ya existe; omisión segura si faltan variables de entorno. | 3/3 exitosas, contraseña siempre hasheada. | **3/3 OK** |
| `AuthSecurityIntegrationTest` | 8 | 1) 3 sesiones simultáneas (`ADMINISTRADOR`, `CAJERO`, `ENCARGADO_INVENTARIO`) en un mismo cookie jar con F5, roles cruzados `403`, pestaña duplicada `401` y logout independiente.<br>2) `X-Tab-Id` ausente/inválido (`400`/`401`) sin *fallback* a otra cookie, cookie legada ni `Bearer`.<br>3) Limpieza de cookie legada y cookies caducadas sin tocar sesiones vigentes.<br>4) Rechazo `403` de `Origin` cruzado, `Origin: null` y ausencia de CSRF en login y escrituras.<br>5) Emisión de `XSRF-TOKEN` en `GET /api/auth/csrf`.<br>6) Contraseña incorrecta o usuario desactivado en login (`401`).<br>7) JWT manipulado, expirado o usuario desactivado en BD (`401`).<br>8) Matriz RBAC definitiva por pestaña. | `200`/`400`/`401`/`403` según caso; `HttpOnly`, `SameSite=Lax`, `Path=/api`, `Max-Age=28800`. | **8/8 OK** |
| `UsuarioManagementTest` | 6 | Creación de empleado con BCrypt sin exponer contraseña/hash (`201`); listado seguro (`200`); username duplicado (`409`); bloqueo de rol `ADMINISTRADOR`/inválido (`400`); acceso prohibido a `CAJERO`/`ENCARGADO_INVENTARIO` (`403`) y sin autenticación (`401`); autenticación en nueva pestaña con cookie `HttpOnly` y `/api/auth/me` (`200`). | Validaciones estrictas y cero fugas de contraseñas/hashes. | **6/6 OK** |
| `CatalogoManagementTest` | 6 | CRUD categorías + duplicado (`409`); lectura para 3 roles (`200`) y bloqueo escritura para `CAJERO`/`ENCARGADO_INVENTARIO` (`403`) y anónimo (`401`); creación de producto y validación categoría inexistente (`404`) / inactiva (`400`); variantes calzado/maquillaje/artículo simple (`"Estándar"`) con stock inicial `0`; edición de variante sin alterar stock (`stockFisico`/`stockReservado`) + SKU duplicado (`409`) + precios `<= 0` (`400`); creación válida `"Calzado"` (`201`) y rechazo de JSON vacío o doblemente serializado (`400`). | Integridad RBAC, stock no editable desde catálogo y validaciones `400`/`404`/`409`. | **6/6 OK** |

### 13.2 Investigación de la variación histórica: de 28 pruebas a 23 pruebas

Al revisar el historial entre la **Fase 9A.2.1** (28 pruebas) y la **Fase 9A.2.2** (23 pruebas), se verificó directamente el código de las cuatro suites de pruebas:

- `AdminBootstrapInitializerTest` mantuvo **3** métodos `@Test`.
- `UsuarioManagementTest` mantuvo **6** métodos `@Test`.
- `CatalogoManagementTest` mantuvo **6** métodos `@Test`.
- La variación de **-5 métodos `@Test`** ocurrió exclusivamente en `AuthSecurityIntegrationTest` (de **13** a **8** métodos `@Test`), debido a una **consolidación de múltiples métodos pequeños en pruebas compuestas más amplias**, incorporando simultáneamente nuevos escenarios multipestaña y de seguridad:

| Métodos en Fase 9A.2.1 (13 `@Test`) | Mapeo exacto en Fase 9A.2.2 (8 `@Test`) | Análisis de cobertura |
| :--- | :--- | :--- |
| `loginExitosoEmiteCookieHttpOnly...` + `logoutEliminaCookieHttpOnly...` (2) | Consolidados en `tresSesionesSimultaneasEnUnMismoNavegador...` (1) | **Ampliada:** añade convivencia de 3 cookies en un mismo jar, F5 simultáneo, bloqueo cruzado con cookie admin presente y pestaña duplicada `401`. |
| `meSinTokenRetorna401` (1) | Reemplazado y ampliado en `tabIdInvalidoOAusenteNoHaceFallback...` (1) | **Ampliada:** añade validación estricta de `X-Tab-Id` (`400`/`401`) y prueba de cero *fallback* frente a cookie legada, otra cookie y `Bearer`. |
| *(No existía)* | Nuevo: `loginLimpiaCookieLegadaYCookiesCaducadas...` (1) | **Nueva cobertura** de higiene de cookies. |
| `escrituraSinTokenCsrfValidoEsRechazadaCon403` (1) | Ampliado en `originCruzadoYCsrfFaltanteSonRechazados...` (1) | **Ampliada:** añade `Origin` cruzado, `Origin: null` y CSRF obligatorio en `POST /api/auth/login`. |
| `endpointCsrfEmiteCookieXsrfTokenParaSpa` (1) | Conservado igual (1) | Sin cambios. |
| `loginConContrasenaIncorrectaRetorna401` + `loginConUsuarioDesactivadoRetorna401` (2) | Consolidados en `loginConContrasenaIncorrectaOUsuarioDesactivadoRetorna401` (1) | **Equivalente** (mismas aserciones en 1 método). |
| `meConJwtInvalido...` + `meConJwtExpirado...` + `usuarioDesactivadoEnBd...` + `encargadoInventarioDesactivado...` (4) | Consolidados en `meConJwtInvalidoExpiradoODesactivadoEnBdRetorna401` (1) | **Observación transparente:** se consolidaron los 3 casos de fallo de token/inactivo, probando la rama `usuario.isActivo()` con `cajeroActivo`; el caso redundante separado específicamente para `encargadoInventarioActivo` desactivado dejó de existir como método independiente (aunque ejecuta exactamente el mismo código del filtro). |
| `rbacEncargadoInventario...` + `rbacPermisosDefinitivosGerenteYCajero` (2) | Consolidados en `rbacPermisosDefinitivosPorPestana` (1) | **Observación transparente:** se consolidó la matriz principal de los 3 roles y se complementó en el test multipestaña; algunas sondas individuales repetitivas (p. ej. `GET /api/analiticas/probe` explícito para `ENCARGADO_INVENTARIO`) quedaron resumidas dentro de las reglas comunes, lo que puede volverse a desglosar si se desea mayor granularidad por método. |

**Conclusión de la auditoría de pruebas:** la disminución de 28 a 23 métodos `@Test` responde principalmente a consolidación estructural en `AuthSecurityIntegrationTest` mientras se añadieron controles críticos nuevos (multipestaña, `Origin`, `X-Tab-Id` sin *fallback* y purga de cookies), señalando con transparencia los dos puntos de granularidad que podrían desdoblarse en métodos individuales en futuras iteraciones.

### 13.3 Pruebas reales integradas vía Nginx y validación manual en Chrome (**VERIFICADO**)

| Escenario probado | Canal de prueba | Resultado esperado | Resultado real verificado |
| :--- | :--- | :--- | :--- |
| Login simultáneo en 3 pestañas normales del mismo Chrome (`admin`, `esme`, `inventario.prueba`) | Validación manual en Chrome (`http://127.0.0.1:3000`) | Cada pestaña abre su panel propio con su nombre y rol sin sobrescribir las otras. | **VERIFICADO** |
| Recarga con `F5` en las 3 pestañas | Validación manual en Chrome + prueba HTTP vía Nginx | Cada pestaña muestra `"Verificando sesión..."` brevemente y conserva su identidad y ruta. | **VERIFICADO** |
| Duplicación de pestaña en Chrome | Validación manual en Chrome + prueba automatizada de aislamiento de nuevo `tabId` (`AuthSecurityIntegrationTest`) | La pestaña duplicada detecta colisión antes de `/me`, abre `/login` limpia (`401` en backend para nuevo `tabId`) y la pestaña original permanece activa. | **VERIFICADO** *(detección en navegador: validación manual en `127.0.0.1` con Web Locks; respaldo `BroadcastChannel` sin verificar en LAN)* |
| Logout en una pestaña | Validación manual en Chrome + prueba HTTP vía Nginx (`TAB2_LOGOUT=200`, `TAB2_AFTER=401`, `TAB1_STILL_ALIVE=200`) | Solo la pestaña que cierra sesión pierde acceso (`401`); las demás siguen autenticadas (`200`). | **VERIFICADO** |
| Rechazo de `Origin` cruzado (`https://evil.example`), falta de CSRF y `X-Tab-Id` inválido | Prueba HTTP real vía Nginx (`http://127.0.0.1:3000`) | `403` para `Origin` cruzado, `403` sin `X-XSRF-TOKEN`, `400` para `X-Tab-Id` inválido. | **VERIFICADO** (`403`, `403`, `400`) |
| Gestión de empleados y Catálogo bajo la nueva arquitectura | Prueba HTTP real vía Nginx (`GET /api/usuarios=200`, `GET /api/categorias=200`, `POST /api/categorias` con `{}` → `400`) + pruebas unitarias | Empleados y Catálogo operan normalmente exigiendo cookie de pestaña, `Origin` y CSRF. | **VERIFICADO** |

---

## 14. Riesgos conocidos y limitaciones

Con enfoque crítico y transparente, se documentan los riesgos y limitaciones que permanecen vigentes en la versión actual:

1. **Ausencia de aislamiento criptográfico completo entre pestañas del mismo origen:** al operar las tres sesiones en un mismo perfil de Chrome bajo `http://127.0.0.1:3000`, el almacén de cookies es compartido por origen. Si existiera una vulnerabilidad **XSS** en la aplicación, aunque `HttpOnly` impide leer el JWT en texto plano desde `document.cookie`, código JavaScript malicioso ejecutado en una pestaña podría realizar peticiones autenticadas usando la cookie activa de esa pestaña (o de otra pestaña si llegara a conocer su `tabId`). `HttpOnly` reduce el impacto de XSS (impide la exfiltración del token), pero **no elimina ni reemplaza la prevención contra XSS**.
2. **Acumulación de cookies de pestañas activas:** el backend purga automáticamente la cookie legada y cookies caducadas o inválidas al iniciar o cerrar sesión, pero si un usuario abre decenas de pestañas simultáneas (~25–30) sin cerrar sesión dentro de la ventana de 8 horas, el tamaño total de la cabecera `Cookie` podría aproximarse al límite por defecto de Nginx/Tomcat (`8 KB`).
3. **Ausencia de revocación inmediata de JWT en servidor:** como se explicó en la Sección 12.2, `POST /api/auth/logout` elimina la cookie del navegador, pero no mantiene una lista de denegación (*blacklist*) en base de datos ni en caché para invalidar un token extraído fuera del navegador antes de las 8 horas.
4. **Despliegue limitado a `127.0.0.1` sobre HTTP (`AUTH_COOKIE_SECURE=false`):** el despliegue actual publica los puertos únicamente en `127.0.0.1` (computadora local) sin cifrado TLS. Un eventual acceso desde otros equipos en red local (LAN) es una posibilidad futura que requerirá modificar los enlaces de red en `compose.yaml`, configurar HTTPS en Nginx y activar `AUTH_COOKIE_SECURE=true`.
5. **Contraseña temporal del usuario `admin` en desarrollo local:** para agilizar pruebas locales se configuró temporalmente una contraseña simplificada para la cuenta `admin` (mientras `POSTGRES_PASSWORD` y `JWT_SECRET` sí fueron rotados a valores criptográficamente fuertes en la Fase 8C.0C). Esta contraseña temporal representa un riesgo crítico si no se reemplaza antes de cualquier entrega o despliegue real.
6. **Validación de contraseñas por caracteres vs. límite de 72 bytes UTF-8 de BCrypt:** tanto `CreateUsuarioRequest` (`@Size(min = 8, max = 72)`) como `EmpleadosPage.tsx` (`password.length`) validan longitud en *caracteres* y no en *bytes UTF-8*. Si un usuario ingresara una contraseña larga con caracteres multibyte UTF-8 que exceda 72 bytes, `BCryptPasswordEncoder` rechazaría la entrada en tiempo de ejecución (**PENDIENTE** añadir validación por bytes UTF-8 en backend y frontend).
7. **Ausencia de limitación de intentos (*rate limiting*) y bloqueo temporal en `/api/auth/login`:** actualmente no existe limitación de tasa ni retardo progresivo contra ataques de fuerza bruta locales (**PENDIENTE / RECOMENDADO**).
8. **Cabeceras de seguridad HTTP en Nginx:** Spring Security aporta cabeceras por defecto en respuestas `/api` (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Cache-Control: no-cache`), pero `frontend/nginx.conf` aún no define `Content-Security-Policy` (CSP), `Strict-Transport-Security` (HSTS) ni `Referrer-Policy` para los recursos estáticos de la SPA (**RECOMENDADO**).

---

## 15. Recomendaciones de seguridad para despliegue real (**RECOMENDADO**)

Para llevar ComercialPOS desde la computadora local actual (`127.0.0.1`) a una operación real en comercio físico o a un eventual acceso en red local (LAN), se recomiendan las siguientes acciones obligatorias antes de la puesta en marcha:

1. **Habilitar HTTPS en Nginx, activar `AUTH_COOKIE_SECURE=true` y ajustar enlaces de red solo si se requiere LAN:** configurar TLS en `frontend/nginx.conf` (con certificado emitido para el host local o dominio interno), redirigir HTTP a HTTPS, habilitar HSTS, mantener `AUTH_COOKIE_SECURE=true` y exponer únicamente el puerto HTTPS necesario si se decide habilitar acceso LAN en el futuro (manteniendo PostgreSQL y el backend cerrados hacia la red externa).
2. **Reemplazar la contraseña temporal de `admin`:** rotar la contraseña del `ADMINISTRADOR` a una clave robusta (mínimo 12 caracteres alfanuméricos y símbolos) mediante entrada oculta y verificar la eliminación de cualquier respaldo temporal que contenga hashes obsoletos.
3. **Añadir validación de longitud en bytes UTF-8 (máximo 72 bytes):** incorporar una restricción de validación que compruebe `password.getBytes(StandardCharsets.UTF_8).length <= 72` en el backend (y su equivalente con `TextEncoder` en React) para alinear la validación del DTO con el límite técnico de BCrypt.
4. **Configurar cabeceras de endurecimiento en Nginx:** añadir `Content-Security-Policy` restrictiva (mitigación directa contra XSS), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` y `Referrer-Policy: same-origin` en el bloque `server` de Nginx.
5. **Implementar gestión completa del ciclo de vida de empleados (`RF-02`):** añadir endpoints y UI para editar, desactivar cuentas y restablecer contraseñas sin tocar PostgreSQL manualmente.
6. **Agregar *rate limiting* en `/api/auth/login`:** configurar `limit_req_zone` en Nginx (por ejemplo, 5–10 intentos por minuto por IP) para mitigar fuerza bruta sobre contraseñas de empleados.
7. **Evaluar sesiones opacas o revocación explícita si el sistema sale de red local:** si en el futuro ComercialPOS se expusiera a internet, considerar sesiones opacas en PostgreSQL/Redis o revocación por `jti` y expiraciones más cortas con *refresh token* rotatorio.
8. **Mantener política de respaldos cifrados y rotación periódica:** automatizar respaldos `pg_dump` fuera del repositorio Git y rotar `JWT_SECRET` y `POSTGRES_PASSWORD` ante incidentes o cambios de personal técnico.

---

## 16. Tabla de trazabilidad de seguridad

| Requisito / Control | Archivo(s) / Clase(s) responsable(s) | Mecanismo implementado | Prueba relacionada | Estado |
| :--- | :--- | :--- | :--- | :--- |
| **`RF-01` — Login con JWT y validación de usuario activo** | `AuthController.java`, `AuthService.java`, `JwtService.java`, `LoginPage.tsx` | Hashing y verificación con `BCrypt` y *salt* aleatorio, verificación `activo == true`, firma `HS256` (8 h), mensaje genérico `401`. | `AuthSecurityIntegrationTest` (`loginConContrasenaIncorrectaOUsuarioDesactivadoRetorna401`, `tresSesionesSimultaneas...`) + prueba real Nginx (`200`) | **IMPLEMENTADO / VERIFICADO** |
| **`RF-02` — Gestión segura de empleados (alta y listado)** | `UsuarioController.java`, `UsuarioService.java`, `CreateUsuarioRequest.java`, `UsuarioResponse.java`, `EmpleadosPage.tsx`, `AdminBootstrapInitializer.java` | Exclusivo `ADMINISTRADOR`, solo roles `CAJERO`/`ENCARGADO_INVENTARIO`, hashing `BCrypt` con *salt* aleatorio, unicidad `username` (`409`), sin exponer hashes. *(Edición, desactivación en UI y validación por 72 bytes UTF-8: pendientes).* | `UsuarioManagementTest` (6 pruebas), `AdminBootstrapInitializerTest` (3 pruebas) + prueba real Nginx (`GET /api/usuarios=200`) | **IMPLEMENTADO / VERIFICADO** *(parcial respecto a `RF-02` completo)* |
| **`RF-03` / `RNF-01` — Control de acceso RBAC (3 roles)** | `SecurityConfig.java`, `RolUsuario.java`, `V2__tres_roles_y_metas_mensuales.sql`, `@PreAuthorize`, `ProtectedRoute.tsx` | Reglas URL + `@PreAuthorize` + `CHECK` en PostgreSQL + verificación en cada petición de `activo == true` en BD. *(Endpoints comerciales de inventario, ventas, caja, Plan Separe, analíticas y metas aún **PENDIENTES**).* | `AuthSecurityIntegrationTest` (`rbacPermisosDefinitivosPorPestana` con `TestRbacProbeController`), `UsuarioManagementTest` (6), `CatalogoManagementTest` (6) | **IMPLEMENTADO / VERIFICADO** *(en auth, empleados y catálogo; reglas RBAC probadas con arnés para módulos **PENDIENTES**)* |
| **Cookies `HttpOnly` y configuración `Secure`/`SameSite`/`Path`** | `AuthCookieService.java`, `JwtProperties.java`, `application.yml`, `compose.yaml`, `.env.example` | Cookie `COMERCIALPOS_AUTH_<tabId>` con `HttpOnly`, `SameSite=Lax`, `Path=/api`, `Max-Age=28800`; `Secure=true` por defecto en `application.yml` y `false` en `compose.yaml` para `127.0.0.1` HTTP. | `AuthSecurityIntegrationTest` + verificación real vía Nginx en HTTP local *(atributo `Secure=true` bajo HTTPS: **PENDIENTE de verificación**)* | **IMPLEMENTADO / VERIFICADO** *(HTTP local)* |
| **Sesiones independientes por pestaña, F5 y pestañas duplicadas** | `tabSession.ts`, `apiClient.ts`, `AuthContext.tsx`, `SessionLoadingScreen.tsx`, `AuthCookieService.java`, `JwtAuthenticationFilter.java` | `tabId` (128 bits hex) + `claimId` independiente en `sessionStorage`, Web Locks (`navigator.locks`) + respaldo `BroadcastChannel` sin `tabId`, `X-Tab-Id` sin *fallback*, `sessionEpochRef` + `AbortController`, purga de cookies legadas/caducadas. | `AuthSecurityIntegrationTest` (`tresSesionesSimultaneas...`, `tabIdInvalidoOAusenteNoHaceFallback...`, `loginLimpiaCookieLegadaYCookiesCaducadas...`) + pruebas reales Nginx y validación manual Chrome en `127.0.0.1` *(respaldo `BroadcastChannel` en LAN: **PENDIENTE de verificación**)* | **IMPLEMENTADO / VERIFICADO** *(en `127.0.0.1`)* |
| **Protección CSRF (`POST`/`PUT`/`PATCH`/`DELETE`)** | `SecurityConfig.java`, `CsrfCookieFilter.java`, `AuthController.java` (`/api/auth/csrf`), `apiClient.ts` | `CookieCsrfTokenRepository.withHttpOnlyFalse()`, `X-XSRF-TOKEN` obligatorio en todas las escrituras, `NullAuthenticatedSessionStrategy` para estabilidad multipestaña. | `AuthSecurityIntegrationTest` (`originCruzadoYCsrfFaltanteSonRechazados...`, `endpointCsrfEmiteCookieXsrfTokenParaSpa`) + prueba real Nginx (`403` sin token) | **IMPLEMENTADO / VERIFICADO** |
| **Validación `Origin`/`Referer`** | `OriginValidationFilter.java`, `SecurityConfig.java`, `frontend/nginx.conf` (`Host $http_host`) | Validación estricta de esquema, host y puerto en métodos mutantes, rechazando orígenes cruzados y `Origin: null` con `403`. | `AuthSecurityIntegrationTest` (`originCruzadoYCsrfFaltanteSonRechazados...`) + prueba real Nginx (`BAD_ORIGIN=403`) | **IMPLEMENTADO / VERIFICADO** |
| **Integridad de catálogo (stock no editable y RBAC)** | `CategoriaController.java`, `ProductoController.java`, `VarianteController.java`, `CatalogoService.java`, `CatalogoPage.tsx` | Escritura exclusiva `ADMINISTRADOR`, lectura 3 roles, `VarianteRequest` sin campos de stock. | `CatalogoManagementTest` (6 pruebas) + prueba real Nginx (`GET /api/categorias=200`, `POST {}` → `400`) | **IMPLEMENTADO / VERIFICADO** |
| **Aislamiento de red Docker local (`127.0.0.1`) y protección de secretos** | `compose.yaml`, `backend/Dockerfile`, `frontend/Dockerfile`, `.gitignore` | Nginx solo en `127.0.0.1:3000`, backend sin puerto publicado al host, contenedor Java no-root (`appuser`), PostgreSQL solo en `127.0.0.1:55433`, `.env` excluido de Git. | Verificación `docker compose ps`, `git check-ignore -v .env` y escaneo de secretos | **IMPLEMENTADO / VERIFICADO** |

---

## 17. Conclusiones técnicas

1. **Coherencia arquitectónica y viabilidad TFT:** el modelo de seguridad implementado en ComercialPOS cumple con los requisitos `RF-01`, `RF-02` (alta/listado), `RF-03` y `RNF-01` sin introducir sobreingeniería ni migraciones innecesarias de base de datos, manteniendo una base limpia sobre Spring Boot `4.2.0`, Spring Security, React `19`, Nginx y PostgreSQL `17`.
2. **Equilibrio entre seguridad y demostración operativa multipestaña:** la arquitectura de cookies `HttpOnly` indexadas por un selector `tabId` de 128 bits (`COMERCIALPOS_AUTH_<tabId>` con `Path=/api`), junto con detección de pestañas duplicadas mediante Web Locks + `claimId` independiente, protección CSRF en todas las escrituras y `OriginValidationFilter`, resuelve de forma verificada la operación simultánea de tres roles en un mismo navegador Chrome sin almacenar jamás el JWT en `localStorage` ni `sessionStorage`.
3. **Transparencia sobre límites y hoja de ruta:** el sistema establece claramente que la autorización efectiva reside en el backend, reconoce con honestidad las limitaciones propias del contexto académico local (entorno HTTP, ausencia de lista negra de JWT en servidor, contraseña temporal de `admin` y ausencia de aislamiento criptográfico absoluto bajo XSS en el mismo origen) y define pasos concretos y verificables para su endurecimiento antes de un despliegue productivo real.
