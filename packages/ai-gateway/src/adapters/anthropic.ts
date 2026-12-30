import type { KeyValidationResult } from '@quetzalcoatl/contracts';
import {
  classifyNetworkError,
  classifyProviderHttpStatus,
  extractSafeProviderErrorDetail,
  fetchWithTimeout,
  normalizeTurnSequence,
  PROVIDER_TIMEOUTS_MS,
} from '../http-utils.js';
import { rankAndFilterModels } from '../model-ranking.js';
import { estimateModelCost } from '../pricing.js';
import { parseSseDataLines } from '../sse.js';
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

export const ANTHROPIC_DEFAULT_BASE = 'https://api.anthropic.com/v1';

export const ANTHROPIC_DEFAULT_MODELS: ModelDescriptor[] = [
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

export function createAnthropicAdapter(
  def: ProviderAdapterDefinition,
): AIProviderAdapter {
  const baseUrl = normalizeBaseUrl(def.baseUrl);
  const safeExtraHeaders = sanitizeCustomHeaders(def.extraHeaders);

  const authHeaders = (apiKey: string): Record<string, string> => ({
    'Content-Type': 'application/json',
    'anthropic-version': '2023-06-01',
    ...safeExtraHeaders,
    'x-api-key': apiKey.trim(),
  });

  return {
    id: def.id,
    displayName: def.displayName,
    protocol: 'anthropic',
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
      const initialModelId = options?.modelId?.trim() || def.defaultModels[0]?.id;
      let availableModelsCount: number | undefined;
      let liveRankedModelIds: string[] = [];

      // Level 1: Auth / Network
      try {
        const res = await fetchWithTimeout(
          `${baseUrl}/models`,
          {
            method: 'GET',
            headers: authHeaders(apiKey),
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
            testedModelId: initialModelId,
            levels: { authNetwork: 'failed', inference: 'skipped' },
          };
        }
        try {
          const json = (await res.json()) as {
            data?: Array<{ id?: string; display_name?: string }>;
          };
          const rawList = Array.isArray(json.data) ? json.data : [];
          availableModelsCount =
            rawList.length > 0 ? rawList.length : def.defaultModels.length;
          const descriptors: ModelDescriptor[] = rawList
            .filter((m): m is { id: string; display_name?: string } =>
              typeof m.id === 'string' && m.id.trim().length > 0,
            )
            .map((m) => ({
              id: m.id.trim(),
              label: m.display_name ?? m.id.trim(),
              provider: def.id,
              brand: 'Anthropic',
              modality: 'chat' as const,
              supportsPromptCaching: true,
            }));
          liveRankedModelIds = rankAndFilterModels(descriptors).models.map(
            (m) => m.id,
          );
        } catch {
          availableModelsCount = def.defaultModels.length;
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
          testedModelId: initialModelId,
          levels: { authNetwork: 'failed', inference: 'skipped' },
        };
      }

      if (options?.skipInferenceCheck || !initialModelId) {
        return {
          valid: true,
          provider: def.id,
          checkedAt,
          statusCode: 200,
          statusLabel: 'OK',
          errorCode: 'OK',
          latencyMs: Math.max(0, Date.now() - startedAt),
          availableModelsCount,
          testedModelId: initialModelId,
          recommendedModelId: liveRankedModelIds[0] ?? initialModelId,
          levels: { authNetwork: 'ok', inference: 'skipped' },
        };
      }

      // Level 2: Minimal inference check with auto-recovery on 410/404 (max 2 fallback retries)
      const candidates = [
        initialModelId,
        ...liveRankedModelIds.filter((id) => id !== initialModelId),
      ].slice(0, 3);

      let lastFailure: KeyValidationResult | null = null;
      let firstRetiredStatus: number | null = null;

      for (let i = 0; i < candidates.length; i += 1) {
        const currentModelId = candidates[i]!;
        const isFallback = i > 0;
        try {
          const inferRes = await fetchWithTimeout(
            `${baseUrl}/messages`,
            {
              method: 'POST',
              headers: authHeaders(apiKey),
              body: JSON.stringify({
                model: currentModelId,
                max_tokens: 5,
                messages: [{ role: 'user', content: 'Responde solo: OK' }],
              }),
            },
            PROVIDER_TIMEOUTS_MS.test,
            fetchImpl,
            options?.signal,
          );
          const latencyMs = Math.max(0, Date.now() - startedAt);
          if (inferRes.ok) {
            return {
              valid: true,
              provider: def.id,
              checkedAt,
              statusCode: inferRes.status,
              statusLabel: 'OK',
              errorCode: 'OK',
              latencyMs,
              availableModelsCount,
              testedModelId: currentModelId,
              recommendedModelId: currentModelId,
              fallbackApplied: isFallback,
              levels: { authNetwork: 'ok', inference: 'ok' },
              reason: isFallback
                ? `El modelo anterior (${initialModelId}) devolvió HTTP ${firstRetiredStatus ?? 404}; verificado automáticamente con ${currentModelId}.`
                : `Auth/red e inferencia verificadas (${currentModelId}).`,
            };
          }
          const info = classifyProviderHttpStatus(
            inferRes.status,
            def.displayName,
          );
          const upstreamDetail = await extractSafeProviderErrorDetail(inferRes);
          lastFailure = {
            valid: false,
            provider: def.id,
            checkedAt,
            statusCode: info.statusCode,
            statusLabel: info.statusLabel,
            errorCode: info.code,
            reason:
              inferRes.status === 410
                ? `El modelo seleccionado (${currentModelId}) ya fue retirado por el proveedor. Selecciona otro modelo en el selector.`
                : `${info.reason} (modelo: ${currentModelId})${upstreamDetail ? ` — ${upstreamDetail}` : ''}`,
            latencyMs,
            availableModelsCount,
            testedModelId: currentModelId,
            levels: { authNetwork: 'ok', inference: 'failed' },
          };
          if (inferRes.status === 410 || inferRes.status === 404) {
            if (firstRetiredStatus === null) firstRetiredStatus = inferRes.status;
            continue;
          }
          return lastFailure;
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
            testedModelId: currentModelId,
            levels: { authNetwork: 'ok', inference: 'failed' },
          };
        }
      }

      return (
        lastFailure ?? {
          valid: false,
          provider: def.id,
          checkedAt,
          statusLabel: 'Error de conexión',
          errorCode: 'UNKNOWN',
          reason: `No se pudo verificar ningún modelo en ${def.displayName}.`,
          latencyMs: Math.max(0, Date.now() - startedAt),
          availableModelsCount,
          testedModelId: initialModelId,
          levels: { authNetwork: 'ok', inference: 'failed' },
        }
      );
    },

    async listModels(
      apiKey: string,
      fetchImpl: typeof fetch = fetch,
      options?: ListModelsOptions,
    ): Promise<ModelDescriptor[]> {
      const res = await fetchWithTimeout(
        `${baseUrl}/models`,
        {
          method: 'GET',
          headers: authHeaders(apiKey),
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
        data?: Array<{ id?: string; display_name?: string }>;
      };
      if (!Array.isArray(json.data) || json.data.length === 0) {
        return rankAndFilterModels(def.defaultModels, {
          includeAll: options?.includeAll,
        }).models;
      }
      const mapped = json.data
        .filter(
          (m): m is { id: string; display_name?: string } =>
            typeof m.id === 'string',
        )
        .slice(0, 500)
        .map((m) => ({
          id: m.id,
          label: m.display_name ?? m.id,
          provider: def.id,
          brand: 'Anthropic',
          modality: 'chat' as const,
          supportsPromptCaching: true,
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
      const messages = normalizeTurnSequence(request.messages).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const body: Record<string, unknown> = {
        model: cleanModelId,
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

      const res = await fetchWithTimeout(
        `${baseUrl}/messages`,
        {
          method: 'POST',
          headers: authHeaders(apiKey),
          body: JSON.stringify(body),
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

      for await (const data of parseSseDataLines(res.body)) {
        if (!data) continue;
        try {
          const parsed = JSON.parse(data) as {
            type?: string;
            delta?: { type?: string; text?: string; thinking?: string };
            usage?: {
              input_tokens?: number;
              output_tokens?: number;
              cache_read_input_tokens?: number;
            };
          };
          if (parsed.type === 'content_block_delta' && parsed.delta?.thinking) {
            yield { type: 'reasoning', text: parsed.delta.thinking };
          }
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
}
