import type { KeyValidationResult } from '@quetzalcoatl/contracts';
import {
  classifyNetworkError,
  classifyProviderHttpStatus,
  extractSafeProviderErrorDetail,
  fetchWithTimeout,
  normalizeTurnSequence,
  PROVIDER_TIMEOUTS_MS,
  ThinkTagStreamFilter,
} from '../http-utils.js';
import { rankAndFilterModels } from '../model-ranking.js';
import {
  ProviderHttpError,
  type AIProviderAdapter,
  type ListModelsOptions,
  type ModelDescriptor,
  type NormalizedChatRequest,
  type ProviderAdapterDefinition,
  type StreamChunk,
  type ValidateKeyOptions,
} from '../types.js';
import { normalizeBaseUrl, sanitizeCustomHeaders } from '../url-security.js';

export function createOllamaAdapter(
  def: ProviderAdapterDefinition,
): AIProviderAdapter {
  const baseUrl = normalizeBaseUrl(def.baseUrl);
  const safeExtraHeaders = sanitizeCustomHeaders(def.extraHeaders);

  const buildHeaders = (apiKey: string): Record<string, string> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...safeExtraHeaders,
    };
    if (apiKey.trim().length > 0) {
      headers.Authorization = `Bearer ${apiKey.trim()}`;
    }
    return headers;
  };

  return {
    id: def.id,
    displayName: def.displayName,
    protocol: 'ollama',
    baseUrl,
    requiresApiKey: def.requiresApiKey,
    capabilities: def.capabilities,
    priority: def.priority,
    defaultModels: def.defaultModels,

    async validateKey(
      apiKey: string,
      fetchImpl: typeof fetch = fetch,
      options?: ValidateKeyOptions,
    ): Promise<KeyValidationResult> {
      const checkedAt = new Date().toISOString();
      const startedAt = Date.now();
      let testModelId = options?.modelId?.trim() || def.defaultModels[0]?.id;
      let availableModelsCount: number | undefined;

      // Level 1: Reachability via GET /api/tags
      try {
        const res = await fetchWithTimeout(
          `${baseUrl}/api/tags`,
          {
            method: 'GET',
            headers: buildHeaders(apiKey),
          },
          PROVIDER_TIMEOUTS_MS.test,
          fetchImpl,
          options?.signal,
        );
        if (!res.ok) {
          const info = classifyProviderHttpStatus(res.status, def.displayName);
          return {
            valid: false,
            provider: def.id,
            checkedAt,
            statusCode: info.statusCode,
            statusLabel: info.statusLabel,
            errorCode: info.code,
            reason: info.reason,
            latencyMs: Math.max(0, Date.now() - startedAt),
            testedModelId: testModelId,
            levels: { authNetwork: 'failed', inference: 'skipped' },
          };
        }
        try {
          const json = (await res.json()) as {
            models?: Array<{ name?: string }>;
          };
          const list = Array.isArray(json.models) ? json.models : [];
          availableModelsCount = list.length;
          if (!options?.modelId && list[0]?.name) {
            testModelId = list[0].name;
          }
        } catch {
          availableModelsCount = 0;
        }
      } catch (err) {
        const info = classifyNetworkError(
          err,
          def.displayName,
          PROVIDER_TIMEOUTS_MS.test,
        );
        return {
          valid: false,
          provider: def.id,
          checkedAt,
          statusLabel: info.statusLabel,
          errorCode: info.code,
          reason: info.reason,
          latencyMs: Math.max(0, Date.now() - startedAt),
          testedModelId: testModelId,
          levels: { authNetwork: 'failed', inference: 'skipped' },
        };
      }

      if (options?.skipInferenceCheck || !testModelId) {
        return {
          valid: true,
          provider: def.id,
          checkedAt,
          statusCode: 200,
          statusLabel: 'OK',
          errorCode: 'OK',
          latencyMs: Math.max(0, Date.now() - startedAt),
          availableModelsCount,
          testedModelId: testModelId,
          levels: { authNetwork: 'ok', inference: 'skipped' },
        };
      }

      // Level 2: Minimal inference check via POST /api/chat
      try {
        const inferRes = await fetchWithTimeout(
          `${baseUrl}/api/chat`,
          {
            method: 'POST',
            headers: buildHeaders(apiKey),
            body: JSON.stringify({
              model: testModelId,
              stream: false,
              messages: [{ role: 'user', content: 'Responde solo: OK' }],
              options: { num_predict: 5 },
            }),
          },
          PROVIDER_TIMEOUTS_MS.test,
          fetchImpl,
          options?.signal,
        );
        const latencyMs = Math.max(0, Date.now() - startedAt);
        if (!inferRes.ok) {
          const info = classifyProviderHttpStatus(
            inferRes.status,
            def.displayName,
          );
          return {
            valid: false,
            provider: def.id,
            checkedAt,
            statusCode: info.statusCode,
            statusLabel: info.statusLabel,
            errorCode: info.code,
            reason: `${info.reason} (modelo: ${testModelId})`,
            latencyMs,
            availableModelsCount,
            testedModelId: testModelId,
            levels: { authNetwork: 'ok', inference: 'failed' },
          };
        }
        return {
          valid: true,
          provider: def.id,
          checkedAt,
          statusCode: inferRes.status,
          statusLabel: 'OK',
          errorCode: 'OK',
          latencyMs,
          availableModelsCount,
          testedModelId: testModelId,
          levels: { authNetwork: 'ok', inference: 'ok' },
          reason: `Ollama e inferencia verificadas (${testModelId}).`,
        };
      } catch (err) {
        const info = classifyNetworkError(
          err,
          def.displayName,
          PROVIDER_TIMEOUTS_MS.test,
        );
        return {
          valid: false,
          provider: def.id,
          checkedAt,
          statusLabel: info.statusLabel,
          errorCode: info.code,
          reason: info.reason,
          latencyMs: Math.max(0, Date.now() - startedAt),
          availableModelsCount,
          testedModelId: testModelId,
          levels: { authNetwork: 'ok', inference: 'failed' },
        };
      }
    },

    async listModels(
      apiKey: string,
      fetchImpl: typeof fetch = fetch,
      options?: ListModelsOptions,
    ): Promise<ModelDescriptor[]> {
      const res = await fetchWithTimeout(
        `${baseUrl}/api/tags`,
        {
          method: 'GET',
          headers: buildHeaders(apiKey),
        },
        PROVIDER_TIMEOUTS_MS.models,
        fetchImpl,
        options?.signal,
      );
      if (!res.ok) {
        if (options?.strict) {
          throw new ProviderHttpError(def.id, res.status, def.displayName);
        }
        return rankAndFilterModels(def.defaultModels, {
          includeAll: options?.includeAll,
        }).models;
      }
      const json = (await res.json()) as {
        models?: Array<{ name?: string }>;
      };
      if (!Array.isArray(json.models) || json.models.length === 0) {
        return rankAndFilterModels(def.defaultModels, {
          includeAll: options?.includeAll,
        }).models;
      }
      const mapped = json.models
        .filter((m): m is { name: string } => typeof m.name === 'string')
        .slice(0, 500)
        .map((m) => ({
          id: m.name,
          label: m.name,
          provider: def.id,
          brand: 'Ollama',
          modality: 'chat' as const,
          supportsPromptCaching: false,
        }));
      return rankAndFilterModels(mapped, { includeAll: options?.includeAll })
        .models;
    },

    async *streamCompletion(
      request: NormalizedChatRequest,
      apiKey: string,
      fetchImpl: typeof fetch = fetch,
      signal?: AbortSignal,
    ): AsyncIterable<StreamChunk> {
      const cleanModelId = request.modelId.trim();
      const normalizedTurns = normalizeTurnSequence(request.messages);
      const messages = request.systemPrompt
        ? [{ role: 'system', content: request.systemPrompt }, ...normalizedTurns]
        : normalizedTurns;

      const options: Record<string, unknown> = {};
      if (request.temperature !== undefined) {
        options.temperature = request.temperature;
      }
      if (request.maxTokens !== undefined) {
        options.num_predict = request.maxTokens;
      }

      const res = await fetchWithTimeout(
        `${baseUrl}/api/chat`,
        {
          method: 'POST',
          headers: buildHeaders(apiKey),
          body: JSON.stringify({
            model: cleanModelId,
            messages,
            stream: true,
            options,
          }),
        },
        PROVIDER_TIMEOUTS_MS.inference,
        fetchImpl,
        signal,
      );

      if (!res.ok || !res.body) {
        const upstreamDetail = !res.ok
          ? await extractSafeProviderErrorDetail(res)
          : undefined;
        throw new ProviderHttpError(def.id, res.status, def.displayName, {
          modelId: cleanModelId,
          upstreamDetail,
        });
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      const thinkFilter = new ThinkTagStreamFilter();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line) continue;
          try {
            const parsed = JSON.parse(line) as {
              message?: { content?: string; thinking?: string };
              done?: boolean;
              prompt_eval_count?: number;
              eval_count?: number;
            };
            if (parsed.message?.thinking) {
              yield { type: 'reasoning', text: parsed.message.thinking };
            }
            if (parsed.message?.content) {
              const split = thinkFilter.push(parsed.message.content);
              if (split.reasoning) {
                yield { type: 'reasoning', text: split.reasoning };
              }
              if (split.content) {
                yield { type: 'delta', text: split.content };
              }
            }
            if (parsed.done) {
              const rest = thinkFilter.flush();
              if (rest.reasoning) {
                yield { type: 'reasoning', text: rest.reasoning };
              }
              if (rest.content) {
                yield { type: 'delta', text: rest.content };
              }
              yield {
                type: 'usage',
                usage: {
                  promptTokens: parsed.prompt_eval_count ?? 0,
                  completionTokens: parsed.eval_count ?? 0,
                },
                cost: { usd: 0, currency: 'USD' },
              };
              yield { type: 'done' };
              return;
            }
          } catch {
            // Skip malformed NDJSON fragment
          }
        }
      }
      const rest = thinkFilter.flush();
      if (rest.reasoning) yield { type: 'reasoning', text: rest.reasoning };
      if (rest.content) yield { type: 'delta', text: rest.content };
      yield { type: 'done' };
    },

    estimateCost() {
      return { usd: 0, currency: 'USD' };
    },
  };
}
