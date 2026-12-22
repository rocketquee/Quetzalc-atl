import type { AIProvider, KeyValidationResult } from '@quetzalcoatl/contracts';
import { estimateModelCost } from '../pricing.js';
import { parseSseDataLines } from '../sse.js';
import {
  describeProviderHttpStatus,
  ProviderHttpError,
  type AIProviderAdapter,
  type ModelDescriptor,
  type NormalizedChatRequest,
  type NormalizedImageRequest,
  type NormalizedImageResult,
  type StreamChunk,
} from '../types.js';

interface OpenAICompatibleConfig {
  id: Extract<AIProvider, 'openai' | 'groq' | 'openrouter'>;
  displayName: string;
  baseUrl: string;
  defaultModels: ModelDescriptor[];
  imageModels?: ModelDescriptor[];
  extraHeaders?: Record<string, string>;
  generateImage?: (
    request: NormalizedImageRequest,
    apiKey: string,
    fetchImpl: typeof fetch,
    headers: Record<string, string>,
  ) => Promise<NormalizedImageResult>;
}

function inferBrand(modelId: string, fallback: string): string {
  const slash = modelId.indexOf('/');
  if (slash > 0) {
    const raw = modelId.slice(0, slash).toLowerCase();
    if (raw === 'openai') return 'OpenAI';
    if (raw === 'anthropic') return 'Anthropic';
    if (raw === 'google') return 'Google';
    if (raw === 'deepseek') return 'DeepSeek';
    if (raw === 'moonshotai' || raw === 'moonshot') return 'Moonshot';
    if (raw === 'black-forest-labs') return 'FLUX';
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }
  return fallback;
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
    imageModels: cfg.imageModels,

    async validateKey(
      apiKey: string,
      fetchImpl: typeof fetch = fetch,
    ): Promise<KeyValidationResult> {
      const checkedAt = new Date().toISOString();
      const startedAt = Date.now();
      try {
        const res = await fetchImpl(`${cfg.baseUrl}/models`, {
          method: 'GET',
          headers: buildHeaders(apiKey),
        });
        const latencyMs = Math.max(0, Date.now() - startedAt);
        if (!res.ok) {
          const info = describeProviderHttpStatus(res.status, cfg.displayName);
          return {
            valid: false,
            provider: cfg.id,
            checkedAt,
            statusCode: res.status,
            statusLabel: info.statusLabel,
            reason: info.reason,
            latencyMs,
          };
        }
        const json = (await res.json()) as { data?: unknown[] };
        return {
          valid: true,
          provider: cfg.id,
          checkedAt,
          statusCode: res.status,
          statusLabel: 'OK',
          latencyMs,
          availableModelsCount: Array.isArray(json.data)
            ? json.data.length
            : cfg.defaultModels.length,
        };
      } catch (err) {
        return {
          valid: false,
          provider: cfg.id,
          checkedAt,
          statusLabel: 'Error de red',
          latencyMs: Math.max(0, Date.now() - startedAt),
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
      const json = (await res.json()) as { data?: Array<{ id?: string; name?: string }> };
      if (!Array.isArray(json.data) || json.data.length === 0) {
        return cfg.defaultModels;
      }
      return json.data
        .filter((m): m is { id: string; name?: string } => typeof m.id === 'string')
        .slice(0, 40)
        .map((m) => ({
          id: m.id,
          label: m.name ?? m.id,
          provider: cfg.id,
          brand: inferBrand(m.id, cfg.displayName),
          modality: 'chat',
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
        throw new ProviderHttpError(cfg.id, res.status, cfg.displayName);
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

    generateImage: cfg.generateImage
      ? (request, apiKey, fetchImpl = fetch) =>
          cfg.generateImage!(request, apiKey, fetchImpl, buildHeaders(apiKey))
      : undefined,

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
      brand: 'OpenAI',
      modality: 'chat',
      supportsPromptCaching: true,
    },
    {
      id: 'gpt-4o',
      label: 'GPT-4o',
      provider: 'openai',
      brand: 'OpenAI',
      modality: 'multimodal',
      supportsPromptCaching: true,
    },
  ],
  imageModels: [
    {
      id: 'gpt-image-1',
      label: 'GPT Image 1',
      provider: 'openai',
      brand: 'OpenAI',
      modality: 'image',
      supportsPromptCaching: false,
    },
    {
      id: 'dall-e-3',
      label: 'DALL·E 3',
      provider: 'openai',
      brand: 'OpenAI',
      modality: 'image',
      supportsPromptCaching: false,
    },
  ],
  async generateImage(request, _apiKey, fetchImpl, headers) {
    const res = await fetchImpl('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: request.modelId,
        prompt: request.prompt,
        n: 1,
        size: request.size,
      }),
    });
    if (!res.ok) {
      throw new ProviderHttpError('openai', res.status, 'OpenAI (ChatGPT)');
    }
    const json = (await res.json()) as {
      data?: Array<{
        url?: string;
        b64_json?: string;
        revised_prompt?: string;
      }>;
    };
    const first = json.data?.[0];
    if (!first?.url && !first?.b64_json) {
      throw new Error('OpenAI no devolvió datos de imagen.');
    }
    return {
      provider: 'openai',
      modelId: request.modelId,
      prompt: request.prompt,
      revisedPrompt: first.revised_prompt ?? null,
      imageUrl: first.url ?? null,
      dataUrl: first.b64_json ? `data:image/png;base64,${first.b64_json}` : null,
      mimeType: 'image/png',
      estimatedCostUsd: request.modelId === 'dall-e-3' ? 0.04 : 0.03,
    };
  },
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
      brand: 'Meta',
      modality: 'chat',
      supportsPromptCaching: false,
    },
  ],
});

const OPENROUTER_HEADERS = {
  'HTTP-Referer': 'https://github.com/rocketquee/Quetzalc-atl',
  'X-Title': 'Quetzalcoatl AI Control Plane',
};

export const openrouterAdapter = createOpenAICompatibleAdapter({
  id: 'openrouter',
  displayName: 'OpenRouter',
  baseUrl: 'https://openrouter.ai/api/v1',
  extraHeaders: OPENROUTER_HEADERS,
  defaultModels: [
    {
      id: 'openai/gpt-4o',
      label: 'OpenAI · GPT-4o',
      provider: 'openrouter',
      brand: 'OpenAI',
      modality: 'multimodal',
      supportsPromptCaching: false,
    },
    {
      id: 'openai/gpt-4o-mini',
      label: 'OpenAI · GPT-4o mini',
      provider: 'openrouter',
      brand: 'OpenAI',
      modality: 'chat',
      supportsPromptCaching: false,
    },
    {
      id: 'anthropic/claude-sonnet-4',
      label: 'Anthropic · Claude Sonnet 4',
      provider: 'openrouter',
      brand: 'Anthropic',
      modality: 'chat',
      supportsPromptCaching: false,
    },
    {
      id: 'google/gemini-2.5-pro',
      label: 'Google · Gemini 2.5 Pro',
      provider: 'openrouter',
      brand: 'Google',
      modality: 'multimodal',
      supportsPromptCaching: false,
    },
    {
      id: 'google/gemini-2.5-flash',
      label: 'Google · Gemini 2.5 Flash',
      provider: 'openrouter',
      brand: 'Google',
      modality: 'multimodal',
      supportsPromptCaching: false,
    },
    {
      id: 'deepseek/deepseek-r1',
      label: 'DeepSeek · R1',
      provider: 'openrouter',
      brand: 'DeepSeek',
      modality: 'chat',
      supportsPromptCaching: false,
    },
    {
      id: 'moonshotai/kimi-k2',
      label: 'Moonshot · Kimi K2',
      provider: 'openrouter',
      brand: 'Moonshot',
      modality: 'chat',
      supportsPromptCaching: false,
    },
  ],
  imageModels: [
    {
      id: 'google/gemini-2.5-flash-image-preview',
      label: 'Google · Gemini 2.5 Flash Image',
      provider: 'openrouter',
      brand: 'Google',
      modality: 'image',
      supportsPromptCaching: false,
    },
    {
      id: 'openai/gpt-image-1',
      label: 'OpenAI · GPT Image 1',
      provider: 'openrouter',
      brand: 'OpenAI',
      modality: 'image',
      supportsPromptCaching: false,
    },
    {
      id: 'black-forest-labs/flux-1.1-pro',
      label: 'FLUX · 1.1 Pro',
      provider: 'openrouter',
      brand: 'FLUX',
      modality: 'image',
      supportsPromptCaching: false,
    },
  ],
  async generateImage(request, _apiKey, fetchImpl, headers) {
    const res = await fetchImpl('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: request.modelId,
        modalities: ['image', 'text'],
        messages: [{ role: 'user', content: request.prompt }],
      }),
    });
    if (!res.ok) {
      throw new ProviderHttpError('openrouter', res.status, 'OpenRouter');
    }
    const json = (await res.json()) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          images?: Array<{ image_url?: { url?: string } }>;
        };
      }>;
      data?: Array<{ url?: string; b64_json?: string; revised_prompt?: string }>;
    };
    const msg = json.choices?.[0]?.message;
    const rawImg =
      msg?.images?.[0]?.image_url?.url ??
      json.data?.[0]?.url ??
      (json.data?.[0]?.b64_json
        ? `data:image/png;base64,${json.data[0].b64_json}`
        : null);

    if (!rawImg) {
      throw new Error('OpenRouter no devolvió una imagen en la respuesta.');
    }

    const isDataUrl = rawImg.startsWith('data:');
    return {
      provider: 'openrouter',
      modelId: request.modelId,
      prompt: request.prompt,
      revisedPrompt:
        typeof msg?.content === 'string' && msg.content.trim().length > 0
          ? msg.content.trim()
          : (json.data?.[0]?.revised_prompt ?? null),
      imageUrl: isDataUrl ? null : rawImg,
      dataUrl: isDataUrl ? rawImg : null,
      mimeType: isDataUrl
        ? (rawImg.slice(5, rawImg.indexOf(';')) || 'image/png')
        : 'image/png',
      estimatedCostUsd: 0.035,
    };
  },
});
