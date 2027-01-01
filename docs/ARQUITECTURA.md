# Arquitectura Técnica — Quetzalcóatl

> **Versión:** `v0.2.3`  
> **Estado:** En producción (**Render** + **Aiven PostgreSQL** + **Tauri v2 Windows**)  
> **Última actualización:** Diciembre 2026  
> **Mapa interactivo:** [`docs/arquitectura-interactiva.html`](arquitectura-interactiva.html) ([vista previa](https://htmlpreview.github.io/?https://github.com/rocketquee/Quetzalc-atl/blob/main/docs/arquitectura-interactiva.html))

Este documento define la arquitectura definitiva de **Quetzalcóatl**, justificando el stack, flujos de seguridad, autenticación extensible, bóveda BYOK dual, Tablero Kanban, Calendario integrado, gobernanza de merges y despliegue.

---

## 1. Selección y Justificación del Stack

### 1.1 Cliente de Escritorio Multiplataforma (**Tauri v2**)

| Criterio | **Tauri v2 + React 19 + TS** *(Aprobado)* | Electron + React + TS | Flutter (Dart) | React Native |
| --- | --- | --- | --- | --- |
| Peso del instalador | **~10–15 MB** | ~120–200 MB | ~25–45 MB | ~40–80 MB |
| Consumo de RAM en reposo | **Muy bajo** (WebView nativo) | Alto (Chromium) | Bajo–Medio | Medio |
| OS Keychain / Capabilities | **Excelente** (Rust nativo + `keyring`) | Buena | Buena | Buena |
| UI limpia + Diff Viewer + Kanban | **Excelente** (Tailwind v4 + ecosistema React) | Excelente | Buena | Limitada en escritorio |
| Contratos compartidos | **100% TypeScript** (`packages/contracts`) | 100% TypeScript | No | 100% TypeScript |
| Updates internos / Móvil futuro | **Firma Ed25519** + Tauri Mobile Fase 4 | Sin móvil | Excelente | Excelente |

### 1.2 Backend / Control Plane

| Capa | Tecnología | Justificación |
| --- | --- | --- |
| **Monorepo** | `pnpm workspaces` + `Turborepo` | Build incremental, caché y contratos estrictos compartidos. |
| **API & AI Gateway** | **Node.js 22+ + TypeScript + Fastify 5 + Zod** | Alto rendimiento en streaming SSE y validación tipada de extremo a extremo. |
| **Base de datos & RAG** | **PostgreSQL 16 + `pgvector` + Drizzle ORM** | Datos relacionales ACID, bitácora y vectores filtrados por `context_version_id` en un solo motor. |
| **Cola de trabajos** | **`pg-boss` sobre PostgreSQL** *(Fases 1–2)* | Sin infraestructura extra de Redis en el MVP; Redis + BullMQ queda como ruta de escalado en Fase 4. |
| **Cifrado BYOK dual** | **Envelope Encryption (`AES-256-GCM` + KMS/KEK)** + modo opcional **OS Keychain solo local** | Balance entre auditoría/multi-dispositivo y máxima privacidad local opcional. |
| **Auditoría determinista** | **GitHub Actions** (`lint`, `typecheck`, `tests`, `gitleaks`, rutas protegidas, `pnpm audit`) | Ejecución en runners efímeros aislados sin riesgo de RCE en el Control Plane. |

---

## 2. Diagramas de Arquitectura y Flujos

### 2.1 Arquitectura de Componentes

```mermaid
flowchart LR
    subgraph Client["App de Escritorio (Tauri v2)"]
        UI["UI React 19 + Tailwind v4 (7 modulos)"]
        RustCore["Nucleo Rust (Capabilities + Ed25519)"]
        Keychain["OS Keychain (Refresh Token + BYOK local opcional)"]
        UI <--> RustCore
        RustCore <--> Keychain
    end

    subgraph Cloud["Quetzalcoatl Control Plane (Docker)"]
        API["API & Auth Server (Fastify + Zod)"]
        Gateway["Multi-AI Gateway (Adapters + SSE)"]
        Vault["Boveda BYOK (AES-256-GCM + KMS)"]
        DB["PostgreSQL 16 + pgvector + pg-boss"]
        Worker["Worker (Auditor Semantico + RAG + Calendar Sync)"]

        API --> Gateway
        API --> Vault
        API --> DB
        Gateway --> Vault
        Gateway --> DB
        DB -->|"pg-boss jobs"| Worker
        Worker --> Gateway
    end

    subgraph Providers["Proveedores de IA Externos"]
        OpenAI["OpenAI API"]
        Gemini["Google Gemini API"]
        Anthropic["Anthropic Claude API"]
        Groq["Groq API"]
        OpenRouter["OpenRouter API"]
    end

    subgraph External["Identidad, Calendario y Git"]
        AuthProviders["OAuth PKCE / Extensible (Google, GitHub, Magic Link)"]
        GCal["Google Calendar Skill Opcional (calendar.events)"]
        GHApp["GitHub App (Ramas, PRs, Webhooks)"]
        GHActions["GitHub Actions (Lint, Tests, Gitleaks, Supply Chain)"]
    end

    UI <-->|"HTTPS / SSE (+ x-local-provider-key opcional)"| API
    RustCore -.->|"Navegador del sistema (RFC 8252)"| AuthProviders
    API <-->|"Intercambio code + verifier"| AuthProviders
    API -.->|"OAuth incremental opcional"| GCal

    Gateway --> OpenAI
    Gateway --> Gemini
    Gateway --> Anthropic
    Gateway --> Groq
    Gateway --> OpenRouter

    API <-->|"REST + Webhooks HMAC"| GHApp
    GHApp --> GHActions
    GHActions -->|"Check Runs"| GHApp
```

### 2.2 Flujo End-to-End de un `ChangeSet` (Human-in-the-Loop)

```mermaid
sequenceDiagram
    actor Member as "Integrante / IA"
    participant App as "App Quetzalcoatl"
    participant API as "Control Plane API"
    participant GH as "GitHub App"
    participant Actions as "GitHub Actions"
    participant Worker as "Worker (pg-boss)"
    actor Admin as "Owner / Admin"

    Member->>App: Propone cambio (vinculado a Tarea Kanban opcional)
    App->>API: POST /changesets (context_version_id)
    API->>API: Preflight (rutas protegidas, secretos, limite diff)
    API->>GH: Crea rama ai/<id> y Pull Request
    GH-->>API: PR creado + head_sha inicial

    par Auditoria Determinista (aislada)
        GH->>Actions: Dispara ci.yml en runner efimero
        Actions-->>GH: Check Runs (lint, typecheck, test, gitleaks, supply chain)
        GH->>API: Webhook check_suite (HMAC-SHA256)
    and Auditoria Semantica IA
        API->>Worker: Encola audit-changeset en pg-boss
        Worker->>Worker: Analiza diff sanitizado (<= 150 KB / 2500 lineas) + CONTEXT.md
        Worker-->>API: Guarda AuditReport JSON (semaforo verde / ambar / rojo)
    end

    API-->>App: Actualiza estado en Auditoria & Cambios y mueve tarjeta Kanban
    Admin->>App: Revisa diff, rutas protegidas, riesgos y Checks
    alt main avanzo con conflictos
        API-->>App: Exige rebase + re-auditoria antes del merge
    else Aprobar y fusionar
        Admin->>App: Clic en Aprobar y fusionar
        App->>API: POST /changesets/:id/approve (expected_head_sha)
        API->>GH: Merge PR verificando sha exacto (anti-TOCTOU)
        GH-->>API: Merge completado en main
        GH->>API: Webhook push a main
        API->>Worker: Re-indexa CONTEXT.md -> nuevo context_version_id
    else Pedir ajustes / Rechazar
        Admin->>App: Comentarios o rechazo
        App->>API: Actualiza PR y estado del ChangeSet
    end
```

---

## 3. Autenticación Extensible, Invitaciones y Offboarding

- **Capa extensible (`auth_identities`):** Google OAuth 2.0 + PKCE (RFC 8252) es el proveedor principal, pero el diseño permite vincular **cualquier cuenta** (Gmail personal, Google Workspace, GitHub OAuth o Magic Link por correo electrónico) hacia un único `users.id`.
- **Invitación por código (`QTZ-XXXX-XXXX`):**
  1. `owner`/`admin` crea el código con `role` (`member` | `admin`), `expiresInHours`, `maxUses`.
  2. El invitado inicia sesión con su cuenta y llama a `POST /api/invitations/redeem`.
  3. El servidor valida atomicidad (no expirado, no revocado, `used_count < max_uses`), incrementa el contador y crea el registro en `workspace_members`.
- **Offboarding / revocación:**
  - `owner`/`admin` revoca a un miembro -> `workspace_members.status = 'revoked'`, se revocan todas sus filas en `sessions` (sus tokens JWT/refresh dejan de funcionar de inmediato) y pierde acceso a las API keys del workspace. El último `owner` está protegido contra auto-revocación.

---

## 4. Gateway Multi-IA y Bóveda BYOK Dual

Todos los proveedores implementan `AIProviderAdapter` (`packages/ai-gateway`):
- **OpenAI**, **Google Gemini API**, **Anthropic (Claude)**, **Groq** y **OpenRouter**.

### Orden de resolución de API key
1. **Solo local (`local_keychain`):** enviada efímeramente en el header `x-local-provider-key` por TLS. **Nunca** se persiste en base de datos ni se escribe en logs; tampoco se usa en workers en segundo plano.
2. **BYOK personal (`server_vault`):** descifrada efímeramente en memoria usando `EnvelopeCipher` (`AES-256-GCM` + DEK + KMS/KEK).
3. **Llave compartida del workspace (`server_vault`):** si el miembro no tiene llave personal activa y el Admin lo habilita.

---

## 5. Modelo de Datos Conceptual (PostgreSQL 16 + `pgvector` + `pg-boss`)

| Tabla | Responsabilidad |
| --- | --- |
| `workspaces` | Workspace lógico, presupuesto, lista blanca de proveedores IA. |
| `users` | Perfil unificado de persona (`email`, `display_name`, `avatar_url`). |
| `auth_identities` | Identidades vinculadas (`google`, `github`, `magic_link`) -> `users.id`. |
| `sessions` | Refresh tokens con hash SHA-256, expiración y `revoked_at` (soporte offboarding inmediato). |
| `workspace_members` | Relación usuario–workspace, rol (`owner`/`admin`/`member`) y `status` (`active`/`revoked`). |
| `invitation_codes` | Códigos `QTZ-XXXX-XXXX` (hash + hint enmascarado, rol, expiración, `max_uses`, `used_count`, `revoked_at`). |
| `repositories` | Repos vinculados vía GitHub App (`installation_id`, `repo_full_name`, `default_branch`). |
| `provider_keys` | Metadatos y sobres cifrados BYOK (`storage_mode`: `server_vault` \| `local_keychain`, `scope`, `last4`, `dek_encrypted`, `ciphertext`). |
| `context_versions` / `context_chunks` | Instantáneas de `CONTEXT.md` (`context_version_id`, `commit_sha`) y embeddings `vector(1536)`. |
| `conversations` / `messages` | Historial de Chat Multi-IA con proveedor/modelo, tokens, costo y `context_version_id`. |
| `changesets` / `audit_reports` / `approval_events` | Propuestas en rama `ai/<id>`, resultados deterministas/semánticos y bitácora inmutable de decisiones del Admin. |
| `research_entries` | Hallazgos, spikes y ADRs ligados a commits, PRs y `ChangeSets`. |
| `kanban_tasks` | Tablero Kanban ligero (`column`: `todo` \| `in_progress` \| `in_audit` \| `done`, `assignee_id`, `labels`, `due_date`, enlaces a `changeset_id` y `research_entry_id`). |
| `calendar_annotations` | Notas/hitos/bloqueos/recordatorios en PostgreSQL (exportables a `.ics`) + campo opcional `google_event_id` para sincronización con **Google Calendar**. |
| `usage_ledger` | Consumo de tokens y costos estimados por usuario, workspace, proveedor y tipo. |

---

## 6. Gobernanza de Merges, Límites y Despliegue

- **Conflictos de merge (`main` avanzado):** cuando `main` avanza y genera conflicto o cambia `CONTEXT.md`, la API marca el `ChangeSet` como `needs_rebase` / `stale_context`. Debe realizarse rebase de `ai/<id>` y re-ejecutar auditoría antes de aprobar con `expected_head_sha`.
- **Límites de tamaño de diff en auditoría:** máximo por defecto **150 KB** o **2 500 líneas útiles** (excluyendo lockfiles y binarios). Si un `ChangeSet` excede este límite, se emite semáforo **ámbar** (`diff_limit_exceeded`) recomendando dividir la propuesta.
- **Rutas protegidas y supply chain:** definidas en `packages/contracts/src/security.ts` y verificadas en preflight API y GitHub Actions (`.github/workflows/ci.yml` + `gitleaks` + `pnpm audit`).
- **Estrategia simple de despliegue:** un único `docker-compose.yml` con **PostgreSQL 16 (`pgvector` + `pg-boss`)** y el contenedor **`apps/api`** (`Dockerfile`), sin Redis ni orquestadores complejos en Fases 1–2.

---

## 7. Sistema de Diseño UI/UX y Navegación Lateral

Arquitectura de **3 capas de tokens** (`primitive → semantic → component`) implementada en `apps/desktop/src/styles.css` y documentada en [`docs/brand-guidelines.md`](brand-guidelines.md), siguiendo las skills `.agents/skills/brand`, `.agents/skills/design-system` y `.agents/skills/ui-styling`.

Tokens oficiales: fondo `#FFFFFF`, superficies `#F8FAFC`, bordes `#E2E8F0`, acento `#2563EB`, texto `#0F172A` / `#475569`, semáforos `#16A34A` / `#D97706` / `#DC2626`.

### Patrón de ejecución en vivo (`apps/desktop/src/components/live-execution/`)
Utilizado en **Auditoría & Cambios** y **Chat Multi-IA**:
- **`ActivityHeader`:** línea compacta `Worked for <tiempo> › <hechos>/<total> steps` con toggle accesible (`aria-expanded`).
- **`TaskProgressCard`:** tarjeta de progreso con pasos `done` / `in_progress` / `paused` / `pending`.
- **`ChangeSetReviewCard`:** tarjeta desplegable `<N> files changed +<ins> -<del>` con botón **`Review`**, lista de archivos con icono por tipo, alerta de ruta protegida y footer `<N> task running`.

Barra lateral fija con los **7 módulos**:
1. **Auditoría & Cambios**
2. **Tablero / Tareas** *(Kanban estilo Trello)*
3. **Chat Multi-IA**
4. **Investigaciones**
5. **Calendario & Notas** *(PostgreSQL + `.ics` + skill opcional Google Calendar)*
6. **API Keys (BYOK)**
7. **Configuración / GitHub** *(Auth, invitaciones `QTZ-XXXX-XXXX`, offboarding, GitHub App)*

---

## 8. Árbol de Carpetas del Repositorio (Monorepo)

```text
quetzalcoatl/
├── .github/workflows/
│   └── ci.yml                      # lint, typecheck, test, gitleaks, rutas protegidas, audit
├── apps/
│   ├── desktop/                    # Tauri v2 + React 19 + Tailwind CSS v4
│   │   ├── src/
│   │   │   ├── App.tsx             # Layout minimalista con 7 modulos
│   │   │   ├── modules/            # audit, kanban, chat, research, calendar, byok, settings
│   │   │   └── lib/                # api.ts, keychain.ts (bridge Tauri keyring)
│   │   └── src-tauri/              # Rust: capabilities, OS Keychain, loopback OAuth RFC 8252
│   └── api/                        # Control Plane API + AI Gateway (Fastify 5 + TS)
│       ├── Dockerfile
│       └── src/
│           ├── auth/               # JWT, sesiones revocables, RBAC
│           ├── store/              # memory-store (dev sin Docker) + postgres-store (Drizzle)
│           └── routes/             # health, auth, invitations, keys, context, chat, kanban, security
├── packages/
│   ├── contracts/                  # Esquemas Zod y PROTECTED_PATH_PATTERNS
│   ├── crypto/                     # EnvelopeCipher AES-256-GCM, PKCE, HMAC, QTZ codes, secret scan
│   ├── db/                         # Drizzle schema (pgvector), migracion SQL inicial y wrapper pg-boss
│   └── ai-gateway/                 # Adaptadores OpenAI, Gemini, Anthropic, Groq, OpenRouter + router
├── docs/
│   ├── INCONSISTENCIAS_Y_RIESGOS.md
│   ├── ARQUITECTURA.md
│   └── ROADMAP.md
├── CONTEXT.md
├── docker-compose.yml              # PostgreSQL 16 (pgvector + pg-boss) + API opcional
├── eslint.config.mjs
├── package.json
├── pnpm-workspace.yaml
├── tsconfig.base.json
└── turbo.json
```
