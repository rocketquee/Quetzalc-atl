import type { FastifyInstance } from 'fastify';
import type { MultiAIRouter } from '@quetzalcoatl/ai-gateway';
import type { JobQueueHandle } from '@quetzalcoatl/db';
import type { AppConfig } from '../config.js';
import { authenticateRequest, requireWorkspaceRole } from '../auth/rbac.js';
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
        return reply.send({
          queued: false,
          reason: 'pg-boss no activo (modo memoria)',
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

  app.get('/api/providers', async () => ({
    providers: router.listSupportedProviders(),
  }));
}
