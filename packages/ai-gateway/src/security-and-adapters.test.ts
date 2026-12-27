import { describe, expect, it, vi } from 'vitest';
import {
  classifyNetworkError,
  classifyProviderHttpStatus,
  createAdapterFromDefinition,
  MultiAIRouter,
  normalizeBaseUrl,
  normalizeGeminiModelId,
  normalizeTurnSequence,
  rankAndFilterModels,
  sanitizeCustomHeaders,
  SsrfBlockedError,
  stripThinkTags,
  ThinkTagStreamFilter,
  usesMaxCompletionTokens,
  validateProviderBaseUrl,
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

describe('URL normalization, SSRF guard, and header sanitization', () => {
  it('normalizes trailing slashes and duplicate path slashes', () => {
    expect(normalizeBaseUrl('  https://integrate.api.nvidia.com//v1///  ')).toBe(
      'https://integrate.api.nvidia.com/v1',
    );
    expect(normalizeBaseUrl('http://localhost:11434///')).toBe(
      'http://localhost:11434',
    );
  });

  it('allows valid HTTPS public URLs and local loopback HTTP URLs', () => {
    expect(validateProviderBaseUrl('https://integrate.api.nvidia.com/v1/')).toBe(
      'https://integrate.api.nvidia.com/v1',
    );
    expect(validateProviderBaseUrl('http://localhost:11434/')).toBe(
      'http://localhost:11434',
    );
    expect(validateProviderBaseUrl('http://127.0.0.1:1234/v1/')).toBe(
      'http://127.0.0.1:1234/v1',
    );
  });

  it('blocks SSRF metadata endpoints, private ranges, remote HTTP, credentials, and bad schemes', () => {
    const blockedUrls = [
      'http://169.254.169.254/latest/meta-data',
      'https://169.254.169.254/latest/meta-data',
      'https://metadata.google.internal/computeMetadata/v1',
      'https://10.0.0.5/v1',
      'https://172.16.0.10/v1',
      'https://192.168.1.25/v1',
      'http://api.openai.com/v1',
      'file:///etc/passwd',
      'https://user:pass@api.example.com/v1',
      'https://0.0.0.0/v1',
    ];
    for (const url of blockedUrls) {
      expect(() => validateProviderBaseUrl(url), `expected blocked: ${url}`).toThrow(
        SsrfBlockedError,
      );
    }
  });

  it('strips forbidden Host/Content-Length headers and rejects CRLF injection', () => {
    const sanitized = sanitizeCustomHeaders({
      Host: 'evil.example',
      'Content-Length': '999',
      'X-Custom-Tenant': 'quetzal',
    });
    expect(sanitized).toEqual({ 'X-Custom-Tenant': 'quetzal' });
    expect(() =>
      sanitizeCustomHeaders({ 'X-Bad': 'ok\r\nInjected: yes' }),
    ).toThrow(SsrfBlockedError);
  });
});

describe('HTTP & network error classification', () => {
  it('maps 401, 402, 429, 403, 404, 5xx, timeout, and network errors to Spanish actionable labels', () => {
    expect(classifyProviderHttpStatus(401, 'NVIDIA NIM').code).toBe('AUTH_401');
    expect(classifyProviderHttpStatus(402, 'NVIDIA NIM').code).toBe('BILLING_402');
    expect(classifyProviderHttpStatus(429, 'NVIDIA NIM').code).toBe('QUOTA_429');
    expect(classifyProviderHttpStatus(403, 'NVIDIA NIM').code).toBe('FORBIDDEN_403');
    expect(classifyProviderHttpStatus(404, 'NVIDIA NIM').code).toBe('NOT_FOUND_404');
    expect(classifyProviderHttpStatus(503, 'NVIDIA NIM').code).toBe('SERVER_5XX');

    const abortErr = new DOMException('aborted', 'AbortError');
    expect(classifyNetworkError(abortErr, 'NVIDIA NIM', 15_000).code).toBe(
      'TIMEOUT',
    );
    expect(classifyNetworkError(new TypeError('fetch failed'), 'NVIDIA NIM', 15_000).code).toBe(
      'NETWORK',
    );
  });
});

describe('NVIDIA NIM, reasoning extraction, token normalization, and Ollama adapter', () => {
  it('uses max_completion_tokens for o3/gpt-5 models and max_tokens otherwise', () => {
    expect(usesMaxCompletionTokens('o3-mini')).toBe(true);
    expect(usesMaxCompletionTokens('openai/o1-preview')).toBe(true);
    expect(usesMaxCompletionTokens('gpt-5')).toBe(true);
    expect(usesMaxCompletionTokens('meta/llama-3.3-70b-instruct')).toBe(false);
    expect(usesMaxCompletionTokens('gpt-4o-mini')).toBe(false);
  });

  it('splits reasoning_content and <think> tags cleanly during streaming', async () => {
    expect(stripThinkTags('<think>razonamiento</think>OK')).toEqual({
      content: 'OK',
      reasoning: 'razonamiento',
    });

    const filter = new ThinkTagStreamFilter();
    const p1 = filter.push('<thi');
    const p2 = filter.push('nk>pensando');
    const p3 = filter.push('</think>Respuesta final');
    const tail = filter.flush();
    expect(p1.content + p2.content + p3.content + tail.content).toBe(
      'Respuesta final',
    );
    expect(p1.reasoning + p2.reasoning + p3.reasoning + tail.reasoning).toBe(
      'pensando',
    );

    const router = new MultiAIRouter();
    const nvidia = router.getAdapter('nvidia');
    expect(nvidia.baseUrl).toBe('https://integrate.api.nvidia.com/v1');
    expect(nvidia.defaultModels.map((m) => m.id)).toContain(
      'deepseek-ai/deepseek-r1',
    );

    const mockFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      sseResponse([
        'data: {"choices":[{"delta":{"reasoning_content":"Paso 1. "}}]}',
        'data: {"choices":[{"delta":{"content":"<think>Paso 2.</think>Hola NVIDIA"}}]}',
        'data: [DONE]',
      ]),
    );

    let answer = '';
    let reasoning = '';
    for await (const chunk of router.routeStream({
      request: {
        provider: 'nvidia',
        modelId: 'deepseek-ai/deepseek-r1',
        messages: [{ role: 'user', content: 'ping' }],
      },
      allowedProviders: ['nvidia'],
      keys: { provider: 'nvidia', personalVaultKey: ['nvapi-', 'test', 'key'].join('') },
      fetchImpl: mockFetch,
    })) {
      if (chunk.type === 'delta') answer += chunk.text;
      if (chunk.type === 'reasoning') reasoning += chunk.text;
    }
    expect(answer).toBe('Hola NVIDIA');
    expect(reasoning).toContain('Paso 1.');
    expect(reasoning).toContain('Paso 2.');
  });

  it('runs 2-level validateKey diagnostics and catches Level 2 404 model error', async () => {
    const router = new MultiAIRouter();
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ data: [{ id: 'meta/llama-3.3-70b-instruct' }] }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(new Response('Not found', { status: 404 }))
      .mockResolvedValueOnce(new Response('Not found', { status: 404 }));

    const result = await router
      .getAdapter('nvidia')
      .validateKey(['nvapi-', 'mock', 'key'].join(''), mockFetch, {
        modelId: 'modelo-inexistente',
      });

    expect(result.valid).toBe(false);
    expect(result.errorCode).toBe('NOT_FOUND_404');
    expect(result.levels).toEqual({ authNetwork: 'ok', inference: 'failed' });
  });

  it('supports Ollama adapter with no API key required', async () => {
    const ollama = createAdapterFromDefinition({
      id: 'ollama',
      displayName: 'Ollama',
      protocol: 'ollama',
      baseUrl: 'http://127.0.0.1:11434/',
      requiresApiKey: false,
      capabilities: {
        supportsStreaming: true,
        supportsVision: false,
        supportsTools: false,
        supportsReasoning: true,
      },
      priority: 80,
      defaultModels: [
        {
          id: 'qwen2.5-coder:7b',
          label: 'Qwen 2.5 Coder 7B',
          provider: 'ollama',
          supportsPromptCaching: false,
        },
      ],
    });
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ models: [{ name: 'qwen2.5-coder:7b' }] }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: { content: 'OK' } }), {
          status: 200,
        }),
      );
    const res = await ollama.validateKey('', mockFetch);
    expect(res.valid).toBe(true);
    expect(res.levels).toEqual({ authNetwork: 'ok', inference: 'ok' });
  });
});

describe('Model capability ranking and non-chat noise filtering', () => {
  it('filters out non-chat noise models by default and keeps them when includeAll is true', () => {
    const raw = [
      { id: 'nvidia/nv-embedqa-e5-v5', label: 'NV Embed', modality: 'chat' as const },
      { id: 'meta/llama-guard-3-8b', label: 'Llama Guard', modality: 'chat' as const },
      { id: 'openai/whisper-1', label: 'Whisper', modality: 'chat' as const },
      { id: 'text-embedding-3-large', label: 'Text Embedding', modality: 'chat' as const },
      { id: 'omni-moderation-latest', label: 'Moderation', modality: 'chat' as const },
      { id: 'tts-1', label: 'TTS', modality: 'chat' as const },
      { id: 'dall-e-3', label: 'DALL-E 3', modality: 'image' as const },
      { id: 'meta/llama-3.3-70b-instruct', label: 'Llama 3.3 70B', modality: 'chat' as const },
      { id: 'deepseek-ai/deepseek-r1', label: 'DeepSeek R1', modality: 'chat' as const },
    ];

    const filtered = rankAndFilterModels(raw);
    expect(filtered.totalCount).toBe(9);
    expect(filtered.filteredOutCount).toBe(7);
    expect(filtered.models.map((m) => m.id)).toEqual([
      'deepseek-ai/deepseek-r1',
      'meta/llama-3.3-70b-instruct',
    ]);
    expect(filtered.recommendedModelId).toBe('deepseek-ai/deepseek-r1');

    const all = rankAndFilterModels(raw, { includeAll: true });
    expect(all.totalCount).toBe(9);
    expect(all.filteredOutCount).toBe(0);
    expect(all.models).toHaveLength(9);
    expect(all.recommendedModelId).toBe('deepseek-ai/deepseek-r1');
  });

  it('ranks flagship and reasoning models above balanced and lightweight models across providers', () => {
    // NVIDIA NIM: active newer models rank above demoted llama-3.3-70b-instruct and retired slugs
    const nvidia = rankAndFilterModels([
      { id: 'meta/llama-3.1-8b-instruct', label: '8B', modality: 'chat' as const },
      { id: 'deepseek-ai/deepseek-r1-distill-llama-8b', label: 'R1 Distill 8B', modality: 'chat' as const },
      { id: 'nvidia/llama-3.1-nemotron-70b-instruct', label: 'Nemotron 70B (retired)', modality: 'chat' as const },
      { id: 'nvidia/llama-3.3-nemotron-super-49b-v1', label: 'Nemotron Super 49B', modality: 'chat' as const },
      { id: 'meta/llama-3.3-70b-instruct', label: 'Llama 3.3 70B', modality: 'chat' as const },
      { id: 'meta/llama-4-maverick-17b-128e-instruct', label: 'Llama 4 Maverick', modality: 'chat' as const },
      { id: 'deepseek-ai/deepseek-r1', label: 'DeepSeek R1', modality: 'chat' as const },
      { id: 'nvidia/llama-3.1-nemotron-ultra-253b-v1', label: 'Nemotron Ultra 253B', modality: 'chat' as const },
    ]);
    const nvidiaIds = nvidia.models.map((m) => m.id);
    // Retired nvidia/llama-3.1-nemotron-70b-instruct must be filtered out
    expect(nvidiaIds).not.toContain('nvidia/llama-3.1-nemotron-70b-instruct');
    expect(nvidiaIds[0]).toBe('meta/llama-4-maverick-17b-128e-instruct');
    expect(nvidiaIds.indexOf('deepseek-ai/deepseek-r1')).toBeLessThan(
      nvidiaIds.indexOf('nvidia/llama-3.3-nemotron-super-49b-v1'),
    );
    expect(nvidiaIds.indexOf('nvidia/llama-3.3-nemotron-super-49b-v1')).toBeLessThan(
      nvidiaIds.indexOf('nvidia/llama-3.1-nemotron-ultra-253b-v1'),
    );
    expect(nvidiaIds.indexOf('nvidia/llama-3.1-nemotron-ultra-253b-v1')).toBeLessThan(
      nvidiaIds.indexOf('meta/llama-3.3-70b-instruct'),
    );
    expect(
      nvidiaIds.indexOf('meta/llama-3.3-70b-instruct'),
    ).toBeLessThan(nvidiaIds.indexOf('meta/llama-3.1-8b-instruct'));
    expect(nvidia.recommendedModelId).toBe(nvidiaIds[0]);

    // Gemini: newest 3.x series ALWAYS outranks 2.5 series (including 3.5-flash-lite > 2.5-pro)
    const geminiFiltered = rankAndFilterModels([
      { id: 'gemini-2.0-flash-live-001', label: 'Live', modality: 'multimodal' as const },
      { id: 'gemini-2.5-flash-native-audio', label: 'Audio', modality: 'multimodal' as const },
      { id: 'gemini-2.5-flash-preview-tts', label: 'TTS', modality: 'multimodal' as const },
      { id: 'aqa', label: 'AQA', modality: 'chat' as const },
      { id: 'gemini-1.0-pro', label: '1.0 Pro', modality: 'chat' as const },
      { id: 'gemini-2.5-pro', label: '2.5 Pro', modality: 'multimodal' as const },
      { id: 'gemini-2.5-flash', label: '2.5 Flash', modality: 'multimodal' as const },
      { id: 'gemini-3.5-flash-lite', label: '3.5 Flash Lite', modality: 'multimodal' as const },
      { id: 'gemini-3.8-flash', label: '3.8 Flash', modality: 'multimodal' as const },
    ]);
    expect(geminiFiltered.models.map((m) => m.id)).toEqual([
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
      'gemini-2.5-pro',
      'gemini-2.5-flash',
    ]);

    // OpenAI
    const openai = rankAndFilterModels([
      { id: 'gpt-4.1-nano', label: 'GPT-4.1 nano', modality: 'chat' as const },
      { id: 'gpt-4o-mini', label: 'GPT-4o mini', modality: 'chat' as const },
      { id: 'gpt-4o', label: 'GPT-4o', modality: 'multimodal' as const },
      { id: 'gpt-4.1', label: 'GPT-4.1', modality: 'multimodal' as const },
      { id: 'o3', label: 'o3', modality: 'chat' as const },
      { id: 'gpt-5', label: 'GPT-5', modality: 'multimodal' as const },
    ]);
    expect(openai.models.map((m) => m.id)).toEqual([
      'gpt-5',
      'o3',
      'gpt-4.1',
      'gpt-4o',
      'gpt-4o-mini',
      'gpt-4.1-nano',
    ]);
    expect(openai.recommendedModelId).toBe('gpt-5');

    // Gemini
    const gemini = rankAndFilterModels([
      { id: 'gemini-2.0-flash-lite', label: '2.0 Flash Lite', modality: 'multimodal' as const },
      { id: 'gemini-2.5-flash', label: '2.5 Flash', modality: 'multimodal' as const },
      { id: 'gemini-2.5-pro', label: '2.5 Pro', modality: 'multimodal' as const },
    ]);
    expect(gemini.models.map((m) => m.id)).toEqual([
      'gemini-2.5-pro',
      'gemini-2.5-flash',
      'gemini-2.0-flash-lite',
    ]);
    expect(gemini.recommendedModelId).toBe('gemini-2.5-pro');

    // Anthropic
    const anthropic = rankAndFilterModels([
      { id: 'claude-3-5-haiku-20241022', label: 'Haiku', modality: 'chat' as const },
      { id: 'claude-sonnet-4-20250514', label: 'Sonnet 4', modality: 'chat' as const },
      { id: 'claude-opus-4-20250514', label: 'Opus 4', modality: 'chat' as const },
    ]);
    expect(anthropic.models.map((m) => m.id)).toEqual([
      'claude-opus-4-20250514',
      'claude-sonnet-4-20250514',
      'claude-3-5-haiku-20241022',
    ]);
    expect(anthropic.recommendedModelId).toBe('claude-opus-4-20250514');
  });

  it('classifies HTTP 410 as GONE_410, normalizes Gemini model IDs, and merges consecutive turns', async () => {
    const gone = classifyProviderHttpStatus(410, 'NVIDIA NIM');
    expect(gone.code).toBe('GONE_410');
    expect(gone.statusCode).toBe(410);
    expect(gone.reason).toMatch(/retirado/i);

    expect(normalizeGeminiModelId('models/gemini-2.5-flash')).toBe(
      'gemini-2.5-flash',
    );
    expect(normalizeGeminiModelId('  gemini-2.5-pro ')).toBe('gemini-2.5-pro');

    expect(
      normalizeTurnSequence([
        { role: 'assistant', content: 'orphan' },
        { role: 'user', content: 'hola 1' },
        { role: 'user', content: 'hola 2' },
        { role: 'assistant', content: 'respuesta' },
        { role: 'user', content: '   ' },
        { role: 'user', content: 'hola 3' },
      ]),
    ).toEqual([
      { role: 'user', content: 'hola 1\n\nhola 2' },
      { role: 'assistant', content: 'respuesta' },
      { role: 'user', content: 'hola 3' },
    ]);

    const router = new MultiAIRouter();
    const gemini = router.getAdapter('gemini');
    let capturedUrl = '';
    let capturedBody = '';
    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      capturedUrl = String(input);
      capturedBody = String(init?.body ?? '');
      return sseResponse([
        'data: {"candidates":[{"content":{"parts":[{"text":"Hola Gemini"}]}}]}',
      ]);
    });

    let out = '';
    for await (const chunk of gemini.streamCompletion(
      {
        provider: 'gemini',
        modelId: 'models/gemini-2.5-flash',
        systemPrompt: 'Reglas del workspace',
        messages: [
          { role: 'user', content: 'Pregunta 1' },
          { role: 'user', content: 'Pregunta 2' },
        ],
      },
      ['mock', 'gem', 'key'].join('-'),
      mockFetch,
    )) {
      if (chunk.type === 'delta') out += chunk.text;
    }
    expect(out).toBe('Hola Gemini');
    expect(capturedUrl).toContain('/models/gemini-2.5-flash:streamGenerateContent?alt=sse');
    expect(capturedUrl).not.toContain('models/models/');
    const parsedBody = JSON.parse(capturedBody) as {
      contents: Array<{ role: string; parts: Array<{ text: string }> }>;
      systemInstruction?: unknown;
    };
    expect(parsedBody.contents).toHaveLength(1);
    expect(parsedBody.contents[0]?.parts[0]?.text).toContain('Pregunta 1\n\nPregunta 2');
    expect(parsedBody.systemInstruction).toBeTruthy();

    // Gemma models fold systemPrompt into first user message instead of systemInstruction
    let gemmaBody = '';
    const gemmaFetch = vi.fn<typeof fetch>().mockImplementation(async (_input, init) => {
      gemmaBody = String(init?.body ?? '');
      return sseResponse([
        'data: {"candidates":[{"content":{"parts":[{"text":"OK Gemma"}]}}]}',
      ]);
    });
    for await (const _chunk of gemini.streamCompletion(
      {
        provider: 'gemini',
        modelId: 'models/gemma-3-27b-it',
        systemPrompt: 'Sistema Gemma',
        messages: [{ role: 'user', content: 'Hola' }],
      },
      ['mock', 'gem', 'key'].join('-'),
      gemmaFetch,
    )) {
      // drain
    }
    const parsedGemma = JSON.parse(gemmaBody) as {
      contents: Array<{ parts: Array<{ text: string }> }>;
      systemInstruction?: unknown;
    };
    expect(parsedGemma.systemInstruction).toBeUndefined();
    expect(parsedGemma.contents[0]?.parts[0]?.text).toContain('Sistema Gemma');
  });

  it('auto-recovers in validateKey Level 2 when initial model returns 410 or 404 (max 2 fallback retries)', async () => {
    const router = new MultiAIRouter();

    // NVIDIA 410 -> auto-recovers with next ranked live model
    const nvidiaCalls: string[] = [];
    const nvidiaFetch = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/models')) {
        return new Response(
          JSON.stringify({
            data: [
              { id: 'meta/llama-3.3-70b-instruct' },
              { id: 'deepseek-ai/deepseek-r1' },
              { id: 'nvidia/llama-3.3-nemotron-super-49b-v1' },
            ],
          }),
          { status: 200 },
        );
      }
      const parsed = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
      nvidiaCalls.push(parsed.model ?? '');
      if (parsed.model === 'meta/llama-3.3-70b-instruct') {
        return new Response(JSON.stringify({ detail: 'Model gone' }), { status: 410 });
      }
      return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), {
        status: 200,
      });
    });

    const nvResult = await router
      .getAdapter('nvidia')
      .validateKey(['nvapi-', 'auto', 'recover'].join(''), nvidiaFetch, {
        modelId: 'meta/llama-3.3-70b-instruct',
      });
    expect(nvResult.valid).toBe(true);
    expect(nvResult.fallbackApplied).toBe(true);
    expect(nvResult.testedModelId).toBe('deepseek-ai/deepseek-r1');
    expect(nvResult.recommendedModelId).toBe('deepseek-ai/deepseek-r1');
    expect(nvidiaCalls).toEqual([
      'meta/llama-3.3-70b-instruct',
      'deepseek-ai/deepseek-r1',
    ]);

    // Gemini 404 -> retries at most 2 fallbacks (3 total calls) and succeeds on gemini-3.8-flash
    const gemCalls: string[] = [];
    const gemFetch = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/models')) {
        return new Response(
          JSON.stringify({
            models: [
              { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-2.0-flash', supportedGenerationMethods: ['generateContent'] },
            ],
          }),
          { status: 200 },
        );
      }
      gemCalls.push(url);
      if (url.includes('gemini-2.5-pro')) {
        return new Response(JSON.stringify({ error: { message: 'Not found' } }), { status: 404 });
      }
      return new Response(JSON.stringify({ candidates: [] }), { status: 200 });
    });

    const gemResult = await router
      .getAdapter('gemini')
      .validateKey(['mock', 'gem', 'auto'].join('-'), gemFetch, {
        modelId: 'gemini-2.5-pro',
      });
    expect(gemResult.valid).toBe(true);
    expect(gemResult.fallbackApplied).toBe(true);
    expect(gemResult.testedModelId).toBe('gemini-3.8-flash');
    expect(gemCalls).toHaveLength(2);
  });
});
