import type { AIProvider, KeyValidationResult } from '@quetzalcoatl/contracts';
import { estimateModelCost } from '../pricing.js';
import { parseSseDataLines } from '../sse.js';
import type {
  AIProviderAdapter,
  ModelDescriptor,
  NormalizedChatRequest,
  StreamChunk,
} from '../types.js';

interface OpenAICompatibleConfig {
  id: Extract<AIProvider, 'openai' | 'groq' | 'openrouter'>;
  displayName: string;
  baseUrl: string;
  defaultModels: ModelDescriptor[];
  extraHeaders?: Record<string, string>;
}

export function createOpenAICompatibleAdapter(
  cfg: OpenAICompatibleConfig,
): AIProviderAdapter {
  const buildHeaders = (apiKey: string) => ({
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    ...cfg.extraHeaders,
  });

  return {
    id: cfg.id,
    displayName: cfg.displayName,
    defaultModels: cfg.defaultModels,

    async validateKey(
      apiKey: string,
      fetchImpl: typeof fetch = fetch,
    ): Promise<KeyValidationResult> {
      const checkedAt = new Date().toISOString();
      try {
        const res = await fetchImpl(`${cfg.baseUrl}/models`, {
          method: 'GET',
          headers: buildHeaders(apiKey),
        });
        if (!res.ok) {
          return {
            valid: false,
            provider: cfg.id,
            checkedAt,
            reason: `HTTP ${res.status} desde ${cfg.displayName}`,
          };
        }
        const json = (await res.json()) as { data?: unknown[] };
        return {
          valid: true,
          provider: cfg.id,
          checkedAt,
          availableModelsCount: Array.isArray(json.data)
            ? json.data.length
            : cfg.defaultModels.length,
        };
      } catch (err) {
        return {
          valid: false,
          provider: cfg.id,
          checkedAt,
          reason: err instanceof Error ? err.message : 'Error de red',
        };
      }
    },

    async listModels(
      apiKey: string,
      fetchImpl: typeof fetch = fetch,
    ): Promise<ModelDescriptor[]> {
      const res = await fetchImpl(`${cfg.baseUrl}/models`, {
        method: 'GET',
        headers: buildHeaders(apiKey),
      });
      if (!res.ok) return cfg.defaultModels;
      const json = (await res.json()) as { data?: Array<{ id?: string }> };
      if (!Array.isArray(json.data) || json.data.length === 0) {
        return cfg.defaultModels;
      }
      return json.data
        .filter((m): m is { id: string } => typeof m.id === 'string')
        .slice(0, 40)
        .map((m) => ({
          id: m.id,
          label: m.id,
          provider: cfg.id,
          supportsPromptCaching: cfg.id === 'openai',
        }));
    },

    async *streamCompletion(
      request: NormalizedChatRequest,
      apiKey: string,
      fetchImpl: typeof fetch = fetch,
    ): AsyncIterable<StreamChunk> {
      const msgs = request.systemPrompt
        ? [{ role: 'system', content: request.systemPrompt }, ...request.messages]
        : request.messages;

      const res = await fetchImpl(`${cfg.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: buildHeaders(apiKey),
        body: JSON.stringify({
          model: request.modelId,
          messages: msgs,
          stream: true,
          temperature: request.temperature,
          max_tokens: request.maxTokens,
        }),
      });

      if (!res.ok || !res.body) {
        throw new Error(`${cfg.displayName} error HTTP ${res.status}`);
      }

      for await (const data of parseSseDataLines(res.body)) {
        if (data === '[DONE]') {
          yield { type: 'done' };
          return;
        }
        try {
          const parsed = JSON.parse(data) as {
            choices?: Array<{ delta?: { content?: string } }>;
            usage?: { prompt_tokens?: number; completion_tokens?: number };
          };
          const delta = parsed.choices?.[0]?.delta?.content;
          if (typeof delta === 'string' && delta.length > 0) {
            yield { type: 'delta', text: delta };
          }
          if (parsed.usage) {
            const usage = {
              promptTokens: parsed.usage.prompt_tokens ?? 0,
              completionTokens: parsed.usage.completion_tokens ?? 0,
            };
            yield {
              type: 'usage',
              usage,
              cost: estimateModelCost(usage, request.modelId),
            };
          }
        } catch {
          // Ignore malformed keepalive SSE fragments
        }
      }
      yield { type: 'done' };
    },

    estimateCost: estimateModelCost,
  };
}

export const openaiAdapter = createOpenAICompatibleAdapter({
  id: 'openai',
  displayName: 'OpenAI (ChatGPT)',
  baseUrl: 'https://api.openai.com/v1',
  defaultModels: [
    {
      id: 'gpt-4o-mini',
      label: 'GPT-4o mini',
      provider: 'openai',
      supportsPromptCaching: true,
    },
    {
      id: 'gpt-4o',
      label: 'GPT-4o',
      provider: 'openai',
      supportsPromptCaching: true,
    },
  ],
});

export const groqAdapter = createOpenAICompatibleAdapter({
  id: 'groq',
  displayName: 'Groq',
  baseUrl: 'https://api.groq.com/openai/v1',
  defaultModels: [
    {
      id: 'llama-3.3-70b-versatile',
      label: 'Llama 3.3 70B Versatile',
      provider: 'groq',
      supportsPromptCaching: false,
    },
  ],
});

export const openrouterAdapter = createOpenAICompatibleAdapter({
  id: 'openrouter',
  displayName: 'OpenRouter',
  baseUrl: 'https://openrouter.ai/api/v1',
  extraHeaders: {
    'HTTP-Referer': 'https://github.com/rocketquee/Quetzalc-atl',
    'X-Title': 'Quetzalcoatl AI Control Plane',
  },
  defaultModels: [
    {
      id: 'openai/gpt-4o-mini',
      label: 'OpenAI GPT-4o mini (OpenRouter)',
      provider: 'openrouter',
      supportsPromptCaching: false,
    },
  ],
});
