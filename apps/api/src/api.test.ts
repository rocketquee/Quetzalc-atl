import { describe, expect, it, vi } from 'vitest';
import { generatePkcePair } from '@quetzalcoatl/crypto';
import { buildApp } from './app.js';
import { exchangeOAuthCode } from './auth/oauth-providers.js';
import { loadConfig } from './config.js';
import { InMemoryDataStore } from './store/memory-store.js';

async function loginAs(
  app: Awaited<ReturnType<typeof buildApp>>['app'],
  email: string,
  displayName: string,
  preferredRole?: 'owner' | 'admin' | 'member',
) {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/dev-login',
    payload: { email, displayName, provider: 'google', preferredRole },
  });
  expect(res.statusCode).toBe(200);
  return res.json() as {
    accessToken: string;
    refreshToken: string;
    user: { id: string; email: string };
    memberships: Array<{ workspaceId: string; role: string }>;
  };
}

describe('@quetzalcoatl/api integration', () => {
  it('handles invitation codes, RBAC, offboarding, dual BYOK, kanban and security preflight', async () => {
    const store = new InMemoryDataStore();
    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });
    const { app } = await buildApp({ config, store, enablePgBoss: false });

    // 1. Health check
    const health = await app.inject({ method: 'GET', url: '/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json().storeMode).toBe('memory');
    expect(health.json().allowDevAuth).toBe(true);
    expect(health.json().oauthProviders).toEqual({
      google: false,
      github: false,
      magic_link: true,
    });

    // 2. Owner logs in and reads shared CONTEXT.md
    const owner = await loginAs(app, 'owner@quetzalcoatl.dev', 'Owner', 'owner');
    const workspaceId = owner.memberships[0]?.workspaceId ?? '';
    expect(workspaceId).toBeTruthy();

    const ctxRes = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${workspaceId}/context/active`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(ctxRes.statusCode).toBe(200);
    expect(ctxRes.json().context.contextVersionId).toBe('v0.2.0-phase1');

    // 3. Owner creates a single-use invitation code QTZ-XXXX-XXXX
    const invRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/invitations`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: { role: 'member', maxUses: 1, expiresInHours: 24, note: 'Prueba' },
    });
    expect(invRes.statusCode).toBe(201);
    const { code, invitation } = invRes.json() as {
      code: string;
      invitation: { id: string };
    };
    expect(code).toMatch(/^QTZ-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    // 4. New user redeems invitation code -> gets role 'member'
    const member = await loginAs(app, 'member@quetzalcoatl.dev', 'Member');
    const redeemRes = await app.inject({
      method: 'POST',
      url: '/api/invitations/redeem',
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: { code },
    });
    expect(redeemRes.statusCode).toBe(200);
    expect(redeemRes.json().membership.role).toBe('member');

    // Reusing exhausted code fails with 409
    const reuseRes = await app.inject({
      method: 'POST',
      url: '/api/invitations/redeem',
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: { code },
    });
    expect(reuseRes.statusCode).toBe(409);

    // Revoking invitation marks it revoked
    const revokeInvRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/invitations/${invitation.id}/revoke`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(revokeInvRes.statusCode).toBe(200);

    // 5. RBAC: member cannot invite or create workspace keys
    const memberInviteTry = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/invitations`,
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: { role: 'admin' },
    });
    expect(memberInviteTry.statusCode).toBe(403);

    const memberWsKeyTry = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/keys`,
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: {
        provider: 'openai',
        scope: 'workspace',
        storageMode: 'server_vault',
        label: 'No permitido',
        apiKey: 'sk-should-not-pass-12345',
      },
    });
    expect(memberWsKeyTry.statusCode).toBe(403);

    // 6. Dual BYOK vault: server_vault encrypted & masked; local_keychain metadata-only
    const rawSecret = 'sk-openai-very-secret-9988';
    const serverKeyRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/keys`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        provider: 'openai',
        scope: 'workspace',
        storageMode: 'server_vault',
        label: 'OpenAI Workspace',
        apiKey: rawSecret,
      },
    });
    expect(serverKeyRes.statusCode).toBe(201);
    const serverKeyId = serverKeyRes.json().key.id as string;
    const storedServerKey = await store.getProviderKeyById(serverKeyId);
    expect(storedServerKey?.envelope).not.toBeNull();
    expect(JSON.stringify(storedServerKey?.envelope)).not.toContain(rawSecret);

    const localKeyRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/keys`,
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: {
        provider: 'anthropic',
        scope: 'personal',
        storageMode: 'local_keychain',
        label: 'Claude solo local',
        last4Hint: '7Z9Q',
      },
    });
    expect(localKeyRes.statusCode).toBe(201);
    const storedLocalKey = await store.getProviderKeyById(
      localKeyRes.json().key.id as string,
    );
    expect(storedLocalKey?.envelope).toBeNull();

    const listKeysRes = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${workspaceId}/keys`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(listKeysRes.statusCode).toBe(200);
    expect(listKeysRes.body).not.toContain(rawSecret);

    // 7. Kanban task CRUD
    const createTaskRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/tasks`,
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: {
        title: 'Conectar Google Calendar skill',
        column: 'todo',
        priority: 'medium',
        labels: ['calendar'],
        dueDate: '2026-12-30',
      },
    });
    expect(createTaskRes.statusCode).toBe(201);
    const taskId = createTaskRes.json().task.id as string;

    const patchTaskRes = await app.inject({
      method: 'PATCH',
      url: `/api/workspaces/${workspaceId}/tasks/${taskId}`,
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: { column: 'in_audit', changesetId: 'CS-042' },
    });
    expect(patchTaskRes.statusCode).toBe(200);
    expect(patchTaskRes.json().task.column).toBe('in_audit');

    // 8. Security preflight detects protected paths & leaked API key
    const preflightRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/security/preflight`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        filePaths: ['packages/crypto/src/envelope.ts', '.github/workflows/ci.yml'],
        diffContent: `+const leaked = "sk-${'Z'.repeat(24)}";`,
      },
    });
    expect(preflightRes.statusCode).toBe(200);
    expect(preflightRes.json().report.semaphore).toBe('red');
    expect(preflightRes.json().report.protectedPathsHit).toHaveLength(2);
    expect(preflightRes.json().report.secretFindings).toHaveLength(1);

    // 9. Offboarding immediately revokes member session
    const revokeMemberRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/members/${member.user.id}/revoke`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(revokeMemberRes.statusCode).toBe(200);

    const memberAfterRevoke = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${workspaceId}/tasks`,
      headers: { authorization: `Bearer ${member.accessToken}` },
    });
    expect(memberAfterRevoke.statusCode).toBe(401);

    // Cannot revoke last owner
    const revokeOwnerTry = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/members/${owner.user.id}/revoke`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(revokeOwnerTry.statusCode).toBe(400);

    await app.close();
  });

  it('bootstraps first PKCE user as owner and requires invitation code for second user', async () => {
    const store = new InMemoryDataStore();
    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });
    const { app } = await buildApp({ config, store, enablePgBoss: false });

    const pkce1 = generatePkcePair();
    const start1 = await app.inject({
      method: 'POST',
      url: '/api/auth/pkce/start',
      payload: {
        provider: 'google',
        redirectUri: 'http://127.0.0.1:41234/callback',
        codeChallenge: pkce1.codeChallenge,
      },
    });
    expect(start1.statusCode).toBe(200);
    expect(start1.json().usesLoopbackRfc8252).toBe(true);

    const ex1 = await app.inject({
      method: 'POST',
      url: '/api/auth/pkce/exchange',
      payload: {
        provider: 'google',
        code: 'dev-code-1',
        codeVerifier: pkce1.codeVerifier,
        state: start1.json().state,
        email: 'first@quetzalcoatl.dev',
        displayName: 'Primer Owner',
      },
    });
    expect(ex1.statusCode).toBe(200);
    expect(ex1.json().memberships[0]?.role).toBe('owner');

    const pkce2 = generatePkcePair();
    const start2 = await app.inject({
      method: 'POST',
      url: '/api/auth/pkce/start',
      payload: {
        provider: 'github',
        redirectUri: 'http://127.0.0.1:41235/callback',
        codeChallenge: pkce2.codeChallenge,
      },
    });
    const ex2 = await app.inject({
      method: 'POST',
      url: '/api/auth/pkce/exchange',
      payload: {
        provider: 'github',
        code: 'dev-code-2',
        codeVerifier: pkce2.codeVerifier,
        state: start2.json().state,
        email: 'second@quetzalcoatl.dev',
        displayName: 'Invitado',
      },
    });
    expect(ex2.statusCode).toBe(200);
    expect(ex2.json().memberships).toHaveLength(0);

    await app.close();
  });

  it('enforces required production env vars in loadConfig', () => {
    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        JWT_SECRET: 'a-very-secure-jwt-secret-1234',
        QUETZALCOATL_KMS_MASTER_KEY: 'a'.repeat(64),
      }),
    ).toThrow('DATABASE_URL is required in production');

    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/qtz',
        USE_IN_MEMORY_STORE: 'true',
        JWT_SECRET: 'a-very-secure-jwt-secret-1234',
        QUETZALCOATL_KMS_MASTER_KEY: 'a'.repeat(64),
      }),
    ).toThrow('USE_IN_MEMORY_STORE is not allowed in production');

    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/qtz',
        JWT_SECRET: 'a-very-secure-jwt-secret-1234',
      }),
    ).toThrow('QUETZALCOATL_KMS_MASTER_KEY is required in production');

    expect(() =>
      loadConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/qtz',
        QUETZALCOATL_KMS_MASTER_KEY: 'a'.repeat(64),
      }),
    ).toThrow('JWT_SECRET (>=16 chars) is required in production');

    const validProd = loadConfig({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/qtz',
      QUETZALCOATL_KMS_MASTER_KEY: 'a'.repeat(64),
      JWT_SECRET: 'a-very-secure-jwt-secret-1234',
      CORS_ALLOWED_ORIGINS: 'https://app.quetzalcoatl.dev, tauri://localhost',
    });
    expect(validProd.useInMemoryStore).toBe(false);
    expect(validProd.allowDevAuth).toBe(false);
    expect(validProd.trustProxy).toBe(true);
    expect(validProd.corsAllowedOrigins).toEqual([
      'https://app.quetzalcoatl.dev',
      'tauri://localhost',
    ]);
  });

  it('exchanges Google and GitHub OAuth codes with strict email verification', async () => {
    const googleFetch = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'g-tok' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          sub: 'google-sub-123',
          email: 'Verified@Quetzalcoatl.dev',
          email_verified: true,
          name: 'Ada Lovelace',
          picture: 'https://example.com/ada.png',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    const googleProfile = await exchangeOAuthCode(
      {
        provider: 'google',
        code: 'code-1',
        codeVerifier: 'v'.repeat(43),
        redirectUri: 'http://127.0.0.1:41234/callback',
        clientId: 'g-client-id',
        clientSecret: 'g-client-secret',
      },
      googleFetch,
    );
    expect(googleProfile).toEqual({
      providerSubject: 'google-sub-123',
      email: 'verified@quetzalcoatl.dev',
      displayName: 'Ada Lovelace',
      avatarUrl: 'https://example.com/ada.png',
    });

    const unverifiedGoogleFetch = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === 'https://oauth2.googleapis.com/token') {
        return new Response(JSON.stringify({ access_token: 'g-tok' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          sub: 'google-sub-456',
          email: 'unverified@example.com',
          email_verified: false,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    await expect(
      exchangeOAuthCode(
        {
          provider: 'google',
          code: 'code-2',
          codeVerifier: 'v'.repeat(43),
          redirectUri: 'http://127.0.0.1:41234/callback',
          clientId: 'g-client-id',
          clientSecret: 'g-client-secret',
        },
        unverifiedGoogleFetch,
      ),
    ).rejects.toThrow('correo verificado');

    const githubFetch = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === 'https://github.com/login/oauth/access_token') {
        return new Response(JSON.stringify({ access_token: 'gh-tok' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url === 'https://api.github.com/user') {
        return new Response(
          JSON.stringify({
            id: 98765,
            login: 'octodev',
            name: null,
            email: null,
            avatar_url: 'https://avatars.githubusercontent.com/u/98765',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify([
          { email: 'secondary@example.com', primary: false, verified: true },
          { email: 'primary-unverified@example.com', primary: true, verified: false },
          { email: 'Primary@Quetzalcoatl.dev', primary: true, verified: true },
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    const githubProfile = await exchangeOAuthCode(
      {
        provider: 'github',
        code: 'gh-code-1',
        codeVerifier: 'v'.repeat(43),
        redirectUri: 'http://127.0.0.1:41235/callback',
        clientId: 'gh-client-id',
        clientSecret: 'gh-client-secret',
      },
      githubFetch,
    );
    expect(githubProfile).toEqual({
      providerSubject: '98765',
      email: 'primary@quetzalcoatl.dev',
      displayName: 'octodev',
      avatarUrl: 'https://avatars.githubusercontent.com/u/98765',
    });

    await expect(
      exchangeOAuthCode({
        provider: 'magic_link',
        code: 'ml-code',
        codeVerifier: 'v'.repeat(43),
        redirectUri: 'http://127.0.0.1:41236/callback',
      }),
    ).rejects.toThrow('SMTP');
  });

  it('runs full PKCE lifecycle from owner bootstrap to invitation redeem, workspace key block and offboarding', async () => {
    const store = new InMemoryDataStore();
    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });
    const { app } = await buildApp({ config, store, enablePgBoss: false });

    // First user logs in via PKCE -> owner
    const pkceOwner = generatePkcePair();
    const startOwner = await app.inject({
      method: 'POST',
      url: '/api/auth/pkce/start',
      payload: {
        provider: 'google',
        redirectUri: 'http://127.0.0.1:42001/callback',
        codeChallenge: pkceOwner.codeChallenge,
      },
    });
    const ownerRes = await app.inject({
      method: 'POST',
      url: '/api/auth/pkce/exchange',
      payload: {
        provider: 'google',
        code: 'code-owner',
        codeVerifier: pkceOwner.codeVerifier,
        state: startOwner.json().state,
        email: 'pkce-owner@quetzalcoatl.dev',
        displayName: 'PKCE Owner',
      },
    });
    expect(ownerRes.statusCode).toBe(200);
    const ownerToken = ownerRes.json().accessToken as string;
    const workspaceId = ownerRes.json().memberships[0]?.workspaceId as string;
    expect(ownerRes.json().memberships[0]?.role).toBe('owner');

    // Context reindex in memory mode returns queued: false for owner
    const reindexOwner = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/context/reindex`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(reindexOwner.statusCode).toBe(200);
    expect(reindexOwner.json()).toMatchObject({
      queued: false,
      mode: 'inline',
      workspaceId: 'ws-quetzalcoatl-main',
      contextVersionId: 'v0.2.0-phase1',
    });
    expect(reindexOwner.json().chunkCount).toBeGreaterThan(0);

    // Owner generates invitation code QTZ-XXXX-XXXX
    const invRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/invitations`,
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { role: 'member', maxUses: 1, expiresInHours: 12 },
    });
    expect(invRes.statusCode).toBe(201);
    const inviteCode = invRes.json().code as string;
    expect(inviteCode).toMatch(/^QTZ-[A-Z0-9]{4}-[A-Z0-9]{4}$/);

    // Second user logs in via PKCE -> no membership yet
    const pkceMember = generatePkcePair();
    const startMember = await app.inject({
      method: 'POST',
      url: '/api/auth/pkce/start',
      payload: {
        provider: 'github',
        redirectUri: 'http://127.0.0.1:42002/callback',
        codeChallenge: pkceMember.codeChallenge,
      },
    });
    const memberRes = await app.inject({
      method: 'POST',
      url: '/api/auth/pkce/exchange',
      payload: {
        provider: 'github',
        code: 'code-member',
        codeVerifier: pkceMember.codeVerifier,
        state: startMember.json().state,
        email: 'pkce-member@quetzalcoatl.dev',
        displayName: 'PKCE Member',
      },
    });
    expect(memberRes.statusCode).toBe(200);
    const memberToken = memberRes.json().accessToken as string;
    const memberUserId = memberRes.json().user.id as string;
    expect(memberRes.json().memberships).toHaveLength(0);

    // Without membership, workspace keys are blocked with 403
    const blockedKeysBefore = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${workspaceId}/keys`,
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(blockedKeysBefore.statusCode).toBe(403);

    // Redeem invitation code -> becomes active member
    const redeemRes = await app.inject({
      method: 'POST',
      url: '/api/invitations/redeem',
      headers: { authorization: `Bearer ${memberToken}` },
      payload: { code: inviteCode },
    });
    expect(redeemRes.statusCode).toBe(200);
    expect(redeemRes.json().membership.role).toBe('member');

    // Member cannot trigger context reindex (403)
    const reindexMember = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/context/reindex`,
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(reindexMember.statusCode).toBe(403);

    // Member can read workspace keys list while active, but cannot create workspace-scoped keys
    const keysWhileActive = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${workspaceId}/keys`,
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(keysWhileActive.statusCode).toBe(200);

    const wsKeyCreateBlocked = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/keys`,
      headers: { authorization: `Bearer ${memberToken}` },
      payload: {
        provider: 'openai',
        scope: 'workspace',
        storageMode: 'server_vault',
        label: 'Intento no autorizado',
        apiKey: 'sk-blocked-key-123456',
      },
    });
    expect(wsKeyCreateBlocked.statusCode).toBe(403);

    // Offboarding immediately revokes session -> 401 on workspace keys
    const revokeRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/members/${memberUserId}/revoke`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(revokeRes.statusCode).toBe(200);

    const keysAfterOffboarding = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${workspaceId}/keys`,
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(keysAfterOffboarding.statusCode).toBe(401);

    await app.close();
  });

  it('returns 501 for PKCE start and exchange when allowDevAuth is false and provider secrets are missing', async () => {
    const store = new InMemoryDataStore();
    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'false' });
    const { app } = await buildApp({ config, store, enablePgBoss: false });

    const pkce = generatePkcePair();
    const startRes = await app.inject({
      method: 'POST',
      url: '/api/auth/pkce/start',
      payload: {
        provider: 'google',
        redirectUri: 'http://127.0.0.1:42010/callback',
        codeChallenge: pkce.codeChallenge,
      },
    });
    expect(startRes.statusCode).toBe(501);
    expect(startRes.json().error).toContain('GOOGLE_CLIENT_ID');

    await store.savePkceState({
      state: 'seeded-state-no-creds',
      provider: 'google',
      codeChallenge: pkce.codeChallenge,
      redirectUri: 'http://127.0.0.1:42010/callback',
      createdAt: Date.now(),
    });
    const exRes = await app.inject({
      method: 'POST',
      url: '/api/auth/pkce/exchange',
      payload: {
        provider: 'google',
        code: 'code-123',
        codeVerifier: pkce.codeVerifier,
        state: 'seeded-state-no-creds',
      },
    });
    expect(exRes.statusCode).toBe(501);
    expect(exRes.json().error).toContain('GOOGLE_CLIENT_ID');

    await app.close();
  });

  it('builds Google OAuth URL with prompt=select_account, exposes GET /api/auth/google/start, and purges expired PKCE states', async () => {
    const store = new InMemoryDataStore();
    const config = loadConfig({
      NODE_ENV: 'test',
      ALLOW_DEV_AUTH: 'true',
      GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
      GOOGLE_CLIENT_SECRET: 'test-secret',
    });
    const { app } = await buildApp({ config, store, enablePgBoss: false });

    // Seed an expired PKCE state to verify TTL purge on savePkceState
    await store.savePkceState({
      state: 'expired-state-123',
      provider: 'google',
      codeChallenge: 'a'.repeat(43),
      redirectUri: 'http://127.0.0.1:41234/callback',
      createdAt: Date.now() - 15 * 60 * 1000,
    });

    const pkce = generatePkcePair();
    const res = await app.inject({
      method: 'GET',
      url: `/api/auth/google/start?redirect_uri=${encodeURIComponent('http://127.0.0.1:41234/callback')}&code_challenge=${encodeURIComponent(pkce.codeChallenge)}`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json() as {
      authorizationUrl: string;
      usesLoopbackRfc8252: boolean;
      isConfigured: boolean;
    };
    expect(body.isConfigured).toBe(true);
    expect(body.usesLoopbackRfc8252).toBe(true);
    const url = new URL(body.authorizationUrl);
    expect(url.origin + url.pathname).toBe(
      'https://accounts.google.com/o/oauth2/v2/auth',
    );
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('code_challenge')).toBe(pkce.codeChallenge);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('prompt')).toBe('select_account');
    expect(url.searchParams.get('client_id')).toBe(
      'test-client-id.apps.googleusercontent.com',
    );

    // Expired state should have been purged
    expect(await store.consumePkceState('expired-state-123')).toBeNull();

    await app.close();
  });

  it('serves workspace metrics, enforces RBAC on critical warnings, creates ADRs, and generates contextual prompts', async () => {
    const store = new InMemoryDataStore();
    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });
    const { app } = await buildApp({ config, store, enablePgBoss: false });

    const owner = await loginAs(app, 'owner@metrics.dev', 'Owner', 'owner');
    const member = await loginAs(app, 'member@metrics.dev', 'Member', 'member');
    const workspaceId = owner.memberships[0]?.workspaceId ?? '';

    // 1. Metrics endpoint
    const metricsRes = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${workspaceId}/metrics`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(metricsRes.statusCode).toBe(200);
    expect(metricsRes.json().metrics.kpis.totalTasks).toBeGreaterThanOrEqual(4);
    expect(metricsRes.json().metrics.kanbanByColumn).toHaveLength(4);
    expect(metricsRes.json().metrics.providerUsage).toHaveLength(12);

    // 2. Governance warnings: member cannot close critical warning, owner can
    const govRes = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${workspaceId}/governance`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(govRes.statusCode).toBe(200);
    expect(govRes.json().warnings.length).toBeGreaterThanOrEqual(3);
    expect(govRes.json().decisions.length).toBeGreaterThanOrEqual(4);

    const memberReviewCritical = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/governance/warnings/warn-seed-1/review`,
      headers: { authorization: `Bearer ${member.accessToken}` },
    });
    expect(memberReviewCritical.statusCode).toBe(403);

    const ownerReviewCritical = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/governance/warnings/warn-seed-1/review`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(ownerReviewCritical.statusCode).toBe(200);
    expect(ownerReviewCritical.json().warning.status).toBe('reviewed');

    // Create decision (ADR)
    const createDecRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/governance/decisions`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        title: 'Adoptar Recharts para métricas',
        summary: 'Librería ligera compatible con React 19 y tokens CSS.',
        impact: 'low',
        status: 'approved',
        affectedFiles: ['apps/desktop/src/modules/MetricsModule.tsx'],
        changesetId: 'CS-102',
      },
    });
    expect(createDecRes.statusCode).toBe(201);
    expect(createDecRes.json().decision.code).toMatch(/^ADR-/);

    // 3. Prompt Studio generation + history
    const genRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/prompts/generate`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        brief: 'Implementar notificaciones de escritorio en Tauri v2 para alertas rojas.',
        taskType: 'code',
        targetAi: 'claude',
        attachments: [
          { kind: 'file', ref: 'apps/desktop/src-tauri/src/lib.rs', label: 'lib.rs' },
        ],
      },
    });
    expect(genRes.statusCode).toBe(201);
    const createdPrompt = genRes.json().prompt as {
      contextVersionId: string;
      generatedPrompt: string;
      engine: string;
    };
    expect(createdPrompt.contextVersionId).toBe('v0.2.0-phase1');
    expect(createdPrompt.engine).toBe('deterministic_template');
    expect(createdPrompt.generatedPrompt).toContain('CONTEXT.md');
    expect(createdPrompt.generatedPrompt).toContain('lib.rs');

    const historyRes = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${workspaceId}/prompts`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(historyRes.statusCode).toBe(200);
    expect(historyRes.json().prompts).toHaveLength(1);

    await app.close();
  });
});
