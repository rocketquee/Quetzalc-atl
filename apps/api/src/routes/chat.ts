import type { FastifyInstance } from 'fastify';
import {
  ChatStreamRequestSchema,
  CreateChatThreadRequestSchema,
  isCustomProviderId,
  SendChatMessageRequestSchema,
  UpdateChatThreadRequestSchema,
  type AIProvider,
  type ListChatMessagesResponse,
  type ListChatsResponse,
  type SendChatMessageResponse,
} from '@quetzalcoatl/contracts';
import {
  createAdapterFromDefinition,
  estimateModelCost,
  normalizeTurnSequence,
  ProviderHttpError,
  resolveEffectiveApiKey,
  type AIProviderAdapter,
  type MultiAIRouter,
} from '@quetzalcoatl/ai-gateway';
import { detectLeakedSecrets, type EnvelopeCipher } from '@quetzalcoatl/crypto';
import type { AppConfig } from '../config.js';
import { authenticateRequest, requireWorkspaceRole } from '../auth/rbac.js';
import type { DataStore } from '../store/types.js';
import { safeDecryptSecret } from '../utils/safe-decrypt.js';

const DEFAULT_CHAT_PROVIDER: AIProvider = 'openrouter';
const DEFAULT_CHAT_MODEL = 'openai/gpt-4o-mini';

function estimateTokensFallback(text: string): number {
  return text.trim().length === 0 ? 0 : Math.max(1, Math.ceil(text.length / 4));
}

export async function registerChatRoutes(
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

  async function resolveWorkspaceIdForUser(
    explicitWorkspaceId: string | undefined,
    userId: string,
  ): Promise<string | null> {
    const cleaned = explicitWorkspaceId?.trim();
    if (cleaned) return cleaned;
    const memberships = await store.listUserMemberships(userId);
    return memberships[0]?.workspaceId ?? null;
  }

  async function resolveKeysAndAdapter(
    workspaceId: string,
    userId: string,
    role: 'owner' | 'admin' | 'member',
    provider: AIProvider,
    localHeader: unknown,
  ): Promise<{
    localPassThroughKey?: string;
    personalVaultKey?: string;
    workspaceVaultKey?: string;
    customAdapter?: AIProviderAdapter;
    requiresApiKey: boolean;
    deletedCustom?: boolean;
    decryptError?: string;
  }> {
    const localPassThroughKey =
      typeof localHeader === 'string' && localHeader.trim().length > 0
        ? localHeader.trim()
        : undefined;

    const storedKeys = await store.listProviderKeys(workspaceId, userId, role);
    const personalRecord = storedKeys.find(
      (k) =>
        k.provider === provider &&
        k.scope === 'personal' &&
        k.storageMode === 'server_vault' &&
        k.status === 'active' &&
        k.envelope !== null,
    );
    const workspaceRecord = storedKeys.find(
      (k) =>
        k.provider === provider &&
        k.scope === 'workspace' &&
        k.storageMode === 'server_vault' &&
        k.status === 'active' &&
        k.envelope !== null,
    );

    let decryptError: string | undefined;
    let personalVaultKey: string | undefined;
    if (personalRecord?.envelope) {
      const dec = await safeDecryptSecret(cipher, personalRecord.envelope);
      if (dec.ok) personalVaultKey = dec.value;
      else decryptError = dec.error;
    }
    let workspaceVaultKey: string | undefined;
    if (workspaceRecord?.envelope) {
      const dec = await safeDecryptSecret(cipher, workspaceRecord.envelope);
      if (dec.ok) workspaceVaultKey = dec.value;
      else decryptError ??= dec.error;
    }

    if (isCustomProviderId(provider)) {
      const custom = await store.getCustomProvider(workspaceId, provider);
      if (!custom) {
        return {
          localPassThroughKey,
          personalVaultKey,
          workspaceVaultKey,
          requiresApiKey: true,
          deletedCustom: true,
        };
      }
      if (!personalVaultKey && custom.scope === 'personal' && custom.envelope) {
        const dec = await safeDecryptSecret(cipher, custom.envelope);
        if (dec.ok) personalVaultKey = dec.value;
        else decryptError ??= dec.error;
      }
      if (!workspaceVaultKey && custom.scope === 'workspace' && custom.envelope) {
        const dec = await safeDecryptSecret(cipher, custom.envelope);
        if (dec.ok) workspaceVaultKey = dec.value;
        else decryptError ??= dec.error;
      }
      const customAdapter = createAdapterFromDefinition({
        id: custom.providerId,
        displayName: custom.name,
        protocol: custom.protocol,
        baseUrl: custom.baseUrl,
        requiresApiKey: custom.requiresApiKey,
        capabilities: custom.capabilities,
        priority: custom.priority,
        extraHeaders: custom.extraHeaders,
        defaultModels: [
          {
            id: custom.defaultModel,
            label: custom.defaultModel,
            provider: custom.providerId,
            brand: custom.name,
            modality: 'chat',
            supportsPromptCaching: false,
          },
        ],
      });
      return {
        localPassThroughKey,
        personalVaultKey,
        workspaceVaultKey,
        customAdapter,
        requiresApiKey: custom.requiresApiKey,
        decryptError,
      };
    }

    const builtinAdapter = router.hasAdapter(provider)
      ? router.getAdapter(provider)
      : undefined;

    return {
      localPassThroughKey,
      personalVaultKey,
      workspaceVaultKey,
      requiresApiKey: builtinAdapter?.requiresApiKey ?? true,
      decryptError,
    };
  }

  app.get(
    '/api/workspaces/:workspaceId/conversations',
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

      const conversations = await store.listConversations(
        workspaceId,
        auth.userId,
      );
      return reply.send({ conversations });
    },
  );

  app.post(
    '/api/workspaces/:workspaceId/chat/stream',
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

      const workspace = await store.getWorkspace(workspaceId);
      if (!workspace) {
        return reply.code(404).send({ error: 'Workspace no encontrado' });
      }

      const parsed = ChatStreamRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: 'Payload inválido', details: parsed.error.flatten() });
      }

      const lastMessageText =
        parsed.data.messages[parsed.data.messages.length - 1]?.content ?? '';
      const secretHits = detectLeakedSecrets(lastMessageText);
      if (secretHits.length > 0) {
        return reply.code(400).send({
          error:
            'Bloqueado por seguridad: tu mensaje parece contener una API key o secreto en texto plano.',
          findings: secretHits,
        });
      }

      const resolvedInfo = await resolveKeysAndAdapter(
        workspaceId,
        auth.userId,
        role,
        parsed.data.provider,
        request.headers['x-local-provider-key'],
      );
      if (resolvedInfo.deletedCustom) {
        return reply.code(422).send({
          error:
            'Este proveedor personalizado fue eliminado. Selecciona otro proveedor para continuar.',
          code: 'CUSTOM_PROVIDER_DELETED',
        });
      }
      if (
        !resolvedInfo.localPassThroughKey &&
        !resolvedInfo.personalVaultKey &&
        !resolvedInfo.workspaceVaultKey &&
        resolvedInfo.decryptError
      ) {
        return reply.code(400).send({
          error: resolvedInfo.decryptError,
          code: 'KMS_DECRYPT_FAILED',
        });
      }

      let activeContext = null;
      if (parsed.data.includeContext) {
        try {
          activeContext = await store.getActiveContext(workspaceId);
        } catch (err) {
          console.warn(
            '[chat-stream] Fallo cargando CONTEXT.md; continuando sin contexto global:',
            err instanceof Error ? err.message : 'unknown error',
          );
        }
      }
      const conversation = await store.upsertConversation({
        id: parsed.data.conversationId,
        workspaceId,
        userId: auth.userId,
        title: lastMessageText.slice(0, 60) || 'Nueva conversación',
        provider: parsed.data.provider,
        modelId: parsed.data.modelId,
        contextVersionId: activeContext?.contextVersionId ?? 'none',
      });

      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });

      reply.raw.write(
        `data: ${JSON.stringify({ type: 'meta', conversationId: conversation.id, contextVersionId: activeContext?.contextVersionId ?? null })}\n\n`,
      );

      const safeContextMarkdown = activeContext?.rawContent
        ? activeContext.rawContent.length > 16_000
          ? `${activeContext.rawContent.slice(0, 16_000)}\n\n[... CONTEXT.md truncado para respetar límite del modelo ...]`
          : activeContext.rawContent
        : undefined;

      try {
        for await (const chunk of router.routeStream({
          request: {
            provider: parsed.data.provider,
            modelId: parsed.data.modelId,
            messages: normalizeTurnSequence(parsed.data.messages),
            temperature: parsed.data.temperature,
            maxTokens: parsed.data.maxTokens,
            contextVersionId: activeContext?.contextVersionId,
          },
          allowedProviders: workspace.allowedProviders,
          keys: {
            provider: parsed.data.provider,
            localPassThroughKey: resolvedInfo.localPassThroughKey,
            personalVaultKey: resolvedInfo.personalVaultKey,
            workspaceVaultKey: resolvedInfo.workspaceVaultKey,
          },
          customAdapter: resolvedInfo.customAdapter,
          contextMarkdown: safeContextMarkdown,
          fetchImpl: aiFetch,
        })) {
          reply.raw.write(`data: ${JSON.stringify(chunk)}\n\n`);
        }
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Error en streaming multi-IA';
        reply.raw.write(
          `data: ${JSON.stringify({ type: 'error', error: message })}\n\n`,
        );
      } finally {
        reply.raw.end();
      }
      return reply;
    },
  );

  // --- Persistent Master & Personal Chats ---
  app.get('/api/chats', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;

    const query = (request.query ?? {}) as { workspaceId?: string };
    const workspaceId = await resolveWorkspaceIdForUser(
      query.workspaceId,
      auth.userId,
    );
    if (!workspaceId) {
      return reply
        .code(400)
        .send({ error: 'No tienes un workspace activo para listar chats.' });
    }
    const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
      'owner',
      'admin',
      'member',
    ]);
    if (!role) return;

    const [master, personal] = await Promise.all([
      store.getOrCreateMasterChatThread(workspaceId),
      store.listPersonalChatThreads(workspaceId, auth.userId),
    ]);
    const payload: ListChatsResponse = { workspaceId, master, personal };
    return reply.send(payload);
  });

  app.post('/api/chats', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;

    const parsed = CreateChatThreadRequestSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: 'Payload inválido', details: parsed.error.flatten() });
    }

    const body = parsed.data;
    const workspaceId = await resolveWorkspaceIdForUser(
      body.workspaceId,
      auth.userId,
    );
    if (!workspaceId) {
      return reply
        .code(400)
        .send({ error: 'No tienes un workspace activo para crear chats.' });
    }

    const role = await requireWorkspaceRole(reply, store, workspaceId, auth.userId, [
      'owner',
      'admin',
      'member',
    ]);
    if (!role) return;

    if (body.scope === 'master') {
      if (role !== 'owner' && role !== 'admin') {
        return reply.code(403).send({
          error: 'Solo owner o admin pueden configurar o reiniciar el Chat Maestro.',
        });
      }
      const existingMaster = await store.getOrCreateMasterChatThread(workspaceId);
      const patch = {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.provider !== undefined ? { provider: body.provider } : {}),
        ...(body.model !== undefined ? { model: body.model } : {}),
        ...(body.systemPrompt !== undefined
          ? { systemPrompt: body.systemPrompt }
          : {}),
      };
      const thread = body.resetMaster
        ? await store.resetMasterChatThread(existingMaster.id, patch)
        : await store.updateChatThread(existingMaster.id, patch);
      return reply.send({ thread: thread ?? existingMaster });
    }

    const thread = await store.createChatThread({
      workspaceId,
      scope: 'personal',
      ownerUserId: auth.userId,
      title: body.title?.trim() || 'Nuevo chat',
      provider: body.provider ?? DEFAULT_CHAT_PROVIDER,
      model: body.model ?? DEFAULT_CHAT_MODEL,
      systemPrompt: body.systemPrompt ?? null,
    });
    return reply.code(201).send({ thread });
  });

  app.patch('/api/chats/:threadId', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;

    const { threadId } = request.params as { threadId: string };
    const thread = await store.getChatThreadById(threadId);
    if (!thread) {
      return reply.code(404).send({ error: 'Chat no encontrado.' });
    }

    const role = await requireWorkspaceRole(
      reply,
      store,
      thread.workspaceId,
      auth.userId,
      ['owner', 'admin', 'member'],
    );
    if (!role) return;

    if (thread.scope === 'personal' && thread.ownerUserId !== auth.userId) {
      return reply
        .code(403)
        .send({ error: 'No tienes permiso para modificar este chat privado.' });
    }

    const parsed = UpdateChatThreadRequestSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: 'Payload inválido', details: parsed.error.flatten() });
    }

    const patch = parsed.data;
    if (
      thread.scope === 'master' &&
      (patch.title !== undefined || patch.systemPrompt !== undefined) &&
      role !== 'owner' &&
      role !== 'admin'
    ) {
      return reply.code(403).send({
        error: 'Solo owner o admin pueden cambiar el título o prompt del Chat Maestro.',
      });
    }

    const updated = await store.updateChatThread(threadId, patch);
    return reply.send({ thread: updated ?? thread });
  });

  app.delete('/api/chats/:threadId', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;

    const { threadId } = request.params as { threadId: string };
    const thread = await store.getChatThreadById(threadId);
    if (!thread) {
      return reply.code(404).send({ error: 'Chat no encontrado.' });
    }

    const role = await requireWorkspaceRole(
      reply,
      store,
      thread.workspaceId,
      auth.userId,
      ['owner', 'admin', 'member'],
    );
    if (!role) return;

    if (thread.scope === 'master') {
      return reply.code(400).send({
        error: 'El Chat Maestro no puede eliminarse; usa reiniciar si eres admin.',
      });
    }
    if (thread.ownerUserId !== auth.userId) {
      return reply
        .code(403)
        .send({ error: 'No tienes permiso para eliminar este chat privado.' });
    }

    await store.deleteChatThread(threadId);
    return reply.send({ ok: true });
  });

  app.get('/api/chats/:threadId/messages', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;

    const { threadId } = request.params as { threadId: string };
    const thread = await store.getChatThreadById(threadId);
    if (!thread) {
      return reply.code(404).send({ error: 'Chat no encontrado.' });
    }

    const role = await requireWorkspaceRole(
      reply,
      store,
      thread.workspaceId,
      auth.userId,
      ['owner', 'admin', 'member'],
    );
    if (!role) return;

    if (thread.scope === 'personal' && thread.ownerUserId !== auth.userId) {
      return reply
        .code(403)
        .send({ error: 'No tienes permiso para ver este chat privado.' });
    }

    const query = (request.query ?? {}) as { limit?: string; before?: string };
    const parsedLimit = Number.parseInt(query.limit ?? '50', 10);
    const limit = Number.isFinite(parsedLimit)
      ? Math.min(100, Math.max(1, parsedLimit))
      : 50;

    const page = await store.listChatMessages(threadId, {
      limit,
      before: query.before,
    });
    const payload: ListChatMessagesResponse = {
      thread,
      messages: page.messages,
      hasMore: page.hasMore,
      nextCursor: page.nextCursor,
    };
    return reply.send(payload);
  });

  app.post('/api/chats/:threadId/messages', async (request, reply) => {
    const auth = await authenticateRequest(
      request,
      reply,
      store,
      config.jwtSecret,
    );
    if (!auth) return;

    const { threadId } = request.params as { threadId: string };
    const thread = await store.getChatThreadById(threadId);
    if (!thread) {
      return reply.code(404).send({ error: 'Chat no encontrado.' });
    }

    const role = await requireWorkspaceRole(
      reply,
      store,
      thread.workspaceId,
      auth.userId,
      ['owner', 'admin', 'member'],
    );
    if (!role) return;

    if (thread.scope === 'personal' && thread.ownerUserId !== auth.userId) {
      return reply
        .code(403)
        .send({ error: 'No tienes permiso para escribir en este chat privado.' });
    }

    const workspace = await store.getWorkspace(thread.workspaceId);
    if (!workspace) {
      return reply.code(404).send({ error: 'Workspace no encontrado.' });
    }

    const parsed = SendChatMessageRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: 'Payload inválido', details: parsed.error.flatten() });
    }

    const secretHits = detectLeakedSecrets(parsed.data.content);
    if (secretHits.length > 0) {
      return reply.code(400).send({
        error:
          'Bloqueado por seguridad: tu mensaje parece contener una API key o secreto en texto plano.',
        findings: secretHits,
      });
    }

    const provider = parsed.data.provider ?? thread.provider;
    const model = parsed.data.model ?? thread.model;

    const resolvedInfo = await resolveKeysAndAdapter(
      thread.workspaceId,
      auth.userId,
      role,
      provider,
      request.headers['x-local-provider-key'],
    );
    if (resolvedInfo.deletedCustom) {
      return reply.code(422).send({
        error:
          'Este chat usaba un proveedor personalizado eliminado. Selecciona otro proveedor para continuar.',
        code: 'CUSTOM_PROVIDER_DELETED',
        provider,
      });
    }
    const resolvedKey = resolveEffectiveApiKey({
      provider,
      localPassThroughKey: resolvedInfo.localPassThroughKey,
      personalVaultKey: resolvedInfo.personalVaultKey,
      workspaceVaultKey: resolvedInfo.workspaceVaultKey,
    });
    if (!resolvedKey && resolvedInfo.requiresApiKey) {
      if (resolvedInfo.decryptError) {
        return reply.code(400).send({
          error: resolvedInfo.decryptError,
          code: 'KMS_DECRYPT_FAILED',
          provider,
        });
      }
      return reply.code(422).send({
        error: `Falta configurar una API key activa para ${provider}. Configúrala en Providers & Keys antes de enviar mensajes.`,
        code: 'MISSING_BYOK_KEY',
        provider,
      });
    }

    const userMessage = await store.createChatMessage({
      threadId: thread.id,
      authorUserId: auth.userId,
      role: 'user',
      content: parsed.data.content,
      provider,
      model,
      tokensIn: 0,
      tokensOut: 0,
    });

    const titlePatch =
      thread.scope === 'personal' && thread.title === 'Nuevo chat'
        ? parsed.data.content.replace(/\s+/g, ' ').trim().slice(0, 56) ||
          thread.title
        : undefined;

    await store.updateChatThread(thread.id, {
      provider,
      model,
      ...(titlePatch ? { title: titlePatch } : {}),
    });

    const historyPage = await store.listChatMessages(thread.id, { limit: 30 });
    const historyForModel = normalizeTurnSequence(
      historyPage.messages
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .map((m) => ({
          role: m.role,
          content:
            thread.scope === 'master' && m.role === 'user' && m.authorName
              ? `[${m.authorName}]: ${m.content}`
              : m.content,
        })),
    );

    const includeContext =
      parsed.data.includeContext ?? thread.scope === 'master';
    let activeContext = null;
    if (includeContext) {
      try {
        activeContext = await store.getActiveContext(thread.workspaceId);
      } catch (err) {
        console.warn(
          '[chat-master] Fallo cargando CONTEXT.md; continuando sin contexto global:',
          err instanceof Error ? err.message : 'unknown error',
        );
      }
    }

    const rawMergedContext =
      activeContext && thread.systemPrompt
        ? `${activeContext.rawContent}\n\n---\nInstrucciones adicionales del hilo:\n${thread.systemPrompt}`
        : activeContext?.rawContent;
    const mergedContextMarkdown = rawMergedContext
      ? rawMergedContext.length > 16_000
        ? `${rawMergedContext.slice(0, 16_000)}\n\n[... CONTEXT.md truncado para respetar límite del modelo ...]`
        : rawMergedContext
      : undefined;

    let assistantText = '';
    let reasoningText = '';
    let tokensIn = 0;
    let tokensOut = 0;
    let estimatedCostUsd = 0;

    try {
      for await (const chunk of router.routeStream({
        request: {
          provider,
          modelId: model,
          messages: historyForModel,
          systemPrompt: mergedContextMarkdown
            ? undefined
            : (thread.systemPrompt ?? undefined),
          contextVersionId: activeContext?.contextVersionId,
        },
        allowedProviders: workspace.allowedProviders,
        keys: {
          provider,
          localPassThroughKey: resolvedInfo.localPassThroughKey,
          personalVaultKey: resolvedInfo.personalVaultKey,
          workspaceVaultKey: resolvedInfo.workspaceVaultKey,
        },
        customAdapter: resolvedInfo.customAdapter,
        contextMarkdown: mergedContextMarkdown,
        fetchImpl: aiFetch,
      })) {
        if (chunk.type === 'delta') {
          assistantText += chunk.text;
        } else if (chunk.type === 'reasoning') {
          reasoningText += chunk.text;
        } else if (chunk.type === 'usage') {
          tokensIn = chunk.usage.promptTokens;
          tokensOut = chunk.usage.completionTokens;
          estimatedCostUsd = chunk.cost.usd;
        }
      }
    } catch (err) {
      if (err instanceof ProviderHttpError) {
        const httpStatus =
          err.statusCode === 410 ||
          err.statusCode === 404 ||
          err.statusCode === 401 ||
          err.statusCode === 402 ||
          err.statusCode === 429
            ? err.statusCode
            : 502;
        return reply.code(httpStatus).send({
          error: err.message,
          code: 'PROVIDER_ERROR',
          errorCode: err.errorCode,
          statusCode: err.statusCode,
          provider,
          modelId: model,
          ...(err.upstreamDetail ? { detail: err.upstreamDetail } : {}),
        });
      }
      const message =
        err instanceof Error
          ? err.message
          : 'Error al comunicarse con el proveedor de IA.';
      return reply.code(502).send({
        error: message,
        code: 'PROVIDER_ERROR',
        provider,
        modelId: model,
      });
    }

    if (assistantText.trim().length === 0 && reasoningText.trim().length > 0) {
      assistantText = reasoningText.trim();
    }

    if (assistantText.trim().length === 0) {
      return reply.code(502).send({
        error: `El proveedor ${provider} (${model}) devolvió una respuesta vacía.`,
        code: 'EMPTY_PROVIDER_RESPONSE',
        provider,
        modelId: model,
      });
    }

    if (tokensIn === 0) {
      tokensIn = estimateTokensFallback(
        historyForModel.map((m) => m.content).join('\n'),
      );
    }
    if (tokensOut === 0) {
      tokensOut = estimateTokensFallback(assistantText);
    }
    if (estimatedCostUsd === 0) {
      estimatedCostUsd = estimateModelCost(
        { promptTokens: tokensIn, completionTokens: tokensOut },
        model,
      ).usd;
    }

    const assistantMessage = await store.createChatMessage({
      threadId: thread.id,
      authorUserId: null,
      role: 'assistant',
      content: assistantText,
      provider,
      model,
      tokensIn,
      tokensOut,
    });

    await store.recordUsage({
      workspaceId: thread.workspaceId,
      userId: auth.userId,
      provider,
      modelId: model,
      operation: thread.scope === 'master' ? 'master_chat' : 'personal_chat',
      promptTokens: tokensIn,
      completionTokens: tokensOut,
      estimatedCostUsd,
    });

    const refreshedThread =
      (await store.getChatThreadById(thread.id)) ?? thread;

    const payload: SendChatMessageResponse = {
      thread: refreshedThread,
      userMessage,
      assistantMessage,
      usage: {
        tokensIn,
        tokensOut,
        estimatedCostUsd,
      },
    };
    return reply.code(201).send(payload);
  });
}
