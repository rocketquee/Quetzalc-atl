# Quetzalcóatl

> **AI Control Plane colaborativo de escritorio** — Orquesta múltiples APIs de IA bajo un único contexto maestro versionado, con auditoría automática, integración protegida con GitHub y aprobación obligatoria del Administrador (*human-in-the-loop*).

![Estado](https://img.shields.io/badge/Estado-Fase%200%3A%20Documentaci%C3%B3n-2563EB)
![Plataforma](https://img.shields.io/badge/App-Tauri%20v2%20(Win%20%7C%20macOS%20%7C%20Linux)-0F172A)
![Stack](https://img.shields.io/badge/Stack-React%2019%20%7C%20TypeScript%20%7C%20Fastify-475569)
![Datos](https://img.shields.io/badge/DB-PostgreSQL%2016%20%2B%20pgvector-16A34A)

---

## ¿Qué es Quetzalcóatl?

**Quetzalcóatl** es una **aplicación de escritorio instalable** (no un sitio web ni un SaaS de navegador) diseñada para equipos que trabajan con varios modelos de IA en paralelo sin perder el control ni comprometer su rama `main`.

Todas las conversaciones, investigaciones y propuestas de código comparten el mismo contexto maestro ([`CONTEXT.md`](CONTEXT.md) + memoria RAG versionada mediante `context_version_id`). Ninguna IA ni integrante puede escribir directamente en `main`: todo cambio nace como un `ChangeSet` en una rama temporal `ai/<id>`, atraviesa una auditoría automática (técnica + semántica) y requiere la aprobación explícita del Administrador.

---

## Módulos de la Aplicación

La navegación lateral organiza el Control Plane en seis módulos:

| Módulo | Función Principal |
| --- | --- |
| **Auditoría & Cambios** | Bandeja de `ChangeSets`, visor de diff, semáforo de auditoría (checks + IA auditora) y decisiones del Admin (**Aprobar y fusionar**, **Pedir ajustes**, **Rechazar**). |
| **Chat Multi-IA** | Conversaciones conectadas a OpenAI, Gemini, Anthropic, Groq y OpenRouter con selector de modelo, `context_version_id` activo y estimación de tokens/costo. |
| **Investigaciones** | Hub de hallazgos, decisiones técnicas (ADRs) y experimentos vinculados bidireccionalmente a commits, PRs y `ChangeSets`. |
| **Calendario & Notas** | Calendario colaborativo con anotaciones personales o compartidas (notas, hitos, bloqueos y recordatorios) enlazadas a cambios o investigaciones. |
| **API Keys (BYOK)** | Gestión segura de llaves personales (cifradas en bóveda) y llaves asignadas al workspace, con validación de estado, cuotas y presupuestos. |
| **Configuración / GitHub** | Autenticación Google, roles (`owner` / `admin` / `member`), vinculación de GitHub App, reglas de protección de `main`, lista blanca de proveedores y estado del índice de contexto. |

---

## Principios de Arquitectura y Seguridad

- **App nativa ligera (Tauri v2):** Instalador multiplataforma (~10–15 MB) con núcleo en Rust, **OS Keychain** para tokens de sesión y comunicación segura por TLS hacia el backend.
- **Autenticación 100% Google OAuth 2.0 + PKCE:** Inicio de sesión en el navegador del sistema (RFC 8252), intercambio de tokens en el servidor y sin `client_secret` expuesto en el binario.
- **Bóveda BYOK cifrada:** Envelope Encryption (**AES-256-GCM + KMS**) para proteger las llaves de OpenAI, Gemini, Anthropic, Groq y OpenRouter.
- **Protección real de `main`:** Integración por **GitHub App** con privilegio mínimo, ramas temporales `ai/<id>`, Pull Requests obligatorios, verificación `expected_head_sha` anti-TOCTOU y webhook HMAC-SHA256.
- **Auditoría segura sin RCE:** `lint`, `tests` y escaneo de secretos (`gitleaks`) corren en runners efímeros de **GitHub Actions**; el worker interno de Quetzalcóatl ejecuta únicamente reglas de política y el **Auditor Semántico IA**.

---

## Lineamientos Visuales (UI/UX)

Interfaz minimalista de alta legibilidad pensada para trabajo prolongado:

- **Fondo principal:** Blanco puro `#FFFFFF`
- **Superficies secundarias:** `#F8FAFC`
- **Bordes finos:** `#E2E8F0`
- **Acento primario:** Azul `#2563EB`
- **Texto principal / secundario:** `#0F172A` / `#475569`
- **Semáforos de auditoría:** Aprobado `#16A34A` · Advertencia `#D97706` · Bloqueado/Riesgo `#DC2626`

---

## Documentación del Proyecto

| Documento | Descripción |
| --- | --- |
| [`docs/INCONSISTENCIAS_Y_RIESGOS.md`](docs/INCONSISTENCIAS_Y_RIESGOS.md) | Análisis crítico de riesgos de seguridad, limitaciones técnicas, ambigüedades y decisiones pendientes antes de codificar. |
| [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md) | Justificación del stack, diagramas Mermaid de componentes y secuencia, diseño del AI Gateway, modelo de datos y árbol del monorepo. |
| [`CONTEXT.md`](CONTEXT.md) | Documento maestro de contexto (`context_version_id`) que rige a todas las IAs y colaboradores del repositorio. |
| [`docs/ROADMAP.md`](docs/ROADMAP.md) | Plan de implementación por fases (Fase 0 a Fase 4), entregables y criterios de aceptación. |

---

## Estado Actual y Arranque Rápido (Preparación Fase 1)

> [!NOTE]
> El repositorio se encuentra actualmente en **Fase 0 (Arquitectura y Documentación)**. Aún no existe código ejecutable; la estructura del monorepo y los scripts se crearán tras la aprobación del Administrador.

### Prerrequisitos previstos para Fase 1

- **Node.js** `>= 22 LTS`
- **pnpm** `>= 9`
- **Rust / Cargo** (toolchain estable) + dependencias nativas de Tauri v2 para tu sistema operativo
- **Docker** (o instancia local de **PostgreSQL 16 + `pgvector`** y opcionalmente **Redis**)
- Credenciales de desarrollo:
  - Cliente **Google OAuth 2.0** (tipo Web/Backend + URI loopback RFC 8252)
  - **GitHub App** instalada en un repositorio de pruebas (para Fase 2)
  - Al menos una API key de prueba (OpenAI, Gemini, Anthropic, Groq u OpenRouter)

### Flujo de comandos previsto (una vez iniciada la Fase 1)

```bash
# 1. Instalar dependencias del monorepo
pnpm install

# 2. Copiar y completar variables de entorno locales del backend
cp apps/api/.env.example apps/api/.env

# 3. Levantar base de datos local (PostgreSQL + pgvector) y ejecutar migraciones
pnpm --filter @quetzalcoatl/db migrate

# 4. Iniciar backend API + AI Gateway
pnpm dev:api

# 5. En otra terminal, iniciar la app de escritorio Tauri v2
pnpm dev:desktop
```

---

## Licencia

Por definir antes del primer release público (sugerido: privada/interna durante MVP).
