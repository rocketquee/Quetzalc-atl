# Guía de Despliegue en Línea — Quetzalcóatl

> **Versión:** `v0.2.3` · **Última actualización:** Diciembre 2026  
> **Arquitectura visual interactiva:** [`docs/arquitectura-interactiva.html`](arquitectura-interactiva.html) ([vista previa](https://htmlpreview.github.io/?https://github.com/rocketquee/Quetzalc-atl/blob/main/docs/arquitectura-interactiva.html))

Esta guía documenta la arquitectura actual de producción (**Render** + **Aiven PostgreSQL**) y cómo compilar y conectar los instaladores nativos de escritorio (**Tauri v2** para Windows `.exe` / `.msi`).

> **Regla de seguridad:** Nunca guardes secretos reales en el repositorio ni en `apps/desktop`. Usa únicamente placeholders (`<TU_...>`) en documentación y carga los valores reales desde el panel de variables de entorno de tu proveedor.

---

## Arquitectura de producción actual

```text
apps/desktop (Tauri v2 — Windows .exe / .msi)
   │  HTTPS + CORS estricto (http://tauri.localhost) + JWT / PKCE
   ▼
Render Web Service (https://quetzalc-atl.onrender.com)
   │  TRUST_PROXY=true · Health check: /health
   │  Webhook GitHub: https://quetzalc-atl.onrender.com/api/webhooks/github
   ▼
apps/api (Fastify 5, HOST=0.0.0.0, PORT=3001)
   ├── Aiven PostgreSQL + pgvector (datos + embeddings 1536)
   └── esquema pgboss (colas: audit-changeset, reindex-context, calendar-sync)
```

---

## 1. Base de datos: Aiven PostgreSQL + `pgvector`

1. En **Aiven Console**, crea un servicio **PostgreSQL** (verificado con `defaultdb`) y espera a que esté en estado **Running**.
2. Confirma que las extensiones **`pgcrypto`** y **`vector`** (`pgvector`) estén disponibles/habilitadas:

```sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;

SELECT extname, extversion
FROM pg_extension
WHERE extname IN ('pgcrypto', 'vector')
ORDER BY extname;
```

3. **TLS estricto en producción (recomendado):**
   - Descarga el certificado **`ca.pem`** desde la vista general del servicio en Aiven.
   - Configúralo en Render (como Secret File o variable) y exporta `NODE_EXTRA_CA_CERTS` apuntando a esa ruta para validar la cadena TLS con `sslmode=verify-full`.
   - Evita dejar `NODE_TLS_REJECT_UNAUTHORIZED=0` en producción de forma permanente.

---

## 2. Ejecutar migraciones (`0000`–`0008`)

El runner `packages/db/src/migrate.ts` es idempotente: registra cada migración aplicada en `schema_migrations` dentro de su propia transacción (`BEGIN` / `COMMIT` con `ROLLBACK` ante fallos).

### En PowerShell (sin guardar `.env` en Git)

```powershell
$env:DATABASE_URL="<TU_DATABASE_URL>"
pnpm db:migrate
```

### En Bash / macOS / Linux

```bash
export DATABASE_URL="<TU_DATABASE_URL>"
pnpm db:migrate
```

Migraciones actuales en `packages/db/drizzle/`:
1. `0000_initial.sql`
2. `0001_online_ready.sql`
3. `0002_governance_and_prompts.sql`
4. `0003_phase2_changesets_webhooks.sql`
5. `0004_phase3_knowledge_calendar.sql`
6. `0005_v2_executions_timeseries.sql` (tabla `execution_runs` + índice `usage_ledger_ws_created_idx`)
7. `0006_chat_threads_and_messages.sql` (tablas `chat_threads` y `chat_messages` para Chat Maestro y Chats Privados)
8. `0007_user_integrations.sql` (tabla `user_integrations` con envelopes cifrados `AES-256-GCM`)

### Verificación SQL

```sql
SELECT filename, applied_at
FROM schema_migrations
ORDER BY filename;

SELECT tablename
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;
```

Al iniciar `apps/api` por primera vez, `createJobQueue` crea automáticamente el esquema `pgboss` y las colas `audit-changeset`, `reindex-context` y `calendar-sync`.

---

## 3. Desplegar `apps/api` en Render

1. En **Render**, crea o administra el **Web Service** conectado al repositorio.
2. Usa **Docker** con:
   - **Docker Context:** `.` (raíz del monorepo)
   - **Dockerfile Path:** `apps/api/Dockerfile`
   - **Health Check Path:** `/health`
3. Verifica la instancia en vivo:

```bash
curl -fsS https://quetzalc-atl.onrender.com/health
```

Respuesta esperada: `HTTP 200` con `"status": "ok"`, `"storeMode": "postgres"` y `"queueEngine": "pg-boss"`.

### Alternativa local con Docker Compose

```bash
export JWT_SECRET="<TU_JWT_SECRET>"
export QUETZALCOATL_KMS_MASTER_KEY="<TU_KMS_MASTER_KEY_64_HEX>"
export CORS_ALLOWED_ORIGINS="http://tauri.localhost,https://tauri.localhost,tauri://localhost"

docker compose --profile app up -d --build
```

---

## 4. Variables de entorno en producción (Render)

| Variable | Obligatoria | Valor / Placeholder | Descripción |
| --- | :---: | --- | --- |
| `NODE_ENV` | Sí | `production` | Activa validaciones estrictas y desactiva auth dev. |
| `HOST` | Sí | `0.0.0.0` | Interfaz de escucha del contenedor. |
| `PORT` | Opcional | `3001` | Puerto HTTP de Fastify (Render puede inyectarlo). |
| `DATABASE_URL` | Sí | `<TU_DATABASE_URL>` | Cadena de conexión de Aiven PostgreSQL + TLS. |
| `JWT_SECRET` | Sí | `<TU_JWT_SECRET>` | Secreto de firma para access tokens (≥ 32 chars aleatorios). |
| `QUETZALCOATL_KMS_MASTER_KEY` | Sí | `<TU_KMS_MASTER_KEY_64_HEX>` | Llave maestra de 32 bytes hex para cifrado `AES-256-GCM` de BYOK. |
| `CORS_ALLOWED_ORIGINS` | Sí | `http://tauri.localhost,https://tauri.localhost,tauri://localhost` | Orígenes permitidos para Tauri v2 (Windows, macOS y Linux). |
| `TRUST_PROXY` | Sí | `true` | Confía en `X-Forwarded-*` del proxy TLS de Render. |
| `ALLOW_DEV_AUTH` | Sí | `false` | Debe permanecer siempre en `false` en producción. |
| `GOOGLE_CLIENT_ID` | OAuth Google | `<TU_GOOGLE_CLIENT_ID>` | Client ID de Google Cloud OAuth 2.0. |
| `GOOGLE_CLIENT_SECRET` | OAuth Google | `<TU_GOOGLE_CLIENT_SECRET>` | Client Secret de Google Cloud OAuth 2.0. |
| `GITHUB_CLIENT_ID` | OAuth GitHub | `<TU_GITHUB_CLIENT_ID>` | Client ID de la OAuth App / GitHub App. |
| `GITHUB_CLIENT_SECRET` | OAuth GitHub | `<TU_GITHUB_CLIENT_SECRET>` | Client Secret de GitHub. |
| `GITHUB_WEBHOOK_SECRET` | Recomendada | `<TU_GITHUB_WEBHOOK_SECRET>` | Valida firmas `HMAC-SHA256` en `/api/webhooks/github`. |

Generación local de secretos seguros:

```bash
openssl rand -hex 32     # Para QUETZALCOATL_KMS_MASTER_KEY
openssl rand -base64 36  # Para JWT_SECRET
```

> **Importante:** No rotes `QUETZALCOATL_KMS_MASTER_KEY` sin re-cifrar previamente los registros existentes en `provider_keys`.

---

## 5. CORS para Tauri v2 y Webhook de GitHub App

### CORS estricto

En Render, `CORS_ALLOWED_ORIGINS` debe incluir los orígenes nativos de Tauri v2:

```text
http://tauri.localhost,https://tauri.localhost,tauri://localhost
```

- `http://tauri.localhost` y `https://tauri.localhost`: Tauri v2 en **Windows** (WebView2).
- `tauri://localhost`: Tauri v2 en **macOS / Linux**.
- Agrega tu dominio HTTPS web adicional separado por comas únicamente si despliegas un cliente web.

### GitHub App & Webhook

1. En **GitHub Settings → Developer settings → GitHub Apps**, apunta:
   - **Webhook URL:** `https://quetzalc-atl.onrender.com/api/webhooks/github`
   - **Webhook secret:** `<TU_GITHUB_WEBHOOK_SECRET>` (el mismo valor configurado en Render)
2. Permisos mínimos recomendados: `Contents: Read & Write`, `Pull requests: Read & Write`, `Checks: Read`, `Metadata: Read`.
3. Eventos: `pull_request`, `check_run`, `push`.

---

## 6. Google Cloud OAuth 2.0 (selector de cuentas real)

Quetzalcóatl utiliza **OAuth 2.0 + PKCE (`S256`)** con `prompt=select_account` en el navegador del sistema (nunca WebView embebido).

1. **OAuth consent screen:**
   - **User Type:** `External` (para permitir cualquier cuenta de Google fuera del proyecto).
   - Scopes mínimos: `openid`, `email`, `profile`.
   - En modo *Testing*, agrega los correos en **Test users** o publica la app cuando esté lista.
2. **Credentials → Create Credentials → OAuth client ID:**
   - Para la app nativa **Tauri v2**, selecciona **`Desktop app`** (según **RFC 8252**, permite loopback dinámico `http://127.0.0.1:<puerto>/callback`).
   - Copia `Client ID` y `Client Secret` como `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` en Render.

### Extensiones incrementales de Google Workspace (Bloque 3)

El login básico sigue solicitando **únicamente** `openid`, `email`, `profile`. Cuando un usuario conecta la extensión **Google Workspace** desde **Extensiones**, Quetzalcóatl inicia un flujo OAuth incremental independiente (`access_type=offline`, `prompt=consent select_account`) con los permisos elegidos.

1. **Habilita las APIs en Google Cloud Console → APIs & Services → Library:**
   - `Gmail API`
   - `Google Drive API`
   - `Google Calendar API`
   - `Google Docs API`
   - `Google Sheets API`
2. **URIs de redirección autorizadas:**
   - App de escritorio nativa (**Desktop app**): loopback dinámico `http://127.0.0.1:<puerto>/callback` (sin registro fijo por puerto según RFC 8252).
   - Preview web local (opcional): `http://localhost:1420/auth/callback`.
3. **Scopes usados en modo incremental:**
   - `https://www.googleapis.com/auth/gmail.readonly`
   - `https://www.googleapis.com/auth/gmail.send`
   - `https://www.googleapis.com/auth/drive.readonly`
   - `https://www.googleapis.com/auth/calendar.events`
   - `https://www.googleapis.com/auth/documents`
   - `https://www.googleapis.com/auth/spreadsheets`

---

## 7. Compilar y descargar el instalador Windows (`.exe` / `.msi`)

No necesitas instalar Rust ni Windows SDK en tu máquina local; el workflow `.github/workflows/build-desktop.yml` compila en `windows-latest`:

1. Fusiona tus cambios en `main`.
2. Ve a **GitHub → Actions → Build Desktop (Windows)**.
3. Pulsa **Run workflow** y confirma `api_url` (`https://quetzalc-atl.onrender.com`).
4. Espera a que concluya **Build Windows Installers (.exe / .msi)**.
5. Descarga el artifact **`quetzalcoatl-windows-installers`** (retención de 30 días), que contiene el `.exe` (NSIS) y el `.msi` (WiX).
6. En producción, `apps/desktop` usa `https://quetzalc-atl.onrender.com` como fallback automático si `VITE_API_URL` no se sobreescribe, y además permite cambiar la URL desde **Servidor API** en la pantalla de login.

### Auto-Updater en Tauri v2 (Releases en GitHub)

El workflow `.github/workflows/build-desktop.yml` ya está integrado con **`@tauri-apps/plugin-updater`** y **`@tauri-apps/plugin-process`** para publicar **GitHub Releases** automáticamente al empujar un tag `v*` (ej. `git tag v0.2.3 && git push origin v0.2.3`):

1. **Normalización ASCII automática:** antes de generar `latest.json` y subir los assets, el workflow renombra `.exe`, `.msi` y `.sig` eliminando tildes y espacios (ej. `Quetzalcóatl_0.2.3_x64-setup.exe` → `Quetzalcoatl_0.2.3_x64-setup.exe`) para que el nombre coincida exactamente con GitHub Releases y evite errores `404 Not Found`.
2. **Firma Ed25519:**
   - Genera un par de llaves **Ed25519** con `pnpm --filter @quetzalcoatl/desktop tauri signer generate -w ~/.tauri/quetzalcoatl.key`.
   - Registra la llave privada en GitHub Secrets como `TAURI_SIGNING_PRIVATE_KEY` (y opcionalmente `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`).
   - Registra la llave pública en GitHub Secrets como `TAURI_UPDATER_PUBKEY`.
3. Al compilar con firma activa, `build-desktop.yml` inyecta `bundle.createUpdaterArtifacts: true` y `plugins.updater.pubkey`, genera `.sig` + `latest.json` con la URL ASCII normalizada y marca el Release como `make_latest: "true"`.

---

## 8. Onboarding y checklist de limpieza de seguridad

### Onboarding del equipo
- El primer usuario que inicia sesión sobre un workspace vacío queda como **`owner`**.
- Emite códigos temporales **`QTZ-XXXX-XXXX`** (de un solo uso y expiración corta) desde **Settings → Workspace e invitaciones QTZ**.
- Ante salida de un miembro, revócalo desde **Settings → Miembros y roles** para invalidar sus sesiones inmediatamente.

### Checklist de producción y rotación de secretos
- [ ] Extensiones `pgcrypto` y `vector` verificadas en Aiven.
- [ ] Migraciones `0000`–`0008` registradas en `schema_migrations`.
- [ ] `GET https://quetzalc-atl.onrender.com/health` responde `200 OK` con `storeMode: "postgres"` y `queueEngine: "pg-boss"`.
- [ ] `CORS_ALLOWED_ORIGINS` incluye `http://tauri.localhost,https://tauri.localhost,tauri://localhost`.
- [ ] `ALLOW_DEV_AUTH=false`, `NODE_ENV=production`, `TRUST_PROXY=true`.
- [ ] Rotar contraseña de `avnadmin` en Aiven → **Users** y actualizar `DATABASE_URL` en Render si alguna vez se compartió en chat/logs.
- [ ] Rotar `JWT_SECRET` y `GOOGLE_CLIENT_SECRET` en Render/Google Cloud tras las pruebas iniciales.
- [ ] Retirar `NODE_TLS_REJECT_UNAUTHORIZED=0` y configurar `ca.pem` de Aiven mediante `NODE_EXTRA_CA_CERTS`.
- [ ] Activar Branch Protection en `main` en GitHub.
