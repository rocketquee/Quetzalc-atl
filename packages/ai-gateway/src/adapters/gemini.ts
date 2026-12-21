import type { KeyValidationResult } from '@quetzalcoatl/contracts';
import { estimateModelCost } from '../pricing.js';
import { parseSseDataLines } from '../sse.js';
import type {
  AIProviderAdapter,
  ModelDescriptor,
  NormalizedChatRequest,
  StreamChunk,
} from '../types.js';

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';

const DEFAULT_MODELS: ModelDescriptor[] = [
  {
    id: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash',
    provider: 'gemini',
    supportsPromptCaching: true,
  },
  {
    id: 'gemini-2.5-pro',
    label: 'Gemini 2.5 Pro',
    provider: 'gemini',
    supportsPromptCaching: true,
  },
];

export const geminiAdapter: AIProviderAdapter = {
  id: 'gemini',
  displayName: 'Google Gemini API',
  defaultModels: DEFAULT_MODELS,

  async validateKey(
    apiKey: string,
    fetchImpl: typeof fetch = fetch,
  ): Promise<KeyValidationResult> {
    const checkedAt = new Date().toISOString();
    try {
      const res = await fetchImpl(`${GEMINI_BASE}/models?key=${encodeURIComponent(apiKey)}`);
      if (!res.ok) {
        return {
          valid: false,
          provider: 'gemini',
          checkedAt,
          reason: `HTTP ${res.status} desde Google Gemini API`,
        };
      }
      const json = (await res.json()) as { models?: unknown[] };
      return {
        valid: true,
        provider: 'gemini',
        checkedAt,
        availableModelsCount: Array.isArray(json.models)
          ? json.models.length
          : DEFAULT_MODELS.length,
      };
    } catch (err) {
      return {
        valid: false,
        provider: 'gemini',
        checkedAt,
        reason: err instanceof Error ? err.message : 'Error de red',
      };
    }
  },

  async listModels(
    apiKey: string,
    fetchImpl: typeof fetch = fetch,
  ): Promise<ModelDescriptor[]> {
    const res = await fetchImpl(`${GEMINI_BASE}/models?key=${encodeURIComponent(apiKey)}`);
    if (!res.ok) return DEFAULT_MODELS;
    const json = (await res.json()) as { models?: Array<{ name?: string; displayName?: string }> };
    if (!Array.isArray(json.models) || json.models.length === 0) return DEFAULT_MODELS;
    return json.models
      .filter((m): m is { name: string; displayName?: string } => typeof m.name === 'string')
      .slice(0, 30)
      .map((m) => {
        const cleanId = m.name.replace(/^models\//, '');
        return {
          id: cleanId,
          label: m.displayName ?? cleanId,
          provider: 'gemini',
          supportsPromptCaching: true,
        };
      });
  },

  async *streamCompletion(
    request: NormalizedChatRequest,
    apiKey: string,
    fetchImpl: typeof fetch = fetch,
  ): AsyncIterable<StreamChunk> {
    const contents = request.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      }));

    const body: Record<string, unknown> = {
      contents,
      generationConfig: {
        temperature: request.temperature,
        maxOutputTokens: request.maxTokens,
      },
    };
    if (request.systemPrompt) {
      body.systemInstruction = { parts: [{ text: request.systemPrompt }] };
    }

    const url = `${GEMINI_BASE}/models/${encodeURIComponent(request.modelId)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey)}`;
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!res.ok || !res.body) {
      throw new Error(`Google Gemini error HTTP ${res.status}`);
    }

    for await (const data of parseSseDataLines(res.body)) {
      if (!data || data === '[DONE]') continue;
      try {
        const parsed = JSON.parse(data) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string }> };
          }>;
          usageMetadata?: {
            promptTokenCount?: number;
            candidatesTokenCount?: number;
            cachedContentTokenCount?: number;
          };
        };
        const text = parsed.candidates?.[0]?.content?.parts?.[0]?.text;
        if (typeof text === 'string' && text.length > 0) {
          yield { type: 'delta', text };
        }
        if (parsed.usageMetadata) {
          const usage = {
            promptTokens: parsed.usageMetadata.promptTokenCount ?? 0,
            completionTokens: parsed.usageMetadata.candidatesTokenCount ?? 0,
            cachedPromptTokens: parsed.usageMetadata.cachedContentTokenCount ?? 0,
          };
          yield {
            type: 'usage',
            usage,
            cost: estimateModelCost(usage, request.modelId),
          };
        }
      } catch {
        // Ignore non-JSON fragments
      }
    }
    yield { type: 'done' };
  },

  estimateCost: estimateModelCost,
};
