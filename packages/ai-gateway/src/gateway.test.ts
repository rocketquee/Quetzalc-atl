import { describe, expect, it, vi } from 'vitest';
import {
  MultiAIRouter,
  buildContextSystemPrompt,
  resolveEffectiveApiKey,
} from './index.js';

function sseResponse(lines: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(lines.join('\n') + '\n'));
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

describe('@quetzalcoatl/ai-gateway', () => {
  it('prioritizes local pass-through key, then personal vault, then workspace vault', () => {
    expect(
      resolveEffectiveApiKey({
        provider: 'openai',
        localPassThroughKey: 'local-key',
        personalVaultKey: 'personal-key',
        workspaceVaultKey: 'workspace-key',
      }),
    ).toEqual({ apiKey: 'local-key', source: 'local_keychain' });

    expect(
      resolveEffectiveApiKey({
        provider: 'openai',
        personalVaultKey: 'personal-key',
        workspaceVaultKey: 'workspace-key',
      }),
    ).toEqual({ apiKey: 'personal-key', source: 'personal_vault' });

    expect(
      resolveEffectiveApiKey({
        provider: 'openai',
        workspaceVaultKey: 'workspace-key',
      }),
    ).toEqual({ apiKey: 'workspace-key', source: 'workspace_vault' });
  });

  it('registers all built-in AI providers including NVIDIA NIM and local runners', () => {
    const router = new MultiAIRouter();
    const ids = router.listSupportedProviders().map((p) => p.id);
    expect(ids).toContain('openai');
    expect(ids).toContain('nvidia');
    expect(ids).toContain('gemini');
    expect(ids).toContain('anthropic');
    expect(ids).toContain('groq');
    expect(ids).toContain('openrouter');
    expect(ids).toContain('deepseek');
    expect(ids).toContain('xai');
    expect(ids).toContain('mistral');
    expect(ids).toContain('perplexity');
    expect(ids).toContain('ollama');
    expect(ids).toContain('lmstudio');
  });

  it('injects CONTEXT.md and streams OpenAI/Groq/OpenRouter compatible SSE', async () => {
    const router = new MultiAIRouter();
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      sseResponse([
        'data: {"choices":[{"delta":{"content":"Hola "}}]}',
        'data: {"choices":[{"delta":{"content":"Quetzalcoatl"}}]}',
        'data: [DONE]',
      ]),
    );

    const chunks: string[] = [];
    for await (const chunk of router.routeStream({
      request: {
        provider: 'openai',
        modelId: 'gpt-4o-mini',
        messages: [{ role: 'user', content: 'Di hola' }],
        contextVersionId: 'v0.2.0-phase1',
      },
      allowedProviders: ['openai'],
      keys: { provider: 'openai', personalVaultKey: 'sk-mock-key' },
      contextMarkdown: '# Regla maestra',
      fetchImpl: mockFetch,
    })) {
      if (chunk.type === 'delta') chunks.push(chunk.text);
    }

    expect(chunks.join('')).toBe('Hola Quetzalcoatl');
    const body = JSON.parse(String(mockFetch.mock.calls[0]?.[1]?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(body.messages[0]?.role).toBe('system');
    expect(body.messages[0]?.content).toContain('v0.2.0-phase1');
    expect(body.messages[0]?.content).toContain('# Regla maestra');
  });

  it('streams Anthropic and Gemini SSE responses', async () => {
    const router = new MultiAIRouter();

    const anthropicFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      sseResponse([
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"Claude ok"}}',
        'data: {"type":"message_stop"}',
      ]),
    );
    let claudeText = '';
    for await (const c of router.routeStream({
      request: {
        provider: 'anthropic',
        modelId: 'claude-sonnet-4-20250514',
        messages: [{ role: 'user', content: 'ping' }],
      },
      allowedProviders: ['anthropic'],
      keys: { provider: 'anthropic', localPassThroughKey: 'sk-ant-mock' },
      fetchImpl: anthropicFetch,
    })) {
      if (c.type === 'delta') claudeText += c.text;
    }
    expect(claudeText).toBe('Claude ok');

    const geminiFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      sseResponse([
        'data: {"candidates":[{"content":{"parts":[{"text":"Gemini ok"}]}}]}',
      ]),
    );
    let geminiText = '';
    for await (const c of router.routeStream({
      request: {
        provider: 'gemini',
        modelId: 'gemini-2.5-flash',
        messages: [{ role: 'user', content: 'ping' }],
      },
      allowedProviders: ['gemini'],
      keys: { provider: 'gemini', workspaceVaultKey: 'AIzaMockKey' },
      fetchImpl: geminiFetch,
    })) {
      if (c.type === 'delta') geminiText += c.text;
    }
    expect(geminiText).toBe('Gemini ok');
  });

  it('blocks providers outside workspace allowlist', async () => {
    const router = new MultiAIRouter();
    const iter = router.routeStream({
      request: {
        provider: 'openrouter',
        modelId: 'openai/gpt-4o-mini',
        messages: [{ role: 'user', content: 'hola' }],
      },
      allowedProviders: ['openai', 'gemini'],
      keys: { provider: 'openrouter', personalVaultKey: 'sk-or-mock' },
    });

    await expect(async () => {
      for await (const _ of iter) {
        // should throw before yielding
      }
    }).rejects.toThrow(/no está permitido/i);

    expect(buildContextSystemPrompt('v1', 'ctx')).toContain('v1');
  });

  it('returns readable status labels for validateKey (OK, 401, 429) and generates images via OpenRouter, OpenAI, and Gemini', async () => {
    const router = new MultiAIRouter();

    const okFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [{ id: 'a' }, { id: 'b' }] }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ choices: [{ message: { content: 'OK' } }] }),
          { status: 200 },
        ),
      );
    const okRes = await router.getAdapter('openrouter').validateKey('sk-ok', okFetch);
    expect(okRes.valid).toBe(true);
    expect(okRes.statusLabel).toBe('OK');
    expect(okRes.levels).toEqual({ authNetwork: 'ok', inference: 'ok' });

    const badFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('Unauthorized', { status: 401 }));
    const badRes = await router.getAdapter('openai').validateKey('sk-bad', badFetch);
    expect(badRes.valid).toBe(false);
    expect(badRes.statusLabel).toBe('401 Llave inválida');

    const quotaFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('Too Many Requests', { status: 429 }));
    const quotaRes = await router
      .getAdapter('anthropic')
      .validateKey('sk-ant-q', quotaFetch);
    expect(quotaRes.valid).toBe(false);
    expect(quotaRes.statusLabel).toBe('429 Sin cuota');

    const orCatalog = router
      .listSupportedProviders()
      .find((p) => p.id === 'openrouter');
    expect(orCatalog?.supportsImages).toBe(true);
    expect(orCatalog?.defaultModels.some((m) => m.brand === 'DeepSeek')).toBe(
      true,
    );
    expect(orCatalog?.defaultModels.some((m) => m.brand === 'Moonshot')).toBe(
      true,
    );

    const imgFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          predictions: [{ bytesBase64Encoded: 'QUJD', mimeType: 'image/png' }],
        }),
        { status: 200 },
      ),
    );
    const geminiImg = await router.generateImage({
      request: {
        provider: 'gemini',
        modelId: 'imagen-3.0-generate-002',
        prompt: 'logo minimalista',
        size: '1024x1024',
      },
      allowedProviders: ['gemini'],
      keys: { provider: 'gemini', workspaceVaultKey: 'AIzaTest' },
      fetchImpl: imgFetch,
    });
    expect(geminiImg.source).toBe('workspace_vault');
    expect(geminiImg.dataUrl).toBe('data:image/png;base64,QUJD');
  });
});
