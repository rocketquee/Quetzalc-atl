# Roadmap de Implementación — Quetzalcóatl

> **Estado actual:** Fase 0 completada (pendiente de aprobación del Administrador)  
> **Última actualización:** 2026-12-21

Este plan divide la construcción de **Quetzalcóatl** en fases incrementales con entregables concretos, dependencias claras y criterios verificables (*Definition of Done*).

---

## Resumen Visual de Fases

| Fase | Nombre | Enfoque Principal | Estado |
| --- | --- | --- | --- |
| **Fase 0** | Documentación & Riesgos | Arquitectura, detección de inconsistencias, `CONTEXT.md` y aprobación del Admin. | **En revisión** |
| **Fase 1** | Núcleo, Auth, BYOK & Multi-IA | Monorepo, app Tauri v2, Google OAuth, roles, bóveda cifrada y gateway multi-proveedor. | Pendiente |
| **Fase 2** | Gobernanza, Auditoría & GitHub | `ChangeSets`, visor diff, pipeline de auditoría, aprobación Admin y GitHub App. | Pendiente |
| **Fase 3** | Investigaciones & Calendario | Hub de hallazgos/ADRs vinculados a PRs y calendario colaborativo con anotaciones. | Pendiente |
| **Fase 4** | Producción Avanzada (Opcional) | Firma/notarización OS, auto-updater, companion móvil (Tauri Mobile) y analítica avanzada. | Futuro |

---

## Fase 0 — Documentación Base y Aprobación *(Actual)*

**Objetivo:** Validar la viabilidad técnica, exponer riesgos de seguridad y alinear decisiones antes de programar.

### Entregables
- [x] `docs/INCONSISTENCIAS_Y_RIESGOS.md`
- [x] `README.md`
- [x] `docs/ARQUITECTURA.md`
- [x] `CONTEXT.md`
- [x] `docs/ROADMAP.md`

### Criterio de salida (Gate a Fase 1)
- Aprobación explícita del Administrador sobre el stack y las 5 decisiones abiertas en [`docs/INCONSISTENCIAS_Y_RIESGOS.md`](INCONSISTENCIAS_Y_RIESGOS.md).

---

## Fase 1 — Base de la App, Auth Google, BYOK y Router Multi-IA

**Objetivo:** Tener la aplicación de escritorio **Quetzalcóatl** ejecutable, con inicio de sesión 100% Google, gestión segura de API keys y chat multi-proveedor leyendo el mismo `CONTEXT.md` versionado.

### Entregables
1. **Scaffolding del Monorepo (`pnpm workspaces` + `Turborepo`):**
   - `apps/desktop` (Tauri v2 + React 19 + TypeScript + Vite + Tailwind CSS v4).
   - `apps/api` (Fastify + TypeScript + Zod).
   - `packages/contracts`, `packages/db`, `packages/crypto`, `packages/ai-gateway`.
   - Configuración base de CI en `.github/workflows/ci.yml` (`lint`, `typecheck`, `test`, `gitleaks`).
2. **UI Base Minimalista y Navegación Lateral:**
   - Tokens exactos (`#FFFFFF`, `#F8FAFC`, `#E2E8F0`, `#2563EB`, `#0F172A`, `#475569` y semáforos).
   - Navegación fija con los 6 módulos (con vistas funcionales para Auth, **Chat Multi-IA**, **API Keys (BYOK)** y estado base de los demás módulos).
   - Barra superior con indicador de `context_version_id` y rol del usuario.
3. **Autenticación 100% Google OAuth 2.0 + PKCE y Roles:**
   - Login en navegador del sistema + loopback `http://127.0.0.1:<puerto>/callback` (RFC 8252).
   - Intercambio de código en backend y persistencia de `refresh_token` en **OS Keychain**.
   - Modelo de usuarios, workspaces y middleware RBAC en servidor (`owner` / `admin` / `member`).
4. **Bóveda BYOK Cifrada:**
   - Cifrado **AES-256-GCM + Envelope Encryption (KMS/KEK)** en `packages/crypto`.
   - CRUD de llaves personales y del workspace (nunca devueltas en texto plano; solo `last4` y estado).
   - Botón de validación real de llave contra el proveedor y topes de presupuesto por workspace/miembro.
5. **Gateway Multi-IA y Contexto Compartido:**
   - Adaptadores `AIProviderAdapter` para **OpenAI**, **Google Gemini API**, **Anthropic (Claude)**, **Groq** y **OpenRouter**.
   - Streaming SSE hacia **Chat Multi-IA**, selección de modelo, contador de tokens y costo estimado.
   - Inyección automática de `CONTEXT.md` asociado al `context_version_id` activo (dejando lista la tabla `context_chunks` con `pgvector` para Fase 2).

### Criterios de aceptación (DoD)
- Dos usuarios distintos inician sesión con su cuenta de Google en la app instalada y obtienen roles diferenciados (`admin` vs. `member`).
- Un `member` no puede ver, editar ni eliminar llaves del workspace (verificado por tests de API).
- Las llaves BYOK nunca aparecen en texto plano en BD, respuestas HTTP ni logs.
- Es posible chatear en streaming con al menos 2 proveedores reales configurados (y los 5 adaptadores cubiertos con tests de contrato) usando exactamente el mismo `context_version_id`.
- `pnpm lint`, `pnpm typecheck` y `pnpm test` pasan en verde.

---

## Fase 2 — `ChangeSets`, Visor de Diff, Auditoría Automática, Aprobación Admin y GitHub

**Objetivo:** Cerrar el ciclo completo *human-in-the-loop* para que ningún cambio propuesto por personas o IAs toque `main` sin auditoría ni aprobación explícita del Admin.

### Entregables
1. **Conector GitHub App:**
   - Registro/configuración de la GitHub App con privilegio mínimo.
   - Creación automática de ramas `ai/<id>` y Pull Requests.
   - Endpoint de webhooks con validación HMAC-SHA256 (`X-Hub-Signature-256`) e idempotencia.
   - Guía/verificación de **Branch Protection / Rulesets** en `main`.
2. **Módulo `ChangeSets` y Visor de Diff:**
   - Generación de `ChangeSet` desde **Chat Multi-IA** o propuesta manual, guardando `base_context_version_id`.
   - Visor de diff limpio (*split* / *unified*) dentro de **Auditoría & Cambios**, destacando archivos protegidos.
   - Alerta `stale_context` si `main` avanzó con un nuevo `CONTEXT.md`.
3. **Pipeline de Auditoría Automática:**
   - Integración con **GitHub Actions Check Runs** (`lint`, `tests`, `typecheck`, `gitleaks`).
   - Worker (`apps/worker`) con **Auditor Semántico IA** que evalúa el diff sanitizado + `CONTEXT.md` y emite reporte JSON validado con Zod (riesgos, hallazgos por archivo/línea y semáforo `verde` / `ámbar` / `rojo`).
   - Protección contra *prompt injection* y regla estricta de no anulación de checks deterministas.
4. **Flujo de Decisión del Admin + Anti-TOCTOU:**
   - Acciones exclusivas de `owner`/`admin`: **Aprobar y fusionar**, **Pedir ajustes** y **Rechazar**.
   - Validación de `expected_head_sha` al fusionar en GitHub.
   - Bitácora inmutable `approval_events`.
5. **RAG Versionado Automático (`pgvector`):**
   - Al detectar push/merge a `main` que altere `CONTEXT.md` o documentación clave, el worker crea un nuevo `context_version_id` inmutable y re-indexa chunks/embeddings en `pgvector`.
   - Integración de búsqueda RAG filtrada por `context_version_id` en el **Chat Multi-IA** y el **Auditor Semántico**.

### Criterios de aceptación (DoD)
- Un cambio con secreto ficticio o error de lint falla en GitHub Actions y **bloquea** el semáforo en rojo aunque el Auditor IA no lo detecte.
- Si un commit nuevo altera la rama `ai/<id>` después de la auditoría, el intento de **Aprobar y fusionar** es rechazado por mismatch de `expected_head_sha`.
- Un `member` recibe `403 Forbidden` al intentar aprobar o fusionar un `ChangeSet`.
- Al fusionar un cambio a `CONTEXT.md` en `main`, el sistema genera automáticamente un nuevo `context_version_id` y lo refleja en la barra superior de la app.

---

## Fase 3 — Hub de Investigaciones y Calendario Colaborativo

**Objetivo:** Centralizar el conocimiento del equipo (hallazgos, ADRs, bloqueos y recordatorios) conectándolo directamente con el historial de cambios de GitHub.

### Entregables
1. **Módulo `Investigaciones`:**
   - Editor Markdown para hallazgos, comparativas de modelos, *spikes* y decisiones técnicas (ADRs).
   - Etiquetado, filtros, búsqueda híbrida (texto + semántica vía `pgvector`) y `context_version_id` de referencia.
   - Vínculos bidireccionales con `ChangeSets`, PRs y commits (y botón para enviar una investigación como contexto adicional al **Chat Multi-IA**).
2. **Módulo `Calendario & Notas`:**
   - Vistas mensual, semanal y agenda.
   - Creación de anotaciones tipadas: **Nota**, **Hito**, **Bloqueo**, **Recordatorio**.
   - Visibilidad configurable (**Personal** o **Compartida con el equipo**).
   - Vínculos directos a `ChangeSets` e `Investigaciones`.
   - Notificaciones nativas de escritorio (Tauri) para recordatorios, auditorías completadas y solicitudes de aprobación pendientes.

### Criterios de aceptación (DoD)
- Cualquier integrante puede crear una investigación, vincularla a un `ChangeSet` fusionado y encontrarla luego mediante búsqueda semántica.
- Las anotaciones personales del calendario solo son visibles para su autor; las compartidas aparecen en tiempo real para el resto del workspace.
- Los bloqueos o recordatorios vinculados abren directamente el `ChangeSet` o la investigación correspondiente con un clic.

---

## Fase 4 — Producción Avanzada y Expansión *(Opcional / Post-MVP)*

- **Distribución firmada:** Certificados de firma de código para Windows (SmartScreen), Developer ID + notarización para macOS (Gatekeeper) y canal de **auto-update firmado (Tauri Updater)** en `.github/workflows/release-desktop.yml`.
- **Companion móvil (Tauri Mobile iOS/Android):** Revisión rápida de auditorías, alertas push y aprobaciones del Admin fuera del escritorio.
- **Extensibilidad de agentes y herramientas:** Soporte de conectores **MCP (Model Context Protocol)** y nuevos proveedores de IA vía `AIProviderAdapter`.
- **Analítica y Gobierno Avanzado:** Reportes de costo por proyecto/funcionalidad, métricas de tasa de aprobación/rechazo de IAs y políticas avanzadas de retención de datos.
