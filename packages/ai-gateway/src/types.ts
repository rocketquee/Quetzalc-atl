import type {
  AIProtocol,
  AIProvider,
  ChatMessageInput,
  ImageProvider,
  KeyValidationResult,
  ModelModality,
  ProviderCapabilities,
  ProviderErrorCode,
} from '@quetzalcoatl/contracts';
import { classifyProviderHttpStatus } from './http-utils.js';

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
  provider: ImageProvider;
  modelId: string;
  prompt: string;
  size: '1024x1024' | '1536x1024' | '1024x1536';
  aspectRatio?: '1:1' | '16:9' | '9:16';
}

export interface NormalizedImageResult {
  provider: ImageProvider;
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
  | { type: 'reasoning'; text: string }
  | { type: 'usage'; usage: TokenUsage; cost: CostEstimate }
  | { type: 'done' };

export interface ValidateKeyOptions {
  modelId?: string;
  skipInferenceCheck?: boolean;
  signal?: AbortSignal;
}

export interface ListModelsOptions {
  strict?: boolean;
  includeAll?: boolean;
  signal?: AbortSignal;
}

export interface ProviderAdapterDefinition {
  id: AIProvider;
  displayName: string;
  protocol: AIProtocol;
  baseUrl: string;
  requiresApiKey: boolean;
  capabilities: ProviderCapabilities;
  priority: number;
  defaultModels: ModelDescriptor[];
  imageModels?: ModelDescriptor[];
  extraHeaders?: Record<string, string>;
}

export function describeProviderHttpStatus(
  status: number,
  displayName: string,
): { statusLabel: string; reason: string; code: ProviderErrorCode } {
  const info = classifyProviderHttpStatus(status, displayName);
  return {
    statusLabel: info.statusLabel,
    reason: info.reason,
    code: info.code,
  };
}

export interface ProviderHttpErrorOptions {
  modelId?: string;
  upstreamDetail?: string;
}

export class ProviderHttpError extends Error {
  readonly statusCode: number;
  readonly statusLabel: string;
  readonly errorCode: ProviderErrorCode;
  readonly provider: AIProvider;
  readonly modelId?: string;
  readonly upstreamDetail?: string;

  constructor(
    provider: AIProvider,
    statusCode: number,
    displayName: string,
    options?: ProviderHttpErrorOptions,
  ) {
    const info = classifyProviderHttpStatus(statusCode, displayName);
    const modelId = options?.modelId?.trim() || undefined;
    const upstreamDetail = options?.upstreamDetail?.trim() || undefined;
    let message = info.reason;
    if (modelId && (statusCode === 410 || statusCode === 404)) {
      message =
        statusCode === 410
          ? `El modelo seleccionado (${modelId}) ya fue retirado por el proveedor. Selecciona otro modelo en el selector.`
          : `Modelo no encontrado (${modelId}) en ${displayName}. Selecciona otro modelo en el selector o verifica la Base URL.`;
    } else if (modelId) {
      message = `${info.reason} (modelo: ${modelId})`;
    }
    super(message);
    this.name = 'ProviderHttpError';
    this.provider = provider;
    this.statusCode = statusCode;
    this.statusLabel = info.statusLabel;
    this.errorCode = info.code;
    this.modelId = modelId;
    this.upstreamDetail = upstreamDetail;
  }
}

export interface AIProviderAdapter {
  readonly id: AIProvider;
  readonly displayName: string;
  readonly protocol: AIProtocol;
  readonly baseUrl: string;
  readonly requiresApiKey: boolean;
  readonly capabilities: ProviderCapabilities;
  readonly priority: number;
  readonly defaultModels: ModelDescriptor[];
  readonly imageModels?: ModelDescriptor[];
  validateKey(
    apiKey: string,
    fetchImpl?: typeof fetch,
    options?: ValidateKeyOptions,
  ): Promise<KeyValidationResult>;
  listModels(
    apiKey: string,
    fetchImpl?: typeof fetch,
    options?: ListModelsOptions,
  ): Promise<ModelDescriptor[]>;
  streamCompletion(
    request: NormalizedChatRequest,
    apiKey: string,
    fetchImpl?: typeof fetch,
    signal?: AbortSignal,
  ): AsyncIterable<StreamChunk>;
  generateImage?(
    request: NormalizedImageRequest,
    apiKey: string,
    fetchImpl?: typeof fetch,
  ): Promise<NormalizedImageResult>;
  estimateCost(usage: TokenUsage, modelId: string): CostEstimate;
}
