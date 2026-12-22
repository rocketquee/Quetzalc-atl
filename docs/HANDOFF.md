# HANDOFF — Quetzalcóatl (Cierre 2026-12-22)

Resumen rápido para retomar mañana sin perder el hilo.

## 1. Estado de fases y ramas (sincronizadas con `origin`)

| Fase | Rama | Último commit | Estado | Verificación |
| --- | --- | --- | --- | --- |
| **Fase 0** — Docs y arquitectura | `main` | `1a3431c` | Cerrada y fusionada | Documentación base lista |
| **Fase 1** — Fundación, Auth PKCE, BYOK dual, UI Antigravity, Métricas, Gobernanza, Prompt Studio + SQL real | `feat/phase-1-foundation` | `a9fc817` | Lista para PR → `main` | `lint` / `typecheck` (10/10) / `test` (30/30) / `build` (6/6) |
| **Fase 2** — GitHub App (`ai/<id>`), Webhooks HMAC idempotentes, Auditoría `pg-boss`, Anti-TOCTOU y UI Admin | `feat/phase-2-github-audit` | `f0e9638` | Lista para PR (encadenada desde Fase 1) | `lint` / `typecheck` (10/10) / `test` (33/33) / `build` (6/6) |
| **Fase 3** — Búsqueda semántica (`pgvector`), Investigaciones colaborativas RBAC y Skill opcional Google Calendar | `feat/phase-3-knowledge-calendar` | `405b48c` | Lista para PR (encadenada desde Fase 2) | `lint` / `typecheck` (10/10) / `test` (36/36) / `build` (6/6) |
| **Fase 3.5** — BYOK completo (`Probar conexión` `OK`/`401`/`429`), Selector unificado multi-marca (OpenRouter + directos) e Imágenes nativas | `feat/phase-3.5-byok-models-images` | *(este commit)* | Lista para PR (encadenada desde Fase 3) | `lint` / `typecheck` (10/10) / `test` (39/39) / `build` (6/6) |

## 2. Migraciones SQL listas (`packages/db/drizzle/`)
1. `0000_initial.sql` — Esquema base PostgreSQL 16 + extensión `vector` (`pgvector`) + tablas principales.
2. `0001_online_ready.sql` — Tabla `oauth_pkce_states` e índices de producción.
3. `0002_governance_and_prompts.sql` — Tablas `warnings`, `decisions` (ADRs) y `prompt_history`.
4. `0003_phase2_changesets_webhooks.sql` — Extensiones de `changesets`, tabla `webhook_deliveries` e índices de auditoría/aprobaciones.
5. `0004_phase3_knowledge_calendar.sql` — Extensiones de `research_entries`, índices de `context_chunks` por workspace y tabla `calendar_integrations`.

> **Seguridad:** `apps/api/.env` y llaves `.pem` siguen fuera de git (ignorados por `.gitignore`).

## 3. Pendientes exactos para mañana
1. **Fusionar PRs en orden a `main` y activar Branch Protection:**
   - PR 1: `feat/phase-1-foundation` → `main` (https://github.com/rocketquee/Quetzalc-atl/pull/new/feat/phase-1-foundation)
   - PR 2: `feat/phase-2-github-audit` → `main` (https://github.com/rocketquee/Quetzalc-atl/pull/new/feat/phase-2-github-audit)
   - PR 3: `feat/phase-3-knowledge-calendar` → `main` (https://github.com/rocketquee/Quetzalc-atl/pull/new/feat/phase-3-knowledge-calendar)
   - PR 4: `feat/phase-3.5-byok-models-images` → `main` (https://github.com/rocketquee/Quetzalc-atl/pull/new/feat/phase-3.5-byok-models-images)
   - Activar regla de protección en `main` exigiendo PR y checks de `.github/workflows/ci.yml`.
2. **Base de datos y API en línea:**
   - Provisionar PostgreSQL 16 con `pgvector` (ver `docs/DEPLOY_ONLINE.md`).
   - Ejecutar `pnpm --filter @quetzalcoatl/db migrate` para aplicar `0000`–`0004`.
   - Desplegar `apps/api` con `DATABASE_URL`, `QUETZALCOATL_KMS_MASTER_KEY`, `JWT_SECRET`, `CORS_ALLOWED_ORIGINS` y `ALLOW_DEV_AUTH=false`.
3. **Credenciales externas y seguridad:**
   - Rotar `GOOGLE_CLIENT_SECRET` en Google Cloud Console y actualizar el entorno de producción/local.
   - Registrar la GitHub App (privilegio mínimo: `Contents: RW`, `Pull requests: RW`, `Checks: R`, `Metadata: R`) y cargar `GITHUB_APP_ID`, `GITHUB_PRIVATE_KEY`, `GITHUB_DEFAULT_INSTALLATION_ID` y `GITHUB_WEBHOOK_SECRET`.
4. **Compilación nativa de escritorio (Windows):**
   - Instalar Rust (`rustup`, toolchain `msvc`) + Visual Studio Build Tools (C++) para compilar el instalador `.exe`/`.msi` de Tauri v2 (`apps/desktop/src-tauri`).
