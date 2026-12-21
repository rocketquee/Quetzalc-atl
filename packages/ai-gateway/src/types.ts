import type {
  AIProvider,
  ChatMessageInput,
  KeyValidationResult,
} from '@quetzalcoatl/contracts';

export interface ModelDescriptor {
  id: string;
  label: string;
  provider: AIProvider;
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

export type StreamChunk =
  | { type: 'delta'; text: string }
  | { type: 'usage'; usage: TokenUsage; cost: CostEstimate }
  | { type: 'done' };

export interface AIProviderAdapter {
  readonly id: AIProvider;
  readonly displayName: string;
  readonly defaultModels: ModelDescriptor[];
  validateKey(apiKey: string, fetchImpl?: typeof fetch): Promise<KeyValidationResult>;
  listModels(apiKey: string, fetchImpl?: typeof fetch): Promise<ModelDescriptor[]>;
  streamCompletion(
    request: NormalizedChatRequest,
    apiKey: string,
    fetchImpl?: typeof fetch,
  ): AsyncIterable<StreamChunk>;
  estimateCost(usage: TokenUsage, modelId: string): CostEstimate;
}
