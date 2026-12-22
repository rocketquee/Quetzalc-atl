# Guía de Despliegue en Línea — Quetzalcóatl

Esta guía describe paso a paso cómo desplegar el backend de **Quetzalcóatl** (`apps/api` + PostgreSQL 16 con `pgvector` + `pg-boss`) en producción y conectar clientes de escritorio (`apps/desktop`).

---

## Arquitectura de producción

```text
apps/desktop (Tauri)
   │  HTTPS + CORS estricto + JWT / PKCE
   ▼
Proxy TLS (Cloudflare / Caddy / ALB / PaaS)
   │  X-Forwarded-* (TRUST_PROXY=true)
   ▼
apps/api (Fastify, HOST=0.0.0.0, PORT=3001)
   ├── PostgreSQL 16 + pgvector (datos + embeddings 1536)
   └── esquema pgboss (colas: audit-changeset, reindex-context, calendar-sync)
```

---

## 1. Provisionar PostgreSQL 16 + `pgvector`

Elige un proveedor administrado o contenedor dedicado con **PostgreSQL 16** y soporte para la extensión **`vector`** (`pgvector`) y **`pgcrypto`**:

- **Neon:** Crea un proyecto Postgres 16 (incluye `pgvector` listo para habilitar). Usa la cadena *direct* (sin pooler) para migraciones y la *pooled* o directa para `pg-boss` (recomendado: conexión directa o *session pooling* para que `pg-boss` opere correctamente).
- **Supabase:** Crea un proyecto Postgres 16, habilita la extensión `vector` desde *Database → Extensions* o SQL Editor, y copia la cadena de conexión *Session pooler* o *Direct connection*.
- **Railway:** Agrega el servicio/template **PostgreSQL with pgvector** (`pgvector/pgvector:pg16`).
- **AWS RDS / Aurora PostgreSQL:** Provisiona una instancia PostgreSQL 16.x (pgvector viene disponible en RDS PostgreSQL 16).

Una vez provisionada la base, conéctate con `psql` o el editor SQL y verifica las extensiones:

```sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

SELECT extname, extversion
FROM pg_extension
WHERE extname IN ('pgcrypto', 'vector');
```

Debes ver filas para `pgcrypto` y `vector` sin errores.

> **Seguridad:** Exige TLS (`?sslmode=require`) en la `DATABASE_URL` de producción.

---

## 2. Ejecutar migraciones y verificar `schema_migrations` y `pgboss`

El runner `packages/db/src/migrate.ts` es idempotente: crea la tabla `schema_migrations`, lee en orden alfabético todos los archivos `.sql` de `packages/db/drizzle/` (`0000_initial.sql`, `0001_online_ready.sql`, etc.) y ejecuta únicamente los pendientes dentro de una transacción (`BEGIN` / `COMMIT`, con `ROLLBACK` ante cualquier error).

### Ejecutar migraciones

```bash
export DATABASE_URL="postgresql://usuario:clave@host:5432/quetzalcoatl?sslmode=require"
pnpm db:migrate
```

En Windows PowerShell:

```powershell
$env:DATABASE_URL="postgresql://usuario:clave@host:5432/quetzalcoatl?sslmode=require"
pnpm db:migrate
```

### Verificar `schema_migrations` y tablas clave

```sql
SELECT filename, applied_at
FROM schema_migrations
ORDER BY filename;

SELECT to_regclass('public.oauth_pkce_states') AS oauth_pkce_states;
```

Debes ver registrados al menos:
- `0000_initial.sql`
- `0001_online_ready.sql`

Y una segunda ejecución de `pnpm db:migrate` debe responder: `Base de datos al dia. No hay migraciones pendientes.`

### Verificar esquema `pgboss`

Cuando `apps/api` arranca por primera vez con `DATABASE_URL`, `createJobQueue` inicializa automáticamente el esquema `pgboss`, crea las 3 colas (`audit-changeset`, `reindex-context`, `calendar-sync`) y registra los workers base. Verifica en PostgreSQL tras iniciar la API:

```sql
SELECT schema_name
FROM information_schema.schemata
WHERE schema_name = 'pgboss';

SELECT name, policy, created_on
FROM pgboss.queue
ORDER BY name;
```

---

## 3. Desplegar `apps/api`

El repositorio incluye un `apps/api/Dockerfile` multi-paquete (Node 22 Alpine, `pnpm --filter @quetzalcoatl/api... build`) que expone el puerto `3001` y ejecuta `node apps/api/dist/server.js`.

### Opción A: Docker Compose (`docker-compose.yml`)

Ideal para VPS/VM con PostgreSQL local en contenedor (`pgvector/pgvector:pg16`, monta `0000_initial.sql` y `0001_online_ready.sql` automáticamente al inicializar el volumen):

```bash
export JWT_SECRET="$(openssl rand -base64 36)"
export QUETZALCOATL_KMS_MASTER_KEY="$(openssl rand -hex 32)"
export CORS_ALLOWED_ORIGINS="https://app.tu-dominio.com,tauri://localhost,http://tauri.localhost"
export GOOGLE_CLIENT_ID="tu-client-id.apps.googleusercontent.com"
export GOOGLE_CLIENT_SECRET="tu-client-secret"
export GITHUB_CLIENT_ID="tu-github-client-id"
export GITHUB_CLIENT_SECRET="tu-github-client-secret"

docker compose --profile app up -d --build
```

Comprueba el estado:

```bash
docker compose ps
docker compose logs -f api
curl -fsS http://localhost:3001/health
```

> **Nota:** En `docker-compose.yml`, el contenedor `postgres` ejecuta `/docker-entrypoint-initdb.d/*.sql` **solo** cuando el volumen `pgdata` está vacío. Para volúmenes existentes, ejecuta `pnpm db:migrate`.

### Opción B: Plataformas PaaS (Railway / Fly.io / Render / Cloud Run)

Configura siempre el **build context en la raíz del monorepo** (`.`) y el Dockerfile en `apps/api/Dockerfile`:

- **Railway:** Nuevo servicio desde el repositorio → Dockerfile Path: `apps/api/Dockerfile` → configura variables de entorno → agrega *Pre-deploy / Start* o ejecuta `pnpm db:migrate` en cada release → asigna dominio público HTTPS.
- **Fly.io:** `fly launch --dockerfile apps/api/Dockerfile --no-deploy`, define secretos con `fly secrets set ...`, ajusta `internal_port = 3001` en `fly.toml`, y despliega con `fly deploy`.
- **Render:** New → Web Service → Docker → Docker Context `.` y Dockerfile Path `apps/api/Dockerfile` → configura variables y health check `/health`.
- **Google Cloud Run:** Compila y sube la imagen (`gcloud builds submit` o Artifact Registry), despliega en puerto `3001` con variables/Secret Manager y `min-instances=1` si deseas que los workers de `pg-boss` permanezcan siempre activos.

---

## 4. Variables de entorno obligatorias

| Variable | Obligatoria | Ejemplo / Valor en producción | Descripción |
| --- | :---: | --- | --- |
| `NODE_ENV` | Sí | `production` | Activa validaciones estrictas y deshabilita auth de desarrollo. |
| `HOST` | Sí | `0.0.0.0` | Interfaz de escucha para aceptar tráfico del contenedor/proxy. |
| `PORT` | Opcional | `3001` | Puerto HTTP de Fastify (por defecto `3001`). |
| `DATABASE_URL` | Sí | `postgresql://user:pass@host:5432/db?sslmode=require` | Cadena PostgreSQL 16 + `pgvector`. |
| `QUETZALCOATL_KMS_MASTER_KEY` | Sí | 64 caracteres hex (`openssl rand -hex 32`) | Clave maestra (32 bytes) para cifrado envelope de llaves BYOK en el servidor. **No la rotes sin migrar envelopes.** |
| `JWT_SECRET` | Sí | ≥ 32 chars aleatorios (`openssl rand -base64 36`) | Secreto de firma para access tokens JWT (mínimo 16 chars exigido). |
| `CORS_ALLOWED_ORIGINS` | Sí | `https://app.tu-dominio.com,tauri://localhost,http://tauri.localhost` | Lista separada por comas de orígenes permitidos. |
| `TRUST_PROXY` | Sí | `true` | Respeta `X-Forwarded-Proto` / `X-Forwarded-For` detrás de proxy TLS o PaaS. |
| `ALLOW_DEV_AUTH` | Sí | `false` | Debe permanecer `false` en producción (impide login sin OAuth real). |
| `GOOGLE_CLIENT_ID` | Sí (OAuth Google) | `xxxx.apps.googleusercontent.com` | Client ID de Google Cloud OAuth 2.0. |
| `GOOGLE_CLIENT_SECRET` | Sí (OAuth Google) | `GOCSPX-...` | Client Secret de Google Cloud OAuth 2.0. |
| `GITHUB_CLIENT_ID` | Opcional/Sí (OAuth GitHub) | `Ov23li...` | Client ID de la OAuth App / GitHub App. |
| `GITHUB_CLIENT_SECRET` | Opcional/Sí (OAuth GitHub) | `...` | Client Secret de la app de GitHub. |
| `GITHUB_WEBHOOK_SECRET` | Recomendado | Secreto aleatorio | Verifica firmas HMAC de webhooks de GitHub (si están habilitados). |

Generación rápida de secretos seguros:

```bash
openssl rand -hex 32     # QUETZALCOATL_KMS_MASTER_KEY
openssl rand -base64 36  # JWT_SECRET
```

> Guarda `QUETZALCOATL_KMS_MASTER_KEY` y `JWT_SECRET` en tu gestor de secretos (Vault / AWS Secrets Manager / Doppler / secretos del PaaS). Si se pierde `QUETZALCOATL_KMS_MASTER_KEY`, las llaves BYOK cifradas en `provider_keys.envelope_json` no podrán descifrarse.

---

## 5. TLS, CORS estricto y Google Cloud OAuth 2.0

### TLS / HTTPS

- Termina TLS 1.2+/1.3 en el balanceador, PaaS o proxy inverso (Caddy / Nginx / Cloudflare).
- Redirige todo tráfico `http://` a `https://`.
- Mantén `TRUST_PROXY=true` en `apps/api` para que los encabezados de protocolo e IP del cliente sean confiables.

### CORS estricto

Configura `CORS_ALLOWED_ORIGINS` únicamente con los orígenes legítimos de tu equipo:

- App de escritorio Tauri (macOS / Linux): `tauri://localhost`
- App de escritorio Tauri (Windows WebView2): `http://tauri.localhost`
- Cliente web / panel (si aplica): `https://app.tu-dominio.com`
- Solo en desarrollo local: `http://localhost:1420` (omítelo en producción si no se requiere).

No uses `*` en producción con credenciales habilitadas.

### Consola de Google Cloud OAuth 2.0 (Selector de cuentas real)

> Quetzalcóatl envía siempre `prompt=select_account` + PKCE `S256` al navegador predeterminado del sistema (nunca WebView embebido). Cualquier cuenta de Google puede iniciar sesión; este login es 100% independiente de las API keys BYOK.

1. Ve a **Google Cloud Console → APIs & Services → OAuth consent screen**:
   - **User Type:** selecciona **`External`** para permitir cuentas fuera de tu proyecto u organización (Gmail personales y Google Workspace de terceros).
   - Mientras la app esté en modo **Testing**, agrega las cuentas que probarán hoy en **Test users** (hasta 100 cuentas externas). Cuando esté lista para el equipo general, pulsa **Publish app**.
   - **Scopes mínimos:** `openid`, `email`, `profile`.
2. Ve a **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - **Para la app de escritorio nativa Tauri v2 (recomendado):**
     - Application type: **`Desktop app`**.
     - No necesitas fijar un puerto fijo en `Authorized redirect URIs`: según **RFC 8252**, Google autoriza automáticamente cualquier loopback `http://127.0.0.1:<puerto>/callback` reservado por Rust en `apps/desktop/src-tauri/src/lib.rs`.
   - **Opcional — solo si también pruebas con vista previa web (`pnpm dev:desktop:web`):**
     - Application type: **`Web application`**.
     - `Authorized JavaScript origins`: `http://localhost:1420`
     - `Authorized redirect URIs`: `http://localhost:1420/auth/callback`
3. Copia **`Client ID`** y **`Client Secret`** en `apps/api/.env` (o en las variables del PaaS):
   ```dotenv
   GOOGLE_CLIENT_ID="tu-client-id.apps.googleusercontent.com"
   GOOGLE_CLIENT_SECRET="GOCSPX-tu-client-secret"
   # En producción siempre false; en local puedes dejar false para probar solo OAuth real:
   ALLOW_DEV_AUTH=false
   ```
4. Si usas GitHub OAuth, configura `GITHUB_CLIENT_ID` y `GITHUB_CLIENT_SECRET` con callback loopback o web (`/auth/callback`).

---

## 6. Onboarding del equipo y conexión de `apps/desktop`

### Primer login (`owner` bootstrap)

1. Con la base migrada y `apps/api` en línea (`ALLOW_DEV_AUTH=false`), abre `apps/desktop` e inicia sesión con el proveedor OAuth configurado usando la cuenta administradora principal.
2. El primer usuario en registrarse sobre un workspace vacío se aprovisiona como **`owner`** (*bootstrap*) en `workspace_members`.
3. Verifica inmediatamente en la sección de miembros que la cuenta administradora aparece con rol `owner` y estado `active`.

### Códigos de invitación (`QTZ-XXXX-XXXX`)

Para sumar nuevos integrantes sin abrir el registro público:

1. Desde la sesión `owner` (o `admin`), genera un código de invitación desde la app o vía API.
2. Los códigos siguen el formato **`QTZ-XXXX-XXXX`** y se almacenan **únicamente como hash** (`invitation_codes.code_hash`) junto a un `code_hint`, rol (`member` / `admin`), `max_uses` y fecha de expiración (`expires_at`).
3. Comparte el código por un canal seguro; el nuevo miembro inicia sesión con OAuth y canjea el código para quedar vinculado al workspace.
4. Prefiere códigos de un solo uso (`max_uses = 1`) y expiración corta (24–72 h).

### Revocación y offboarding

Cuando un miembro deja el equipo o un código se filtra:

1. **Revocar código pendiente:** marca `revoked_at` en el código de invitación para impedir canjes adicionales.
2. **Revocar acceso del miembro:** cambia `workspace_members.status` a un estado revocado y establece `revoked_at = now()`.
3. **Invalidar sesiones activas:** revoca los refresh tokens del usuario en `sessions` (`SET revoked_at = now() WHERE user_id = ... AND revoked_at IS NULL`).
4. **Rotar llaves compartidas:** si el usuario tuvo acceso a llaves de proveedor o secretos externos de alcance compartido (`scope = 'workspace'`), rótalos en el proveedor y actualiza el registro en `provider_keys`.

### Conectar `apps/desktop` al backend en línea

Existen dos formas de apuntar la app de escritorio hacia tu API en producción (por ejemplo `https://api.tu-dominio.com`):

1. **En tiempo de build / entorno (`VITE_API_URL`):**
   ```bash
   VITE_API_URL="https://api.tu-dominio.com" pnpm --filter @quetzalcoatl/desktop tauri build
   ```
   En desarrollo web/desktop apuntando a staging:
   ```bash
   VITE_API_URL="https://api-staging.tu-dominio.com" pnpm dev:desktop
   ```
2. **Desde la interfaz (selector "Servidor API" en la pantalla de login):**
   - Abre `apps/desktop`.
   - En la pantalla de inicio de sesión, abre el selector **"Servidor API"**.
   - Ingresa la URL HTTPS de tu despliegue (ej. `https://api.tu-dominio.com`, sin barra final).
   - Guarda y comprueba conectividad antes de pulsar iniciar sesión con Google/GitHub.

---

## Checklist final de salida a producción

- [ ] PostgreSQL 16 con `pgcrypto` y `vector` verificados (`SELECT extname FROM pg_extension`).
- [ ] `pnpm db:migrate` ejecutado sin errores y `schema_migrations` contiene `0000_initial.sql` y `0001_online_ready.sql`.
- [ ] Esquema `pgboss` y colas (`audit-changeset`, `reindex-context`, `calendar-sync`) creadas tras iniciar `apps/api`.
- [ ] `NODE_ENV=production`, `HOST=0.0.0.0`, `TRUST_PROXY=true`, `ALLOW_DEV_AUTH=false`.
- [ ] `QUETZALCOATL_KMS_MASTER_KEY` (64 hex) y `JWT_SECRET` (≥ 32 chars) almacenados de forma segura.
- [ ] `CORS_ALLOWED_ORIGINS` restringido a `tauri://localhost`, `http://tauri.localhost` y dominios HTTPS propios.
- [ ] OAuth 2.0 configurado en Google Cloud (y GitHub si aplica) con URIs exactas.
- [ ] TLS activo y `GET /health` respondiendo `200 OK`.
- [ ] Primer login `owner` completado y código `QTZ-XXXX-XXXX` probado con un segundo miembro.
- [ ] Copias de seguridad automáticas de PostgreSQL habilitadas.
