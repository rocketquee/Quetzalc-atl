# Roadmap de Implementación — Quetzalcóatl

> **Estado actual:** **`v0.2.3` publicada (Diciembre 2026)** — Fases 0, 1, 2, 3 y Suite Desktop Enterprise completadas  
> **Última actualización:** Diciembre 2026 (`v0.2.3`)

---

## Resumen Visual de Fases

| Fase | Nombre | Enfoque Principal | Estado |
| --- | --- | --- | --- |
| **Fase 0** | Documentación & Riesgos | Arquitectura, riesgos, `CONTEXT.md` y aprobación del Admin. | **Completada** |
| **Fase 1** | Núcleo, Auth, BYOK, Kanban & Multi-IA | Monorepo, Tauri v2, Auth PKCE extensible, invitaciones/offboarding, bóveda dual, router multi-IA y Tablero Kanban base. | **Completada** |
| **Fase 2** | Gobernanza, Auditoría & GitHub | `ChangeSets`, visor diff, rebase/conflictos, límite de diff, pipeline auditor (`pg-boss` + Actions) y GitHub App. | **Completada** |
| **Fase 3** | Investigaciones & Calendario | Hub de hallazgos/ADRs, búsqueda semántica `pgvector`, Calendario PostgreSQL + `.ics` + skill opcional **Google Calendar** (`calendar.events`). | **Completada** |
| **Fase 3.5 / v0.2.3** | Enterprise Desktop & Suite Completa | BYOK unificado + NVIDIA NIM + proveedores personalizados, Chats Maestro/Privados, Suite Office/PDF, Extensiones OAuth, Settings de 14 secciones, Inspector `highlight.js`, Bahnschrift Light y Auto-Updater Ed25519 con nombres ASCII. | **Completada (`v0.2.3`)** |
| **Fase 4** | Producción Avanzada (Opcional) | Firma comercial OS, Tauri Mobile, Redis/BullMQ opcional y analítica predictiva. | Futuro |

---

## Fase 0 — Documentación Base y Aprobación *(Completada)*

- [x] `docs/INCONSISTENCIAS_Y_RIESGOS.md` (5 decisiones cerradas + I-13 e I-14)
- [x] `README.md`
- [x] `docs/ARQUITECTURA.md`
- [x] `CONTEXT.md` (`v0.2.0-phase1`)
- [x] `docs/ROADMAP.md`

---

## Fase 1 — Núcleo, Auth Extensible, Invitaciones, BYOK Dual, Multi-IA y Kanban *(En progreso)*

### Entregables
1. **Scaffolding del Monorepo (`pnpm workspaces` + `Turborepo`):**
   - `apps/desktop` (Tauri v2 + Rust Keychain/OAuth + React 19 + TypeScript + Vite + Tailwind CSS v4).
   - `apps/api` (Fastify 5 + TypeScript + Zod + `Dockerfile`).
   - `packages/contracts`, `packages/crypto`, `packages/db` (PostgreSQL 16 + `pgvector` + `pg-boss` + migración SQL + `docker-compose.yml`), `packages/ai-gateway`.
   - `.github/workflows/ci.yml` (`lint`, `typecheck`, `test`, `gitleaks`, verificación de rutas protegidas y `pnpm audit`).
2. **UI Minimalista Blanca con los 7 Módulos:**
   - Tokens exactos `#FFFFFF`, `#F8FAFC`, `#E2E8F0`, `#2563EB`, `#0F172A`, `#475569` y semáforos.
   - Navegación lateral: **Auditoría & Cambios**, **Tablero / Tareas**, **Chat Multi-IA**, **Investigaciones**, **Calendario & Notas**, **API Keys (BYOK)** y **Configuración / GitHub**.
3. **Auth PKCE Extensible, Invitaciones por Código y Offboarding:**
   - Google OAuth 2.0 + PKCE (RFC 8252) como método principal, capa extensible para GitHub OAuth y Magic Link.
   - Códigos de invitación `QTZ-XXXX-XXXX` con rol preasignado, expiración, límite de usos y revocación.
   - Offboarding con revocación inmediata de sesiones y protección del último `owner`.
   - RBAC estricto en backend (`owner` / `admin` / `member`).
4. **Bóveda BYOK Dual:**
   - Estándar `server_vault` (`AES-256-GCM` + Envelope Encryption / KMS) + modo opcional `local_keychain` (solo local, sin persistencia en BD ni uso en workers).
   - Validación de llaves y aviso claro en UI ("Login ≠ API Keys").
5. **Gateway Multi-IA y Contexto Compartido:**
   - Adaptadores para **OpenAI**, **Google Gemini API**, **Anthropic (Claude)**, **Groq** y **OpenRouter** con streaming SSE e inyección de `CONTEXT.md` (`context_version_id`).
6. **Tablero Kanban Base + Preflight de Seguridad:**
   - CRUD de tareas en columnas `Por hacer`, `En progreso`, `En auditoría`, `Hecho`, etiquetas y fechas límite (reflejadas en la agenda de **Calendario & Notas**).
   - Endpoint `/security/preflight` para evaluar rutas protegidas y fugas de secretos antes de Fase 2.

### Criterios de aceptación (DoD)
- Tests verdes en `packages/crypto`, `packages/ai-gateway` y `apps/api` (invitaciones, revocación, RBAC, bóveda dual, Kanban, preflight de rutas protegidas y secretos).
- `pnpm lint`, `pnpm typecheck`, `pnpm test` y `pnpm build` exitosos.

---

## Fase 2 — `ChangeSets`, Visor Diff, Auditoría Automática, Aprobación Admin y GitHub

- Conector **GitHub App** (privilegio mínimo, ramas `ai/<id>`, PRs, webhooks HMAC-SHA256 e idempotencia).
- Visor diff (*split* / *unified*) destacando rutas protegidas y dependencias nuevas (*supply chain*).
- **Manejo de conflictos y límites:** rebase + re-auditoría obligatoria si `main` avanza; límite configurable de diff (**150 KB / 2 500 líneas**) para Auditor Semántico.
- Worker **`pg-boss`** para Auditor Semántico IA (JSON Zod, defensa prompt injection, nunca anula checks deterministas).
- Acciones exclusivas `owner`/`admin`: **Aprobar y fusionar** (anti-TOCTOU `expected_head_sha`), **Pedir ajustes**, **Rechazar** y bitácora inmutable.
- Re-indexación automática de `CONTEXT.md` y RAG en `pgvector` tras cada merge a `main`.

---

## Fase 3 — Hub de Investigaciones y Calendario con Google Calendar Skill

- Módulo **Investigaciones:** editor Markdown de hallazgos/ADRs, búsqueda híbrida (`pgvector`) y enlaces bidireccionales con `ChangeSets`, PRs y tareas Kanban.
- Módulo **Calendario & Notas:** base en PostgreSQL, exportación `.ics`, sincronización bidireccional con fechas límite del **Tablero Kanban**, y **skill/conector opcional de Google Calendar** (OAuth incremental con scope mínimo `calendar.events`).
- Notificaciones nativas de escritorio (Tauri) para recordatorios, auditorías y aprobaciones pendientes.

---

## Fase 4 — Producción Avanzada y Expansión *(Opcional / Futuro)*

- Firma comercial Windows (SmartScreen) y notarización macOS (Gatekeeper) con canal de **auto-update Ed25519**.
- Companion móvil (**Tauri Mobile iOS/Android**) para revisiones rápidas del Admin.
- Migración opcional de `pg-boss` a **Redis + BullMQ** si el volumen supera un nodo PostgreSQL.
- Conectores **MCP** adicionales y analítica avanzada de costos/rendimiento.
