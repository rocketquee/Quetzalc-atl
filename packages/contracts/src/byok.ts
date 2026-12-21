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
});
export type KeyValidationResult = z.infer<typeof KeyValidationResultSchema>;
