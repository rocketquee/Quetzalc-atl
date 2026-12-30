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
  type NormalizedImageRequest,
  type NormalizedImageResult,
  type ProviderAdapterDefinition,
  type StreamChunk,
  type ValidateKeyOptions,
} from '../types.js';
import { normalizeBaseUrl, sanitizeCustomHeaders } from '../url-security.js';

export const GEMINI_DEFAULT_BASE =
  'https://generativelanguage.googleapis.com/v1beta';

/**
 * Strips any leading `models/` prefix so URLs never become `models/models/...`.
 */
export function normalizeGeminiModelId(raw: string): string {
  return raw.trim().replace(/^models\//i, '');
}

export const GEMINI_DEFAULT_MODELS: ModelDescriptor[] = [
  {
    id: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    provider: 'gemini',
    brand: 'Google',
    modality: 'multimodal',
    supportsPromptCaching: true,
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    provider: 'gemini',
    brand: 'Google',
    modality: 'multimodal',
    supportsPromptCaching: true,
  },
  {
    id: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash',
    provider: 'gemini',
    brand: 'Google',
    modality: 'multimodal',
    supportsPromptCaching: true,
  },
];

export const GEMINI_IMAGE_MODELS: ModelDescriptor[] = [
  {
    id: 'imagen-3.0-generate-002',
    label: 'Imagen 3',
    provider: 'gemini',
    brand: 'Google',
    modality: 'image',
    supportsPromptCaching: false,
  },
  {
    id: 'gemini-2.0-flash-preview-image-generation',
    label: 'Gemini 2.0 Flash Image',
    provider: 'gemini',
    brand: 'Google',
    modality: 'image',
    supportsPromptCaching: false,
  },
];

export function createGeminiAdapter(
  def: ProviderAdapterDefinition,
): AIProviderAdapter {
  const baseUrl = normalizeBaseUrl(def.baseUrl);
  const safeExtraHeaders = sanitizeCustomHeaders(def.extraHeaders);

  const authHeaders = (apiKey: string): Record<string, string> => ({
    'Content-Type': 'application/json',
    ...safeExtraHeaders,
    'x-goog-api-key': apiKey.trim(),
  });

  return {
    id: def.id,
    displayName: def.displayName,
    protocol: 'google-gemini',
    baseUrl,
    requiresApiKey: def.requiresApiKey,
    capabilities: def.capabilities,
    priority: def.priority,
    defaultModels: def.defaultModels,
    imageModels: def.imageModels,

    async validateKey(
      apiKey: string,
      fetchImpl: typeof fetch = fetch,
      options?: ValidateKeyOptions,
    ): Promise<KeyValidationResult> {
      const checkedAt = new Date().toISOString();
      const startedAt = Date.now();
      const initialModelId = options?.modelId?.trim()
        ? normalizeGeminiModelId(options.modelId)
        : def.defaultModels[0]?.id;
      let availableModelsCount: number | undefined;
      let liveRankedModelIds: string[] = [];

      // Level 1: Auth / Network via GET /models using header (never expose key in query string)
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
            models?: Array<{
              name?: string;
              displayName?: string;
              supportedGenerationMethods?: string[];
            }>;
          };
          const rawList = Array.isArray(json.models) ? json.models : [];
          availableModelsCount =
            rawList.length > 0 ? rawList.length : def.defaultModels.length;
          const descriptors: ModelDescriptor[] = rawList
            .filter(
              (m) =>
                typeof m.name === 'string' &&
                (!Array.isArray(m.supportedGenerationMethods) ||
                  m.supportedGenerationMethods.length === 0 ||
                  m.supportedGenerationMethods.includes('generateContent')),
            )
            .map((m) => {
              const cleanId = normalizeGeminiModelId(m.name!);
              return {
                id: cleanId,
                label: m.displayName ?? cleanId,
                provider: def.id,
                brand: 'Google',
                modality: 'multimodal' as const,
                supportsPromptCaching: true,
              };
            });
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
            `${baseUrl}/models/${encodeURIComponent(currentModelId)}:generateContent`,
            {
              method: 'POST',
              headers: authHeaders(apiKey),
              body: JSON.stringify({
                contents: [
                  { role: 'user', parts: [{ text: 'Responde solo: OK' }] },
                ],
                generationConfig: { maxOutputTokens: 5 },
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
        models?: Array<{
          name?: string;
          displayName?: string;
          supportedGenerationMethods?: string[];
        }>;
      };
      if (!Array.isArray(json.models) || json.models.length === 0) {
        return rankAndFilterModels(def.defaultModels, {
          includeAll: options?.includeAll,
        }).models;
      }
      const out: ModelDescriptor[] = [];
      for (const m of json.models) {
        if (typeof m.name !== 'string') continue;
        if (
          !options?.includeAll &&
          Array.isArray(m.supportedGenerationMethods) &&
          m.supportedGenerationMethods.length > 0 &&
          !m.supportedGenerationMethods.includes('generateContent')
        ) {
          continue;
        }
        const cleanId = normalizeGeminiModelId(m.name);
        out.push({
          id: cleanId,
          label: m.displayName ?? cleanId,
          provider: def.id,
          brand: 'Google',
          modality: 'multimodal',
          supportsPromptCaching: true,
        });
        if (out.length >= 500) break;
      }
      const baseList = out.length > 0 ? out : def.defaultModels;
      return rankAndFilterModels(baseList, { includeAll: options?.includeAll })
        .models;
    },

    async *streamCompletion(
      request: NormalizedChatRequest,
      apiKey: string,
      fetchImpl: typeof fetch = fetch,
      signal?: AbortSignal,
    ): AsyncIterable<StreamChunk> {
      const cleanModelId = normalizeGeminiModelId(request.modelId);
      const isGemma = cleanModelId.toLowerCase().startsWith('gemma');
      const normalizedTurns = normalizeTurnSequence(request.messages);

      const contents = normalizedTurns.map((m, idx) => {
        const text =
          isGemma && idx === 0 && request.systemPrompt && m.role === 'user'
            ? `${request.systemPrompt}\n\n---\n\n${m.content}`
            : m.content;
        return {
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text }],
        };
      });

      const generationConfig: Record<string, unknown> = {};
      if (request.temperature !== undefined) {
        generationConfig.temperature = request.temperature;
      }
      if (request.maxTokens !== undefined) {
        generationConfig.maxOutputTokens = request.maxTokens;
      }

      const body: Record<string, unknown> = { contents };
      if (Object.keys(generationConfig).length > 0) {
        body.generationConfig = generationConfig;
      }
      if (request.systemPrompt && !isGemma) {
        body.systemInstruction = { parts: [{ text: request.systemPrompt }] };
      }

      const url = `${baseUrl}/models/${encodeURIComponent(cleanModelId)}:streamGenerateContent?alt=sse`;
      const res = await fetchWithTimeout(
        url,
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
        if (!data || data === '[DONE]') continue;
        try {
          const parsed = JSON.parse(data) as {
            candidates?: Array<{
              content?: { parts?: Array<{ text?: string; thought?: boolean }> };
            }>;
            usageMetadata?: {
              promptTokenCount?: number;
              candidatesTokenCount?: number;
              cachedContentTokenCount?: number;
            };
          };
          const parts = parsed.candidates?.[0]?.content?.parts ?? [];
          for (const part of parts) {
            if (typeof part.text === 'string' && part.text.length > 0) {
              if (part.thought) {
                yield { type: 'reasoning', text: part.text };
              } else {
                yield { type: 'delta', text: part.text };
              }
            }
          }
          if (parsed.usageMetadata) {
            const usage = {
              promptTokens: parsed.usageMetadata.promptTokenCount ?? 0,
              completionTokens: parsed.usageMetadata.candidatesTokenCount ?? 0,
              cachedPromptTokens:
                parsed.usageMetadata.cachedContentTokenCount ?? 0,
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

    async generateImage(
      request: NormalizedImageRequest,
      apiKey: string,
      fetchImpl: typeof fetch = fetch,
    ): Promise<NormalizedImageResult> {
      const aspectRatio =
        request.aspectRatio ??
        (request.size === '1536x1024'
          ? '16:9'
          : request.size === '1024x1536'
            ? '9:16'
            : '1:1');

      const cleanModelId = normalizeGeminiModelId(request.modelId);
      if (cleanModelId.startsWith('imagen-')) {
        const url = `${baseUrl}/models/${encodeURIComponent(cleanModelId)}:predict`;
        const res = await fetchWithTimeout(
          url,
          {
            method: 'POST',
            headers: authHeaders(apiKey),
            body: JSON.stringify({
              instances: [{ prompt: request.prompt }],
              parameters: { sampleCount: 1, aspectRatio },
            }),
          },
          PROVIDER_TIMEOUTS_MS.inference,
          fetchImpl,
        );
        if (!res.ok) {
          throw new ProviderHttpError(def.id, res.status, def.displayName);
        }
        const json = (await res.json()) as {
          predictions?: Array<{
            bytesBase64Encoded?: string;
            mimeType?: string;
          }>;
        };
        const pred = json.predictions?.[0];
        if (!pred?.bytesBase64Encoded) {
          throw new Error('Google Imagen no devolvió bytesBase64Encoded.');
        }
        const mimeType = pred.mimeType ?? 'image/png';
        return {
          provider: 'gemini',
          modelId: request.modelId,
          prompt: request.prompt,
          revisedPrompt: null,
          imageUrl: null,
          dataUrl: `data:${mimeType};base64,${pred.bytesBase64Encoded}`,
          mimeType,
          estimatedCostUsd: 0.03,
        };
      }

      const url = `${baseUrl}/models/${encodeURIComponent(cleanModelId)}:generateContent`;
      const res = await fetchWithTimeout(
        url,
        {
          method: 'POST',
          headers: authHeaders(apiKey),
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
            generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
          }),
        },
        PROVIDER_TIMEOUTS_MS.inference,
        fetchImpl,
      );
      if (!res.ok) {
        throw new ProviderHttpError(def.id, res.status, def.displayName);
      }
      const json = (await res.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{
              text?: string;
              inlineData?: { mimeType?: string; data?: string };
            }>;
          };
        }>;
      };
      const parts = json.candidates?.[0]?.content?.parts ?? [];
      const imgPart = parts.find((p) => p.inlineData?.data);
      if (!imgPart?.inlineData?.data) {
        throw new Error('Google Gemini no devolvió inlineData de imagen.');
      }
      const mimeType = imgPart.inlineData.mimeType ?? 'image/png';
      const textPart = parts.find(
        (p) => typeof p.text === 'string' && p.text.trim(),
      );
      return {
        provider: 'gemini',
        modelId: request.modelId,
        prompt: request.prompt,
        revisedPrompt: textPart?.text?.trim() ?? null,
        imageUrl: null,
        dataUrl: `data:${mimeType};base64,${imgPart.inlineData.data}`,
        mimeType,
        estimatedCostUsd: 0.03,
      };
    },

    estimateCost: estimateModelCost,
  };
}
