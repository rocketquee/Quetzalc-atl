import type { KeyValidationResult } from '@quetzalcoatl/contracts';
import {
  classifyNetworkError,
  classifyProviderHttpStatus,
  extractSafeProviderErrorDetail,
  fetchWithTimeout,
  normalizeTurnSequence,
  PROVIDER_TIMEOUTS_MS,
  ThinkTagStreamFilter,
  usesMaxCompletionTokens,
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
  type NormalizedImageRequest,
  type NormalizedImageResult,
  type ProviderAdapterDefinition,
  type StreamChunk,
  type ValidateKeyOptions,
} from '../types.js';
import { normalizeBaseUrl, sanitizeCustomHeaders } from '../url-security.js';

export interface OpenAICompatibleAdapterInput
  extends Partial<Omit<ProviderAdapterDefinition, 'id' | 'displayName' | 'baseUrl' | 'defaultModels'>> {
  id: ProviderAdapterDefinition['id'];
  displayName: string;
  baseUrl: string;
  defaultModels: ModelDescriptor[];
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
    if (raw === 'deepseek' || raw === 'deepseek-ai') return 'DeepSeek';
    if (raw === 'meta') return 'Meta';
    if (raw === 'nvidia') return 'NVIDIA';
    if (raw === 'mistralai' || raw === 'mistral') return 'Mistral';
    if (raw === 'moonshotai' || raw === 'moonshot') return 'Moonshot';
    if (raw === 'black-forest-labs') return 'FLUX';
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }
  return fallback;
}

export function createOpenAICompatibleAdapter(
  cfg: OpenAICompatibleAdapterInput,
): AIProviderAdapter {
  const baseUrl = normalizeBaseUrl(cfg.baseUrl);
  const safeExtraHeaders = sanitizeCustomHeaders(cfg.extraHeaders);
  const requiresApiKey = cfg.requiresApiKey ?? true;
  const capabilities = cfg.capabilities ?? {
    supportsStreaming: true,
    supportsVision: false,
    supportsTools: true,
    supportsReasoning: false,
  };
  const priority = cfg.priority ?? 100;

  const buildHeaders = (apiKey: string): Record<string, string> => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...safeExtraHeaders,
    };
    const trimmed = apiKey.trim();
    if (trimmed.length > 0) {
      headers.Authorization = `Bearer ${trimmed}`;
    }
    return headers;
  };

  return {
    id: cfg.id,
    displayName: cfg.displayName,
    protocol: 'openai-compatible',
    baseUrl,
    requiresApiKey,
    capabilities,
    priority,
    defaultModels: cfg.defaultModels,
    imageModels: cfg.imageModels,

    async validateKey(
      apiKey: string,
      fetchImpl: typeof fetch = fetch,
      options?: ValidateKeyOptions,
    ): Promise<KeyValidationResult> {
      const checkedAt = new Date().toISOString();
      const startedAt = Date.now();
      const initialModelId = options?.modelId?.trim() || cfg.defaultModels[0]?.id;
      let availableModelsCount: number | undefined;
      let liveRankedModelIds: string[] = [];

      // Level 1: Auth / Network via GET /models
      try {
        const res = await fetchWithTimeout(
          `${baseUrl}/models`,
          {
            method: 'GET',
            headers: buildHeaders(apiKey),
          },
          PROVIDER_TIMEOUTS_MS.test,
          fetchImpl,
          options?.signal,
        );

        if (!res.ok) {
          // Some OpenAI-compatible APIs (e.g. Perplexity) do not expose GET /models.
          if (res.status !== 404 && res.status !== 405) {
            const info = classifyProviderHttpStatus(res.status, cfg.displayName);
            return {
              valid: false,
              provider: cfg.id,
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
        } else {
          try {
            const json = (await res.json()) as {
              data?: Array<{ id?: string; name?: string }>;
            };
            const rawList = Array.isArray(json.data) ? json.data : [];
            availableModelsCount =
              rawList.length > 0 ? rawList.length : cfg.defaultModels.length;
            const descriptors: ModelDescriptor[] = rawList
              .filter((m): m is { id: string; name?: string } =>
                typeof m.id === 'string' && m.id.trim().length > 0,
              )
              .map((m) => ({
                id: m.id.trim(),
                label: m.name && m.name.trim().length > 0 ? m.name : m.id.trim(),
                provider: cfg.id,
                brand: inferBrand(m.id.trim(), cfg.displayName),
                modality: 'chat' as const,
                supportsPromptCaching: cfg.id === 'openai',
              }));
            liveRankedModelIds = rankAndFilterModels(descriptors).models.map(
              (m) => m.id,
            );
          } catch {
            availableModelsCount = cfg.defaultModels.length;
          }
        }
      } catch (err) {
        const info = classifyNetworkError(
          err,
          cfg.displayName,
          PROVIDER_TIMEOUTS_MS.test,
        );
        return {
          valid: false,
          provider: cfg.id,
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
          provider: cfg.id,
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
          const tokenField = usesMaxCompletionTokens(currentModelId)
            ? { max_completion_tokens: 5 }
            : { max_tokens: 5 };

          const inferRes = await fetchWithTimeout(
            `${baseUrl}/chat/completions`,
            {
              method: 'POST',
              headers: buildHeaders(apiKey),
              body: JSON.stringify({
                model: currentModelId,
                messages: [{ role: 'user', content: 'Responde solo: OK' }],
                stream: false,
                ...tokenField,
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
              provider: cfg.id,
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
                ? `El modelo anterior (${initialModelId}) devolvió HTTP ${firstRetiredStatus ?? 410}; verificado automáticamente con ${currentModelId}.`
                : `Auth/red e inferencia verificadas (${currentModelId}).`,
            };
          }

          const info = classifyProviderHttpStatus(
            inferRes.status,
            cfg.displayName,
          );
          const upstreamDetail = await extractSafeProviderErrorDetail(inferRes);
          lastFailure = {
            valid: false,
            provider: cfg.id,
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
            cfg.displayName,
            PROVIDER_TIMEOUTS_MS.test,
          );
          return {
            valid: false,
            provider: cfg.id,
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
          provider: cfg.id,
          checkedAt,
          statusLabel: 'Error de conexión',
          errorCode: 'UNKNOWN',
          reason: `No se pudo verificar ningún modelo en ${cfg.displayName}.`,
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
          headers: buildHeaders(apiKey),
        },
        PROVIDER_TIMEOUTS_MS.models,
        fetchImpl,
        options?.signal,
      );
      if (!res.ok) {
        if (options?.strict) {
          throw new ProviderHttpError(cfg.id, res.status, cfg.displayName);
        }
        return rankAndFilterModels(cfg.defaultModels, {
          includeAll: options?.includeAll,
        }).models;
      }
      const json = (await res.json()) as {
        data?: Array<{ id?: string; name?: string }>;
      };
      if (!Array.isArray(json.data) || json.data.length === 0) {
        return rankAndFilterModels(cfg.defaultModels, {
          includeAll: options?.includeAll,
        }).models;
      }
      const seen = new Set<string>();
      const out: ModelDescriptor[] = [];
      for (const m of json.data) {
        if (typeof m.id !== 'string' || !m.id.trim() || seen.has(m.id)) {
          continue;
        }
        seen.add(m.id);
        out.push({
          id: m.id,
          label: m.name && m.name.trim().length > 0 ? m.name : m.id,
          provider: cfg.id,
          brand: inferBrand(m.id, cfg.displayName),
          modality: 'chat',
          supportsPromptCaching: cfg.id === 'openai',
        });
        if (out.length >= 500) break;
      }
      const baseList = out.length > 0 ? out : cfg.defaultModels;
      return rankAndFilterModels(baseList, { includeAll: options?.includeAll })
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
      const msgs = request.systemPrompt
        ? [{ role: 'system', content: request.systemPrompt }, ...normalizedTurns]
        : normalizedTurns;

      const payload: Record<string, unknown> = {
        model: cleanModelId,
        messages: msgs,
        stream: true,
      };
      if (
        request.temperature !== undefined &&
        !usesMaxCompletionTokens(cleanModelId)
      ) {
        payload.temperature = request.temperature;
      }
      if (request.maxTokens !== undefined) {
        if (usesMaxCompletionTokens(cleanModelId)) {
          payload.max_completion_tokens = request.maxTokens;
        } else {
          payload.max_tokens = request.maxTokens;
        }
      }

      const res = await fetchWithTimeout(
        `${baseUrl}/chat/completions`,
        {
          method: 'POST',
          headers: buildHeaders(apiKey),
          body: JSON.stringify(payload),
        },
        PROVIDER_TIMEOUTS_MS.inference,
        fetchImpl,
        signal,
      );

      if (!res.ok || !res.body) {
        const upstreamDetail = !res.ok
          ? await extractSafeProviderErrorDetail(res)
          : undefined;
        throw new ProviderHttpError(cfg.id, res.status, cfg.displayName, {
          modelId: cleanModelId,
          upstreamDetail,
        });
      }

      const thinkFilter = new ThinkTagStreamFilter();

      for await (const data of parseSseDataLines(res.body)) {
        if (data === '[DONE]') {
          const rest = thinkFilter.flush();
          if (rest.reasoning) yield { type: 'reasoning', text: rest.reasoning };
          if (rest.content) yield { type: 'delta', text: rest.content };
          yield { type: 'done' };
          return;
        }
        try {
          const parsed = JSON.parse(data) as {
            choices?: Array<{
              delta?: {
                content?: string | null;
                reasoning_content?: string | null;
                reasoning?: string | null;
              };
            }>;
            usage?: { prompt_tokens?: number; completion_tokens?: number };
          };
          const deltaObj = parsed.choices?.[0]?.delta;
          const reasoningChunk =
            deltaObj?.reasoning_content ?? deltaObj?.reasoning;
          if (typeof reasoningChunk === 'string' && reasoningChunk.length > 0) {
            yield { type: 'reasoning', text: reasoningChunk };
          }
          const delta = deltaObj?.content;
          if (typeof delta === 'string' && delta.length > 0) {
            const split = thinkFilter.push(delta);
            if (split.reasoning.length > 0) {
              yield { type: 'reasoning', text: split.reasoning };
            }
            if (split.content.length > 0) {
              yield { type: 'delta', text: split.content };
            }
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
      const rest = thinkFilter.flush();
      if (rest.reasoning) yield { type: 'reasoning', text: rest.reasoning };
      if (rest.content) yield { type: 'delta', text: rest.content };
      yield { type: 'done' };
    },

    generateImage: cfg.generateImage
      ? (request, apiKey, fetchImpl = fetch) =>
          cfg.generateImage!(request, apiKey, fetchImpl, buildHeaders(apiKey))
      : undefined,

    estimateCost: estimateModelCost,
  };
}
