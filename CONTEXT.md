---
project: Quetzalcóatl
context_version_id: v0.2.0-phase1
status: approved
phase: 1-foundation
last_updated: 2026-12-21
source_of_truth: main/CONTEXT.md
---

# CONTEXT.md — Contexto Maestro de Quetzalcóatl

> **Instrucción para todas las IAs y colaboradores:** Este archivo es la **Fuente Única de Verdad (SSOT)** del proyecto **Quetzalcóatl**. Antes de responder preguntas de arquitectura, investigar o proponer cualquier `ChangeSet`, debes respetar estrictamente las reglas y convenciones aquí definidas.

---

## 1. Identidad del Proyecto

- **Nombre oficial:** **Quetzalcóatl**
- **Qué es:** Una **aplicación de escritorio instalable** (AI Control Plane colaborativo), **NO** un sitio web ni un SaaS de navegador.
- **Objetivo:** Permitir que múltiples integrantes conecten varias APIs de IA (OpenAI, Google Gemini API, Anthropic Claude, Groq, OpenRouter), inicien sesión con autenticación flexible (Google OAuth PKCE principal + extensibilidad para GitHub/Magic Link), se unan mediante **códigos de invitación (`QTZ-XXXX-XXXX`)**, gestionen llaves BYOK cifradas o solo locales en OS Keychain, compartan contexto versionado, organicen tareas en un **Tablero Kanban** y un **Calendario** (exportable a `.ics` + skill opcional Google Calendar), y sometan todo cambio de código a **auditoría automática + aprobación obligatoria del Administrador**.

---

## 2. Reglas Inviolables de Seguridad e Ingeniería

1. **Prohibido escribir directo en `main`.** Todo cambio debe nacer como un `ChangeSet` en una rama temporal `ai/<id>` (o rama de trabajo equivalente) y fusionarse mediante Pull Request tras aprobación del Admin.
2. **Cero fugas de APIs y secretos.** API keys, `client_secret`, llaves privadas de GitHub App, KEKs, JWT secrets y tokens nunca se commitean, ni se devuelven en texto plano al cliente, ni se escriben en logs.
3. **Separación Login vs. BYOK.** La autenticación de usuario (Google, GitHub o Magic Link) identifica personas; las API keys BYOK son credenciales separadas de facturación por uso.
4. **Sin `client_secret` en el cliente de escritorio.** La app Tauri es un cliente público; OAuth usa PKCE (S256) + loopback RFC 8252 y el intercambio de tokens ocurre en el backend.
5. **Sin ejecución de código no confiable en el servidor.** `lint`, `typecheck`, `tests` y `gitleaks` se delegan a runners efímeros de GitHub Actions.
6. **Verificación anti-TOCTOU y manejo de conflictos.** Si `main` avanza con conflictos o nuevo `CONTEXT.md`, se exige rebase y re-auditoría antes de validar `expected_head_sha` al fusionar.
7. **El Auditor Semántico nunca anula checks deterministas.** Si falla `lint`, `tests`, `gitleaks`, escaneo de secretos o se tocan rutas protegidas sin alerta explícita, el semáforo **no puede** quedar en verde.
8. **La aprobación humana es obligatoria.** Ninguna IA tiene permiso para auto-aprobar o fusionar cambios.
9. **RBAC y offboarding en el backend.** Toda validación de rol (`owner`, `admin`, `member`) y revocación de sesiones se ejecuta en la API, nunca solo ocultando botones en la UI.

---

## 3. Rutas Protegidas (Alerta Roja Obligatoria)

Cualquier `ChangeSet` o PR que cree, modifique o elimine archivos que coincidan con estos patrones dispara **alerta roja**, exige revisión de supply chain y requiere aprobación explícita de `owner`/`admin`:

- `.env`, `.env.*` *(excepto `.env.example`)*
- `packages/crypto/**`
- `apps/api/src/modules/auth/**` y `apps/api/src/routes/auth.ts`
- `packages/db/drizzle/**` y `packages/db/src/schema.ts`
- `.github/workflows/**`
- `package.json`, `pnpm-lock.yaml`
- `apps/desktop/src-tauri/Cargo.toml` y `apps/desktop/src-tauri/Cargo.lock`

La lista canónica ejecutable vive en `packages/contracts/src/security.ts` (`PROTECTED_PATH_PATTERNS`) y se aplica tanto en `POST /api/workspaces/:id/security/preflight` como en `.github/workflows/ci.yml`.

---

## 4. Stack Tecnológico Aprobado

- **App de escritorio:** Tauri v2 + React 19 + TypeScript + Vite + Tailwind CSS v4 (núcleo Rust para OS Keychain y loopback OAuth; updates internos firmados con Ed25519).
- **Backend & Gateway:** Node.js 22+ + TypeScript + Fastify 5 + Zod.
- **Base de datos & RAG:** PostgreSQL 16 + `pgvector` + Drizzle ORM *(con `InMemoryStore` solo como fallback automático de desarrollo local sin Docker)*.
- **Cola de trabajos:** **`pg-boss` sobre PostgreSQL** en Fases 1–2 *(Redis + BullMQ diferido a Fase 4 si se requiere escalado horizontal)*.
- **Cifrado BYOK:** **Envelope Encryption (`AES-256-GCM` + KMS/KEK)** como estándar + modo opcional **"solo local en OS Keychain"** (envío efímero por TLS, sin persistencia en BD ni uso en workers).
- **CI / Auditoría determinista:** GitHub Actions + `gitleaks` + verificación de rutas protegidas + `pnpm audit`.
- **Despliegue simple:** Docker Compose (PostgreSQL 16 `pgvector` + `pg-boss` + contenedor API).
- **Monorepo:** `pnpm workspaces` + `Turborepo`.

---

## 5. Convenciones de Código y Repositorio

- **Lenguaje de documentación y UI:** Español claro y técnico (identificadores de código, APIs, tablas y archivos de código en inglés).
- **TypeScript estricto:** `strict: true`, `noUncheckedIndexedAccess: true`; validar entradas/salidas con **Zod** desde `packages/contracts`.
- **Commits:** **Conventional Commits** (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`, `security:`).
- **Ramas:** `ai/<id>` para propuestas del Control Plane; `feat/`, `fix/`, `docs/` para desarrollo humano vía PR.
- **Pruebas:** Todo módulo de `crypto`, `ai-gateway` y `api` debe incluir tests verificables con `vitest`.

---

## 6. Estándar Visual (UI/UX) y Skills Obligatorias

Todo trabajo de interfaz en `apps/desktop` debe respetar las skills instaladas en `.agents/skills/`: **`brand`**, **`design-system`** (tokens de 3 capas: primitive → semantic → component en `apps/desktop/src/styles.css`) y **`ui-styling`**. La fuente de verdad de marca vive en [`docs/brand-guidelines.md`](docs/brand-guidelines.md).

Paleta minimalista oficial:
- Fondo principal: `#FFFFFF` (`--surface-canvas`)
- Superficies suaves: `#F8FAFC` (`--surface-subtle`)
- Bordes finos: `#E2E8F0` (`--border-default`)
- Acento azul: `#2563EB` (`--accent-primary`)
- Texto principal / secundario: `#0F172A` / `#475569`
- Semáforos de auditoría discretos: Verde `#16A34A` · Ámbar `#D97706` · Rojo `#DC2626`

### Patrón visual de ejecución en vivo (**Auditoría & Cambios** y **Chat Multi-IA**)
1. **`ActivityHeader`:** encabezado compacto `Worked for <tiempo> › <hechos>/<total> steps` con chevron desplegable.
2. **`TaskProgressCard`:** checklist de borde fino (`#E2E8F0`) y superficie suave (`#F8FAFC`/`#FFFFFF`), icono circular verde para pasos completados y estado activo/pausa para el paso en curso.
3. **`ChangeSetReviewCard`:** resumen desplegable `<N> files changed +<ins> -<del> v` con botón **`Review`** a la derecha; al expandir lista cada archivo con icono por tipo, ruta corta, badge `Protegido` (si aplica) y conteo `+ / -`, más footer discreto (`<N> task running`).

Los **7 módulos oficiales** de la barra lateral:
1. **Auditoría & Cambios**
2. **Tablero / Tareas** *(Kanban ligero: Por hacer, En progreso, En auditoría, Hecho)*
3. **Chat Multi-IA**
4. **Investigaciones**
5. **Calendario & Notas** *(base PostgreSQL + exportación `.ics` + skill opcional Google Calendar)*
6. **API Keys (BYOK)**
7. **Configuración / GitHub** *(Auth flexible, códigos de invitación `QTZ-XXXX-XXXX`, offboarding y GitHub App)*

---

## 7. Reglas Específicas para Agentes IA

Cuando actúes sobre **Quetzalcóatl**:
1. Cita siempre el `context_version_id` que estás usando (`v0.2.0-phase1`).
2. Revisa [`docs/INCONSISTENCIAS_Y_RIESGOS.md`](docs/INCONSISTENCIAS_Y_RIESGOS.md) y [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md) antes de cambios estructurales.
3. En cada propuesta (`ChangeSet`), declara: **objetivo**, **archivos afectados**, **riesgos/rutas protegidas**, **nuevas dependencias** y **cómo probarlo**.
4. **No** modifiques rutas protegidas ni workflows sin emitir alerta explícita.
5. Si detectas ambigüedad o contradicción con este documento, **detente y pregunta al Administrador**.

---

## 8. Estado Actual del Proyecto

- **Fase actual:** **Fase 1 — Scaffolding e implementación del núcleo** (en progreso).
- **Fase 0:** **Aprobada y cerrada** con las 5 decisiones definitivas y los 6 nuevos requerimientos integrados.

---

## 9. Registro de Decisiones Arquitectónicas (ADRs)

| ADR | Decisión | Estado |
| --- | --- | --- |
| **ADR-001** | **Tauri v2 + React 19 + TS** como app de escritorio multiplataforma con firma Ed25519 para updates internos. | **Aprobado** |
| **ADR-002** | **Google OAuth 2.0 + PKCE (RFC 8252)** principal con capa extensible (`auth_identities`) y `refresh_token` en OS Keychain. | **Aprobado** |
| **ADR-003** | **Bóveda BYOK dual**: servidor cifrado (`AES-256-GCM` + Envelope Encryption / KMS) + modo opcional solo local en OS Keychain. | **Aprobado** |
| **ADR-004** | Delegar `lint`, `typecheck`, `tests` y `gitleaks` a **GitHub Actions** para evitar RCE en el Control Plane. | **Aprobado** |
| **ADR-005** | **`CONTEXT.md` en `main`** como SSOT (`context_version_id` inmutable) + **PostgreSQL 16 + `pgvector`**. | **Aprobado** |
| **ADR-006** | Usar **`pg-boss` sobre PostgreSQL** en Fases 1–2 (Redis/BullMQ diferido a Fase 4). | **Aprobado** |
| **ADR-007** | **Invitaciones por código (`QTZ-XXXX-XXXX`)**, roles `owner`/`admin`/`member` y **offboarding con revocación inmediata de sesiones**. | **Aprobado** |
| **ADR-008** | **Tablero Kanban integrado** + **Calendario PostgreSQL (`.ics`)** con skill opcional de **Google Calendar** (`calendar.events`). | **Aprobado** |
