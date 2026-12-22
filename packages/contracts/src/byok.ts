import { z } from 'zod';

export const AI_PROVIDERS = [
  'openai',
  'gemini',
  'anthropic',
  'groq',
  'openrouter',
] as const;
export const AIProviderSchema = z.enum(AI_PROVIDERS);
export type AIProvider = z.infer<typeof AIProviderSchema>;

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

export const KeyValidationResultSchema = z.object({
  valid: z.boolean(),
  provider: AIProviderSchema,
  checkedAt: z.string(),
  reason: z.string().optional(),
  availableModelsCount: z.number().int().nonnegative().optional(),
  statusCode: z.number().int().optional(),
  statusLabel: z.string().optional(),
  source: EffectiveKeySourceSchema.optional(),
  latencyMs: z.number().int().nonnegative().optional(),
});
export type KeyValidationResult = z.infer<typeof KeyValidationResultSchema>;

export const TestProviderKeyRequestSchema = z.object({
  provider: AIProviderSchema,
  keyId: z.string().min(1).max(120).optional(),
  scope: ByokScopeSchema.optional(),
  apiKey: z.string().min(8).max(512).optional(),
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

export const ProviderAvailabilitySchema = z.object({
  provider: AIProviderSchema,
  displayName: z.string(),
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
