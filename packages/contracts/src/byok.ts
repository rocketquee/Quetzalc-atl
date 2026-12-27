import { z } from 'zod';

export const AI_PROTOCOLS = [
  'openai-compatible',
  'google-gemini',
  'anthropic',
  'ollama',
] as const;
export const AIProtocolSchema = z.enum(AI_PROTOCOLS);
export type AIProtocol = z.infer<typeof AIProtocolSchema>;

export const BUILTIN_AI_PROVIDERS = [
  'openai',
  'nvidia',
  'gemini',
  'anthropic',
  'groq',
  'openrouter',
  'deepseek',
  'xai',
  'mistral',
  'perplexity',
  'ollama',
  'lmstudio',
] as const;
export const AI_PROVIDERS = BUILTIN_AI_PROVIDERS;
export const BuiltinAIProviderSchema = z.enum(BUILTIN_AI_PROVIDERS);
export type BuiltinAIProvider = z.infer<typeof BuiltinAIProviderSchema>;

export const CustomProviderIdSchema = z
  .string()
  .regex(
    /^custom:[a-z0-9][a-z0-9_-]{1,63}$/,
    'ID de proveedor personalizado inválido (formato esperado: custom:<slug>)',
  );

export const AIProviderSchema = z.union([
  BuiltinAIProviderSchema,
  CustomProviderIdSchema,
]);
export type AIProvider = z.infer<typeof AIProviderSchema>;

export function isCustomProviderId(provider: string): boolean {
  return provider.startsWith('custom:');
}

export const ProviderCapabilitiesSchema = z.object({
  supportsStreaming: z.boolean().default(true),
  supportsVision: z.boolean().default(false),
  supportsTools: z.boolean().default(true),
  supportsReasoning: z.boolean().default(false),
});
export type ProviderCapabilities = z.infer<typeof ProviderCapabilitiesSchema>;

export const BYOK_STORAGE_MODES = ['server_vault', 'local_keychain'] as const;
export const ByokStorageModeSchema = z.enum(BYOK_STORAGE_MODES);
export type ByokStorageMode = z.infer<typeof ByokStorageModeSchema>;

export const BYOK_SCOPES = ['personal', 'workspace'] as const;
export const ByokScopeSchema = z.enum(BYOK_SCOPES);
export type ByokScope = z.infer<typeof ByokScopeSchema>;

export const EFFECTIVE_KEY_SOURCES = [
  'local_keychain',
  'personal_vault',
  'workspace_vault',
  'none',
] as const;
export const EffectiveKeySourceSchema = z.enum(EFFECTIVE_KEY_SOURCES);
export type EffectiveKeySource = z.infer<typeof EffectiveKeySourceSchema>;

export const PROVIDER_ERROR_CODES = [
  'OK',
  'AUTH_401',
  'BILLING_402',
  'QUOTA_429',
  'FORBIDDEN_403',
  'NOT_FOUND_404',
  'GONE_410',
  'SERVER_5XX',
  'TIMEOUT',
  'NETWORK',
  'SSRF_BLOCKED',
  'UNKNOWN',
] as const;
export const ProviderErrorCodeSchema = z.enum(PROVIDER_ERROR_CODES);
export type ProviderErrorCode = z.infer<typeof ProviderErrorCodeSchema>;

export const CreateProviderKeyRequestSchema = z
  .object({
    provider: AIProviderSchema,
    scope: ByokScopeSchema.default('personal'),
    storageMode: ByokStorageModeSchema.default('server_vault'),
    label: z.string().min(1).max(80),
    /** Required only when storageMode is 'server_vault'. Never persisted for 'local_keychain'. */
    apiKey: z.string().min(8).max(512).optional(),
    /** Optional masked suffix hint for 'local_keychain' metadata-only entries. */
    last4Hint: z.string().length(4).optional(),
    monthlyBudgetUsd: z.number().positive().max(10000).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.storageMode === 'server_vault' && !val.apiKey) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['apiKey'],
        message: 'apiKey es requerida para server_vault',
      });
    }
    if (val.storageMode === 'local_keychain' && val.scope === 'workspace') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['scope'],
        message:
          'Las llaves de workspace requieren server_vault para acceso compartido y auditorías',
      });
    }
  });
export type CreateProviderKeyRequest = z.infer<
  typeof CreateProviderKeyRequestSchema
>;

export const MaskedProviderKeySchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  ownerUserId: z.string().nullable(),
  provider: AIProviderSchema,
  scope: ByokScopeSchema,
  storageMode: ByokStorageModeSchema,
  label: z.string(),
  maskedPreview: z.string(),
  status: z.enum(['active', 'invalid', 'revoked']),
  monthlyBudgetUsd: z.number().nullable(),
  lastValidatedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type MaskedProviderKey = z.infer<typeof MaskedProviderKeySchema>;

export const KeyValidationLevelsSchema = z.object({
  authNetwork: z.enum(['ok', 'failed']),
  inference: z.enum(['ok', 'failed', 'skipped']),
});
export type KeyValidationLevels = z.infer<typeof KeyValidationLevelsSchema>;

export const KeyValidationResultSchema = z.object({
  valid: z.boolean(),
  provider: AIProviderSchema,
  checkedAt: z.string(),
  reason: z.string().optional(),
  availableModelsCount: z.number().int().nonnegative().optional(),
  statusCode: z.number().int().optional(),
  statusLabel: z.string().optional(),
  errorCode: ProviderErrorCodeSchema.optional(),
  testedModelId: z.string().optional(),
  recommendedModelId: z.string().optional(),
  fallbackApplied: z.boolean().optional(),
  levels: KeyValidationLevelsSchema.optional(),
  source: EffectiveKeySourceSchema.optional(),
  latencyMs: z.number().int().nonnegative().optional(),
});
export type KeyValidationResult = z.infer<typeof KeyValidationResultSchema>;

export const TestProviderKeyRequestSchema = z.object({
  provider: AIProviderSchema,
  keyId: z.string().min(1).max(120).optional(),
  scope: ByokScopeSchema.optional(),
  apiKey: z.string().min(1).max(512).optional(),
  modelId: z.string().min(1).max(180).optional(),
  baseUrl: z.string().min(1).max(500).optional(),
  protocol: AIProtocolSchema.optional(),
  extraHeaders: z.record(z.string().max(256)).optional(),
  skipInferenceCheck: z.boolean().optional(),
});
export type TestProviderKeyRequest = z.infer<
  typeof TestProviderKeyRequestSchema
>;

export const ModelModalitySchema = z.enum(['chat', 'image', 'multimodal']);
export type ModelModality = z.infer<typeof ModelModalitySchema>;

export const CatalogModelSchema = z.object({
  id: z.string(),
  label: z.string(),
  provider: AIProviderSchema,
  brand: z.string(),
  modality: ModelModalitySchema,
  supportsPromptCaching: z.boolean(),
});
export type CatalogModel = z.infer<typeof CatalogModelSchema>;

export const SyncProviderModelsRequestSchema = z.object({
  provider: AIProviderSchema,
  keyId: z.string().min(1).max(120).optional(),
  apiKey: z.string().min(1).max(512).optional(),
  baseUrl: z.string().min(1).max(500).optional(),
  protocol: AIProtocolSchema.optional(),
  extraHeaders: z.record(z.string().max(256)).optional(),
  includeAll: z.boolean().optional(),
});
export type SyncProviderModelsRequest = z.infer<
  typeof SyncProviderModelsRequestSchema
>;

export const SyncProviderModelsResponseSchema = z.object({
  provider: AIProviderSchema,
  models: z.array(CatalogModelSchema),
  syncedAt: z.string(),
  latencyMs: z.number().int().nonnegative(),
  count: z.number().int().nonnegative(),
  totalCount: z.number().int().nonnegative().optional(),
  filteredOutCount: z.number().int().nonnegative().optional(),
  recommendedModelId: z.string().nullable().optional(),
});
export type SyncProviderModelsResponse = z.infer<
  typeof SyncProviderModelsResponseSchema
>;

export const CustomProviderRecordSchema = z.object({
  id: z.string(),
  providerId: CustomProviderIdSchema,
  workspaceId: z.string(),
  ownerUserId: z.string().nullable(),
  scope: ByokScopeSchema,
  name: z.string().min(1).max(80),
  protocol: AIProtocolSchema,
  baseUrl: z.string(),
  defaultModel: z.string().min(1).max(180),
  requiresApiKey: z.boolean(),
  maskedPreview: z.string().nullable(),
  extraHeaders: z.record(z.string()),
  capabilities: ProviderCapabilitiesSchema,
  priority: z.number().int().min(0).max(1000).default(100),
  cachedModels: z.array(CatalogModelSchema).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CustomProviderRecord = z.infer<typeof CustomProviderRecordSchema>;

export const CreateCustomProviderRequestSchema = z.object({
  name: z.string().min(1).max(80),
  protocol: AIProtocolSchema.default('openai-compatible'),
  baseUrl: z.string().min(1).max(500),
  defaultModel: z.string().min(1).max(180),
  apiKey: z.string().max(512).optional(),
  scope: ByokScopeSchema.default('personal'),
  extraHeaders: z.record(z.string().max(256)).optional(),
  capabilities: ProviderCapabilitiesSchema.partial().optional(),
  priority: z.number().int().min(0).max(1000).optional(),
});
export type CreateCustomProviderRequest = z.infer<
  typeof CreateCustomProviderRequestSchema
>;

export const UpdateCustomProviderRequestSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  protocol: AIProtocolSchema.optional(),
  baseUrl: z.string().min(1).max(500).optional(),
  defaultModel: z.string().min(1).max(180).optional(),
  apiKey: z.string().max(512).nullable().optional(),
  extraHeaders: z.record(z.string().max(256)).optional(),
  capabilities: ProviderCapabilitiesSchema.partial().optional(),
  priority: z.number().int().min(0).max(1000).optional(),
  cachedModels: z.array(CatalogModelSchema).optional(),
});
export type UpdateCustomProviderRequest = z.infer<
  typeof UpdateCustomProviderRequestSchema
>;

export const ProviderAvailabilitySchema = z.object({
  provider: AIProviderSchema,
  displayName: z.string(),
  protocol: AIProtocolSchema.optional(),
  baseUrl: z.string().optional(),
  isCustom: z.boolean().optional(),
  requiresApiKey: z.boolean().optional(),
  capabilities: ProviderCapabilitiesSchema.optional(),
  priority: z.number().int().optional(),
  defaultModel: z.string().optional(),
  maskedPreview: z.string().nullable().optional(),
  activeSource: EffectiveKeySourceSchema,
  hasPersonalKey: z.boolean(),
  hasWorkspaceKey: z.boolean(),
  hasLocalKeychain: z.boolean(),
  supportsImages: z.boolean(),
  models: z.array(CatalogModelSchema),
});
export type ProviderAvailability = z.infer<typeof ProviderAvailabilitySchema>;

export const WorkspaceModelsResponseSchema = z.object({
  providers: z.array(ProviderAvailabilitySchema),
  availableModels: z.array(CatalogModelSchema),
  imageModels: z.array(CatalogModelSchema),
});
export type WorkspaceModelsResponse = z.infer<
  typeof WorkspaceModelsResponseSchema
>;

export const IMAGE_PROVIDERS = ['openrouter', 'openai', 'gemini'] as const;
export const ImageProviderSchema = z.enum(IMAGE_PROVIDERS);
export type ImageProvider = z.infer<typeof ImageProviderSchema>;

export const GenerateImageRequestSchema = z.object({
  prompt: z.string().min(3).max(4000),
  provider: ImageProviderSchema.optional(),
  modelId: z.string().min(1).max(160).optional(),
  size: z
    .enum(['1024x1024', '1536x1024', '1024x1536'])
    .default('1024x1024'),
  aspectRatio: z.enum(['1:1', '16:9', '9:16']).optional(),
});
export type GenerateImageRequest = z.infer<typeof GenerateImageRequestSchema>;

export const GenerateImageResponseSchema = z.object({
  provider: AIProviderSchema,
  modelId: z.string(),
  source: EffectiveKeySourceSchema,
  prompt: z.string(),
  revisedPrompt: z.string().nullable(),
  imageUrl: z.string().nullable(),
  dataUrl: z.string().nullable(),
  mimeType: z.string(),
  estimatedCostUsd: z.number().nonnegative(),
  createdAt: z.string(),
});
export type GenerateImageResponse = z.infer<typeof GenerateImageResponseSchema>;
