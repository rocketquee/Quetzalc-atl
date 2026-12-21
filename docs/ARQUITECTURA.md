# Arquitectura Técnica — Quetzalcóatl

> **Versión:** `v0.1.0-draft`  
> **Estado:** Propuesta arquitectónica pendiente de ratificación del Admin  
> **Última actualización:** 2026-12-21

Este documento define la arquitectura objetivo de **Quetzalcóatl**, justificando la selección tecnológica, los flujos de seguridad, el gateway multi-IA, el modelo de datos y la estructura del monorepo.

---

## 1. Selección y Justificación del Stack

### 1.1 Cliente de Escritorio Multiplataforma (Recomendado: **Tauri v2**)

**Quetzalcóatl** es una aplicación instalable de escritorio (no una web). Comparamos las principales alternativas multiplataforma:

| Criterio | **Tauri v2 + React 19 + TS** *(Recomendado)* | Electron + React + TS | Flutter (Dart) | React Native (Desktop/Mobile) |
| --- | --- | --- | --- | --- |
| Peso del instalador | **~10–15 MB** | ~120–200 MB | ~25–45 MB | ~40–80 MB |
| Consumo de RAM en reposo | **Muy bajo** (usa WebView nativo) | Alto (incluye Chromium) | Bajo–Medio | Medio |
| Seguridad del núcleo / OS Keychain | **Excelente** (Rust nativo + capabilities estrictas) | Buena (pero mayor superficie JS/Node) | Buena (plugins) | Buena (módulos nativos) |
| UI limpia tipo Linear / Diff viewer | **Excelente** (ecosistema web: Tailwind, Monaco/CodeMirror) | Excelente | Buena (diffs complejos requieren más código) | Limitada en escritorio complejo |
| Código compartido con Backend/Contratos | **100% TypeScript** (`packages/contracts`) | 100% TypeScript | No (requiere duplicar tipos en Dart) | 100% TypeScript |
| Ruta futura a móvil (iOS/Android) | **Sí** (Tauri v2 Mobile en Fase 4) | No | Excelente | Excelente |

**Decisión:** **Tauri v2 + React 19 + TypeScript + Vite + Tailwind CSS v4** ofrece el mejor equilibrio entre ligereza, seguridad nativa en Rust (almacenamiento de sesión en OS Keychain, loopback OAuth, auto-updater firmado con Ed25519), productividad para construir visores de diff y chat en tiempo real, y reutilización total de contratos Zod/TypeScript con el backend. Además, mantiene abierta la puerta a un *companion* móvil en Fase 4 con **Tauri Mobile**.

### 1.2 Backend / Control Plane en la Nube

| Capa | Tecnología | Justificación |
| --- | --- | --- |
| **Monorepo** | `pnpm workspaces` + `Turborepo` | Build incremental, caché y compartición estricta de paquetes entre desktop, API y worker. |
| **API & AI Gateway** | **Node.js 22 LTS + TypeScript + Fastify + Zod** | Alto rendimiento en streaming SSE, tipado de extremo a extremo y validación estricta de payloads. |
| **Base de datos & RAG** | **PostgreSQL 16 + `pgvector` + Drizzle ORM** | Consolida datos relacionales ACID, bitácora de auditoría y búsqueda vectorial filtrada por `context_version_id` en un solo motor operativo. |
| **Cola de trabajos** | **Redis + BullMQ** *(Alternativa MVP: `pg-boss` sobre Postgres)* | Orquesta auditorías semánticas, re-indexación de `CONTEXT.md` y procesamiento asíncrono de webhooks con reintentos e idempotencia. |
| **Cifrado de llaves** | **Envelope Encryption (AES-256-GCM + KMS/KEK)** | Aísla las API keys BYOK en reposo; la KEK nunca reside junto a la base de datos. |
| **Ejecución de `lint` / `tests` / `secret scan`** | **GitHub Actions (Check Runs)** | Aísla la ejecución de código no confiable en runners efímeros y elimina el riesgo de RCE en el Control Plane. |

---

## 2. Diagramas de Arquitectura y Flujos

### 2.1 Arquitectura de Componentes

```mermaid
flowchart LR
    subgraph Client["App de Escritorio (Tauri v2)"]
        UI["UI React 19 + Tailwind v4"]
        RustCore["Nucleo Rust (Capabilities)"]
        Keychain["OS Keychain (Solo Refresh Token)"]
        UI <--> RustCore
        RustCore <--> Keychain
    end

    subgraph Cloud["Quetzalcoatl Control Plane"]
        API["API & Auth Server (Fastify + Zod)"]
        Gateway["Multi-AI Gateway (Adapters + SSE)"]
        Vault["Boveda BYOK (AES-256-GCM + KMS)"]
        Queue["Cola de Trabajos (BullMQ / pg-boss)"]
        Worker["Worker (Auditor Semantico + RAG)"]
        DB["PostgreSQL 16 + pgvector"]

        API --> Gateway
        API --> Vault
        API --> DB
        API --> Queue
        Gateway --> Vault
        Gateway --> DB
        Queue --> Worker
        Worker --> Gateway
        Worker --> DB
    end

    subgraph Providers["Proveedores de IA Externos"]
        OpenAI["OpenAI API"]
        Gemini["Google Gemini API"]
        Anthropic["Anthropic Claude API"]
        Groq["Groq API"]
        OpenRouter["OpenRouter API"]
    end

    subgraph External["Identidad y Git"]
        GoogleOAuth["Google OAuth 2.0 (PKCE)"]
        GHApp["GitHub App (Ramas, PRs, Webhooks)"]
        GHActions["GitHub Actions (Lint, Tests, Gitleaks)"]
    end

    UI <-->|"HTTPS / SSE"| API
    RustCore -.->|"Navegador del sistema (RFC 8252)"| GoogleOAuth
    API <-->|"Intercambio code + verifier"| GoogleOAuth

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
    participant Worker as "Worker Auditor IA"
    actor Admin as "Administrador"

    Member->>App: Propone cambio (desde Chat o editor)
    App->>API: POST /changesets (incluye context_version_id)
    API->>GH: Crea rama ai/<id> y Pull Request
    GH-->>API: PR creado + head_sha inicial

    par Auditoria Determinista (aislada)
        GH->>Actions: Dispara workflow en runner efimero
        Actions-->>GH: Check Runs (lint, tests, gitleaks)
        GH->>API: Webhook check_suite (firma HMAC-SHA256)
    and Auditoria Semantica IA
        API->>Worker: Encola job audit_changeset(changeset_id, head_sha)
        Worker->>Worker: Lee diff sanitizado + CONTEXT.md
        Worker-->>API: Guarda AuditReport JSON (riesgo y semaforo)
    end

    API-->>App: Actualiza estado en vivo (verde / ambar / rojo)
    Admin->>App: Revisa diff, riesgos y Checks
    alt Aprobar y fusionar
        Admin->>App: Clic en Aprobar y fusionar
        App->>API: POST /changesets/:id/approve (expected_head_sha)
        API->>GH: Merge PR verificando sha exacto (anti-TOCTOU)
        GH-->>API: Merge completado en main (new_commit_sha)
        GH->>API: Webhook push a main
        API->>Worker: Si cambio CONTEXT.md o docs -> nuevo context_version_id + re-index RAG
    else Pedir ajustes
        Admin->>App: Comentarios de ajuste
        App->>API: Cambia estado a changes_requested + comentario en PR
    else Rechazar
        Admin->>App: Rechazar propuesta
        App->>API: Cierra PR y marca rama ai/<id> como rechazada
    end
```

---

## 3. Arquitectura del Gateway Multi-IA

Todos los proveedores implementan una interfaz común dentro de `packages/ai-gateway` para añadir nuevos modelos o agentes sin tocar la UI ni el API principal:

```ts
export interface AIProviderAdapter {
  readonly id: 'openai' | 'gemini' | 'anthropic' | 'groq' | 'openrouter';
  validateKey(apiKey: string): Promise<KeyValidationResult>;
  listModels(apiKey: string): Promise<ModelDescriptor[]>;
  streamCompletion(request: NormalizedChatRequest, apiKey: string): AsyncIterable<StreamChunk>;
  countAndEstimateCost(usage: TokenUsage, modelId: string): CostEstimate;
}
```

### Características clave del Gateway
1. **Resolución de llaves BYOK:** Prioriza la llave configurada por el usuario; si no tiene una activa para ese proveedor y el Admin lo permite, utiliza la llave compartida del workspace.
2. **Inyección de contexto unificado:** Ante cada petición, el gateway obtiene la versión activa de `CONTEXT.md` (y en Fase 2 los chunks más relevantes de `pgvector` filtrados estrictamente por `context_version_id`), marcando los headers de **Prompt Caching** cuando el proveedor lo soporta.
3. **Lista blanca y políticas de privacidad:** Verifica que el `provider` y `modelId` estén habilitados por el Admin del workspace antes de desencriptar la llave en memoria.
4. **Telemetría y presupuestos:** Registra en `usage_ledger` los tokens de entrada/salida/caché, latencia, `context_version_id`, costo estimado y propietario de la llave (sin almacenar el valor de la API key).

---

## 4. Modelo de Datos Conceptual (PostgreSQL 16 + `pgvector`)

| Tabla | Responsabilidad principal |
| --- | --- |
| `workspaces` | Espacio de trabajo lógico, presupuesto de tokens, lista blanca de proveedores IA. |
| `users` | Identidad obtenida vía Google OAuth (`google_sub`, email, nombre, avatar). |
| `workspace_members` | Relación usuario–workspace y rol (`owner`, `admin`, `member`). |
| `repositories` | Repositorio vinculado vía GitHub App (`installation_id`, `repo_full_name`, rama protegida `main`). |
| `provider_keys` | Metadatos de API keys BYOK (scope `personal`/`workspace`, `provider`, `last4`, `dek_encrypted`, `ciphertext`, `status`). |
| `context_versions` | Instantáneas inmutables de `CONTEXT.md` (`context_version_id`, `commit_sha`, `raw_content`, `is_active`, `created_at`). |
| `context_chunks` | Fragmentos y columna `vector` (`pgvector`) ligados por FK a `context_version_id` para RAG sin fuga entre versiones. |
| `conversations` / `messages` | Historial de **Chat Multi-IA**, proveedor/modelo usado, tokens, costo y `context_version_id`. |
| `changesets` | Propuestas de cambio (`id`, `branch_name` `ai/<id>`, `pr_number`, `head_sha`, `base_context_version_id`, `status`, `author_id`). |
| `audit_reports` | Resultados de checks de GitHub Actions y reporte JSON estructurado del Auditor Semántico (`semaphore`, `risk_level`, `findings`). |
| `approval_events` | Bitácora inmutable (append-only) de aprobaciones, solicitudes de ajuste y rechazos del Admin. |
| `research_entries` | Registros del módulo **Investigaciones** (título, tipo `finding`/`adr`/`spike`, contenido Markdown, enlaces a commits/PRs/`ChangeSets`). |
| `calendar_annotations` | Notas, hitos, bloqueos y recordatorios del módulo **Calendario & Notas**, con visibilidad (`personal`/`shared`) y referencias cruzadas. |
| `usage_ledger` | Contabilidad de consumo de tokens y costos estimados por usuario, workspace, proveedor y tipo (`chat`/`audit`/`embedding`). |

---

## 5. Seguridad y Gobernanza

- **Google OAuth 2.0 + PKCE (RFC 8252):** Sin `client_secret` en el cliente de escritorio; sesión persistida en **OS Keychain** y tokens de acceso de corta duración en memoria.
- **Bóveda BYOK (Envelope Encryption):** Cifrado `AES-256-GCM` por llave con DEK individual envuelta por KEK en KMS. Desencriptación efímera únicamente dentro del Gateway/Worker al realizar la llamada TLS saliente.
- **Autorización RBAC en servidor:** Toda acción sensible (`approve`, `reject`, `manage_workspace_keys`, `update_github_config`, `edit_provider_allowlist`) valida rol `owner`/`admin` en backend, nunca solo en la UI.
- **Integridad de Git y anti-TOCTOU:** Los webhooks se verifican con `X-Hub-Signature-256` (HMAC-SHA256) e idempotencia por `X-GitHub-Delivery`. El merge a `main` siempre envía `expected_head_sha`.
- **Aislamiento contra RCE:** Ningún comando del repositorio usuario se ejecuta en los servidores de Quetzalcóatl; toda ejecución ocurre en GitHub Actions.
- **Defensa contra Prompt Injection:** Los diffs se tratan como entrada no confiable, la respuesta del Auditor Semántico pasa por validación Zod estricta y nunca puede anular un fallo de check determinista.

---

## 6. Sistema de Diseño UI/UX

Estética minimalista, espaciosa y de alto contraste para escritorio:

| Token | Valor Hex | Uso |
| --- | --- | --- |
| `--bg-canvas` | `#FFFFFF` | Fondo principal de vistas y paneles de lectura |
| `--bg-surface` | `#F8FAFC` | Barra lateral, tarjetas secundarias y encabezados de tabla |
| `--border-subtle` | `#E2E8F0` | Divisores finos (1px), bordes de tarjetas e inputs |
| `--accent-primary` | `#2563EB` | Botones primarios, selección activa, enlaces e indicador de foco |
| `--text-primary` | `#0F172A` | Títulos y contenido principal |
| `--text-secondary` | `#475569` | Metadatos, etiquetas, ayudas y timestamps |
| `--status-pass` | `#16A34A` | Auditoría aprobada / semáforo verde |
| `--status-warn` | `#D97706` | Riesgo medio / `stale_context` / semáforo ámbar |
| `--status-fail` | `#DC2626` | Fallo de check / secreto detectado / semáforo rojo |

### Estructura del Layout de Escritorio
- **Barra lateral izquierda fija:** Selector de workspace + los 6 módulos (**Auditoría & Cambios**, **Chat Multi-IA**, **Investigaciones**, **Calendario & Notas**, **API Keys (BYOK)**, **Configuración / GitHub**) + perfil Google del usuario.
- **Barra superior contextual:** Indicador discreto de `context_version_id` activo (con enlace a `CONTEXT.md`), repositorio conectado y rol (`Owner` / `Admin` / `Member`).
- **Área principal:** Vistas limpias de panel único o maestro–detalle (ej. lista de `ChangeSets` + visor de diff y panel de auditoría).

---

## 7. Árbol de Carpetas del Repositorio (Monorepo Previsto)

```text
quetzalcoatl/
├── .github/
│   └── workflows/
│       ├── ci.yml                  # Lint, typecheck, tests y gitleaks en PRs
│       └── release-desktop.yml     # Build multiplataforma Tauri v2 (Fase 4)
├── apps/
│   ├── desktop/                    # App de escritorio Tauri v2 + React 19
│   │   ├── src/
│   │   │   ├── app/                # Router, layout lateral y proveedores de estado
│   │   │   ├── modules/
│   │   │   │   ├── audit/          # Auditoría & Cambios (diff viewer, semáforos)
│   │   │   │   ├── chat/           # Chat Multi-IA
│   │   │   │   ├── research/       # Investigaciones
│   │   │   │   ├── calendar/       # Calendario & Notas
│   │   │   │   ├── byok/           # API Keys (BYOK)
│   │   │   │   └── settings/       # Configuración / GitHub
│   │   │   ├── components/         # UI primitiva (tokens #FFFFFF/#F8FAFC/#E2E8F0/#2563EB)
│   │   │   └── lib/                # Cliente API, SSE, hooks
│   │   └── src-tauri/              # Núcleo Rust, capabilities, OS Keychain, OAuth loopback
│   ├── api/                        # Control Plane API + AI Gateway (Fastify + TS)
│   │   └── src/
│   │       ├── modules/            # auth, workspaces, keys, context, chat, changesets, webhooks, research, calendar
│   │       ├── plugins/            # CORS, rate-limit, RBAC, audit logging
│   │       └── server.ts
│   └── worker/                     # Worker asíncrono (Auditor Semántico IA + RAG pgvector)
│       └── src/
│           ├── jobs/               # audit-changeset, reindex-context, notify
│           └── main.ts
├── packages/
│   ├── contracts/                  # Esquemas Zod y tipos compartidos API <-> Desktop <-> Worker
│   ├── ai-gateway/                 # AIProviderAdapter + implementaciones OpenAI/Gemini/Anthropic/Groq/OpenRouter
│   ├── crypto/                     # Envelope Encryption (AES-256-GCM + KMS) y utilidades HMAC
│   └── db/                         # Esquema Drizzle ORM, migraciones SQL y helpers pgvector
├── docs/
│   ├── INCONSISTENCIAS_Y_RIESGOS.md
│   ├── ARQUITECTURA.md
│   └── ROADMAP.md
├── CONTEXT.md                      # Fuente Única de Verdad para todas las IAs
├── README.md
├── package.json
├── pnpm-workspace.yaml
└── turbo.json
```
