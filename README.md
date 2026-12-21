<p align="center">
  <img src="docs/assets/marca/logo-grupo-tersa.png" alt="Grupo Tersa" width="220">
</p>

<h1 align="center">Inventario de equipos de TI — Grupo Tersa</h1>

<p align="center">
  Sistema web que sustituye el inventario en Excel de los equipos de cómputo de Grupo Tersa:<br>
  sabe en todo momento <strong>dónde está cada equipo, en qué estado y quién lo tiene</strong>.
</p>

<p align="center">
  React 19 · TypeScript · Tailwind CSS 4 · Supabase autoalojado (PostgreSQL, Auth, RLS) · AWS EC2 · Caddy
</p>

---

## Contenido

- [¿Qué problema resuelve?](#qué-problema-resuelve)
- [Funciones principales](#funciones-principales)
- [Roles](#roles)
- [Arquitectura](#arquitectura)
- [Estructura del repositorio](#estructura-del-repositorio)
- [Cómo ejecutarlo en local](#cómo-ejecutarlo-en-local)
- [Pruebas y calidad](#pruebas-y-calidad)
- [Despliegue](#despliegue)
- [Operación](#operación)
- [Documentación](#documentación)
- [Estado del proyecto](#estado-del-proyecto)
- [Datos personales y seguridad](#datos-personales-y-seguridad)

## ¿Qué problema resuelve?

El área de Sistemas controlaba ~1,460 equipos (desktop, laptop, monitor y otros) en un Excel. Ahí no había
historial confiable, las cartas custodia se hacían a mano y alrededor de un tercio de los equipos figuraba como
«No localizado». Este sistema:

1. Es la **única fuente de verdad** del inventario, con historial auditable de cada cambio.
2. Genera las **cartas custodia y de devolución** (formato F.TI-006-02) y **etiquetas QR** listas para imprimir.
3. Permite hacer **inventario físico con el celular**: se escanea el QR y se abre la ficha del equipo.

## Funciones principales

| Módulo | Qué permite |
|---|---|
| **Panel** | Cifras clave, alertas (mantenimientos largos, apartados vencidos, contratos por vencer), distribución por empresa y avance de localización. Cada cifra abre el inventario ya filtrado. |
| **Inventario** | Alta, edición y cambio de estado de equipos; filtros por empresa, contrato, estado y tipo; exportación a CSV que Excel abre con acentos. |
| **Entregas y devoluciones** | Asistente de entrega a un colaborador (solo ofrece equipos entregables), devolución parcial o total, folios consecutivos `CC-AA-NNNN` / `CD-AA-NNNN`. |
| **Cartas y etiquetas** | Carta custodia, carta de devolución y hoja de etiquetas QR con vista previa fiel a lo que se imprime. |
| **Búsqueda y escaneo** | Búsqueda global por serie, colaborador o folio (sin importar acentos) y lectura de QR con la cámara. |
| **Historial** | Quién cambió qué y cuándo, para cada equipo y para todo el inventario. |
| **Colaboradores y catálogos** | Colaboradores con sus equipos; empresas, contratos, ubicaciones, unidades de negocio, subcategorías y marcas. |
| **Usuarios** | Invitación por correo, roles y desactivación de accesos (solo Administrador). |

El detalle de cada pantalla está en el [manual de usuario](docs/05-manual-de-usuario.md).

## Roles

| Rol | Puede |
|---|---|
| **Administrador** (Sistemas) | Todo: registrar equipos, entregas y devoluciones, imprimir documentos y administrar usuarios. |
| **Lector** (Contabilidad, Dirección) | Consultar inventario, panel e historial y exportar a CSV. No puede hacer cambios. |

Los permisos se aplican **en la base de datos** (Row Level Security), no solo ocultando botones: un Lector no
puede escribir aunque llame directamente a la API.

## Arquitectura

Producción corre en un servidor **EC2 de AWS de Grupo Tersa** con Supabase **autoalojado**
(`self-hosted/v0.8.3`, recortado a lo que usa el sistema) y **Caddy** al frente. Página y API comparten un mismo
dominio con HTTPS; hacia internet solo se publican la página y las rutas `/auth/v1`, `/rest/v1` y `/functions/v1`.

```mermaid
flowchart LR
  subgraph Navegador
    SPA["App React + TypeScript<br/>(Vite)"]
    CAM["Cámara<br/>(lectura de QR)"]
  end
  subgraph EC2["Servidor EC2 de Grupo Tersa (Docker)"]
    CADDY["Caddy<br/>HTTPS (Let's Encrypt)<br/>página en ~/caddy/dist"]
    subgraph SB["Supabase autoalojado (recortado)"]
      GW["Gateway de API<br/>127.0.0.1:8000"]
      AUTH["Auth (GoTrue)<br/>correo + contraseña, por invitación"]
      REST["PostgREST<br/>(tablas, vistas, funciones)"]
      EF["Edge Function<br/>admin-usuarios"]
      DB[("PostgreSQL<br/>RLS + triggers + funciones")]
      TPL["Plantillas de correo"]
    end
    BK["Respaldo diario<br/>pg_dump 02:30"]
  end
  SMTP["Buzón SMTP<br/>de la empresa"]
  CAM --> SPA
  SPA -- "HTTPS: página" --> CADDY
  SPA -- "HTTPS: /auth/v1 · /rest/v1 · /functions/v1 (JWT)" --> CADDY
  CADDY --> GW
  GW --> AUTH & REST & EF
  REST --> DB
  AUTH --> DB
  EF --> AUTH
  AUTH --> TPL
  AUTH -- "invitaciones y recuperación" --> SMTP
  BK --> DB
```

El gateway (puerto 8000) y la base (5432) escuchan solo dentro del servidor; el panel de Supabase, Realtime y
Storage están apagados. El paso a paso de la operación está en [07 — Operación](docs/07-operacion.md).

**Entornos**

| Entorno | Página | Backend | Para qué |
|---|---|---|---|
| **Producción** | Caddy en el EC2 de Grupo Tersa (`https://inventario.grupotersa.com.mx`) | Supabase autoalojado en el mismo EC2 | Uso diario desde la carga del 3 dic 2026 |
| **Desarrollo y pruebas** | Netlify (`tersa-it-dev`), con vista previa por PR | Supabase hosted, proyecto «Tersa» | Probar cambios antes de publicarlos; tiene una copia de los datos migrados |

**Principio rector:** las reglas de negocio viven en PostgreSQL (restricciones, triggers, funciones y RLS). La
interfaz las refleja para guiar al usuario, pero la base de datos es la que las garantiza; por ejemplo, un
equipo no puede entregarse dos veces aunque dos personas lo intenten al mismo tiempo.

| Capa | Tecnología |
|---|---|
| Interfaz | React 19, TypeScript, Vite, Tailwind CSS 4, Radix UI, lucide-react |
| Rutas y datos | React Router, TanStack Query, `@supabase/supabase-js` |
| Formularios | react-hook-form + zod |
| QR | `qrcode` (generar) · `BarcodeDetector` / `@zxing/browser` (leer) |
| Backend | Supabase autoalojado: PostgreSQL, Auth (GoTrue), PostgREST, Edge Functions (Deno) |
| Pruebas | Vitest + Testing Library · Playwright + axe (e2e y accesibilidad) · pruebas SQL |
| Hosting | Producción: AWS EC2 + Docker + Caddy · Desarrollo: Netlify + Supabase hosted |

## Estructura del repositorio

```text
├─ docs/                          Diseño, plan, migración, UI/UX, manual de usuario y operación
├─ despliegue/                    Servidor de producción: preparación, recorte de Supabase, Caddy,
│                                 respaldos y publicación de la página (sin secretos)
├─ src/
│  ├─ app/                        Router, layout principal y menú
│  ├─ components/ui/              Componentes reutilizables (tabla, diálogos, campos, filtros…)
│  ├─ features/                   Un módulo por área: panel, equipos, asignaciones, documentos,
│  │                              busqueda, historial, colaboradores, catalogos, usuarios, auth
│  ├─ lib/                        Cliente Supabase, formatos, QR, utilidades
│  └─ types/database.ts           Tipos generados desde el esquema de la BD
├─ supabase/
│  ├─ migrations/                 Esquema versionado (tablas, RLS, funciones)
│  ├─ functions/admin-usuarios/   Edge Function para invitar y administrar usuarios
│  ├─ functions/chat-inventario/  Edge Function del chatbot de consultas (en desarrollo)
│  ├─ functions/_shared/          Código común de las Edge Functions (orígenes y CORS)
│  ├─ tests/                      Pruebas SQL de las reglas de negocio
│  └─ templates/                  Plantilla del correo de invitación
├─ scripts/migracion/             Extracción y conciliación del Excel original (Python)
├─ scripts/chatbot/               Preguntas de prueba y evaluación del chatbot
├─ e2e/                           Pruebas de punta a punta (Playwright)
└─ public/                        Favicon y reglas de rutas de Netlify (desarrollo)
```

## Cómo ejecutarlo en local

**Requisitos:** Node.js 24 y npm 11. Opcional: [Supabase CLI](https://supabase.com/docs/guides/local-development)
2.x para aplicar migraciones, y Python 3.12+ solo para los scripts de migración del Excel.

```bash
git clone https://github.com/ErikAboytes/inventario-ti-tersa.git
```

```bash
cd inventario-ti-tersa
```

```bash
npm install
```

```bash
cp .env.example .env.local
```

En `.env.local` llena `VITE_SUPABASE_PUBLISHABLE_KEY` con la clave **pública** (`sb_publishable_…`) del
proyecto Supabase. La clave `service_role` nunca va en el frontend.

```bash
npm run dev
```

La app abre en `http://localhost:5173`. Para entrar se necesita una cuenta invitada por un Administrador.

### Usar un proyecto Supabase propio

Para levantar la base de datos desde cero en otro proyecto:

```bash
supabase link --project-ref <ref-del-proyecto>
```

```bash
supabase db push
```

```bash
supabase functions deploy admin-usuarios
```

Después se ajustan en `.env.local` la URL y la clave pública de ese proyecto. En el panel de Supabase se
configuran las URL permitidas de Auth y la plantilla del correo de invitación (`supabase/templates/invitacion.html`).

### Scripts

| Script | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Revisa tipos y genera `dist/` |
| `npm run preview` | Sirve localmente el resultado de `build` |
| `npm test` | Pruebas unitarias y de pantallas (Vitest) |
| `npm run e2e` | Pruebas de punta a punta (Playwright; ver [e2e/README.md](e2e/README.md)) |
| `npm run lint` | Análisis estático (oxlint) |
| `npm run format` | Formatea `src/` con Prettier |
| `npm run check` | Formato + lint + tipos + pruebas: lo que debe pasar antes de abrir un PR |
| `npm run tipos` | Regenera `src/types/database.ts` desde el proyecto Supabase enlazado |

## Pruebas y calidad

- **Reglas de negocio en SQL** (`supabase/tests/`): entregar un equipo no entregable falla, un Lector no puede
  escribir, los folios son consecutivos sin huecos, etc.
- **Frontend** (`*.test.ts(x)`): lógica de formatos, CSV, QR, validaciones y pantallas clave con Testing Library.
- **E2E** (`e2e/`): login por rol, flujo completo de entrega → carta → etiquetas → devolución, búsqueda, CSV,
  navegación en celular y revisión automática de accesibilidad (WCAG 2.2 AA) con axe.

## Despliegue

### Producción (EC2 de Grupo Tersa)

La página se compila con las variables de producción y se copia a `~/caddy/dist` del servidor con
[`despliegue/publicar.sh`](despliegue/publicar.sh). Funciona desde cualquier computadora con Node.js 24, git y
SSH; no guarda claves: el servidor, el dominio y la clave pública llegan por variables de entorno.

```bash
PUBLICAR_HOST=ubuntu@<servidor> PUBLICAR_DOMINIO=<dominio> PUBLICAR_CLAVE_PUBLICA=<clave pública> \
  PUBLICAR_LLAVE_SSH=<llave .pem> bash despliegue/publicar.sh
```

Las migraciones de la base, la Edge Function, los respaldos, la actualización de Supabase y la rotación de llaves
se hacen en el servidor según el runbook [07 — Operación](docs/07-operacion.md). La configuración del servidor
(sin secretos) está en [`despliegue/`](despliegue/README.md).

### Desarrollo (Netlify + Supabase «Tersa»)

Netlify compila `main` con `npm run build` y publica `dist/` (ver [netlify.toml](netlify.toml)). Cada PR genera una
vista previa. Las rutas de la app se resuelven con `public/_redirects`, así que recargar cualquier página funciona.
Variables en Netlify: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` y, opcionalmente, `VITE_URL_PUBLICA` y
`VITE_CHAT_ACTIVO=si` (panel del [chatbot](docs/08-chatbot.md#panel-del-asistente)).
Lo que se fusiona a `main` **no** llega solo a producción: hay que publicarlo con `publicar.sh`.

## Operación

Cómo publicar una versión, respaldar y restaurar la base, actualizar Supabase, rotar llaves, dónde vive cada
secreto y qué hacer si algo falla: [docs/07-operacion.md](docs/07-operacion.md).

## Documentación

| Documento | Contenido |
|---|---|
| [01 — Diseño del sistema](docs/01-diseno-del-sistema.md) | Arquitectura, modelo de datos, reglas de negocio, seguridad |
| [02 — Plan de desarrollo](docs/02-plan-de-desarrollo.md) | Etapas, criterios de aceptación y forma de trabajo |
| [03 — Análisis y migración del Excel](docs/03-analisis-y-migracion-de-datos.md) | Calidad de los datos originales y cómo se migraron |
| [04 — Diseño UI/UX](docs/04-diseno-ui-ux.md) | Pantallas, flujos, identidad visual y accesibilidad |
| [05 — Manual de usuario](docs/05-manual-de-usuario.md) | Cómo usar el sistema día a día |
| [07 — Operación](docs/07-operacion.md) | Runbook del servidor: publicar, respaldos, actualizaciones, llaves, secretos y fallas |
| [08 — Chatbot](docs/08-chatbot.md) | En desarrollo: qué responde, privacidad, cómo medirlo y cómo agregar preguntas |
| [PRODUCT.md](PRODUCT.md) | Resumen del producto: usuarios, propósito y principios |

## Estado del proyecto

Las etapas 0 a 10 del [plan](docs/02-plan-de-desarrollo.md) están terminadas. El sistema está **en producción y
en uso** desde el 3 de diciembre de 2026 en el servidor EC2 de Grupo Tersa, con el inventario migrado del Excel
(1,477 equipos, 480 colaboradores y 520 asignaciones) y conciliado. Producción no se vuelve a cargar desde el
Excel: los cambios se capturan en el sistema.

Pendientes para que la operación no dependa de una sola persona (detalle en
[07 — Operación](docs/07-operacion.md#pendientes)):

- Copiar los respaldos fuera del servidor (`RESPALDOS_S3` o instantáneas): hoy se quedan en el mismo EC2.
- Transferir el repositorio de GitHub a una organización de la empresa.
- Revisar la política de contraseñas de Auth (GoTrue) en producción.
- Con TI: limitar el puerto 22, créditos de CPU ilimitados y alarmas del servidor.

## Datos personales y seguridad

- Los Excel fuente y cualquier archivo derivado **no se versionan** (`.gitignore`): contienen datos personales.
- No hay claves en el repositorio; solo `.env.example` con la URL del proyecto de desarrollo. Las de producción
  viven solo en el servidor (inventario de secretos en [07 — Operación](docs/07-operacion.md#inventario-de-secretos)).
- Los respaldos de la base contienen datos personales y se guardan con permisos restringidos.
- Los datos de colaboradores se limitan a lo necesario (LFPDPPP).

## Forma de trabajo

- `main` solo recibe cambios por **pull request**; cada cambio va en su propia rama y el merge lo aprueba el
  responsable del proyecto.
- El esquema de la base de datos cambia solo con migraciones nuevas en `supabase/migrations/`.
- En `.claude/skills/` están las guías de diseño (Impeccable, UI UX Pro Max, motion-design) que se usaron para
  revisar la interfaz con Claude Code; no forman parte de la app (ver `ORIGEN.txt` de cada una).
