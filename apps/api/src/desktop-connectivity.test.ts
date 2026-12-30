import { randomBytes } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  EnvelopeCipher,
  LocalMasterKeyKmsProvider,
} from '@quetzalcoatl/crypto';
import { buildApp, TAURI_DESKTOP_ORIGINS } from './app.js';
import type { AppConfig } from './config.js';
import { InMemoryDataStore } from './store/memory-store.js';

function makeProdConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    nodeEnv: 'production',
    port: 3001,
    host: '0.0.0.0',
    databaseUrl: undefined,
    useInMemoryStore: true,
    kmsMasterKeyHex: randomBytes(32).toString('hex'),
    jwtSecret: randomBytes(24).toString('hex'),
    allowDevAuth: false,
    corsAllowedOrigins: [],
    trustProxy: true,
    ...overrides,
  };
}

describe('Desktop (.exe Tauri v2) → Render connectivity hardening', () => {
  it('allows Tauri v2 desktop origins in production CORS with credentials and custom headers, rejecting unknown origins', async () => {
    const store = new InMemoryDataStore();
    const { app } = await buildApp({
      config: makeProdConfig(),
      store,
      enablePgBoss: false,
    });

    for (const origin of [
      TAURI_DESKTOP_ORIGINS[0], // http://tauri.localhost
      TAURI_DESKTOP_ORIGINS[1], // https://tauri.localhost
      TAURI_DESKTOP_ORIGINS[2], // tauri://localhost
    ]) {
      const preflight = await app.inject({
        method: 'OPTIONS',
        url: '/api/auth/me',
        headers: {
          origin,
          'access-control-request-method': 'POST',
          'access-control-request-headers':
            'authorization,content-type,x-local-provider-key,x-workspace-id',
        },
      });
      expect(preflight.statusCode).toBe(204);
      expect(preflight.headers['access-control-allow-origin']).toBe(origin);
      expect(preflight.headers['access-control-allow-credentials']).toBe('true');
      const allowHeaders = String(
        preflight.headers['access-control-allow-headers'] ?? '',
      ).toLowerCase();
      expect(allowHeaders).toContain('x-local-provider-key');
      expect(allowHeaders).toContain('x-workspace-id');
      expect(allowHeaders).toContain('authorization');
    }

    const denied = await app.inject({
      method: 'OPTIONS',
      url: '/api/auth/me',
      headers: {
        origin: 'https://evil.example',
        'access-control-request-method': 'POST',
      },
    });
    expect(denied.headers['access-control-allow-origin']).toBeUndefined();

    await app.close();
  });

  it('serves /api/workspaces/:id/infra/test cleanly for render, aiven, github, supabase, and vercel without 500s', async () => {
    const mockFetch = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === 'https://api.github.com/user') {
        return new Response(JSON.stringify({ login: 'octocat' }), { status: 200 });
      }
      if (url === 'https://api.supabase.com/v1/projects') {
        return new Response('Unauthorized', { status: 401 });
      }
      if (url === 'https://api.vercel.com/v2/user') {
        return new Response(JSON.stringify({ user: { username: 'qtz-dev' } }), {
          status: 200,
        });
      }
      return new Response('Not found', { status: 404 });
    });

    const store = new InMemoryDataStore();
    const { app } = await buildApp({
      config: makeProdConfig({ allowDevAuth: true }),
      store,
      aiFetch: mockFetch,
      enablePgBoss: false,
    });

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/dev-login',
      payload: {
        email: 'infra@local.dev',
        displayName: 'Infra Tester',
        provider: 'google',
        preferredRole: 'owner',
      },
    });
    expect(loginRes.statusCode).toBe(200);
    const { accessToken, memberships } = loginRes.json();
    const workspaceId = memberships[0].workspaceId as string;

    const renderRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/infra/test`,
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { service: 'render' },
    });
    expect(renderRes.statusCode).toBe(200);
    expect(renderRes.json().ok).toBe(true);

    const aivenRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/infra/test`,
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { service: 'aiven' },
    });
    expect(aivenRes.statusCode).toBe(200);
    expect(aivenRes.json().statusCode).toBe(200);

    const ghMissing = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/infra/test`,
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { service: 'github' },
    });
    expect(ghMissing.statusCode).toBe(200);
    expect(ghMissing.json().ok).toBe(false);
    expect(ghMissing.json().errorCode).toBe('MISSING_CREDENTIAL');

    const ghOk = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/infra/test`,
      headers: {
        authorization: `Bearer ${accessToken}`,
        'x-local-provider-key': ['gh', 'p_', 'testtoken1234'].join(''),
      },
      payload: { service: 'github' },
    });
    expect(ghOk.statusCode).toBe(200);
    expect(ghOk.json().ok).toBe(true);
    expect(ghOk.json().detail).toContain('@octocat');

    const supaMissing = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/infra/test`,
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { service: 'supabase' },
    });
    expect(supaMissing.statusCode).toBe(200);
    expect(supaMissing.json().errorCode).toBe('MISSING_CREDENTIAL');

    const supa401 = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/infra/test`,
      headers: {
        authorization: `Bearer ${accessToken}`,
        'x-local-provider-key': ['sbp_', 'invalid', 'token'].join(''),
      },
      payload: { service: 'supabase' },
    });
    expect(supa401.statusCode).toBe(200);
    expect(supa401.json().ok).toBe(false);
    expect(supa401.json().statusCode).toBe(401);

    const vercelOk = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/infra/test`,
      headers: {
        authorization: `Bearer ${accessToken}`,
        'x-local-provider-key': ['vcp_', 'mock', 'token99'].join(''),
      },
      payload: { service: 'vercel' },
    });
    expect(vercelOk.statusCode).toBe(200);
    expect(vercelOk.json().ok).toBe(true);
    expect(vercelOk.json().detail).toContain('@qtz-dev');

    // Empty-body POST /keys/deduplicate without Content-Type must succeed (200)
    const dedupeRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/keys/deduplicate`,
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(dedupeRes.statusCode).toBe(200);
    expect(dedupeRes.json().removedCount).toBe(0);

    await app.close();
  });

  it('returns controlled 400 KMS_DECRYPT_FAILED instead of 500 when KMS key was rotated', async () => {
    const store = new InMemoryDataStore();
    const oldCipher = new EnvelopeCipher(
      new LocalMasterKeyKmsProvider(randomBytes(32).toString('hex')),
    );
    const { app } = await buildApp({
      config: makeProdConfig({ allowDevAuth: true }),
      store,
      enablePgBoss: false,
    });

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/auth/dev-login',
      payload: {
        email: 'kms@local.dev',
        displayName: 'KMS Tester',
        provider: 'google',
        preferredRole: 'owner',
      },
    });
    const { accessToken, user, memberships } = loginRes.json();
    const workspaceId = memberships[0].workspaceId as string;

    const staleEnvelope = await oldCipher.encryptSecret(
      ['sk-', 'oldkey', '12345678'].join(''),
    );
    await store.createProviderKey({
      workspaceId,
      ownerUserId: user.id,
      provider: 'openai',
      scope: 'personal',
      storageMode: 'server_vault',
      label: 'Old OpenAI',
      maskedPreview: 'sk-...5678',
      envelope: staleEnvelope,
    });

    const testRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/ai/keys/test`,
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { provider: 'openai' },
    });
    expect(testRes.statusCode).toBe(400);
    expect(testRes.json().code).toBe('KMS_DECRYPT_FAILED');

    const syncRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${workspaceId}/ai/models/sync`,
      headers: { authorization: `Bearer ${accessToken}` },
      payload: { provider: 'openai' },
    });
    expect(syncRes.statusCode).toBe(400);
    expect(syncRes.json().code).toBe('KMS_DECRYPT_FAILED');

    await app.close();
  });
});
