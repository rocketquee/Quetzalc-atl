import { describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type {
  AuthSessionResponse,
  WorkspaceModelsResponse,
} from '@quetzalcoatl/contracts';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { InMemoryDataStore } from './store/memory-store.js';

async function loginAs(
  app: FastifyInstance,
  email: string,
  displayName: string,
  preferredRole: 'owner' | 'admin' | 'member',
): Promise<AuthSessionResponse> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/dev-login',
    payload: { email, displayName, provider: 'google', preferredRole },
  });
  return res.json() as AuthSessionResponse;
}

describe('Phase 3.5: BYOK key testing, unified model catalog (OpenRouter + direct), RBAC, and native image generation', () => {
  it('tests keys with readable OK / 401 / 429 labels without ever leaking keys and enforces workspace RBAC', async () => {
    const mockFetch = vi.fn<typeof fetch>(async (_input, init) => {
      const headers = new Headers(init?.headers);
      const auth = headers.get('authorization') ?? '';
      if (auth.includes('BAD401')) {
        return new Response('Unauthorized', { status: 401 });
      }
      if (auth.includes('QUOTA429')) {
        return new Response('Rate limited', { status: 429 });
      }
      return new Response(
        JSON.stringify({ data: [{ id: 'openai/gpt-4o-mini' }, { id: 'deepseek/deepseek-r1' }] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });

    const store = new InMemoryDataStore();
    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });
    const { app } = await buildApp({
      config,
      store,
      aiFetch: mockFetch,
      enablePgBoss: false,
    });

    const owner = await loginAs(app, 'owner@p35.dev', 'Owner', 'owner');
    const member = await loginAs(app, 'member@p35.dev', 'Member', 'member');
    const wsId = owner.memberships[0]?.workspaceId ?? '';

    // Member cannot create workspace-scoped key -> 403
    const memberWsKey = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/keys`,
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: {
        provider: 'openrouter',
        scope: 'workspace',
        storageMode: 'server_vault',
        label: 'No permitido',
        apiKey: 'sk-or-v1-MEMBERTRY123456',
      },
    });
    expect(memberWsKey.statusCode).toBe(403);

    // Owner creates valid workspace key
    const wsSecret = 'sk-or-v1-WSVALID987654321';
    const ownerWsKey = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/keys`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        provider: 'openrouter',
        scope: 'workspace',
        storageMode: 'server_vault',
        label: 'OpenRouter Team',
        apiKey: wsSecret,
      },
    });
    expect(ownerWsKey.statusCode).toBe(201);
    const wsKeyId = ownerWsKey.json().key.id as string;

    // Member cannot delete workspace key -> 403
    const memberDel = await app.inject({
      method: 'DELETE',
      url: `/api/workspaces/${wsId}/keys/${wsKeyId}`,
      headers: { authorization: `Bearer ${member.accessToken}` },
    });
    expect(memberDel.statusCode).toBe(403);

    // Member can test via workspace_vault fallback -> OK, zero secret leak
    const testOk = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/ai/keys/test`,
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: { provider: 'openrouter' },
    });
    expect(testOk.statusCode).toBe(200);
    expect(testOk.json().validation.valid).toBe(true);
    expect(testOk.json().validation.statusLabel).toBe('OK');
    expect(testOk.json().validation.source).toBe('workspace_vault');
    expect(testOk.body).not.toContain(wsSecret);

    // Precedence: local_keychain header overrides workspace_vault -> 401 Llave inválida
    const badLocal = 'sk-or-v1-BAD401KEY123456';
    const test401 = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/ai/keys/test`,
      headers: {
        authorization: `Bearer ${member.accessToken}`,
        'x-local-provider-key': badLocal,
      },
      payload: { provider: 'openrouter' },
    });
    expect(test401.statusCode).toBe(200);
    expect(test401.json().validation.valid).toBe(false);
    expect(test401.json().validation.statusLabel).toBe('401 Llave inválida');
    expect(test401.json().validation.source).toBe('local_keychain');
    expect(test401.body).not.toContain(badLocal);

    // 429 Sin cuota keeps workspace key active
    const quotaSecret = 'sk-or-v1-QUOTA429KEY12345';
    const quotaRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/ai/keys/test`,
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: { provider: 'openrouter', apiKey: quotaSecret },
    });
    expect(quotaRes.statusCode).toBe(200);
    expect(quotaRes.json().validation.statusCode).toBe(429);
    expect(quotaRes.json().validation.statusLabel).toBe('429 Sin cuota');
    expect(quotaRes.body).not.toContain(quotaSecret);
    expect((await store.getProviderKeyById(wsKeyId))?.status).toBe('active');

    await app.close();
  });

  it('returns multi-brand OpenRouter models, tracks active source precedence, generates images, and updates metrics', async () => {
    const fakePngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2Q8AAAAASUVORK5CYII=';

    const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input);
      const bodyStr = typeof init?.body === 'string' ? init.body : '';
      if (url.includes('openrouter.ai/api/v1/chat/completions')) {
        if (bodyStr.includes('QUOTA_IMG')) {
          return new Response('Quota exceeded', { status: 429 });
        }
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: 'Imagen minimalista generada.',
                  images: [
                    {
                      image_url: {
                        url: `data:image/png;base64,${fakePngBase64}`,
                      },
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('api.openai.com/v1/images/generations')) {
        return new Response(
          JSON.stringify({
            data: [{ b64_json: fakePngBase64, revised_prompt: 'OpenAI refined' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('Not mocked', { status: 500 });
    });

    const store = new InMemoryDataStore();
    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });
    const { app } = await buildApp({
      config,
      store,
      aiFetch: mockFetch,
      enablePgBoss: false,
    });

    const owner = await loginAs(app, 'owner@img.dev', 'Owner', 'owner');
    const wsId = owner.memberships[0]?.workspaceId ?? '';

    await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/keys`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        provider: 'openrouter',
        scope: 'personal',
        storageMode: 'server_vault',
        label: 'OR Personal',
        apiKey: 'sk-or-v1-PERSONALKEY1234',
      },
    });

    // Check models catalog includes OpenRouter multi-brand + image models
    const modelsRes = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsId}/ai/models`,
      headers: {
        authorization: `Bearer ${owner.accessToken}`,
        'x-local-providers': 'openai',
      },
    });
    expect(modelsRes.statusCode).toBe(200);
    const catalog = modelsRes.json() as WorkspaceModelsResponse;
    const orEntry = catalog.providers.find((p) => p.provider === 'openrouter');
    const openaiEntry = catalog.providers.find((p) => p.provider === 'openai');
    expect(orEntry?.activeSource).toBe('personal_vault');
    expect(openaiEntry?.activeSource).toBe('local_keychain');
    const brands = new Set(catalog.availableModels.map((m) => m.brand));
    expect(brands.has('OpenAI')).toBe(true);
    expect(brands.has('Anthropic')).toBe(true);
    expect(brands.has('Google')).toBe(true);
    expect(brands.has('DeepSeek')).toBe(true);
    expect(brands.has('Moonshot')).toBe(true);
    expect(catalog.imageModels.length).toBeGreaterThanOrEqual(3);

    // Block secret inside image prompt -> 400
    const secretInPrompt = ['sk', '-live-', '1234567890abcdefghijklmnop'].join('');
    const blockedImg = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/ai/images`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: { prompt: `Render key ${secretInPrompt}` },
    });
    expect(blockedImg.statusCode).toBe(400);

    // 429 readable error from provider
    const quotaImg = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/ai/images`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: { prompt: 'QUOTA_IMG minimal logo' },
    });
    expect(quotaImg.statusCode).toBe(429);
    expect(quotaImg.json().statusLabel).toBe('429 Sin cuota');

    // Successful image generation via OpenRouter -> recorded in metrics
    const okImg = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/ai/images`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: { prompt: 'Icono minimalista blanco y azul estilo Quetzalcóatl' },
    });
    expect(okImg.statusCode).toBe(201);
    expect(okImg.json().image.provider).toBe('openrouter');
    expect(okImg.json().image.source).toBe('personal_vault');
    expect(okImg.json().image.dataUrl).toContain('data:image/png;base64,');

    // Metrics reflects recorded usage
    const metricsRes = await app.inject({
      method: 'GET',
      url: `/api/workspaces/${wsId}/metrics`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(metricsRes.statusCode).toBe(200);
    const orUsage = (
      metricsRes.json().metrics.providerUsage as Array<{
        provider: string;
        requests: number;
        tokens: number;
      }>
    ).find((p) => p.provider === 'openrouter');
    expect(orUsage?.requests).toBe(1);
    expect(orUsage?.tokens).toBeGreaterThan(1000);

    // Image generation via OpenAI using local_keychain precedence
    const okOpenAi = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/ai/images`,
      headers: {
        authorization: `Bearer ${owner.accessToken}`,
        'x-local-provider-key': 'sk-openai-LOCALKEYCHAIN123',
      },
      payload: {
        provider: 'openai',
        modelId: 'gpt-image-1',
        prompt: 'Diagrama limpio de arquitectura',
      },
    });
    expect(okOpenAi.statusCode).toBe(201);
    expect(okOpenAi.json().image.source).toBe('local_keychain');
    expect(okOpenAi.json().image.revisedPrompt).toBe('OpenAI refined');

    await app.close();
  });
});
