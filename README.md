# Quetzalcóatl

> **AI Control Plane colaborativo de escritorio** — Orquesta múltiples APIs de IA bajo un único contexto maestro versionado, con autenticación flexible, códigos de invitación, Tablero Kanban, Calendario extensible, auditoría automática e integración protegida con GitHub.

![Estado](https://img.shields.io/badge/Estado-Fase%201%3A%20N%C3%BAcleo%20en%20Progreso-2563EB)
![Plataforma](https://img.shields.io/badge/App-Tauri%20v2%20(Win%20%7C%20macOS%20%7C%20Linux)-0F172A)
![Stack](https://img.shields.io/badge/Stack-React%2019%20%7C%20TypeScript%20%7C%20Fastify%205-475569)
![Datos](https://img.shields.io/badge/DB-PostgreSQL%2016%20%2B%20pgvector%20%2B%20pg--boss-16A34A)

---

## ¿Qué es Quetzalcóatl?

**Quetzalcóatl** es una **aplicación de escritorio instalable** (no un sitio web ni un SaaS de navegador) diseñada para equipos que trabajan con varios modelos de IA en paralelo sin perder el control ni comprometer su rama `main`.

Todas las conversaciones, investigaciones, tareas y propuestas de código comparten el mismo contexto maestro ([`CONTEXT.md`](CONTEXT.md) + memoria RAG versionada mediante `context_version_id`). Ninguna IA ni integrante puede escribir directamente en `main`: todo cambio pasa por `ChangeSets`, auditoría automática (GitHub Actions + Auditor Semántico) y aprobación explícita del Administrador.

---

## Módulos de la Aplicación (7)

| Módulo | Función Principal |
| --- | --- |
| **Auditoría & Cambios** | Bandeja de `ChangeSets`, visor de diff, semáforo de auditoría, preflight de **rutas protegidas / fugas de secretos** y decisiones del Admin. |
| **Tablero / Tareas** | Kanban ligero estilo Trello (`Por hacer`, `En progreso`, `En auditoría`, `Hecho`), etiquetas, fechas límite sincronizadas con Calendario y enlaces a `ChangeSets` / `Investigaciones`. |
| **Chat Multi-IA** | Conversaciones conectadas a OpenAI, Gemini, Anthropic, Groq y OpenRouter con streaming SSE, `context_version_id` activo y soporte de llaves servidor o solo local. |
| **Investigaciones** | Hub de hallazgos, decisiones técnicas (ADRs) y experimentos vinculados bidireccionalmente a commits, PRs y `ChangeSets`. |
| **Calendario & Notas** | Base interna en PostgreSQL exportable a `.ics`, sincronizada con fechas del Kanban + **skill opcional de Google Calendar** (`calendar.events`). |
| **API Keys (BYOK)** | Gestión dual: **bóveda cifrada en servidor (`AES-256-GCM` + KMS)** o modo opcional **"solo local en OS Keychain"**, con aviso claro "Login ≠ API Keys". |
| **Configuración / GitHub** | Auth flexible (Google PKCE principal + extensible GitHub/Magic Link), **códigos de invitación (`QTZ-XXXX-XXXX`)**, **offboarding/revocación**, rutas protegidas y GitHub App. |

---

## Principios y Decisiones Cerradas

- **App nativa ligera (Tauri v2):** Núcleo Rust con **OS Keychain** (`keyring`), loopback OAuth (RFC 8252) y firma Ed25519 para updates internos.
- **Autenticación flexible + Invitaciones:** Google OAuth 2.0 + PKCE como método principal, extensible a GitHub y Magic Link; acceso al workspace por códigos `QTZ-XXXX-XXXX` y offboarding con revocación inmediata de sesiones.
- **Bóveda BYOK dual:** `server_vault` (`AES-256-GCM` Envelope Encryption) por defecto + `local_keychain` opcional (envío efímero TLS sin persistencia en BD ni uso en workers).
- **Auditoría segura sin RCE:** `lint`, `typecheck`, `tests`, `gitleaks` y supply chain corren en **GitHub Actions**; el Control Plane usa **`pg-boss` sobre PostgreSQL 16** (sin Redis en Fases 1–2).
- **Rutas protegidas y cero fugas:** Lista canónica en `packages/contracts/src/security.ts`, verificada tanto en backend como en CI.

---

## Documentación

| Documento | Descripción |
| --- | --- |
| [`docs/INCONSISTENCIAS_Y_RIESGOS.md`](docs/INCONSISTENCIAS_Y_RIESGOS.md) | Decisiones cerradas de Fase 0 y mitigaciones de seguridad (I-01 a I-14). |
| [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md) | Stack justificado, diagramas Mermaid, auth extensible, BYOK dual, gobernanza de merges y árbol del monorepo. |
| [`CONTEXT.md`](CONTEXT.md) | Contexto maestro (`v0.2.0-phase1`), reglas inviolables y lista oficial de rutas protegidas. |
| [`docs/ROADMAP.md`](docs/ROADMAP.md) | Plan por fases (Fase 0 completada, Fase 1 en progreso, Fases 2–4). |

---

## Arranque Rápido Local (Fase 1)

### Prerrequisitos
- **Node.js** `>= 22` y **pnpm** `>= 9`
- *(Opcional para DB real)* **Docker** (PostgreSQL 16 + `pgvector` + `pg-boss` vía `docker-compose.yml`)
- *(Opcional para binario nativo)* **Rust / Cargo** + dependencias de Tauri v2 para tu SO

### Opción A — Desarrollo rápido (sin Docker ni Rust)
```bash
pnpm install
pnpm dev:api            # Backend en http://localhost:3001 (InMemoryStore + dev auth local)
pnpm dev:desktop:web    # UI React/Tailwind en http://localhost:1420 (proxy /api)
```

### Opción B — Con PostgreSQL 16 (`pgvector` + `pg-boss`)
```bash
docker compose up -d postgres
cp apps/api/.env.example apps/api/.env
pnpm db:migrate
pnpm dev:api
```

### Opción C — App de escritorio nativa (requiere Rust / Cargo)
```bash
pnpm dev:desktop
```

### Verificación
```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```
