import { describe, expect, it, vi } from 'vitest';
import {
  classifyNetworkError,
  classifyProviderHttpStatus,
  createAdapterFromDefinition,
  MultiAIRouter,
  normalizeBaseUrl,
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
