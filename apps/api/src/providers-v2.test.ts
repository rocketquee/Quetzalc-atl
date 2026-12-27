import { describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { AuthSessionResponse } from '@quetzalcoatl/contracts';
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

describe('Unified BYOK providers v2: NVIDIA NIM, Custom Providers, SSRF, Sync, and 2-level diagnostics', () => {
  it('supports NVIDIA NIM key masking, 2-level diagnostics, and model sync without leaking secrets', async () => {
    const fakeNvKey = ['nvapi-', 'A'.repeat(18), '9f2a'].join('');
    const mockFetch = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/models')) {
        return new Response(
          JSON.stringify({
            data: [
              { id: 'meta/llama-3.3-70b-instruct' },
              { id: 'deepseek-ai/deepseek-r1' },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'OK' } }] }),
        { status: 200 },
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

    const owner = await loginAs(app, 'owner@nv.dev', 'Owner', 'owner');
    const wsId = owner.memberships[0]?.workspaceId ?? '';

    const createKeyRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/keys`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        provider: 'nvidia',
        scope: 'personal',
        storageMode: 'server_vault',
        label: 'NVIDIA Test',
        apiKey: fakeNvKey,
      },
    });
    expect(createKeyRes.statusCode).toBe(201);
    expect(createKeyRes.json().key.maskedPreview).toBe('nvapi-...9f2a');
    expect(createKeyRes.body).not.toContain(fakeNvKey);

    const testRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/ai/keys/test`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        provider: 'nvidia',
        modelId: 'meta/llama-3.3-70b-instruct',
      },
    });
    expect(testRes.statusCode).toBe(200);
    expect(testRes.json().validation.valid).toBe(true);
    expect(testRes.json().validation.levels).toEqual({
      authNetwork: 'ok',
      inference: 'ok',
    });
    expect(testRes.body).not.toContain(fakeNvKey);

    const syncRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/ai/models/sync`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: { provider: 'nvidia' },
    });
    expect(syncRes.statusCode).toBe(200);
    expect(syncRes.json().count).toBe(2);
    expect(syncRes.body).not.toContain(fakeNvKey);
  });

  it('enforces SSRF protection, RBAC, and safe chat history retention on custom provider deletion', async () => {
    const fakeCustomKey = ['tg_', 'Z'.repeat(18), '4411'].join('');
    const mockFetch = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith('/models')) {
        return new Response(
          JSON.stringify({ data: [{ id: 'together/llama-3.3' }] }),
          { status: 200 },
        );
      }
      return new Response(
        'data: {"choices":[{"delta":{"content":"Hola desde custom"}}]}\ndata: [DONE]\n',
        { status: 200, headers: { 'Content-Type': 'text/event-stream' } },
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

    const owner = await loginAs(app, 'owner@cust.dev', 'Owner', 'owner');
    const member = await loginAs(app, 'member@cust.dev', 'Member', 'member');
    const wsId = owner.memberships[0]?.workspaceId ?? '';

    // Block cloud metadata SSRF
    const ssrfRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/ai/custom-providers`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        name: 'Bad Meta',
        protocol: 'openai-compatible',
        baseUrl: 'http://169.254.169.254/latest/meta-data',
        defaultModel: 'evil-model',
      },
    });
    expect(ssrfRes.statusCode).toBe(400);
    expect(ssrfRes.json().code).toBe('SSRF_BLOCKED');

    // Member cannot create workspace-scoped custom provider
    const rbacRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/ai/custom-providers`,
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: {
        name: 'Shared Provider',
        protocol: 'openai-compatible',
        baseUrl: 'https://api.together.xyz/v1',
        defaultModel: 'together/llama-3.3',
        scope: 'workspace',
      },
    });
    expect(rbacRes.statusCode).toBe(403);

    // Owner creates custom provider with trailing slashes & forbidden Host header
    const createRes = await app.inject({
      method: 'POST',
      url: `/api/workspaces/${wsId}/ai/custom-providers`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        name: 'Together AI',
        protocol: 'openai-compatible',
        baseUrl: 'https://api.together.xyz//v1///',
        defaultModel: 'together/llama-3.3',
        scope: 'workspace',
        apiKey: fakeCustomKey,
        extraHeaders: { Host: 'spoof.local', 'X-App': 'Quetzal' },
      },
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json().provider as {
      providerId: string;
      baseUrl: string;
      extraHeaders: Record<string, string>;
      maskedPreview: string;
    };
    expect(created.baseUrl).toBe('https://api.together.xyz/v1');
    expect(created.extraHeaders).toEqual({ 'X-App': 'Quetzal' });
    expect(createRes.body).not.toContain(fakeCustomKey);

    // Create chat thread using custom provider and send message
    const chatRes = await app.inject({
      method: 'POST',
      url: '/api/chats',
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        workspaceId: wsId,
        scope: 'personal',
        title: 'Prueba custom',
        provider: created.providerId,
        model: 'together/llama-3.3',
      },
    });
    expect(chatRes.statusCode).toBe(201);
    const threadId = chatRes.json().thread.id as string;

    const msgRes = await app.inject({
      method: 'POST',
      url: `/api/chats/${threadId}/messages`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: { content: 'Hola' },
    });
    expect(msgRes.statusCode).toBe(201);
    expect(msgRes.json().assistantMessage.content).toBe('Hola desde custom');

    // Delete custom provider -> old messages stay readable, new sends return 422 gracefully
    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/workspaces/${wsId}/ai/custom-providers/${encodeURIComponent(created.providerId)}`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(delRes.statusCode).toBe(200);

    const historyRes = await app.inject({
      method: 'GET',
      url: `/api/chats/${threadId}/messages`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(historyRes.statusCode).toBe(200);
    expect(historyRes.json().messages.length).toBe(2);

    const sendAfterDel = await app.inject({
      method: 'POST',
      url: `/api/chats/${threadId}/messages`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: { content: 'Nuevo intento' },
    });
    expect(sendAfterDel.statusCode).toBe(422);
    expect(sendAfterDel.json().code).toBe('CUSTOM_PROVIDER_DELETED');
  });
});
