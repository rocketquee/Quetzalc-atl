<div align="center">
  <img src="apps/desktop/src/assets/quetzalcoatl-hero.png" alt="Quetzalcóatl — AI Control Plane de Escritorio" width="420" />

  <h1>Quetzalcóatl</h1>
  <p><strong>AI Control Plane nativo de escritorio — Estándar Enterprise / IDE</strong></p>
  <p>
    Plataforma instalable que unifica IA multi-modelo (BYOK + OS Keychain), inspección de código y procesos en vivo, extensiones reales, suite Office y actualizaciones automáticas firmadas en 1 clic.
  </p>

  <p>
    <img src="https://img.shields.io/badge/Versi%C3%B3n-v0.2.3-070B0A?style=flat-square&labelColor=070B0A&color=10B981" alt="Versión v0.2.3" />
    <img src="https://img.shields.io/badge/Release-Diciembre%202026-070B0A?style=flat-square&labelColor=070B0A&color=D4AF37" alt="Diciembre 2026" />
    <img src="https://img.shields.io/badge/Desktop-Tauri%20v2-070B0A?style=flat-square&logo=tauri&logoColor=06B6D4&color=06B6D4" alt="Tauri v2" />
    <img src="https://img.shields.io/badge/UI-React%2019%20%2B%20TypeScript-059669?style=flat-square&logo=react&logoColor=FFFFFF" alt="React 19 + TypeScript" />
    <img src="https://img.shields.io/badge/API-Render%20%2B%20Fastify%205-070B0A?style=flat-square&logo=fastify&logoColor=10B981&color=10B981" alt="Render API" />
    <img src="https://img.shields.io/badge/DB-Aiven%20PostgreSQL%20%2B%20pgvector-0891B2?style=flat-square&logo=postgresql&logoColor=FFFFFF" alt="Aiven PostgreSQL + pgvector" />
    <img src="https://img.shields.io/badge/Updater-Ed25519%20Signed-D4AF37?style=flat-square&labelColor=070B0A&color=D4AF37" alt="Ed25519 Signed Updater" />
  </p>

  <br />

  <p>
    <a href="https://htmlpreview.github.io/?https://github.com/rocketquee/Quetzalc-atl/blob/main/docs/arquitectura-interactiva.html">
      <img src="https://img.shields.io/badge/%E2%9C%A6%20Explorar%20Arquitectura%20Interactiva%20(Vista%20en%20vivo)-10B981?style=for-the-badge&labelColor=070B0A" alt="Explorar Arquitectura Interactiva" />
    </a>
    &nbsp;
    <a href="docs/arquitectura-interactiva.html">
      <img src="https://img.shields.io/badge/Abrir%20archivo%20HTML%20en%20el%20repo-D4AF37?style=for-the-badge&labelColor=070B0A" alt="Ver docs/arquitectura-interactiva.html" />
    </a>
  </p>

  <p>
    <a href="#el-reto">El Reto</a> ·
    <a href="#lo-nuevo-en-v023-diciembre-2026">Lo Nuevo (v0.2.3)</a> ·
    <a href="#arquitectura">Arquitectura</a> ·
    <a href="#lenguajes-y-stack-completo">Lenguajes</a> ·
    <a href="#estructura-del-repositorio">Estructura</a> ·
    <a href="#despliegue-propio-self-hosting">Self-Hosting</a> ·
    <a href="#autor-y-colaboradores">Autor</a>
  </p>
</div>

---

## El Reto

> **¿Por qué nació Quetzalcóatl?**

Trabajar hoy con múltiples modelos de IA y herramientas de ingeniería suele fragmentarse en decenas de pestañas del navegador: un chat para razonar, otro para escribir código, documentos dispersos, llaves API copiadas sin control y cero trazabilidad sobre lo que llega a `main`.

**Quetzalcóatl** nace para resolver ese problema de raíz como una **aplicación de escritorio nativa e instalable** (Tauri v2 + Rust + React 19), rápida y con estándares de **IDE Enterprise**:

- **Un solo centro de mando nativo:** acceso real al sistema de archivos, terminal `powershell.exe` con guardas contra comandos destructivos, `.agents/skills/` y **OS Keychain** (`keyring`), sin depender de una web pesada ni de suscripciones aisladas.
- **Contexto maestro compartido y verificable:** todos los chats (maestro e individuales), Prompt Studio, investigaciones y auditorías consumen el mismo [`CONTEXT.md`](CONTEXT.md) versionado (`context_version_id`) respaldado por búsqueda semántica en **`pgvector`**.
- **Inspección de código y procesos en vivo:** bloques de código con resaltado de sintaxis (`highlight.js`), pasos de ejecución colapsables y un panel derecho redimensionable para auditar salidas sin saturar la conversación.
- **Integraciones reales y entregas seguras:** extensiones con OAuth incremental (**Gmail, Google Drive, Google Calendar, GitHub, Notion, Slack**), lectura/generación binaria real de **Office / PDF** y **actualizaciones automáticas firmadas con Ed25519** en un solo clic.

---

## Lo Nuevo en `v0.2.3` (Diciembre 2026)

| Capacidad | Qué incluye hoy |
| --- | --- |
| **Centro de Control de Configuraciones (14 secciones)** | Modal flotante estilo Enterprise/IDE (`max-w-[1060px]`, `rounded-2xl`, `backdrop-blur-md`) dividido en 4 bloques: *Espacio de Trabajo*, *Agentes y Herramientas*, *Productividad* e *Infraestructura y Sistema*. Buscador en tiempo real (`/`), atajos (`Ctrl+,`, `Esc`), indicador *Guardado automáticamente*, vistas previas interactivas en vivo para **Apariencia** y **Editor**, 6 colores de acento, 5 temas de sintaxis y store tipado en `localStorage` con exportar/importar JSON. |
| **Inspector de Código y Procesos (`highlight.js`)** | Resaltado de sintaxis limpio y adaptable en todos los bloques del chat, barra con lenguaje, botón **Copiar** y **Ampliar en panel**, tarjetas colapsables de procesos/comandos (`ProcessStepCard`) y panel lateral derecho redimensionable (`Ctrl+J`) con números de línea. |
| **Tipografía Bahnschrift Light** | Renderizado global suavizado (`wght 320/500`, `optimizeLegibility`, `antialiased`) con jerarquía slate de alto confort visual tanto en modo **Obsidiana** (oscuro) como en modo **Claro / Códice**. |
| **Auto-Updater Tauri v2 (Ed25519)** | Actualización dentro de la app en 1 clic consultando `latest.json` en GitHub Releases con verificación criptográfica `.sig` (Ed25519), barra de progreso, reinicio nativo (`@tauri-apps/plugin-process`) y **normalización automática a nombres ASCII** (`Quetzalcoatl_X.Y.Z_x64-setup.exe`) en CI para eliminar errores `404` por tildes. |
| **Arquitectura Multi-Entorno** | Cambio en caliente entre **Producción (Render)**, **Staging** y **Localhost** desde *Settings → Entorno y Servidor*, con backoff automático y diagnóstico claro ante *cold starts* (`502/503`). |

### Capacidades completas del ecosistema

- **Motor BYOK Unificado + Proveedores Personalizados:** patrón adapter por protocolo (`openai-compatible`, `google-gemini`, `anthropic`, `ollama`) con soporte nativo para **NVIDIA NIM**, OpenAI, Anthropic (Claude), Google Gemini, Groq, OpenRouter, modelos locales y endpoints personalizados. Incluye sincronización automática de catálogos, persistencia de modelos, auto-recuperación ante `410/404`, deduplicación de llaves y prueba de conexión real con latencia en `ms`.
- **Multi-AI Chat (Maestro + Privados):** hilos compartidos por workspace (*Chat Maestro*) y chats privados aislados por usuario persistidos en PostgreSQL (`0006_chat_threads_and_messages.sql`), streaming SSE, generación de imágenes y métricas de tokens.
- **Suite Office y PDF real:** extracción y generación binaria (`.docx` con `mammoth`/`docx`, `.xlsx`/`.csv` con `exceljs`, `.pptx` con `jszip`/`pptxgenjs` y `.pdf` con `pdf-parse`/`pdf-lib`) directamente desde el chat y la API.
- **Extensiones reales (OAuth incremental):** **Google Workspace** (Gmail, Drive, Calendar, Docs/Sheets), **GitHub**, **Notion** y **Slack** con tokens cifrados (`AES-256-GCM`) en `user_integrations` (`0007_user_integrations.sql`), independientes del login principal.
- **Gobernanza y Operaciones:** **Audit & ChangeSets** (ramas `ai/<id>`, checks deterministas, webhook `HMAC-SHA256`, validación anti-TOCTOU `expected_head_sha`), **Tablero Kanban**, **Research** (`pgvector`), **Prompt Studio**, **Governance / ADRs**, **Calendar** (`.ics` + Google Calendar), **Skills & Agents** (`.agents/skills/`) y **Terminal nativa** con confirmaciones de seguridad.

---

## Arquitectura

> **Versión animada e interactiva:** abre la experiencia **Neo-Azteca Tech** en [`docs/arquitectura-interactiva.html`](docs/arquitectura-interactiva.html) (o en [vista previa directa en navegador](https://htmlpreview.github.io/?https://github.com/rocketquee/Quetzalc-atl/blob/main/docs/arquitectura-interactiva.html)) para simular flujos paso a paso, ver partículas en vivo e inspeccionar payloads JSON y archivos reales de cada nodo.

```mermaid
flowchart LR
  subgraph DESKTOP["Cliente Desktop (Tauri v2)"]
    UI["React 19 + TypeScript + Bahnschrift Light"]
    SET["Settings Store (14 secciones)"]
    INSP["Inspector Código/Procesos (highlight.js)"]
    RUST["Núcleo Rust (Keychain · OAuth · Terminal)"]
    UI --- SET
    UI --- INSP
    UI --> RUST
  end

  subgraph RENDER["Backend API (Render)"]
    API["apps/api (Fastify 5)"]
    AUTH["OAuth 2.0 PKCE / Magic Link / JWT"]
    GW["AI Gateway (Adapter Registry BYOK)"]
    DOCS["Office Docs (.docx / .xlsx / .pptx / .pdf)"]
    EXTAPI["Integraciones OAuth + Webhooks HMAC"]
    API --> AUTH
    API --> GW
    API --> DOCS
    API --> EXTAPI
  end

  subgraph AIVEN["Datos y Colas (Aiven)"]
    PG["PostgreSQL + pgvector (0000–0008)"]
    BOSS["pg-boss (audit, reindex, calendar)"]
    PG --- BOSS
  end

  subgraph AI["Motores de IA y Extensiones"]
    LLM["NVIDIA NIM / OpenAI / Anthropic / Gemini / Groq / OpenRouter / Ollama"]
    TOOLS["Gmail · Drive · Calendar · GitHub · Notion · Slack · MCP"]
  end

  subgraph CICD["CI/CD & Auto-Updater"]
    GHA["GitHub Actions (windows-latest)"]
    REL["GitHub Releases (ASCII .exe/.msi + .sig + latest.json)"]
    GHA -->|"Firma Ed25519"| REL
  end

  UI -->|"HTTPS + Bearer JWT + SSE"| API
  API -->|"TLS + Drizzle ORM"| PG
  GW --> LLM
  EXTAPI --> TOOLS
  RUST -.->|"check() · Ed25519 · 1 clic"| REL
```

---

## Lenguajes y Stack Completo

Inventario real obtenido de los archivos rastreados del repositorio (`git ls-files`) y reflejado en [`.gitattributes`](.gitattributes) para **GitHub Linguist** (excluyendo lockfiles y compilados como `pnpm-lock.yaml`, `Cargo.lock` y `dist/**` mediante `linguist-generated=true`).

<div align="center">
  <img src="https://img.shields.io/badge/TypeScript-10B981?style=for-the-badge&logo=typescript&logoColor=070B0A&labelColor=070B0A" alt="TypeScript" />
  <img src="https://img.shields.io/badge/TSX%20%2F%20React-059669?style=for-the-badge&logo=react&logoColor=10B981&labelColor=070B0A" alt="TSX / React" />
  <img src="https://img.shields.io/badge/Rust-D4AF37?style=for-the-badge&logo=rust&logoColor=D4AF37&labelColor=070B0A" alt="Rust" />
  <img src="https://img.shields.io/badge/HTML5-10B981?style=for-the-badge&logo=html5&logoColor=10B981&labelColor=070B0A" alt="HTML5" />
  <img src="https://img.shields.io/badge/CSS3-06B6D4?style=for-the-badge&logo=css3&logoColor=06B6D4&labelColor=070B0A" alt="CSS3" />
  <img src="https://img.shields.io/badge/SQL%20%2F%20pgvector-06B6D4?style=for-the-badge&logo=postgresql&logoColor=06B6D4&labelColor=070B0A" alt="SQL / pgvector" />
  <img src="https://img.shields.io/badge/JavaScript%20(ESM)-D4AF37?style=for-the-badge&logo=javascript&logoColor=D4AF37&labelColor=070B0A" alt="JavaScript ESM" />
  <img src="https://img.shields.io/badge/Dockerfile-059669?style=for-the-badge&logo=docker&logoColor=10B981&labelColor=070B0A" alt="Dockerfile" />
  <img src="https://img.shields.io/badge/YAML%20%2F%20CI-10B981?style=for-the-badge&logo=githubactions&logoColor=10B981&labelColor=070B0A" alt="YAML / CI" />
  <img src="https://img.shields.io/badge/TOML-D4AF37?style=for-the-badge&logo=toml&logoColor=D4AF37&labelColor=070B0A" alt="TOML" />
  <img src="https://img.shields.io/badge/JSON-06B6D4?style=for-the-badge&logo=json&logoColor=06B6D4&labelColor=070B0A" alt="JSON" />
  <img src="https://img.shields.io/badge/Markdown-059669?style=for-the-badge&logo=markdown&logoColor=10B981&labelColor=070B0A" alt="Markdown" />
  <img src="https://img.shields.io/badge/SVG-D4AF37?style=for-the-badge&logo=svg&logoColor=D4AF37&labelColor=070B0A" alt="SVG" />
  <img src="https://img.shields.io/badge/Dotenv-10B981?style=for-the-badge&logo=dotenv&logoColor=10B981&labelColor=070B0A" alt="Dotenv" />
</div>

<br />

<p align="center">
  <a href="docs/languages-chart.svg">
    <img src="docs/languages-chart.svg" alt="Distribución de lenguajes de Quetzalcóatl v0.2.3 — TypeScript 55.76% (#1 más utilizado), TSX 32.95%, HTML 3.29%, Markdown 2.23%, Rust 1.59%, CSS 1.55%" width="100%" />
  </a>
</p>

| Lenguaje | Extensiones | Archivos | Líneas (LOC) | % LOC | Dónde se usa en Quetzalcóatl |
| --- | --- | :---: | :---: | :---: | --- |
| **#1 TypeScript** *(más utilizado)* | `.ts` | `109` | `33,361` | **`55.76%`** | Backend Fastify (`apps/api/src`), paquetes compartidos (`packages/ai-gateway`, `contracts`, `crypto`, `db`), stores, utilidades y tests. |
| **TSX (React)** | `.tsx` | `32` | `19,713` | `32.95%` | Interfaz de escritorio (`apps/desktop/src`), Centro de Control de Configuraciones (14 secciones), Chat, Inspector y módulos operativos. |
| **HTML** | `.html` | `4` | `1,967` | `3.29%` | Entrypoint de la app (`apps/desktop/index.html`), vistas de callback OAuth (`oauth_callback_*.html`) y [`docs/arquitectura-interactiva.html`](docs/arquitectura-interactiva.html). |
| **Markdown** | `.md` | `8` | `1,335` | `2.23%` | Contexto maestro ([`CONTEXT.md`](CONTEXT.md)), `README.md` y documentación técnica en `docs/*.md`. |
| **Rust** | `.rs` | `3` | `949` | `1.59%` | Núcleo nativo Tauri v2 (`apps/desktop/src-tauri/src/{lib.rs,main.rs}` y `build.rs`): OS Keychain, loopback OAuth, comandos IPC, updater y proceso. |
| **CSS** | `.css` | `2` | `930` | `1.55%` | Sistema de diseño global, temas Claro/Oscuro/Sintaxis y **Bahnschrift Light** (`apps/desktop/src/styles.css`, `LoginView.css`). |
| **SQL (PostgreSQL)** | `.sql` | `9` | `492` | `0.82%` | Migraciones incrementales (`packages/db/drizzle/0000_initial.sql` a `0008_custom_providers.sql`), `pgvector` y `pg-boss`. |
| **YAML** *(+ PowerShell/Bash inline)* | `.yml`, `.yaml` | `4` | `491` | `0.82%` | Workflows de CI/CD ([`ci.yml`](.github/workflows/ci.yml), [`build-desktop.yml`](.github/workflows/build-desktop.yml) con scripts `pwsh`/`bash` inline), `docker-compose.yml` y `pnpm-workspace.yaml`. |
| **JSON** | `.json` | `17` | `348` | `0.58%` | Manifiestos `package.json`, `tsconfig*.json`, `turbo.json`, `tauri.conf.json` y `capabilities/default.json`. |
| **Git Config** | `.gitattributes`, `.gitignore` | `2` | `76` | `0.13%` | Reglas de **GitHub Linguist** ([`.gitattributes`](.gitattributes)) y exclusión estricta de secretos y artefactos ([`.gitignore`](.gitignore)). |
| **Dotenv** | `.env.example` | `1` | `42` | `0.07%` | Plantilla documentada de variables de entorno del backend (`apps/api/.env.example`). |
| **JavaScript (ES Modules)** | `.mjs` | `1` | `41` | `0.07%` | Configuración plana de ESLint (`eslint.config.mjs`), además de JS puro embebido en [`docs/arquitectura-interactiva.html`](docs/arquitectura-interactiva.html). |
| **SVG** | `.svg` | `12` | `39` | `0.07%` | Logotipo oficial ([`docs/assets/quetzalcoatl-logo.svg`](docs/assets/quetzalcoatl-logo.svg)) e iconos auténticos de marcas en `apps/desktop/src/assets/brands/`. |
| **TOML** | `.toml` | `1` | `21` | `0.04%` | Manifiesto de crates y plugins de Tauri v2 (`apps/desktop/src-tauri/Cargo.toml`). |
| **Dockerfile** | `Dockerfile` | `1` | `20` | `0.03%` | Imagen de producción del backend Fastify para despliegue en **Render** (`apps/api/Dockerfile`). |
| **Total** | **15 lenguajes** | **`206`** | **`59,825`** | **`100.00%`** | Excluyendo `pnpm-lock.yaml`, `Cargo.lock` y binarios (`*.png`, `*.ico`). |

> **Excluidos en `.gitattributes`:** `pnpm-lock.yaml` (lockfile generado), `Cargo.lock`, `dist/**`, `target/**` y binarios gráficos (`*.png`, `*.ico`) para que las estadísticas de **GitHub Linguist** reflejen exclusivamente código y configuración real.

---

## Estructura del Repositorio

```text
Quetzalcóatl/
├── .github/workflows/
│   ├── ci.yml                           # Lint, typecheck, test, build, Gitleaks y rutas protegidas
│   └── build-desktop.yml                # Build Windows (.exe/.msi), normalización ASCII, firma Ed25519 y latest.json
├── apps/
│   ├── api/                             # Backend Fastify 5 (Dockerfile, OAuth PKCE, AI Gateway, Office Docs, webhooks)
│   └── desktop/                         # App nativa Tauri v2 + React 19 + Vite + Tailwind v4
│       ├── src/assets/quetzalcoatl-hero.png
│       ├── src/components/settings/     # Centro de Control de 14 secciones (SettingsModal + SettingsControls)
│       ├── src/components/chat/         # MarkdownMessage (highlight.js) + CodeProcessInspector
│       ├── src/lib/settings-store.ts    # Store tipado en localStorage conectado a CSS variables
│       ├── src/lib/updater.ts           # Auto-Updater Tauri v2 (Ed25519 + fallback releases)
│       └── src-tauri/                   # Rust, keyring, loopback OAuth, updater, process, capabilities
├── packages/
│   ├── ai-gateway/                      # Adaptadores unificados por protocolo, NVIDIA NIM, custom providers e imágenes
│   ├── contracts/                       # Esquemas Zod y tipos TypeScript compartidos
│   ├── crypto/                          # Envelope encryption AES-256-GCM (KMS master key)
│   └── db/                              # Esquema Drizzle, pg-boss y migraciones SQL (0000–0008)
├── docs/
│   ├── arquitectura-interactiva.html    # Experiencia visual interactiva Neo-Azteca (autocontenida)
│   ├── ARQUITECTURA.md                  # Diseño técnico y decisiones de ingeniería
│   ├── DEPLOY_ONLINE.md                 # Despliegue detallado en Render + Aiven + OAuth
│   ├── INCONSISTENCIAS_Y_RIESGOS.md     # Análisis de riesgos I-01 a I-14 y mitigaciones
│   ├── ROADMAP.md                       # Estado del producto y hoja de ruta
│   ├── brand-guidelines.md              # Guía visual y tono de marca
│   └── HANDOFF.md                       # Notas históricas de cierre de fases
├── CONTEXT.md                           # Fuente única de verdad (SSOT) versionada
├── docker-compose.yml                   # PostgreSQL + pgvector local para desarrollo
└── turbo.json                           # Orquestación de tareas del monorepo
```

---

## Despliegue Propio (Self-Hosting)

Cualquier equipo puede clonar **Quetzalcóatl** y operar su propia instancia independiente usando **Aiven** (base de datos) + **Render** (API) + **GitHub Actions** (compilación y firma de escritorio).

### 1. Base de datos en **Aiven** (PostgreSQL + `pgvector`)

1. Crea un servicio **PostgreSQL** en [Aiven Console](https://aiven.io/) y espera a que el estado sea **`Running`**.
2. Habilita las extensiones **`pgcrypto`** y **`vector`** en `defaultdb`:
   ```sql
   CREATE EXTENSION IF NOT EXISTS pgcrypto;
   CREATE EXTENSION IF NOT EXISTS vector;
   ```
3. Descarga el certificado **`ca.pem`** del servicio para validar TLS estricto (`sslmode=verify-full` / `NODE_EXTRA_CA_CERTS`).
4. Aplica las migraciones `0000`–`0008` (idempotentes vía `schema_migrations`):
   ```powershell
   $env:DATABASE_URL="<TU_DATABASE_URL>"
   pnpm db:migrate
   ```

### 2. Backend API en **Render**

1. Crea un **Web Service** conectado a tu fork del repositorio usando **`apps/api/Dockerfile`** (Docker runtime).
2. Configura **Health Check Path** en `/health`.
3. Define las variables de entorno en el panel de Render (usa siempre placeholders seguros, nunca los commitees):

| Variable | Requerida | Ejemplo / Placeholder | Uso |
| --- | :---: | --- | --- |
| `NODE_ENV` | Sí | `production` | Activa modo producción y validaciones estrictas. |
| `HOST` / `PORT` | Sí | `0.0.0.0` / `3001` | Binding HTTP dentro del contenedor. |
| `DATABASE_URL` | Sí | `<TU_DATABASE_URL>` | Conexión PostgreSQL TLS de Aiven. |
| `JWT_SECRET` | Sí | `<TU_JWT_SECRET>` | Firma de access tokens (mínimo 32 caracteres aleatorios). |
| `QUETZALCOATL_KMS_MASTER_KEY` | Sí | `<TU_KMS_MASTER_KEY_64_HEX>` | Llave de 32 bytes (64 hex) para cifrado `AES-256-GCM` de llaves BYOK y tokens. |
| `CORS_ALLOWED_ORIGINS` | Sí | `http://tauri.localhost,https://tauri.localhost,tauri://localhost` | Orígenes estrictos permitidos para Tauri v2. |
| `TRUST_PROXY` | Sí | `true` | Respeta cabeceras HTTPS detrás del proxy de Render. |
| `ALLOW_DEV_AUTH` | Sí | `false` | Obligatorio en `false` en producción. |
| `GOOGLE_CLIENT_ID` | OAuth | `<TU_GOOGLE_CLIENT_ID>` | Cliente OAuth 2.0 (Desktop app / PKCE) para login y Google Workspace. |
| `GOOGLE_CLIENT_SECRET` | OAuth | `<TU_GOOGLE_CLIENT_SECRET>` | Secreto OAuth del backend (nunca en el cliente). |
| `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET` | Opcional | `<TU_GITHUB_CLIENT_ID>` / `<TU_GITHUB_CLIENT_SECRET>` | Inicio de sesión e integración con GitHub. |
| `GITHUB_WEBHOOK_SECRET` | Recomendada | `<TU_GITHUB_WEBHOOK_SECRET>` | Validación `HMAC-SHA256` en `/api/webhooks/github`. |

4. Verifica que tu servicio responda:
   ```text
   https://<tu-servicio>.onrender.com/health
   ```
   Debe devolver HTTP `200` con `storeMode: "postgres"` y `queueEngine: "pg-boss"`.

### 3. Cliente Desktop (`apps/desktop`)

Apunta el frontend a tu backend mediante `VITE_API_URL` (si se omite en producción, el fallback por defecto es `https://quetzalc-atl.onrender.com`; también puede cambiarse en vivo desde **Settings → Entorno y Servidor**):

```bash
# Compilar UI apuntando a tu instancia
VITE_API_URL=https://<tu-servicio>.onrender.com pnpm --filter @quetzalcoatl/desktop build

# Compilar instalador nativo (requiere Rust/MSVC o usar GitHub Actions)
pnpm --filter @quetzalcoatl/desktop tauri build
```

> **Sin instalar Rust en local:** ve a **GitHub → Actions → Build Desktop (Windows)**, pulsa **Run workflow**, indica tu `api_url` y descarga los instaladores desde **Artifacts** (`quetzalcoatl-windows-installers`).

### 4. Firma criptográfica **Ed25519** y Auto-Updater en GitHub Actions

1. Genera tu par de llaves Ed25519:
   ```bash
   pnpm --filter @quetzalcoatl/desktop tauri signer generate -w ~/.tauri/quetzalcoatl.key
   ```
2. En **GitHub → Settings → Secrets and variables → Actions**, agrega:
   - `TAURI_SIGNING_PRIVATE_KEY`: contenido completo de la llave privada generada.
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: contraseña de la llave (si definiste una).
   - `TAURI_UPDATER_PUBKEY`: contenido completo de la llave pública (`.pub`).
3. Para publicar una nueva actualización firmada, actualiza la versión (`package.json`, `tauri.conf.json`, `Cargo.toml`, `updater.ts`, `SettingsModule.tsx`), haz push a `main` y sube el tag:
   ```bash
   git tag v0.2.4
   git push origin v0.2.4
   ```
   El workflow [`.github/workflows/build-desktop.yml`](.github/workflows/build-desktop.yml) compila los instaladores, normaliza sus nombres a ASCII (`Quetzalcoatl_0.2.4_x64-setup.exe`), genera la firma `.sig` + `latest.json` y los publica en **GitHub Releases**. Las apps instaladas detectarán la actualización y permitirán instalarla en 1 clic.

---

## Desarrollo Local

```bash
# 1. Clonar e instalar dependencias (Node >= 22, pnpm@12.4.2)
git clone https://github.com/rocketquee/Quetzalc-atl.git
cd Quetzalc-atl
pnpm install --frozen-lockfile

# 2. Preparar variables locales (nunca commitear apps/api/.env)
cp apps/api/.env.example apps/api/.env

# 3. Levantar PostgreSQL + pgvector local (opcional) y migrar
docker compose up -d postgres
pnpm db:migrate

# 4. Ejecutar API y Desktop
pnpm dev:api            # Backend Fastify en http://127.0.0.1:3001
pnpm dev:desktop:web    # Vista previa React en http://localhost:1420
pnpm dev:desktop        # Ventana nativa Tauri v2 (requiere Rust/MSVC)

# 5. Verificación completa
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

---

## Documentación Adicional

| Recurso | Descripción |
| --- | --- |
| [`docs/arquitectura-interactiva.html`](docs/arquitectura-interactiva.html) | Mapa animado interactivo Neo-Azteca con simulador de flujos e inspector de nodos ([vista previa](https://htmlpreview.github.io/?https://github.com/rocketquee/Quetzalc-atl/blob/main/docs/arquitectura-interactiva.html)). |
| [`docs/DEPLOY_ONLINE.md`](docs/DEPLOY_ONLINE.md) | Guía detallada de producción (**Render + Aiven**), OAuth, migraciones `0000`–`0008` y releases firmados. |
| [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md) | Diseño técnico, contratos, seguridad, BYOK y capas del monorepo. |
| [`docs/INCONSISTENCIAS_Y_RIESGOS.md`](docs/INCONSISTENCIAS_Y_RIESGOS.md) | Matriz de riesgos técnicos y mitigaciones de seguridad (`I-01` a `I-14`). |
| [`docs/ROADMAP.md`](docs/ROADMAP.md) | Evolución por fases hasta **`v0.2.3` (Diciembre 2026)**. |
| [`docs/brand-guidelines.md`](docs/brand-guidelines.md) | Lineamientos visuales, paleta Neo-Azteca y voz del producto. |
| [`CONTEXT.md`](CONTEXT.md) | Fuente Única de Verdad (SSOT) y reglas inviolables de ingeniería. |

---

## Autor y Colaboradores

<div align="center">

**Creado, diseñado y desarrollado por**

### **Jonnatan Martinez Aquino**
*Creador, Arquitecto de Software y Desarrollador Principal de **Quetzalcóatl***

[![GitHub Repository](https://img.shields.io/badge/GitHub-rocketquee%2FQuetzalc--atl-070B0A?style=flat-square&logo=github&logoColor=10B981)](https://github.com/rocketquee/Quetzalc-atl)
[![Release](https://img.shields.io/badge/Release-v0.2.3%20%C2%B7%20Diciembre%202026-D4AF37?style=flat-square&labelColor=070B0A)](https://github.com/rocketquee/Quetzalc-atl/releases/latest)

</div>

> **¿Quieres contribuir?** Abre una rama desde `main`, respeta las reglas de [`CONTEXT.md`](CONTEXT.md) (sin secretos, sin cambios no revisados en rutas protegidas) y envía un **Pull Request**. Todos los PRs se validan automáticamente mediante CI (`lint`, `typecheck`, `test`, `build`, `gitleaks` y supply chain).

---

<div align="center">
  <sub>Quetzalcóatl · v0.2.3 · Diciembre 2026</sub>
</div>
