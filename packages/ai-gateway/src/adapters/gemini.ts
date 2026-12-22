import type { KeyValidationResult } from '@quetzalcoatl/contracts';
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

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta';

const DEFAULT_MODELS: ModelDescriptor[] = [
  {
    id: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash',
    provider: 'gemini',
    brand: 'Google',
    modality: 'multimodal',
    supportsPromptCaching: true,
  },
  {
    id: 'gemini-2.5-pro',
    label: 'Gemini 2.5 Pro',
    provider: 'gemini',
    brand: 'Google',
    modality: 'multimodal',
    supportsPromptCaching: true,
  },
];

const IMAGE_MODELS: ModelDescriptor[] = [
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

export const geminiAdapter: AIProviderAdapter = {
  id: 'gemini',
  displayName: 'Google Gemini API',
  defaultModels: DEFAULT_MODELS,
  imageModels: IMAGE_MODELS,

  async validateKey(
    apiKey: string,
    fetchImpl: typeof fetch = fetch,
  ): Promise<KeyValidationResult> {
    const checkedAt = new Date().toISOString();
    const startedAt = Date.now();
    try {
      const res = await fetchImpl(
        `${GEMINI_BASE}/models?key=${encodeURIComponent(apiKey)}`,
      );
      const latencyMs = Math.max(0, Date.now() - startedAt);
      if (!res.ok) {
        const info = describeProviderHttpStatus(res.status, 'Google Gemini API');
        return {
          valid: false,
          provider: 'gemini',
          checkedAt,
          statusCode: res.status,
          statusLabel: info.statusLabel,
          reason: info.reason,
          latencyMs,
        };
      }
      const json = (await res.json()) as { models?: unknown[] };
      return {
        valid: true,
        provider: 'gemini',
        checkedAt,
        statusCode: res.status,
        statusLabel: 'OK',
        latencyMs,
        availableModelsCount: Array.isArray(json.models)
          ? json.models.length
          : DEFAULT_MODELS.length,
      };
    } catch (err) {
      return {
        valid: false,
        provider: 'gemini',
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
      throw new ProviderHttpError('gemini', res.status, 'Google Gemini API');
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

    if (request.modelId.startsWith('imagen-')) {
      const url = `${GEMINI_BASE}/models/${encodeURIComponent(request.modelId)}:predict?key=${encodeURIComponent(apiKey)}`;
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instances: [{ prompt: request.prompt }],
          parameters: { sampleCount: 1, aspectRatio },
        }),
      });
      if (!res.ok) {
        throw new ProviderHttpError('gemini', res.status, 'Google Gemini API');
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

    const url = `${GEMINI_BASE}/models/${encodeURIComponent(request.modelId)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
        generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
      }),
    });
    if (!res.ok) {
      throw new ProviderHttpError('gemini', res.status, 'Google Gemini API');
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
    const textPart = parts.find((p) => typeof p.text === 'string' && p.text.trim());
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
