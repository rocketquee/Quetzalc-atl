import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { EnvelopeCipher } from '@quetzalcoatl/crypto';
import { authenticateRequest, requireWorkspaceRole } from '../auth/rbac.js';
import type { AppConfig } from '../config.js';
import type { DataStore } from '../store/types.js';
import { safeDecryptSecret } from '../utils/safe-decrypt.js';

const INFRA_SERVICES = [
  'render',
  'aiven',
  'github',
  'supabase',
  'vercel',
  'cohere',
] as const;

const InfraTestRequestSchema = z.object({
  service: z.enum(INFRA_SERVICES),
});

export interface InfraTestResponse {
  ok: boolean;
  service: (typeof INFRA_SERVICES)[number];
  statusCode: number;
  errorCode?: string;
  latencyMs: number;
  url: string;
  label: string;
  detail: string;
  checkedAt: string;
}

const INFRA_TIMEOUT_MS = 15_000;

async function probeExternalHttp(
  fetchImpl: typeof fetch,
  params: {
    service: (typeof INFRA_SERVICES)[number];
    url: string;
    headers: Record<string, string>;
    okLabel: string;
  },
): Promise<InfraTestResponse> {
  const checkedAt = new Date().toISOString();
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), INFRA_TIMEOUT_MS);

  try {
    const res = await fetchImpl(params.url, {
      method: 'GET',
      headers: params.headers,
      signal: controller.signal,
    });
    const latencyMs = Math.max(0, Date.now() - startedAt);
    if (res.ok) {
      let extra = '';
      try {
        const json = (await res.json()) as {
          login?: string;
          user?: { username?: string };
          models?: unknown[];
          length?: number;
        };
        if (json.login) extra = ` (@${json.login})`;
        else if (json.user?.username) extra = ` (@${json.user.username})`;
        else if (Array.isArray(json)) extra = ` (${json.length} proyecto(s))`;
        else if (Array.isArray(json.models)) extra = ` (${json.models.length} modelos)`;
      } catch {
        // non-JSON 2xx is fine
      }
      return {
        ok: true,
        service: params.service,
        statusCode: res.status,
        latencyMs,
        url: params.url,
        label: `Conectado · ${latencyMs} ms`,
        detail: `${params.okLabel}${extra} (HTTP ${res.status} desde ${params.url}).`,
        checkedAt,
      };
    }

    let snippet = '';
    try {
      const text = (await res.text()).replace(/\s+/g, ' ').trim();
      if (text) snippet = ` — ${text.slice(0, 140)}`;
    } catch {
      // ignore body read errors
    }

    const isAuth = res.status === 401 || res.status === 403;
    return {
      ok: false,
      service: params.service,
      statusCode: res.status,
      errorCode: isAuth
        ? res.status === 401
          ? 'AUTH_401'
          : 'FORBIDDEN_403'
        : `HTTP_${res.status}`,
      latencyMs,
      url: params.url,
      label: isAuth ? `Auth HTTP ${res.status}` : `HTTP ${res.status}`,
      detail: `El servicio ${params.service} respondió HTTP ${res.status} en ${params.url}${snippet}.`,
      checkedAt,
    };
  } catch (err) {
    const latencyMs = Math.max(0, Date.now() - startedAt);
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    const rawMsg = err instanceof Error ? err.message : 'Error de red';
    return {
      ok: false,
      service: params.service,
      statusCode: 0,
      errorCode: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
      latencyMs,
      url: params.url,
      label: isTimeout ? 'Timeout' : 'Error de red',
      detail: isTimeout
        ? `Tiempo de espera agotado (${Math.round(INFRA_TIMEOUT_MS / 1000)}s) consultando ${params.url}.`
        : `No se pudo alcanzar ${params.url}: ${rawMsg.slice(0, 160)}.`,
      checkedAt,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function registerInfraRoutes(
  app: FastifyInstance,
  deps: {
    store: DataStore;
    config: AppConfig;
    cipher: EnvelopeCipher;
    pgBossReady: boolean;
    infraFetch?: typeof fetch;
  },
) {
  const { store, config, cipher, pgBossReady } = deps;
  const fetchImpl = deps.infraFetch ?? fetch;

  app.post(
    '/api/workspaces/:workspaceId/infra/test',
    async (request, reply) => {
      const auth = await authenticateRequest(
        request,
        reply,
        store,
        config.jwtSecret,
      );
      if (!auth) return;

      const { workspaceId } = request.params as { workspaceId: string };
      const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
        'owner',
        'admin',
        'member',
      ]);
      if (!role) return;

      const parsed = InfraTestRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          error: 'Servicio de infraestructura inválido.',
          details: parsed.error.flatten(),
        });
      }

      const { service } = parsed.data;
      const checkedAt = new Date().toISOString();
      const rawHeader = request.headers['x-local-provider-key'];
      const localToken =
        typeof rawHeader === 'string' && rawHeader.trim().length > 0
          ? rawHeader.trim()
          : undefined;

      if (service === 'render') {
        const result: InfraTestResponse = {
          ok: true,
          service: 'render',
          statusCode: 200,
          latencyMs: 0,
          url: '/health',
          label: 'Conectado',
          detail: `Control Plane activo en Render (store: ${store.mode}, cola: ${pgBossReady ? 'pg-boss' : 'disabled'}).`,
          checkedAt,
        };
        return reply.send(result);
      }

      if (service === 'aiven') {
        const startedAt = Date.now();
        try {
          await store.getDefaultWorkspace();
          const latencyMs = Math.max(0, Date.now() - startedAt);
          const isPg = store.mode === 'postgres';
          const result: InfraTestResponse = {
            ok: isPg,
            service: 'aiven',
            statusCode: 200,
            latencyMs,
            url: 'postgresql://aiven/defaultdb',
            label: isPg ? `Conectado · ${latencyMs} ms` : 'Modo memoria',
            detail: isPg
              ? `PostgreSQL activo y consultable (${latencyMs} ms, pg-boss: ${pgBossReady ? 'activo' : 'inactivo'}).`
              : 'El backend está usando InMemoryDataStore (sin PostgreSQL activo).',
            checkedAt,
          };
          return reply.send(result);
        } catch (err) {
          const latencyMs = Math.max(0, Date.now() - startedAt);
          const result: InfraTestResponse = {
            ok: false,
            service: 'aiven',
            statusCode: 503,
            errorCode: 'DB_UNAVAILABLE',
            latencyMs,
            url: 'postgresql://aiven/defaultdb',
            label: 'Error DB',
            detail: `No se pudo consultar PostgreSQL: ${err instanceof Error ? err.message.slice(0, 160) : 'error desconocido'}.`,
            checkedAt,
          };
          return reply.send(result);
        }
      }

      if (service === 'github') {
        const ghUrl = 'https://api.github.com/user';
        let tokenToUse = localToken;
        if (!tokenToUse) {
          const integration = await store.getUserIntegration(
            workspaceId,
            auth.userId,
            'github',
          );
          if (
            integration?.status === 'connected' &&
            integration.encryptedAccessToken
          ) {
            const dec = await safeDecryptSecret(
              cipher,
              integration.encryptedAccessToken,
            );
            if (!dec.ok) {
              return reply.send({
                ok: false,
                service: 'github',
                statusCode: 400,
                errorCode: 'KMS_DECRYPT_FAILED',
                latencyMs: 0,
                url: ghUrl,
                label: 'Re-conectar GitHub',
                detail: dec.error,
                checkedAt,
              } satisfies InfraTestResponse);
            }
            tokenToUse = dec.value;
          }
        }

        if (tokenToUse) {
          const res = await probeExternalHttp(fetchImpl, {
            service: 'github',
            url: ghUrl,
            headers: {
              Authorization: `Bearer ${tokenToUse}`,
              Accept: 'application/vnd.github+json',
              'User-Agent': 'Quetzalcoatl-Control-Plane',
            },
            okLabel: 'API de GitHub verificada',
          });
          return reply.send(res);
        }

        const hasApp = Boolean(config.githubAppId && config.githubPrivateKey);
        const hasOAuth = Boolean(
          config.githubClientId && config.githubClientSecret,
        );
        if (hasApp || hasOAuth) {
          const result: InfraTestResponse = {
            ok: true,
            service: 'github',
            statusCode: 200,
            latencyMs: 0,
            url: ghUrl,
            label: hasApp ? 'GitHub App activa' : 'OAuth activo',
            detail: [
              hasApp ? 'GitHub App configurada en Render' : null,
              hasOAuth ? 'OAuth GitHub configurado en Render' : null,
            ]
              .filter(Boolean)
              .join(' · '),
            checkedAt,
          };
          return reply.send(result);
        }

        return reply.send({
          ok: false,
          service: 'github',
          statusCode: 400,
          errorCode: 'MISSING_CREDENTIAL',
          latencyMs: 0,
          url: ghUrl,
          label: 'Sin credencial',
          detail:
            'Configura un Personal Access Token de GitHub aquí o conecta GitHub en Extensiones (o agrega GITHUB_APP_ID / GITHUB_CLIENT_ID en Render).',
          checkedAt,
        } satisfies InfraTestResponse);
      }

      if (service === 'supabase') {
        const url = 'https://api.supabase.com/v1/projects';
        if (!localToken) {
          return reply.send({
            ok: false,
            service: 'supabase',
            statusCode: 400,
            errorCode: 'MISSING_CREDENTIAL',
            latencyMs: 0,
            url,
            label: 'Sin llave',
            detail:
              'Configura un Personal Access Token de Supabase en OS Keychain.',
            checkedAt,
          } satisfies InfraTestResponse);
        }
        const res = await probeExternalHttp(fetchImpl, {
          service: 'supabase',
          url,
          headers: { Authorization: `Bearer ${localToken}` },
          okLabel: 'API de Supabase accesible',
        });
        return reply.send(res);
      }

      if (service === 'vercel') {
        const url = 'https://api.vercel.com/v2/user';
        if (!localToken) {
          return reply.send({
            ok: false,
            service: 'vercel',
            statusCode: 400,
            errorCode: 'MISSING_CREDENTIAL',
            latencyMs: 0,
            url,
            label: 'Sin llave',
            detail: 'Configura un Token de acceso de Vercel en OS Keychain.',
            checkedAt,
          } satisfies InfraTestResponse);
        }
        const res = await probeExternalHttp(fetchImpl, {
          service: 'vercel',
          url,
          headers: { Authorization: `Bearer ${localToken}` },
          okLabel: 'API de Vercel accesible',
        });
        return reply.send(res);
      }

      // cohere
      const cohereUrl = 'https://api.cohere.com/v2/models';
      if (!localToken) {
        return reply.send({
          ok: false,
          service: 'cohere',
          statusCode: 400,
          errorCode: 'MISSING_CREDENTIAL',
          latencyMs: 0,
          url: cohereUrl,
          label: 'Sin llave',
          detail: 'Configura una API key de Cohere en OS Keychain.',
          checkedAt,
        } satisfies InfraTestResponse);
      }
      const res = await probeExternalHttp(fetchImpl, {
        service: 'cohere',
        url: cohereUrl,
        headers: { Authorization: `Bearer ${localToken}` },
        okLabel: 'API de Cohere accesible',
      });
      return reply.send(res);
    },
  );
}
