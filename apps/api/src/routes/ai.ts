import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import {
  AI_PROVIDERS,
  CreateCustomProviderRequestSchema,
  GenerateImageRequestSchema,
  IMAGE_PROVIDERS,
  isCustomProviderId,
  SyncProviderModelsRequestSchema,
  TestProviderKeyRequestSchema,
  UpdateCustomProviderRequestSchema,
  type AIProvider,
  type CatalogModel,
  type CustomProviderRecord,
  type EffectiveKeySource,
  type GenerateImageResponse,
  type ImageProvider,
  type ProviderAvailability,
  type SyncProviderModelsResponse,
  type WorkspaceModelsResponse,
} from '@quetzalcoatl/contracts';
import {
  classifyNetworkError,
  createAdapterFromDefinition,
  PROVIDER_TIMEOUTS_MS,
  ProviderHttpError,
  rankAndFilterModels,
  resolveEffectiveApiKey,
  sanitizeCustomHeaders,
  SsrfBlockedError,
  validateProviderBaseUrl,
  type AIProviderAdapter,
  type ModelDescriptor,
  type MultiAIRouter,
} from '@quetzalcoatl/ai-gateway';
import {
  detectLeakedSecrets,
  maskApiKey,
  type EnvelopeCipher,
} from '@quetzalcoatl/crypto';
import { authenticateRequest, requireWorkspaceRole } from '../auth/rbac.js';
import type { AppConfig } from '../config.js';
import type {
  DataStore,
  StoredCustomProvider,
  StoredProviderKey,
} from '../store/types.js';
import { safeDecryptSecret } from '../utils/safe-decrypt.js';

function maskCustomProvider(record: StoredCustomProvider): CustomProviderRecord {
  const { envelope: _neverExpose, ...publicFields } = record;
  return publicFields;
}

function slugifyProviderName(name: string): string {
  const base = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const suffix = randomUUID().slice(0, 6);
  return `custom:${base || 'provider'}-${suffix}`;
}

function parseLocalProvidersHeader(headerValue: unknown): Set<string> {
  const result = new Set<string>();
  if (typeof headerValue !== 'string' || headerValue.trim().length === 0) {
    return result;
  }
  const allowed = new Set<string>(AI_PROVIDERS);
  for (const raw of headerValue.split(',')) {
    const cleaned = raw.trim().toLowerCase();
    if (allowed.has(cleaned) || isCustomProviderId(cleaned)) {
      result.add(cleaned);
    }
  }
  return result;
}

function toCatalogModel(model: ModelDescriptor): CatalogModel {
  return {
    id: model.id,
    label: model.label,
    provider: model.provider,
    brand: model.brand ?? model.provider,
    modality: model.modality ?? 'chat',
    supportsPromptCaching: model.supportsPromptCaching,
  };
}

function buildCustomAdapter(
  record: StoredCustomProvider,
): AIProviderAdapter {
  return createAdapterFromDefinition({
    id: record.providerId,
    displayName: record.name,
    protocol: record.protocol,
    baseUrl: record.baseUrl,
    requiresApiKey: record.requiresApiKey,
    capabilities: record.capabilities,
    priority: record.priority,
    extraHeaders: record.extraHeaders,
    defaultModels: [
      {
        id: record.defaultModel,
        label: record.defaultModel,
        provider: record.providerId,
        brand: record.name,
        modality: 'chat',
        supportsPromptCaching: false,
      },
      ...record.cachedModels
        .filter((m) => m.id !== record.defaultModel)
        .map((m) => ({
          id: m.id,
          label: m.label,
          provider: record.providerId,
          brand: m.brand,
          modality: m.modality,
          supportsPromptCaching: m.supportsPromptCaching,
        })),
    ],
  });
}

function pickProviderKeys(
  records: StoredProviderKey[],
  provider: AIProvider,
): {
  personalVault: StoredProviderKey | undefined;
  workspaceVault: StoredProviderKey | undefined;
  hasLocalMeta: boolean;
} {
  const matching = records.filter(
    (k) => k.provider === provider && k.status === 'active',
  );
  return {
    personalVault: matching.find(
      (k) =>
        k.scope === 'personal' &&
        k.storageMode === 'server_vault' &&
        k.envelope !== null,
    ),
    workspaceVault: matching.find(
      (k) =>
        k.scope === 'workspace' &&
        k.storageMode === 'server_vault' &&
        k.envelope !== null,
    ),
    hasLocalMeta: matching.some(
      (k) => k.scope === 'personal' && k.storageMode === 'local_keychain',
    ),
  };
}

export async function registerAiRoutes(
  app: FastifyInstance,
  deps: {
    store: DataStore;
    config: AppConfig;
    cipher: EnvelopeCipher;
    router: MultiAIRouter;
    aiFetch?: typeof fetch;
  },
) {
  const { store, config, cipher, router, aiFetch } = deps;

  // --- Custom Providers CRUD ---
  app.get(
    '/api/workspaces/:workspaceId/ai/custom-providers',
    async (request, reply) => {
      const auth = await authenticateRequest(
        request,
        reply,
        store,
        config.jwtSecret,
      );
      if (!auth) return;
      const { workspaceId } = request.params as { workspaceId: string };
      const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
        'owner',
        'admin',
        'member',
      ]);
      if (!role) return;

      const list = await store.listCustomProviders(workspaceId, auth.userId, role);
      return reply.send({ providers: list.map(maskCustomProvider) });
    },
  );

  app.post(
    '/api/workspaces/:workspaceId/ai/custom-providers',
    async (request, reply) => {
      const auth = await authenticateRequest(
        request,
        reply,
        store,
        config.jwtSecret,
      );
      if (!auth) return;
      const { workspaceId } = request.params as { workspaceId: string };
      const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
        'owner',
        'admin',
        'member',
      ]);
      if (!role) return;

      const parsed = CreateCustomProviderRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: 'Payload inválido', details: parsed.error.flatten() });
      }

      if (
        parsed.data.scope === 'workspace' &&
        role !== 'owner' &&
        role !== 'admin'
      ) {
        return reply.code(403).send({
          error:
            'Solo owner o admin pueden crear proveedores personalizados del workspace',
        });
      }

      let safeBaseUrl: string;
      let safeHeaders: Record<string, string>;
      try {
        safeBaseUrl = validateProviderBaseUrl(parsed.data.baseUrl);
        safeHeaders = sanitizeCustomHeaders(parsed.data.extraHeaders);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Base URL o headers inválidos';
        return reply.code(400).send({ error: message, code: 'SSRF_BLOCKED' });
      }

      const rawKey = parsed.data.apiKey?.trim() ?? '';
      const hasKey = rawKey.length > 0;
      const envelope = hasKey ? await cipher.encryptSecret(rawKey) : null;
      const maskedPreview = hasKey ? maskApiKey(rawKey) : null;
      const providerId = slugifyProviderName(parsed.data.name);

      const created = await store.createCustomProvider({
        workspaceId,
        ownerUserId: parsed.data.scope === 'personal' ? auth.userId : null,
        scope: parsed.data.scope,
        providerId,
        name: parsed.data.name.trim(),
        protocol: parsed.data.protocol,
        baseUrl: safeBaseUrl,
        defaultModel: parsed.data.defaultModel.trim(),
        requiresApiKey: hasKey,
        maskedPreview,
        envelope,
        extraHeaders: safeHeaders,
        capabilities: {
          supportsStreaming:
            parsed.data.capabilities?.supportsStreaming ?? true,
          supportsVision: parsed.data.capabilities?.supportsVision ?? false,
          supportsTools: parsed.data.capabilities?.supportsTools ?? true,
          supportsReasoning:
            parsed.data.capabilities?.supportsReasoning ?? false,
        },
        priority: parsed.data.priority ?? 100,
        cachedModels: [
          {
            id: parsed.data.defaultModel.trim(),
            label: parsed.data.defaultModel.trim(),
            provider: providerId,
            brand: parsed.data.name.trim(),
            modality: 'chat',
            supportsPromptCaching: false,
          },
        ],
      });

      return reply.code(201).send({ provider: maskCustomProvider(created) });
    },
  );

  app.patch(
    '/api/workspaces/:workspaceId/ai/custom-providers/:providerId',
    async (request, reply) => {
      const auth = await authenticateRequest(
        request,
        reply,
        store,
        config.jwtSecret,
      );
      if (!auth) return;
      const { workspaceId, providerId } = request.params as {
        workspaceId: string;
        providerId: string;
      };
      const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
        'owner',
        'admin',
        'member',
      ]);
      if (!role) return;

      const existing = await store.getCustomProvider(workspaceId, providerId);
      if (!existing) {
        return reply
          .code(404)
          .send({ error: 'Proveedor personalizado no encontrado' });
      }
      if (
        existing.scope === 'workspace' &&
        role !== 'owner' &&
        role !== 'admin'
      ) {
        return reply.code(403).send({
          error:
            'Solo owner o admin pueden editar proveedores del workspace',
        });
      }
      if (
        existing.scope === 'personal' &&
        existing.ownerUserId !== auth.userId
      ) {
        return reply
          .code(403)
          .send({ error: 'No tienes permiso para editar este proveedor' });
      }

      const parsed = UpdateCustomProviderRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: 'Payload inválido', details: parsed.error.flatten() });
      }

      let safeBaseUrl = existing.baseUrl;
      let safeHeaders = existing.extraHeaders;
      try {
        if (parsed.data.baseUrl !== undefined) {
          safeBaseUrl = validateProviderBaseUrl(parsed.data.baseUrl);
        }
        if (parsed.data.extraHeaders !== undefined) {
          safeHeaders = sanitizeCustomHeaders(parsed.data.extraHeaders);
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Base URL o headers inválidos';
        return reply.code(400).send({ error: message, code: 'SSRF_BLOCKED' });
      }

      let nextEnvelope = existing.envelope;
      let nextMasked = existing.maskedPreview;
      let nextRequiresKey = existing.requiresApiKey;
      if (parsed.data.apiKey === null || parsed.data.apiKey === '') {
        nextEnvelope = null;
        nextMasked = null;
        nextRequiresKey = false;
      } else if (typeof parsed.data.apiKey === 'string') {
        const trimmed = parsed.data.apiKey.trim();
        nextEnvelope = await cipher.encryptSecret(trimmed);
        nextMasked = maskApiKey(trimmed);
        nextRequiresKey = true;
      }

      const updated = await store.updateCustomProvider(existing.id, {
        ...(parsed.data.name !== undefined ? { name: parsed.data.name.trim() } : {}),
        ...(parsed.data.protocol !== undefined
          ? { protocol: parsed.data.protocol }
          : {}),
        baseUrl: safeBaseUrl,
        ...(parsed.data.defaultModel !== undefined
          ? { defaultModel: parsed.data.defaultModel.trim() }
          : {}),
        extraHeaders: safeHeaders,
        envelope: nextEnvelope,
        maskedPreview: nextMasked,
        requiresApiKey: nextRequiresKey,
        ...(parsed.data.capabilities !== undefined
          ? {
              capabilities: {
                ...existing.capabilities,
                ...parsed.data.capabilities,
              },
            }
          : {}),
        ...(parsed.data.priority !== undefined
          ? { priority: parsed.data.priority }
          : {}),
        ...(parsed.data.cachedModels !== undefined
          ? { cachedModels: parsed.data.cachedModels }
          : {}),
      });

      return reply.send({
        provider: updated ? maskCustomProvider(updated) : maskCustomProvider(existing),
      });
    },
  );

  app.delete(
    '/api/workspaces/:workspaceId/ai/custom-providers/:providerId',
    async (request, reply) => {
      const auth = await authenticateRequest(
        request,
        reply,
        store,
        config.jwtSecret,
      );
      if (!auth) return;
      const { workspaceId, providerId } = request.params as {
        workspaceId: string;
        providerId: string;
      };
      const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
        'owner',
        'admin',
        'member',
      ]);
      if (!role) return;

      const existing = await store.getCustomProvider(workspaceId, providerId);
      if (!existing) {
        return reply
          .code(404)
          .send({ error: 'Proveedor personalizado no encontrado' });
      }
      if (
        existing.scope === 'workspace' &&
        role !== 'owner' &&
        role !== 'admin'
      ) {
        return reply.code(403).send({
          error:
            'Solo owner o admin pueden eliminar proveedores del workspace',
        });
      }
      if (
        existing.scope === 'personal' &&
        existing.ownerUserId !== auth.userId
      ) {
        return reply
          .code(403)
          .send({ error: 'No tienes permiso para eliminar este proveedor' });
      }

      await store.deleteCustomProvider(existing.id);
      return reply.send({ ok: true });
    },
  );

  // --- 2-Level Real Connection Diagnostics ---
  app.post(
    '/api/workspaces/:workspaceId/ai/keys/test',
    async (request, reply) => {
      const auth = await authenticateRequest(
        request,
        reply,
        store,
        config.jwtSecret,
      );
      if (!auth) return;
      const { workspaceId } = request.params as { workspaceId: string };
      const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
        'owner',
        'admin',
        'member',
      ]);
      if (!role) return;

      const parsed = TestProviderKeyRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: 'Payload inválido', details: parsed.error.flatten() });
      }

      const localHeader = request.headers['x-local-provider-key'];
      const localKey =
        typeof localHeader === 'string' && localHeader.trim().length > 0
          ? localHeader.trim()
          : undefined;

      let customRecord: StoredCustomProvider | null = null;
      let adapter: AIProviderAdapter;
      try {
        if (isCustomProviderId(parsed.data.provider)) {
          customRecord = await store.getCustomProvider(
            workspaceId,
            parsed.data.provider,
          );
          if (!customRecord && !parsed.data.baseUrl) {
            return reply.code(404).send({
              error: 'Proveedor personalizado no encontrado o eliminado.',
            });
          }
          if (parsed.data.baseUrl) {
            const safeUrl = validateProviderBaseUrl(parsed.data.baseUrl);
            const safeHeaders = sanitizeCustomHeaders(parsed.data.extraHeaders);
            adapter = createAdapterFromDefinition({
              id: parsed.data.provider,
              displayName: customRecord?.name ?? 'Proveedor personalizado',
              protocol:
                parsed.data.protocol ??
                customRecord?.protocol ??
                'openai-compatible',
              baseUrl: safeUrl,
              requiresApiKey: customRecord?.requiresApiKey ?? false,
              capabilities: customRecord?.capabilities ?? {
                supportsStreaming: true,
                supportsVision: false,
                supportsTools: true,
                supportsReasoning: false,
              },
              priority: customRecord?.priority ?? 100,
              extraHeaders: safeHeaders,
              defaultModels: [
                {
                  id:
                    parsed.data.modelId ??
                    customRecord?.defaultModel ??
                    'default-model',
                  label:
                    parsed.data.modelId ??
                    customRecord?.defaultModel ??
                    'default-model',
                  provider: parsed.data.provider,
                  brand: customRecord?.name ?? 'Custom',
                  modality: 'chat',
                  supportsPromptCaching: false,
                },
              ],
            });
          } else {
            adapter = buildCustomAdapter(customRecord!);
          }
        } else {
          adapter = router.getAdapter(parsed.data.provider);
          if (parsed.data.baseUrl) {
            const safeUrl = validateProviderBaseUrl(parsed.data.baseUrl);
            const safeHeaders = sanitizeCustomHeaders(parsed.data.extraHeaders);
            adapter = createAdapterFromDefinition({
              id: adapter.id,
              displayName: adapter.displayName,
              protocol: parsed.data.protocol ?? adapter.protocol,
              baseUrl: safeUrl,
              requiresApiKey: adapter.requiresApiKey,
              capabilities: adapter.capabilities,
              priority: adapter.priority,
              extraHeaders: safeHeaders,
              defaultModels: adapter.defaultModels,
              imageModels: adapter.imageModels,
            });
          }
        }
      } catch (err) {
        if (err instanceof SsrfBlockedError) {
          return reply.code(400).send({
            error: err.message,
            validation: {
              valid: false,
              provider: parsed.data.provider,
              checkedAt: new Date().toISOString(),
              statusLabel: 'URL bloqueada (SSRF)',
              errorCode: 'SSRF_BLOCKED',
              reason: err.message,
              levels: { authNetwork: 'failed', inference: 'skipped' },
            },
          });
        }
        return reply.code(400).send({
          error:
            err instanceof Error ? err.message : 'Proveedor inválido',
        });
      }

      let plaintextKey: string | undefined;
      let resolvedSource: EffectiveKeySource = 'none';
      let targetRecordId: string | undefined;

      let decryptErrorMessage: string | undefined;

      if (parsed.data.keyId) {
        const record = await store.getProviderKeyById(parsed.data.keyId);
        if (!record || record.workspaceId !== workspaceId) {
          return reply.code(404).send({ error: 'Llave no encontrada' });
        }
        if (
          record.scope === 'personal' &&
          record.ownerUserId !== auth.userId
        ) {
          return reply.code(403).send({ error: 'Acceso denegado a esta llave' });
        }
        targetRecordId = record.id;
        if (record.storageMode === 'local_keychain') {
          if (!localKey) {
            return reply.code(400).send({
              error:
                'Para probar una llave local_keychain envía el header efímero x-local-provider-key.',
              source: 'none',
            });
          }
          plaintextKey = localKey;
          resolvedSource = 'local_keychain';
        } else if (record.envelope) {
          const dec = await safeDecryptSecret(cipher, record.envelope);
          if (!dec.ok) {
            return reply.code(400).send({
              error: dec.error,
              code: 'KMS_DECRYPT_FAILED',
              validation: {
                valid: false,
                provider: parsed.data.provider,
                checkedAt: new Date().toISOString(),
                statusLabel: 'Re-guardar llave (KMS)',
                errorCode: 'AUTH_401',
                source:
                  record.scope === 'workspace'
                    ? 'workspace_vault'
                    : 'personal_vault',
                reason: dec.error,
                levels: { authNetwork: 'failed', inference: 'skipped' },
              },
            });
          }
          plaintextKey = dec.value;
          resolvedSource =
            record.scope === 'workspace' ? 'workspace_vault' : 'personal_vault';
        }
      } else if (parsed.data.apiKey) {
        plaintextKey = parsed.data.apiKey.trim();
        resolvedSource =
          parsed.data.scope === 'workspace'
            ? 'workspace_vault'
            : 'personal_vault';
      } else {
        const storedKeys = await store.listProviderKeys(
          workspaceId,
          auth.userId,
          role,
        );
        const { personalVault, workspaceVault } = pickProviderKeys(
          storedKeys,
          parsed.data.provider,
        );

        let personalVaultKey: string | undefined;
        const personalEnv =
          personalVault?.envelope ??
          (customRecord?.scope === 'personal' ? customRecord.envelope : null);
        if (personalEnv) {
          const dec = await safeDecryptSecret(cipher, personalEnv);
          if (dec.ok) personalVaultKey = dec.value;
          else decryptErrorMessage = dec.error;
        }

        let workspaceVaultKey: string | undefined;
        const workspaceEnv =
          workspaceVault?.envelope ??
          (customRecord?.scope === 'workspace' ? customRecord.envelope : null);
        if (workspaceEnv) {
          const dec = await safeDecryptSecret(cipher, workspaceEnv);
          if (dec.ok) workspaceVaultKey = dec.value;
          else decryptErrorMessage ??= dec.error;
        }

        const effective = resolveEffectiveApiKey({
          provider: parsed.data.provider,
          localPassThroughKey: localKey,
          personalVaultKey,
          workspaceVaultKey,
        });

        if (effective) {
          plaintextKey = effective.apiKey;
          resolvedSource = effective.source;
          targetRecordId =
            effective.source === 'personal_vault'
              ? personalVault?.id
              : effective.source === 'workspace_vault'
                ? workspaceVault?.id
                : undefined;
        }
      }

      if (!plaintextKey && adapter.requiresApiKey) {
        if (decryptErrorMessage) {
          return reply.code(400).send({
            error: decryptErrorMessage,
            code: 'KMS_DECRYPT_FAILED',
            validation: {
              valid: false,
              provider: parsed.data.provider,
              checkedAt: new Date().toISOString(),
              statusLabel: 'Re-guardar llave (KMS)',
              errorCode: 'AUTH_401',
              source: 'none',
              reason: decryptErrorMessage,
              levels: { authNetwork: 'failed', inference: 'skipped' },
            },
          });
        }
        return reply.code(400).send({
          error: `No hay API key disponible para ${parsed.data.provider}.`,
          validation: {
            valid: false,
            provider: parsed.data.provider,
            checkedAt: new Date().toISOString(),
            statusLabel: 'Sin llave',
            errorCode: 'AUTH_401',
            source: 'none',
            reason: `Configura una llave personal o de workspace para ${adapter.displayName}.`,
            levels: { authNetwork: 'failed', inference: 'skipped' },
          },
        });
      }

      const validation = await adapter.validateKey(plaintextKey ?? '', aiFetch, {
        modelId: parsed.data.modelId ?? customRecord?.defaultModel,
        skipInferenceCheck: parsed.data.skipInferenceCheck,
      });

      // Update key status only on explicit auth failures (401/403), never on transient 429 quota limits or timeouts.
      if (targetRecordId) {
        if (validation.valid) {
          await store.updateProviderKeyValidation(targetRecordId, 'active');
        } else if (
          validation.statusCode === 401 ||
          validation.statusCode === 403
        ) {
          await store.updateProviderKeyValidation(targetRecordId, 'invalid');
        }
      }

      return reply.send({
        validation: {
          ...validation,
          source: resolvedSource,
        },
      });
    },
  );

  // --- Dynamic Model Discovery ---
  app.post(
    '/api/workspaces/:workspaceId/ai/models/sync',
    async (request, reply) => {
      const auth = await authenticateRequest(
        request,
        reply,
        store,
        config.jwtSecret,
      );
      if (!auth) return;
      const { workspaceId } = request.params as { workspaceId: string };
      const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
        'owner',
        'admin',
        'member',
      ]);
      if (!role) return;

      const parsed = SyncProviderModelsRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: 'Payload inválido', details: parsed.error.flatten() });
      }

      let customRecord: StoredCustomProvider | null = null;
      let adapter: AIProviderAdapter;
      try {
        if (isCustomProviderId(parsed.data.provider)) {
          customRecord = await store.getCustomProvider(
            workspaceId,
            parsed.data.provider,
          );
          if (!customRecord && !parsed.data.baseUrl) {
            return reply.code(404).send({
              error: 'Proveedor personalizado no encontrado.',
            });
          }
          if (parsed.data.baseUrl) {
            const safeUrl = validateProviderBaseUrl(parsed.data.baseUrl);
            const safeHeaders = sanitizeCustomHeaders(parsed.data.extraHeaders);
            adapter = createAdapterFromDefinition({
              id: parsed.data.provider,
              displayName: customRecord?.name ?? 'Proveedor personalizado',
              protocol:
                parsed.data.protocol ??
                customRecord?.protocol ??
                'openai-compatible',
              baseUrl: safeUrl,
              requiresApiKey: customRecord?.requiresApiKey ?? false,
              capabilities: customRecord?.capabilities ?? {
                supportsStreaming: true,
                supportsVision: false,
                supportsTools: true,
                supportsReasoning: false,
              },
              priority: customRecord?.priority ?? 100,
              extraHeaders: safeHeaders,
              defaultModels: [],
            });
          } else {
            adapter = buildCustomAdapter(customRecord!);
          }
        } else {
          adapter = router.getAdapter(parsed.data.provider);
        }
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof Error ? err.message : 'Base URL inválida',
          code: 'SSRF_BLOCKED',
        });
      }

      const localHeader = request.headers['x-local-provider-key'];
      const localKey =
        typeof localHeader === 'string' && localHeader.trim().length > 0
          ? localHeader.trim()
          : undefined;

      let apiKey = parsed.data.apiKey?.trim() ?? localKey;
      let syncDecryptError: string | undefined;
      if (!apiKey) {
        const storedKeys = await store.listProviderKeys(
          workspaceId,
          auth.userId,
          role,
        );
        const { personalVault, workspaceVault } = pickProviderKeys(
          storedKeys,
          parsed.data.provider,
        );
        let personalVaultKey: string | undefined;
        const personalEnv =
          personalVault?.envelope ??
          (customRecord?.scope === 'personal' ? customRecord.envelope : null);
        if (personalEnv) {
          const dec = await safeDecryptSecret(cipher, personalEnv);
          if (dec.ok) personalVaultKey = dec.value;
          else syncDecryptError = dec.error;
        }
        let workspaceVaultKey: string | undefined;
        const workspaceEnv =
          workspaceVault?.envelope ??
          (customRecord?.scope === 'workspace' ? customRecord.envelope : null);
        if (workspaceEnv) {
          const dec = await safeDecryptSecret(cipher, workspaceEnv);
          if (dec.ok) workspaceVaultKey = dec.value;
          else syncDecryptError ??= dec.error;
        }
        apiKey = resolveEffectiveApiKey({
          provider: parsed.data.provider,
          localPassThroughKey: localKey,
          personalVaultKey,
          workspaceVaultKey,
        })?.apiKey;
      }

      if (!apiKey && adapter.requiresApiKey) {
        if (syncDecryptError) {
          return reply.code(400).send({
            error: syncDecryptError,
            code: 'KMS_DECRYPT_FAILED',
          });
        }
        return reply.code(400).send({
          error: `Configura una API key para ${adapter.displayName} antes de sincronizar modelos.`,
        });
      }

      const startedAt = Date.now();
      try {
        const discovered = await adapter.listModels(apiKey ?? '', aiFetch, {
          strict: true,
          includeAll: true,
        });
        const ranked = rankAndFilterModels(discovered, {
          includeAll: parsed.data.includeAll,
        });
        const models = ranked.models.map(toCatalogModel);
        const latencyMs = Math.max(0, Date.now() - startedAt);
        const syncedAt = new Date().toISOString();

        if (customRecord) {
          await store.updateCustomProvider(customRecord.id, {
            cachedModels: models,
          });
        }

        const payload: SyncProviderModelsResponse = {
          provider: parsed.data.provider,
          models,
          syncedAt,
          latencyMs,
          count: models.length,
          totalCount: ranked.totalCount,
          filteredOutCount: ranked.filteredOutCount,
          recommendedModelId: ranked.recommendedModelId,
        };
        return reply.send(payload);
      } catch (err) {
        if (err instanceof ProviderHttpError) {
          const status =
            err.statusCode === 401 ||
            err.statusCode === 402 ||
            err.statusCode === 403 ||
            err.statusCode === 404 ||
            err.statusCode === 429
              ? err.statusCode
              : 502;
          return reply.code(status).send({
            error: err.message,
            statusCode: err.statusCode,
            statusLabel: err.statusLabel,
            errorCode: err.errorCode,
          });
        }
        const net = classifyNetworkError(
          err,
          adapter.displayName,
          PROVIDER_TIMEOUTS_MS.models,
        );
        return reply.code(502).send({
          error: net.reason,
          statusLabel: net.statusLabel,
          errorCode: net.code,
        });
      }
    },
  );

  // --- Unified Models Catalog ---
  app.get('/api/workspaces/:workspaceId/ai/models', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;
    const { workspaceId } = request.params as { workspaceId: string };
    const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
      'owner',
      'admin',
      'member',
    ]);
    if (!role) return;

    const workspace = await store.getWorkspace(workspaceId);
    const allowedProviders = new Set<string>(
      workspace?.allowedProviders ?? [...AI_PROVIDERS],
    );
    const localProviders = parseLocalProvidersHeader(
      request.headers['x-local-providers'],
    );
    const [storedKeys, customList] = await Promise.all([
      store.listProviderKeys(workspaceId, auth.userId, role),
      store.listCustomProviders(workspaceId, auth.userId, role),
    ]);

    const providers: ProviderAvailability[] = [];
    const availableModels: CatalogModel[] = [];
    const imageModels: CatalogModel[] = [];

    for (const info of router.listSupportedProviders()) {
      if (!allowedProviders.has(info.id)) continue;
      const { personalVault, workspaceVault, hasLocalMeta } = pickProviderKeys(
        storedKeys,
        info.id,
      );
      const hasLocalKeychain = localProviders.has(info.id) || hasLocalMeta;
      const hasPersonalKey = Boolean(personalVault);
      const hasWorkspaceKey = Boolean(workspaceVault);

      const activeSource: EffectiveKeySource = hasLocalKeychain
        ? 'local_keychain'
        : hasPersonalKey
          ? 'personal_vault'
          : hasWorkspaceKey
            ? 'workspace_vault'
            : 'none';

      const rankedDefaults = rankAndFilterModels(
        info.defaultModels.map(toCatalogModel),
      ).models;
      const combinedModels = [
        ...rankedDefaults,
        ...info.imageModels.map(toCatalogModel),
      ];

      providers.push({
        provider: info.id,
        displayName: info.displayName,
        protocol: info.protocol,
        baseUrl: info.baseUrl,
        isCustom: false,
        requiresApiKey: info.requiresApiKey,
        capabilities: info.capabilities,
        priority: info.priority,
        defaultModel: rankedDefaults[0]?.id,
        maskedPreview:
          personalVault?.maskedPreview ?? workspaceVault?.maskedPreview ?? null,
        activeSource,
        hasPersonalKey,
        hasWorkspaceKey,
        hasLocalKeychain,
        supportsImages: info.supportsImages,
        models: combinedModels,
      });

      if (activeSource !== 'none' || !info.requiresApiKey) {
        availableModels.push(...rankedDefaults);
        imageModels.push(...info.imageModels.map(toCatalogModel));
      }
    }

    for (const custom of customList) {
      const { personalVault, workspaceVault, hasLocalMeta } = pickProviderKeys(
        storedKeys,
        custom.providerId,
      );
      const hasLocalKeychain =
        localProviders.has(custom.providerId) || hasLocalMeta;
      const hasPersonalKey =
        Boolean(personalVault) ||
        (custom.scope === 'personal' && Boolean(custom.envelope));
      const hasWorkspaceKey =
        Boolean(workspaceVault) ||
        (custom.scope === 'workspace' && Boolean(custom.envelope));

      const activeSource: EffectiveKeySource = hasLocalKeychain
        ? 'local_keychain'
        : hasPersonalKey
          ? 'personal_vault'
          : hasWorkspaceKey
            ? 'workspace_vault'
            : 'none';

      const mergedModels: CatalogModel[] = [
        {
          id: custom.defaultModel,
          label: custom.defaultModel,
          provider: custom.providerId,
          brand: custom.name,
          modality: 'chat',
          supportsPromptCaching: false,
        },
        ...custom.cachedModels.filter((m) => m.id !== custom.defaultModel),
      ];

      providers.push({
        provider: custom.providerId,
        displayName: custom.name,
        protocol: custom.protocol,
        baseUrl: custom.baseUrl,
        isCustom: true,
        requiresApiKey: custom.requiresApiKey,
        capabilities: custom.capabilities,
        priority: custom.priority,
        defaultModel: custom.defaultModel,
        maskedPreview: custom.maskedPreview,
        activeSource,
        hasPersonalKey,
        hasWorkspaceKey,
        hasLocalKeychain,
        supportsImages: false,
        models: mergedModels,
      });

      if (activeSource !== 'none' || !custom.requiresApiKey) {
        availableModels.push(...mergedModels);
      }
    }

    const response: WorkspaceModelsResponse = {
      providers,
      availableModels,
      imageModels,
    };
    return reply.send(response);
  });

  app.post('/api/workspaces/:workspaceId/ai/images', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;
    const { workspaceId } = request.params as { workspaceId: string };
    const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
      'owner',
      'admin',
      'member',
    ]);
    if (!role) return;

    const workspace = await store.getWorkspace(workspaceId);
    if (!workspace) {
      return reply.code(404).send({ error: 'Workspace no encontrado' });
    }

    const parsed = GenerateImageRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: 'Payload inválido', details: parsed.error.flatten() });
    }

    const secretHits = detectLeakedSecrets(parsed.data.prompt);
    if (secretHits.length > 0) {
      return reply.code(400).send({
        error:
          'Bloqueado por seguridad: el prompt de imagen parece contener un secreto.',
        findings: secretHits,
      });
    }

    const storedKeys = await store.listProviderKeys(
      workspaceId,
      auth.userId,
      role,
    );
    const localHeader = request.headers['x-local-provider-key'];
    const localKey =
      typeof localHeader === 'string' && localHeader.trim().length >= 8
        ? localHeader.trim()
        : undefined;

    let selectedProvider: ImageProvider | undefined = parsed.data.provider;
    if (!selectedProvider) {
      for (const candidate of IMAGE_PROVIDERS) {
        if (!workspace.allowedProviders.includes(candidate)) continue;
        const { personalVault, workspaceVault } = pickProviderKeys(
          storedKeys,
          candidate,
        );
        if (localKey || personalVault || workspaceVault) {
          selectedProvider = candidate;
          break;
        }
      }
      if (!selectedProvider) {
        return reply.code(400).send({
          error:
            'No hay llave activa para generación de imágenes (configura OpenRouter, OpenAI o Gemini en API Keys BYOK).',
        });
      }
    }

    const { personalVault, workspaceVault } = pickProviderKeys(
      storedKeys,
      selectedProvider,
    );
    let imageDecryptError: string | undefined;
    let personalVaultKey: string | undefined;
    if (personalVault?.envelope) {
      const dec = await safeDecryptSecret(cipher, personalVault.envelope);
      if (dec.ok) personalVaultKey = dec.value;
      else imageDecryptError = dec.error;
    }
    let workspaceVaultKey: string | undefined;
    if (workspaceVault?.envelope) {
      const dec = await safeDecryptSecret(cipher, workspaceVault.envelope);
      if (dec.ok) workspaceVaultKey = dec.value;
      else imageDecryptError ??= dec.error;
    }
    if (!localKey && !personalVaultKey && !workspaceVaultKey && imageDecryptError) {
      return reply.code(400).send({
        error: imageDecryptError,
        code: 'KMS_DECRYPT_FAILED',
      });
    }

    const adapter = router.getAdapter(selectedProvider);
    const defaultImageModel =
      adapter.imageModels?.[0]?.id ?? 'google/gemini-2.5-flash-image-preview';
    const modelId = parsed.data.modelId ?? defaultImageModel;

    try {
      const result = await router.generateImage({
        request: {
          provider: selectedProvider,
          modelId,
          prompt: parsed.data.prompt,
          size: parsed.data.size,
          aspectRatio: parsed.data.aspectRatio,
        },
        allowedProviders: workspace.allowedProviders,
        keys: {
          provider: selectedProvider,
          localPassThroughKey: localKey,
          personalVaultKey,
          workspaceVaultKey,
        },
        fetchImpl: aiFetch,
      });

      await store.recordUsage({
        workspaceId,
        userId: auth.userId,
        provider: result.provider,
        modelId: result.modelId,
        operation: 'image_generation',
        promptTokens: Math.ceil(parsed.data.prompt.length / 4),
        completionTokens: 1024,
        estimatedCostUsd: result.estimatedCostUsd,
      });

      const image: GenerateImageResponse = {
        ...result,
        createdAt: new Date().toISOString(),
      };
      return reply.code(201).send({ image });
    } catch (err) {
      if (err instanceof ProviderHttpError) {
        const httpStatus =
          err.statusCode === 401 ||
          err.statusCode === 402 ||
          err.statusCode === 403 ||
          err.statusCode === 429
            ? err.statusCode
            : 502;
        return reply.code(httpStatus).send({
          error: err.message,
          statusCode: err.statusCode,
          statusLabel: err.statusLabel,
          errorCode: err.errorCode,
        });
      }
      const message =
        err instanceof Error ? err.message : 'Error generando imagen';
      return reply.code(400).send({ error: message });
    }
  });
}
