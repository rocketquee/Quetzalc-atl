import type { FastifyInstance } from 'fastify';
import { ChatStreamRequestSchema } from '@quetzalcoatl/contracts';
import type { MultiAIRouter } from '@quetzalcoatl/ai-gateway';
import { detectLeakedSecrets, type EnvelopeCipher } from '@quetzalcoatl/crypto';
import type { AppConfig } from '../config.js';
import { authenticateRequest, requireWorkspaceRole } from '../auth/rbac.js';
import type { DataStore } from '../store/types.js';

export async function registerChatRoutes(
  app: FastifyInstance,
  deps: {
    store: DataStore;
    config: AppConfig;
    cipher: EnvelopeCipher;
    router: MultiAIRouter;
  },
) {
  const { store, config, cipher, router } = deps;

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

      const localHeader = request.headers['x-local-provider-key'];
      const localPassThroughKey =
        typeof localHeader === 'string' && localHeader.trim().length > 0
          ? localHeader.trim()
          : undefined;

      const storedKeys = await store.listProviderKeys(
        workspaceId,
        auth.userId,
        role,
      );
      const personalRecord = storedKeys.find(
        (k) =>
          k.provider === parsed.data.provider &&
          k.scope === 'personal' &&
          k.storageMode === 'server_vault' &&
          k.status === 'active' &&
          k.envelope !== null,
      );
      const workspaceRecord = storedKeys.find(
        (k) =>
          k.provider === parsed.data.provider &&
          k.scope === 'workspace' &&
          k.storageMode === 'server_vault' &&
          k.status === 'active' &&
          k.envelope !== null,
      );

      const personalVaultKey = personalRecord?.envelope
        ? await cipher.decryptSecret(personalRecord.envelope)
        : undefined;
      const workspaceVaultKey = workspaceRecord?.envelope
        ? await cipher.decryptSecret(workspaceRecord.envelope)
        : undefined;

      const activeContext = await store.getActiveContext(workspaceId);
      const conversation = await store.upsertConversation({
        id: parsed.data.conversationId,
        workspaceId,
        userId: auth.userId,
        title: lastMessageText.slice(0, 60) || 'Nueva conversación',
        provider: parsed.data.provider,
        modelId: parsed.data.modelId,
        contextVersionId: activeContext.contextVersionId,
      });

      reply.raw.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
      });

      reply.raw.write(
        `data: ${JSON.stringify({ type: 'meta', conversationId: conversation.id, contextVersionId: activeContext.contextVersionId })}\n\n`,
      );

      try {
        for await (const chunk of router.routeStream({
          request: {
            provider: parsed.data.provider,
            modelId: parsed.data.modelId,
            messages: parsed.data.messages,
            temperature: parsed.data.temperature,
            maxTokens: parsed.data.maxTokens,
            contextVersionId: activeContext.contextVersionId,
          },
          allowedProviders: workspace.allowedProviders,
          keys: {
            provider: parsed.data.provider,
            localPassThroughKey,
            personalVaultKey,
            workspaceVaultKey,
          },
          contextMarkdown: parsed.data.includeContext
            ? activeContext.rawContent
            : undefined,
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
}
