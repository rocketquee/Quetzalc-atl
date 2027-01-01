# Quetzalcóatl — Inconsistencias, Riesgos y Decisiones Técnicas

> **Estado:** Fase 0 **Aprobada y Cerrada** — decisiones integradas en Fase 1  
> **Última actualización:** Diciembre 2026 (`v0.2.3`)  
> **Propósito:** Registrar las inconsistencias, huecos de seguridad, limitaciones técnicas, riesgos de supply chain y decisiones definitivas aprobadas por el Administrador para **Quetzalcóatl**.

---

## Tabla Resumen de Hallazgos y Estado

| ID | Área | Severidad | Resumen | Estado |
| --- | --- | --- | --- | --- |
| **I-01** | Autenticación | **Alta** | Auth en app de escritorio es cliente público (sin `client_secret`); extensible a Google/GitHub/Magic Link. | **Aprobado** |
| **I-02** | Seguridad / BYOK | **Crítica** | Bóveda cifrada en servidor (`AES-256-GCM` + KMS) estándar + modo opcional **"solo local en OS Keychain"**. | **Cerrado (Decisión #1)** |
| **I-03** | APIs / Cuentas | **Media** | Login de usuario (Google u otra cuenta) está separado de las API keys BYOK y suscripciones web. | Mitigación en UI |
| **I-04** | GitHub / Gobernanza | **Crítica** | Privilegio mínimo de GitHub App, protección de `main` y verificación `expected_head_sha` anti-TOCTOU. | **Aprobado** |
| **I-05** | Ejecución / Auditoría | **Crítica** | `lint`, `typecheck`, `tests` y `gitleaks` delegados a **GitHub Actions** (sin RCE en Control Plane). | **Cerrado (Decisión #2)** |
| **I-06** | Costos / Rendimiento | **Alta** | Presupuestos, prompt caching, exclusión de lockfiles y selección escalonada de modelo auditor. | Mitigación definida |
| **I-07** | Contexto / Consistencia | **Media** | `CONTEXT.md` en `main` como SSOT con `context_version_id` inmutable y alerta `stale_context`. | **Aprobado** |
| **I-08** | Seguridad IA | **Alta** | Defensa contra *Prompt Injection* en diffs al Auditor Semántico (JSON Zod + compuertas deterministas). | **Aprobado** |
| **I-09** | Alcance / Roles | **Media** | Esquema multi-workspace/multi-repo en BD, UI MVP simplificada a 1 workspace/repo, roles `owner`/`admin`/`member`, invitaciones por código y offboarding. | **Cerrado (Decisión #3)** |
| **I-10** | Distribución Desktop | **Media** | **Tauri v2 escritorio** (Win/macOS/Linux) con firma Ed25519 para updates internos; Tauri Mobile en Fase 4. | **Cerrado (Decisión #5)** |
| **I-11** | Privacidad / Proveedores | **Media** | Lista blanca de proveedores/modelos y trazabilidad de qué llave recibe cada solicitud. | Mitigación definida |
| **I-12** | Infraestructura MVP | **Media** | **`pg-boss` sobre PostgreSQL** en Fases 1–2 (Redis/BullMQ diferido a Fase 4). | **Cerrado (Decisión #4)** |
| **I-13** | Merges / Diffs grandes | **Media** | Conflictos cuando `main` avanza (rebase + re-auditoría) y límites de tamaño de diff para auditoría semántica. | Mitigación definida |
| **I-14** | Supply Chain / Rutas | **Crítica** | Modificación silenciosa de archivos sensibles, dependencias maliciosas o fugas de API keys en `ChangeSets`. | Mitigación en CI + API |

---

## Fichas Detalladas

### I-01 — Autenticación flexible en app de escritorio (cliente público)
- **Severidad:** Alta · **Estado:** Aprobado
- **Riesgo:** Un binario de escritorio (Tauri v2) no puede guardar secretos OAuth (`client_secret`) ni exponer callbacks web públicos.
- **Solución adoptada:**
  - **Google OAuth 2.0 + PKCE (S256)** como proveedor principal vía navegador del sistema y loopback `http://127.0.0.1:<puerto>/callback` (**RFC 8252**), con respaldo `quetzalcoatl://auth/callback`.
  - Capa de Auth extensible mediante tabla `auth_identities` para aceptar **cualquier cuenta**: Gmail personal, Google Workspace, **GitHub OAuth** o **Magic Link por correo electrónico** gestionado en backend.
  - Intercambio de `code` + `code_verifier` exclusivamente en el backend; `refresh_token` almacenado en **OS Keychain** (Windows Credential Manager, macOS Keychain, Linux Secret Service).

---

### I-02 — Bóveda BYOK dual (Servidor cifrado + modo opcional solo local)
- **Severidad:** Crítica · **Estado:** Cerrado (Decisión #1)
- **Decisión definitiva:**
  1. **Modo estándar (`server_vault`):** todas las API keys (personales y de workspace) se cifran con **Envelope Encryption (`AES-256-GCM` + DEK aleatoria por llave + KEK gestionada en KMS/env segura)**. Nunca se devuelven en texto plano (solo `last4`, prefijo seguro y estado). Permite auditorías automáticas y sincronización multi-dispositivo.
  2. **Modo opcional (`local_keychain`):** el usuario puede marcar una llave personal como **"solo local en OS Keychain"**. No se guarda `ciphertext` en base de datos, se envía de forma efímera por TLS en la cabecera `x-local-provider-key` en cada solicitud de chat y **no** está disponible para workers/auditorías en segundo plano.

---

### I-03 — Separación entre Login de usuario y API Keys (BYOK)
- **Severidad:** Media · **Estado:** Mitigación integrada en UI
- Iniciar sesión con Google (u otro proveedor) **solo autentica identidad**; **no** incluye cuota de Gemini API ni reutiliza suscripciones web (ChatGPT Plus, Claude Pro, etc.).
- El onboarding y el módulo **API Keys (BYOK)** muestran explícitamente esta distinción y ofrecen validación activa de cada llave.

---

### I-04 — Permisos de GitHub App, protección de `main` y anti-TOCTOU
- **Severidad:** Crítica · **Estado:** Aprobado
- GitHub App con privilegio mínimo (`Contents`, `Pull requests`, `Checks`, `Metadata`, `Commit statuses`) sin bypass de reglas de protección.
- Branch Protection / Rulesets activos en `main`.
- Verificación obligatoria de firma **HMAC-SHA256** (`X-Hub-Signature-256`) en webhooks.
- En cada merge aprobado por el Admin se envía `expected_head_sha` exacto para bloquear condiciones de carrera TOCTOU.

---

### I-05 — Ejecución aislada de `lint`, `typecheck`, `tests` y `gitleaks`
- **Severidad:** Crítica · **Estado:** Cerrado (Decisión #2)
- Para eliminar riesgos de **Ejecución Remota de Código (RCE)** en el servidor de Control Plane, `lint`, `typecheck`, `tests` y `gitleaks` corren exclusivamente en **GitHub Actions** (runners efímeros aislados).
- El worker de Quetzalcóatl solo ejecuta reglas deterministas (rutas protegidas, escaneo básico de secretos, tamaño de diff) y llamadas HTTP al **Auditor Semántico IA**.

---

### I-06 — Costos de tokens, latencia y límites de contexto
- **Severidad:** Alta · **Estado:** Mitigación definida
- Prompt Caching anclado a `context_version_id` cuando el proveedor lo soporte (ej. Anthropic `cache_control`).
- Exclusión de lockfiles/binarios/artefactos del diff enviado al Auditor Semántico.
- Presupuestos por workspace/miembro y selección escalonada de modelo auditor.

---

### I-07 — Fuente Única de Verdad (SSOT) en `CONTEXT.md`
- **Severidad:** Media · **Estado:** Aprobado
- `CONTEXT.md` en la rama `main` de GitHub es la SSOT inmutable (`context_version_id` ligado al commit SHA). Todo chat y `ChangeSet` registra la versión usada y marca `stale_context` si `main` avanzó.

---

### I-08 — *Prompt Injection* contra el Modelo Auditor Semántico
- **Severidad:** Alta · **Estado:** Aprobado
- Diffs encapsulados como datos no confiables, salida JSON validada con **Zod** y regla dura: el Auditor IA **nunca anula** un fallo determinista (`lint`, `tests`, `gitleaks` o rutas protegidas).

---

### I-09 — Multi-workspace, roles, invitaciones por código y offboarding
- **Severidad:** Media · **Estado:** Cerrado (Decisión #3)
- Esquema **multi-workspace y multi-repo** en PostgreSQL desde el día 1, con UI simplificada a **1 workspace/repo activo** en el MVP.
- Roles estrictos en backend: `owner`, `admin`, `member`.
- **Sistema de invitación por código (`QTZ-XXXX-XXXX`):** generado por `owner`/`admin` con rol preasignado (`member` o `admin`), fecha de expiración, límite de usos y revocación inmediata.
- **Flujo de offboarding/revocación:** al revocar un miembro, se invalidan de inmediato todas sus sesiones activas en la tabla `sessions`, pierde acceso a llaves de `workspace` y no se permite revocar al último `owner`.

---

### I-10 — Firma de código y distribución de escritorio
- **Severidad:** Media · **Estado:** Cerrado (Decisión #5)
- Plataforma inicial: **Tauri v2 escritorio** (Windows/macOS/Linux) con firma **Ed25519** para manifiestos de auto-update interno.
- Certificados comerciales de Windows SmartScreen / macOS Gatekeeper y **Tauri Mobile** quedan planificados para **Fase 4**.

---

### I-11 — Privacidad, retención y lista blanca de proveedores
- **Severidad:** Media · **Estado:** Mitigación definida
- El Admin controla la lista blanca de proveedores/modelos permitidos por workspace (`openai`, `gemini`, `anthropic`, `groq`, `openrouter`) y el `usage_ledger` registra proveedor/modelo/propietario de llave sin almacenar secretos.

---

### I-12 — Infraestructura de cola de trabajos para el MVP
- **Severidad:** Media · **Estado:** Cerrado (Decisión #4)
- Se adopta **`pg-boss` sobre PostgreSQL 16** durante las Fases 1 y 2 para operar con una sola base de datos (sin Redis).
- Redis + BullMQ permanece como alternativa de escalado horizontal en Fase 4 si el volumen de auditorías lo requiere.

---

### I-13 — Conflictos de merge (`main` avanzado) y límites de tamaño de diff
- **Severidad:** Media · **Estado:** Mitigación definida
- **Riesgo:** Si `main` recibe otro merge mientras un `ChangeSet` está abierto, pueden existir conflictos o una auditoría desactualizada. Además, diffs gigantes saturan el contexto del modelo auditor o elevan costos.
- **Mitigación:**
  - Si `main` avanza y genera conflicto o desfase, exigir **rebase / actualización de rama `ai/<id>` + nueva ejecución de auditoría** antes de permitir el merge con `expected_head_sha`.
  - Establecer límite configurable para el Auditor Semántico (por defecto **150 KB / 2 500 líneas útiles** excluyendo lockfiles y binarios); si se excede, marcar **ámbar** (`diff_limit_exceeded`) y requerir división del `ChangeSet` o revisión manual reforzada.

---

### I-14 — Supply chain, rutas protegidas y cero fugas de APIs
- **Severidad:** Crítica · **Estado:** Mitigación en CI + API
- **Riesgo:** Un cambio automatizado o un PR podría introducir dependencias maliciosas, alterar criptografía/autenticación/CI o filtrar API keys en código o logs.
- **Mitigación:**
  - Lista canónica de **rutas protegidas** compartida entre `packages/contracts`, `apps/api` y `.github/workflows/ci.yml`: `.env*`, `packages/crypto/**`, `apps/api/src/modules/auth/**` (y `apps/api/src/routes/auth.ts`), `packages/db/drizzle/**`, `packages/db/src/schema.ts`, `.github/workflows/**`, `package.json`, `pnpm-lock.yaml`, `apps/desktop/src-tauri/Cargo.toml` y `Cargo.lock`.
  - Cualquier toque a estas rutas activa **alerta roja** y exige aprobación explícita de `owner`/`admin`.
  - Escaneo determinista de secretos en preflight API y con **`gitleaks`** en GitHub Actions + revisión de dependencias (`pnpm audit --audit-level=high`).

---

## Decisiones Cerradas y Aprobadas (Gate Fase 0 → Fase 1)

1. **Bóveda BYOK (I-02):** **Bóveda cifrada en servidor (`AES-256-GCM` + Envelope Encryption / KMS)** como estándar + modo opcional **"solo local en OS Keychain"**.
2. **Ejecución de Auditoría (I-05):** **`lint`, `typecheck`, `tests` y `gitleaks` en GitHub Actions**; worker propio solo para reglas deterministas y Auditor Semántico IA.
3. **Alcance y Roles (I-09):** Esquema **multi-workspace y multi-repo en BD** desde el día 1, UI MVP a 1 workspace/repo activo, roles `owner`/`admin`/`member`, invitaciones `QTZ-XXXX-XXXX` y offboarding.
4. **Cola de trabajos (I-12):** **`pg-boss` sobre PostgreSQL** en Fases 1–2 (Redis/BullMQ diferido a Fase 4).
5. **Plataforma inicial (I-10):** **Tauri v2 escritorio** (Windows/macOS/Linux) con firma Ed25519 para updates internos; Tauri Mobile en Fase 4.
