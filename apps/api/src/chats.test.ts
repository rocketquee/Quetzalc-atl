import { describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type {
  AuthSessionResponse,
  ListChatMessagesResponse,
  ListChatsResponse,
  MetricsTimeseriesResponse,
  SendChatMessageResponse,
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

function buildSseResponse(text: string, promptTokens = 40, completionTokens = 18) {
  const chunks = [
    `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`,
    `data: ${JSON.stringify({
      choices: [],
      usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens },
    })}\n\n`,
    'data: [DONE]\n\n',
  ];
  return new Response(chunks.join(''), {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

describe('Master & Personal persistent chats API', () => {
  it('auto-creates master chat, strictly isolates personal chats, and enforces RBAC on master reset', async () => {
    const store = new InMemoryDataStore();
    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });
    const { app } = await buildApp({ config, store, enablePgBoss: false });

    const owner = await loginAs(app, 'owner@chats.dev', 'Ana Owner', 'owner');
    const member = await loginAs(app, 'member@chats.dev', 'Luis Member', 'member');
    const wsId = owner.memberships[0]?.workspaceId ?? '';
    await store.ensureMembership({
      workspaceId: wsId,
      userId: member.user.id,
      role: 'member',
    });

    // Owner fetches chats -> master auto-created
    const ownerChatsRes = await app.inject({
      method: 'GET',
      url: `/api/chats?workspaceId=${wsId}`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(ownerChatsRes.statusCode).toBe(200);
    const ownerChats = ownerChatsRes.json() as ListChatsResponse;
    expect(ownerChats.master.scope).toBe('master');
    expect(ownerChats.master.ownerUserId).toBeNull();
    expect(ownerChats.personal).toHaveLength(0);

    // Owner creates a private chat
    const createPrivateRes = await app.inject({
      method: 'POST',
      url: '/api/chats',
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        workspaceId: wsId,
        scope: 'personal',
        title: 'Notas privadas',
        provider: 'openai',
        model: 'gpt-4o-mini',
      },
    });
    expect(createPrivateRes.statusCode).toBe(201);
    const privateThreadId = (createPrivateRes.json() as { thread: { id: string } })
      .thread.id;

    // Member sees same master chat, zero of owner's private chats
    const memberChatsRes = await app.inject({
      method: 'GET',
      url: `/api/chats?workspaceId=${wsId}`,
      headers: { authorization: `Bearer ${member.accessToken}` },
    });
    expect(memberChatsRes.statusCode).toBe(200);
    const memberChats = memberChatsRes.json() as ListChatsResponse;
    expect(memberChats.master.id).toBe(ownerChats.master.id);
    expect(memberChats.personal).toHaveLength(0);

    // Member cannot read, write, rename, or delete owner's private chat
    const readRes = await app.inject({
      method: 'GET',
      url: `/api/chats/${privateThreadId}/messages`,
      headers: { authorization: `Bearer ${member.accessToken}` },
    });
    expect(readRes.statusCode).toBe(403);

    const writeRes = await app.inject({
      method: 'POST',
      url: `/api/chats/${privateThreadId}/messages`,
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: { content: 'Intento intrusivo' },
    });
    expect(writeRes.statusCode).toBe(403);

    const delRes = await app.inject({
      method: 'DELETE',
      url: `/api/chats/${privateThreadId}`,
      headers: { authorization: `Bearer ${member.accessToken}` },
    });
    expect(delRes.statusCode).toBe(403);

    // Member cannot reset master chat
    const resetRes = await app.inject({
      method: 'POST',
      url: '/api/chats',
      headers: { authorization: `Bearer ${member.accessToken}` },
      payload: { workspaceId: wsId, scope: 'master', resetMaster: true },
    });
    expect(resetRes.statusCode).toBe(403);

    // Cannot delete master chat
    const deleteMasterRes = await app.inject({
      method: 'DELETE',
      url: `/api/chats/${ownerChats.master.id}`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(deleteMasterRes.statusCode).toBe(400);

    // Owner deletes own private chat
    const ownerDelRes = await app.inject({
      method: 'DELETE',
      url: `/api/chats/${privateThreadId}`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(ownerDelRes.statusCode).toBe(200);
  });

  it('returns 422 MISSING_BYOK_KEY without a configured key and executes real gateway SSE + usage_ledger when configured', async () => {
    const store = new InMemoryDataStore();
    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });

    let capturedBody = '';
    const mockFetch = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      capturedBody = String(init?.body ?? '');
      return buildSseResponse('Respuesta real desde **ai-gateway**.', 55, 22);
    });

    const { app, cipher } = await buildApp({
      config,
      store,
      aiFetch: mockFetch as unknown as typeof fetch,
      enablePgBoss: false,
    });

    const owner = await loginAs(app, 'team@chats.dev', 'Sofia Equipo', 'owner');
    const wsId = owner.memberships[0]?.workspaceId ?? '';

    const chatsRes = await app.inject({
      method: 'GET',
      url: `/api/chats?workspaceId=${wsId}`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    const masterId = (chatsRes.json() as ListChatsResponse).master.id;

    // Without BYOK key -> 422 MISSING_BYOK_KEY
    const missingKeyRes = await app.inject({
      method: 'POST',
      url: `/api/chats/${masterId}/messages`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        content: '¿Cuál es el contexto del proyecto?',
        provider: 'openai',
        model: 'gpt-4o-mini',
      },
    });
    expect(missingKeyRes.statusCode).toBe(422);
    expect(missingKeyRes.json().code).toBe('MISSING_BYOK_KEY');

    // Store encrypted workspace credential
    const sampleCredential = ['demo', 'cred', 'openai', '0000'].join('-');
    const envelope = await cipher.encryptSecret(sampleCredential);
    await store.createProviderKey({
      workspaceId: wsId,
      ownerUserId: owner.user.id,
      provider: 'openai',
      scope: 'workspace',
      storageMode: 'server_vault',
      label: 'Workspace OpenAI',
      maskedPreview: '****0000',
      envelope,
    });

    const sendRes = await app.inject({
      method: 'POST',
      url: `/api/chats/${masterId}/messages`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        content: 'Resume las reglas principales del repositorio',
        provider: 'openai',
        model: 'gpt-4o-mini',
      },
    });
    expect(sendRes.statusCode).toBe(201);
    const sendBody = sendRes.json() as SendChatMessageResponse;
    expect(sendBody.userMessage.authorName).toBe('Sofia Equipo');
    expect(sendBody.assistantMessage.content).toContain('Respuesta real');
    expect(sendBody.usage.tokensIn).toBe(55);
    expect(sendBody.usage.tokensOut).toBe(22);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    // Master mode automatically injects CONTEXT.md
    expect(capturedBody).toContain('CONTEXT.md');

    // Messages persisted and readable via GET /api/chats/:id/messages
    const listMsgsRes = await app.inject({
      method: 'GET',
      url: `/api/chats/${masterId}/messages?limit=10`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(listMsgsRes.statusCode).toBe(200);
    const listMsgs = listMsgsRes.json() as ListChatMessagesResponse;
    expect(listMsgs.messages).toHaveLength(2);
    expect(listMsgs.messages[0]?.role).toBe('user');
    expect(listMsgs.messages[1]?.role).toBe('assistant');

    // Usage recorded in usage_ledger -> reflected in /api/metrics/timeseries
    const tsRes = await app.inject({
      method: 'GET',
      url: `/api/metrics/timeseries?days=7&workspaceId=${wsId}`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect(tsRes.statusCode).toBe(200);
    const ts = tsRes.json() as MetricsTimeseriesResponse;
    expect(ts.totals.usageRequests).toBe(1);
    expect(ts.totals.tokens).toBe(77);

    // Owner can reset master chat
    const resetRes = await app.inject({
      method: 'POST',
      url: '/api/chats',
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: { workspaceId: wsId, scope: 'master', resetMaster: true },
    });
    expect(resetRes.statusCode).toBe(200);

    const afterResetRes = await app.inject({
      method: 'GET',
      url: `/api/chats/${masterId}/messages`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    expect((afterResetRes.json() as ListChatMessagesResponse).messages).toHaveLength(0);
  });

  it('returns clear HTTP 410 for retired NVIDIA model and succeeds in Master/Individual chats with Gemini + fallback when context fails', async () => {
    const store = new InMemoryDataStore();
    const config = loadConfig({ NODE_ENV: 'test', ALLOW_DEV_AUTH: 'true' });

    const seenUrls: string[] = [];
    const seenBodies: string[] = [];
    const mockFetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      seenUrls.push(url);
      seenBodies.push(String(init?.body ?? ''));
      if (url.includes('integrate.api.nvidia.com')) {
        const body = String(init?.body ?? '');
        if (body.includes('retired-model-slug')) {
          return new Response(
            JSON.stringify({ detail: 'Model has reached end of life' }),
            { status: 410, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return buildSseResponse('Respuesta NVIDIA activa.', 20, 10);
      }
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            new TextEncoder().encode(
              'data: {"candidates":[{"content":{"parts":[{"text":"Respuesta Gemini OK"}]}}]}\n\n',
            ),
          );
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      });
    });

    const { app, cipher } = await buildApp({
      config,
      store,
      aiFetch: mockFetch as unknown as typeof fetch,
      enablePgBoss: false,
    });

    const owner = await loginAs(app, 'audit@chats.dev', 'Equipo Audit', 'owner');
    const wsId = owner.memberships[0]?.workspaceId ?? '';

    await store.createProviderKey({
      workspaceId: wsId,
      ownerUserId: owner.user.id,
      provider: 'nvidia',
      scope: 'personal',
      storageMode: 'server_vault',
      label: 'NVIDIA Test',
      maskedPreview: 'nvapi-...0000',
      envelope: await cipher.encryptSecret(['nvapi-', 'audit', '00001111'].join('')),
    });
    await store.createProviderKey({
      workspaceId: wsId,
      ownerUserId: owner.user.id,
      provider: 'gemini',
      scope: 'personal',
      storageMode: 'server_vault',
      label: 'Gemini Test',
      maskedPreview: 'AIza...0000',
      envelope: await cipher.encryptSecret(['AIza', 'AuditTest', '00001111'].join('')),
    });

    const chatsRes = await app.inject({
      method: 'GET',
      url: `/api/chats?workspaceId=${wsId}`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
    });
    const masterId = (chatsRes.json() as ListChatsResponse).master.id;

    // 1. NVIDIA 410 -> clear Spanish error with provider, modelId, errorCode GONE_410
    const goneRes = await app.inject({
      method: 'POST',
      url: `/api/chats/${masterId}/messages`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        content: 'Prueba modelo retirado',
        provider: 'nvidia',
        model: 'retired-model-slug',
      },
    });
    expect(goneRes.statusCode).toBe(410);
    const goneJson = goneRes.json();
    expect(goneJson.errorCode).toBe('GONE_410');
    expect(goneJson.provider).toBe('nvidia');
    expect(goneJson.modelId).toBe('retired-model-slug');
    expect(goneJson.error).toMatch(/retirado/i);

    // 2. Chat Maestro with Gemini when getActiveContext throws MUST still succeed + normalize consecutive user turns
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ctxSpy = vi
      .spyOn(store, 'getActiveContext')
      .mockRejectedValueOnce(new Error('DB context timeout'));
    try {
      const geminiMasterRes = await app.inject({
        method: 'POST',
        url: `/api/chats/${masterId}/messages`,
        headers: { authorization: `Bearer ${owner.accessToken}` },
        payload: {
          content: 'Segundo mensaje consecutivo en maestro',
          provider: 'gemini',
          model: 'models/gemini-2.5-flash',
        },
      });
      expect(geminiMasterRes.statusCode).toBe(201);
      expect(geminiMasterRes.json().assistantMessage.content).toBe(
        'Respuesta Gemini OK',
      );
      const lastUrl = seenUrls[seenUrls.length - 1] ?? '';
      expect(lastUrl).toContain('/models/gemini-2.5-flash:streamGenerateContent?alt=sse');
      expect(lastUrl).not.toContain('models/models/');
      // Previous failed NVIDIA user turn + current user turn merged into 1 user content block
      const lastBody = JSON.parse(seenBodies[seenBodies.length - 1] ?? '{}') as {
        contents: Array<{ role: string }>;
      };
      expect(lastBody.contents).toHaveLength(1);
    } finally {
      ctxSpy.mockRestore();
      warnSpy.mockRestore();
    }

    // 3. Individual chat with active NVIDIA model succeeds
    const personalCreate = await app.inject({
      method: 'POST',
      url: '/api/chats',
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        workspaceId: wsId,
        scope: 'personal',
        provider: 'nvidia',
        model: 'meta/llama-3.3-70b-instruct',
      },
    });
    const personalId = personalCreate.json().thread.id;
    const nvidiaOkRes = await app.inject({
      method: 'POST',
      url: `/api/chats/${personalId}/messages`,
      headers: { authorization: `Bearer ${owner.accessToken}` },
      payload: {
        content: 'Hola NVIDIA',
        provider: 'nvidia',
        model: 'meta/llama-3.3-70b-instruct',
      },
    });
    expect(nvidiaOkRes.statusCode).toBe(201);
    expect(nvidiaOkRes.json().assistantMessage.content).toBe(
      'Respuesta NVIDIA activa.',
    );
  });
});
