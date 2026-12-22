import type { KeyValidationResult } from '@quetzalcoatl/contracts';
import { estimateModelCost } from '../pricing.js';
import { parseSseDataLines } from '../sse.js';
import {
  describeProviderHttpStatus,
  ProviderHttpError,
  type AIProviderAdapter,
  type ModelDescriptor,
  type NormalizedChatRequest,
  type StreamChunk,
} from '../types.js';

const ANTHROPIC_BASE = 'https://api.anthropic.com/v1';

const DEFAULT_MODELS: ModelDescriptor[] = [
  {
    id: 'claude-sonnet-4-20250514',
    label: 'Claude Sonnet 4',
    provider: 'anthropic',
    brand: 'Anthropic',
    modality: 'chat',
    supportsPromptCaching: true,
  },
  {
    id: 'claude-3-5-haiku-20241022',
    label: 'Claude 3.5 Haiku',
    provider: 'anthropic',
    brand: 'Anthropic',
    modality: 'chat',
    supportsPromptCaching: true,
  },
];

export const anthropicAdapter: AIProviderAdapter = {
  id: 'anthropic',
  displayName: 'Anthropic (Claude)',
  defaultModels: DEFAULT_MODELS,

  async validateKey(
    apiKey: string,
    fetchImpl: typeof fetch = fetch,
  ): Promise<KeyValidationResult> {
    const checkedAt = new Date().toISOString();
    const startedAt = Date.now();
    try {
      const res = await fetchImpl(`${ANTHROPIC_BASE}/models`, {
        method: 'GET',
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
      });
      const latencyMs = Math.max(0, Date.now() - startedAt);
      if (!res.ok) {
        const info = describeProviderHttpStatus(res.status, 'Anthropic (Claude)');
        return {
          valid: false,
          provider: 'anthropic',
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
        provider: 'anthropic',
        checkedAt,
        statusCode: res.status,
        statusLabel: 'OK',
        latencyMs,
        availableModelsCount: Array.isArray(json.data)
          ? json.data.length
          : DEFAULT_MODELS.length,
      };
    } catch (err) {
      return {
        valid: false,
        provider: 'anthropic',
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
    const res = await fetchImpl(`${ANTHROPIC_BASE}/models`, {
      method: 'GET',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
    });
    if (!res.ok) return DEFAULT_MODELS;
    const json = (await res.json()) as { data?: Array<{ id?: string; display_name?: string }> };
    if (!Array.isArray(json.data) || json.data.length === 0) return DEFAULT_MODELS;
    return json.data
      .filter((m): m is { id: string; display_name?: string } => typeof m.id === 'string')
      .map((m) => ({
        id: m.id,
        label: m.display_name ?? m.id,
        provider: 'anthropic',
        supportsPromptCaching: true,
      }));
  },

  async *streamCompletion(
    request: NormalizedChatRequest,
    apiKey: string,
    fetchImpl: typeof fetch = fetch,
  ): AsyncIterable<StreamChunk> {
    const messages = request.messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role, content: m.content }));

    const body: Record<string, unknown> = {
      model: request.modelId,
      max_tokens: request.maxTokens ?? 2048,
      stream: true,
      messages,
    };
    if (request.temperature !== undefined) {
      body.temperature = request.temperature;
    }
    if (request.systemPrompt) {
      body.system = [
        {
          type: 'text',
          text: request.systemPrompt,
          cache_control: { type: 'ephemeral' },
        },
      ];
    }

    const res = await fetchImpl(`${ANTHROPIC_BASE}/messages`, {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok || !res.body) {
      throw new ProviderHttpError('anthropic', res.status, 'Anthropic (Claude)');
    }

    for await (const data of parseSseDataLines(res.body)) {
      if (!data) continue;
      try {
        const parsed = JSON.parse(data) as {
          type?: string;
          delta?: { type?: string; text?: string };
          usage?: {
            input_tokens?: number;
            output_tokens?: number;
            cache_read_input_tokens?: number;
          };
        };
        if (parsed.type === 'content_block_delta' && parsed.delta?.text) {
          yield { type: 'delta', text: parsed.delta.text };
        }
        if (parsed.type === 'message_delta' && parsed.usage) {
          const usage = {
            promptTokens: parsed.usage.input_tokens ?? 0,
            completionTokens: parsed.usage.output_tokens ?? 0,
            cachedPromptTokens: parsed.usage.cache_read_input_tokens ?? 0,
          };
          yield {
            type: 'usage',
            usage,
            cost: estimateModelCost(usage, request.modelId),
          };
        }
        if (parsed.type === 'message_stop') {
          yield { type: 'done' };
          return;
        }
      } catch {
        // Ignore non-JSON SSE lines
      }
    }
    yield { type: 'done' };
  },

  estimateCost: estimateModelCost,
};
