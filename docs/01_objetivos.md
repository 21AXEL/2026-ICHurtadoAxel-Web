# Documento 01: Objetivos, Planteamiento y Alcance del Proyecto

**Proyecto:** ComercialPOS — Sistema Web de Punto de Venta (POS)  
**Institución:** Pontificia Universidad Católica del Ecuador Sede Esmeraldas (PUCE Esmeraldas)  
**Modalidad:** Trabajo de Fin de Titulación  
**Duración estimada de desarrollo:** 8 semanas  

---

## 1. Planteamiento del problema

En los comercios físicos dedicados a la venta de ropa, accesorios y productos variados en la ciudad de Esmeraldas, Ecuador, la gestión diaria de ventas, inventario y caja suele realizarse de forma manual —mediante cuadernos o notas físicas— o con hojas de cálculo aisladas que no garantizan integridad transaccional ni trazabilidad entre operaciones.

Esta situación genera problemas operativos frecuentes en el punto de venta:

- **Control deficiente de variantes de producto:** Prendas y accesorios requieren diferenciación por atributos como talla, color o modelo. Sin un catálogo estructurado por variantes con existencias independientes, se producen errores al verificar disponibilidad real en tienda.
- **Inconsistencias en esquemas de precios:** Muchos comercios manejan precios diferenciados para venta minorista y venta mayorista. Al calcularlos manualmente, aumentan las equivocaciones en el cobro y se dificulta aplicar reglas consistentes.
- **Seguimiento informal del Plan Separe:** Una práctica habitual en comercios locales es apartar mercadería mediante abonos parciales (Plan Separe). Cuando el registro se lleva en papel, existe el riesgo de vender unidades ya comprometidas, extraviar el historial de abonos o perder el control de saldos pendientes y vencimientos.
- **Arqueos de caja imprecisos:** Sin un proceso formal de apertura y cierre de caja que registre ingresos, egresos y conteo físico por denominaciones en dólares estadounidenses (USD), resulta complejo detectar faltantes o sobrantes al finalizar la jornada.
- **Falta de respaldos impresos o digitales estandarizados:** La entrega de comprobantes internos claros al cliente (especialmente en ventas presenciales y abonos de Plan Separe) se ve limitada cuando no se dispone de generación automática de documentos en formato PDF.

A ello se suma que muchos comercios requieren una herramienta que pueda operar en una computadora local o en red local (LAN) sin depender permanentemente de servicios externos de pago por suscripción.

---

## 2. Justificación

El desarrollo de **ComercialPOS** se justifica desde tres dimensiones: operativa, tecnológica y académica.

### Justificación operativa
El sistema responde a necesidades concretas del comercio minorista y semi-mayorista local: agilizar la atención en caja, mantener actualizado el inventario por variantes en tiempo real, formalizar el flujo de Plan Separe con reserva efectiva de stock y abonos trazables, y estandarizar el control diario de efectivo mediante arqueo por denominaciones USD y emisión de comprobantes internos en PDF.

### Justificación tecnológica
La solución adopta una arquitectura web moderna desacoplada y reproducible localmente mediante **Docker Compose**, lo que permite ejecutar el sistema tanto en una sola PC como en una red local de tienda sin configuraciones complejas:

- **Frontend con React + TypeScript:** Proporciona una interfaz ágil, tipada y modular orientada al uso continuo en mostrador.
- **Backend con Java 21 + Spring Boot 4.2:** Garantiza robustez en la lógica de negocio, validaciones consistentes y manejo transaccional seguro en operaciones críticas (descuento/reserva de stock, registro de abonos y cierre de caja).
- **Base de datos PostgreSQL:** Asegura integridad referencial, consistencia ACID y consultas confiables sobre inventario, ventas, abonos y movimientos de caja.

### Justificación académica
Como Trabajo de Fin de Titulación en PUCE Esmeraldas, el proyecto integra competencias de ingeniería de software —levantamiento de requerimientos, diseño relacional, desarrollo de API REST, construcción de interfaz web, pruebas y contenerización— aplicadas a un caso realista del entorno comercial esmeraldeño y dimensionado para ejecutarse de forma rigurosa en un horizonte de ocho semanas.

---

## 3. Objetivo general

Desarrollar **ComercialPOS**, un sistema web de punto de venta desplegable en equipo o red local mediante Docker Compose, utilizando React con TypeScript, Java 21 con Spring Boot 4.2 y PostgreSQL, que permita gestionar productos con variantes, precios minoristas y mayoristas, ventas presenciales, Plan Separe con abonos y reserva de stock, apertura y cierre de caja con arqueo por denominaciones USD y generación de comprobantes internos en PDF, en un plazo de ocho semanas.

---

## 4. Objetivos específicos

1. **Analizar y diseñar la arquitectura y el modelo de datos del sistema** durante las dos primeras semanas, definiendo entidades, relaciones y reglas de negocio en PostgreSQL para soportar catálogo por variantes, listas de precios minorista/mayorista, ventas, Plan Separe y control de caja.
2. **Implementar la API REST y la lógica transaccional del backend en Java 21 y Spring Boot 4.2**, incluyendo autenticación JWT con tres roles (`ADMINISTRADOR`, `ENCARGADO_INVENTARIO` y `CAJERO`), y garantizando integridad en el descuento y reserva de inventario, cálculo de precios, registro de abonos, arqueo de caja en USD, panel de analíticas gerenciales con metas mensuales y generación de comprobantes internos en PDF.
3. **Construir la interfaz web de usuario en React y TypeScript**, cubriendo de forma completa los flujos de administración y analíticas del gerente, gestión de catálogo e inventario, punto de venta presencial, Plan Separe y apertura/cierre de caja.
4. **Configurar el entorno de despliegue local reproducible con Docker Compose**, integrando los servicios de frontend, backend y base de datos PostgreSQL para operar en una PC individual o en red local (LAN).
5. **Validar el funcionamiento integral del sistema mediante pruebas funcionales y de integración** sobre cada módulo (variantes, precios, ventas, Plan Separe, arqueo USD y emisión de PDF), verificando el cumplimiento de todos los casos de uso dentro del cronograma de ocho semanas.

---

## 5. Alcance y delimitaciones

### Alcance funcional
El sistema ComercialPOS cubrirá las siguientes capacidades verificables:

- **Gestión de productos y variantes:** Registro de productos base con variantes (por ejemplo, talla, color o presentación), código/SKU, control de inventario bajo la relación **stock disponible = stock físico − stock reservado**, y precios diferenciados (**minorista** y **mayorista**).
- **Ventas presenciales:** Carrito de venta en mostrador con selección de variante, aplicación de precio minorista o mayorista según modalidad, cálculo de totales, registro de medio de pago (efectivo o transferencia), registro de venta y descuento automático del stock físico (reduciendo en consecuencia el stock disponible).
- **Plan Separe:** Creación de apartados asociados a un cliente y productos/variantes específicos, con **reserva automática de stock** (incremento del stock reservado), registro secuencial de **abonos parciales** (diferenciando efectivo y transferencia), seguimiento de saldo pendiente y gestión de estados (activo, completado/entregado o cancelado con liberación de stock). Las políticas específicas de **cancelación, vencimiento y devolución o retención de abonos** quedan **pendientes de definición** comercial para su parametrización o cierre en la fase de requisitos detallados.
- **Control de caja (USD):** Apertura de caja con monto inicial en efectivo, registro de movimientos vinculados a ventas y abonos diferenciando explícitamente los **cobros en efectivo** de las **transferencias**, y cierre de caja con **arqueo físico por denominaciones de dólar estadounidense (USD)** (billetes y monedas), conciliando el efectivo físico contado contra el efectivo esperado en gaveta y presentando por separado el total recibido por transferencias.
- **Comprobantes internos PDF:** Generación y descarga/impresión de comprobantes internos en formato PDF para ventas presenciales, abonos/liquidaciones de Plan Separe y resumen de cierre de caja.
- **Panel de analíticas gerenciales y metas mensuales:** Vista exclusiva para el **Gerente/Dueño (`ADMINISTRADOR`)** con ventas diarias y mensuales (ingresos por ventas, nunca presentadas como ganancias netas), ventas agrupadas por cajero, productos más vendidos, meta mensual configurable con porcentaje de cumplimiento, cobros en efectivo y transferencias separados, recaudo de abonos de Plan Separe separado para evitar doble contabilización y reporte de pérdidas de inventario por daños.
- **Acceso y seguridad (3 actores):** Autenticación mediante tokens **JWT** y control de acceso basado en roles para tres perfiles internos sobre la misma base de datos PostgreSQL:
  - **`ADMINISTRADOR` (interfaz: Gerente/Dueño):** crea y edita productos, variantes y precios; gestiona empleados, reportes/analíticas y metas mensuales de ventas; y puede ejecutar operaciones comerciales y de inventario cuando corresponda.
  - **`ENCARGADO_INVENTARIO` (interfaz: Encargado de inventario):** consulta catálogo y precios, y registra entradas de mercancía, correcciones justificadas y bajas por productos dañados (sin crear productos ni modificar precios).
  - **`CAJERO` (interfaz: Cajero):** consulta productos, precios y existencias; registra ventas, clientes, Plan Separe, abonos y operaciones de su propia caja (sin modificar precios, productos ni inventario manualmente).

### Delimitaciones
- **Ámbito geográfico y sectorial:** Diseñado para comercios físicos minoristas/semi-mayoristas de ropa, accesorios y productos variados en Esmeraldas, Ecuador, operando en moneda **USD**.
- **Entorno de ejecución:** Ejecución local (*localhost*) o en red de área local (LAN) mediante Docker Compose sobre infraestructura propia del comercio.
- **Horizonte temporal:** Alcance acotado y planificado para su diseño, implementación, pruebas y documentación en **8 semanas**.
- **Definiciones comerciales pendientes:** Quedan pendientes de confirmación las políticas operativas aplicables al Plan Separe respecto a plazos máximos de vencimiento, condiciones de cancelación y criterios de devolución o retención de abonos.

---

## 6. Exclusiones del proyecto

Con el fin de mantener un alcance realista para ocho semanas y evitar desviaciones funcionales, quedan explícitamente **fuera del alcance** de ComercialPOS los siguientes elementos:

1. **Facturación electrónica ante el SRI:** No incluye generación, firma electrónica (certificado `.p12`), envío, autorización ni gestión de comprobantes electrónicos XML/RIDE ante el Servicio de Rentas Internas (SRI) del Ecuador. Los documentos generados son únicamente **comprobantes internos en PDF** sin validez tributaria electrónica.
2. **Comercio electrónico (e-commerce):** No contempla tienda en línea pública, catálogo web para compradores externos, carrito remoto ni gestión de envíos.
3. **Pasarelas de pago y datáfonos integrados:** No se integrarán pasarelas de pago en línea ni comunicación directa por hardware/API con terminales bancarios (POS físicos de tarjetas); los pagos registrados representan el control interno del cobro realizado en tienda.
4. **Operación multisucursal:** El sistema está concebido para una única tienda o punto de operación local; no contempla sincronización entre múltiples sucursales, transferencias entre bodegas remotas ni consolidación multiempresa.
5. **Contabilidad general y nómina:** No incluye módulos de contabilidad financiera, asientos contables tributarios, roles de pago ni gestión de recursos humanos.

---

## 7. Autoría individual

El presente Trabajo de Fin de Titulación es de **autoría individual**, desarrollado íntegramente por un único estudiante de PUCE Esmeraldas, quien asume de forma personal la responsabilidad técnica y documental de todas las fases del proyecto dentro del plazo establecido de ocho semanas:

- Levantamiento de requerimientos y redacción de la documentación académica del proyecto.
- Diseño de la arquitectura de software y del modelo relacional en PostgreSQL.
- Implementación del backend en Java 21 + Spring Boot 4.2 y generación de comprobantes PDF.
- Implementación del frontend en React + TypeScript.
- Orquestación del entorno de ejecución con Docker Compose y ejecución de pruebas de validación.

| Dato | Detalle |
| :--- | :--- |
| **Institución** | Pontificia Universidad Católica del Ecuador Sede Esmeraldas (PUCE Esmeraldas) |
| **Proyecto** | ComercialPOS |
| **Tipo de autoría** | Individual |
| **Autor** | `[Nombre completo del estudiante]` |
| **Tutor / Director** | `[Nombre del docente tutor]` |

