import type { FastifyInstance } from 'fastify';
import {
  CompleteGoogleIntegrationRequestSchema,
  ConnectTokenIntegrationRequestSchema,
  DEFAULT_GOOGLE_WORKSPACE_SCOPES,
  ExecuteIntegrationActionRequestSchema,
  INTEGRATION_PROVIDERS,
  IntegrationProviderSchema,
  StartGoogleIntegrationRequestSchema,
  type ExecuteIntegrationActionResponse,
  type IntegrationProvider,
  type ListIntegrationsResponse,
  type UserIntegrationSummary,
} from '@quetzalcoatl/contracts';
import {
  generateSecureToken,
  verifyPkceS256,
  type EnvelopeCipher,
} from '@quetzalcoatl/crypto';
import { authenticateRequest, requireWorkspaceRole } from '../auth/rbac.js';
import type { AppConfig } from '../config.js';
import {
  exchangeGoogleIntegrationCode,
  executeIntegrationAction,
  IntegrationActionError,
  refreshGoogleAccessToken,
  validateProviderToken,
} from '../modules/integrations/executors.js';
import type { DataStore, StoredUserIntegration } from '../store/types.js';

function toSummary(
  workspaceId: string,
  provider: IntegrationProvider,
  record?: StoredUserIntegration,
): UserIntegrationSummary {
  if (!record) {
    return {
      id: null,
      workspaceId,
      provider,
      status: 'disconnected',
      scopes: [],
      accountLabel: null,
      tokenExpiresAt: null,
      metadata: {},
      updatedAt: null,
    };
  }
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    provider: record.provider,
    status: record.status,
    scopes: record.scopes,
    accountLabel: record.accountLabel,
    tokenExpiresAt: record.tokenExpiresAt,
    metadata: record.metadata,
    updatedAt: record.updatedAt,
  };
}

export async function registerIntegrationRoutes(
  app: FastifyInstance,
  deps: {
    store: DataStore;
    config: AppConfig;
    cipher: EnvelopeCipher;
    integrationFetch?: typeof fetch;
  },
) {
  const { store, config, cipher, integrationFetch } = deps;

  async function resolveWorkspace(
    explicit: string | undefined,
    userId: string,
  ): Promise<string | null> {
    const cleaned = explicit?.trim();
    if (cleaned) return cleaned;
    const memberships = await store.listUserMemberships(userId);
    return memberships[0]?.workspaceId ?? null;
  }

  app.get('/api/integrations', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;

    const query = (request.query ?? {}) as { workspaceId?: string };
    const workspaceId = await resolveWorkspace(query.workspaceId, auth.userId);
    if (!workspaceId) {
      return reply
        .code(400)
        .send({ error: 'No tienes un workspace activo para listar integraciones.' });
    }
    const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
      'owner',
      'admin',
      'member',
    ]);
    if (!role) return;

    const rows = await store.listUserIntegrations(workspaceId, auth.userId);
    const byProvider = new Map(rows.map((r) => [r.provider, r]));

    const payload: ListIntegrationsResponse = {
      workspaceId,
      googleOAuthConfigured: Boolean(
        config.googleClientId && config.googleClientSecret,
      ),
      integrations: INTEGRATION_PROVIDERS.map((p) =>
        toSummary(workspaceId, p, byProvider.get(p)),
      ),
    };
    return reply.send(payload);
  });

  app.post('/api/integrations/google/start', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;

    const parsed = StartGoogleIntegrationRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: 'Payload inválido', details: parsed.error.flatten() });
    }

    if (!config.googleClientId || !config.googleClientSecret) {
      return reply.code(501).send({
        error:
          'Google OAuth no está configurado en el servidor (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).',
      });
    }

    const workspaceId = await resolveWorkspace(
      parsed.data.workspaceId,
      auth.userId,
    );
    if (!workspaceId) {
      return reply.code(400).send({ error: 'Workspace no encontrado.' });
    }
    const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
      'owner',
      'admin',
      'member',
    ]);
    if (!role) return;

    const requestedScopes =
      parsed.data.scopes && parsed.data.scopes.length > 0
        ? parsed.data.scopes
        : [...DEFAULT_GOOGLE_WORKSPACE_SCOPES];
    const finalScopes = Array.from(
      new Set(['openid', 'email', ...requestedScopes]),
    );
    const state = generateSecureToken(16);

    await store.savePkceState({
      state,
      provider: 'google',
      codeChallenge: parsed.data.codeChallenge,
      redirectUri: parsed.data.redirectUri,
      email: auth.userId,
      createdAt: Date.now(),
    });

    const params = new URLSearchParams({
      client_id: config.googleClientId,
      redirect_uri: parsed.data.redirectUri,
      response_type: 'code',
      scope: finalScopes.join(' '),
      access_type: 'offline',
      prompt: 'consent select_account',
      include_granted_scopes: 'true',
      state,
      code_challenge: parsed.data.codeChallenge,
      code_challenge_method: 'S256',
    });

    return reply.send({
      authorizationUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      state,
      scopes: finalScopes,
    });
  });

  app.post('/api/integrations/google/callback', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;

    const parsed = CompleteGoogleIntegrationRequestSchema.safeParse(
      request.body,
    );
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: 'Payload inválido', details: parsed.error.flatten() });
    }

    if (!config.googleClientId || !config.googleClientSecret) {
      return reply.code(501).send({
        error: 'Google OAuth no está configurado en el servidor.',
      });
    }

    const pending = await store.consumePkceState(parsed.data.state);
    if (!pending || pending.provider !== 'google') {
      return reply
        .code(400)
        .send({ error: 'Estado OAuth inválido o expirado.' });
    }
    if (
      pending.codeChallenge &&
      !verifyPkceS256(parsed.data.codeVerifier, pending.codeChallenge)
    ) {
      return reply.code(400).send({ error: 'Verificación PKCE S256 fallida.' });
    }

    const workspaceId = await resolveWorkspace(
      parsed.data.workspaceId,
      auth.userId,
    );
    if (!workspaceId) {
      return reply.code(400).send({ error: 'Workspace no encontrado.' });
    }
    const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
      'owner',
      'admin',
      'member',
    ]);
    if (!role) return;

    try {
      const exchanged = await exchangeGoogleIntegrationCode(
        {
          clientId: config.googleClientId,
          clientSecret: config.googleClientSecret,
          code: parsed.data.code,
          codeVerifier: parsed.data.codeVerifier,
          redirectUri: parsed.data.redirectUri,
        },
        integrationFetch,
      );

      const encryptedAccess = await cipher.encryptSecret(exchanged.accessToken);
      const encryptedRefresh = exchanged.refreshToken
        ? await cipher.encryptSecret(exchanged.refreshToken)
        : undefined;
      const expiresAt = new Date(
        Date.now() + exchanged.expiresIn * 1000,
      ).toISOString();
      const scopes = exchanged.scope
        .split(/\s+/)
        .map((s) => s.trim())
        .filter(Boolean);

      const saved = await store.upsertUserIntegration({
        workspaceId,
        userId: auth.userId,
        provider: 'google_workspace',
        status: 'connected',
        scopes,
        encryptedAccessToken: encryptedAccess,
        encryptedRefreshToken: encryptedRefresh,
        tokenExpiresAt: expiresAt,
        accountLabel: exchanged.accountEmail ?? 'Google Workspace',
        metadata: { email: exchanged.accountEmail },
      });

      return reply.send({
        integration: toSummary(workspaceId, 'google_workspace', saved),
      });
    } catch (err) {
      if (err instanceof IntegrationActionError) {
        return reply.code(err.statusCode).send({ error: err.message });
      }
      return reply.code(502).send({
        error:
          err instanceof Error
            ? err.message
            : 'No se pudo conectar Google Workspace.',
      });
    }
  });

  app.post('/api/integrations/:provider/connect-token', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;

    const { provider: rawProvider } = request.params as { provider: string };
    const providerParsed = IntegrationProviderSchema.safeParse(rawProvider);
    if (!providerParsed.success || providerParsed.data === 'google_workspace') {
      return reply.code(400).send({
        error: 'Usa /api/integrations/google/start para Google Workspace.',
      });
    }
    const provider = providerParsed.data;

    const parsed = ConnectTokenIntegrationRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: 'Token inválido o demasiado corto.' });
    }

    const workspaceId = await resolveWorkspace(
      parsed.data.workspaceId,
      auth.userId,
    );
    if (!workspaceId) {
      return reply.code(400).send({ error: 'Workspace no encontrado.' });
    }
    const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
      'owner',
      'admin',
      'member',
    ]);
    if (!role) return;

    try {
      const validation = await validateProviderToken(
        provider,
        parsed.data.credential.trim(),
        integrationFetch,
      );
      const encryptedAccess = await cipher.encryptSecret(
        parsed.data.credential.trim(),
      );
      const saved = await store.upsertUserIntegration({
        workspaceId,
        userId: auth.userId,
        provider,
        status: 'connected',
        scopes: [],
        encryptedAccessToken: encryptedAccess,
        encryptedRefreshToken: null,
        tokenExpiresAt: null,
        accountLabel: parsed.data.accountLabel?.trim() || validation.accountLabel,
        metadata: validation.metadata,
      });
      return reply.send({ integration: toSummary(workspaceId, provider, saved) });
    } catch (err) {
      if (err instanceof IntegrationActionError) {
        return reply.code(err.statusCode).send({
          error: err.message,
          code: err.statusCode === 401 ? 'INTEGRATION_EXPIRED' : 'INTEGRATION_ERROR',
          provider,
        });
      }
      return reply.code(502).send({
        error:
          err instanceof Error
            ? err.message
            : 'No se pudo validar el token.',
        code: 'INTEGRATION_NETWORK_ERROR',
        provider,
      });
    }
  });

  app.delete('/api/integrations/:provider', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;

    const { provider: rawProvider } = request.params as { provider: string };
    const providerParsed = IntegrationProviderSchema.safeParse(rawProvider);
    if (!providerParsed.success) {
      return reply.code(400).send({ error: 'Proveedor no válido.' });
    }

    const query = (request.query ?? {}) as { workspaceId?: string };
    const workspaceId = await resolveWorkspace(query.workspaceId, auth.userId);
    if (!workspaceId) {
      return reply.code(400).send({ error: 'Workspace no encontrado.' });
    }
    const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
      'owner',
      'admin',
      'member',
    ]);
    if (!role) return;

    await store.deleteUserIntegration(
      workspaceId,
      auth.userId,
      providerParsed.data,
    );
    return reply.send({ ok: true });
  });

  app.post('/api/integrations/:provider/execute', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;

    const { provider: rawProvider } = request.params as { provider: string };
    const providerParsed = IntegrationProviderSchema.safeParse(rawProvider);
    if (!providerParsed.success) {
      return reply.code(400).send({ error: 'Proveedor no válido.' });
    }
    const provider = providerParsed.data;

    const parsed = ExecuteIntegrationActionRequestSchema.safeParse(
      request.body,
    );
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: 'Payload de acción inválido.', details: parsed.error.flatten() });
    }

    const workspaceId = await resolveWorkspace(
      parsed.data.workspaceId,
      auth.userId,
    );
    if (!workspaceId) {
      return reply.code(400).send({ error: 'Workspace no encontrado.' });
    }
    const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
      'owner',
      'admin',
      'member',
    ]);
    if (!role) return;

    const record = await store.getUserIntegration(
      workspaceId,
      auth.userId,
      provider,
    );
    if (!record || record.status !== 'connected' || !record.encryptedAccessToken) {
      return reply.code(404).send({
        error: `La extensión ${provider} no está conectada para tu cuenta. Conéctala en Extensiones.`,
        code: 'INTEGRATION_NOT_CONNECTED',
        provider,
      });
    }

    let accessToken: string;
    try {
      accessToken = await cipher.decryptSecret(record.encryptedAccessToken);
    } catch {
      return reply.code(401).send({
        error: `La credencial de ${provider} ya no es válida o expiró. Reconéctala en Extensiones.`,
        code: 'INTEGRATION_EXPIRED',
        provider,
      });
    }
    let refreshedToken = false;

    if (provider === 'google_workspace' && record.tokenExpiresAt) {
      const expiresMs = Date.parse(record.tokenExpiresAt);
      const isExpiring = Number.isFinite(expiresMs) && expiresMs - Date.now() < 60_000;
      if (isExpiring) {
        if (!record.encryptedRefreshToken) {
          return reply.code(401).send({
            error:
              'El token de Google Workspace expiró. Reconéctalo en Extensiones para seguir usando /gmail, /drive o /calendar.',
            code: 'INTEGRATION_EXPIRED',
            provider,
          });
        }
        if (!config.googleClientId || !config.googleClientSecret) {
          return reply.code(501).send({
            error: 'No hay credenciales OAuth para refrescar el token de Google.',
            code: 'INTEGRATION_MISCONFIGURED',
            provider,
          });
        }
        try {
          const refreshPlain = await cipher.decryptSecret(
            record.encryptedRefreshToken,
          );
          const refreshed = await refreshGoogleAccessToken(
            {
              clientId: config.googleClientId,
              clientSecret: config.googleClientSecret,
              refreshToken: refreshPlain,
            },
            integrationFetch,
          );
          accessToken = refreshed.accessToken;
          refreshedToken = true;
          const encryptedNext = await cipher.encryptSecret(accessToken);
          await store.upsertUserIntegration({
            workspaceId,
            userId: auth.userId,
            provider: 'google_workspace',
            status: 'connected',
            scopes: record.scopes,
            encryptedAccessToken: encryptedNext,
            tokenExpiresAt: new Date(
              Date.now() + refreshed.expiresIn * 1000,
            ).toISOString(),
          });
        } catch (err) {
          if (err instanceof IntegrationActionError) {
            return reply.code(err.statusCode).send({
              error: err.message,
              code: err.statusCode === 401 ? 'INTEGRATION_EXPIRED' : 'INTEGRATION_ERROR',
              provider,
            });
          }
          return reply.code(401).send({
            error:
              'El token de Google expiró y no pudo renovarse. Reconecta la extensión en Extensiones.',
            code: 'INTEGRATION_EXPIRED',
            provider,
          });
        }
      }
    }

    try {
      const result = await executeIntegrationAction(
        provider,
        parsed.data.action,
        parsed.data.params,
        accessToken,
        integrationFetch,
      );
      const payload: ExecuteIntegrationActionResponse = {
        provider,
        action: parsed.data.action,
        summary: result.summary,
        data: result.data,
        ...(refreshedToken ? { refreshedToken: true } : {}),
      };
      return reply.send(payload);
    } catch (err) {
      if (err instanceof IntegrationActionError) {
        return reply.code(err.statusCode).send({
          error: err.message,
          code: err.statusCode === 401 ? 'INTEGRATION_EXPIRED' : 'INTEGRATION_ERROR',
          provider,
        });
      }
      return reply.code(502).send({
        error:
          err instanceof Error
            ? err.message
            : 'No se pudo ejecutar la acción de la extensión.',
        code: 'INTEGRATION_NETWORK_ERROR',
        provider,
      });
    }
  });
}
