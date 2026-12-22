import type { FastifyInstance } from 'fastify';
import {
  AI_PROVIDERS,
  GenerateImageRequestSchema,
  IMAGE_PROVIDERS,
  TestProviderKeyRequestSchema,
  type AIProvider,
  type CatalogModel,
  type EffectiveKeySource,
  type GenerateImageResponse,
  type ImageProvider,
  type ProviderAvailability,
  type WorkspaceModelsResponse,
} from '@quetzalcoatl/contracts';
import {
  ProviderHttpError,
  resolveEffectiveApiKey,
  type ModelDescriptor,
  type MultiAIRouter,
} from '@quetzalcoatl/ai-gateway';
import { detectLeakedSecrets, type EnvelopeCipher } from '@quetzalcoatl/crypto';
import { authenticateRequest, requireWorkspaceRole } from '../auth/rbac.js';
import type { AppConfig } from '../config.js';
import type { DataStore, StoredProviderKey } from '../store/types.js';

function parseLocalProvidersHeader(headerValue: unknown): Set<AIProvider> {
  const result = new Set<AIProvider>();
  if (typeof headerValue !== 'string' || headerValue.trim().length === 0) {
    return result;
  }
  const allowed = new Set<string>(AI_PROVIDERS);
  for (const raw of headerValue.split(',')) {
    const cleaned = raw.trim().toLowerCase();
    if (allowed.has(cleaned)) {
      result.add(cleaned as AIProvider);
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
        typeof localHeader === 'string' && localHeader.trim().length >= 8
          ? localHeader.trim()
          : undefined;

      let plaintextKey: string | undefined;
      let resolvedSource: EffectiveKeySource = 'none';
      let targetRecordId: string | undefined;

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
          plaintextKey = await cipher.decryptSecret(record.envelope);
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

        const personalVaultKey = personalVault?.envelope
          ? await cipher.decryptSecret(personalVault.envelope)
          : undefined;
        const workspaceVaultKey = workspaceVault?.envelope
          ? await cipher.decryptSecret(workspaceVault.envelope)
          : undefined;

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

      if (!plaintextKey) {
        return reply.code(400).send({
          error: `No hay API key disponible para ${parsed.data.provider}.`,
          validation: {
            valid: false,
            provider: parsed.data.provider,
            checkedAt: new Date().toISOString(),
            statusLabel: 'Sin llave',
            source: 'none',
            reason: `Configura una llave personal o de workspace para ${parsed.data.provider}.`,
          },
        });
      }

      const validation = await router
        .getAdapter(parsed.data.provider)
        .validateKey(plaintextKey, aiFetch);

      // Update key status only on explicit auth failures (401/403), never on transient 429 quota limits.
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
    const allowedProviders = new Set<AIProvider>(
      workspace?.allowedProviders ?? [...AI_PROVIDERS],
    );
    const localProviders = parseLocalProvidersHeader(
      request.headers['x-local-providers'],
    );
    const storedKeys = await store.listProviderKeys(
      workspaceId,
      auth.userId,
      role,
    );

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

      const activeSource: EffectiveKeySource = localProviders.has(info.id) || hasLocalMeta
        ? 'local_keychain'
        : hasPersonalKey
          ? 'personal_vault'
          : hasWorkspaceKey
            ? 'workspace_vault'
            : 'none';

      const combinedModels = [
        ...info.defaultModels.map(toCatalogModel),
        ...info.imageModels.map(toCatalogModel),
      ];

      providers.push({
        provider: info.id,
        displayName: info.displayName,
        activeSource,
        hasPersonalKey,
        hasWorkspaceKey,
        hasLocalKeychain,
        supportsImages: info.supportsImages,
        models: combinedModels,
      });

      if (activeSource !== 'none') {
        availableModels.push(...info.defaultModels.map(toCatalogModel));
        imageModels.push(...info.imageModels.map(toCatalogModel));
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
    const personalVaultKey = personalVault?.envelope
      ? await cipher.decryptSecret(personalVault.envelope)
      : undefined;
    const workspaceVaultKey = workspaceVault?.envelope
      ? await cipher.decryptSecret(workspaceVault.envelope)
      : undefined;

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
          err.statusCode === 401 || err.statusCode === 403 || err.statusCode === 429
            ? err.statusCode
            : 502;
        return reply.code(httpStatus).send({
          error: err.message,
          statusCode: err.statusCode,
          statusLabel: err.statusLabel,
        });
      }
      const message =
        err instanceof Error ? err.message : 'Error generando imagen';
      return reply.code(400).send({ error: message });
    }
  });
}
