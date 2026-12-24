<div align="center">
  <img src="docs/assets/quetzalcoatl-logo.svg" alt="Quetzalcóatl Logo" width="96" height="96" />
  <h1>Quetzalcóatl</h1>
  <p><strong>AI Control Plane colaborativo de escritorio</strong></p>
  <p>
    Orquesta múltiples modelos de IA, terminal nativa, skills y auditoría automática sobre un único contexto maestro versionado, sin exponer llaves ni escribir directamente en <code>main</code>.
  </p>

  <p>
    <img src="https://img.shields.io/badge/Desktop-Tauri%20v2-0B1215?style=flat-square&logo=tauri&logoColor=22D3EE" alt="Tauri v2" />
    <img src="https://img.shields.io/badge/UI-React%2019%20%2B%20TypeScript-0D9488?style=flat-square&logo=react&logoColor=FFFFFF" alt="React + TypeScript" />
    <img src="https://img.shields.io/badge/API-Fastify%205%20%2B%20Render-0F766E?style=flat-square&logo=fastify&logoColor=FFFFFF" alt="Fastify + Render" />
    <img src="https://img.shields.io/badge/DB-PostgreSQL%20%2B%20Aiven-0891B2?style=flat-square&logo=postgresql&logoColor=FFFFFF" alt="PostgreSQL + Aiven" />
    <img src="https://img.shields.io/badge/Queue-pg--boss-06B6D4?style=flat-square" alt="pg-boss" />
    <img src="https://img.shields.io/badge/Windows-.exe%20%2F%20.msi-D97706?style=flat-square&logo=windows&logoColor=FFFFFF" alt="Windows .exe / .msi" />
    <img src="https://img.shields.io/badge/Security-BYOK%20%2B%20OS%20Keychain-BE123C?style=flat-square" alt="BYOK + OS Keychain" />
  </p>

  <p>
    <a href="#arquitectura">Arquitectura</a> ·
    <a href="#seguridad-y-byok">Seguridad y BYOK</a> ·
    <a href="#módulos">Módulos</a> ·
    <a href="#instalación">Instalación</a> ·
    <a href="#variables-de-entorno">Variables de entorno</a> ·
    <a href="#desarrollo-local">Desarrollo local</a>
  </p>
</div>

---

## Qué es Quetzalcóatl

**Quetzalcóatl** es una **aplicación de escritorio instalable** (Tauri v2 + React + Rust), no un sitio web ni un SaaS de navegador, pensada para equipos que trabajan en paralelo con múltiples modelos de IA y requieren trazabilidad, seguridad y control humano (*human-in-the-loop*).

- **Contexto maestro único:** conversaciones, investigaciones, Prompt Studio y auditorías leen el mismo [`CONTEXT.md`](CONTEXT.md) versionado (`context_version_id`) con memoria semántica en `pgvector`.
- **Protección de `main`:** ningún agente ni integrante sobrescribe `main`. Cada propuesta viaja como `ChangeSet` en una rama temporal (`ai/<id>`), pasa por checks de GitHub Actions y requiere aprobación explícita (`owner` / `admin`) con validación anti-TOCTOU (`expected_head_sha`).
- **Control local + nube:** el binario nativo accede a `powershell.exe`, `.agents/skills/` y al **OS Keychain**; la API en **Render** y **Aiven PostgreSQL** sincronizan estado, bóveda cifrada, colas y gobernanza para todo el equipo.

---

## Arquitectura

```mermaid
flowchart LR
  subgraph DESKTOP["Cliente de escritorio (Tauri v2)"]
    UI["UI React 19 + TypeScript (Control Plane)"]
    IPC["IPC Nativo Rust"]
    SH["powershell.exe (streaming + guardas)"]
    SK[".agents/skills/ (lectura e instalación)"]
    KC["OS Keychain (keyring)"]
    UI --> IPC
    IPC --> SH
    IPC --> SK
    IPC --> KC
  end

  subgraph RENDER["Backend en la nube (Render)"]
    API["apps/api (Fastify 5)"]
    AUTH["OAuth 2.0 + PKCE / Magic Link"]
    GW["AI Gateway BYOK"]
    AUD["Audit & ChangeSets"]
    GOV["Governance / ADRs / Metrics"]
    API --> AUTH
    API --> GW
    API --> AUD
    API --> GOV
  end

  subgraph AIVEN["Datos y colas (Aiven)"]
    PG["PostgreSQL + pgvector"]
    BOSS["pg-boss (audit, reindex, calendar)"]
    PG --- BOSS
  end

  subgraph EXT["Proveedores externos"]
    CLOUD["OpenAI / Anthropic / Gemini / Groq / OpenRouter"]
    LOCAL["Ollama / LM Studio"]
    GH["GitHub App & Webhooks HMAC"]
    GCAL["Google Calendar (scope mínimo)"]
  end

  UI -->|"HTTPS + Bearer JWT"| API
  UI -.->|"Opcional loopback"| LOCAL
  API --> PG
  GW --> CLOUD
  AUD --> GH
  BOSS --> GCAL
```

---

## Seguridad y BYOK

```mermaid
flowchart TD
  U["Usuario"] -->|"1. Google OAuth 2.0 + PKCE / Magic Link"| L["Navegador del sistema (loopback RFC 8252)"]
  L -->|"refresh_token"| KC["OS Keychain local (nunca localStorage)"]
  U -->|"2. Vincula API key BYOK"| CHOICE{"Modo de almacenamiento"}
  CHOICE -->|"Solo local"| KC
  CHOICE -->|"Bóveda de equipo / personal"| VAULT["AES-256-GCM + Envelope Encryption"]
  U -->|"3. Ejecuta comando en Terminal"| GUARD{"¿Comando destructivo?"}
  GUARD -->|"No"| RUN["powershell.exe (timeout 120s)"]
  GUARD -->|"Sí"| CONFIRM["Modal de confirmación explícita"]
  CONFIRM -->|"Aprobado"| RUN
```

| Capa | Cómo se protege |
| --- | --- |
| **Sesión de usuario (`Login ≠ API Keys`)** | Google OAuth 2.0 + PKCE (`prompt=select_account`) en el navegador del sistema, o Magic Link. El `refresh_token` se resguarda en el **OS Keychain**. |
| **Precedencia BYOK** | Resolución determinista por solicitud: `local_keychain` → `personal_vault` → `workspace_vault` → `none`. Los valores completos nunca se reenvían ni imprimen en logs. |
| **Bóveda cifrada** | Envelope encryption (`AES-256-GCM`) en `provider_keys` usando `QUETZALCOATL_KMS_MASTER_KEY`. Las llaves locales nunca se persisten en base de datos. |
| **Terminal integrada** | Captura de salida en vivo con timeout de 120 s. Comandos destructivos (`rm -rf`, `Remove-Item -Recurse/-Force`, `git reset --hard`, `git push --force`, `DROP TABLE`, etc.) exigen confirmación explícita. |
| **Rutas protegidas y merges** | Webhooks verificados con `HMAC-SHA256`, auditoría en GitHub Actions (`lint`, `typecheck`, `test`, `gitleaks`, supply chain) y merge bloqueado (`409 Conflict`) si cambia `expected_head_sha`. |
| **Control de acceso** | Roles `owner` / `admin` / `member`, invitaciones `QTZ-XXXX-XXXX` con expiración/límite de usos y offboarding con revocación inmediata de sesiones. |

---

## Módulos

### Dashboards

| Módulo | Capacidades principales |
| --- | --- |
| **Overview** | 3 KPIs tabulares, salud en vivo de Render (`Live` / `Sleeping` / `Error` + latencia), gráfica apilada Recharts (`Datos reales` / `Demo`) y panel rápido de **Proveedores y servicios**. |
| **Analytics** | Distribución de tareas Kanban, desglose de auditorías, capacidad BYOK y actividad por integrante con ejes de alto contraste y estados vacíos accionables. |
| **Skills & Agents** | Catálogo curado + lectura real de `.agents/skills/`, chips de permisos (`Solo lectura`, `Terminal`, `Archivos`, `Red`, `Prompt`), visor `SKILL.md` vía IPC, toggle por workspace e importación desde Git/ruta local. |
| **Terminal** | Consola acoplable (`Ctrl+\``) y vista completa sobre `powershell.exe` con streaming en vivo, selector de CWD, presets seguros, copiar/limpiar buffer y modal de confirmación para comandos destructivos. |

### General

| Módulo | Capacidades principales |
| --- | --- |
| **Providers & Keys** | Catálogo extendido de 17 proveedores (**LLMs Cloud**, **Modelos Locales** y **Infraestructura**) + **proveedores personalizados** (OpenAI-compatible / REST), toggle activo, modelo predeterminado y prueba de conexión con latencia real en `ms`. |
| **Executions** | Historial persistido de corridas (`terminal`, `skill`, `api`) con filtros por estado, duración, exit code, visor completo de logs, re-ejecución y launchpad de inicio rápido. |
| **Settings** | Cuadrícula 2×2: invitaciones `QTZ-XXXX-XXXX`, gestión de miembros/offboarding, integraciones GitHub/Render (URL de Webhook lista para copiar) y preferencias de interfaz (densidad `Cómoda` / `Compacta` y atajos). |

### Workspace

| Módulo | Capacidades principales |
| --- | --- |
| **Audit & ChangeSets** | Bandeja de propuestas en ramas `ai/<id>`, visor de diff, semáforo de checks deterministas + auditor IA y acciones de aprobación/rechazo exclusivas para `owner` / `admin`. |
| **Multi-AI Chat** | Conversaciones con streaming SSE conectadas al `context_version_id` activo, selector unificado de proveedor/modelo (incluyendo OpenRouter) y generación nativa de imágenes (`/imagen`). |
| **Prompt Studio** | Generador de prompts enriquecido con `CONTEXT.md`, rutas protegidas y adjuntos (`@tarea`, `@investigación`, `@archivo`), más historial y envío directo a Chat. |
| **Kanban** | Tablero de 4 columnas (`Por hacer`, `En progreso`, `En auditoría`, `Hecho`), drag & drop, creación inline, filtros rápidos, vínculo a ChangeSets y plantilla de sprint de 1 clic. |
| **Governance** | Resumen de alertas críticas, filtro por severidad, **chequeo rápido de gobernanza** (Render, BYOK, rutas protegidas) y registro estructurado de ADRs (Contexto, Decisión, Consecuencias, Estado). |
| **Research** | Base de conocimiento editorial con filtros por tipo (`Hallazgo`, `ADR`, `Benchmark`, `RFC`), Markdown con fuentes, indexación `pgvector`, plantillas iniciales y envío a Prompt Studio / Chat. |
| **Calendar** | Mini-calendario mensual interactivo con hitos sincronizados desde Kanban, notas rápidas por día, exportación `.ics` y conector opcional **Google Calendar** (`calendar.events`). |

---

## Instalación

### Ruta A — Instalar en Windows (`.exe` / `.msi`)

No necesitas instalar Rust ni el Windows SDK en tu equipo para obtener el instalador:

1. Abre el repositorio en GitHub y entra a **Actions → Build Desktop (Windows)**.
2. Pulsa **Run workflow**, deja `api_url` en `https://quetzalc-atl.onrender.com` (o usa tu propia instancia) y confirma.
3. Cuando finalice el job **Build Windows Installers (.exe / .msi)**, baja a **Artifacts** y descarga **`quetzalcoatl-windows-installers`**.
4. Descomprime el `.zip` y ejecuta el instalador `.exe` (NSIS) o `.msi` (WiX).
5. Verifica que el backend responda antes de entrar:
   ```text
   https://quetzalc-atl.onrender.com/health
   ```
6. Abre **Quetzalcóatl** e inicia sesión con **Google OAuth** o **Magic Link**. El primer usuario bootstrap del workspace queda como `owner`; los siguientes se unen con un código `QTZ-XXXX-XXXX`.

### Ruta B — Desarrollo local

#### Prerrequisitos
- **Node.js** `>= 22`
- **pnpm** `>= 9` (repo fijado en `pnpm@12.4.2`)
- *(Opcional)* **Docker** para levantar PostgreSQL 16 + `pgvector` en local
- *(Opcional)* **Rust / Cargo** + WebView2 / Windows SDK para compilar Tauri nativo

#### Pasos
```bash
git clone https://github.com/rocketquee/Quetzalc-atl.git
cd Quetzalc-atl
pnpm install --frozen-lockfile
```

Copia el archivo de entorno del backend y completa tus placeholders locales (nunca subas `.env` a Git):

```bash
cp apps/api/.env.example apps/api/.env
```

Arranque rápido (frontend web + API):

```bash
pnpm dev:api            # Backend Fastify en http://127.0.0.1:3001
pnpm dev:desktop:web    # UI React en http://localhost:1420 (proxy /api)
```

App de escritorio nativa (si tienes Rust instalado):

```bash
pnpm dev:desktop
```

Con PostgreSQL local + migraciones:

```bash
docker compose up -d postgres
pnpm db:migrate
pnpm dev:api
```

Verificación completa del monorepo:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

---

## Variables de entorno

Las variables siguientes se configuran únicamente en el entorno del backend (`apps/api/.env` en local o variables seguras en **Render**). Nunca incluyas secretos en `apps/desktop`.

| Variable | Obligatoria | Valor / Placeholder | Propósito |
| --- | :---: | --- | --- |
| `DATABASE_URL` | Sí | `<TU_DATABASE_URL>` | Cadena PostgreSQL + `pgvector` (ej. Aiven con TLS). |
| `JWT_SECRET` | Sí | `<TU_JWT_SECRET>` | Secreto de firma JWT (mínimo 32 caracteres aleatorios). |
| `QUETZALCOATL_KMS_MASTER_KEY` | Sí | `<TU_KMS_MASTER_KEY_64_HEX>` | Llave maestra (32 bytes hex) para cifrado `AES-256-GCM` de llaves BYOK. |
| `GOOGLE_CLIENT_ID` | OAuth Google | `<TU_GOOGLE_CLIENT_ID>` | Client ID OAuth 2.0 (Desktop app / PKCE). |
| `GOOGLE_CLIENT_SECRET` | OAuth Google | `<TU_GOOGLE_CLIENT_SECRET>` | Client Secret OAuth 2.0 en backend. |
| `GITHUB_CLIENT_ID` | OAuth GitHub | `<TU_GITHUB_CLIENT_ID>` | Client ID de OAuth / GitHub App. |
| `GITHUB_CLIENT_SECRET` | OAuth GitHub | `<TU_GITHUB_CLIENT_SECRET>` | Client Secret de GitHub. |
| `GITHUB_WEBHOOK_SECRET` | Recomendada | `<TU_GITHUB_WEBHOOK_SECRET>` | Verifica firmas `HMAC-SHA256` en `/api/webhooks/github`. |
| `CORS_ALLOWED_ORIGINS` | Sí | `http://tauri.localhost,https://tauri.localhost,tauri://localhost` | Orígenes permitidos estrictos para Tauri v2 (Windows, macOS y Linux). |
| `TRUST_PROXY` | Sí (prod) | `true` | Respeta `X-Forwarded-*` detrás del proxy TLS de Render. |
| `ALLOW_DEV_AUTH` | Sí (prod) | `false` | Debe permanecer en `false` en producción. |

> En el frontend (`apps/desktop`), la única variable opcional de build es `VITE_API_URL`. Si se omite en producción, la app apunta automáticamente a `https://quetzalc-atl.onrender.com`.

---

## Estructura del monorepo

```text
Quetzalcóatl/
├── .github/workflows/
│   ├── ci.yml                     # Lint, typecheck, test, build, Gitleaks y rutas protegidas
│   └── build-desktop.yml          # Build Windows (.exe / .msi) con Tauri v2
├── apps/
│   ├── api/                       # Backend Fastify 5, OAuth PKCE, AI Gateway, webhooks y pg-boss
│   └── desktop/                   # App Tauri v2 + React 19 + Tailwind CSS v4 + src-tauri/
├── packages/
│   ├── ai-gateway/                # Router multi-proveedor y generación de imágenes
│   ├── contracts/                 # Esquemas Zod y tipos compartidos
│   ├── crypto/                    # Envelope encryption AES-256-GCM
│   └── db/                        # Esquema Drizzle, migraciones (0000–0004) y pg-boss
├── docs/
│   ├── assets/quetzalcoatl-logo.svg
│   ├── ARQUITECTURA.md
│   ├── DEPLOY_ONLINE.md
│   ├── HANDOFF.md
│   ├── INCONSISTENCIAS_Y_RIESGOS.md
│   └── ROADMAP.md
├── CONTEXT.md                     # Contexto maestro versionado del proyecto
├── docker-compose.yml
└── turbo.json
```

---

## Documentación adicional

| Documento | Contenido |
| --- | --- |
| [`docs/DEPLOY_ONLINE.md`](docs/DEPLOY_ONLINE.md) | Despliegue en producción con **Render + Aiven**, `CORS_ALLOWED_ORIGINS`, OAuth, webhook GitHub y build Windows. |
| [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md) | Decisiones técnicas, flujos de datos, gobernanza de merges y diseño de capas. |
| [`docs/INCONSISTENCIAS_Y_RIESGOS.md`](docs/INCONSISTENCIAS_Y_RIESGOS.md) | Riesgos identificados y mitigaciones de seguridad (I-01 a I-14). |
| [`CONTEXT.md`](CONTEXT.md) | Reglas inviolables, convenciones y lista canónica de rutas protegidas. |
| [`docs/ROADMAP.md`](docs/ROADMAP.md) | Hoja de ruta y estado por fases. |
