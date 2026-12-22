import type { FastifyInstance } from 'fastify';
import {
  DevLoginRequestSchema,
  PkceExchangeRequestSchema,
  PkceStartRequestSchema,
  RefreshRequestSchema,
  type AuthProvider,
  type AuthSessionResponse,
} from '@quetzalcoatl/contracts';
import {
  generateSecureToken,
  sha256Hex,
  verifyPkceS256,
} from '@quetzalcoatl/crypto';
import type { AppConfig } from '../config.js';
import { signAccessToken } from '../auth/jwt.js';
import { exchangeOAuthCode } from '../auth/oauth-providers.js';
import { authenticateRequest } from '../auth/rbac.js';
import type { DataStore } from '../store/types.js';

const ACCESS_TOKEN_TTL_SECONDS = 900;
const REFRESH_TOKEN_TTL_MS = 14 * 24 * 60 * 60 * 1000;

async function issueSessionResponse(
  store: DataStore,
  jwtSecret: string,
  user: {
    id: string;
    email: string;
    displayName: string;
    avatarUrl: string | null;
    primaryProvider: AuthProvider;
  },
): Promise<AuthSessionResponse> {
  const refreshToken = generateSecureToken(32);
  const refreshTokenHash = sha256Hex(refreshToken);
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS).toISOString();
  const session = await store.createSession({
    userId: user.id,
    refreshTokenHash,
    expiresAt,
  });

  const accessToken = signAccessToken(
    {
      sub: user.id,
      sid: session.id,
      email: user.email,
      provider: user.primaryProvider,
    },
    jwtSecret,
    ACCESS_TOKEN_TTL_SECONDS,
  );
  const memberships = await store.listUserMemberships(user.id);

  return {
    accessToken,
    refreshToken,
    expiresInSeconds: ACCESS_TOKEN_TTL_SECONDS,
    user,
    memberships,
  };
}

export async function registerAuthRoutes(
  app: FastifyInstance,
  deps: { store: DataStore; config: AppConfig },
) {
  const { store, config } = deps;

  async function buildPkceStart(input: {
    provider: AuthProvider;
    redirectUri: string;
    codeChallenge?: string;
    email?: string;
  }) {
    const { provider, redirectUri, codeChallenge, email } = input;
    const hasGoogleOAuth = Boolean(
      config.googleClientId && config.googleClientSecret,
    );
    const hasGitHubOAuth = Boolean(
      config.githubClientId && config.githubClientSecret,
    );
    const isConfigured =
      provider === 'google'
        ? hasGoogleOAuth
        : provider === 'github'
          ? hasGitHubOAuth
          : false;

    if (!isConfigured && !config.allowDevAuth) {
      const missingVarsMessage =
        provider === 'google'
          ? 'Faltan GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET.'
          : provider === 'github'
            ? 'Faltan GITHUB_CLIENT_ID y GITHUB_CLIENT_SECRET.'
            : 'Magic Link en producción requiere configurar proveedor SMTP.';
      return {
        ok: false as const,
        status: 501 as const,
        error: `OAuth no configurado para ${provider}. ${missingVarsMessage}`,
      };
    }

    const state = generateSecureToken(16);
    await store.savePkceState({
      state,
      provider,
      codeChallenge: codeChallenge ?? null,
      redirectUri,
      email,
      createdAt: Date.now(),
    });

    const usesLoopbackRfc8252 =
      redirectUri.startsWith('http://127.0.0.1:') ||
      redirectUri.startsWith('http://localhost:');

    let authorizationUrl: string;
    let note: string;

    if (provider === 'google') {
      const params = new URLSearchParams({
        client_id: config.googleClientId ?? 'CONFIGURE_GOOGLE_CLIENT_ID',
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid email profile',
        prompt: 'select_account',
        access_type: 'online',
        state,
        code_challenge: codeChallenge ?? '',
        code_challenge_method: 'S256',
      });
      authorizationUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
      note = isConfigured
        ? 'Abre el navegador del sistema y elige tu cuenta de Google. Las API keys BYOK se configuran por separado.'
        : 'Google OAuth aún no está configurado en el backend (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).';
    } else if (provider === 'github') {
      const params = new URLSearchParams({
        client_id: config.githubClientId ?? 'CONFIGURE_GITHUB_CLIENT_ID',
        redirect_uri: redirectUri,
        scope: 'read:user user:email',
        state,
        code_challenge: codeChallenge ?? '',
        code_challenge_method: 'S256',
      });
      authorizationUrl = `https://github.com/login/oauth/authorize?${params.toString()}`;
      note = isConfigured
        ? 'Autenticación GitHub OAuth real. Las API keys de IA se gestionan en el módulo BYOK.'
        : 'GitHub OAuth aún no está configurado en el backend (GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET).';
    } else {
      authorizationUrl = `${redirectUri}?state=${encodeURIComponent(state)}&provider=magic_link`;
      note =
        'Magic Link preparado para cualquier correo electrónico (requiere proveedor SMTP en producción).';
    }

    return {
      ok: true as const,
      payload: {
        provider,
        state,
        authorizationUrl,
        usesLoopbackRfc8252,
        isConfigured,
        note,
      },
    };
  }

  app.get('/api/auth/google/start', async (request, reply) => {
    const query = request.query as {
      redirect_uri?: string;
      code_challenge?: string;
    };
    const redirectUri = query.redirect_uri?.trim();
    const codeChallenge = query.code_challenge?.trim();
    if (!redirectUri || !codeChallenge || codeChallenge.length < 43) {
      return reply.code(400).send({
        error:
          'Los parámetros redirect_uri y code_challenge (PKCE S256) son obligatorios.',
      });
    }

    const result = await buildPkceStart({
      provider: 'google',
      redirectUri,
      codeChallenge,
    });
    if (!result.ok) {
      return reply.code(result.status).send({ error: result.error });
    }
    return reply.send(result.payload);
  });

  app.post('/api/auth/pkce/start', async (request, reply) => {
    const parsed = PkceStartRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: 'Payload inválido', details: parsed.error.flatten() });
    }

    const { provider, redirectUri, codeChallenge, email } = parsed.data;
    if (provider !== 'magic_link' && !codeChallenge) {
      return reply.code(400).send({
        error: 'codeChallenge (PKCE S256) es obligatorio para proveedores OAuth',
      });
    }

    const result = await buildPkceStart({
      provider,
      redirectUri,
      codeChallenge,
      email,
    });
    if (!result.ok) {
      return reply.code(result.status).send({ error: result.error });
    }
    return reply.send(result.payload);
  });

  app.post('/api/auth/pkce/exchange', async (request, reply) => {
    const parsed = PkceExchangeRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: 'Payload inválido', details: parsed.error.flatten() });
    }

    const pending = await store.consumePkceState(parsed.data.state);
    if (!pending || pending.provider !== parsed.data.provider) {
      return reply.code(400).send({ error: 'Estado PKCE inválido o expirado' });
    }
    if (
      pending.codeChallenge &&
      !verifyPkceS256(parsed.data.codeVerifier, pending.codeChallenge)
    ) {
      return reply
        .code(400)
        .send({ error: 'Verificación PKCE S256 fallida' });
    }

    const provider = parsed.data.provider;
    const hasGoogleOAuth = Boolean(
      config.googleClientId && config.googleClientSecret,
    );
    const hasGitHubOAuth = Boolean(
      config.githubClientId && config.githubClientSecret,
    );
    const useRealOAuth =
      (provider === 'google' && hasGoogleOAuth) ||
      (provider === 'github' && hasGitHubOAuth);

    let user: Awaited<ReturnType<DataStore['findOrCreateUserByIdentity']>>;

    if (useRealOAuth) {
      const clientId =
        provider === 'google' ? config.googleClientId : config.githubClientId;
      const clientSecret =
        provider === 'google'
          ? config.googleClientSecret
          : config.githubClientSecret;
      try {
        const profile = await exchangeOAuthCode({
          provider,
          code: parsed.data.code,
          codeVerifier: parsed.data.codeVerifier,
          redirectUri: parsed.data.redirectUri ?? pending.redirectUri,
          clientId,
          clientSecret,
        });
        user = await store.findOrCreateUserByIdentity({
          provider,
          providerSubject: profile.providerSubject,
          email: profile.email,
          displayName: profile.displayName,
          avatarUrl: profile.avatarUrl,
        });
      } catch (err) {
        return reply.code(401).send({
          error:
            err instanceof Error
              ? err.message
              : 'No se pudo verificar la identidad con el proveedor OAuth',
        });
      }
    } else if (!config.allowDevAuth) {
      const missingVarsMessage =
        provider === 'google'
          ? 'Faltan GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET.'
          : provider === 'github'
            ? 'Faltan GITHUB_CLIENT_ID y GITHUB_CLIENT_SECRET.'
            : 'Magic Link en producción requiere configurar verificación por SMTP.';
      return reply.code(501).send({
        error: `Intercambio OAuth en producción no disponible para ${provider}. ${missingVarsMessage}`,
      });
    } else {
      const email =
        parsed.data.email ?? pending.email ?? `${provider}-user@local.dev`;
      user = await store.findOrCreateUserByIdentity({
        provider,
        providerSubject: sha256Hex(`${provider}:${email}`),
        email,
        displayName: parsed.data.displayName ?? email.split('@')[0] ?? 'Usuario',
      });
    }

    // Bootstrap: first user in an empty default workspace becomes owner automatically.
    // Subsequent unknown users enter with memberships: [] to redeem an invitation code (QTZ-XXXX-XXXX).
    const defaultWs = await store.getDefaultWorkspace();
    const activeMembers = (
      await store.listWorkspaceMembers(defaultWs.id)
    ).filter((m) => m.status === 'active');
    if (activeMembers.length === 0) {
      await store.ensureMembership({
        workspaceId: defaultWs.id,
        userId: user.id,
        role: 'owner',
      });
    }

    const sessionResponse = await issueSessionResponse(
      store,
      config.jwtSecret,
      user,
    );
    return reply.send(sessionResponse);
  });

  app.post('/api/auth/dev-login', async (request, reply) => {
    if (!config.allowDevAuth) {
      return reply
        .code(403)
        .send({ error: 'dev-login está deshabilitado en producción' });
    }

    const parsed = DevLoginRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: 'Payload inválido', details: parsed.error.flatten() });
    }

    const user = await store.findOrCreateUserByIdentity({
      provider: parsed.data.provider,
      providerSubject: `dev:${parsed.data.email.toLowerCase()}`,
      email: parsed.data.email,
      displayName: parsed.data.displayName,
    });

    // Only auto-enroll as owner/admin/member when explicitly requested in dev mode
    if (parsed.data.preferredRole) {
      const ws = await store.getDefaultWorkspace();
      await store.ensureMembership({
        workspaceId: ws.id,
        userId: user.id,
        role: parsed.data.preferredRole,
      });
    }

    const sessionResponse = await issueSessionResponse(
      store,
      config.jwtSecret,
      user,
    );
    return reply.send(sessionResponse);
  });

  app.post('/api/auth/refresh', async (request, reply) => {
    const parsed = RefreshRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: 'refreshToken requerido' });
    }

    const hash = sha256Hex(parsed.data.refreshToken);
    const session = await store.findSessionByRefreshHash(hash);
    if (
      !session ||
      session.revokedAt ||
      new Date(session.expiresAt).getTime() <= Date.now()
    ) {
      return reply
        .code(401)
        .send({ error: 'Refresh token inválido o revocado' });
    }

    const user = await store.getUserById(session.userId);
    if (!user) {
      return reply.code(401).send({ error: 'Usuario no encontrado' });
    }

    await store.revokeSession(session.id);
    const nextSession = await issueSessionResponse(
      store,
      config.jwtSecret,
      user,
    );
    return reply.send(nextSession);
  });

  app.post('/api/auth/logout', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;
    await store.revokeSession(auth.sessionId);
    return reply.send({ ok: true });
  });

  app.get('/api/auth/me', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;
    const user = await store.getUserById(auth.userId);
    if (!user) return reply.code(404).send({ error: 'Usuario no encontrado' });
    const memberships = await store.listUserMemberships(user.id);
    const defaultWorkspace = await store.getDefaultWorkspace();
    return reply.send({
      user,
      memberships,
      defaultWorkspace: {
        id: defaultWorkspace.id,
        name: defaultWorkspace.name,
        slug: defaultWorkspace.slug,
        allowedProviders: defaultWorkspace.allowedProviders,
      },
    });
  });
}
