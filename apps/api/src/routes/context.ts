import type { FastifyInstance } from 'fastify';
import { ContextSearchRequestSchema } from '@quetzalcoatl/contracts';
import type { MultiAIRouter } from '@quetzalcoatl/ai-gateway';
import type { JobQueueHandle } from '@quetzalcoatl/db';
import type { AppConfig } from '../config.js';
import { authenticateRequest, requireWorkspaceRole } from '../auth/rbac.js';
import { generateEmbedding } from '../modules/context/embeddings.js';
import { runContextReindex } from '../modules/context/indexer.js';
import type { DataStore } from '../store/types.js';

export async function registerContextRoutes(
  app: FastifyInstance,
  deps: {
    store: DataStore;
    config: AppConfig;
    router: MultiAIRouter;
    jobQueue?: JobQueueHandle | null;
  },
) {
  const { store, config, router, jobQueue } = deps;

  app.get(
    '/api/workspaces/:workspaceId/context/active',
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

      const context = await store.getActiveContext(workspaceId);
      return reply.send({ context });
    },
  );

  app.post(
    '/api/workspaces/:workspaceId/context/reindex',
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
      ]);
      if (!role) return;

      if (!jobQueue) {
        const result = await runContextReindex({ store, workspaceId });
        return reply.send({
          queued: false,
          mode: 'inline',
          ...result,
        });
      }

      const activeContext = await store.getActiveContext(workspaceId);
      const jobId = await jobQueue.enqueueReindexContext({
        workspaceId,
        commitSha: activeContext.commitSha,
      });

      return reply.send({
        queued: true,
        jobId,
        workspaceId,
        commitSha: activeContext.commitSha,
      });
    },
  );

  app.post(
    '/api/workspaces/:workspaceId/context/search',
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

      const parsed = ContextSearchRequestSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send({ error: 'Payload inválido', details: parsed.error.flatten() });
      }

      const currentCount = await store.countContextChunks(workspaceId);
      if (currentCount === 0) {
        await runContextReindex({ store, workspaceId });
      }

      const activeContext = await store.getActiveContext(workspaceId);
      const queryEmbedding = await generateEmbedding(parsed.data.query);
      const matches = await store.searchContextChunks(
        workspaceId,
        queryEmbedding,
        parsed.data.topK,
        parsed.data.sourceTypes,
      );

      return reply.send({
        workspaceId,
        contextVersionId: activeContext.contextVersionId,
        matches,
      });
    },
  );

  app.get('/api/providers', async () => ({
    providers: router.listSupportedProviders(),
  }));
}
