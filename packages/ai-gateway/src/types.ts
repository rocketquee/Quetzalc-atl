import type {
  AIProvider,
  ChatMessageInput,
  KeyValidationResult,
  ModelModality,
} from '@quetzalcoatl/contracts';

export interface ModelDescriptor {
  id: string;
  label: string;
  provider: AIProvider;
  brand?: string;
  modality?: ModelModality;
  supportsPromptCaching: boolean;
}

export interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  cachedPromptTokens?: number;
}

export interface CostEstimate {
  usd: number;
  currency: 'USD';
}

export interface NormalizedChatRequest {
  provider: AIProvider;
  modelId: string;
  systemPrompt?: string;
  messages: ChatMessageInput[];
  temperature?: number;
  maxTokens?: number;
  contextVersionId?: string;
}

export interface NormalizedImageRequest {
  provider: Extract<AIProvider, 'openrouter' | 'openai' | 'gemini'>;
  modelId: string;
  prompt: string;
  size: '1024x1024' | '1536x1024' | '1024x1536';
  aspectRatio?: '1:1' | '16:9' | '9:16';
}

export interface NormalizedImageResult {
  provider: Extract<AIProvider, 'openrouter' | 'openai' | 'gemini'>;
  modelId: string;
  prompt: string;
  revisedPrompt: string | null;
  imageUrl: string | null;
  dataUrl: string | null;
  mimeType: string;
  estimatedCostUsd: number;
}

export type StreamChunk =
  | { type: 'delta'; text: string }
  | { type: 'usage'; usage: TokenUsage; cost: CostEstimate }
  | { type: 'done' };

export function describeProviderHttpStatus(
  status: number,
  displayName: string,
): { statusLabel: string; reason: string } {
  if (status === 401 || status === 403) {
    return {
      statusLabel: '401 Llave inválida',
      reason: `401 Llave inválida o sin permisos en ${displayName}`,
    };
  }
  if (status === 429) {
    return {
      statusLabel: '429 Sin cuota',
      reason: `429 Sin cuota o límite de solicitudes excedido en ${displayName}`,
    };
  }
  return {
    statusLabel: `HTTP ${status}`,
    reason: `HTTP ${status} desde ${displayName}`,
  };
}

export class ProviderHttpError extends Error {
  readonly statusCode: number;
  readonly statusLabel: string;
  readonly provider: AIProvider;

  constructor(provider: AIProvider, statusCode: number, displayName: string) {
    const info = describeProviderHttpStatus(statusCode, displayName);
    super(info.reason);
    this.name = 'ProviderHttpError';
    this.provider = provider;
    this.statusCode = statusCode;
    this.statusLabel = info.statusLabel;
  }
}

export interface AIProviderAdapter {
  readonly id: AIProvider;
  readonly displayName: string;
  readonly defaultModels: ModelDescriptor[];
  readonly imageModels?: ModelDescriptor[];
  validateKey(apiKey: string, fetchImpl?: typeof fetch): Promise<KeyValidationResult>;
  listModels(apiKey: string, fetchImpl?: typeof fetch): Promise<ModelDescriptor[]>;
  streamCompletion(
    request: NormalizedChatRequest,
    apiKey: string,
    fetchImpl?: typeof fetch,
  ): AsyncIterable<StreamChunk>;
  generateImage?(
    request: NormalizedImageRequest,
    apiKey: string,
    fetchImpl?: typeof fetch,
  ): Promise<NormalizedImageResult>;
  estimateCost(usage: TokenUsage, modelId: string): CostEstimate;
}
