---
project: Quetzalcóatl
context_version_id: v0.1.0-draft
status: pending_admin_approval
phase: 0-documentation
last_updated: 2026-12-21
source_of_truth: main/CONTEXT.md
---

# CONTEXT.md — Contexto Maestro de Quetzalcóatl

> **Instrucción para todas las IAs y colaboradores:** Este archivo es la **Fuente Única de Verdad (SSOT)** del proyecto **Quetzalcóatl**. Antes de responder preguntas de arquitectura, investigar o proponer cualquier `ChangeSet`, debes respetar estrictamente las reglas y convenciones aquí definidas.

---

## 1. Identidad del Proyecto

- **Nombre oficial:** **Quetzalcóatl**
- **Qué es:** Una **aplicación de escritorio instalable** (AI Control Plane colaborativo), **NO** un sitio web ni un SaaS de navegador.
- **Objetivo:** Permitir que múltiples integrantes conecten varias APIs de IA (OpenAI, Google Gemini API, Anthropic Claude, Groq, OpenRouter) con su propia sesión de Google y API keys cifradas (BYOK), compartan un mismo contexto versionado, registren investigaciones y anotaciones en calendario, y sometan todo cambio de código a **auditoría automática + aprobación obligatoria del Administrador**.

---

## 2. Reglas Inviolables de Seguridad e Ingeniería

1. **Prohibido escribir directo en `main`.** Todo cambio debe nacer como un `ChangeSet` en una rama temporal `ai/<id>` (o rama de trabajo equivalente) y fusionarse mediante Pull Request tras aprobación del Admin.
2. **Prohibido incrustar secretos en código, logs o respuestas.** API keys, `client_secret` de Google, llaves privadas de GitHub App, KEKs y tokens nunca se commitean ni se devuelven en texto plano al cliente.
3. **Sin `client_secret` en el cliente de escritorio.** La app Tauri es un cliente público; Google OAuth usa PKCE + loopback RFC 8252 y el intercambio de tokens ocurre en el backend.
4. **Sin ejecución de código no confiable en el servidor.** `lint`, `tests` y escaneo de secretos (`gitleaks`) se delegan a runners efímeros de GitHub Actions.
5. **Verificación anti-TOCTOU obligatoria.** Cualquier merge aprobado en la app debe validar `expected_head_sha` contra el último commit auditado.
6. **El Auditor Semántico nunca anula checks deterministas.** Si falla `lint`, `tests`, `gitleaks` o se tocan archivos protegidos (`.github/workflows/**`, crypto/auth) sin alerta explícita, el semáforo **no puede** quedar en verde.
7. **La aprobación humana es obligatoria.** Ninguna IA tiene permiso para auto-aprobar o fusionar cambios.
8. **RBAC en el backend.** Toda validación de rol (`owner`, `admin`, `member`) se ejecuta en la API, nunca únicamente ocultando botones en la UI.

---

## 3. Stack Tecnológico (Propuesto — Pendiente de Ratificación en Fase 0)

- **App de escritorio:** Tauri v2 + React 19 + TypeScript + Vite + Tailwind CSS v4 (núcleo Rust para OS Keychain y loopback OAuth).
- **Backend & Gateway:** Node.js 22 LTS + TypeScript + Fastify + Zod.
- **Base de datos & RAG:** PostgreSQL 16 + `pgvector` + Drizzle ORM.
- **Cola de trabajos:** Redis + BullMQ *(alternativa MVP en evaluación: `pg-boss`)*.
- **Cifrado BYOK:** Envelope Encryption (`AES-256-GCM` + KMS/KEK).
- **CI / Auditoría determinista:** GitHub Actions + `gitleaks`.
- **Monorepo:** `pnpm workspaces` + `Turborepo`.

---

## 4. Convenciones de Código y Repositorio

- **Lenguaje de documentación y UI:** Español claro y técnico (identificadores de código, APIs, tablas y nombres de archivo de código en inglés).
- **TypeScript estricto:** `strict: true`, sin `any` injustificado; validar bordes de entrada/salida con **Zod** desde `packages/contracts`.
- **Commits:** **Conventional Commits** (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`, `security:`).
- **Ramas:**
  - Cambios propuestos por IA / Control Plane: `ai/<id>`
  - Desarrollo humano directo vía PR: `feat/<tema>`, `fix/<tema>`, `docs/<tema>`
- **Tamaño de `ChangeSet`:** Mantener cambios pequeños, atómicos y revisables. No mezclar refactorizaciones amplias con cambios funcionales.
- **Pruebas:** Todo cambio de lógica en `api`, `worker`, `ai-gateway` o `crypto` debe incluir tests unitarios o de integración mínimos antes de solicitar aprobación.

---

## 5. Estándar Visual (UI/UX)

Respetar estrictamente la paleta minimalista:
- Fondo principal: `#FFFFFF`
- Superficies suaves: `#F8FAFC`
- Bordes finos: `#E2E8F0`
- Acento azul: `#2563EB`
- Texto principal / secundario: `#0F172A` / `#475569`
- Semáforos de auditoría discretos: Verde `#16A34A` · Ámbar `#D97706` · Rojo `#DC2626`

Módulos oficiales en la barra lateral:
1. **Auditoría & Cambios**
2. **Chat Multi-IA**
3. **Investigaciones**
4. **Calendario & Notas**
5. **API Keys (BYOK)**
6. **Configuración / GitHub**

---

## 6. Reglas Específicas para Agentes IA

Cuando actúes sobre **Quetzalcóatl**:
1. Cita siempre el `context_version_id` que estás usando (`v0.1.0-draft` actualmente).
2. Antes de proponer código, revisa [`docs/INCONSISTENCIAS_Y_RIESGOS.md`](docs/INCONSISTENCIAS_Y_RIESGOS.md) y [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md).
3. En cada propuesta de cambio (`ChangeSet`), indica: **objetivo**, **archivos afectados**, **riesgos detectados**, **cómo probarlo** y si impacta seguridad, costos de tokens o `CONTEXT.md`.
4. **No** modifiques reglas de protección de ramas, workflows de CI, permisos de GitHub App ni lógica de cifrado sin marcarlo explícitamente como **riesgo alto**.
5. Si detectas ambigüedad o contradicción entre un requerimiento y este documento, **detente y pregunta al Administrador** antes de improvisar.

---

## 7. Estado Actual del Proyecto

- **Fase actual:** **Fase 0 — Documentación base y detección de inconsistencias**.
- **Completado:**
  - `docs/INCONSISTENCIAS_Y_RIESGOS.md`
  - `README.md`
  - `docs/ARQUITECTURA.md`
  - `CONTEXT.md`
  - `docs/ROADMAP.md`
- **Bloqueo actual:** Esperando aprobación explícita del Administrador sobre la arquitectura y las 5 decisiones abiertas antes de iniciar el código de la **Fase 1**.

---

## 8. Registro Inicial de Decisiones Arquitectónicas (ADRs)

| ADR | Decisión | Estado |
| --- | --- | --- |
| **ADR-001** | Usar **Tauri v2 + React 19 + TS** como app de escritorio multiplataforma en lugar de Electron/Flutter/RN. | Propuesto |
| **ADR-002** | Usar **Google OAuth 2.0 + PKCE (RFC 8252)** con intercambio en backend y `refresh_token` en OS Keychain. | Propuesto |
| **ADR-003** | Usar **Bóveda BYOK en servidor (AES-256-GCM + KMS)** para soportar auditorías en segundo plano y multi-dispositivo. | Propuesto |
| **ADR-004** | Delegar `lint`, `tests` y `gitleaks` a **GitHub Actions** para evitar RCE en el Control Plane. | Propuesto |
| **ADR-005** | Usar **`CONTEXT.md` en `main` de GitHub** como SSOT con `context_version_id` inmutable y **PostgreSQL 16 + `pgvector`**. | Propuesto |
